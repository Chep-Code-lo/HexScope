import { invoke, isTauri } from "@tauri-apps/api/core";
import type {
  Boot,
  Recent,
  Doc,
  Job,
  Page,
  Rule,
  Note,
  Structure,
  Session,
  Preferences,
  Row,
} from "./types";
type Commands = {
  validate: [{ id: string }, void];
  boot: [undefined, Boot];
  list_recent_files: [undefined, Recent[]];
  initial: [undefined, Doc[]];
  pick: [{ multiple: boolean }, Doc[]];
  recent: [{ key: string }, Doc];
  release: [{ id: string }, void];
  refresh: [{ id: string }, Doc];
  read: [{ id: string; offset: string; length: number }, ArrayBuffer];
  structure: [{ id: string }, Structure];
  inspect: [{ id: string; offset: string; little: boolean }, Row];
  start: [{ id: string; kind: string; options: Record<string, unknown> }, Job];
  poll: [{ job: string }, Job];
  adjacent_change: [
    { job: string; offset: string; forward: boolean },
    [number, string] | null,
  ];
  cancel: [{ job: string }, void];
  page: [{ job: string; skip: number; take: number }, Page];
  settings: [{ value: Preferences }, void];
  save_session: [{ workspace: string; value: Session }, void];
  workspace: [{ action: string; value: string }, Boot];
  notes: [{ id: string; change?: Note; remove?: string }, Note[]];
  rules: [{ action: string; id?: string; rule?: string }, Rule[] | null];
  report: [
    {
      id: string;
      format: string;
      fields: string[];
      jobs: string[];
      table: string;
    },
    boolean,
  ];
  modules: [undefined, Row[]];
  clear_cache: [undefined, void];
  verify: [{ id: string }, Row];
};
export function call<K extends keyof Commands>(
  cmd: K,
  args?: Commands[K][0],
): Promise<Commands[K][1]> {
  if (!isTauri())
    return Promise.reject(
      new Error("Desktop runtime required · pnpm tauri dev"),
    );
  return invoke(cmd, args);
}
export const native = isTauri();
export const size = (n: string | number | bigint) => {
  const v = Number(n);
  const i = Math.min(5, Math.max(0, Math.floor(Math.log2(v || 1) / 10)));
  return (
    (v / 1024 ** i).toLocaleString("en-US", { maximumFractionDigits: 2 }) +
    " " +
    ["B", "KiB", "MiB", "GiB", "TiB", "PiB"][i]
  );
};
export const hex = (v: bigint | string | number, width = 8) =>
  BigInt(v).toString(16).toUpperCase().padStart(width, "0");
export function parseOffset(v: string, end: bigint) {
  const s = v.trim();
  if (!/^(0x[a-f0-9]+|[0-9]+)$/i.test(s)) return null;
  const n = BigInt(s);
  return n < end ? n : null;
}
