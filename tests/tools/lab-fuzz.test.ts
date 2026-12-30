// [LDB-FZ13] What the nightly differential fuzzer (scripts/lab/fuzz) needs to give a verdict at all: both sides draw the same
// randomness, the runner reaches its report, and the payloads it writes cover every shape sample. The fuzz itself runs nightly
// (LDB-FZ12); these are the parts that broke it for five weeks without a line pointing at the cause.
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
// @ts-expect-error -- plain JS, no types
import { fuzzCorpus, payloadFields } from "../../scripts/lab/fuzz/corpus.mjs";

const DB_ROOT = path.resolve(import.meta.dirname, "..", "..");
const LAB = path.join(DB_ROOT, "scripts/lab/fuzz");

function tsFiles(dir: string): string[] {
  return fs.readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".ts")).map((f) => path.join(dir, f));
}

/** The unseeded random sources a module takes: node:crypto's, by any import form (named, renamed, default, namespace, re-export, require), and Math.random. */
export function nodeRandomSources(source: string): string[] {
  const out: string[] = [];
  for (const m of source.matchAll(/(?:import|export)\s+([^;]*?)\s+from\s+["'](?:node:)?crypto["']/g)) {
    const clause = m[1]!;
    if (/^type\s/.test(clause)) continue; // types only
    if (!clause.startsWith("{")) out.push(clause); // a whole-module import can reach any of them
    for (const name of clause.matchAll(/\b(random\w+|getRandomValues|webcrypto|generateKey\w*)\b/g)) out.push(name[1]!);
  }
  // comments go by the compiler, not by a pattern: a route string such as "/v1/*" would open a comment that never closes
  if (/\bMath\.random\b/.test(source) && /\bMath\.random\b/.test(ts.transpileModule(source, { compilerOptions: { removeComments: true, target: ts.ScriptTarget.ESNext } }).outputText)) out.push("Math.random");
  if (/(?:require|import)\(\s*["'](?:node:)?crypto["']\s*\)/.test(source)) out.push("dynamic import");
  return out;
}

describe("the differential fuzzer can give a verdict", () => {
  it("[LDB-FZ13] the app takes randomness from the global crypto only, never from node:crypto", () => {
    // the Lambda entry mints before the app runs and is not in the lab; the lab server is what seeds; the replica's jitter has its own source
    const EXEMPT = new Set(["src/platform/lambda.ts", "src/platform/node-lab-server.ts"]);
    const files = tsFiles(path.join(DB_ROOT, "src")).map((f) => path.relative(DB_ROOT, f)).filter((f) => !EXEMPT.has(f));
    expect(files.length).toBeGreaterThan(50);
    const found = files.flatMap((f) => nodeRandomSources(fs.readFileSync(path.join(DB_ROOT, f), "utf8")).filter((s) => !(s === "Math.random" && f.startsWith("src/replica/"))).map((s) => `${f}: ${s}`));
    expect(found).toEqual([]);
  });

  it("[LDB-FZ13] the scan sees every import form", () => {
    expect(nodeRandomSources(`import { createHash, randomUUID } from "node:crypto";`)).toEqual(["randomUUID"]);
    expect(nodeRandomSources(`import {\n  randomBytes as rb,\n} from "crypto";`)).toEqual(["randomBytes"]);
    expect(nodeRandomSources(`import crypto from "node:crypto";`)).toEqual(["crypto"]);
    expect(nodeRandomSources(`import * as c from 'node:crypto';`)).toEqual(["* as c"]);
    expect(nodeRandomSources(`const c = await import("node:crypto");`)).toEqual(["dynamic import"]);
    expect(nodeRandomSources(`export { randomUUID } from "node:crypto";`)).toEqual(["randomUUID"]);
    expect(nodeRandomSources(`const j = Math.random();`)).toEqual(["Math.random"]);
    expect(nodeRandomSources(`app.use("/v1/*", h);\nconst j = Math.random();`)).toEqual(["Math.random"]);
    expect(nodeRandomSources(`import type { KeyObject } from "node:crypto";`)).toEqual([]);
    expect(nodeRandomSources(`// not Math.random\nimport { createHash } from "node:crypto";`)).toEqual([]);
  });

  it("[LDB-FZ13] every name the fuzzer's scripts use exists (an undefined one crashed the runner before its report)", () => {
    const files = fs.readdirSync(LAB).filter((f) => f.endsWith(".mjs")).map((f) => path.join(LAB, f));
    const program = ts.createProgram(files, { allowJs: true, checkJs: true, noEmit: true, skipLibCheck: true, module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.NodeNext, target: ts.ScriptTarget.ESNext, types: ["node"] });
    const CANNOT_FIND_NAME = new Set([2304, 2552, 18004]);
    const found = files.flatMap((f) => program.getSemanticDiagnostics(program.getSourceFile(f)).filter((d) => CANNOT_FIND_NAME.has(d.code)).map((d) => `${path.basename(f)}: ${ts.flattenDiagnosticMessageText(d.messageText, " ")}`));
    expect(files.length).toBeGreaterThan(3);
    expect(found).toEqual([]);
  }, 60_000);

  it("[LDB-FZ13] the fuzzer's payloads include every emulayout shape sample, so a new field reaches it with its sample", () => {
    const corpus = fuzzCorpus(DB_ROOT) as unknown[];
    const all = new Set(corpus.map((p) => JSON.stringify(p)));
    const dir = path.join(DB_ROOT, "tests/emulayout/corpus");
    const shapes = new Set<string>();
    for (const f of fs.readdirSync(dir).filter((f) => f.endsWith(".json"))) {
      const s = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")) as { payload?: unknown };
      shapes.add(JSON.stringify(s.payload ?? s));
      expect(all.has(JSON.stringify(s.payload ?? s)), f).toBe(true);
    }
    const fields = new Set(corpus.flatMap((p) => payloadFields(p) as string[]));
    for (const f of ["keys.char", "combos.output", "magic.magic_keys.rules", "magic.mirrored_keys.except", "alts.fingers", "shift.pairs"]) expect(fields.has(f), f).toBe(true);
    const upstream = corpus.length - corpus.filter((p) => shapes.has(JSON.stringify(p))).length;
    expect(upstream / corpus.length).toBeGreaterThan(0.35); // shape samples are about half of the picks, whatever their number
    expect(upstream / corpus.length).toBeLessThan(0.65);
    expect(corpus).toEqual(fuzzCorpus(DB_ROOT)); // same order every time: a sequence is a pure function of its seed
  });
});
