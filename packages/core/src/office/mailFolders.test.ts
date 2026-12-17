import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

/**
 * Resolving a mail folder path the way a person writes it.
 *
 * A real defect, found while adding validation to the settings box: `outlook_folders` prints
 * store-rooted backslash paths, the resolver required exactly that, and everything written for
 * mail indexing used `Inbox/Alerts` instead. Following the product's own placeholder matched
 * nothing at all - wrong separator, and a missing mailbox name, so it looked for a store
 * literally called "Inbox/Alerts".
 *
 * Asserted against the Rust helper's source (office.rs): it is reached only through a live Outlook,
 * so the shape is what a test can see.
 */
const source = readFileSync(fileURLToPath(new URL('../../../../apps/sun/native/src/office.rs', import.meta.url)), 'utf8')

describe('folder paths', () => {
  /**
   * Backslash first, forward slash only as a fallback.
   *
   * This test used to assert the opposite — a single character class over both separators — and
   * that was the bug: an Outlook folder may be *named* `Prod/Test`, and splitting on both turned
   * one folder into two path segments, resolved nothing, and the harvest skipped it in silence.
   * Whole subtrees were missing and nothing anywhere said so.
   *
   * So the strict reading, which cannot misread a name, is tried first; the forgiving one is kept
   * for a path somebody typed by hand, attempted only once the strict reading has failed and
   * there is no correct folder left to damage.
   */
  it('splits on backslash by default and offers a lenient pass', () => {
    expect(source).toContain("path.split(|c| c == '\\\\' || (lenient && c == '/'))")
  })

  it('tries the strict reading before the lenient one', () => {
    // `[false, true]` is the order. Reversed, a folder named with a slash is lost again.
    expect(source).toContain('for lenient in [false, true] {')
  })

  it('reports folders it could not open instead of skipping them silently', () => {
    expect(source).toContain('push_unique(&mut skipped, &path)')
    expect(source).toContain('"skipped": skipped')
  })

  it('does not require the mailbox name to be typed', () => {
    expect(source).toContain('ns.obj_with("GetDefaultFolder", &[Var::Int(6)]).and_then(|inbox| inbox.obj("Parent"))')
  })

  /**
   * Two mailboxes each with `Inbox\Alerts` is a real situation, and silently choosing one would
   * index the wrong mailbox for months without anything indicating it.
   */
  it('refuses an ambiguous match rather than guessing', () => {
    expect(source).toContain('exists in more than one mailbox')
  })

  /** Stored as Outlook spells it, so anything comparing two paths agrees with itself. */
  it('returns the canonical path rather than what was typed', () => {
    expect(source).toContain('fn canonical_folder_path(')
    expect(source).toContain('"canonical": resolved.canonical')
  })

  /** Told only that it does not exist, someone guesses again. */
  it('offers near misses when a folder is not found', () => {
    expect(source).toContain('"suggestions": suggestions')
  })

  /** Counts are a server round trip each on Exchange - the thing that once caused a timeout. */
  it('reads an item count only for the single folder being checked', () => {
    const validate = source.slice(source.indexOf('fn outlook_validate_folder('))
    expect(validate.slice(0, 900)).toContain('obj("Items").and_then(|i| i.count())')
    // The recursive walk must not.
    const candidates = source.slice(source.indexOf('fn folder_candidates('))
    expect(candidates.slice(0, 700)).not.toContain('"Items"')
  })
})
