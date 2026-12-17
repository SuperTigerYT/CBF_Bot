import { setTimeout as sleep } from "node:timers/promises";
import type { Failure } from "../shared/api.ts";

export class Problem extends Error {
  status: number;
  body: Failure;
  constructor(
    status: number,
    code: string,
    message: string,
    retryAfter?: number,
  ) {
    super(message);
    this.status = status;
    this.body = { code, message, retryAfter };
  }
}
export function deny(): never {
  throw new Problem(
    403,
    "DENIED",
    "Access denied. Check server membership, Activity participation, channel permissions and server settings.",
  );
}
export function expired(): never {
  throw new Problem(
    401,
    "SESSION",
    "Session expired or server restarted. Reconnect to Discord.",
  );
}
export function problem(e: unknown) {
  if (e instanceof Problem) return e;
  console.error("Internal error", e instanceof Error ? e.name : "unknown");
  return new Problem(500, "INTERNAL", "Request failed. Try again later.");
}
export async function retry<T>(
  fn: () => Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  for (let i = 0; ; i++) {
    signal?.throwIfAborted();
    try {
      return await fn();
    } catch (e) {
      if (
        !(e instanceof Problem) ||
        ![429, 502, 503, 504].includes(e.status) ||
        i >= 2 ||
        (e.body.retryAfter ?? 0) > 15
      )
        throw e;
      await sleep(
        Math.max(500 * 2 ** i, (e.body.retryAfter ?? 0) * 1000) +
          Math.random() * 300,
        undefined,
        { signal },
      );
    }
  }
}
