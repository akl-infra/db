// Lowering, lifting and the ported magic-rules authoring-shape validation
// for akl/1's `magic` idiom (01-format.md §2-§3).
//
// `lowerLabeled`/`liftRules` are a TypeScript port of
// scripts/magic_interop.py's `lower()`/`lift()`
// (origin/magic-api-interop @ f49b870f16e5261b3d2f52f3ff262e4ba94cb2d7),
// which is itself the reference implementation for
// design/cmini-live-api/02-magic-rules-interop.md §3. Three deliberate
// differences from that Python (07-implementation-phase1.md §5.2):
//   1. `except` is honoured: a char listed in a magic/chiral key's `except`
//      never gets a scaffold row (the python has no such list).
//   2. `chiral`/`default:<c>` rows are emitted the same as the other three
//      tags (the python already does this; kept explicit here because the
//      OLDER bridgecore/rules.mjs compile this format also draws from has
//      no tags at all).
//   3. NO rank-based dedupe. The python resolves same-`inputs` collisions by
//      precedence (default < magic < chiral < adaptive) and only refuses a
//      same-rank tie. Here every same-`inputs` pair is a collision (01 §3,
//      "D4") EXCEPT that an explicit `magic_keys[].rules[]` entry for a
//      given `after` silently replaces that key's own scaffold row for the
//      same `after` -- not a collision, exactly as both the python and
//      rules.mjs already treat it.
//
// `validateMagicSemantics` ports scripts/../functions/_lib/rules.mjs's
// `validateRuleSet` (f6c836af561d2ff07d6c44d4f0072786a785073a) over the
// `magic_keys`/`chiral_keys`/`adaptive_swaps` arrays, message texts kept
// verbatim minus the `${layoutId}: ` prefix (there is no record name at
// this layer), plus 01-format.md §2.1's `except[]` entries being single code
// points. Every key a rule set names (a magic/chiral key, a swap trigger or
// member) must be one of the layout's keys, on both sides (LDB-F22, issue
// saltorbit/aklgg#322) -- except a space trigger, valid on every layout
// (LDB-F71, API 1.38; akl.gg's gate refused it until it follows). Schema-level facts (types, required-ness) are left to
// schema.json; only checks JSON Schema can't express live here, matching
// rules.mjs's own approach (it validates a plain object with no schema
// pass at all).
import type { Position } from "./index.ts";

// One Unicode code point, not one UTF-16 code unit (rules.mjs's own
// isSingleChar comment: a plain .length would split an astral character).
export function isSingleChar(value: unknown): value is string {
  return typeof value === "string" && [...value].length === 1;
}

// design/layout-db/24-spark-wire-review.md's format review round 2
// (§Resolution item 1, superseding the round-1 `{repeat:true}|{char}`
// shape): tagged-shape guards for `MagicDefault`/`ChiralValue`, discriminated
// by a `kind` field, shared by validation and computation so neither can
// drift from what the other accepts.
export function isRepeatTag(v: unknown): v is { kind: "repeat" } {
  return typeof v === "object" && v !== null && !Array.isArray(v) && (v as { kind?: unknown }).kind === "repeat" && Object.keys(v as object).length === 1;
}

// design/alts/43-skip-magic-wire.md §1: a skip key's default -- the key
// repeats the character TWO back (any middle). Magic keys only; a chiral key
// has no skip_repeat (`ChiralValue` below does not carry it).
export function isSkipRepeatTag(v: unknown): v is { kind: "skip_repeat" } {
  return typeof v === "object" && v !== null && !Array.isArray(v) && (v as { kind?: unknown }).kind === "skip_repeat" && Object.keys(v as object).length === 1;
}

export function isCharTag(v: unknown): v is { kind: "char"; char: string } {
  return (
    typeof v === "object" &&
    v !== null &&
    !Array.isArray(v) &&
    (v as { kind?: unknown }).kind === "char" &&
    isSingleChar((v as { char?: unknown }).char) &&
    Object.keys(v as object).length === 2
  );
}

// design/layout-db/27-magic-emit.md (saltorbit + xsznix, 2026-09-13): a
// rule says what the key EMITS after a context, never the context again.
// `after` is the preceding n-gram (one or more code points -- "th" is a
// legal context), `emit` is what the key produces there (one or more code
// points). The lowered row is always `after + key -> after + emit`: a magic
// key never rewrites its context; a row that would (`a* -> xy`) is not a
// magic-key rule at all and lives in the raw `rules[]` escape hatch. The
// field is `emit`, not the old `output`, on purpose: the meaning changed,
// so the name did too (24-spark-wire-review.md finding 8 -- never a meaning
// change under an unchanged name), and the schema's `additionalProperties:
// false` refuses an old-shape `{after, output}` rule outright.
//
// design/alts/43-skip-magic-wire.md §1: `after` is either that string, or a
// two-item array `[a, b]`: `a` exactly one code point, `b` one code point or
// null (the any-middle wildcard). `[a, b]` (no null) means exactly the string
// `ab`; `[a, null]` is a skip rule ("after `a` and any one character"), a
// distinct context from every string.
export type MagicAfter = string | [string, string | null];
export interface MagicKeyRule {
  after: MagicAfter;
  emit: string;
}

// design/layout-db/24-spark-wire-review.md finding 6 (F6), round 2's
// resolution item 1: tagged sentinels, not bare strings -- `{kind:
// "repeat"}` (was the string "repeat_previous") or `{kind: "char", char:
// "e"}` (was a bare single-character string). Absent means "none" (was the
// string "none") -- there is no explicit "none" tag at all any more, the
// field is simply omitted.
export type MagicDefault = { kind: "repeat" } | { kind: "char"; char: string } | { kind: "skip_repeat" };

export interface MagicKey {
  key: string;
  default?: MagicDefault;
  rules?: MagicKeyRule[];
  except?: string[];
}

// design/layout-db/24-spark-wire-review.md finding 6, round 2's resolution
// item F: the SAME kind-tagged union as MagicDefault -- a literal
// same/opposite character is `{kind: "char", char: "e"}`, never a bare
// string; same/opposite have never had a "none" sentinel (absent/null
// already means that), so there is no third tag.
// 43-skip-magic-wire.md: ...minus skip_repeat, which only a magic key has.
export type ChiralValue = { kind: "repeat" } | { kind: "char"; char: string };

export interface ChiralKey {
  key: string;
  same?: ChiralValue | null; // null reads as absent, as akl.gg's validator does (`!= null`)
  opposite?: ChiralValue | null;
  except?: string[];
  // design/alts/43-skip-magic-wire.md section 2e (LDB-F51): a skip chiral key
  skip?: true;
}

// LDB-F76 (API 1.41): a MIRRORED KEY -- a letter that sits on two positions of `keys`, one per hand. `prefer` says which copy types after
// a key (the opposite-hand copy / the same-hand copy); `except` lists contexts of 1-2 code points typed just before the key (a space is legal)
// after which the preference is turned around. The compile (`computeRows`) turns BOTH copies into chiral keys over stand-in characters.
export interface MirroredKey {
  key: string;
  prefer: "opposite" | "same";
  except?: string[];
  /** which copy types the letter after a prior with no hand (a word start with no thumb space); absent = left */
  start?: "left" | "right";
  /** LDB-F90 (API 1.48): contexts of 1-2 code points, same shape and canonical order as `except`; clients read it, the compile here ignores it. */
  before?: string[];
  /** LDB-F90: dodge on; the value is the preferred copy on a tie. The compile here reads a dodge key as `prefer: "opposite"` with no `except` and the default `start`. */
  dodge?: "left" | "right";
}

export interface AdaptiveSwap {
  trigger: string;
  swap: [string, string];
}

export interface RawRule {
  inputs: string;
  output: string;
  type?: string;
  note?: string;
}

// design/layout-db/24-spark-wire-review.md round 2's resolution item 2:
// `notes`/`updated` are DROPPED from the payload entirely (no writer ever
// produced them -- neither the importer nor `liftRules` -- and a
// non-semantic field that still bumps `payload_json = canonical(payload)`
// on every touch contradicts that invariant). The schema refuses them now
// (additionalProperties: false already covers this once the properties are
// gone).
export interface MagicIntent {
  magic_keys?: MagicKey[];
  chiral_keys?: ChiralKey[];
  mirrored_keys?: MirroredKey[];
  adaptive_swaps?: AdaptiveSwap[];
  rules?: RawRule[];
}

// The minimum a position list entry must carry for the mirrored compile (spark/1's `Key` satisfies it).
export interface KeyPos {
  char?: string;
  finger: string;
}

// LDB-F77: the first private-use code point from U+E000 up that no key uses (nor an earlier stand-in) -- deterministic.
function freshStandIn(taken: Set<string>): string {
  for (let cp = 0xe000; cp <= 0xf8ff; cp++) {
    const c = String.fromCodePoint(cp);
    if (!taken.has(c)) {
      taken.add(c);
      return c;
    }
  }
  throw new Error("no free private-use stand-in character");
}

interface MirrorPlan {
  letter: string;
  left: string; // the stand-in of the LEFT-hand copy
  right: string; // the stand-in of the RIGHT-hand copy
  prefer: "opposite" | "same";
  flip: string[];
  start: "left" | "right";
  from: string;
  /** the hands of [left, right] (null: unknown); the pair compiles rows only when both are known and differ */
  hands: ["L" | "R" | null, "L" | "R" | null];
  on: boolean;
}

// The mirrored keys that compile: letter on exactly two positions with known, different hands (L/R by the finger's first letter, thumbs included).
// Each gets two stand-ins (left copy first, then right), in `mirrored_keys` order. Everything else (same hand, unknown hand, not two positions) compiles nothing.
function planMirrors(m: MagicIntent, all: readonly KeyPos[] | undefined): MirrorPlan[] {
  const list = m.mirrored_keys ?? [];
  if (list.length === 0 || all === undefined) return [];
  const taken = new Set<string>();
  for (const k of all) if (k.char !== undefined) taken.add(k.char);
  const plans: MirrorPlan[] = [];
  const seen = new Set<string>();
  list.forEach((mk, j) => {
    if (seen.has(mk.key)) return; // the first entry for a letter wins (validate() refuses a second)
    seen.add(mk.key);
    const at = all.filter((k) => k.char === mk.key);
    if (at.length !== 2) return;
    // the site lifts every letter on two positions (the left-hand one first, else position order); the pair compiles rows only when the hands are known and differ
    const hs = at.map((k) => (k.finger.startsWith("L") ? "L" : k.finger.startsWith("R") ? "R" : null) as "L" | "R" | null);
    const swapped = hs[0] === "R" && hs[1] === "L";
    const hands: [typeof hs[0], typeof hs[0]] = swapped ? [hs[1]!, hs[0]!] : [hs[0]!, hs[1]!];
    plans.push({ letter: mk.key, left: freshStandIn(taken), right: freshStandIn(taken), prefer: mk.dodge ? "opposite" : mk.prefer, flip: mk.dodge ? [] : (mk.except ?? []), start: mk.start === "right" && !mk.dodge ? "right" : "left", from: `mirrored_keys[${j}]`, hands, on: hands[0] !== null && hands[1] !== null && hands[0] !== hands[1] });
  });
  return plans;
}

// A lowered row's inputs/output: a string (two or three literal code points)
// or, for a skip row, an array `[a, null, x]` with null the any-middle
// wildcard (43-skip-magic-wire.md §2).
export type RowText = string | (string | null)[];

export interface Row {
  inputs: RowText;
  output: RowText;
  type?: string;
}

// The string-only row: what the cmini import (`liftRules`) reads and writes,
// and what a raw `rules[]` entry is. Never an array.
export interface StringRow extends Row {
  inputs: string;
  output: string;
}

// A row's identity for same-`inputs` grouping: a string as is, an array by
// JSON.stringify (a string can never equal that: it would need the quotes).
function rowKey(inputs: RowText): string {
  return typeof inputs === "string" ? inputs : JSON.stringify(inputs);
}

// Narrow lowered rows to string rows (throws on a skip row): for callers that
// feed `liftRules`/string-only readers rows they know hold no skip rule.
export function stringRows<R extends Row>(rows: R[]): (R & StringRow)[] {
  return rows.map((r) => {
    if (typeof r.inputs !== "string" || typeof r.output !== "string") throw new Error(`stringRows: skip row ${JSON.stringify(r.inputs)}`);
    return r as R & StringRow;
  });
}

// The string a rule's non-skip `after` stands for: `[a, b]` is `ab`. (A skip
// `[a, null]` has no string; callers handle it before asking.)
function afterString(after: MagicAfter): string {
  return typeof after === "string" ? after : after[0] + (after[1] ?? "");
}

// The canonical context of a rule for the per-key duplicate check: a string
// as is, `[a, b]` equal to the string `ab`, `[a, null]` its own key -- tagged
// apart so no string, U+0000 included, can ever equal it.
function dupKey(after: MagicAfter): string {
  return typeof after !== "string" && after[1] === null ? `skip:${after[0]}` : `str:${afterString(after)}`;
}

// A lowered row plus where it came from, e.g. "magic_keys[0]" (a scaffold
// row), "magic_keys[0].rules[1]" (an explicit rule), "chiral_keys[0]",
// "adaptive_swaps[0]" or "rules[2]" (the raw escape hatch) -- exactly the
// vocabulary 01 §3's `magic_collision` example body uses in `from`.
export interface LabeledRow extends Row {
  type: string;
  from: string;
}

export interface CollisionInfo {
  inputs: string;
  from: [string, string];
  message: string;
  path: string;
  hint?: { path: string; add: string };
}

// "magic_keys[0].rules[1]" -> "/magic/magic_keys/0/rules/1" -- a `from`
// label (bracket-path, matching 01 §3's own `hint.path` vocabulary) turned
// into a JSON Pointer for the error body's own `path` field, so a
// magic_collision reads the same way every other 400 in this format does.
function fromToPointer(from: string): string {
  return "/magic/" + from.replace(/\./g, "/").replace(/\[(\d+)\]/g, "/$1");
}

function handOf(keys: Record<string, Position>, ch: string): "L" | "R" | null {
  const f = keys[ch]?.finger ?? "";
  return f.startsWith("L") ? "L" : f.startsWith("R") ? "R" : null;
}

// The layout's own keys, sorted by CODE POINT (not the default UTF-16
// code-unit string sort, which can misorder at the BMP/astral boundary) --
// the port note's "iterates keys sorted by code point, keep that order".
//
// #333: a space (" ") never enters this scaffold, whether or not the
// layout has a " " key -- matching the site compiler's own
// magicScaffoldChars (web/src/core/rules.ts + magicScaffold.ts in aklgg),
// which excludes whitespace from its board enumeration. This keeps the
// compiled rows for a layout WITH a " " key identical to the same layout
// WITHOUT one: the only row after a space is still the dedicated LDB-F14
// word-start push below, never a per-board-char row for " " itself.
function layoutChars(keys: Record<string, Position>, exclude: Set<string>): string[] {
  return Object.keys(keys)
    .filter((c) => !exclude.has(c) && !/\s/.test(c))
    .sort((a, b) => a.codePointAt(0)! - b.codePointAt(0)!);
}

// What `member` emits right after `trigger` when it is the far half of an
// adaptive swap: its own char, unless it is itself a magic key (ported
// _emission).
function emission(m: MagicIntent, keys: Record<string, Position>, trigger: string, member: string): string {
  for (const mk of m.magic_keys ?? []) {
    if (mk.key !== member) continue;
    for (const r of mk.rules ?? []) {
      if (r.after === trigger) return r.emit;
    }
    const d = mk.default;
    if (d === undefined || isSkipRepeatTag(d)) return member; // skip_repeat has no one-back row
    return isRepeatTag(d) ? trigger : d.char;
  }
  return member;
}

// Every row the idioms + raw rules produce, in 07 §5.2's output order:
// per magic key (scaffold rows sorted by layout char, then the LDB-F14
// word-start row for a literal default, then explicit rules in author
// order), per chiral key (scaffold rows sorted by layout char), per
// adaptive swap (two rows, author order), then `rules[]` in author order.
// Emits EVERY row unconditionally -- collisions are a separate pass
// (`findCollision`) so `lower()` stays a total, pure mapping.
export function computeRows(magic: MagicIntent | undefined, keys: Record<string, Position>, allKeys?: readonly KeyPos[]): LabeledRow[] {
  const m = magic ?? {};
  // LDB-F77: mirrored keys need BOTH positions of the letter, which the char-keyed `keys` map cannot give; `allKeys` is `Payload.keys`.
  const mirrors = planMirrors(m, allKeys);
  // A compiling mirrored key is, as far as the other rows go, the two stand-in keys the site compiles (left copy hand L, right copy hand R), each a prior key like
  // any other; the letter itself is NOT a key of the compile (the char-keyed `keys` map cannot hold both positions of it).
  const standHand = new Map<string, "L" | "R">();
  for (const p of mirrors) { if (p.hands[0]) standHand.set(p.left, p.hands[0]); if (p.hands[1]) standHand.set(p.right, p.hands[1]); }
  const mirrorLetters = new Set(mirrors.map((p) => p.letter));
  const chiralHand = (ch: string): "L" | "R" | null => standHand.get(ch) ?? (mirrorLetters.has(ch) ? null : handOf(keys, ch));
  const priorChars = (): string[] => [...layoutChars(keys, mirrorLetters), ...standHand.keys()];
  // LDB-F79 (API 1.43, saltorbit 2026-11-30: a mirrored letter "can be a context key for magic, chiral, adaptive swap"): a COMPILING mirrored letter is a
  // context like any letter. A row keyed on the letter (the magic scaffold, an explicit rule after it) is one row, as before: the resolvers arm a rule off
  // the character the previous key emitted, so it fires after either copy. A row keyed on the prior KEY (a chiral row, a swap trigger, an except context)
  // is one row per copy, and a repeat after a copy emits the letter (never the stand-in).
  const letterOfStand = new Map<string, string>();
  const copiesOf = new Map<string, string[]>();
  for (const p of mirrors) if (p.on) { letterOfStand.set(p.left, p.letter); letterOfStand.set(p.right, p.letter); copiesOf.set(p.letter, [p.left, p.right]); }
  const ctxKeys = (c: string): string[] => copiesOf.get(c) ?? [c];
  const magicKeys = m.magic_keys ?? [];
  const chiralKeys = m.chiral_keys ?? [];
  const swaps = m.adaptive_swaps ?? [];
  const rawRules = m.rules ?? [];
  const rows: LabeledRow[] = [];

  // LDB-F15 (design/layout-db/01-format.md §3, db/INVARIANTS.md): the
  // site's magicScaffoldChars (web/src/core/magicScaffold.ts) excludes
  // EVERY magic key's own char AND every chiral key's own char from EVERY
  // key's board-char scaffold -- one GLOBAL set, not "just this key's own
  // char". A prior version of this comment claimed the narrower
  // (per-key-only) exclusion was needed because real upstream data
  // (auditor) has 'b' as its own magic key yet its stored `magic` array
  // still carries '*''s repeat row `b*->bb` -- that claim was wrong about
  // WHY the row exists: auditor's frozen row is genuine historical data
  // (tests/fixtures/upstream-100), but recompiling auditor's OWN idiom
  // through today's site compiler would NOT reproduce it (magicScaffoldChars
  // excludes 'b' from every scaffold, '*''s included) -- confirmed live via
  // scripts/verify_magic_migration.py against production (rosewood/
  // tanglewood/twister all over-emit exactly this shape of row today). The
  // row survives round-tripping anyway: `liftRules` below promotes a
  // repeat/default row whose `after` is itself a special char into an
  // EXPLICIT override on that key, since the (correctly narrowed) scaffold
  // can no longer emit it as a default.
  const specialChars = new Set<string>();
  for (const mk of magicKeys) if (mk.key) specialChars.add(mk.key);
  for (const ck of chiralKeys) if (ck.key) specialChars.add(ck.key);

  magicKeys.forEach((mk, i) => {
    const exceptSet = new Set(mk.except ?? []);
    // Only string afters (and `[a, b]` as `ab`) can replace a one-back
    // scaffold row; a skip rule `[a, null]` never does (43 §1).
    const explicitAfters = new Set<string>();
    const skipAfters = new Set<string>(); // `a` of every explicit `[a, null]` rule
    for (const r of mk.rules ?? []) {
      if (typeof r.after !== "string" && r.after[1] === null) skipAfters.add(r.after[0]);
      else explicitAfters.add(afterString(r.after));
    }
    const dflt = mk.default; // undefined = "none" (24-spark-wire-review.md finding 6: tagged, not a string sentinel)
    for (const c of layoutChars(keys, specialChars)) {
      if (exceptSet.has(c)) continue;
      if (dflt !== undefined && isSkipRepeatTag(dflt)) {
        // 43 §1: the any-middle tier, the same characters repeat scaffolds
        // (no space row); an explicit `[c, null]` rule replaces the row.
        if (skipAfters.has(c)) continue;
        rows.push({ inputs: [c, null, mk.key], output: [c, null, c], type: "skip_repeat", from: `magic_keys[${i}]` });
        continue;
      }
      if (explicitAfters.has(c)) continue; // an explicit rule for this `after` REPLACES the scaffold row -- not a collision (01 §3)
      if (dflt === undefined) continue;
      if (isRepeatTag(dflt)) {
        rows.push({ inputs: c + mk.key, output: c + c, type: "repeat", from: `magic_keys[${i}]` });
      } else {
        rows.push({ inputs: c + mk.key, output: c + dflt.char, type: `default:${dflt.char}`, from: `magic_keys[${i}]` });
      }
    }
    // LDB-F14 (design/layout-db/01-format.md §3, db/INVARIANTS.md): the
    // site's compile (web/src/core/rules.ts's magicRulesFlatCompile,
    // I-153) emits one extra scaffold row for a LITERAL default -- a bare
    // space (word-initial text has no preceding board character for the
    // loop above to enumerate). Mirrors the site's condition exactly:
    //   - repeat_previous gets none (the site's own comment: "repeating a
    //     space types text nobody analyzes", #210's board-only scaffold).
    //   - NOT gated by `except`: the site has no such list to consult for
    //     this row at all (its MagicKey type carries no `except` field),
    //     so unlike every board-char row above, exceptSet is deliberately
    //     NOT checked here -- an authored `except: [" "]` does not
    //     suppress it (findCollision below omits the misleading
    //     "add ' ' to except" hint for exactly this reason).
    //   - IS suppressed by an explicit magic_keys[].rules[] entry whose
    //     `after` is a bare space, same "explicit replaces scaffold"
    //     carve-out board chars already get (01 §3).
    //   - No literal-duplication guard needed even when the layout's own
    //     `keys` assigns a real position to the ' ' character itself
    //     (#333): `layoutChars` above excludes ALL whitespace from its
    //     board enumeration unconditionally, so the loop above never
    //     emits a ' '+key row regardless of whether ' ' is a live key --
    //     this push is the only source of one, keeping the compiled rows
    //     for a layout WITH a ' ' key identical to the same layout WITHOUT
    //     one (default, repeat and explicit `after: " "` alike).
    if (dflt !== undefined && isCharTag(dflt) && !explicitAfters.has(" ")) {
      rows.push({ inputs: " " + mk.key, output: " " + dflt.char, type: `default:${dflt.char}`, from: `magic_keys[${i}]` });
    }
    (mk.rules ?? []).forEach((r, j) => {
      const from = `magic_keys[${i}].rules[${j}]`;
      if (typeof r.after !== "string" && r.after[1] === null) {
        rows.push({ inputs: [r.after[0], null, mk.key], output: [r.after[0], null, r.emit], type: "magic", from });
      } else {
        const after = afterString(r.after);
        rows.push({ inputs: after + mk.key, output: after + r.emit, type: "magic", from });
      }
    });
  });

  // LDB-F15: the site's chiral loop (`for (const k of keys)`,
  // web/src/core/rules.ts) enumerates EVERY layout key with a resolvable
  // hand, the chiral key's OWN char included -- same hand as itself, so it
  // always takes `same` (never `opposite`), giving a self row `key+key`
  // (repeat_previous doubles it, same as any other char; a literal `same`
  // emits `key`+that char). Confirmed live: neon/neon_colstag/stingray/
  // tenders all serve this row (`yy->y#`, `уу->у@`) that `lower()` was
  // dropping. No `specialChars` exclusion here either -- the site's loop
  // has none; a magic key's own char is a perfectly good chiral scaffold
  // char (only a key's OWN except list, or lacking a hand, excludes it).
  chiralKeys.forEach((ck, i) => {
    const exceptSet = new Set((ck.except ?? []).flatMap(ctxKeys)); // LDB-F79: an except naming a mirrored letter stands for its copies
    const kh = handOf(keys, ck.key);
    for (const c of priorChars()) {
      if (exceptSet.has(c)) continue;
      const h = chiralHand(c);
      if (h === null || kh === null) continue; // no hand on either side -> this construct produces nothing here (a documented zero-row case, 01 §4.1 in the interop writeup)
      const val = h === kh ? ck.same : ck.opposite;
      if (val == null) continue; // undefined or null: absent, as on akl.gg
      const emitted = isRepeatTag(val) ? (letterOfStand.get(c) ?? c) : val.char; // LDB-F79: a repeat after a copy emits the letter
      if (ck.skip === true) {
        // LDB-F51: by the hand of the character two back, any middle -- [c, null, key] -> [c, null, emitted]
        rows.push({ inputs: [c, null, ck.key], output: [c, null, emitted], type: "chiral", from: `chiral_keys[${i}]` });
        continue;
      }
      rows.push({ inputs: c + ck.key, output: c + emitted, type: "chiral", from: `chiral_keys[${i}]` });
    }
  });

  // LDB-F77 (exact): each compiling mirrored key is TWO chiral entries {key: stand-in, opposite|same: letter}, one per copy (the stand-in's hand is its copy's),
  // so after every prior char exactly one copy types the letter. `except` is the flip list: a 1-character entry e turns the choice around after e; a 2-character
  // entry `ab` is the named row `a b S -> a b L` for the copy S that is NOT chosen at b's hand without the flip, and the identity row `a b S -> a b S` for the
  // other. Entries without a hand (off the board, a mirrored letter, whitespace) are inert.
  for (const mp of mirrors) {
    if (!mp.on) continue; // both copies on one hand (or a hand unknown): no rows, though the copies stay prior keys
    const val: ChiralValue = { kind: "char", char: mp.letter };
    const same = mp.prefer === "same" ? val : null;
    const opposite = mp.prefer === "opposite" ? val : null;
    const flip1 = new Set<string>();
    const flip2 = new Map<string, [string, string]>();
    for (const e of mp.flip) {
      const cps = typeof e === "string" ? [...e] : [];
      // LDB-F79: a context naming a mirrored letter stands for its copies (either character of two)
      if (cps.length === 1) for (const x of ctxKeys(cps[0]!)) flip1.add(x);
      else if (cps.length === 2) for (const x of ctxKeys(cps[0]!)) for (const y of ctxKeys(cps[1]!)) flip2.set(x + y, [x, y]);
    }
    for (const [stand, sh] of [[mp.left, "L"], [mp.right, "R"]] as const) {
      for (const c of priorChars()) {
        const h = chiralHand(c);
        if (h === null) continue;
        const base = h === sh ? same : opposite;
        const other = h === sh ? opposite : same;
        const v = flip1.has(c) ? other : base;
        if (v == null) continue;
        rows.push({ inputs: c + stand, output: c + (v as { char: string }).char, type: "chiral", from: mp.from });
      }
      // a prior with no hand (a word start, no space key with a hand): the word-start copy types the letter
      if (handOf(keys, " ") === null && (mp.start === "right" ? "R" : "L") === sh) rows.push({ inputs: " " + stand, output: " " + mp.letter, type: "chiral", from: mp.from });
      for (const [a, b] of flip2.values()) {
        const bh = chiralHand(b);
        if (bh === null) continue;
        const v = bh === sh ? opposite : same;
        rows.push({ inputs: a + b + stand, output: a + b + (v == null ? stand : (v as { char: string }).char), type: "chiral", from: mp.from });
      }
    }
  }

  swaps.forEach((sw, i) => {
    const [a, b] = sw.swap;
    // LDB-F79: a trigger is the KEY press before (no resolver arms a swap half off the emitted text): one pair of rows per copy of a mirrored trigger
    for (const t of ctxKeys(sw.trigger)) {
      rows.push({ inputs: t + a, output: t + emission(m, keys, sw.trigger, b), type: "adaptive", from: `adaptive_swaps[${i}]` });
      rows.push({ inputs: t + b, output: t + emission(m, keys, sw.trigger, a), type: "adaptive", from: `adaptive_swaps[${i}]` });
    }
    // ... and the letter-keyed rows for its members go (a scaffold row, a rule after the letter on a member): the swap row replaces them on a plain key, and
    // left in, a resolver arming rules off the emitted letter would also fire them after a copy (a double firing)
    if (copiesOf.has(sw.trigger)) {
      const drop = new Set([sw.trigger + a, sw.trigger + b]);
      for (let k = rows.length - 1; k >= 0; k--) if (rows[k]!.type !== "adaptive" && typeof rows[k]!.inputs === "string" && drop.has(rows[k]!.inputs as string)) rows.splice(k, 1);
    }
  });

  // LDB-F77: an adaptive swap on the same trigger and key beats a mirrored three-character row (as it beats the ordinary chiral row: the swap's own row
  // replaces that one by `inputs`; the three-character row has other `inputs`, so it is dropped here).
  if (mirrors.length > 0) {
    const swapInputs = new Set(rows.filter((r) => r.type === "adaptive").map((r) => String(r.inputs)));
    if (swapInputs.size > 0) {
      for (let i = rows.length - 1; i >= 0; i--) {
        const r = rows[i]!;
        if (!r.from.startsWith("mirrored_keys[") || typeof r.inputs !== "string") continue;
        const cps = [...r.inputs];
        if (cps.length === 3 && swapInputs.has(cps.slice(1).join(""))) rows.splice(i, 1);
      }
    }
  }

  rawRules.forEach((r, i) => {
    rows.push({ inputs: r.inputs, output: r.output, type: r.type ?? "raw", from: `rules[${i}]` });
  });

  return rows;
}

// LDB-F4, amended 2026-09-11 (saltorbit: "layoutdb validation rules for the
// spark format should match what we already have with aklgg"): idiom rows
// that share `inputs` are RESOLVED the way akl.gg's own compile
// (web/src/core/rules.ts `magicRulesFlatCompile`) resolves them -- its
// phase order is every magic key's scaffold rows (the LDB-F14 word-start
// row included), then chiral scaffolds, then explicit `rules[]`
// exceptions, then adaptive swaps, and the LAST row for an `inputs` wins
// (mana2's own loader semantics). The raw escape hatch comes after all of
// them and never takes part in a resolution: `findCollision` still refuses
// any collision a raw row is part of (akl.gg has no raw rows at all).
function phaseOf(from: string): number {
  if (/^magic_keys\[\d+\]$/.test(from)) return 0;
  if (/^(chiral|mirrored)_keys\[\d+\]$/.test(from)) return 1;
  if (/^magic_keys\[\d+\]\.rules\[\d+\]$/.test(from)) return 2;
  if (/^adaptive_swaps\[\d+\]$/.test(from)) return 3;
  return 4; // rules[i], the raw escape hatch
}

function isRaw(from: string): boolean {
  return /^rules\[\d+\]$/.test(from);
}

// One row per `inputs`. The WINNER is the row akl.gg's compile keeps: the
// last in its phase order (a later phase beats an earlier one; within a
// phase, the later-emitted row). The row sits where computeRows first
// emitted that `inputs`, so a payload without overlaps lowers byte for byte
// as before the amendment (the frozen goldens, LDB-F2/F7, and every stored
// record); akl.gg parity is as SETS of (inputs, output), mana2's loader
// being order-insensitive once each `inputs` appears once.
export function resolveRows(rows: LabeledRow[]): LabeledRow[] {
  const winner = new Map<string, { row: LabeledRow; phase: number; idx: number }>();
  rows.forEach((row, idx) => {
    const phase = phaseOf(row.from);
    const k = rowKey(row.inputs);
    const cur = winner.get(k);
    if (!cur || phase > cur.phase || (phase === cur.phase && idx > cur.idx)) winner.set(k, { row, phase, idx });
  });
  const out: LabeledRow[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    const k = rowKey(r.inputs);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(winner.get(k)!.row);
  }
  return out;
}

export function lower(magic: MagicIntent | undefined, keys: Record<string, Position>): Row[] {
  return resolveRows(computeRows(magic, keys)).map(({ inputs, output, type }) => ({ inputs, output, type }));
}

// Exported for translate.ts's import-time reconciliation (a leftover row
// colliding with a scaffold gets an `except` entry instead of a refusal --
// 01 §3's "the magic migration applies that hint automatically").
export function isScaffold(from: string): boolean {
  return /^(magic_keys|chiral_keys)\[\d+\]$/.test(from);
}

// Two rows with the same `inputs` where one of them is a RAW `rules[]` row
// -- refused at write time (01 §3, "D4", as amended 2026-09-11: idiom-only
// overlaps are resolved by `resolveRows`, akl.gg's order). `hint` names the
// `except` entry that would remove the collision whenever the other side is
// a scaffold row.
export function findCollision(rows: LabeledRow[]): CollisionInfo | null {
  const byInputs = new Map<string, LabeledRow[]>();
  for (const r of rows) {
    const k = rowKey(r.inputs);
    const group = byInputs.get(k);
    if (group) group.push(r);
    else byInputs.set(k, [r]);
  }
  for (const group of byInputs.values()) {
    if (group.length < 2) continue;
    const rawIdx = group.findIndex((r) => isRaw(r.from));
    if (rawIdx < 0) continue; // idiom rows only: resolved, never refused
    const inputs = group[rawIdx]!.inputs;
    if (typeof inputs !== "string") continue; // a raw row is always a string row; a skip (array) group has none
    const first = group[0]!;
    const second = (rawIdx === 0 ? group[1] : group[rawIdx])!;
    const scaffoldFrom = isScaffold(first.from) ? first.from : isScaffold(second.from) ? second.from : undefined;
    const afterChar = [...inputs].slice(0, -1).join("");
    // LDB-F14: a bare space `after` is the word-start row's own signature
    // (computeRows above never checks `except` for it), so "add ' ' to
    // except" would not actually resolve this collision -- omit the hint
    // rather than ship one that doesn't work.
    const hint = scaffoldFrom && afterChar !== " " ? { path: `${scaffoldFrom}.except`, add: afterChar } : undefined;
    return {
      inputs,
      from: [first.from, second.from],
      message: `two rows fire on '${inputs}': ${first.from} and ${second.from}`,
      path: fromToPointer(second.from), // the later-emitted (so, second-authored) side of the pair
      hint,
    };
  }
  return null;
}

function splitInputs(inputs: string): [string, string] | null {
  const cps = [...inputs];
  return cps.length === 2 ? [cps[0]!, cps[1]!] : null;
}

export interface LiftedIntent {
  magic_keys: MagicKey[];
  chiral_keys: ChiralKey[];
  adaptive_swaps: AdaptiveSwap[];
}

// Ported from magic_interop.py's `lift()`. Never raises on content -- a row
// that isn't producible by any construct on THIS layout is a leftover, kept
// verbatim (01 §3's round-trip section; #221's "leftovers are never
// dropped").
// LDB-F15: the set of magic/chiral key chars a row LIST implies -- every
// distinct `key` (the 2nd code point) among rows shaped like a magic-key
// scaffold/override ('repeat', 'default:<c>', 'magic') or a chiral
// scaffold ('chiral'). This is the same set `computeRows` builds directly
// from `magic_keys[]`/`chiral_keys[]` when an idiom already exists; here
// it's reconstructed from the FLAT rows themselves, for the two places
// that need it before (or without) an idiom: `liftRules` (below -- the
// idiom doesn't exist yet, this pass IS what builds it) and any test
// comparing a frozen row set against its own round trip, which must
// tolerate the same type relabeling `liftRules` performs (a repeat/
// default row whose `after` is itself a special char comes back tagged
// "magic", not "repeat"/"default:<c>" -- same (inputs, output), promoted
// to an explicit override since the scaffold that used to emit it no
// longer does, LDB-F8).
export function specialCharsFromRows(rows: StringRow[]): Set<string> {
  const special = new Set<string>();
  for (const r of rows) {
    const t = r.type ?? "";
    if (t !== "repeat" && t !== "magic" && t !== "chiral" && !t.startsWith("default:")) continue;
    const split = splitInputs(r.inputs);
    if (!split) continue;
    special.add(split[1]);
  }
  return special;
}

// String rows only (the cmini import has no skip rows; 43 §1): a lifted rule
// is always a string `after`, never an array.
export function liftRules(rows: StringRow[], keys: Record<string, Position>): { lifted: LiftedIntent; leftovers: StringRow[] } {
  const magicKeys = new Map<string, MagicKey>();
  const leftovers: StringRow[] = [];

  function mk(k: string): MagicKey {
    let m = magicKeys.get(k);
    if (!m) {
      // 24-spark-wire-review.md finding 6: `default` OMITTED means "none"
      // now -- never written as a string sentinel.
      m = { key: k, rules: [] };
      magicKeys.set(k, m);
    }
    return m;
  }

  // computeRows' scaffold now excludes every magic/chiral key's OWN char
  // from every OTHER key's scaffold (`specialChars` there, mirroring the
  // site's magicScaffoldChars) -- so a repeat/default row whose `after` is
  // itself a special char (auditor's real `b*->bb`, 'b' its own magic key)
  // can no longer be reproduced as that key's `default`; relowering a
  // `default: 'repeat_previous'`/`default: <c>` would skip `after`
  // entirely. It still round-trips: promoted below into an EXPLICIT
  // `magic_keys[].rules[]` override instead, which computeRows'
  // unconditional explicit-rules loop always emits regardless of
  // specialChars. ' ' is excluded on purpose: the LDB-F14 word-start row
  // also carries a `default:<c>` tag with `after === ' '`, but
  // computeRows' dedicated push for it is UNCONDITIONAL on specialChars
  // (only an explicit `after: ' '` rule suppresses it, same as any board
  // char) -- promoting it here would be based on a coincidence (some OTHER
  // key literally sitting on the space character, no fixture does) that
  // has nothing to do with why that row exists.
  const specialChars = specialCharsFromRows(rows);

  for (const r of rows) {
    const t = r.type ?? "";
    if (t !== "repeat" && t !== "magic" && !t.startsWith("default:")) continue;
    const split = splitInputs(r.inputs);
    if (!split) {
      leftovers.push(r);
      continue;
    }
    const [after, k] = split;
    if (t === "repeat") {
      if (r.output !== after + after) {
        leftovers.push(r);
        continue;
      }
      if (after !== " " && specialChars.has(after)) {
        mk(k).rules!.push({ after, emit: after }); // r.output === after + after, checked above
        continue;
      }
      const m = mk(k);
      if (m.default !== undefined && !isRepeatTag(m.default)) {
        leftovers.push(r);
        continue;
      }
      m.default = { kind: "repeat" };
    } else if (t.startsWith("default:")) {
      const d = t.slice("default:".length);
      if ([...d].length !== 1 || r.output !== after + d) {
        leftovers.push(r);
        continue;
      }
      if (after !== " " && specialChars.has(after)) {
        mk(k).rules!.push({ after, emit: d }); // r.output === after + d, checked above
        continue;
      }
      const m = mk(k);
      if (m.default !== undefined && !(isCharTag(m.default) && m.default.char === d)) {
        leftovers.push(r);
        continue;
      }
      m.default = { kind: "char", char: d };
    } else {
      // 27-magic-emit.md: a magic-key rule only ever EMITS after its
      // context. A "magic"-tagged row whose output does not start with its
      // own context (`a* -> xy`) rewrites the context, which no
      // `magic_keys[].rules[]` entry can express any more -- it stays a
      // leftover (the raw escape hatch), exactly as any other
      // unproducible row does.
      if (!r.output.startsWith(after) || r.output.length === after.length) {
        leftovers.push(r);
        continue;
      }
      mk(k).rules!.push({ after, emit: r.output.slice(after.length) });
    }
  }

  const chiralGroups = new Map<string, Array<{ after: string; row: StringRow }>>();
  for (const r of rows) {
    if (r.type !== "chiral") continue;
    const split = splitInputs(r.inputs);
    if (!split || !r.output.startsWith(split[0])) {
      leftovers.push(r);
      continue;
    }
    const [after, k] = split;
    const group = chiralGroups.get(k);
    if (group) group.push({ after, row: r });
    else chiralGroups.set(k, [{ after, row: r }]);
  }
  const chiralKeys = new Map<string, ChiralKey>();
  for (const [k, items] of chiralGroups) {
    const kh = handOf(keys, k);
    const sides: { same: Set<string>; opposite: Set<string> } = { same: new Set(), opposite: new Set() };
    let bad = kh === null;
    for (const { after, row } of items) {
      const h = handOf(keys, after);
      if (h === null) {
        bad = true;
        break;
      }
      const tail = row.output.slice(after.length);
      const side = h === kh ? sides.same : sides.opposite;
      side.add(tail === after ? "repeat_previous" : tail);
    }
    if (bad || sides.same.size > 1 || sides.opposite.size > 1) {
      leftovers.push(...items.map((i) => i.row));
      continue;
    }
    // Internal bookkeeping above still uses the "repeat_previous" string as
    // its own sentinel (never leaves this function) -- converted to the
    // tagged `{kind: "repeat"}` / `{kind: "char", char}` shape only at the
    // point of writing the real `ChiralKey` (24-spark-wire-review.md finding
    // 6, round 2's resolution item F: same tagged union as MagicDefault).
    const toChiralValue = (v: string): ChiralValue => (v === "repeat_previous" ? { kind: "repeat" } : { kind: "char", char: v });
    const ck: ChiralKey = { key: k };
    if (sides.same.size === 1) ck.same = toChiralValue([...sides.same][0]!);
    if (sides.opposite.size === 1) ck.opposite = toChiralValue([...sides.opposite][0]!);
    chiralKeys.set(k, ck);
  }

  const adGroups = new Map<string, Map<string, StringRow>>();
  for (const r of rows) {
    if (r.type !== "adaptive") continue;
    const split = splitInputs(r.inputs);
    if (!split || !r.output.startsWith(split[0])) {
      leftovers.push(r);
      continue;
    }
    const [after, k] = split;
    const group = adGroups.get(after);
    if (group) group.set(k, r);
    else adGroups.set(after, new Map([[k, r]]));
  }
  // Verified against the already-lifted magic keys before being trusted:
  // real data (vylet-v4) tags a pair "adaptive" whose outputs need a
  // magic-key member's contextual emission ("nh"->"n'", "nr"->"ny") but
  // establishes no such magic key anywhere else -- `emission()` can only
  // recover that from an ALREADY-lifted `magic_keys` entry, so a pairing
  // whose relowered output wouldn't match the true rows isn't a
  // reproducible swap at all; both rows become leftovers instead of a
  // swap `lower()` could never relower correctly (LDB-F8).
  const candidateForEmission: MagicIntent = { magic_keys: [...magicKeys.values()] };
  const swaps: AdaptiveSwap[] = [];
  for (const [t, members] of adGroups) {
    const used = new Set<string>();
    for (const [a, ra] of members) {
      if (used.has(a)) continue;
      const b = ra.output.slice(t.length);
      const mate = members.has(b) && b !== a ? b : (() => {
        const others = [...members.keys()].filter((mm) => !used.has(mm) && mm !== a);
        return others.length === 1 ? others[0]! : null;
      })();
      if (mate === null) {
        leftovers.push(ra);
        used.add(a);
        continue;
      }
      const rb = members.get(mate)!;
      const aReproduces = t + emission(candidateForEmission, keys, t, mate) === ra.output;
      const bReproduces = t + emission(candidateForEmission, keys, t, a) === rb.output;
      if (!aReproduces || !bReproduces) {
        leftovers.push(ra, rb);
        used.add(a);
        used.add(mate);
        continue;
      }
      used.add(a);
      used.add(mate);
      swaps.push({ trigger: t, swap: [a, mate] });
    }
  }

  for (const r of rows) {
    const t = r.type ?? "";
    if (t !== "repeat" && t !== "magic" && t !== "adaptive" && t !== "chiral" && !t.startsWith("default:")) {
      leftovers.push(r);
    }
  }

  const lifted: LiftedIntent = {
    magic_keys: [...magicKeys.keys()].sort().map((k) => {
      const m = magicKeys.get(k)!;
      return { ...m, rules: [...(m.rules ?? [])].sort((a, b) => (a.after < b.after ? -1 : a.after > b.after ? 1 : 0)) };
    }),
    chiral_keys: [...chiralKeys.keys()].sort().map((k) => chiralKeys.get(k)!),
    adaptive_swaps: swaps.sort((a, b) => {
      if (a.trigger !== b.trigger) return a.trigger < b.trigger ? -1 : 1;
      const sa = [...a.swap].sort().join("");
      const sb = [...b.swap].sort().join("");
      return sa < sb ? -1 : sa > sb ? 1 : 0;
    }),
  };
  return { lifted, leftovers };
}

// -- validateRuleSet port (functions/_lib/rules.mjs, f6c836af561d2ff07d6c44d4f0072786a785073a) --

export interface SemanticError {
  message: string;
  path: string;
  // Optional override of the default "invalid_payload" error code
  // (index.ts's validate() uses this when present) -- design/layout-db/
  // 24-spark-wire-review.md round 2's `reserved_rule_type` is the one case
  // today.
  code?: string;
}

// Ported from validateRuleSet, restricted to what schema.json (draft
// 2020-12) cannot express: single-code-point-ness, per-key uniqueness,
// cross-field agreement, and that every key a rule set names is one of the
// layout's keys -- exactly what akl.gg's gate checks (LDB-F22). Returns the
// first violation instead of throwing (index.ts's validate() never throws).
export function validateMagicSemantics(
  magic: MagicIntent | undefined,
  keys: Record<string, Position>,
): SemanticError | null {
  if (magic === undefined) return null;

  const magicKeys = magic.magic_keys ?? [];
  const chiralKeys = magic.chiral_keys ?? [];
  const swaps = magic.adaptive_swaps ?? [];

  const magicKeyChars = new Set<string>();
  for (let i = 0; i < magicKeys.length; i++) {
    const mk = magicKeys[i]!;
    const base = `/magic/magic_keys/${i}`;
    if (!isSingleChar(mk.key)) return { message: "magic_keys[].key must be a single character", path: `${base}/key` };
    if (!(mk.key in keys)) {
      return { message: `magic_keys[].key ${JSON.stringify(mk.key)} is not one of this layout's keys`, path: `${base}/key` };
    }
    magicKeyChars.add(mk.key);

    const dflt = mk.default;
    if (dflt !== undefined && !isRepeatTag(dflt) && !isCharTag(dflt) && !isSkipRepeatTag(dflt)) {
      return {
        message: `magic_keys[].default must be {"kind":"repeat"}, {"kind":"char","char":"<single character>"}, {"kind":"skip_repeat"}, or omitted, got ${JSON.stringify(dflt)}`,
        path: `${base}/default`,
      };
    }

    const rules = mk.rules ?? [];
    const seenAfter = new Set<string>();
    for (let j = 0; j < rules.length; j++) {
      const rule = rules[j]!;
      const rbase = `${base}/rules/${j}`;
      const after = rule.after;
      // 27-magic-emit.md: `after` is an n-gram (one or more code points),
      // `emit` what the key produces there (one or more code points).
      // 43-skip-magic-wire.md §1: or a two-item array [a, b | null].
      if (Array.isArray(after)) {
        const shown = JSON.stringify(after);
        if (after.length !== 2) {
          return { message: `rule.after ${shown} must be a string or a 2-item array [<one code point>, <one code point or null>], got ${(after as unknown[]).length} item(s)`, path: `${rbase}/after` };
        }
        if (!isSingleChar(after[0])) {
          return { message: `rule.after ${shown} has ${JSON.stringify(after[0])} at position 0; the first item must be exactly one code point (never null)`, path: `${rbase}/after` };
        }
        if (after[1] !== null && !isSingleChar(after[1])) {
          return { message: `rule.after ${shown} has ${JSON.stringify(after[1])} at position 1; the second item must be exactly one code point or null`, path: `${rbase}/after` };
        }
      } else if (typeof after !== "string" || after.length === 0) {
        return { message: `rule.after must be a non-empty string (the context the key follows) or a 2-item array [<one code point>, <one code point or null>], got ${JSON.stringify(after)}`, path: `${rbase}/after` };
      }
      const context = dupKey(after);
      if (seenAfter.has(context)) {
        return { message: `duplicate rule.after ${JSON.stringify(after)} for magic key ${JSON.stringify(mk.key)}`, path: `${rbase}/after` };
      }
      seenAfter.add(context);
      if (typeof rule.emit !== "string" || rule.emit.length === 0) {
        return {
          message: `rule.emit must be a non-empty string (what the key emits after ${JSON.stringify(after)}), got ${JSON.stringify(rule.emit)}`,
          path: `${rbase}/emit`,
        };
      }
    }

    const except = mk.except ?? [];
    for (let k = 0; k < except.length; k++) {
      if (!isSingleChar(except[k])) {
        return { message: `except[] entries must be a single character, got ${JSON.stringify(except[k])}`, path: `${base}/except/${k}` };
      }
    }
  }

  const seenChiralKeys = new Set<string>();
  for (let i = 0; i < chiralKeys.length; i++) {
    const ck = chiralKeys[i]!;
    const base = `/magic/chiral_keys/${i}`;
    const key = ck.key;
    if (!isSingleChar(key)) return { message: `chiral_keys[].key must be a single character, got ${JSON.stringify(key)}`, path: `${base}/key` };
    if (seenChiralKeys.has(key)) return { message: `duplicate chiral_keys.key ${JSON.stringify(key)}`, path: `${base}/key` };
    seenChiralKeys.add(key);
    if (magicKeyChars.has(key)) {
      return {
        message: `${JSON.stringify(key)} is both a magic key and a chiral key -- a key is magic or chiral, never both`,
        path: `${base}/key`,
      };
    }
    if (!(key in keys)) return { message: `chiral_keys[].key ${JSON.stringify(key)} is not one of this layout's keys`, path: `${base}/key` };

    const same = ck.same;
    const opposite = ck.opposite;
    // `== null`: an explicit JSON null reads as absent (akl.gg's validator's
    // own `!= null`, which its Python mirror's .get() forces).
    if (same == null && opposite == null) {
      return { message: `chiral_keys[].${JSON.stringify(key)} must set at least one of 'same'/'opposite'`, path: base };
    }
    if (same != null && !isRepeatTag(same) && !isCharTag(same)) {
      return {
        message: `chiral_keys[].same must be {"kind":"repeat"}, {"kind":"char","char":"<single character>"}, null, or omitted, got ${JSON.stringify(same)}`,
        path: `${base}/same`,
      };
    }
    if (opposite != null && !isRepeatTag(opposite) && !isCharTag(opposite)) {
      return {
        message: `chiral_keys[].opposite must be {"kind":"repeat"}, {"kind":"char","char":"<single character>"}, null, or omitted, got ${JSON.stringify(opposite)}`,
        path: `${base}/opposite`,
      };
    }

    const except = ck.except ?? [];
    for (let k = 0; k < except.length; k++) {
      if (!isSingleChar(except[k])) {
        return { message: `except[] entries must be a single character, got ${JSON.stringify(except[k])}`, path: `${base}/except/${k}` };
      }
    }
  }

  // `notes`/`updated` were dropped entirely by design/layout-db/
  // 24-spark-wire-review.md round 2's resolution item 2 -- the schema's
  // `additionalProperties: false` now refuses them outright, so there is
  // nothing left to semantically validate here.

  const seenPairs = new Set<string>();
  for (let i = 0; i < swaps.length; i++) {
    const sw = swaps[i]!;
    const base = `/magic/adaptive_swaps/${i}`;
    if (!isSingleChar(sw.trigger)) {
      return { message: `adaptive_swaps[].trigger must be a single character, got ${JSON.stringify(sw.trigger)}`, path: `${base}/trigger` };
    }
    // LDB-F71 (API 1.38, saltorbit 2026-11-23): a trigger is the character
    // typed just before -- context, like a rule's `after` -- and space is
    // typed on every layout whether or not `keys` lists it, so " " is always
    // a valid trigger ("after a space", a word start). Any other trigger
    // still has to be a layout key (LDB-F22, #322's off-layout upper-case).
    if (sw.trigger !== " " && !(sw.trigger in keys)) {
      return { message: `adaptive_swaps[].trigger ${JSON.stringify(sw.trigger)} is not one of this layout's keys`, path: `${base}/trigger` };
    }
    const pair = sw.swap;
    if (!(Array.isArray(pair) && pair.length === 2 && pair.every(isSingleChar))) {
      return { message: `adaptive_swaps[].swap must be a 2-element list of single characters, got ${JSON.stringify(pair)}`, path: `${base}/swap` };
    }
    if (pair[0] === pair[1]) return { message: "adaptive_swaps[].swap must name two different characters", path: `${base}/swap` };
    for (const c of pair) {
      if (!(c in keys)) return { message: `adaptive_swaps[].swap member ${JSON.stringify(c)} is not one of this layout's keys`, path: `${base}/swap` };
    }
    for (const c of pair) {
      const pairKey = `${sw.trigger} ${c}`;
      if (seenPairs.has(pairKey)) {
        return {
          message: `adaptive_swaps entries collide on ${JSON.stringify(sw.trigger)}+${JSON.stringify(c)} -- two swaps would compile to the same rule`,
          path: `${base}/swap`,
        };
      }
      seenPairs.add(pairKey);
    }
  }

  // design/layout-db/24-spark-wire-review.md round 2's resolution item 5:
  // "raw means raw" -- `magic.rules[]` (the escape hatch) is written by a
  // CLIENT, and only the importer's own `liftRules`/`computeRows` machinery
  // may ever produce a tagged row (`repeat`, `magic`, `chiral`, `adaptive`,
  // or a `default:<c>` shape). A client-supplied raw rule naming one of
  // these reserved words as its own `type` is refused -- it would otherwise
  // silently impersonate a scaffold/override row no idiom actually
  // produced. `400 reserved_rule_type`, naming the offending value.
  const rawRules = magic.rules ?? [];
  for (let i = 0; i < rawRules.length; i++) {
    const t = rawRules[i]!.type;
    if (t === undefined) continue;
    if (t === "repeat" || t === "magic" || t === "chiral" || t === "adaptive" || /^default:.+$/.test(t)) {
      return {
        message: `rules[].type ${JSON.stringify(t)} is reserved for idiom-produced rows -- a raw rule may not claim it`,
        path: `/magic/rules/${i}/type`,
        code: "reserved_rule_type",
      };
    }
  }

  return null;
}
