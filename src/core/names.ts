// check_name (09 §2.4): the bot's util/layout.check_name (a5b0fe35^) ported
// rule for rule, in the bot's own order, plus two rules of ours after it.
// Applied by POST and rename (PATCH {name}) only -- imported and tombstone
// names are never checked (LDB-I5). Pure and total: never throws, one
// answer per input.
import { isUlidShaped } from "./records";

const MIN_LENGTH = 3;
const MAX_LENGTH = 64;

// docs/decisions/33-unicode-names.md (LDB-N1..): letters, combining marks and
// digits of ANY script, plus the punctuation the bot's NAME_SET always had
// (`_'()-:~`). No space (09 §0.1: the bot splits args on whitespace), and no
// invisible/format characters (zero-width, bidi controls: not \p{L}\p{M}\p{N}).
// No lookalike/confusable checks, by decision.
const ALLOWED_CHAR = /^[\p{L}\p{M}\p{N}_'()\-:~]$/u;

/**
 * The one name-identity function: NFC, then Unicode default lowercase.
 * `foldName(a) === foldName(b)` is "the same name" (uniqueness and by-name
 * lookup); stored names keep the case they were typed in. For ASCII input it
 * equals SQLite's NOCASE exactly (A-Z -> a-z, nothing else moves), which is
 * what the old `layouts.name COLLATE NOCASE` index did. Pure and total.
 */
export function foldName(name: string): string {
  return name.normalize("NFC").toLowerCase();
}

/** The form a name is stored in: NFC, case kept (POST, rename, restore-with-rename). */
export function normalizeName(name: string): string {
  return name.normalize("NFC");
}

export type NameCheck = { ok: true } | { ok: false; message: string };

export function checkName(name: string): NameCheck {
  if (name.startsWith("_")) {
    return { ok: false, message: "names cannot start with an underscore" };
  }
  // Length counts code points (not UTF-16 units) so `😀`-free scripts and
  // astral letters count as one each.
  const length = [...name].length;
  if (length < MIN_LENGTH) {
    return { ok: false, message: "names must be at least 3 characters long" };
  }
  // First offending character in string order (deterministic; the bot's own
  // `set` iteration order is unspecified -- 09 §2.4).
  for (const c of name) {
    if (!ALLOWED_CHAR.test(c)) {
      return { ok: false, message: `names cannot contain \`${c}\`` };
    }
  }
  if (length > MAX_LENGTH) {
    return { ok: false, message: "names must be at most 64 characters long" };
  }
  if (isUlidShaped(name)) {
    return { ok: false, message: "names cannot look like a layout id" };
  }
  return { ok: true };
}
