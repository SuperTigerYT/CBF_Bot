import { randomUUID } from "node:crypto";
import {
  api,
  type RequestData,
  type Settings,
  type Status,
} from "../shared/api.ts";
import { history, type Identity, type Get } from "./discord.ts";
import { summarize, type Generate } from "./ai.ts";
import { Problem, problem } from "./errors.ts";

type Job = {
  owner: Identity;
  query: RequestData;
  status: Status;
  controller: AbortController;
  expires: number;
  config: Settings;
};
export function limit(seconds: number): never {
  throw new Problem(429, "LIMIT", "Too many requests. Please wait.", seconds);
}
export function jobs(get: Get, generate: Generate) {
  const entries = new Map<string, Job>();
  const running = new Map<Job, Promise<void>>();
  const starts: { user: string; guild: string; time: number }[] = [];
  function clean() {
    const now = Date.now();
    for (const [key, j] of entries) if (j.expires <= now) entries.delete(key);
    while (starts.length && starts[0].time <= now - 60000) starts.shift();
  }
  async function run(j: Job, check: () => Promise<void>) {
    const { query: q, owner, controller, config } = j;
    const signal = AbortSignal.any([
      controller.signal,
      AbortSignal.timeout(300000),
    ]);
    try {
      const messages = await history(
        get,
        q.channel,
        q.count * (q.mode === "compare" ? 2 : 1),
        signal,
      );
      await check();
      signal.throwIfAborted();
      const result = await summarize(
        messages,
        owner.guild,
        q,
        config,
        generate,
        signal,
        (progress) => {
          if (!signal.aborted) j.status = { state: "running", progress };
        },
      );
      signal.throwIfAborted();
      j.status = api.progress[1].parse({ state: "done", result });
    } catch (e) {
      if (!controller.signal.aborted)
        j.status = {
          state: "failed",
          error: signal.aborted
            ? { code: "TIMEOUT", message: "Job timed out. Try fewer messages." }
            : problem(e).body,
        };
    } finally {
      j.expires = Date.now() + 300000;
      running.delete(j);
    }
  }
  return {
    clean,
    start(
      owner: Identity,
      query: RequestData,
      config: Settings,
      check: () => Promise<void>,
    ) {
      clean();
      const active = [...running.keys()];
      if (
        active.length >= 12 ||
        active.some((j) => j.owner.user === owner.user) ||
        active.filter((j) => j.owner.guild === owner.guild).length >= 3
      )
        limit(5);
      if (
        entries.size >= 500 ||
        starts.filter((x) => x.user === owner.user).length >= 4 ||
        starts.filter((x) => x.guild === owner.guild).length >= 15
      )
        limit(60);
      starts.push({ user: owner.user, guild: owner.guild, time: Date.now() });
      const job = randomUUID();
      const j: Job = {
        owner,
        query,
        config,
        controller: new AbortController(),
        expires: Infinity,
        status: { state: "running", progress: "Reading Discord history" },
      };
      entries.set(job, j);
      running.set(j, run(j, check));
      return { job };
    },
    find(key: string, s: Identity) {
      clean();
      const j = entries.get(key);
      if (
        !j ||
        j.owner.user !== s.user ||
        j.owner.guild !== s.guild ||
        j.owner.instance !== s.instance
      )
        throw new Problem(
          404,
          "GONE",
          "Job expired, unavailable or server restarted. Start a new summary.",
        );
      return j;
    },
    cancel(j: Job) {
      j.controller.abort();
      j.status = { state: "cancelled" };
      return j.status;
    },
    async close() {
      for (const j of running.keys()) j.controller.abort();
      await Promise.all(running.values());
      entries.clear();
    },
  };
}
