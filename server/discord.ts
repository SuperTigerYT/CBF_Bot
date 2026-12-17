import {
  REST,
  Routes,
  PermissionFlagsBits as P,
  DiscordAPIError,
  HTTPError,
} from "discord.js";
import { z } from "zod";
import { id, type Settings } from "../shared/api.ts";
import { Problem, deny, retry } from "./errors.ts";

const bits = z.string().regex(/^\d+$/).transform(BigInt);
const member = z.object({
  roles: z.array(id),
  pending: z.boolean().optional(),
  communication_disabled_until: z.string().nullish(),
});
const guild = z.object({
  id,
  owner_id: id,
  roles: z.array(z.object({ id, permissions: bits })),
});
const channel = z.object({
  id,
  type: z.number(),
  name: z.string(),
  nsfw: z.boolean().optional(),
  permission_overwrites: z.array(
    z.object({ id, type: z.number(), allow: bits, deny: bits }),
  ),
});
const user = z.object({
  id,
  username: z.string(),
  bot: z.boolean().optional(),
});
const message = z.object({
  id,
  channel_id: id,
  author: user,
  timestamp: z.string(),
  content: z.string(),
  message_reference: z.object({ message_id: id.optional() }).optional(),
  attachments: z.array(z.object({ filename: z.string() })),
  embeds: z.array(
    z.object({
      title: z.string().optional(),
      description: z.string().optional(),
      fields: z
        .array(z.object({ name: z.string(), value: z.string() }))
        .optional(),
    }),
  ),
});
export type Message = z.infer<typeof message>;
export type Identity = {
  user: string;
  guild: string;
  instance: string;
  launch: string;
};
export type Credentials = { app: string; secret: string; bot: string };
export type Get = (
  path: `/${string}`,
  query?: URLSearchParams,
  signal?: AbortSignal,
) => Promise<unknown>;
export function discord(token: string): Get {
  const rest = new REST({ version: "10", timeout: 12000, retries: 2 }).setToken(
    token,
  );
  return async (path, query, signal) => {
    try {
      return await rest.get(path, { query, signal });
    } catch (e) {
      signal?.throwIfAborted();
      if (e instanceof DiscordAPIError || e instanceof HTTPError) {
        if ([403, 404].includes(e.status)) deny();
        if (e.status === 429)
          throw new Problem(429, "RATE", "Discord is busy.", 5);
      }
      throw new Problem(
        503,
        "DISCORD",
        "Discord request failed. Check bot installation and try again.",
        5,
      );
    }
  };
}
async function oauth(path: string, options: RequestInit) {
  let r: Response;
  try {
    r = await fetch("https://discord.com/api/v10/" + path, {
      ...options,
      signal: AbortSignal.timeout(12000),
    });
  } catch {
    throw new Problem(504, "OAUTH", "Discord sign-in timed out. Reconnect.", 2);
  }
  if (r.status === 429)
    throw new Problem(
      429,
      "RATE",
      "Discord sign-in rate limited.",
      Number(r.headers.get("retry-after")) || 5,
    );
  if (!r.ok)
    throw new Problem(401, "OAUTH", "Discord sign-in failed. Reconnect.");
  return r.json();
}
export async function exchange(c: Credentials, code: string) {
  const body = new URLSearchParams({
    client_id: c.app,
    client_secret: c.secret,
    grant_type: "authorization_code",
    code,
  });
  const { access_token } = z
    .object({ access_token: z.string().min(1) })
    .parse(await oauth("oauth2/token", { method: "POST", body }));
  const me = user.parse(
    await retry(() =>
      oauth("users/@me", {
        headers: { Authorization: `Bearer ${access_token}` },
      }),
    ),
  );
  return { user: me.id, accessToken: access_token };
}
export async function verify(
  get: Get,
  app: string,
  instance: string,
  uid: string,
): Promise<Identity> {
  const data = z
    .object({
      application_id: id,
      instance_id: z.string(),
      users: z.array(id),
      location: z.object({
        kind: z.string(),
        guild_id: id.nullish(),
        channel_id: id.nullish(),
      }),
    })
    .parse(await get(`/applications/${app}/activity-instances/${instance}`));
  const loc = data.location;
  if (
    data.application_id !== app ||
    data.instance_id !== instance ||
    !data.users.includes(uid)
  )
    deny();
  if (loc.kind !== "gc" || !loc.guild_id || !loc.channel_id)
    throw new Problem(
      403,
      "SERVER",
      "Launch this Activity in a server channel.",
    );
  return { instance, user: uid, guild: loc.guild_id, launch: loc.channel_id };
}
export function permissions(
  g: z.infer<typeof guild>,
  uid: string,
  m: z.infer<typeof member>,
) {
  if (m.pending) deny();
  const roles = new Set([g.id, ...m.roles]);
  const base = g.roles.reduce(
    (p, r) => (roles.has(r.id) ? p | r.permissions : p),
    0n,
  );
  const admin = g.owner_id === uid || !!(base & P.Administrator);
  const timedOut =
    m.communication_disabled_until &&
    Date.parse(m.communication_disabled_until) > Date.now();
  return {
    manage: admin || (!timedOut && !!(base & P.ManageGuild)),
    reads(c: z.infer<typeof channel>) {
      if (admin) return true;
      let p = base;
      const overwrites = c.permission_overwrites;
      function apply(items: typeof overwrites) {
        const denied = items.reduce((v, r) => v | r.deny, 0n);
        const allowed = items.reduce((v, r) => v | r.allow, 0n);
        p = (p & ~denied) | allowed;
      }
      apply(overwrites.filter((o) => o.type === 0 && o.id === g.id));
      apply(
        overwrites.filter(
          (o) => o.type === 0 && o.id !== g.id && roles.has(o.id),
        ),
      );
      apply(overwrites.filter((o) => o.type === 1 && o.id === uid));
      const both =
        P.ViewChannel |
        P.ReadMessageHistory |
        ([2, 13].includes(c.type) ? P.Connect : 0n);
      return (p & both) === both;
    },
  };
}
export async function access(
  get: Get,
  app: string,
  s: Identity,
  settings: Settings,
) {
  const [active, g, u, b, channels] = await Promise.all([
    verify(get, app, s.instance, s.user),
    get(Routes.guild(s.guild)).then((x) => guild.parse(x)),
    get(Routes.guildMember(s.guild, s.user)).then((x) => member.parse(x)),
    get(Routes.guildMember(s.guild, app)).then((x) => member.parse(x)),
    get(Routes.guildChannels(s.guild)).then((x) => z.array(channel).parse(x)),
  ]);
  if (
    active.guild !== s.guild ||
    active.launch !== s.launch ||
    g.id !== s.guild
  )
    deny();
  const human = permissions(g, s.user, u),
    bot = permissions(g, app, b);
  const common = channels.filter((c) => human.reads(c) && bot.reads(c));
  if (!common.some((c) => c.id === s.launch)) deny();
  const all = common
    .filter((c) => !c.nsfw && [0, 5, 2, 13].includes(c.type))
    .map(({ id, name }) => ({ id, name }));
  const allowed = all.filter(
    (c) => !settings.allowed.length || settings.allowed.includes(c.id),
  );
  return {
    manage: human.manage,
    all,
    allowed,
    require(cid: string) {
      if (!allowed.some((c) => c.id === cid)) deny();
    },
  };
}
export async function search(get: Get, gid: string, query: string) {
  const data = await get(
    Routes.guildMembersSearch(gid),
    new URLSearchParams({ query, limit: "25" }),
  );
  return z
    .array(z.object({ user, nick: z.string().nullish() }))
    .parse(data)
    .map(({ user, nick }) => ({
      id: user.id,
      name: nick ? `${nick} (@${user.username})` : user.username,
    }));
}
export async function history(
  get: Get,
  cid: string,
  count: number,
  signal: AbortSignal,
) {
  const messages: Message[] = [];
  const seen = new Set<string>();
  while (messages.length < count) {
    signal.throwIfAborted();
    const limit = Math.min(100, count - messages.length);
    const query = new URLSearchParams({ limit: String(limit) });
    if (messages.length) query.set("before", messages[messages.length - 1].id);
    const page = z
      .array(message)
      .max(limit)
      .parse(await get(Routes.channelMessages(cid), query, signal));
    for (const m of page) {
      if (m.channel_id !== cid || seen.has(m.id))
        throw new Problem(
          502,
          "HISTORY",
          "Discord returned inconsistent history.",
        );
      seen.add(m.id);
      messages.push(m);
    }
    if (page.length < limit) break;
  }
  return messages;
}
