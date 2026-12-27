import { useMemo, useState } from "react";
import { useT } from "../lib/i18n";
import { error } from "../stores/state";
import noticeFile from "../../docs/licenses/third-party.txt?url";

// A textarea containing the whole notice archive caused WebView2 to lay out
// more than 14,000 lines each time About opened. Keep only one page mounted.
export function Notices() {
  const t = useT();
  const [pages, setPages] = useState<string[]>([]);
  const [query, filter] = useState("");
  const [page, move] = useState(0);
  const [status, setStatus] = useState<"idle" | "loading" | "ready" | "failed">(
    "idle",
  );
  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return needle
      ? pages.filter((p) => p.toLowerCase().includes(needle))
      : pages;
  }, [query, pages]);
  async function load() {
    setStatus("loading");
    try {
      const response = await fetch(noticeFile);
      if (!response.ok) throw Error(response.statusText);
      const lines = (await response.text()).split("\n");
      const pages = [];
      for (let i = 0; i < lines.length; i += 120)
        pages.push(lines.slice(i, i + 120).join("\n"));
      setPages(pages);
      setStatus("ready");
    } catch (e) {
      setStatus("failed");
      error(e);
    }
  }
  return (
    <details
      onToggle={(e) => {
        if (e.currentTarget.open && (status === "idle" || status === "failed"))
          void load();
      }}
    >
      <summary>{t("licenses")}</summary>
      {status === "failed" ? (
        <button onClick={() => void load()}>{t("refresh")}</button>
      ) : status !== "ready" ? (
        <p role="status">{t("loading")}</p>
      ) : (
        <>
          <div className="tools my-3">
            <input
              type="search"
              data-search
              aria-label={t("find")}
              placeholder={t("find")}
              value={query}
              onChange={(e) => {
                filter(e.target.value);
                move(0);
              }}
            />
            <button disabled={page === 0} onClick={() => move(page - 1)}>
              {t("prev")}
            </button>
            <small>
              {matches.length ? page + 1 : 0} / {matches.length}
            </small>
            <button
              disabled={page + 1 >= matches.length}
              onClick={() => move(page + 1)}
            >
              {t("next")}
            </button>
          </div>
          <textarea
            key={page}
            readOnly
            className="w-full"
            rows={16}
            aria-label={t("licenses")}
            value={matches[page] ?? t("noData")}
          />
        </>
      )}
    </details>
  );
}
