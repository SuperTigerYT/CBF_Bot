import { DiscordSDK } from "@discord/embedded-app-sdk";
import {
  api,
  failure,
  type Failure,
  type Input,
  type Output,
  type Route,
} from "../shared/api.ts";

let session = "";
let sdk: DiscordSDK;
export function describe(error: unknown): Failure {
  const parsed = failure.safeParse(error);
  return parsed.success
    ? parsed.data
    : {
        code: "NETWORK",
        message:
          "Could not reach the Activity. Check your connection and try again.",
      };
}
export async function call<K extends Route>(
  name: K,
  body: Input<K>,
): Promise<Output<K>> {
  const input = api[name][0].safeParse(body);
  if (!input.success)
    throw {
      code: "INPUT",
      message: "Check the form fields and message limits.",
    };
  const response = await fetch(`/.proxy/api/${name}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(session ? { "X-Brief-Session": session } : {}),
    },
    body: JSON.stringify(input.data),
    signal: AbortSignal.timeout(30000),
    cache: "no-store",
  });
  const data: unknown = await response.json();
  if (!response.ok) throw failure.parse(data);
  return api[name][1].parse(data) as Output<K>;
}
export async function connect() {
  if (!new URLSearchParams(location.search).has("frame_id"))
    throw {
      code: "SERVER",
      message: "Open Channel Brief from the App Launcher in a Discord server.",
    };
  const client_id = document.querySelector<HTMLMetaElement>(
    'meta[name="discord-client-id"]',
  )!.content;
  sdk = new DiscordSDK(client_id, { disableConsoleLogOverride: true });
  await sdk.ready();
  if (!sdk.guildId)
    throw {
      code: "SERVER",
      message: "Open this Activity in a server, not a direct message.",
    };
  const { code } = await sdk.commands.authorize({
    client_id,
    response_type: "code",
    scope: ["identify"],
    prompt: "none",
  });
  const auth = await call("token", { instance: sdk.instanceId, code });
  const me = await sdk.commands.authenticate({
    access_token: auth.accessToken,
  });
  if (me?.user.id !== auth.user)
    throw { code: "DENIED", message: "Discord identity changed. Reconnect." };
  session = auth.session;
}
export async function openSource(url: string) {
  const result = await sdk.commands.openExternalLink({ url });
  if (!result?.opened) throw new Error("Link not opened");
}
