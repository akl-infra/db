# `spark/1`

The one stored format (`design/layout-db/20-spark.md` §1 decision 1; was
`akl/1`, renamed byte-for-byte -- the payload shape is unchanged): what
akl.gg writes and what most clients read. Joins the site's existing shapes
rather than inventing new ones -- cmini's `keys`/`free` map and the
magic-rules authoring shape from `design/magic-rules/02-schema.md`, plus a
raw-rule escape hatch (`magic.rules[]`). **No board field**
(`design/layout-db/26-no-board.md`): a record says where its keys sit and
which finger presses each, never what physical board it is drawn or
analysed on -- that is the reader's own choice (the site's rowstag/ortho
comparison view, the bot's engine context). 23-geometry.md's one-word
`board` (and the object before it) is gone, together with the iso width
rule, `coords`/`STAGGER_BY_KIND` and `cminiBoardWord`; `geometry.ts` keeps
the hand split and the fingering classification, both functions of `keys`
alone. No free-form `x` bag (dropped by `design/layout-db/
21-formats.md` D10, lead's call: after the D8 wipe no stored row carries
one, no format's `to`/`from` writes one, and the one reader -- the cmini
adapter's now-deleted `toCmini` -- is gone too, so there is nothing left
to reserve namespaced space for).

`magic` carries **intent** (`magic_keys`/`chiral_keys`/`adaptive_swaps`),
never the flattened rows an analyzer reads -- `compileMagic()` (was
`lower()`) derives those on demand (`?as=mana2/1`), and the registry never
stores a lowering in place of what was written (LDB-F3).
`compileMagic()`/`liftRules()` live in `magic.ts`, ported from
`scripts/magic_interop.py` (`origin/magic-api-interop` @
`f49b870f16e5261b3d2f52f3ff262e4ba94cb2d7`) and `functions/_lib/rules.mjs`
(`f6c836af561d2ff07d6c44d4f0072786a785073a`) with three deliberate
differences from the python (07 §5.2, and `magic.ts`'s own header comment
for the fourth one real upstream data forced -- a magic/chiral key's own
scaffold excludes only ITS OWN char, not every other special key's, or
`auditor`'s "b" -- both a magic key AND a normal repeat-scaffolded char --
silently loses a row on relower):

1. `except` is honoured (a char in a magic/chiral key's `except` never gets
   a scaffold row).
2. `chiral`/`default:<c>` rows are tagged (the older bridgecore/rules.mjs
   compile this format also descends from has no tags at all).
3. No rank-based dedupe: two rows sharing one `inputs` are refused
   (`magic_collision`, 01 §3 "D4"), except that an explicit
   `magic_keys[].rules[]` entry replaces its OWN key's scaffold row for the
   same `after` -- not a collision.

Skip magic (`design/alts/43-skip-magic-wire.md` §1, LDB-F48..F50): a rule's
`after` may also be a 2-item array `[a, b | null]` (`["h", null]` = after `h`
and any one character; `["h", "e"]` = the string `"he"`), and a magic key's
`default` may be `{"kind": "skip_repeat"}`. Such payloads compile to rows
whose `inputs`/`output` are arrays with `null` as the wildcard; the
`mana2/1` export drops them. `liftRules` (cmini import) stays string-only.

`db/formats/adapters/cmini/translate.ts` is the ONE place cmini import is
implemented (`fromCmini` = 01 §6.1; moved out of this directory by
20-spark.md S1 -- cmini is an import source now, not a registered format,
and D5, `21-formats.md`, deleted the `toCmini` direction and the
`?as=cmini/1` read path entirely -- there is no `cmini <-> spark/1` round
trip anymore, only cmini -> spark/1). The dependency runs adapter -> spark,
never the reverse.

## What it can't express

Layers, hold-taps, per-key timing. Those belong to advanced formats until
an idiom for them is proven in one (01 §4). `combos` (two-key chords) and
`alts` (per-ngram alternate fingerings, closing `#148`) shipped
additively, design/alts/07-format.md (round 4, 2026-09-30, reshaped to one
entry per ngram on 2026-10-01 and to an `ngram` array with `null` wildcard on
2026-10-02, before release) -- see §5's sibling sections in
`design/layout-db/22-spark-spec.md` for the normative shapes.

## What importing from cmini loses

`db/formats/adapters/cmini/translate.ts`'s `fromCmini` is the only cmini
conversion left (D5). It drops, permanently (there is no `x` bag to park
them in since D10, and nothing downstream reads them if there were):

- `tag`, `blame`, `combos`, `link` -- cmini-only fields `spark/1` has no
  place for.
- `board` -- cmini's `stagger`/`angle`/`ortho`/`mini` word. `spark/1` has
  no board field (26-no-board.md); the angle mod is already in the keys'
  own fingers (a fingering, 23-geometry.md §4.3), and which board a
  layout is drawn on is the reader's choice.
- `magic.rules[].note` has no cmini idiom and is dropped.

`db/tests/formats/mf9-fromcmini.test.ts` (LDB-F23, MF-9,
`design/layout-db/21-formats.md` §4) is the invariant that replaces the
old `toCmini` round-trip test: over every `upstream-100` fixture layout,
the `(char, row, col, finger)` multiset survives `fromCmini` exactly, and
the fields dropped are exactly `tag`/`blame`/`combos`/`link`/`board` --
nothing else vanishes or leaks in.

## Owner

`DB` (+ akl.gg) -- this format lives with the service. Changes go through
`OWNERS`.

## Unary alternatives (API 1.36)

An ordinary `spark/1` key can have multiple allowed fingers:

```json
{
  "keys": [{"char":"w","row":0,"col":3,"finger":"LI"}],
  "alts": [
    {"ngram":["w"],"fingers":["LM"]},
    {"ngram":["w"],"fingers":["LR"]},
    {"ngram":["w"],"fingers":["RT"]}
  ]
}
```

`LI` remains the default. Alternatives may include either thumb (`LT`/`RT`)
and other-hand fingers; this storage format imposes no ergonomic crossing
rules. Identical unary key/finger assignments are rejected. Two/three-item
alts retain their existing uniqueness and wildcard rules.

No feature parameter or new Spark/API major is required. The schema and
all ordinary payload responses include unary alternatives. A strict reader
that assumed every alt had 2–3 items needs an update. PUT remains a complete
replacement, so an older writer that omits unfamiliar alts could erase them;
use PATCH to edit unrelated fields without rebuilding the payload. Existing
revision checks prevent concurrent overwrites, not omission of unknown data.

The list/full/detail/revision endpoints, write and stale replies, and stored
backup/revision payloads retain the same envelopes. `has_alts` includes unary
alts. `mana2/1` continues its documented omission of all alternate fingerings.
See [integration handoff](../../../docs/fuzzy-v1-integration.md) for client
requirements and local verification.

## Always alts and alts on one copy (API 1.48)

```json
{"ngram": ["l", "k"], "fingers": ["LR", "LI"], "always": true}
{"ngram": ["y", null, "y"], "fingers": ["LR", null, "RP"], "copies": ["left", null, "right"]}
```

`always` (boolean, absent == false, LDB-F92): the alt is used every time its
letters are typed on the keys it names, whatever it costs. When two always
alts give one press different fingers, the one with more letters goes first (a
`null` is no letter), then the one earlier in `alts`. The order of `alts` is
stored as written; a writer must keep it. Readers ignore `always` on a
one-item ngram.

`copies` (LDB-F93) has one item per `ngram` item: `"left"` or `"right"`, the
hand the copy of a mirrored letter sits on, and `null` for every other item and
the wildcard. Absent (or all `null`) means every copy. It never decides which
copy types the letter; the mirrored key's own settings do. The duplicate check
compares `copies` too, so `yi` may have one alt per copy of `y`. A side on a
letter that is not mirrored is accepted and means nothing.

## One-shot shift (API 1.44)

An optional top-level `shift` declares the layout's shift keys for analyzers:

```json
"shift": {
  "keys": [
    { "key": "⇧", "for": "right" },
    { "key": "⇪", "for": "left" }
  ],
  "pairs": [
    { "base": "'", "shifted": "_" },
    { "base": ";", "shifted": null }
  ]
}
```

`keys` (required) lists shift keys in priority order. It may be empty when
`pairs` is not: a pairs-only shift declares no shift key, only overrides of the
pairs a reader's own default shift types (a reader with none ignores it). A
`shift` with neither keys nor pairs is refused (`path: "/shift"`).
`key` is one code point (not checked against the layout), no two entries the same;
`for` (`"left"` or `"right"`, optional) is the hand of the keys it shifts, not
where it sits; absent means both hands. `pairs` (optional) overrides the
reader's default (US) shift pairs: `base` one code point, `shifted` one code
point or `null` (nothing when shifted), no two entries with the same `base`.
An entry whose char is on no key declares a shift only a magic rule can
produce (the rule `emit`s that char). akldb checks only this structure; a `key` or base that is not on the layout is stored as written.

For readers: every key on the layout whose char equals an entry's `key` is a
shift key with that entry's role (duplicate chars are allowed, so one entry can
cover several positions). For a character typed with shift whose base key is
on hand H (from its finger, thumbs included), use the first entry in `keys`
order whose `for` is H or absent, and its first key in `keys[]` order carrying
that char; if no entry applies the character cannot be typed. A shift key's
char is never text. Capitals are always [shift, lowercase key]; a character
with no key of its own that is a key's shifted output is [shift, that key];
unlisted pairs use the reader's defaults; a magic rule that `emit`s an entry's
`key` char means "shift". A reader that does not know `shift` ignores it.
PATCH takes `{"format":"spark/1","shift":{...}}` (whole object). There is no
`has_shift` flag, and `?format=mana2/1` omits the field, as it omits `alts`.

## Two characters on one key (API 1.47)

A key may carry `output`, the two characters one press types, instead of `char`:

```json
{ "output": "th", "row": 1, "col": 4, "finger": "LI" }
```

Exactly two code points, not whitespace only, never beside `char`, and no two
keys with the same `output`. `t` and `h` may also have their own keys. A key
with neither `char` nor `output` is a free position. Magic, alts, combo keys
and `PATCH`'s `fingermap` name single characters, so they cannot name this key;
change it with `PUT`. `?format=mana2/1` writes `skip` in its place. A reader
that does not know `output` sees a free position and must not write the whole
payload back.

## Off-layout alt characters and space triggers (API 1.38)

An `alts[].ngram` literal need not be one of the layout's keys: `"\""` (the
shifted `'`) or `"∞"` is stored and served as written, and a reader with no
position for that character skips the alt. A space is a valid
`adaptive_swaps[].trigger` on every layout (`{"trigger":" ","swap":["y","h"]}`
= "after a space, y and h swap"), lowering to `" y" -> " h"` and its mirror.
Every other trigger, and every magic key, chiral key, swap member and combo
key, must still be one of the layout's keys (LDB-F22, LDB-F71).

## Mirrored keys (API 1.41)

`magic.mirrored_keys` is an optional array of `{key, prefer, except?, start?, before?, dodge?}`. `key` is
one code point, a letter that sits on EXACTLY TWO positions of `keys` (a repeated
char, one per hand). `prefer` is `"opposite"` or `"same"`: which copy types after
a key (the opposite-hand copy / the same-hand copy). `except` (absent == `[]`)
lists contexts of exactly 1 or 2 code points typed just before the key (a space
is legal) after which the preference is turned around. `chiral_keys` is
unchanged. akldb refuses a key that is not on exactly two positions, one that is
also a magic or a chiral key, and two entries for one letter; it stores a pair on
one hand (the client shows an error, the compile emits nothing) and `except`
contexts that are not on the board. A mirrored letter is on both hands by
definition and is not a prior key of any other chiral key (its two stand-ins are).

Compile (`computeRows(magic, keys, allKeys)`, `allKeys` = `payload.keys`): when
the copies are on known, different hands, BOTH copies get a stand-in character
(the first two private-use code points from U+E000 not in `keys`, left copy
first, successive pairs for several entries, in order; the letter is not a key of
the compile) and each compiles as the chiral key `{key: stand-in, opposite|same:
letter}` with `except` as its flip list, rows over the stand-in, `from:
mirrored_keys[i]`. After every prior key with a hand exactly one copy types the
letter (same: the copy on its hand; opposite: the other). A one-character
`except` entry `e` turns that around after `e`; a two-character `ab` is the named
row `a b stand-in -> a b letter` for the copy not chosen at `b`'s hand and the
identity row for the other; entries without a hand are inert; an adaptive swap on the same
trigger and key still wins. Otherwise no rows. Without `mirrored_keys` nothing
compiles differently (LDB-F76, LDB-F77, LDB-F78).


`mirrored_keys[].start` (`left` | `right`, absent == left, LDB-F76/F77): the copy that types the letter when the prior has no hand (a word start with no thumb space). The mana2/1 projection of a mirrored layout is lossy (one copy of the letter survives; the rows name the stand-in copies).

`mirrored_keys[].before` (API 1.48, LDB-F90): an optional array of contexts of 1 or 2 code points, the same shape and canonical order as `except`; an empty array is dropped. `mirrored_keys[].dodge` (`left` | `right`, absent == dodge off): dodge sfb / sfs is on and the value is the copy preferred on a tie. With `dodge` the canonical form drops `except`, `before` and `start` and writes `prefer: "opposite"`; a payload carrying both is accepted, and the compile here reads a dodge key as that canonical form. Payloads without the two fields are unchanged. akldb has no refusal for older clients that would drop them (LDB-F90).

A mirrored letter as a CONTEXT (API 1.43, LDB-F79): it may be a magic rule's `after` (string or skip-array
character), a magic or chiral key's `except` entry, or an adaptive swap's `trigger`; it is still refused as a
magic key, a chiral key or a swap member. Rows keyed on the letter stay one row (the magic scaffold covers it,
`y* -> yy`; an explicit `after: y`): a resolver arms a rule off the character the previous key emitted, so it
fires after either copy. Rows keyed on the prior KEY are one per compiling copy: a chiral key's rows (a repeat
after a copy emits the letter, `S# -> Sy`; a chiral `except` naming the letter drops both), a swap triggered by
the letter (`S a -> S emit(b)`, `S b -> S emit(a)` for each stand-in S; the letter-keyed rows of its members go, as the swap
row replaces them on a plain key), and a mirrored key's own `except` naming
a mirrored letter (either character of a two-character context). The shared table
`tests/formats/fixtures/mirrored-context-cases.json` (LDB-F80) is the reference for every compile.
