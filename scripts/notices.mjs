import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { execFileSync } from "node:child_process";

// Use the resolved local trees. Keep machine-specific paths out of the output.
function load(exe, args) {
  return JSON.parse(
    execFileSync(exe, args, {
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024,
      windowsHide: true,
    }),
  );
}
const rust = load("cargo", [
  "metadata",
  "--offline",
  "--locked",
  "--format-version",
  "1",
  "--filter-platform",
  "x86_64-pc-windows-msvc",
]);
const cli = process.env.npm_execpath;
const viaNode = cli && /\.[cm]?js$/i.test(cli);
const js = load(viaNode ? process.execPath : (cli ?? "pnpm"), [
  ...(viaNode ? [cli] : []),
  "licenses",
  "list",
  "--prod",
  "--json",
]);
const inventory = [],
  texts = new Map();
function record(label, license, root) {
  inventory.push(label + " | " + license);
  for (const e of readdirSync(root, { withFileTypes: true })) {
    if (
      !e.isFile() ||
      !/^(license|licence|copying|notice|copyright|ofl|unlicense)([-_.]|$)/i.test(
        e.name,
      )
    )
      continue;
    const text = readFileSync(join(root, e.name), "utf8")
      .replace(/\r/g, "")
      .trim();
    if (!text || text.includes("\0")) continue;
    const names = texts.get(text) ?? new Set();
    names.add(label);
    texts.set(text, names);
  }
}
for (const item of rust.packages) {
  if (!item.source) continue;
  const root = dirname(item.manifest_path);
  record("Cargo " + item.name + " " + item.version, item.license, root);
  if (item.name === "capstone-sys")
    record(
      "Capstone native sources",
      "BSD + LLVM notices",
      join(root, "capstone"),
    );
}
for (const list of Object.values(js)) {
  for (const item of list)
    record(
      "npm " + item.name + " " + item.versions.join(", "),
      item.license,
      item.paths[0],
    );
}
let sections = [
  "HexScope 0.1.0 | Third-party software\n\nWindows x64 Cargo resolution including build and test dependencies, and pnpm production dependencies. The inventory can include packages absent from the final binary. License expressions come from the installed package metadata. Available top-level license and notice files are grouped below by identical content.",
  inventory.sort().join("\n"),
];
for (const [text, names] of texts)
  sections.push([...names].sort().join("\n") + "\n\n" + text);
writeFileSync(
  "docs/licenses/third-party.txt",
  sections.join("\n\n" + "=".repeat(72) + "\n\n") + "\n",
);
console.info(
  inventory.length,
  "dependency records,",
  texts.size,
  "distinct notice texts",
);
