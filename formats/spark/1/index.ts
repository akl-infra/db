// spark/1 -- the one stored format (design/layout-db/20-spark.md §1 decision
// 1; was `akl/1`, renamed byte-for-byte -- the payload shape is unchanged).
// cmini's `keys` map, the magic-rules authoring shape, and a raw-rule
// escape hatch (21-formats.md D10 dropped the free-form `x` field -- there
// is no cmini export left to round-trip through it, and nothing else ever
// used it). Self-contained (07 §5): no import of src/formats/registry.ts,
// and every local import carries an explicit `.ts` extension so
// scripts/goldens.mjs can resolve this module with plain Node ESM (see that
// script's own comment).
//
// design/layout-db/26-no-board.md: there is NO `board` field. 23-geometry.md
// had made it one required word (ansi/iso/ortho/colstag) in place of the
// older object; saltorbit's call (2026-09-13) is that a record never says
// what physical board it is drawn or analysed on -- that is the READER's
// choice (the site's rowstag/ortho comparison view, the bot's engine
// context), so the word is gone, and with it every board-derived rule (the
// iso width check) and helper (`coords`, `STAGGER_BY_KIND`, `cminiBoardWord`).
// The hand split and the named-fingering classification are gone from this
// package too (2026-09-24 and 2026-10-10): nothing in akldb read them, and a
// fingermap is a label each client derives for itself. `TB` is gone from
// `Position.finger` (23 §4.2): a thumb key's label IS its physical hand,
// nothing left to disambiguate.
//
// `fromCmini` (the cmini IMPORT) lives at
// `db/formats/adapters/cmini/translate.ts` (20-spark.md S1): cmini is an
// import source now, not a registered format, so the conversion lives with
// the adapter, not here. `toCmini` (the export) was deleted entirely by
// 21-formats.md D5.
import rawSchema from "./schema.json" with { type: "json" };
import {
  computeRows,
  findCollision,
  resolveRows,
  isSingleChar,
  validateMagicSemantics,
  type AdaptiveSwap,
  type ChiralKey,
  type MagicIntent,
  type MagicKey,
  type RawRule,
} from "./magic.ts";
import type { Key } from "./geometry.ts";
// mana2/1's OWN translate.ts is the one place spark/1 <-> mana2/1 is
// implemented (12-implementation-phase5.md §2.5) -- this reciprocal
// registration just re-exports those two functions under spark/1's own
// `to`/`from` maps, the same "one implementation, two registrations"
// pattern this format used for `fromCmini`/`toCmini` before they moved to
// the adapter. No runtime import cycle: mana2/1/translate.ts imports only
// TYPES from this file (erased at compile time), and its one VALUE import
// from this format (`computeRows`) comes from ./magic.ts, not this file.
import { toSpark as mana2ToSpark, fromSparkOrHeld as mana2FromSpark } from "../../mana2/1/translate.ts";
import type { Held as Mana2Held } from "../../mana2/1/translate.ts";
import type { Payload as Mana2Payload } from "../../mana2/1/index.ts";

export const id: `${string}/${number}` = "spark/1";
// `GET /v1/formats` (07 §6 S6; registry.ts's FormatModule comment explains
// why this is a plain export rather than parsed from OWNERS/README.md).
export const owner = "DB (+ akl.gg)";
export const description =
  "The one stored format: cmini's keys map (row/col/finger per key, no board -- the reader picks one), an authoring shape for magic rules, and a raw-rule escape hatch. What akl.gg writes and most clients read.";
export const schema: object = rawSchema;
export const role: "stored" | "output" = "stored";

// A plain (row, col, finger) position -- magic.ts's own vocabulary (a
// char-keyed lookup map), kept as the shape that module still takes. Built
// on demand from `Payload.keys` by `charMap()` below; never stored directly
// any more (23-geometry.md's duplicate-characters follow-up: `Payload.keys`
// itself is now an ARRAY of entries, not a char-keyed record, since the
// same character may legitimately sit on more than one physical position).
export interface Position {
  row: number;
  col: number;
  finger: string;
}

export type { Key };
export type { MagicIntent, MagicKey, ChiralKey, AdaptiveSwap, RawRule };

// LDB-F52 extends design/alts/07-format.md: unary keys may have several
// distinct finger assignments; multigrams have one assignment. `ngram` is an
// array of 1, 2 or 3 items; each is a string of exactly ONE code point, or null
// (the wildcard: any key). null may only be the middle item of a 3-item
// ngram, so every multigram holds at least two literal characters (a
// literal "_" is just the underscore character). A literal need not be one
// of this layout's keys (LDB-F71, API 1.38). `fingers` is an array of the same
// length of this format's two-letter finger codes (the Key.finger enum): the
// finger that types that position's character in this alt, null exactly
// where the ngram has null. A code equal to the key's own finger means "no
// move"; an alt where nothing moves is valid (a fingermap edit must never
// invalidate stored alts).
export interface Alt {
  ngram: (string | null)[];
  fingers: (string | null)[];
  /** LDB-F92 (API 1.48): used every time its letters are typed on the keys it names. Absent == false. Among always alts the array's order has a meaning. */
  always?: boolean;
  /** LDB-F93 (API 1.48): one item per `ngram` item, the copy of a mirrored letter this alt is about; null for every other item. Absent == every copy. */
  copies?: ("left" | "right" | null)[];
}

// design/alts/07-format.md: a two-key chord -- both `keys` members are this
// layout's own chars (charMap, no uniqueness requirement, same as an alt's
// `key`); `output` need not be a layout char at all. No duplicate unordered
// `keys` pair and no duplicate `output` across the whole `combos` array.
export interface Combo {
  keys: [string, string];
  output: string;
}

// API 1.44: one-shot shift. `keys` lists the layout's shift keys by char, in
// priority order; `for` is the hand of the keys that entry shifts (absent =
// both). Every board key carrying an entry's char is a shift key. `pairs`
// overrides the reader's default base -> shifted pairs (`shifted: null` =
// nothing when shifted). Stored as written.
export interface ShiftKey {
  key: string;
  for?: "left" | "right";
}
export interface ShiftPair {
  base: string;
  shifted: string | null;
}
export interface Shift {
  keys: ShiftKey[];
  pairs?: ShiftPair[];
}

// keys: one entry per PHYSICAL position -- `char` absent (and no `output`,
// LDB-F87: the two characters one press types) means a free
// position (the old separate `free` array is gone, folded in here). The
// same `char` may repeat across several entries (duplicate letters, e.g. a
// mirrored 'y' on both hands); every char a magic construct NAMES must be
// unique among these entries (`validateMagicKeysUnique` below,
// `magic_needs_unique_key`) since magic addresses a layout by character, not
// by position -- a plain, magic-unreferenced duplicate has no such
// requirement. `alts`/`combos` (design/alts/07-format.md) are both
// additive, optional, absent when empty (same convention `magic` uses):
// readers ignore them if they don't understand them (adoption.md §7).
export interface Payload {
  keys: Key[];
  magic?: MagicIntent;
  alts?: Alt[];
  combos?: Combo[];
  shift?: Shift;
}

// inputs/output are a string, or an array with null for a skip row's
// any-middle wildcard (design/alts/43-skip-magic-wire.md §2).
export interface Row {
  inputs: string | (string | null)[];
  output: string | (string | null)[];
  type?: string;
}

export interface ErrBody {
  error: string;
  message: string;
  [extra: string]: unknown;
}

export type ValidationResult = { ok: true } | { ok: false; error: ErrBody };

// LDB-F35 (design/layout-db/22-spark-spec.md §6): `export const schema`
// above is `rawSchema` verbatim -- what `GET /v1/formats/spark/1/
// schema.json` serves. The validators are NOT compiled here any more:
// `validate.generated.ts` (allErrors: false, the fast path every write pays
// for) and `validate-all.generated.ts` (allErrors: true, run only after the
// fast pass failed) are ajv STANDALONE code generated at build time from
// `validation-schema.ts` (a clone of schema.json with ajv's `discriminator`
// hint on `magicDefault`; see there) by `npm run build:validators` in db/.
// Same code ajv's run-time compile emitted, so verdicts, error lists and
// error order are identical (tests/formats/validators-equivalence.test.ts);
// what changes is that importing this module no longer compiles anything or
// loads ajv. `discriminator: true` makes the generated code resolve
// `magicDefault`'s `kind`-tagged union to the ONE branch `kind` names
// (chiralKey.same/opposite's own `| null` union has no discriminant to give
// ajv -- one side is a bare `null` type -- so it still goes through the
// general picker below).
import { validate as generatedValidate } from "./validate.generated.ts";
import { validate as generatedValidateAll } from "./validate-all.generated.ts";

/** The slice of ajv's ErrorObject this module reads. */
interface AjvError {
  instancePath: string;
  schemaPath: string;
  keyword: string;
  params: Record<string, unknown>;
  message?: string;
}
type GeneratedValidator = ((data: unknown) => boolean) & { errors?: AjvError[] | null };
const ajvValidate = generatedValidate as unknown as GeneratedValidator;
const ajvValidateAll = generatedValidateAll as unknown as GeneratedValidator;

/** ajv's errorsText for one error with `dataVar: "payload"`. */
const errorText = (e: AjvError): string => `payload${e.instancePath} ${e.message}`;

// LDB-F35: ajv error keywords that only ever record union bookkeeping --
// "this data didn't match exactly one/any branch" -- never the reason a
// branch itself failed. Always noise, on every union, discriminated or
// not (a non-discriminated oneOf, e.g. chiralKey.same|opposite's `| null`,
// still emits one of these once none of its branches match).
const UNION_BOOKKEEPING_KEYWORDS = new Set(["oneOf", "anyOf", "if", "then"]);

// Keyword specificity, most to least, for breaking a same-depth tie
// between two surviving candidates (rare: it takes two genuinely
// independent faults at the same instancePath depth, e.g. a payload
// mutation-tested by mutations.test.ts's generated matrix landing two
// leaf changes at once, which the matrix itself never does, or a
// non-discriminated union like chiralKey.same|opposite failing on both a
// content error AND the sibling `null` branch's own type mismatch).
// type/const/enum/format-ish keywords name the value itself; additionalProperties
// and required name a shape gap one level up and, by construction, are
// exactly the keywords a wrong union branch produces incidentally -- kept
// last so a genuine required/additionalProperties fault on the RIGHT
// branch (nothing more specific to prefer over it) still wins on depth
// alone against nothing, but never displaces a same-depth, more specific
// sibling.
const KEYWORD_RANK: Record<string, number> = {
  type: 0,
  const: 0,
  enum: 0,
  format: 1,
  pattern: 1,
  minLength: 1,
  maxLength: 1,
  minimum: 1,
  maximum: 1,
  minItems: 1,
  maxItems: 1,
  discriminator: 1,
  required: 2,
  additionalProperties: 3,
};

function keywordRank(keyword: string): number {
  return KEYWORD_RANK[keyword] ?? 1;
}

// `instancePath` depth as "how many '/'-separated segments" -- not a
// structural JSON depth (a pointer segment can itself contain an escaped
// "/"), just a total order deep enough to tell "/magic/magic_keys/0/default"
// (a container) from "/magic/magic_keys/0/default/char" (its own field)
// apart, which is all `pickMostSpecificError` needs it for.
function pointerDepth(instancePath: string): number {
  return instancePath.split("/").length;
}

// The schemaPath prefix identifying which union BRANCH (not just which
// union) an error belongs to -- "#/.../oneOf/1/properties/char/type" ->
// "#/.../oneOf/1" -- so errors from the same branch group together
// regardless of which of that branch's own keywords produced them.
function branchKeyOf(schemaPath: string): string | null {
  const m = /^(.*\/(?:oneOf|anyOf)\/\d+)(?:\/|$)/.exec(schemaPath);
  return m ? m[1]! : null;
}

// [LDB-F35] Most-specific-error selection over a FULL ajv error list
// (`allErrors: true`): a `oneOf`/`anyOf` with no matching branch reports
// one error per branch it tried plus a bookkeeping "must match exactly
// one/any schema" error -- `errors[0]` (the old behaviour) is whichever
// branch ajv happened to evaluate first, not necessarily the branch the
// author meant to satisfy. This groups errors by the union branch they
// came from (`branchKeyOf`), drops any branch whose OWN discriminating
// field failed a `const`/`enum` check (that branch was never a candidate
// -- its other errors, e.g. an incidental `additionalProperties`, are
// noise from evaluating a schema the payload was never trying to match),
// drops the bookkeeping keywords outright, and returns the deepest
// `instancePath` left (ties broken by `keywordRank`, then by the error's
// own position in ajv's array -- deterministic for a fixed schema and ajv
// version, independent of `allErrors`' internal branch-evaluation order,
// per LDB-F37).
function pickMostSpecificError(errors: AjvError[]): AjvError {
  const branches = new Map<string, AjvError[]>();
  for (const e of errors) {
    const bk = branchKeyOf(e.schemaPath);
    if (bk === null) continue;
    const group = branches.get(bk);
    if (group) group.push(e);
    else branches.set(bk, [e]);
  }
  const wrongBranches = new Set<string>();
  for (const [bk, group] of branches) {
    if (group.some((e) => e.keyword === "const" || e.keyword === "enum")) wrongBranches.add(bk);
  }

  function candidatesOf(pool: AjvError[]): AjvError[] {
    return pool.filter((e) => {
      if (UNION_BOOKKEEPING_KEYWORDS.has(e.keyword)) return false;
      const bk = branchKeyOf(e.schemaPath);
      return bk === null || !wrongBranches.has(bk);
    });
  }

  // Fall back in stages so this never returns nothing: first the errors
  // that survive both filters; if every error belonged to a wrong branch
  // (a `kind` naming neither branch at all), fall back to every
  // non-bookkeeping error; if even that is empty (only bookkeeping
  // errors, which shouldn't happen but `errors` is untrusted input from
  // ajv's own runtime), fall back to the raw list.
  const candidates = candidatesOf(errors);
  const pool = candidates.length > 0 ? candidates : errors.filter((e) => !UNION_BOOKKEEPING_KEYWORDS.has(e.keyword));
  const finalPool = pool.length > 0 ? pool : errors;

  let best = finalPool[0]!;
  let bestIndex = errors.indexOf(best);
  for (let i = 1; i < finalPool.length; i++) {
    const e = finalPool[i]!;
    const eDepth = pointerDepth(e.instancePath);
    const bestDepth = pointerDepth(best.instancePath);
    const eIndex = errors.indexOf(e);
    const better =
      eDepth > bestDepth ||
      (eDepth === bestDepth && keywordRank(e.keyword) < keywordRank(best.keyword)) ||
      (eDepth === bestDepth && keywordRank(e.keyword) === keywordRank(best.keyword) && eIndex < bestIndex);
    if (better) {
      best = e;
      bestIndex = eIndex;
    }
  }
  return best;
}

interface DupPosition {
  row: number;
  col: number;
  paths: [string, string];
}

// No two entries share (row, col) -- the same CHARACTER may repeat (a
// duplicate letter), but never at the same physical position twice.
function findDuplicatePosition(p: Payload): DupPosition | null {
  const firstPath = new Map<string, string>();
  for (let i = 0; i < p.keys.length; i++) {
    const pos = p.keys[i]!;
    const key = `${pos.row},${pos.col}`;
    const path = `/keys/${i}`;
    const prior = firstPath.get(key);
    if (prior !== undefined) return { row: pos.row, col: pos.col, paths: [prior, path] };
    firstPath.set(key, path);
  }
  return null;
}

// API 1.47 (LDB-F87): a key's `output`, the two characters one press types.
// The schema holds its length; here: never beside `char`, not whitespace
// only, and one key per output (a reader could not tell which key types it).
// Everything else is stored as written: `th` beside `t` and `h` keys, or with
// neither on the layout, and the same text as a combo's output.
function validateOutputs(p: Payload): ErrBody | null {
  const seen = new Map<string, number>();
  for (let i = 0; i < p.keys.length; i++) {
    const { char, output } = p.keys[i]!;
    if (output === undefined) continue;
    const path = `/keys/${i}/output`;
    if (char !== undefined) return { error: "invalid_payload", message: `a key has either char or output, never both, got char ${JSON.stringify(char)} and output ${JSON.stringify(output)}`, path };
    if (output.trim() === "") return { error: "invalid_payload", message: `keys[].output must not be only whitespace, got ${JSON.stringify(output)}`, path };
    const prior = seen.get(output);
    if (prior !== undefined) return { error: "invalid_payload", message: `duplicate keys[].output ${JSON.stringify(output)} (/keys/${prior}, /keys/${i})`, path };
    seen.set(output, i);
  }
  return null;
}

// charMap: `Payload.keys`' char-bearing entries, projected onto magic.ts's
// own char-keyed vocabulary (`Record<string, Position>`) -- the "primary"
// occurrence of a duplicate char is the FIRST ENTRY FOR IT IN LIST ORDER
// (design/layout-db/24-spark-wire-review.md finding 5: `keys` is an
// ORDERED list and its array order is never resorted/canonicalised). The
// SAME rule `db/formats/mana2/1/translate.ts`'s `fromSpark` uses to pick
// the one "analysed" occurrence of a repeated letter (one canonical rule,
// not two). Irrelevant for any char a magic construct actually names --
// `validateMagicKeysUnique` below refuses those unless they're already
// unique, so there is only ever one occurrence to pick for them.
function charMap(keys: Key[]): Record<string, Position> {
  const out: Record<string, Position> = {};
  for (const k of keys) {
    if (k.char === undefined) continue;
    if (!(k.char in out)) out[k.char] = { row: k.row, col: k.col, finger: k.finger };
  }
  return out;
}

// handOfFinger: magic.ts's own `handOf` reduced to the finger-prefix rule
// alone (L*/R*, thumbs included -- `LT`/`RT` DO count as a hand here, same
// as magic.ts) -- needed here (not imported) only to detect a duplicate
// char whose entries span BOTH hands, below.
function handOfFinger(finger: string): "L" | "R" | null {
  return finger.startsWith("L") ? "L" : finger.startsWith("R") ? "R" : null;
}

// design/layout-db/24-spark-wire-review.md finding 5: a duplicate char
// whose entries span BOTH hands is ambiguous for any chiral key's scaffold
// (which needs ONE hand per char, LDB-F15) -- collected here so
// `validateChiralHandAmbiguity` can refuse it unless every chiral key that
// would otherwise enumerate it excepts it.
function bothHandsChars(keys: Key[]): Set<string> {
  const hands = new Map<string, Set<"L" | "R">>();
  for (const k of keys) {
    if (k.char === undefined) continue;
    const h = handOfFinger(k.finger);
    if (h === null) continue;
    (hands.get(k.char) ?? hands.set(k.char, new Set()).get(k.char)!).add(h);
  }
  const out = new Set<string>();
  for (const [ch, set] of hands) if (set.size > 1) out.add(ch);
  return out;
}

// A both-hands duplicate char is refused for a given chiral key unless
// EITHER that key excepts it OR a raw `rules[]` row already covers the
// exact (char, chiral key) pair (design/layout-db/24-spark-wire-review.md
// round 2's resolution item 4: chiral keys have no `rules[]` of their own,
// so "covered by a rule" can only mean the raw escape hatch names the same
// `inputs` the scaffold would have produced -- the author has already
// pinned down what this ambiguous pair does, nothing left to guess) --
// otherwise that key's scaffold has no well-defined hand to compare against
// for this char (magic.ts's `computeRows` would otherwise silently use
// whichever occurrence `charMap` happens to pick as "primary", hiding the
// ambiguity rather than surfacing it).
function validateChiralHandAmbiguity(p: Payload): ErrBody | null {
  const chiralKeys = p.magic?.chiral_keys ?? [];
  if (chiralKeys.length === 0) return null;
  const ambiguous = bothHandsChars(p.keys);
  // LDB-F76: a mirrored letter is on both hands by definition; the compile treats it as handless for every other chiral key (inert), so it never needs an except.
  for (const mk of p.magic?.mirrored_keys ?? []) ambiguous.delete(mk.key);
  if (ambiguous.size === 0) return null;
  const rawInputs = new Set((p.magic?.rules ?? []).map((r) => r.inputs));
  for (const ck of chiralKeys) {
    const exceptSet = new Set(ck.except ?? []);
    for (const ch of ambiguous) {
      if (exceptSet.has(ch) || rawInputs.has(ch + ck.key)) continue;
      return {
        error: "magic_needs_unique_key",
        message: `${JSON.stringify(ch)} is on both hands; add it to chiral_keys[].except, cover ${JSON.stringify(ch + ck.key)} with a raw rule, or give it a unique position`,
        path: "/keys",
      };
    }
  }
  return null;
}

// design/layout-db/23-geometry.md's duplicate-characters follow-up: every
// char a magic construct NAMES (a magic/chiral key's own char, an adaptive
// swap's trigger or either swap member, a magic key rule's `after`, any
// `except[]` entry) must be unique among `keys`' char-bearing entries --
// magic addresses a layout by character, so a named char with more than one
// physical occurrence is genuinely ambiguous. `400 magic_needs_unique_key`
// (LDB-F33), naming the char.
// LDB-F79 (API 1.43): the chars split by HOW they are named. `position`: a magic key, a chiral key, an adaptive swap's members -- each IS a key (a
// swap trades two). `context`: a magic rule's `after` (a string, or each char of a skip array), a magic or chiral key's `except`, an adaptive swap's
// trigger -- the character typed before. A mirrored key of the payload (its two positions are its two copies) may be named as a context, never by
// position (the compile expands a context naming it to both copies, magic.ts).
function collectMagicChars(m: MagicIntent): { all: Set<string>; position: Set<string> } {
  const all = new Set<string>(); // every named char, in the order this check has always reported them
  const position = new Set<string>();
  const pos = (c: string): void => { all.add(c); position.add(c); };
  for (const mk of m.magic_keys ?? []) {
    if (typeof mk.key === "string") pos(mk.key);
    for (const r of mk.rules ?? []) {
      if (typeof r.after === "string") all.add(r.after);
      // a skip rule's context (design/alts/43-skip-magic-wire.md): each character it names, never the null
      else if (Array.isArray(r.after)) for (const c of r.after) if (typeof c === "string") all.add(c);
    }
    for (const c of mk.except ?? []) if (typeof c === "string") all.add(c);
  }
  for (const ck of m.chiral_keys ?? []) {
    if (typeof ck.key === "string") pos(ck.key);
    for (const c of ck.except ?? []) if (typeof c === "string") all.add(c);
  }
  for (const sw of m.adaptive_swaps ?? []) {
    if (typeof sw.trigger === "string") all.add(sw.trigger);
    for (const c of sw.swap ?? []) if (typeof c === "string") pos(c);
  }
  return { all, position };
}

// LDB-F76 (API 1.41): the checks a mirrored key owes the compile, and nothing more (akldb stores more, refuses less). Its `key` is one code point on
// EXACTLY two positions of `keys` (0, 1 or 3+ is refused); it is neither a magic key nor a chiral key; no letter is named twice. Both copies on the
// same hand is stored (the client shows the error, the compile emits nothing); `except` contexts are not checked against `keys`.
function validateMirroredKeys(p: Payload): ErrBody | null {
  const list = p.magic?.mirrored_keys ?? [];
  if (list.length === 0) return null;
  const counts = new Map<string, number>();
  for (const k of p.keys) if (k.char !== undefined) counts.set(k.char, (counts.get(k.char) ?? 0) + 1);
  const magicChars = new Set((p.magic?.magic_keys ?? []).map((k) => k.key));
  const chiralChars = new Set((p.magic?.chiral_keys ?? []).map((k) => k.key));
  const seen = new Set<string>();
  for (let i = 0; i < list.length; i++) {
    const mk = list[i]!;
    const path = `/magic/mirrored_keys/${i}/key`;
    if (!isSingleChar(mk.key)) return { error: "invalid_payload", message: `mirrored_keys[].key must be a single character, got ${JSON.stringify(mk.key)}`, path };
    if (seen.has(mk.key)) return { error: "invalid_payload", message: `duplicate mirrored_keys.key ${JSON.stringify(mk.key)}`, path };
    seen.add(mk.key);
    if (magicChars.has(mk.key)) return { error: "invalid_payload", message: `${JSON.stringify(mk.key)} is both a magic key and a mirrored key -- a key is one or the other`, path };
    if (chiralChars.has(mk.key)) return { error: "invalid_payload", message: `${JSON.stringify(mk.key)} is both a chiral key and a mirrored key -- a key is one or the other`, path };
    const n = counts.get(mk.key) ?? 0;
    if (n !== 2) {
      return { error: "invalid_payload", message: `mirrored_keys[].key ${JSON.stringify(mk.key)} must be on exactly two positions of keys (one per hand), found ${n}`, path };
    }
  }
  return null;
}

function validateMagicKeysUnique(p: Payload): ErrBody | null {
  if (p.magic === undefined) return null;
  const counts = new Map<string, number>();
  for (const k of p.keys) {
    if (k.char === undefined) continue;
    counts.set(k.char, (counts.get(k.char) ?? 0) + 1);
  }
  const { all, position } = collectMagicChars(p.magic);
  const mirrored = new Set((p.magic.mirrored_keys ?? []).map((mk) => mk.key));
  for (const ch of all) {
    if (mirrored.has(ch) && !position.has(ch)) continue; // LDB-F79: a mirrored letter named only as a context stands for its two copies, not ambiguous
    if ((counts.get(ch) ?? 0) > 1) {
      return {
        error: "magic_needs_unique_key",
        message: `magic names ${JSON.stringify(ch)}, which appears on more than one position -- a magic-referenced character must be unique`,
        path: "/keys",
      };
    }
  }
  return null;
}

// design/layout-db/23-geometry.md §4.4 had a geometry check pass here (the
// thumb-row rule: a thumb finger LT/RT never sits on rows -1..2). saltorbit
// retired it 2026-11-13 (tracker spark-aklgg-issues #134, LDB-F27/F42/F43 as
// amended): a key may carry a thumb finger on ANY row, letter rows included;
// clients draw it in place and analyse it as a thumb press. Nothing else
// geometric is refused (rules 1/2/4 went with `board`, 26-no-board.md; the
// space refusal went with #333), so there is no validateGeometry any more --
// the schema and the duplicate-position check are the whole shape contract.

// LDB-F52 extends design/alts/07-format.md. Per alt, in index order and
// in this order (first violation wins, each names its own path):
//   1. `ngram` has 1, 2 or 3 items, each a one-code-point string or null
//                                                        -> /alts/i/ngram
//   2. null only at the middle of a 3-item ngram          -> /alts/i/ngram
//      (a unary ngram has exactly one literal)
//   3. `fingers` has one entry per ngram item            -> /alts/i/fingers
//   4. null in `fingers` exactly where the ngram has null -> /alts/i/fingers
//   5. `copies`, when present, has one entry per ngram item, and null at the
//      wildcard (LDB-F93)                                 -> /alts/i/copies
//   6. multigrams cannot repeat; unary key/finger pairs cannot repeat. `copies`
//      is part of what is compared (all null == absent)   -> /alts/i/ngram
// That `fingers` entries are finger codes or null is the schema's rule (items
// enum). A code equal to the key's own finger is NOT refused. Deliberately
// NOT checked (akldb is permissive; the analyzers decide): an alt naming a
// one-character combo's output key, and (LDB-F71, API 1.38, saltorbit
// 2026-11-23) a literal item that is not one of this layout's keys -- e.g.
// `"` (shifted `'`) or `∞`. Such an alt is stored and served as written;
// a reader with no position for that character skips the alt. Nor is `copies`
// compared with `magic.mirrored_keys`: a side on a letter that is not mirrored
// is stored as written and means nothing.
function validateAlts(alts: Alt[] | undefined): ErrBody | null {
  if (alts === undefined) return null;
  const seen = new Set<string>();
  for (let i = 0; i < alts.length; i++) {
    const alt = alts[i]!;
    const base = `/alts/${i}`;
    const ngram = alt.ngram;
    const shown = JSON.stringify(ngram);
    if (ngram.length < 1 || ngram.length > 3) {
      return { error: "invalid_payload", message: `alts[].ngram must have 1, 2 or 3 items, got ${shown}`, path: `${base}/ngram` };
    }
    for (let p = 0; p < ngram.length; p++) {
      const item = ngram[p] ?? null;
      if (item === null) {
        if (!(ngram.length === 3 && p === 1)) {
          return {
            error: "invalid_payload",
            message: `alts[].ngram ${shown} has a wildcard null at position ${p}; null is allowed only as the middle of a 3-item ngram`,
            path: `${base}/ngram`,
          };
        }
      } else if ([...item].length !== 1) {
        return { error: "invalid_payload", message: `alts[].ngram ${shown} has ${JSON.stringify(item)} at position ${p}; each item must be exactly one code point or null`, path: `${base}/ngram` };
      }
    }
    const fingers = alt.fingers;
    if (fingers.length !== ngram.length) {
      return {
        error: "invalid_payload",
        message: `alts[].fingers ${JSON.stringify(fingers)} must have one entry per item of ngram ${shown} (${ngram.length}), got ${fingers.length}`,
        path: `${base}/fingers`,
      };
    }
    for (let p = 0; p < ngram.length; p++) {
      const wildNgram = ngram[p] === null;
      const wildFingers = fingers[p] === null;
      if (wildNgram && !wildFingers) {
        return {
          error: "invalid_payload",
          message: `alts[].fingers ${JSON.stringify(fingers)} must have null at position ${p}, where ngram ${shown} has its wildcard`,
          path: `${base}/fingers`,
        };
      }
      if (!wildNgram && wildFingers) {
        return {
          error: "invalid_payload",
          message: `alts[].fingers ${JSON.stringify(fingers)} has null at position ${p}, where ngram ${shown} has ${JSON.stringify(ngram[p])}; null belongs only at the ngram's wildcard`,
          path: `${base}/fingers`,
        };
      }
    }
    const copies = alt.copies;
    if (copies !== undefined) {
      if (copies.length !== ngram.length) {
        return {
          error: "invalid_payload",
          message: `alts[].copies ${JSON.stringify(copies)} must have one entry per item of ngram ${shown} (${ngram.length}), got ${copies.length}`,
          path: `${base}/copies`,
        };
      }
      const wild = ngram.indexOf(null);
      if (wild >= 0 && copies[wild] !== null) {
        return {
          error: "invalid_payload",
          message: `alts[].copies ${JSON.stringify(copies)} must have null at position ${wild}, where ngram ${shown} has its wildcard`,
          path: `${base}/copies`,
        };
      }
    }
    const sides = copies?.some((c) => c !== null) ? JSON.stringify(copies) : "";
    const id = (ngram.length === 1 ? JSON.stringify([ngram, fingers]) : shown) + sides;
    if (seen.has(id)) {
      return { error: "invalid_payload", message: ngram.length === 1 ? `duplicate unary alt key/finger assignment ${shown} ${JSON.stringify(fingers)}` : `duplicate alts[].ngram ${shown}`, path: `${base}/ngram` };
    }
    seen.add(id);
  }
  return null;
}

// design/alts/07-format.md: `combos[].keys` is exactly two DISTINCT layout
// chars (charMap, no uniqueness requirement -- same as an alt's `key`); no
// duplicate unordered `keys` pair across the whole array; `output` is 1-2
// code points; no duplicate `output` across the whole array but a shift label
// (`SHARED_COMBO_OUTPUTS`, API 1.46). Output chars need not be keys (nothing
// checks them against `keys` at all).
// API 1.46 (LDB-B5043): the combo outputs several combos may share -- the shift labels ⇧ and ⇪ (a layout that types Shift with two
// combos, one per hand; docs/decisions/22-spark-spec.md section 5b). Every other output stays one combo's.
export const SHARED_COMBO_OUTPUTS: ReadonlySet<string> = new Set(["\u21e7", "\u21ea"]);

function validateCombos(combos: Combo[] | undefined, keys: Record<string, Position>): ErrBody | null {
  if (combos === undefined) return null;
  const seenPairs = new Set<string>();
  const seenOutputs = new Set<string>();
  for (let i = 0; i < combos.length; i++) {
    const combo = combos[i]!;
    const base = `/combos/${i}`;
    const [a, b] = combo.keys;
    if (!isSingleChar(a)) return { error: "invalid_payload", message: `combos[].keys must each be a single character, got ${JSON.stringify(a)}`, path: `${base}/keys/0` };
    if (!isSingleChar(b)) return { error: "invalid_payload", message: `combos[].keys must each be a single character, got ${JSON.stringify(b)}`, path: `${base}/keys/1` };
    if (a === b) return { error: "invalid_payload", message: `combos[].keys must name two distinct characters, got ${JSON.stringify(a)} twice`, path: `${base}/keys` };
    if (!(a in keys)) return { error: "invalid_payload", message: `combos[].keys ${JSON.stringify(a)} is not one of this layout's keys`, path: `${base}/keys/0` };
    if (!(b in keys)) return { error: "invalid_payload", message: `combos[].keys ${JSON.stringify(b)} is not one of this layout's keys`, path: `${base}/keys/1` };

    const pairKey = [a, b].sort().join("\u0000");
    if (seenPairs.has(pairKey)) {
      return { error: "invalid_payload", message: `combos entries collide on the same pair of keys (${JSON.stringify(a)}, ${JSON.stringify(b)})`, path: `${base}/keys` };
    }
    seenPairs.add(pairKey);

    const outCps = [...combo.output];
    if (outCps.length < 1 || outCps.length > 2) {
      return { error: "invalid_payload", message: `combos[].output must be 1-2 code points, got ${JSON.stringify(combo.output)}`, path: `${base}/output` };
    }
    // (API 1.46, LDB-B5043: a shift label may be several combos' output -- Shift typed by two combos, one per hand)
    if (seenOutputs.has(combo.output) && !SHARED_COMBO_OUTPUTS.has(combo.output)) {
      return { error: "invalid_payload", message: `duplicate combos[].output ${JSON.stringify(combo.output)}`, path: `${base}/output` };
    }
    seenOutputs.add(combo.output);
  }
  return null;
}

// API 1.44: `shift` -- every `keys[].key` and every `pairs[].base`/`shifted`
// (when not null) is exactly one code point, no two `keys` entries share a
// `key`, no two `pairs` share a `base`. Nothing is checked against the layout
// (akldb stores more and refuses less, LDB-F71): a `key` or base off the layout
// and a shifted char that is also a key are stored as written, and a char on
// several positions is fine (every one is a shift key; no magic-style
// uniqueness).
function validateShift(p: Payload): ErrBody | null {
  const shift = p.shift;
  if (shift === undefined) return null;
  const bad = (message: string, path: string): ErrBody => ({ error: "invalid_payload", message, path });
  // A pairs-only shift (`keys: []`, `pairs` non-empty) declares no shift key
  // of its own: its pairs override the ones a reader's own default shift
  // types (aklgg's implicit pinky shifts, say). Neither keys nor pairs says
  // nothing, so it is refused rather than stored as a no-op.
  if (shift.keys.length === 0 && (shift.pairs ?? []).length === 0) return bad("shift needs at least one keys[] entry or one pairs[] entry", "/shift");
  const seenKeys = new Set<string>();
  for (let i = 0; i < shift.keys.length; i++) {
    const k = shift.keys[i]!.key;
    if (!isSingleChar(k)) return bad(`shift.keys[].key must be exactly one code point, got ${JSON.stringify(k)}`, `/shift/keys/${i}/key`);
    if (seenKeys.has(k)) return bad(`duplicate shift.keys[].key ${JSON.stringify(k)}`, `/shift/keys/${i}/key`);
    seenKeys.add(k);
  }
  const seenBases = new Set<string>();
  const pairs = shift.pairs ?? [];
  for (let i = 0; i < pairs.length; i++) {
    const { base, shifted } = pairs[i]!;
    if (!isSingleChar(base)) return bad(`shift.pairs[].base must be exactly one code point, got ${JSON.stringify(base)}`, `/shift/pairs/${i}/base`);
    if (shifted !== null && !isSingleChar(shifted)) return bad(`shift.pairs[].shifted must be exactly one code point or null, got ${JSON.stringify(shifted)}`, `/shift/pairs/${i}/shifted`);
    if (seenBases.has(base)) return bad(`duplicate shift.pairs[].base ${JSON.stringify(base)}`, `/shift/pairs/${i}/base`);
    seenBases.add(base);
  }
  return null;
}

// validate: schema -> the ported validateRuleSet rules + 01 §2.1's additions
// (positions, magic referencing real keys, `except` single code
// points) -> the lower()/collision check (07 §5). Never throws. 21-formats
// .md D10 dropped the free-form `x` field (and its byte-cap check,
// `validateX`/`canonicalBytes`, that used to run here) -- the schema's
// `additionalProperties: false` now refuses a payload that carries one.
export function validate(p: unknown): ValidationResult {
  if (!ajvValidate(p)) {
    // [LDB-F35] The fast (allErrors: false) pass already told us the
    // payload is invalid; re-run the allErrors:true validator on the SAME
    // payload only now, off the happy path, to see every branch's errors
    // and pick the most specific one -- `ajvValidate.errors?.[0]` alone
    // (the old behaviour) was whichever error ajv's single-error mode
    // happened to stop on, not necessarily the one naming the real fault
    // inside a `oneOf`/`anyOf` union.
    ajvValidateAll(p);
    const errs = ajvValidateAll.errors ?? ajvValidate.errors ?? [];
    const err = errs.length > 0 ? pickMostSpecificError(errs) : undefined;
    return {
      ok: false,
      error: {
        error: "invalid_payload",
        message: err ? errorText(err) : "invalid spark/1 payload",
        path: err?.instancePath || "/",
      },
    };
  }

  const payload = p as unknown as Payload;

  const dupPos = findDuplicatePosition(payload);
  if (dupPos) {
    return {
      ok: false,
      error: {
        error: "invalid_payload",
        message: `duplicate position row ${dupPos.row} col ${dupPos.col} (${dupPos.paths[0]}, ${dupPos.paths[1]})`,
        path: dupPos.paths[1],
      },
    };
  }

  const outputErr = validateOutputs(payload);
  if (outputErr) return { ok: false, error: outputErr };

  const mirrorErr = validateMirroredKeys(payload);
  if (mirrorErr) return { ok: false, error: mirrorErr };

  const uniqueErr = validateMagicKeysUnique(payload);
  if (uniqueErr) return { ok: false, error: uniqueErr };

  const chiralErr = validateChiralHandAmbiguity(payload);
  if (chiralErr) return { ok: false, error: chiralErr };

  const keys = charMap(payload.keys);
  const magicErr = validateMagicSemantics(payload.magic, keys);
  if (magicErr) return { ok: false, error: { error: magicErr.code ?? "invalid_payload", message: magicErr.message, path: magicErr.path } };

  const altsErr = validateAlts(payload.alts);
  if (altsErr) return { ok: false, error: altsErr };

  const combosErr = validateCombos(payload.combos, keys);
  if (combosErr) return { ok: false, error: combosErr };

  const shiftErr = validateShift(payload);
  if (shiftErr) return { ok: false, error: shiftErr };

  const rows = computeRows(payload.magic, keys, payload.keys);
  const collision = findCollision(rows);
  if (collision) {
    return {
      ok: false,
      error: {
        error: "magic_collision",
        message: collision.message,
        inputs: collision.inputs,
        from: collision.from,
        path: collision.path,
        ...(collision.hint ? { hint: collision.hint } : {}),
      },
    };
  }

  return { ok: true };
}

// `lower` renamed `compileMagic` (20-spark.md S1): `lower` left the
// `FormatModule` contract entirely (registry.ts's `role` replaces it), so
// every format's own compile step is now just a named export, not a
// registry-dispatched method. Logic byte-identical to the old `lower()`.
export function compileMagic(p: Payload): Row[] {
  return resolveRows(computeRows(p.magic, charMap(p.keys), p.keys)).map(({ inputs, output, type }) => ({ inputs, output, type }));
}

export function hasMagic(p: Payload): boolean {
  return compileMagic(p).length > 0;
}

// design/alts/07-format.md: envelope flags beside `has_magic` (optional on
// `FormatModule` -- registry.ts's own comment; mana2/1 doesn't implement
// either, it has no `alts`/`combos` of its own to report).
export function hasAlts(p: Payload): boolean {
  return (p.alts?.length ?? 0) > 0;
}

export function hasCombos(p: Payload): boolean {
  return (p.combos?.length ?? 0) > 0;
}

// spark/1 -> mana2/1 holds only a layout mana2/1 cannot write (LDB-F72: a
// column past MANA2_MAX_COLS, more than five key rows, a key or combo key
// that is not one token); 12 §2.5's other held cases are in the mana2 ->
// spark direction. spark's `to` never listed `cmini/1` (20-spark
// .md S1): cmini was always reached through the unregistered adapter, and
// 21-formats.md D5 deleted that read path entirely -- there is no cmini
// export left at all now.
export const to: Record<string, (p: Payload) => Mana2Payload | Mana2Held> = {
  "mana2/1": mana2FromSpark,
};
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const from: Record<string, (p: any) => any> = {
  "mana2/1": mana2ToSpark, // can return `{held:true,...}` -- `from` is never called by registry.ts's translate(), see the import comment above
};

// Re-exported so isSingleChar-shaped call sites elsewhere in this format
// (fixtures, magic.ts) don't need a second import path.
export { isSingleChar };

// registry.ts's optional PATCH slot (09 §3 T4) -- see edits.ts.
export { edits } from "./edits.ts";
