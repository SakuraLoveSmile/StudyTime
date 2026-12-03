#!/usr/bin/env node
// Renders a design package's target frames, annotated overviews and element inventory from
// canvas/reference.html with headless Chrome. The frame matrix comes from frames/manifest.js.
// This file is copied into every package as tools/render-targets.mjs (ui-design-handoff skill).
//
//   node tools/render-targets.mjs --baseline   write frames/target/, frames/annotated/ and inventory/inventory.json
//   node tools/render-targets.mjs --check      verify only: canvas data = fixture, frame heights = inventory,
//                                              no horizontal overflow, every target PNG present at the right size
//   node tools/render-targets.mjs [--out dir]  re-render targets into frames/rerender/ (or dir), e.g. on the machine
//                                              that captures the implementation, so fonts and anti-aliasing match
// Options: --package <dir> (default: the folder above this script), --only <family.state prefix>, --chrome <path>
//
// Re-rendering may change rasterization only. A height change is a layout change: stop and report it.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";

const args = process.argv.slice(2);
const option = (name) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
};
const pkg = resolve(option("--package") ?? join(dirname(fileURLToPath(import.meta.url)), ".."));
const mode = args.includes("--baseline") ? "baseline" : args.includes("--check") ? "check" : "rerender";
const only = option("--only");
const chrome =
  option("--chrome") ??
  process.env.CHROME ??
  (process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : "google-chrome");

export function readManifest(packageDir) {
  const file = join(packageDir, "frames", "manifest.js");
  if (!existsSync(file)) throw new Error(`missing ${file}`);
  const text = readFileSync(file, "utf8");
  const anchor = text.indexOf("FRAMES_MANIFEST");
  if (anchor < 0) throw new Error(`${file}: expected window.FRAMES_MANIFEST = {...}`);
  const json = text.slice(text.indexOf("{", anchor), text.lastIndexOf("}") + 1);
  try {
    return JSON.parse(json);
  } catch (error) {
    throw new Error(`${file}: the object after window.FRAMES_MANIFEST must be valid JSON (${error.message})`);
  }
}

// The canvas keeps its data in <script type="application/json" id="canvas-data">.
// Older canvases used `const DATA = {...};` instead; both are read.
export function readCanvasData(html) {
  const block = html.match(/<script type="application\/json" id="canvas-data">([\s\S]*?)<\/script>/);
  if (block) return JSON.parse(block[1]);
  const start = html.indexOf("const DATA = ");
  if (start < 0) return undefined;
  const from = start + "const DATA = ".length;
  return new Function(`return (${html.slice(from, html.indexOf("\n};", from) + 2)});`)();
}

export function expectedFrames(manifest) {
  const list = [];
  for (const family of manifest.families) {
    for (const state of family.states ?? manifest.states) {
      for (const theme of family.themes ?? manifest.themes ?? ["dark", "light"]) {
        list.push({ family, state, theme, key: `${family.name}.${state}`, file: `${family.name}.${state}.${theme}.png` });
      }
    }
  }
  return list;
}

export function pngSize(file) {
  const bytes = readFileSync(file);
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

function main() {
  const manifest = readManifest(pkg);
  const dpr = manifest.dpr ?? 2;
  const canvas = join(pkg, manifest.canvas ?? "canvas/reference.html");
  const html = readFileSync(canvas, "utf8");
  const problems = [];

  const data = readCanvasData(html);
  const fixtureFile = join(pkg, "fixtures", "canvas-data.json");
  if (data === undefined) problems.push("canvas has no #canvas-data block");
  else if (!existsSync(fixtureFile)) problems.push("missing fixtures/canvas-data.json");
  else if (!isDeepStrictEqual(JSON.parse(JSON.stringify(data)), JSON.parse(readFileSync(fixtureFile, "utf8")))) {
    problems.push("canvas data differs from fixtures/canvas-data.json");
  }

  const inventoryFile = join(pkg, "inventory", "inventory.json");
  const baseline = existsSync(inventoryFile) ? JSON.parse(readFileSync(inventoryFile, "utf8")) : {};
  if (mode !== "baseline" && !existsSync(inventoryFile)) problems.push("missing inventory/inventory.json (run --baseline first)");

  const out =
    mode === "baseline" ? join(pkg, "frames", "target") : mode === "rerender" ? resolve(option("--out") ?? join(pkg, "frames", "rerender")) : null;
  const profile = mkdtempSync(join(tmpdir(), "ui-canvas-"));
  const common = ["--headless=new", "--disable-gpu", "--hide-scrollbars", `--user-data-dir=${profile}`, "--virtual-time-budget=2000"];
  const url = (query) => `${pathToFileURL(canvas).href}?${query}`;
  const unescape = (text) => text.replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  const retry = (task) => {
    try {
      return task();
    } catch {
      return task(); // headless Chrome occasionally fails to start; one retry
    }
  };
  const dump = (query, width) => {
    const dom = execFileSync(chrome, [...common, `--window-size=${width},900`, "--dump-dom", url(`${query}&dump=1`)], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      maxBuffer: 64 << 20,
    });
    const match = dom.match(/<pre id="dump">([\s\S]*?)<\/pre>/);
    if (!match) throw new Error(`no dump for ${query}`);
    return JSON.parse(unescape(match[1]));
  };
  const shot = (query, width, height, file) =>
    execFileSync(chrome, [...common, `--force-device-scale-factor=${dpr}`, `--window-size=${width},${height}`, `--screenshot=${file}`, url(query)], {
      stdio: "ignore",
    });

  const inventory = {};
  let shots = 0;
  try {
    if (out) mkdirSync(out, { recursive: true });
    const seen = new Set();
    for (const frame of expectedFrames(manifest)) {
      if (only && !frame.key.startsWith(only)) continue;
      const { family, state, key } = frame;
      if (!seen.has(key)) {
        seen.add(key);
        const rendered = retry(() => dump(`view=new&state=${state}&${family.query}`, family.width)).frames[0];
        inventory[key] = rendered;
        if (rendered.scrollW > rendered.clientW || rendered.overflow.length) problems.push(`${key}: horizontal overflow (${rendered.overflow.join(", ")})`);
        if (mode !== "baseline" && rendered.height !== baseline[key]?.height) {
          problems.push(`${key}: height ${rendered.height}, inventory.json says ${baseline[key]?.height}`);
        }
      }
      const height = inventory[key].height;
      if (mode === "check") {
        const file = join(pkg, "frames", "target", frame.file);
        if (!existsSync(file)) problems.push(`missing frames/target/${frame.file}`);
        else {
          const size = pngSize(file);
          if (size.width !== family.width * dpr || size.height !== height * dpr) {
            problems.push(`frames/target/${frame.file}: ${size.width}×${size.height}, expected ${family.width * dpr}×${height * dpr}`);
          }
        }
        continue;
      }
      retry(() => shot(`view=new&state=${state}&theme=${frame.theme}&${family.query}`, family.width, height, join(out, frame.file)));
      shots++;
    }

    if (mode === "baseline" && manifest.annotated && !only) {
      const dir = join(pkg, "frames", "annotated");
      mkdirSync(dir, { recursive: true });
      const { width = 1088, theme = "dark", frames = [] } = manifest.annotated;
      for (const item of frames) {
        const [view, state] = item.split(".");
        const pageH = retry(() => dump(`view=${view}&state=${state}&notes=on`, width)).pageH;
        retry(() => shot(`view=${view}&state=${state}&notes=on&theme=${theme}&still=1`, width, pageH, join(dir, `${view}.${state}.${theme}.png`)));
        shots++;
      }
    }

    if (mode === "baseline" && !only) {
      mkdirSync(join(pkg, "inventory"), { recursive: true });
      writeFileSync(inventoryFile, `${JSON.stringify(inventory, null, 1)}\n`);
    } else if (mode === "rerender") {
      writeFileSync(join(out, "inventory.json"), `${JSON.stringify(inventory, null, 1)}\n`);
    }
  } finally {
    rmSync(profile, { recursive: true, force: true });
  }

  console.log(JSON.stringify({ mode, out, frames: Object.keys(inventory).length, shots, problems }, null, 1));
  if (problems.length) process.exitCode = 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
