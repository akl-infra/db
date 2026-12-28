# 22 — spark/1 spec (normative, as implemented)

This is the normative specification of `spark/1`, the one stored layout
format (`db/formats/spark/1/`). Every rule below is backed by the schema, a
`validate()` branch, an invariant id (`LDB-F..`/`LDB-P..`), or a golden
file, cited in small print under the rule. Known gaps between this page
and the code are tracked in `design/layout-db/review/LEDGER.md` (row S1)
rather than resolved silently here.

## 0. Status and versioning

`spark/1` is edited in place until akldb's first outside adopter. Today
the frozen-fixture list is empty, so no fixture is protected from a
same-slice edit.

*Enforced by: `db/tests/formats/frozen.test.ts` (empty list); `db/INVARIANTS.md` LDB-F6 (suspended).*

After the first outside adopter, a change is same-major iff every existing
fixture's `.lowered.json` and `.mana2-1.json` golden stays byte-identical.
Anything that changes a golden is a new major. A pinned major keeps
reading and writing (the promise `db/docs/adoption.md` §8 makes for a
future major).

*This rule is a review policy, not yet a mechanical gate: `frozen.test.ts` only compares against an explicit list that is empty today, so nothing in CI currently stops a same-major edit from changing a golden (LEDGER.md row S1).*

akl.gg and the spark bot read and write `spark/1`. Nothing requires any
other client to.

*`db/docs/adoption.md` §1.*

Owner: `DB` (+ akl.gg). Changes go through `db/formats/spark/1/OWNERS`.

## 1. Record vs payload

A layout is one record. The record's own fields (its **envelope**) are
independent of any format it stores; `spark/1` is only the payload shape
below.

| envelope (layout identity, format-independent) | payload (`spark/1`'s own shape) |
|---|---|
| `id` (ULID, the identity: see §2's note on identity), `name`, `owner`, `layout_rev`, `created_at`, `modified_at`, `author_modified_at` (null until a person's write sets it; decision 32), `deleted`, `like_count`, `link`, `upstream`, `source` | `keys`, `board`, `magic?` |
| `formats["spark/1"]`: `{rev, created_at, modified_at, has_magic, source}` | |

*Envelope shape: `db/src/core/records.ts:26-63` (`LayoutRow`, `FormatRow`).*

Identity is the record's id, an ULID minted at creation, never the name. A
rename keeps the id, rev chain, likes and history. `{ref}` in a route
resolves by id first, then by name; a lookup by name is a lookup, not an
identity.

*`db/src/core/records.ts:65-69` (`isUlidShaped`, `ULID_RE`).*

Two payload fields the earlier design proposed were dropped entirely
rather than kept as non-semantic: `magic.notes` and `magic.updated`. No
writer ever produced them (neither the importer nor `liftRules`), and a
field that is "non-semantic" but still bumps `payload_json`'s canonical
bytes (and so a format rev) on every touch is a contradiction on the wire.
The schema refuses both outright.

*`db/formats/spark/1/magic.ts:107-119`; `db/formats/spark/1/schema.json` (`magic`'s `additionalProperties: false`, lines 32-52).*

Two envelope fields the review round found genuinely missing are now
implemented, not deferred:

- **A display name for `owner`.** `GET /v1/authors` and `GET
  /v1/authors/{user_id}` map a Discord snowflake to a name and back.
  *`db/src/routes/authors.ts`.*
- **A moderated `link`.** `link: string | null` on the envelope is the
  layout's approved link; a pending, rejected or superseded value never
  reaches it or any public wire shape. The importer can also approve a
  link automatically from cmini's own `link` field.
  *`db/src/core/records.ts:46-49`; `db/INVARIANTS.md` LDB-MD3, LDB-MD5.*

Still genuinely deferred, by name: a layout date distinct from the
record's own `created_at` (cmini's own authoring date, when it differs
from when akldb first imported the layout), and view counts. Neither
has a column, a route or an invariant today.

## 2. Identity

A `char` is one Unicode code point, compared exactly as stored: no
case-folding, no Unicode normalization (writers should send NFC), no
locale rules, nothing reserved. `"E"` and `"e"` are different keys.

*Enforcement scope, as implemented, is narrower (LEDGER.md row S1): `validate()` only checks single-code-point-ness for characters a magic construct NAMES (`isSingleChar`, `db/formats/spark/1/magic.ts:37-39`, called from `validateMagicSemantics`), never for a plain `keys[].char` entry.*

`" "` (a literal space, U+0020) is an ordinary `char` value like any
other, closing F11/#333: it may sit on a position, may duplicate (the
same rules as any other char, §3), and may be named by a magic construct
(a magic key's own `key`, a chiral key's `key`, an adaptive swap's `swap`
member, or a rule's `after`) -- all under the same rules any char
follows. No payload shape change and no format-version bump: every
payload valid before #333 stays valid. mana2's own `space` token becomes
a real `" "` key at that position on import, main grid and thumbs alike
-- lossless both ways with the export direction (§7).

*`db/formats/spark/1/index.ts` (the former `validateGeometry` refusal, removed); `db/formats/mana2/1/translate.ts` (`toSpark`/`fromSpark`).*

One rule for clients comes with #333: a layout that has a `" "`
key never gets the scoring engine's IMPLICIT spacebar (akl.gg's
"spacegrams" thumb) -- spacegrams-on scoring uses the layout's own placed
`" "` key instead of guessing a thumb. This is the scoring engine's
behaviour (akl.gg, not this repo); stated here because it is the reason a
`" "` key changes what a client computes from a record, not the record
itself.

`computeRows` (`db/formats/spark/1/magic.ts`) never lets a `" "` key
into the compiled board-char scaffold: `layoutChars` excludes all
whitespace unconditionally, matching the site compiler's own
`magicScaffoldChars` (aklgg `web/src/core/rules.ts` +
`magicScaffold.ts`, which excludes whitespace from its own board
enumeration). The only default row after a space stays the existing
LDB-F14 extra row (`" "+key -> " "+default`, never for `repeat`) --
compiled rows for a layout WITH a `" "` key are therefore byte-for-byte
identical to the same layout WITHOUT one, for default, repeat, and an
explicit `after: " "` magic rule alike.

A position is `(row, col)`, both integers (`row` 0 to 4, `col` >= 0). No
two `keys` entries may share a position; the same character may still sit
on more than one position (a duplicate letter, §3).

*Schema: `db/formats/spark/1/schema.json:24-25`. Uniqueness: `db/formats/spark/1/index.ts:123-134` (`findDuplicatePosition`, `400 invalid_payload`, path `/keys/<i>` of the second entry).*

## 3. Keys

`keys` is a required, ordered array. Each entry is `{char?, output?, row, col,
finger}`. `row`, `col` and `finger` are required on every entry, including
a free position (no `char` and no `output`): there is no "positionless" entry, and a free
position still needs a finger for the hand split and the mana2 fingermap.

*Schema: `db/formats/spark/1/schema.json:18-29` (`required: ["row","col","finger"]`).*

`finger` is one of `LP LR LM LI RI RM RR RP LT RT`. `TB` is not in the
enum: it never reaches storage. The importer resolves every `TB` (and
every `LT`/`RT` whose column disagrees with its side) to `LT`/`RT` by
column at import time (§8); nothing downstream ever sees `TB` again.

*Schema: `db/formats/spark/1/schema.json:26-28`. LDB-F28.*

**`output`: one key, two characters** (API 1.47, LDB-F87). A key that types
two characters with one press, such as a `th` key, carries `output` instead of
`char`: `{"output": "th", "row": 1, "col": 4, "finger": "LI"}`. It is exactly
two code points, not whitespace only, never beside a `char`, and no two keys
share one. Nothing else is checked: `t` and `h` may have their own keys or not,
and a combo may have the same output. The key is not a character of the layout,
so nothing that names a key by its character can name it (§5 magic, §5a alts,
§5b combo keys, `fingermap`), and it adds no compiled magic rows: a rule after
`h` belongs to the character `h` (§5.4). `char` is never used for two
characters; one old layout has such a `char`, which is still stored and read.

*Schema: `db/formats/spark/1/schema.json`'s `key` `$def` (length). Semantics: `db/formats/spark/1/index.ts`'s `validateOutputs`.*

The same character may appear on more than one entry (a mirrored key on
both hands, e.g. two `y`s). `keys` is never resorted or canonicalised by
position: **array order is the contract.** For a character with more than
one entry, the first entry in list order (never the lowest `(row, col)`)
is its primary; every later entry for that character is a secondary
occurrence (what happens to it on lowering is §7).

*`db/formats/spark/1/index.ts:136-153` (`charMap`, the primary-selection rule used by validation, magic lookups and the mana2 lowering); LDB-F33; `db/formats/mana2/1/translate.ts` (the reciprocal "list order is the analysed key" rule at the duplicate-lowering site, around line 432).*

A character that a magic construct actually **names** — a magic key's own
`key`, a chiral key's own `key`, an adaptive swap's `trigger` or either
`swap[]` member, a magic key rule's `after`, or any `except[]` entry —
must have **at most one** entry among `keys`' char-bearing entries. More
than one is refused. A magic key, a chiral key, a swap trigger and a swap
member must also have **at least one**: a rule set that names a key the
layout doesn't have is refused (`400 invalid_payload`, `... is not one of
this layout's keys`, LDB-F22; `formats/spark/1/magic.ts`
`validateMagicSemantics`). A rule's `after` or an `except[]` entry may have
zero: it simply gets no scaffold row. So may a swap `trigger` of `" "`
(space), on every layout (amended 2026-11-23, saltorbit, API 1.38, LDB-F71):
a trigger is context, the character typed just before, and space is typed on
every layout whether or not `keys` lists it. Only U+0020 is exempt.

*`db/formats/spark/1/index.ts:218-260` (`collectMagicChars`, `validateMagicKeysUnique`); error `400 magic_needs_unique_key`, path `/keys` — not `/keys/<i>` (LEDGER.md row S1). LDB-F33.*

A plain duplicate character that no magic construct names carries no such
requirement, **unless** its own entries span both hands. In that case any
`chiral_keys[]` entry would have no well-defined hand to enumerate it
against, so it is refused for that chiral key unless the chiral key
excepts the character, or a raw `rules[]` row already covers the exact
`(character, chiral key)` pair.

*`db/formats/spark/1/index.ts:163-210` (`bothHandsChars`, `validateChiralHandAmbiguity`); error `400 magic_needs_unique_key`, path `/keys`. LDB-F33.*

A magic-named or chiral-hand-ambiguous character that is refused this way
still resolves automatically for the case the format DOES allow: an
explicit rule for a two-handed character fires on whichever physical key
produced the emitted character, since a lowered row's context is the
emitted character (§5.4), which carries no hand. This is not a special
case anyone codes; it falls out of character-identity contexts.

## 4. Geometry and thumbs

**There is no `board` field.** A payload says where every key sits (`row`,
`col`) and which finger presses it; it never says what physical board it
is drawn or analysed on. That is the reader's own choice -- akl.gg's
rowstag/ortho comparison view, the bot's engine context, a mana user's
own `.jsonc` -- and never a property of the record
(`design/layout-db/26-no-board.md`, saltorbit 2026-09-13, reversing
`23-geometry.md`'s one-word `board`). A payload carrying `board` is refused
(`400 invalid_payload`, path `/`, the schema's `additionalProperties:
false`). An ISO layout's extra key is simply one more `keys` entry (row 2
running 11 wide); nothing else about it is recorded.

*Schema: `db/formats/spark/1/schema.json` (`required: ["keys"]`, no `board` property). LDB-F40.*

**There is no hand split in the format.** Every finger-row entry's
`finger` says which hand it belongs to; where a client draws the gap
between the hands is that client's own decision. (Until 2026-09-24 the
format package exported a `handSplit`/`handSplitRows` for clients to
mirror; nothing in akldb used them, and their minimum-over-rows rule drew
a row with a hole next to the gap one column early.)

**Thumbs.** A thumb key is any entry whose `finger` is `LT` or `RT`, on
ANY row (amended 2026-11-13, saltorbit, tracker spark-aklgg-issues #134:
the former "never on a finger row, 0-2" refusal is retired). Clients draw
a thumb key where it is stored -- a thumb on a letter row is drawn in
place -- and analyse it as a thumb press. Two thumb rows (3 and 4) are
both legal; a non-thumb key on row 3 is also legal (the 22 real
number-row layouts). **The label is the hand**: a key's finger being `LT`
or `RT` is what makes it a left or right thumb, at whatever column it
sits, never re-derived by column.

*No row restriction: `validateGeometry` (the former rule 3) was removed from `db/formats/spark/1/index.ts` on 2026-11-13; LDB-F27 as amended (LDB-F70). Label-is-hand: `db/formats/mana2/1/translate.ts` (`fromSpark`'s thumb-string split checks `finger === "LT"` / `"RT"` directly, no column re-anchoring) and `LDB-F29`.*

**Named fingerings are derived labels, never stored, and never refuse a
write.** A client classifies a layout's rows 0-2 against its fixed
references (`standard`, `angle`, `nokwts`, `meteorite`, the ISO pair since
2026-10-10, left hand only; the right hand is always `RI RI RM RR RP`),
else `custom`. akldb does not do this at all (its own copy of the
classifier was deleted 2026-10-10 as unused, LDB-F30/F32 retired): the
reference implementations are aklgg's `scripts/build_web.py`,
`web/src/state/boardVerbs.ts` and `bot/src/spark/format.ts`, kept in step
by aklgg's own tests. Nothing gates a classification at write time (there
is no board word to gate it on, §4): a payload whose fingers happen to
read as `angle` is accepted whatever it is later drawn on.

*LDB-F27. Explicit drop of the write-time rule: `db/formats/spark/1/index.ts`'s own comment ("Rule 4 ... is NOT enforced here").*

## 5. Magic

### 5.1 The primitive

Every idiom `magic` expresses expands to one shape: a binding `(context,
key) -> output`, where context is the character emitted immediately
before `key` was pressed, or `' '` at word start. `rules[].inputs` is that
same pair spelled out directly (a two-code-point string: context then
key). `magic_keys`, `chiral_keys` and `adaptive_swaps` are macros over this
one primitive; `compileMagic()` is the expansion.

*`db/formats/spark/1/magic.ts:189-297` (`computeRows`, the one function that performs every expansion).*

### 5.2 Idioms and their expansions

**Magic keys** (`magic_keys[]`, each `{key, default?, rules?, except?}`).
For every other layout character `c` not excluded (see 5.5's exclusion
rule) and not in `except`:

- `default: {kind: "repeat"}` emits the row `c+key -> c+c`, tag `repeat`.
- `default: {kind: "char", char: "e"}` emits `c+key -> c+e`, tag `default:e`.
- no `default` emits nothing for `c`.

A literal (`char`) default additionally emits one word-start row, `'
'+key -> ' '+default.char` (not gated by `except`, since the site's own
scaffold this ports has no such list for this one row); a repeat default
gets no such row (repeating a space types text nobody analyzes).

*`db/formats/spark/1/magic.ts:219-260`. LDB-F14 (the word-start row), LDB-F15 (the exclusion rule, below).*

`magic_keys[].rules[]` (each `{after, emit}`, `design/layout-db/
27-magic-emit.md`) is an explicit override: after the n-gram `after` the
key emits `emit`, so it lowers to `after+key -> after+emit` directly, and
REPLACES that key's own scaffold row for the same `after` rather than
colliding with it. `after` is any non-empty string (a longer context such
as `th` is legal and replaces no scaffold row); `emit` is any non-empty
string. A magic key never rewrites its context -- a row that would
(`a* -> xy`) is a raw `rules[]` entry, not a magic-key rule. The old
`{after, output}` shape (with `output` repeating the context) is refused
by the schema, never re-read.

*`db/formats/spark/1/magic.ts:257-259`.*

**Chiral keys** (`chiral_keys[]`, each `{key, same?, opposite?, except?}`).
For every layout character `c` with a resolvable hand, not in `except`:
emits `c+key -> c+(c or same/opposite's char)`, using `same` when `c` is
on the chiral key's own hand, `opposite` otherwise. The chiral key's own
character is itself enumerated (it is always on its own hand, so it always
takes `same`), producing a self row `key+key`.

**Mirrored keys (`mirrored_keys[]`, each `{key, prefer, except?}`; LDB-F76/F77,
API 1.41; saltorbit 2026-11-29).** A letter `L` on exactly two positions of
`keys`, one per hand. `prefer` (`opposite`/`same`) picks which copy types after
a key; `except` holds 1- or 2-code-point contexts (a space is legal) that turn
the preference around. Regular chiral keys are untouched. Compile: with the two
copies on known, different hands (thumbs belong to their hand), BOTH copies take
a stand-in character (S_left, S_right: the first two private-use code points from
U+E000 not in `keys`, left copy first; successive pairs for several entries) and
each compiles through the chiral loop as `{key: S, opposite|same: L}` with
`except` as its flip list; the letter itself is not a key of the compile. After
every prior key with a hand exactly one copy types `L` (same: the copy on its
hand; opposite: the other). A one-character `except` entry `e` turns that around
after `e`; a two-character `ab` is the named row `a b S -> a b L` for the copy not
chosen at `b`'s hand and the identity row for the other;
no-hand entries are inert; an adaptive swap on the same trigger and key wins.
Same-hand, unknown-hand or not-two-position pairs compile nothing (stored, not
refused: the client shows the error). The mirrored letter has no single hand,
so it is not a prior key of any chiral key (its two stand-ins are) and exempt from the
both-hands refusal (`magic_needs_unique_key`) for them.

*`db/formats/spark/1/magic.ts:272-284`. LDB-F15.*

**Adaptive swaps** (`adaptive_swaps[]`, each `{trigger, swap: [a, b]}`)
emit two rows: `trigger+a -> trigger+(what b emits after trigger)` and the
mirror. "What b emits after trigger" is `b`'s own character unless `b` is
itself a magic key with a rule or default for that trigger, in which case
that rule's/default's output character is used instead.

*`db/formats/spark/1/magic.ts:169-180` (`emission`), `:286-290`.*

**The exclusion rule (LDB-F15).** Every magic key's own character and
every chiral key's own character is excluded from every OTHER key's
board-character scaffold, globally, not just from its own. This is why a
character that is itself a magic key still needs an explicit rule (not the
scaffold) to get a row from another key's default.

*`db/formats/spark/1/magic.ts:196-218` (`specialChars`, built once and passed to every scaffold loop).*

**`rules[]` is the primitive, exposed raw**, not a second vocabulary: it
is appended in author order after every idiom, addresses `(inputs,
output)` directly, and is never resolved against an idiom row on a
collision (5.3). A client writing `rules[].type` as one of the reserved,
idiom-produced words (`repeat`, `magic`, `chiral`, `adaptive`, or a
`default:<c>` shape) is refused: only the importer's own lift may produce
those tags.

*`db/formats/spark/1/magic.ts:292-294` (emission), `:777-797` (the reservation check, `400 reserved_rule_type`) — no dedicated test or fixture and no registered `LDB-F..` id yet (LEDGER.md row S1).*

### 5.3 Expansion order and collisions

Rows from every idiom are resolved by phase, lowest to highest: magic-key
scaffold (0) < chiral-key scaffold (1) < magic-key explicit rules (2) <
adaptive swaps (3). Within one `inputs`, the later phase wins; within one
phase, the later-emitted row wins. `rules[]` (phase 4, the raw escape
hatch) never takes part in this resolution: **any collision that includes
a raw row is refused**, never resolved by phase.

*`db/formats/spark/1/magic.ts:299-343` (`phaseOf`, `resolveRows`), `:356-390` (`findCollision`); error `400 magic_collision`, naming both sources and, for a scaffold/raw collision, an `except` hint. LDB-F4.*

### 5.4 Contexts are character identity

A row's context is the character the layout emits, never which physical
key produced it. Behaviour that differs between character-identity and
keystroke-identity firmware (chained magic where one key's output feeds
another key's context, overlapping contexts) is outside what this format
records. An author who needs that distinction authors in a format that has
the disambiguator; `spark/1` does not.

*Structurally: `computeRows`'s `keys: Record<string, Position>` is addressed by character, never by physical key (`db/formats/spark/1/magic.ts:152-155`, `handOf`).*

### 5.5 Duplicates, sentinels

See §3 for the uniqueness rule itself (LDB-F33). `default` (on a magic
key) and `same`/`opposite` (on a chiral key) are a `kind`-discriminated
tagged union, never a bare string: `{kind: "repeat"}` or `{kind: "char",
char: "e"}`; absent means none. The strings `"none"` and `"repeat_previous"`,
and a bare character string, are refused by the schema.

*Schema: `db/formats/spark/1/schema.json:70-79` (`magicDefault`, `chiralValue`, `oneOf` with `additionalProperties: false` per branch). Types and guards: `db/formats/spark/1/magic.ts:46-59` (`isRepeatTag`, `isCharTag`), `:61-93` (`MagicDefault`, `ChiralKey`).*

## 5a. Alts

design/alts/07-format.md (round 4, slice D, 2026-09-30, closing `#148`;
reshaped in place 2026-10-01, before release, to one entry per ngram, and
again 2026-10-02: `ngram` is an array and `null` is the wildcard):
`alts[]`, each `{ngram, fingers}`, is an alternate fingering for one ngram.

- `ngram` is an ARRAY of 1, 2 or 3 items. Each item is a string of
  exactly ONE code point, or `null`, the wildcard (any key). `null` may
  appear only as the MIDDLE item of a 3-item ngram, so every multigram holds at
  least two literal characters (the "at least two non-wildcards" rule
  follows from the two before it and has no check of its own). A literal
  `"_"` is just the underscore character: the earlier `_`-in-a-string
  wildcard is gone because `_` is a real key on 149 of 4431 stored layouts
  and an alt could never name it. A literal item need NOT be one of this
  layout's keys (amended 2026-11-23, saltorbit, API 1.38, LDB-F71; it used
  to be refused): `"\""` (the shifted `'`) or `"∞"` is stored as written.
  A reader with no position for that character skips the alt.
- `fingers` is an array of the same length as `ngram`: §3's two-letter
  finger codes (the `key.finger` enum), the finger that types that
  position's character in this alt, and `null` exactly where the ngram has
  `null` and nowhere else. The string `"_"` is not accepted. A code equal to
  that key's own finger means "no move". An alt where nothing moves is VALID
  and never refused, so a fingermap edit can never invalidate stored alts.
  Example: `{"ngram": ["a", "b", "c"], "fingers": ["LI", "LM", "RM"]}`,
  `{"ngram": ["a", null, "c"], "fingers": ["LI", null, "RM"]}`.
- Since API 1.36, a one-item ngram adds an allowed finger for its key.
  `keys[].finger` stays the default. Multiple entries can name that one
  key when their fingers differ, e.g. `{"ngram":["w"],"fingers":["LM"]}`
  and `{"ngram":["w"],"fingers":["LR"]}` alongside default `LI`.
  Duplicate unary key/finger assignments are refused. Multi-gram entries
  still cannot share an `ngram` (element-wise, `null` equal to `null`).
  This is ordinary spark/1, with no query flag or new API major.
  Existing readers that require 2–3 items must update before consuming it.
- Nothing else is allowed on an entry. The earlier shapes (per-key `key`,
  `finger`, `when`, `except`, `guard`; the string `ngram` with `"_"` in
  `fingers`) never shipped and are gone; there is no compatibility path.
- **Decided non-check (saltorbit, 2026-10-02):** akldb does NOT refuse an
  alt whose ngram names the output key of a one-character combo (§5b). The
  DB is permissive and stores more; the analyzers refuse that combination
  themselves.

The DB attaches no semantics beyond this shape; the analyzer decides how a
ngram's fingers apply. `alts` is absent when empty, same convention
`magic`'s own sub-arrays use (`alts: []` is accepted).

Checks run per entry, in index order, first violation wins, each naming its
own pointer: ngram length and item shape, one code point or `null`
(`/alts/<i>/ngram`); `null` position (`/alts/<i>/ngram`); `fingers` length equal to the ngram's
(`/alts/<i>/fingers`); `null` in `fingers` exactly where the ngram has its
wildcard (`/alts/<i>/fingers`); then a duplicate (`/alts/<i>/ngram`, the
later entry): the same ngram for a multi-gram, the same key/finger pair for
a one-item ngram. A string `ngram`, an ngram of fewer than 1 or more than 3
items (the validator also names it, `/alts/<i>/ngram`), an item that is
neither a non-empty string nor `null`, a `fingers` that is not an array of
1-3 finger codes or `null`s, a missing field, or an unknown property is the
schema's own refusal. There is no cap on the number of one-item entries for
a key beyond the distinct-finger rule (10 fingers).

*Schema: `db/formats/spark/1/schema.json`'s `alt` `$def` (`ngram` is an array of 1-3 items, each `oneOf` a string with `minLength: 1` or `null`; no `maxLength` -- code-point exactness is not expressible in JSON Schema, same reason `rawRule.output`/`magicKeyRule.after`/`emit` have none; `fingers` is an array of 1-3 items, each the finger enum or `null`; the length link, the `null` placement and the one-code-point rule are not expressible and live in `validateAlts`). Semantics: `db/formats/spark/1/index.ts`'s `validateAlts`. LDB-F44.*

## 5b. Combos

A `combos[]` entry, `{keys: [a, b], output}`, is a two-key chord: pressing
`a` and `b` together emits `output` instead of either key's own character.
Both `keys` members are this layout's own chars (`charMap`, no uniqueness
requirement, same as an alt's `ngram` characters) and must name two DISTINCT
characters; no duplicate unordered `keys` pair across the whole array
(`{a, b}` and `{b, a}` are the same pair). `output` is 1-2 code points; no
duplicate `output` across the array, except a shift label: `⇧` (U+21E7) and
`⇪` (U+21EA) may be the output of several combos (API 1.46, LDB-B5043: a
layout that types Shift with two combos, one per hand; a reader picks among
them, which akldb does not say). Output characters need not
themselves be layout keys -- nothing checks them against `keys` at all.
`combos` is absent when empty.

*Schema: `db/formats/spark/1/schema.json`'s `combo` `$def` (no `maxLength` on `output`, same reasoning as `alts[].ngram`). Semantics: `db/formats/spark/1/index.ts`'s `validateCombos`. LDB-F44.*

## 5c. Shift

API 1.44 (LDB-F82): `shift` is an optional top-level object,
`{"keys": [{"key": "⇧", "for": "right"}, {"key": "⇪", "for": "left"}], "pairs": [{"base": "'", "shifted": "_"}]}`,
declaring one-shot shift for analyzers: a shift key is an ordinary key on
the board, pressed before the key it shifts.

- `keys` (required, no upper bound -- no array here has one) lists shift
  keys in priority order. It may be empty when `pairs` is not: a
  pairs-only shift declares no shift key of its own, only overrides of the
  pairs a reader's own default shift types (aklgg's implicit pinky
  shifts; a reader with no default shift ignores it). A `shift` with
  neither keys nor pairs is refused at `/shift` (row 8c). Each entry is `{key, for?}`
  (nothing else is allowed on it). `key` is exactly ONE code point; no two entries share a
  `key`. It is not checked against the layout's keys (amended-style
  permissiveness, as for off-layout alt literals, §5a; a reader with no
  position for it ignores the entry). An entry whose char is on no key
  declares a shift that only rules can produce: a layout may have no
  physical shift key and get shift solely from a magic rule that `emit`s the
  char. `for` is `"left"` or `"right"`, the hand of the keys this shift
  key shifts (not where the shift key sits); absent means both hands.
- `pairs` (optional) overrides the reader's default (US) shift pairs.
  `base` is one code point; `shifted` is one code point or `null` (that
  key gives nothing when shifted). No two entries share a `base`. No other
  check: a base that is not on the layout or a shifted character that is
  also a key is stored as written.
- Duplicate characters (§1: the same char may sit on several positions).
  Magic requires a named char to be unique; shift does not: every key on
  the layout whose char equals an entry's `key` is a shift key with that
  entry's role, so one entry may cover several positions (a left and a
  right `⇧`). "The first entry for a char is its primary" does not apply to
  a listed shift char; all its entries are live.

What a reader does with it (documentation, never validated): for a
character typed with shift whose base key is on hand H (from the base
key's finger, thumbs LT/RT included), use the first entry of `shift.keys`
whose `for` is H or absent, and for that entry the first key in `keys`
order carrying its char. If no entry applies, the character cannot be typed
on this layout. A shift key's char is never text. A character with no key of
its own that is the shifted output of a key is typed as [shift, that key];
capitals are always [shift, lowercase key]; keys without a `pairs` entry
use the reader's default pairs. A magic rule that `emit`s any entry's `key`
char means "shift". Readers that do not know `shift` ignore it. `PATCH`
replaces the whole object (`setShift`); there is no `has_shift` flag.
`?format=mana2/1` omits it, as it omits `alts`.

*Schema: `db/formats/spark/1/schema.json`'s `shift`, `shiftKey` and `shiftPair` `$defs` (no `maxLength`, same reasoning as `alts[].ngram`). Semantics: `db/formats/spark/1/index.ts`'s `validateShift`. LDB-F82.*

## 6. Validation

`validate(p)` never throws; it returns `{ok: true}` or `{ok: false,
error}`. Checks run in this order, each stopping at the first failure:

| # | check | error | path |
|---|---|---|---|
| 1 | JSON Schema (`schema.json`, `additionalProperties: false` everywhere) | `invalid_payload` | the failing instance path |
| 2 | no two `keys` entries share `(row, col)` | `invalid_payload` | `/keys/<i>` of the second entry |
| 2a | `keys[].output` (§3) -- never beside `char`, not whitespace only, no two keys with the same one (its length is check 1's) | `invalid_payload` | `/keys/<i>/output` |
| 3 | a `char` is never `" "` | `invalid_payload` | `/keys/<i>` |
| 4 | on `iso`, row 2 is at most one column wider than rows 0-1 | `invalid_payload` | `/keys` |
| 5 | no `LT`/`RT` finger on rows 0-2 | `invalid_payload` | `/keys/<i>` |
| 6 | every magic-named character has at most one entry (§3) | `magic_needs_unique_key` | `/keys` |
| 7 | a both-hands duplicate is excepted or ruled for every chiral key that would enumerate it (§3) | `magic_needs_unique_key` | `/keys` |
| 8 | magic semantics (single-code-point fields, rule shapes -- `after`/`emit` non-empty, no duplicate `after`, no magic/chiral key sharing a character, reserved `rules[].type` words) | `invalid_payload` or `reserved_rule_type` | `/magic/...` |
| 8a | `alts[]` semantics (§5a) -- ngram is 1-3 items each one code point or `null`, `null` only mid-3-ngram (literals need not be on the layout, LDB-F71), `fingers` one entry per item with `null` exactly at the wildcard (no "must differ" rule), no duplicate ngram (a one-item ngram: no duplicate key/finger pair) | `invalid_payload` | `/alts/<i>/ngram`, `/alts/<i>/fingers` |
| 8b | `combos[]` semantics (§5b) -- two distinct layout keys, no duplicate pair, output length, no duplicate output but a shift label (`⇧`/`⇪`, API 1.46) | `invalid_payload` | `/combos/...` |
| 8c | `shift` semantics (§5c) -- at least one `keys` or `pairs` entry; `keys[].key` and `pairs[].base`/`shifted` each one code point (`shifted` may be `null`), distinct `key`s, no two `pairs` with the same `base` | `invalid_payload` | `/shift`, `/shift/keys/<i>/key`, `/shift/pairs/<i>/base`, `/shift/pairs/<i>/shifted` |
| 9 | the lowering has no collision (5.3) | `magic_collision` | the later side's `/magic/...` pointer |

*`db/formats/spark/1/index.ts:321-378` (`validate`), in this exact order. Checks 6-9 read `payload.magic` only when present; 8a/8b read `payload.alts`/`payload.combos` only when present (design/alts/07-format.md, LDB-F44, added 2026-09-30 -- this table's numbering keeps checks 1-9's own numbers for the pre-existing rows rather than renumbering the whole sequence).*

Check 1's reported error is the MOST SPECIFIC ajv error for the violation, never just the first one ajv happens to produce (LDB-F35).

PATCH edits (`setFingermap`, `setMagic`, `setAlts`, `setCombos`, `setShift`,
`db/formats/spark/1/edits.ts`) apply their own change and then rely on the
pipeline re-running `validate()` on the result; they duplicate none of the
above. `setFingermap` additionally refuses a named character that is not
on the layout, or that has more than one entry (it cannot tell which one a
bare `char -> finger` map means). `setAlts`/`setCombos` replace the whole
array with the PATCH body's own value, same as `setMagic` (LDB-F46); `setShift` replaces the whole object (LDB-F82).

*`db/formats/spark/1/edits.ts:28-41`; error `invalid_payload`, path `/keys` (LEDGER.md row S1).*

## 7. Lowering to `mana2/1`

`spark1.to["mana2/1"]` (`fromSpark`) never holds for a payload
`validate()` accepts: mana2's vocabulary is a strict subset of what
`spark/1` can express, never a lossy write target on the way up.

*`db/formats/mana2/1/translate.ts`. LDB-F17, `db/tests/formats/lowerable.test.ts`.*

The mana2 `board` is a fixed default, never read from the payload (§4:
there is nothing to read): `isRowStaggered: true` with the ANSI row stagger
`[0, 0.25, 0.75]` padded to the layout's own row count (row 2's offset
repeated), `mirrorLeftRowStagger: false`, `splitAngle: 0`. An 11-wide row
2 (an ISO layout) stays 11 tokens wide, as mana2's own `stand_iso` shape
expects. Thumb strings are built
purely from the finger label (`LT`/`RT`), by column within each side.

*`db/formats/mana2/1/translate.ts` (`DEFAULT_ROW_STAGGER`, `defaultBoard`; thumb-string assembly by finger label). LDB-F40.*

**Duplicate characters are a documented, permanent loss.** For a character
with more than one `keys` entry, the primary (§3, first in list order) is
the analysed key; every later occurrence lowers to a `skip` cell: the
position (and its finger, for stats) survives, the character does not.

*`db/formats/mana2/1/translate.ts:419-432` (comment and implementation); `db/formats/spark/1/fixtures/905-duplicate-chars.{json,mana2-1.json}` (the `y` at row 1 col 4 becomes `skip`). LDB-F33.*

**A two-character key is a documented, permanent loss** (API 1.47, LDB-F87):
mana2 has one character per token, so a key with `output` lowers to a `skip`
cell too. The position and its finger survive, the two characters do not.

An empty layout still lowers: it emits a single empty-string `fingers`
row, since mana2's own schema requires at least one row. Magic intent is
flattened to `magic.rules[]`: the idiom vocabulary is gone on the mana2
side, the rows it produced are not.

*`db/docs/adoption.md` §7 "Lowering to `mana2/1`".*

**`combos` lowers to a single-chord `inputs` array; `alts` has no mana2
idiom at all and is a documented, permanent, ONE-DIRECTIONAL loss**
(design/alts/07-format.md, 2026-09-30, corrected against
`vendor/mana2/core/load_layout.go`'s `addCombos`): mana2's own
`combos[].inputs` is an array of ALTERNATIVE CHORD strings -- every rune
within ONE string is pressed together, and several strings are
alternative ways to produce the same `output` -- never one array element
per key. A spark `combos[].{keys: [a, b], output}` entry therefore becomes
mana2's own `combos[].{inputs: [a + b], output}` (the two keys
CONCATENATED into one two-rune string, a ONE-element array), never
`{inputs: [a, b]}` (which would mean two unrelated single-key chords),
emitted only when non-empty (a combo-free fixture's golden stays
byte-identical); `alts` and `shift` are simply never read by `fromSpark` at all, so a
layout's alternate fingerings never reach a `?format=mana2/1` reader. This
keeps `fromSpark` total and never-held (LDB-F17 unaffected): a two-key
combo always lowers, and dropping `alts` silently is the same posture the
duplicate-character skip cell and the whole mana2 `board` object already
have above.

*`db/formats/mana2/1/translate.ts`'s `fromSpark`/`toSpark`. LDB-F47.*

## 8. Import from cmini

`db/formats/adapters/cmini/translate.ts`'s `fromCmini` is the only
conversion into `spark/1` from outside the format; there is no reverse.

cmini's own `board` word (`stagger`/`angle`/`ortho`/`mini`) is dropped on
import, not translated to anything (`26-no-board.md`): spark/1 has no
board field, the angle mod is already baked into the keys' own cols/
fingers as cmini stores it (a fingering, never a board word, §4.3), and
which physical board a layout is drawn or analysed on is the reader's own
choice. The word table this section used to carry (cmini's board word to
a spark-side `ansi`/`ortho` value) was retired with `26-no-board.md`;
there is nothing left to map it to (LDB-F31, retired).

*`db/formats/adapters/cmini/translate.ts:16-22`.*

A `TB` finger, or an `LT`/`RT` whose column disagrees with `col < 5 =>
LT else RT`, is relabelled by that rule (the last time this ever runs); an
`import_relabel` info event names every relabelled key.

*`db/formats/adapters/cmini/translate.ts:33-39`; LDB-F28.*

`fromCmini` is exact on the `(char, row, col, finger)` multiset (mod the
relabel above) and drops exactly three cmini-only fields it has no payload
idiom for: `tag`, `blame`, and `magic.rules[].note`. `link` is NOT dropped:
it is carried to the record's own envelope by a separate importer path
(`importLink`), moderated the same way an admin-approved link is, never
written into the payload. **`combos` is no longer on this dropped list**
(amended by design/alts/07-format.md, 2026-09-30, LDB-F47): cmini's own
`{inputs: "ab", output}` (a 2-code-point `inputs` string) lifts into
spark/1's own `combos[].{keys: ["a", "b"], output}` verbatim -- `crescent`
(33 combos) and `finch` (8) are the two `upstream-100` layouts this
touches.

*`db/formats/adapters/cmini/translate.ts:180-190`; `db/src/import/apply.ts:242-355` (`importLink`, `latestLinkVia`). LDB-F23 (MF-9), LDB-MD3. Test: `db/tests/formats/mf9-fromcmini.test.ts` over `upstream-100`.*

## 9. Reader and writer obligations

Readers ignore unknown fields on a payload; only the server refuses them
at write time. A client that does not understand every field of a record
uses `PATCH`, never `PUT`, so it never has to round-trip fields it cannot
parse. A client validates against the schema served at `GET
/v1/formats/spark/1/schema.json`, never a copy it vendored itself.

*Schema route: `db/src/routes/formats.ts:44-52` — the served schema itself
is `additionalProperties: false` everywhere, in tension with "readers
ignore unknown fields" for a client that validates against it as
instructed (LEDGER.md row S1).*

`alts` and `combos` (§5a/§5b) are exactly the kind of field this section's
rule exists for: a client written before design/alts/07-format.md landed
sees an unfamiliar key on a payload it reads and, per the rule above,
ignores it rather than erroring -- no format-version bump, no `/v2`,
nothing to opt into. Such a client is stale only in the sense that it
never surfaces a layout's alts/combos; it never mis-parses one.

## 10. What it cannot express

| not expressible | tracked as |
|---|---|
| layers, hold-taps, per-key timing | `01-format.md` §4 (advanced formats, not this one) |
| per-column stagger amounts, key wells | `23-geometry.md` non-goals |

**`combos` (two-key chords, §5b) and `alts` (per-context alternate
fingerings, §5a) shipped** design/alts/07-format.md, 2026-09-30, closing
`#148` -- removed from this table. "Chorded input" beyond a two-key combo
(three or more keys at once) is still not expressible (`toSpark` holds a
mana2 combo naming more than two keys, §7).

## 11. Worked examples

Extracted and pinned by `db/tests/formats/spec-example.test.ts` (`[LDB-F24]`):
every fenced JSON block below is parsed straight from this file and run
through the real `validate()`, so this section can never silently drift
from what the code accepts. Ran with:

```
cd db && npx vitest run tests/formats/spec-example.test.ts
```

**Example 1: plain ANSI, a duplicate character, tagged magic, a free
position.**

```json
{
  "keys": [
    { "char": "a", "row": 1, "col": 8, "finger": "RR" },
    { "char": "e", "row": 1, "col": 3, "finger": "LI" },
    { "char": "e", "row": 2, "col": 3, "finger": "LI" },
    { "char": "n", "row": 1, "col": 6, "finger": "RI" },
    { "char": "@", "row": 0, "col": 1, "finger": "LR" },
    { "row": 2, "col": 5, "finger": "RI" }
  ],
  "magic": {
    "magic_keys": [
      {
        "key": "@",
        "default": { "kind": "repeat" },
        "rules": [{ "after": "n", "emit": "l" }],
        "except": []
      }
    ]
  },
  "alts": [
    { "ngram": ["n", "a"], "fingers": ["RI", "RI"] }
  ],
  "combos": [
    { "keys": ["a", "n"], "output": "an" }
  ]
}
```

`@` sits at row 0, left ring finger. Typing `n` then `@` lowers to a rule
emitting `nl`; `@`'s default (`{"kind": "repeat"}`) repeats every OTHER
preceding key. `e` has two entries (row 1 and row 2, both left index): a
duplicate character, valid because nothing in `magic` names `e`; lowering
would keep the row-1 occurrence and turn the row-2 one into a `skip` cell.
The entry with no `char` (row 2, col 5) is a free position. `alts` gives
the ngram `n`,`a` an alternate finger for its `a` (right ring by default):
RI (§5a); `combos` chords `a`+`n` into `an` (§5b).

**Example 2: an ISO-shaped layout (row 2 one column wider), a free
position, one thumb key** (a real, tested fixture:
`db/formats/mana2/1/fixtures/003-stand_iso.spark-1.json`, mana2's own
`stand_iso` layout round-tripped into `spark/1`).

```json
{
  "keys": [
    { "char": "f", "row": 0, "col": 0, "finger": "LP" },
    { "char": "m", "row": 0, "col": 1, "finger": "LR" },
    { "char": "z", "row": 0, "col": 5, "finger": "RI" },
    { "char": ".", "row": 0, "col": 9, "finger": "RP" },
    { "char": "q", "row": 2, "col": 0, "finger": "LP" },
    { "char": "g", "row": 2, "col": 4, "finger": "LI" },
    { "row": 2, "col": 5, "finger": "LI" },
    { "char": ",", "row": 2, "col": 10, "finger": "RP" },
    { "row": 3, "col": 4, "finger": "LT" }
  ]
}
```

Row 2 runs 11 columns wide (cols 0-10), one wider than rows 0-1 (10 wide)
-- the ISO shape, expressed by the keys alone; no board word says so (§4).
The `(row: 2, col: 5)` entry is a free position, sitting exactly where an
ISO board's extra key falls. The `(row: 3, col: 4)` entry, finger `LT`, is
a thumb key with no `char` assigned.

**Example 3: a 12-wide (column-staggered) layout, six thumb keys across
one thumb row** (a real, tested fixture:
`db/formats/spark/1/fixtures/900-colstag.json`).

```json
{
  "keys": [
    { "char": "q", "row": 0, "col": 0, "finger": "LP" },
    { "char": "y", "row": 0, "col": 5, "finger": "LI" },
    { "char": "u", "row": 0, "col": 6, "finger": "RI" },
    { "char": "]", "row": 0, "col": 11, "finger": "RP" },
    { "char": "1", "row": 3, "col": 3, "finger": "LT" },
    { "char": "2", "row": 3, "col": 4, "finger": "LT" },
    { "char": "3", "row": 3, "col": 5, "finger": "LT" },
    { "char": "4", "row": 3, "col": 6, "finger": "RT" },
    { "char": "5", "row": 3, "col": 7, "finger": "RT" },
    { "char": "6", "row": 3, "col": 8, "finger": "RT" }
  ]
}
```

(Rows 1-2 are omitted here for brevity; the real fixture has the full
30-key main grid.) The left hand's last main-row column is 5. All six thumbs sit on row 3, three per
side, ordered by column; nothing about the board a reader draws this on
changes how a thumb is expressed.
