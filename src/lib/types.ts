export type Doc = {
  id: string;
  name: string;
  path: string;
  size: string;
  format: string;
  magic: string;
  modified: string;
  created: string;
  permissions: string;
  key: string;
  changed: boolean;
};
export type Row = Record<string, string | number | boolean | null>;
export type Structure = {
  format: string;
  arch: string;
  bits: number;
  endian: string;
  entry: string;
  headers: Row[];
  regions?: Row[];
  sections: Row[];
  imports: Row[];
  exports: Row[];
  resources: Row[];
  warnings: string[];
};
export type Page = {
  rows: Row[];
  total: number;
  incomplete: boolean;
  summary: Row;
  histogram?: number[];
};
export type Job = {
  id: string;
  other?: string | null;
  doc: string;
  kind: string;
  status: "Queued" | "Running" | "Completed" | "Failed" | "Cancelled";
  progress: number | null;
  error: string | null;
  duration: number;
  started: number;
};
export type Note = {
  id: string;
  offset: string;
  length: string;
  body: string;
  color: string;
};
export type Recent = { id: string; name: string; path: string };
export type Workspace = { id: string; name: string };
export type Rule = {
  id: string;
  compileError?: string;
  name: string;
  source: string;
  checksum: string;
  updated: string;
  enabled: boolean;
  warnings: string[];
  rules: Row[];
  disabled: string[];
};
export type Session = {
  tabs: { key: string; offset: string; view: string }[];
  active: string;
  layout: Layout;
};
export type Layout = {
  side: number;
  right: number;
  bottom: number;
  split: "none" | "vertical" | "horizontal";
  ratio: number;
};
export type Boot = {
  recent: Recent[];
  spaces: Workspace[];
  workspace: Workspace;
  settings: Partial<Preferences>;
  session: Session | null;
};
export type Preferences = {
  lang: "en" | "vi";
  theme: "dark" | "light" | "system";
  font: string;
  fontSize: number;
  dense: boolean;
  accent: string;
  motion: boolean;
  bpr: number;
  upper: boolean;
  decimal: boolean;
  little: boolean;
  workers: number;
  cache: number;
  limit: number;
  restore: boolean;
  recent: boolean;
  auto: boolean;
  learn: boolean;
  redteam: boolean;
};
