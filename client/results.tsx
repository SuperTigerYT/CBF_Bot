import { useState } from "react";
import { labels, sections, type Result } from "../shared/api.ts";
import { openSource } from "./api.ts";

const escapeMD = (s: string) =>
  s
    .replace(/\s+/g, " ")
    .replace(/([\\`*_{}[\]()<>#+.!|~\-])/g, "\\$1")
    .replaceAll("@", "@\u200b");
export function Results({ result: r }: { result: Result }) {
  const [notice, setNotice] = useState("");
  const link = (id: string) =>
    `https://discord.com/channels/${r.guild}/${r.channel}/${id}`;
  const cards = sections.filter((k) => r.summary[k].length);
  const ranges = r.windows.map(
    (w, i) =>
      `${i ? "Previous" : "Newest"}: ${w.scanned} scanned, ${w.used} used${w.scanned ? ` · ${new Date(w.from).toLocaleString()} – ${new Date(w.to).toLocaleString()}` : ""}`,
  );
  const markdown = [
    "# Channel Brief",
    ...ranges,
    ...r.omitted,
    ...cards.flatMap((k) => [
      `## ${labels[k]}`,
      ...r.summary[k].map(
        (p) =>
          `- ${escapeMD(p.text)} ${p.sources.map((id, i) => `[${i + 1}](${link(id)})`).join(" ")}`,
      ),
    ]),
  ].join("\n");
  async function copy() {
    try {
      await navigator.clipboard.writeText(markdown);
      setNotice("Copied Markdown.");
    } catch {
      setNotice("Select and copy the Markdown below.");
    }
  }
  return (
    <section aria-label="Summary results">
      <div className="bar">
        <h2>Your brief</h2>
        <button onClick={copy}>Copy as Markdown</button>
      </div>
      <div role="status">{notice}</div>
      {notice.startsWith("Select") && (
        <textarea
          aria-label="Markdown"
          readOnly
          value={markdown}
          onFocus={(e) => e.target.select()}
        />
      )}
      {ranges.map((x) => (
        <p key={x}>{x}</p>
      ))}
      {!!r.omitted.length && (
        <aside>
          <strong>Left out</strong>
          <ul>
            {r.omitted.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        </aside>
      )}
      {!cards.length && (
        <p role="status">
          No supported highlights for this window. Try a different filter or
          count.
        </p>
      )}
      <div className="cards">
        {cards.map((k) => (
          <article key={k}>
            <h3>{labels[k]}</h3>
            <ul>
              {r.summary[k].map((p, i) => (
                <li key={i}>
                  <bdi>{p.text}</bdi>{" "}
                  {p.sources.map((id, j) => (
                    <a
                      key={id}
                      href={link(id)}
                      aria-label={`Source ${j + 1} for ${labels[k]} point ${i + 1}`}
                      onClick={(e) => {
                        e.preventDefault();
                        void openSource(link(id)).catch(() =>
                          setNotice(
                            "Could not open Discord. Copy the source link instead.",
                          ),
                        );
                      }}
                    >
                      [{j + 1}]
                    </a>
                  ))}
                </li>
              ))}
            </ul>
          </article>
        ))}
      </div>
    </section>
  );
}
