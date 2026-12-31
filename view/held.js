// A place that is kept while the document changes: by a menu that is open, by a part that is folded, by a picture that is being saved.
// One rule for all: it goes along with every change, and right before it is used it is asked whether what stood there still does. Then it
// is that one, wherever it is now; or it is gone, and nothing is done in its place.

import * as sdk from '/sdk/1/editor.js'

const { ChangeSet } = sdk.state
const { ViewPlugin } = sdk.view

/** @typedef {import('./live/lines.js').View} View */
/** @typedef {import('/sdk/1/editor.js').state.Text} Text */
/** @typedef {import('/sdk/1/editor.js').state.ChangeDesc} ChangeDesc */
/** The text as it was, and what changed since. @typedef {{ was: Text, changes: ChangeDesc }} Watch */

/** Those that are watched for now. */
export const watching = ViewPlugin.define(() => ({
  /** @type {Set<Watch>} */
  all: new Set(),
  update(u) {
    if (u.docChanged) for (const w of this.all) w.changes = w.changes.composeDesc(u.changes.desc)
  },
}))

/** From now on all changes are kept, until `stop`. @param {View} view @returns {Watch & { stop(): void }} */
export function watch(view) {
  const { doc } = view.state
  const all = view.plugin(watching)?.all
  const out = { was: doc, changes: ChangeSet.empty(doc.length).desc, stop: () => void all?.delete(out) }
  all?.add(out)
  return out
}

/**
 * Where these words are now, if they are still there as they were.
 * @param {Watch} watch @param {Text} now @param {number} from @param {number} to
 */
export function stillAt({ was, changes }, now, from, to) {
  const [a, b] = [changes.mapPos(from, 1), changes.mapPos(to, -1)]
  return b - a === to - from && was.slice(from, to).eq(now.slice(a, b)) ? a : null
}

/** The lines that say `name`, each with the text below it up to the next heading. @param {Text} doc @param {string} name */
function like(doc, name) {
  /** @type {{ at: number, part: string }[]} */
  const out = []
  let [at, lines] = [0, /** @type {string[] | null} */ (null)]
  const close = () => { if (lines !== null) /** @type {{ part: string }} */ (out.at(-1)).part = lines.join('\n').trimEnd() }
  for (const text of doc.iterLines()) {
    if (text === name || /^ {0,3}#{1,6}(?:[ \t]|$)/.test(text)) {
      close()
      lines = text === name ? [] : null
      if (lines !== null) out.push({ at, part: '' })
    } else lines?.push(text)
    at += text.length + 1
  }
  close()
  return out
}

/**
 * Where a heading is after another program wrote the file; null when it is gone. Several may have the same words, and then it is known by
 * what is under it: one that has the text of another one of before is that one.
 * @param {Watch} watch @param {Text} now @param {number} at the start of its line
 */
export function headingAfter({ was, changes }, now, at) {
  const { text } = was.lineAt(at)
  const [old, all] = [like(was, text), like(now, text)]
  const n = old.findIndex((h) => h.at === at)
  const mine = old[n]
  if (mine === undefined) return null
  const place = changes.mapPos(at, 1)
  const near = (/** @type {typeof all} */ some) =>
    some.toSorted((a, b) => Math.abs(a.at - place) - Math.abs(b.at - place))[0]?.at ?? null
  const [twins, same] = [old.filter((h) => h.part === mine.part), all.filter((h) => h.part === mine.part)]
  if (same.length > 0) return same.length === twins.length ? same[twins.indexOf(mine)]?.at ?? null : near(same)
  // What is under it changed: it is the one that is no other's, when it is known where the others are.
  const others = new Set(old.map((h) => h.part))
  const left = all.filter((h) => !others.has(h.part))
  if (old.length === all.length) return left.find((h) => h === all[n])?.at ?? near(left)
  const parts = new Set(all.map((h) => h.part))
  return old.every((h) => h === mine || parts.has(h.part)) ? near(left) : null
}
