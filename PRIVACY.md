# Privacy Policy

**Channel Brief** ("the App") · Last updated: December 16, 2026

This policy explains what data the App handles. Replace `fidelwickstroo@gmail.com` and `wickfv` before publishing, and have it reviewed by a qualified lawyer for your jurisdiction.

## 1. Who we are

The App is operated by wickfv ("we", "us"). Contact: fidelwickstroo@gmail.com.

## 2. What the App does

Channel Brief is a Discord Activity that lets a server member request a private, cited summary of recent messages from channels that both the member and the App's bot can read.

## 3. Data we handle

**Discord account data.** Via Discord's `identify` scope: your Discord user ID, username, and display details. Used to verify who you are and your permissions in the server. Session data is held in memory only and expires after 15 minutes.

**Server settings.** For each server we store one settings row (server ID, selected model, optional source-channel allowlist). This is the only data written to our database.

**Message content (transient).** When you start a brief, the App reads the selected messages through Discord's API and sends them to OpenAI for analysis. This includes message text, message and author IDs, author names, timestamps, reply IDs, attachment file names and embed summaries. Message content is **not** saved to our database. Job state and results are held in memory, expire five minutes after completion, and are lost on restart.

**Technical data.** Our hosting and network infrastructure may process IP addresses to deliver the service and enforce rate limits. We do not log request or response bodies.

## 4. How we use data

Only to authenticate you, verify permissions, generate the summary you requested, enforce limits, and keep the service secure. We do not sell data, use it for advertising, or use it to train models.

## 5. Third-party processors

- **Discord** – the platform the App runs on, governed by Discord's own [Privacy Policy](https://discord.com/privacy).
- **OpenAI** – receives the selected message data to produce summaries via the Responses API with `store: false`. This does not guarantee zero retention by OpenAI; see [OpenAI data controls](https://platform.openai.com/docs/guides/your-data) and its privacy policy.
- **Hosting / database providers** – host the server and the settings database.

## 6. Retention

- Sessions: up to 15 minutes. Jobs: up to 5 minutes. Finished results: 5 minutes after completion.
- Server settings: until a server manager changes them, the App is removed, or you request deletion.
- A user who has viewed a result may keep or copy it; we cannot recall it.

## 7. Your choices and rights

Depending on where you live, you may have rights to access, correct, or delete your data, or to object to processing. Because we do not store message content or user profiles, most data is gone automatically. To request deletion of server settings or ask any privacy question, contact fidelwickstroo@gmail.com. You can also remove the App from your server at any time and revoke its authorization in Discord's settings.

Server administrators are responsible for informing their members that the App may process channel messages and for having a lawful basis to do so.

## 8. Security

Secrets are kept server-side, requests are verified against Discord, and access is re-checked against current channel permissions. No system is perfectly secure.

## 9. Children

The App is not directed to children under 13 (or the minimum age in your country) and must be used only in accordance with Discord's age requirements.

## 10. Changes

We may update this policy and will change the date above. Continued use means you accept the updated policy.

## 11. Contact

fidelwickstroo@gmail.com
