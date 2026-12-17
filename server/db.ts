import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import pg from "pg";
import { settings, type Settings } from "../shared/api.ts";
import { Problem } from "./errors.ts";

export async function database(
  models: string[],
  location: { sqlite: string } | { postgres: string },
) {
  const sql = readFileSync("server/migrations/001_settings.sql", "utf8");
  const db =
    "sqlite" in location
      ? new DatabaseSync(location.sqlite)
      : new pg.Pool({
          connectionString: location.postgres,
          connectionTimeoutMillis: 5000,
          statement_timeout: 8000,
        });
  if (db instanceof DatabaseSync) db.exec(sql);
  else {
    db.on("error", () => console.error("Idle PostgreSQL connection failed"));
    await db.query(sql);
  }
  const defaults: Settings = {
    defaultCount: 100,
    maxCount: 500,
    includeBots: false,
    allowed: [],
    model: models[0],
    detail: "normal",
  };
  const select = "SELECT settings FROM guild_settings WHERE guild_id = ";
  const insert = "INSERT INTO guild_settings(guild_id,settings) VALUES ";
  async function write(guild: string, value: Settings, replace: boolean) {
    const conflict =
      " ON CONFLICT(guild_id) DO " +
      (replace ? "UPDATE SET settings=excluded.settings" : "NOTHING");
    const args = [guild, JSON.stringify(settings.parse(value))];
    if (db instanceof DatabaseSync)
      db.prepare(insert + "(?,?)" + conflict).run(...args);
    else await db.query(insert + "($1,$2)" + conflict, args);
  }
  return {
    async get(guild: string): Promise<Settings> {
      const row =
        db instanceof DatabaseSync
          ? db.prepare(select + "?").get(guild)
          : (await db.query<{ settings: string }>(select + "$1", [guild]))
              .rows[0];
      if (!row) {
        await write(guild, defaults, false);
        return this.get(guild);
      }
      return settings.parse(JSON.parse(String(row.settings)));
    },
    async save(guild: string, value: Settings) {
      if (!models.includes(value.model))
        throw new Problem(400, "MODEL", "Select an available model.");
      await write(guild, value, true);
    },
    async close() {
      if (db instanceof DatabaseSync) db.close();
      else await db.end();
    },
  };
}
