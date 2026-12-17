import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import type { Failure, Output, RequestData, Settings } from "../shared/api.ts";
import { call, connect, describe } from "./api.ts";
import { Results } from "./results.tsx";
import "./style.css";

function ErrorBox({ error: e }: { error: Failure }) {
  return (
    <aside role="alert">
      <strong>
        {e.code === "DENIED" ? "Permission denied" : "Unable to continue"}
      </strong>
      <p>
        {e.message} {e.retryAfter ? `Retry in ${e.retryAfter}s.` : ""}
      </p>
      <button onClick={() => location.reload()}>Reconnect</button>
    </aside>
  );
}
function Preferences({
  config,
  onSave,
}: {
  config: Output<"settings">;
  onSave: (s: Settings) => Promise<void>;
}) {
  const [s, set] = useState(config.settings);
  const [busy, wait] = useState(false);
  const [error, fail] = useState<Failure>();
  async function save() {
    wait(true);
    fail(undefined);
    try {
      await onSave(s);
    } catch (e) {
      fail(describe(e));
    } finally {
      wait(false);
    }
  }
  const choices = [
    ...config.channels,
    ...s.allowed
      .filter((id) => !config.channels.some((c) => c.id === id))
      .map((id) => ({ id, name: `Unavailable channel ${id}` })),
  ];
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <h2>Server settings</h2>
      <fieldset disabled={busy}>
        <div className="row">
          {(["defaultCount", "maxCount"] as const).map((k) => (
            <label key={k}>
              {k === "defaultCount" ? "Default count" : "Maximum per window"}
              <input
                type="number"
                min="1"
                max={k === "defaultCount" ? s.maxCount : 1000}
                required
                value={s[k] || ""}
                onChange={(e) => set({ ...s, [k]: Number(e.target.value) })}
              />
            </label>
          ))}
        </div>
        <label className="check">
          <input
            type="checkbox"
            checked={s.includeBots}
            onChange={(e) => set({ ...s, includeBots: e.target.checked })}
          />
          Include bot messages
        </label>
        <div className="row">
          <label>
            Model
            <select
              required
              value={config.models.includes(s.model) ? s.model : ""}
              onChange={(e) => set({ ...s, model: e.target.value })}
            >
              <option value="" disabled>
                Select an available model
              </option>
              {config.models.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          </label>
          <label>
            Detail
            <select
              value={s.detail}
              onChange={(e) =>
                set({ ...s, detail: e.target.value as Settings["detail"] })
              }
            >
              {["brief", "normal", "detailed"].map((d) => (
                <option key={d}>{d}</option>
              ))}
            </select>
          </label>
        </div>
        <fieldset>
          <legend>
            Allowed channels · none selected allows all readable channels
          </legend>
          {!choices.length && <p>No readable channels available.</p>}
          {choices.map((c) => (
            <label key={c.id} className="check">
              <input
                type="checkbox"
                checked={s.allowed.includes(c.id)}
                onChange={(e) =>
                  set({
                    ...s,
                    allowed: e.target.checked
                      ? [...s.allowed, c.id]
                      : s.allowed.filter((id) => id !== c.id),
                  })
                }
              />
              {c.name}
            </label>
          ))}
        </fieldset>
        <button className="primary">
          {busy ? "Saving…" : "Save settings"}
        </button>
      </fieldset>
      {error && <ErrorBox error={error} />}
    </form>
  );
}
function Compose({
  data,
  onStart,
}: {
  data: Output<"channels">;
  onStart: (id: string) => void;
}) {
  const [channel, choose] = useState(data.channels[0]?.id ?? "");
  const [count, setCount] = useState(data.defaultCount);
  const [mode, select] = useState<RequestData["mode"]>("recent");
  const [text, type] = useState("");
  const [members, list] = useState<Output<"members">>();
  const [member, pick] = useState("");
  const [error, fail] = useState<Failure>();
  const [busy, wait] = useState(false);
  async function submit() {
    wait(true);
    fail(undefined);
    try {
      if (mode === "member" && !member) {
        const found = await call("members", { channel, query: text });
        list(found);
        return;
      }
      const base = { channel, count };
      const q: RequestData =
        mode === "topic"
          ? { ...base, mode, topic: text }
          : mode === "member"
            ? { ...base, mode, member }
            : { ...base, mode };
      onStart((await call("create", q)).job);
    } catch (e) {
      fail(describe(e));
    } finally {
      wait(false);
    }
  }
  function reset() {
    list(undefined);
    pick("");
    type("");
    fail(undefined);
  }
  if (!channel)
    return (
      <aside role="status">
        No channels available. You and the bot need View Channel and Read
        Message History in a channel allowed by this server.
      </aside>
    );
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <h2>New summary</h2>
      <fieldset disabled={busy}>
        <label>
          Channel
          <select
            value={channel}
            onChange={(e) => {
              choose(e.target.value);
              reset();
            }}
          >
            {data.channels.map((c) => (
              <option key={c.id} value={c.id}>
                #{c.name}
              </option>
            ))}
          </select>
        </label>
        <div className="row">
          <label>
            Mode
            <select
              value={mode}
              onChange={(e) => {
                select(e.target.value as RequestData["mode"]);
                reset();
              }}
            >
              <option value="recent">Recent</option>
              <option value="topic">Topic</option>
              <option value="member">Member</option>
              <option value="compare">Compare</option>
            </select>
          </label>
          <label>
            Messages {mode === "compare" ? "per window" : "to scan"} (1–
            {data.maxCount})
            <input
              type="number"
              required
              min="1"
              max={data.maxCount}
              value={count || ""}
              onChange={(e) => setCount(Number(e.target.value))}
            />
          </label>
        </div>
        {mode === "compare" && (
          <p>
            Compare the newest {count} messages with the {count} immediately
            before them.
          </p>
        )}
        {(mode === "topic" || mode === "member") && (
          <label>
            {mode === "topic"
              ? "Topic (contains this phrase)"
              : "Username or nickname prefix"}
            <input
              required
              maxLength={mode === "topic" ? 160 : 64}
              value={text}
              onChange={(e) => {
                reset();
                type(e.target.value);
              }}
            />
          </label>
        )}
        {mode === "member" &&
          members &&
          (members.length ? (
            <label>
              Matching member
              <select value={member} onChange={(e) => pick(e.target.value)}>
                <option value="">Select a member</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <p role="status">No members found. Try another prefix.</p>
          ))}
        <p>
          Matching messages, author details, attachment names and embed
          summaries are sent to OpenAI. Only you see your brief here. Verify
          important points against the sources.
        </p>
        <button className="primary">
          {busy
            ? "Working…"
            : mode === "member" && !member
              ? "Find member"
              : "Summarize"}
        </button>
      </fieldset>
      {error && <ErrorBox error={error} />}
    </form>
  );
}
function Job({ id, back }: { id: string; back: () => void }) {
  const [status, set] = useState<Output<"progress">>({
    state: "running",
    progress: "Starting",
  });
  const [cancel, stop] = useState(false);
  useEffect(() => {
    let active = true,
      timer: number;
    async function poll() {
      try {
        const current = await call(cancel ? "cancel" : "progress", { job: id });
        if (!active) return;
        set(current);
        if (current.state === "running") timer = window.setTimeout(poll, 3500);
      } catch (e) {
        if (!active) return;
        const error = describe(e);
        if (error.retryAfter) {
          set({
            state: "running",
            progress: `${error.message} Retrying in ${error.retryAfter}s.`,
          });
          timer = window.setTimeout(poll, error.retryAfter * 1000);
        } else set({ state: "failed", error });
      }
    }
    void poll();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [id, cancel]);
  useEffect(() => {
    if (status.state !== "done") return;
    const timer = setTimeout(
      () =>
        set({
          state: "failed",
          error: {
            code: "GONE",
            message: "Brief expired. Start a new summary.",
          },
        }),
      300000,
    );
    return () => clearTimeout(timer);
  }, [status]);
  return (
    <>
      {status.state === "running" ? (
        <section>
          <h2 role="status">{cancel ? "Cancelling…" : status.progress}</h2>
          <progress aria-label="Summary in progress" />
          <button disabled={cancel} onClick={() => stop(true)}>
            Cancel
          </button>
        </section>
      ) : (
        <>
          <button onClick={back}>New summary</button>
          {status.state === "failed" ? (
            <ErrorBox error={status.error} />
          ) : status.state === "cancelled" ? (
            <p role="status">Cancelled.</p>
          ) : (
            <Results result={status.result} />
          )}
        </>
      )}
    </>
  );
}
function App() {
  const [data, load] = useState<Output<"channels">>();
  const [prefs, edit] = useState<Output<"settings">>();
  const [job, start] = useState<string>();
  const [error, fail] = useState<Failure>();
  const [busy, wait] = useState(true);
  async function refresh(settings = false) {
    wait(true);
    fail(undefined);
    start(undefined);
    edit(undefined);
    try {
      if (settings) edit(await call("settings", {}));
      else load(await call("channels", {}));
    } catch (e) {
      fail(describe(e));
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    const timer = window.setTimeout(() => {
      fail({ code: "TIMEOUT", message: "Discord did not respond." });
      wait(false);
    }, 60000);
    void connect()
      .then(() => refresh())
      .catch((e) => {
        fail(describe(e));
        wait(false);
      })
      .finally(() => clearTimeout(timer));
    return () => clearTimeout(timer);
  }, []);
  return (
    <main>
      <header className="bar">
        <h1>
          Channel <span>Brief</span>
        </h1>
        {!busy && !job && data?.manage && (
          <button onClick={() => void refresh(!prefs)}>
            {prefs ? "New summary" : "Settings"}
          </button>
        )}
      </header>
      {busy ? (
        <p role="status">Loading Activity…</p>
      ) : error ? (
        <ErrorBox error={error} />
      ) : job ? (
        <Job id={job} back={() => void refresh()} />
      ) : prefs ? (
        <Preferences
          config={prefs}
          onSave={async (s) => {
            await call("update", s);
            await refresh();
          }}
        />
      ) : (
        data && <Compose data={data} onStart={start} />
      )}
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
