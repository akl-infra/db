// Runs INSIDE emulayout's own runtime (bun), spawned by scripts/emulayout-compat.mjs. It imports emulayout's
// real reader entry points -- `validateSparkLayout` (src/lib/sparkSchema.ts) and `parseAkldbLayouts` /
// `ensureAkldbCatalog` (bin/akldb-cache.js) -- and the pure functions its sync publishes each record with (step 3),
// and nothing else of theirs: no sync script, no network (the catalog fetch is served from the input file by an
// injected `fetchImpl`), and its cache file is a path in a scratch directory. Usage: <runtime> emulayout-harness.mjs <emulayout-dir> <input.json>; prints one JSON
// document on stdout. Plain JavaScript on purpose: it must load under bun and under node.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const [dir, inputPath] = process.argv.slice(2);
if (!dir || !inputPath) throw new Error("usage: emulayout-harness.mjs <emulayout-dir> <input.json>");
const input = JSON.parse(readFileSync(inputPath, "utf8"));

let warnings = [];
console.warn = (...args) => warnings.push(args.join(" "));
console.log = () => {};

const cache = await import(pathToFileURL(join(dir, "bin", "akldb-cache.js")).href);
const schema = await import(pathToFileURL(join(dir, "src", "lib", "sparkSchema.ts")).href);

const message = (e) => (e instanceof Error ? e.message : String(e));
const isRecord = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);

// The functions bin/catalog-sync.js puts every record through after the reader. It calls them in a loop with no
// try/catch (416b073), so one record that throws there stops the whole sync although the reader accepted it.
let publish = null;
let publishError = null;
try {
  const load = (...p) => import(pathToFileURL(join(dir, ...p)).href);
  const [spark, transformer, codec, cyanophage] = [
    await load("bin", "akldb-spark.js"),
    await load("bin", "layout-transformer.js"),
    await load("bin", "layout-codec.js"),
    await load("bin", "cyanophage-magic.js"),
  ];
  publish = (layout) => {
    const t = transformer.transformLayout({ name: layout.name, user: layout.owner, positions: layout.keys });
    const s = spark.supplementalFromAkldbLayout(layout);
    t.updatedAt = layout.modifiedAt;
    t.cyanophageStatsNeedMagicMappings = cyanophage.cyanophageStatsNeedMagicMappings(s.analyzerMappings, t.keys);
    JSON.stringify([codec.encodeLayout(t), s.supplemental]);
  };
  for (const [name, f] of Object.entries({ a: transformer.transformLayout, b: spark.supplementalFromAkldbLayout, c: codec.encodeLayout, d: cyanophage.cyanophageStatsNeedMagicMappings })) {
    if (typeof f !== "function") throw new Error(`publish function ${name} is gone`);
  }
} catch (e) {
  publish = null;
  publishError = message(e);
}

const manaById = new Map((input.mana?.items ?? []).map((m) => [m.id, m]));
const records = [];
for (const item of input.spark.items) {
  const name = isRecord(item) && typeof item.name === "string" ? item.name : "?";
  const out = { name, status: "accepted", dropped: [], error: null };
  warnings = [];
  // 1. the sanitizer alone: what it dropped (parseAkldbLayouts only logs the drops).
  if (isRecord(item) && isRecord(item.payload)) {
    try {
      out.dropped = schema.validateSparkLayout(item.payload, "layout").dropped.map((d) => ({ path: d.path, reason: d.reason }));
    } catch (e) {
      out.error = message(e);
    }
  }
  // 2. the whole envelope through the catalog parser, one record at a time, so one failure names itself.
  if (out.error === null) {
    try {
      const mana = isRecord(item) ? manaById.get(item.id) : undefined;
      const { layouts, skipped } = cache.parseAkldbLayouts({ items: [item] }, { items: mana ? [mana] : [] });
      if (skipped > 0) {
        const line = warnings.find((w) => w.includes("skipping AKLDB layout"));
        out.error = line ? line.replace(/^\s*⚠ skipping AKLDB layout [^:]*: /, "") : "skipped by parseAkldbLayouts";
      } else if (publish) {
        // 3. what the sync does with an accepted record.
        try {
          for (const layout of layouts) publish(layout);
        } catch (e) {
          out.error = `stops the sync when published: ${message(e)}`;
        }
      }
    } catch (e) {
      out.error = message(e);
    }
  }
  if (out.error !== null) out.status = "rejected";
  else if (out.dropped.length > 0) out.status = "dropped";
  records.push(out);
}

// 4. the catalog as one unit, through ensureAkldbCatalog's own checks (meta, counts, authors), offline.
const urls = new Map([
  [cache.AKLDB_META_URL, input.meta],
  [cache.AKLDB_LAYOUTS_URL, input.spark],
  [cache.AKLDB_MANA_LAYOUTS_URL, input.mana],
  [cache.AKLDB_AUTHORS_URL, input.authors],
]);
const fetchImpl = async (url) => {
  if (!urls.has(url)) return new Response("not found", { status: 404, statusText: "Not Found" });
  return new Response(JSON.stringify(urls.get(url)), { status: 200 });
};
let catalog;
warnings = [];
try {
  const r = await cache.ensureAkldbCatalog({ force: true, fetchImpl, snapshotPath: join(input.scratch, "catalog-v1.json") });
  catalog = { ok: true, layouts: r.json.layouts.layouts.length, skipped: r.json.layouts.skipped };
} catch (e) {
  catalog = { ok: false, error: message(e) };
}
process.stdout.write(JSON.stringify({ records, catalog, publish: { ok: publish !== null, error: publishError } }) + "\n");
