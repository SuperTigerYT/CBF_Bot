import { randomBytes } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import Fastify from "fastify";
import rateLimit from "@fastify/rate-limit";
import {
  api,
  type Input,
  type Output,
  type Route,
  type Settings,
} from "../shared/api.ts";
import {
  access,
  exchange,
  verify,
  search,
  type Credentials,
  type Identity,
  type Get,
} from "./discord.ts";
import type { Generate } from "./ai.ts";
import { jobs, limit } from "./jobs.ts";
import { Problem, problem, deny, expired } from "./errors.ts";

type Store = {
  get: (guild: string) => Promise<Settings>;
  save: (guild: string, value: Settings) => Promise<void>;
};
export async function application(
  c: Credentials,
  models: string[],
  db: Store,
  get: Get,
  generate: Generate,
  login = exchange,
) {
  const app = Fastify({
    bodyLimit: 32768,
    requestTimeout: 20000,
    logger: false,
  });
  const sessions = new Map<string, Identity & { expires: number }>();
  const pool = jobs(get, generate);
  const rates = new Map<string, { count: number; end: number }>();
  function throttle(key: string, max: number) {
    const now = Date.now();
    let rate = rates.get(key);
    if (!rate || rate.end <= now) {
      rate = { count: 0, end: now + 60000 };
      rates.set(key, rate);
    }
    if (++rate.count > max) limit(Math.ceil((rate.end - now) / 1000));
  }
  const timer = setInterval(() => {
    pool.clean();
    for (const [k, v] of sessions)
      if (v.expires <= Date.now()) sessions.delete(k);
    for (const [k, v] of rates) if (v.end <= Date.now()) rates.delete(k);
  }, 15000).unref();
  app.addHook("onClose", async () => {
    clearInterval(timer);
    await pool.close();
    sessions.clear();
  });
  app.addHook("onRequest", async (_, reply) => {
    reply.header(
      "Content-Security-Policy",
      "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; frame-ancestors https://discord.com https://*.discord.com https://*.discordapp.com; base-uri 'none'; form-action 'none'",
    );
    reply
      .header("Cache-Control", "private, no-store")
      .header("X-Content-Type-Options", "nosniff")
      .header("Referrer-Policy", "no-referrer");
  });
  await app.register(rateLimit, {
    max: 600,
    timeWindow: "1 minute",
    errorResponseBuilder: (_, ctx) =>
      new Problem(
        429,
        "LIMIT",
        "Too many requests.",
        Math.ceil(ctx.ttl / 1000),
      ),
  });
  app.setErrorHandler((e, _, reply) => {
    const p =
      e instanceof Problem
        ? e
        : e instanceof Error && "statusCode" in e && Number(e.statusCode) < 500
          ? new Problem(400, "INPUT", "Invalid request body.")
          : problem(e);
    if (p.body.retryAfter) reply.header("Retry-After", p.body.retryAfter);
    reply.code(p.status).send(p.body);
  });
  app.setNotFoundHandler(() => {
    throw new Problem(404, "NOT_FOUND", "Not found.");
  });
  async function context(s: Identity) {
    const settings = await db.get(s.guild);
    const rights = await access(get, c.app, s, settings);
    return { s, settings, ...rights };
  }
  type Context = Awaited<ReturnType<typeof context>>;
  function route<K extends Exclude<Route, "token">>(
    name: K,
    fn: (ctx: Context, input: Input<K>) => Promise<Output<K>>,
  ) {
    app.post(`/api/${name}`, async (req) => {
      const key = req.headers["x-brief-session"];
      const s = typeof key === "string" && sessions.get(key);
      if (!s || s.expires <= Date.now()) expired();
      throttle("u" + s.user, 60);
      throttle("g" + s.guild, 240);
      const parsed = api[name][0].safeParse(req.body);
      if (!parsed.success)
        throw new Problem(
          400,
          "INPUT",
          "Check the requested fields and limits.",
        );
      const ctx = await context(s);
      if (s.expires <= Date.now()) expired();
      const value = await fn(ctx, parsed.data as Input<K>);
      return api[name][1].parse(value);
    });
  }
  app.post("/api/token", async (req) => {
    const parsed = api.token[0].safeParse(req.body);
    if (!parsed.success)
      throw new Problem(400, "INPUT", "Invalid authorization request.");
    const { instance, code } = parsed.data;
    const auth = await login(c, code);
    throttle("login" + auth.user, 8);
    const s = await verify(get, c.app, instance, auth.user);
    await context(s);
    const session = randomBytes(32).toString("hex");
    sessions.set(session, { ...s, expires: Date.now() + 900000 });
    return api.token[1].parse({ ...auth, session });
  });
  route("channels", async (ctx) => ({
    channels: ctx.allowed,
    manage: ctx.manage,
    defaultCount: ctx.settings.defaultCount,
    maxCount: ctx.settings.maxCount,
  }));
  route("members", async (ctx, q) => {
    ctx.require(q.channel);
    return search(get, ctx.s.guild, q.query);
  });
  function authorize(ctx: Context, channel: string, count: number) {
    ctx.require(channel);
    if (count > ctx.settings.maxCount)
      throw new Problem(400, "COUNT", "Count exceeds server maximum.");
    if (!models.includes(ctx.settings.model))
      throw new Problem(
        409,
        "MODEL",
        "Ask a server manager to select an available model.",
      );
  }
  route("create", async (ctx, q) => {
    authorize(ctx, q.channel, q.count);
    return pool.start(ctx.s, q, ctx.settings, async () => {
      const fresh = await context(ctx.s);
      authorize(fresh, q.channel, q.count);
      if (JSON.stringify(fresh.settings) !== JSON.stringify(ctx.settings))
        deny();
    });
  });
  for (const name of ["progress", "cancel"] as const)
    route(name, async (ctx, { job }) => {
      const j = pool.find(job, ctx.s);
      ctx.require(j.query.channel);
      if (name === "cancel") return pool.cancel(j);
      if (
        j.query.count > ctx.settings.maxCount ||
        (j.config.includeBots && !ctx.settings.includeBots)
      )
        deny();
      return j.status;
    });
  function config(ctx: Context) {
    if (!ctx.manage) deny();
    return { settings: ctx.settings, models, channels: ctx.all };
  }
  route("settings", async (ctx) => config(ctx));
  route("update", async (ctx, value) => {
    if (
      !ctx.manage ||
      value.allowed.some(
        (id) =>
          !ctx.all.some((ch) => ch.id === id) &&
          !ctx.settings.allowed.includes(id),
      )
    )
      deny();
    await db.save(ctx.s.guild, value);
    return config({ ...ctx, settings: value });
  });
  return app;
}
export function assets(
  app: Awaited<ReturnType<typeof application>>,
  clientId: string,
) {
  const root = "client/dist";
  const index = readFileSync(`${root}/index.html`, "utf8").replace(
    "DISCORD_APP_ID",
    clientId,
  );
  app.get("/", async (_, reply) => reply.type("text/html").send(index));
  for (const file of readdirSync(`${root}/assets`)) {
    if (!/^[\w.-]+\.(js|css)$/.test(file)) continue;
    const data = readFileSync(`${root}/assets/${file}`);
    app.get(`/assets/${file}`, async (_, reply) =>
      reply
        .type(file.endsWith(".js") ? "text/javascript" : "text/css")
        .send(data),
    );
  }
}
