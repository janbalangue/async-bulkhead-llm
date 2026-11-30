#!/usr/bin/env node
/* global console, URL */
/**
 * verify-pack.mjs
 *
 * Fails unless the files npm would publish are exactly the files the build
 * produces from `src/`, plus the four package files.
 *
 * `files` in package.json names the whole of `dist/`, so npm publishes
 * whatever is in that folder. A file that does not belong there is published
 * with the rest: output of a source module that no longer exists, or a copy
 * that a file-sync tool left beside a rebuilt file (`adaptive 2.cjs`).
 * `npm run build` empties `dist/` first; this check is for anything that
 * appears in it afterwards.
 *
 * Run after `npm run build`. `prepack` does both, so `npm pack` and
 * `npm publish` stop before they write a tarball that fails this check.
 */

import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("./", import.meta.url));
const SRC_DIR = join(ROOT, "src");

/** Published beside `dist/`. npm adds package.json to every tarball. */
const PACKAGE_FILES = ["CHANGELOG.md", "LICENSE", "README.md", "package.json"];

/** What the three builds emit for one source module `src/<module>.ts`. */
const OUTPUTS = [
  ["esm", ".js"],
  ["esm", ".js.map"],
  ["cjs", ".cjs"],
  ["cjs", ".cjs.map"],
  ["types", ".d.ts"],
  ["types", ".d.ts.map"],
];

/** Every source module under `dir`, as a `/`-separated path without `.ts`. */
function sourceModules(dir) {
  const found = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      found.push(...sourceModules(path));
    } else if (entry.isFile() && entry.name.endsWith(".ts")) {
      found.push(
        relative(SRC_DIR, path).slice(0, -".ts".length).split(sep).join("/"),
      );
    }
  }
  return found;
}

/**
 * The paths npm would put in the tarball. `--ignore-scripts` keeps this from
 * running `prepack` again, which is where this check is called from.
 */
function packedFiles() {
  const args = ["pack", "--dry-run", "--json", "--ignore-scripts"];
  // Inside an npm script, reuse the npm that is running it.
  const npmCli = process.env.npm_execpath;
  const stdout =
    npmCli !== undefined && /\.[cm]?js$/.test(npmCli)
      ? execFileSync(process.execPath, [npmCli, ...args], {
          cwd: ROOT,
          encoding: "utf8",
        })
      : execFileSync("npm", args, {
          cwd: ROOT,
          encoding: "utf8",
          shell: process.platform === "win32",
        });
  // npm 10 prints an array with one entry for the package. npm 12 prints an
  // object keyed by the package name.
  const listing = JSON.parse(stdout);
  const [tarball] = Array.isArray(listing) ? listing : Object.values(listing);
  return tarball.files.map((file) => file.path);
}

const modules = sourceModules(SRC_DIR);
const expected = new Set(PACKAGE_FILES);
for (const module of modules) {
  for (const [folder, extension] of OUTPUTS) {
    expected.add(`dist/${folder}/${module}${extension}`);
  }
}

const packed = new Set(packedFiles());
const unexpected = [...packed].filter((path) => !expected.has(path)).sort();
const missing = [...expected].filter((path) => !packed.has(path)).sort();

if (unexpected.length > 0 || missing.length > 0) {
  if (unexpected.length > 0) {
    console.error(
      `${unexpected.length} file(s) would be published that the build does not produce:`,
    );
    for (const path of unexpected) console.error(`  ${path}`);
  }
  if (missing.length > 0) {
    console.error(`${missing.length} file(s) the build produces are missing:`);
    for (const path of missing) console.error(`  ${path}`);
  }
  console.error(
    "Run `npm run build` to rebuild dist/ from empty, then check again.",
  );
  process.exit(1);
}

console.log(
  `PASS ${packed.size} files to publish: ${OUTPUTS.length} for each of ` +
    `${modules.length} source modules, and ${PACKAGE_FILES.length} package files`,
);
