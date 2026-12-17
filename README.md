# Channel Brief

A Discord server Activity for private, cited conversation summaries. The browser uses the Embedded App SDK and talks only to the Activity origin. Fastify verifies the user and Activity with Discord, reads history using discord.js REST, and runs bounded jobs using the OpenAI Responses API. Only server settings go to SQL.

## Source tree and reading order

```text
.
|-- package.json, package-lock.json, tsconfig.json
|-- .env.example, .gitignore, README.md
|-- shared/
|   |-- package.json
|   `-- api.ts                 schemas, routes, settings and result types
|-- server/
|   |-- package.json, tsconfig.json
|   |-- migrations/001_settings.sql
|   |-- errors.ts, db.ts       public errors, retry policy, storage
|   |-- discord.ts             OAuth, instance, permissions, pagination
|   |-- ai.ts                  filtering, token budgets, reduction
|   |-- jobs.ts                ownership, limits, expiry, aborts
|   |-- app.ts, index.ts       HTTP, static assets, startup and shutdown
|   `-- test/brief.test.ts
`-- client/
    |-- package.json, tsconfig.json
    |-- index.html, api.ts     SDK handshake and typed requests
    `-- results.tsx, main.tsx, style.css
```

## Local setup

Use Node.js 24.12+ and npm 11. Run from the workspace root. The client uses Vite's production bundle, not a separate dev server.

```powershell
npm ci
npm run build
npm test
Copy-Item .env.example .env
```

1. In the [Discord Developer Portal](https://discord.com/developers/applications), create an application. Copy its **Application ID** into `DISCORD_CLIENT_ID` and its OAuth2 client secret into `DISCORD_CLIENT_SECRET`. Use the **same** application's bot token for `DISCORD_BOT_TOKEN`. Keep the file private. Only the public ID is injected into HTML.
2. Under **OAuth2 → Redirects** add `https://127.0.0.1` and save. This is Discord's documented SDK redirect registration, not a callback server. The SDK handles the redirect. Runtime authorization requests `identify` only. The server exchanges the authorization code without a redirect URI and returns the user's access token only to complete SDK `authenticate`. No bot token, refresh token, client secret or OpenAI key belongs in Vite.
3. Under **Bot → Privileged Gateway Intents**, enable **Message Content** and **Server Members** for history content and member search. Obtain approval where required. The service uses REST; no gateway login or Presence intent is needed.
4. Enable **Guild Install** under Installation, using `bot` and `applications.commands`. Grant **View Channels**, **Read Message History**, and **Connect** for voice/stage channels. Do not grant Administrator. Install with the generated install link using an account with Manage Server. Check category and channel overrides for the bot and participating members. They both need access in the launch channel as well as the selected channel. Users need permission to use Activities.
5. Under **Activities → Settings**, enable Activities and select the supported desktop, web, iOS and Android platforms offered by the portal. Keep Discord's default **Launch** Entry Point command with the Discord launch handler. No interaction webhook or command registration script is required. Add testers to the development team or permitted test group if the app is unpublished; enable Developer Mode in Discord when testing development apps.
6. Add `OPENAI_API_KEY` from a funded OpenAI project. `MODELS` is a comma-separated allowlist; the first is the default for new guilds. Choose Responses API models that support strict Structured Outputs, the `o200k_base` tokenizer and at least 32k context. The defaults target GPT-4.1 models. Set project spend limits. A manager must reselect a model if a saved choice is removed.
7. Leave `DATABASE=sqlite` for a local `brief.sqlite` file, or set `DATABASE=postgres` and `DATABASE_URL` to the connection URI of a provisioned PostgreSQL database. Use certificate-verified TLS for remote SQL. The service runs the idempotent migration at startup; the database role needs table creation and read/write permissions. Changing the driver does not copy settings.
8. Start the server, then run a tunnel in another terminal:

```powershell
npm start
```

```powershell
cloudflared tunnel --url http://127.0.0.1:3000
```

9. In **Activities → URL Mappings**, set prefix `/` to the HTTPS tunnel host, e.g. `your-subdomain.trycloudflare.com` (host only in a host field). Save. Refresh this mapping whenever the tunnel hostname changes. The iframe loads at the Discord-provided `discordsays.com` origin. Assets use relative URLs; `/.proxy/api/...` goes through the root mapping to `/api/...` at Fastify. Do not map Discord or OpenAI API hosts. CSP permits same-origin scripts, styles and requests, with Discord frame ancestors. Do not add an upstream `X-Frame-Options: DENY` or `SAMEORIGIN`.
10. In a server text channel, open **App Launcher → Channel Brief → Launch** (using your app name). Approve identification. Opening the tunnel directly should only show launch guidance. After client changes, rebuild and restart. The bot may appear offline because this application uses REST only.

## Behavior and API

All operations use JSON `POST /api/<name>` on the origin. Use `X-Brief-Session` on every request except `token`. See [the shared contracts](shared/api.ts) for exact input/output types. Errors use `{code,message,retryAfter?}` with seconds. Job failures contain the same error under `error`. Neither guild nor requester IDs are accepted as authority from the client.

| Route | Body | Response |
| --- | --- | --- |
| token | `code, instance` | `session, accessToken, user` |
| channels | `{}` | jointly readable allowed channels, manager flag and count bounds |
| members | `channel, query` | up to 25 guild username/nickname prefix matches |
| create | `channel, count, mode` plus `topic` or `member` as applicable | `job` UUID |
| progress / cancel | `job` | running with progress, done with result, failed with error, or cancelled |
| settings / update | `{}` / complete settings object | settings, available models and jointly readable channels for configuration |

The server checks the application's active instance, connected participant, guild, fresh membership, roles and channel overwrites. Settings require Manage Server. The allowlist restricts **source** channels, not the configuration picker or launch location. Empty means all otherwise eligible channels. Supported sources are guild text, announcements, voice and stage chat, excluding age-restricted channels. Voice and stage require Connect too. Threads, forum posts and DMs are not supported. Guild member search is not a list of channel readers.

Count is the number of newest raw messages scanned per window, before excluding bots, empty messages, non-matching authors or non-matching case-insensitive literal phrases. Compare scans two contiguous windows of up to that many messages each, newest first. Maximum is 1,000 per window. No file downloads, link fetching or replied-to history outside that window. Used counts mean messages submitted for analysis, not necessarily cited. Large inputs use 20,000-token data batches with a separate instruction/output margin, up to 32 batches per stage and five stages. Very large jobs fail explicitly. Citations are checked at every stage for input membership; this cannot guarantee factual accuracy. Review the source links.

## Deployment and privacy

- Build with `npm ci` and `npm run build`. Deploy the root workspace, including `dist`, `client/dist`, `server/migrations`, manifests and production dependencies. Run `npm start` from the root. Inject environment variables through a secret manager; use `HOST=0.0.0.0` only behind a controlled ingress. Map `/` to the permanent HTTPS host. Forward POST bodies and `X-Brief-Session`, disable caching and request/response logging, and preserve CSP. Persist SQLite on a writable volume or use managed PostgreSQL.
- Use **one Node process**. Sessions, job state and throttles are in memory even with PostgreSQL. Session lifetime is 15 minutes; jobs time out at five minutes and finished results expire after five minutes. Restarting loses both; reconnect and submit again. SIGTERM/SIGINT close HTTP, abort jobs and close SQL. A client can retain or copy results it has already seen; revoking access cannot recall them.
- Limits: one active job per user, three per guild, twelve globally; four starts per user and fifteen per guild per minute. Authenticated requests are capped at 60/user and 240/guild per minute, with a 600/minute network-address ceiling. Shared proxy addresses can hit this ceiling. Discord REST handles bucket scheduling and retries; transient OpenAI failures get bounded exponential backoff. Don't enable SDK debug logging, payload tracing or body capture in monitoring.
- The app stores one settings row per guild. It does not persist message bodies. OpenAI receives selected text, IDs, author metadata, timestamps, reply IDs, attachment names and embed summaries, with `store:false`. This is **not** a guarantee of zero provider retention. Review [OpenAI data controls](https://platform.openai.com/docs/guides/your-data), Discord policies, server notice, consent and applicable privacy obligations before enabling real channels. Configure an explicit allowlist before wider rollout.
- `npm audit --omit=dev` flagged the Embedded App SDK's nested Zod 3 dependency (GHSA-mrhx-c7xc-m3w5); no compatible upstream fix was available when checked. The application schemas use Zod 4. Do not force a different major into the SDK. Review the finding and upgrade the SDK when compatible before public rollout.

## Verification

`npm test` uses in-memory SQLite, mocked Discord and OpenAI, and Fastify injection. For live acceptance, use a test guild with two ordinary members, a manager, two text channels and synthetic conversations. Verify that denying Read Message History to either member or bot removes that channel, and revoking access during a job prevents delivery. Verify the second user cannot see the first user's brief. Test allowlist changes, member search, a two-window comparison, source navigation, copying, cancellation, mobile layout, keyboard focus and restart/reconnect. Repeat against the production database driver. Check for Message Content approval if history contains only empty metadata.

Official references: [Activity launch and SDK authentication](https://docs.discord.com/developers/activities/how-activities-work), [first Activity](https://docs.discord.com/developers/activities/building-an-activity), [instance verification](https://docs.discord.com/developers/resources/application#get-application-activity-instance), [networking](https://docs.discord.com/developers/activities/development-guides/networking), [permission precedence](https://docs.discord.com/developers/topics/permissions), [Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs).
