// The spark/1 payloads the differential fuzzer writes from (LDB-FZ13): the frozen upstream layouts, which carry keys and combos
// only, plus every shape sample in tests/emulayout/corpus, which carries magic, alts, shift pairs and whatever a later API
// version adds. A new payload field therefore reaches the fuzzer with the sample LDB asks for anyway; nothing here names a field.
import fs from "node:fs";
import path from "node:path";

const UPSTREAM = "tests/fixtures/seed-upstream-100.dump.json";
const SHAPES = "tests/emulayout/corpus";

/**
 * Every payload, in a fixed order (a sequence is a pure function of its seed, so the order is part of the seed's meaning). The
 * generator picks uniformly, so the shape samples are repeated until they are about half of the list, which roughly doubles how
 * often a field that only one sample carries is written. It can still be a handful of times a night, so the report names a field
 * that no accepted write carried (`unwritten_fields`).
 */
export function fuzzCorpus(repo) {
  const read = (p) => JSON.parse(fs.readFileSync(path.join(repo, p), "utf8"));
  const upstream = read(UPSTREAM).layout_formats.filter((f) => f.lineage === "spark").map((f) => JSON.parse(f.payload_json));
  // a sample is a bare payload, or {name, ..., payload} when it also sets record fields (scripts/emulayout-compat.mjs)
  const shapes = fs.readdirSync(path.join(repo, SHAPES)).filter((f) => f.endsWith(".json")).sort().map((f) => read(`${SHAPES}/${f}`)).map((s) => s.payload ?? s);
  const times = Math.max(1, Math.round(upstream.length / Math.max(1, shapes.length)));
  return [...upstream, ...Array.from({ length: times }, () => shapes).flat()];
}

/** The field paths a payload uses, array indexes left out: `keys.char`, `magic.mirrored_keys.except`, ... */
export function payloadFields(payload) {
  const out = new Set();
  const walk = (v, at) => {
    if (Array.isArray(v)) return v.forEach((x) => walk(x, at));
    if (v === null || typeof v !== "object") return;
    for (const [k, x] of Object.entries(v)) {
      const p = at === "" ? k : `${at}.${k}`;
      out.add(p);
      walk(x, p);
    }
  };
  walk(payload, "");
  return [...out].sort();
}
