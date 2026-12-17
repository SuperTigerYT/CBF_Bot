import { z } from "zod";
import { id } from "../shared/api.ts";
import { database } from "./db.ts";
import { application, assets } from "./app.ts";
import { discord } from "./discord.ts";
import { generator } from "./ai.ts";

const required = z.string().trim().min(1);
const env = z
  .object({
    DISCORD_CLIENT_ID: id,
    DISCORD_CLIENT_SECRET: required,
    DISCORD_BOT_TOKEN: required,
    OPENAI_API_KEY: required,
    MODELS: required.transform((v) => v.split(",")).pipe(z.array(required)),
    DATABASE: z.enum(["sqlite", "postgres"]).default("sqlite"),
    SQLITE_PATH: required.default("brief.sqlite"),
    DATABASE_URL: required.optional(),
    HOST: required.default("127.0.0.1"),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  })
  .safeParse(process.env);
if (!env.success)
  throw new Error(
    "Missing or invalid configuration: " +
      env.error.issues.map((i) => i.path.join(".")).join(", "),
  );
const e = env.data;
const c = {
  app: e.DISCORD_CLIENT_ID,
  secret: e.DISCORD_CLIENT_SECRET,
  bot: e.DISCORD_BOT_TOKEN,
};
if (e.DATABASE === "postgres" && !e.DATABASE_URL)
  throw new Error("DATABASE_URL required for postgres");
const db = await database(
  e.MODELS,
  e.DATABASE === "postgres"
    ? { postgres: required.parse(e.DATABASE_URL) }
    : { sqlite: e.SQLITE_PATH },
);
const app = await application(
  c,
  e.MODELS,
  db,
  discord(c.bot),
  generator(e.OPENAI_API_KEY),
);
assets(app, c.app);
let closing = false;
async function close() {
  if (closing) return;
  closing = true;
  try {
    await app.close();
  } finally {
    await db.close();
  }
}
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, () => {
    close().catch(() => {
      console.error("Shutdown failed");
      process.exitCode = 1;
    });
  });
try {
  console.log("Listening on", await app.listen({ host: e.HOST, port: e.PORT }));
} catch {
  await close();
  throw new Error("Could not start HTTP server. Check HOST and PORT.");
}
