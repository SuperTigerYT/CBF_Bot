import { z } from "zod";

export const id = z.string().regex(/^[1-9]\d{16,19}$/);
const count = z.int().min(1).max(1000);
export const settings = z
  .strictObject({
    defaultCount: count,
    maxCount: count,
    includeBots: z.boolean(),
    allowed: z.array(id).max(500),
    model: z.string().min(1),
    detail: z.enum(["brief", "normal", "detailed"]),
  })
  .refine(
    (s) =>
      s.defaultCount <= s.maxCount &&
      new Set(s.allowed).size === s.allowed.length,
  );
export type Settings = z.infer<typeof settings>;
const base = { channel: id, count };
export const request = z.discriminatedUnion("mode", [
  z.strictObject({ ...base, mode: z.literal("recent") }),
  z.strictObject({ ...base, mode: z.literal("compare") }),
  z.strictObject({
    ...base,
    mode: z.literal("topic"),
    topic: z.string().trim().min(1).max(160),
  }),
  z.strictObject({ ...base, mode: z.literal("member"), member: id }),
]);
export type RequestData = z.infer<typeof request>;
export const labels = {
  topics: "Main topics",
  discussions: "Important discussions",
  decisions: "Decisions",
  questions: "Unanswered questions",
  announcements: "Announcements",
  actions: "Action items",
  members: "Notable members",
  comparison: "Comparison",
};
const point = z.strictObject({
  text: z.string(),
  sources: z.array(z.string()),
});
export const summary = z.strictObject({
  topics: z.array(point),
  discussions: z.array(point),
  decisions: z.array(point),
  questions: z.array(point),
  announcements: z.array(point),
  actions: z.array(point),
  members: z.array(point),
  comparison: z.array(point),
});
export type Summary = z.infer<typeof summary>;
export const sections = Object.keys(labels) as (keyof Summary)[];
export const failure = z.object({
  code: z.string(),
  message: z.string(),
  retryAfter: z.number().optional(),
});
export type Failure = z.infer<typeof failure>;
const options = z.array(z.object({ id, name: z.string() }));
const range = z.object({
  from: z.string(),
  to: z.string(),
  scanned: z.int(),
  used: z.int(),
});
export const result = z.object({
  guild: id,
  channel: id,
  windows: z.array(range),
  omitted: z.array(z.string()),
  summary,
});
export type Result = z.infer<typeof result>;
export const status = z.discriminatedUnion("state", [
  z.object({ state: z.literal("running"), progress: z.string() }),
  z.object({ state: z.literal("done"), result }),
  z.object({ state: z.literal("failed"), error: failure }),
  z.object({ state: z.literal("cancelled") }),
]);
export type Status = z.infer<typeof status>;
const job = z.object({ job: z.uuid() });
const config = z.object({
  settings,
  models: z.array(z.string()),
  channels: options,
});
export const api = {
  token: [
    z.strictObject({
      code: z.string().min(1).max(512),
      instance: z.string().regex(/^[\w-]{1,256}$/),
    }),
    z.object({ session: z.string(), accessToken: z.string(), user: id }),
  ],
  channels: [
    z.strictObject({}),
    z.object({
      channels: options,
      manage: z.boolean(),
      defaultCount: count,
      maxCount: count,
    }),
  ],
  members: [
    z.strictObject({ channel: id, query: z.string().trim().min(1).max(64) }),
    options,
  ],
  create: [request, job],
  progress: [job, status],
  cancel: [job, status],
  settings: [z.strictObject({}), config],
  update: [settings, config],
} as const;
export type Route = keyof typeof api;
export type Input<K extends Route> = z.input<(typeof api)[K][0]>;
export type Output<K extends Route> = z.output<(typeof api)[K][1]>;
