// Whether an act leaves every other property as it was, asked before it is written. The acts are made so that they do; but YAML has ways
// for one line to mean something to another (`&name` and `*name`, a text that keeps the empty lines below it), and a file that says
// something else after a click would be worse than a click that does nothing. Plain functions, as in `yaml.js`.

import { read } from './yaml.js'

/** @typedef {import('./yaml.js').Row} Row */
/** @typedef {import('./yaml.js').Change} Change */

/** The text after these changes, all of which are for the one before. @param {string} text @param {readonly Change[]} changes */
export const after = (text, changes) =>
  changes.toSorted((a, b) => b.from - a.from || b.to - a.to).reduce((t, c) => t.slice(0, c.from) + c.insert + t.slice(c.to), text)

/** What a row is known by: its name, or without one all of it. No name has a line break. @param {string} text @param {Row} row */
export const idOf = (text, { name, key, from, to }) => (key.to > key.from ? name : `\n${text.slice(from, to)}`)

/** What looks like `&name` or `*name`. Some are only words, and that does no harm: they stay in their order as well. */
const SIGN = /(?:^|[\s[{,:])([&*])([^\s,[\]{}]+)/g

/** @typedef {{ id: string, row: string, sign: string, name: string }} Mark */
/** Each `&name` and `*name`, from the top down. */
/** @param {string} text @param {readonly Row[]} rows @param {Set<string>} mine @returns {Mark[]} */
function marks(text, rows, mine) {
  return rows.filter((r) => r.type === 'raw').flatMap((row) => {
    const id = mine.has(idOf(text, row)) ? '\n' : idOf(text, row)
    const all = text.slice(row.key.to > row.key.from ? row.colon : row.from, row.to).split('\n')
    // The lines of a text are only words.
    const lines = /^[ \t]*(?:[&!]\S*[ \t]+)*[|>]/.test(all[0] ?? '') ? all.slice(0, 1) : all
    // Where a line has quotes a `#` may be in them.
    return lines.flatMap((l) => [...(/["']/.test(l) ? l : l.replace(/(?:^|[ \t])#.*$/, '')).matchAll(SIGN)])
      .map(([, sign = '', name = '']) => ({ id, row: row.name, sign, name: name.replace(/:+$/, '') }))
  })
}

/**
 * The property that a `*name` may stand for another value in; null without one. The simplest rule that is safe: none of the signs goes past
 * another one, and no `&name` comes or goes while a `*name` is there.
 * @param {string} was @param {readonly Row[]} before @param {string} now @param {readonly Row[]} rows @param {Set<string>} mine
 */
function turned(was, before, now, rows, mine) {
  const [a, b] = [marks(was, before, mine), marks(now, rows, mine)]
  const [ids, then] = [new Set(before.map((r) => idOf(was, r))), new Set(rows.map((r) => idOf(now, r)))]
  // The act's own row may have another name now.
  const mineToo = [a, b].every((all) => all.some((m) => m.id === '\n'))
  const both = (/** @type {Mark} */ { id }) => (id === '\n' ? mineToo : ids.has(id) && then.has(id))
  const alone = [...a, ...b].filter((m) => !both(m) && m.sign === '&')
  const meant = b.find((m) => m.sign === '*' && alone.some((one) => one.name === m.name))
  if (meant !== undefined) return meant.row
  const [x, y] = [a.filter(both), b.filter(both)]
  const n = x.findIndex((m, i) => m.id !== y[i]?.id || m.sign !== y[i]?.sign || m.name !== y[i]?.name)
  return n < 0 ? null : (x[n]?.sign === '*' ? x[n] : y[n] ?? x[n])?.row ?? ''
}

/**
 * The property that would not say the same any more, null when each does. '' when nothing could be read.
 * @param {string} was @param {string} now both up to the end of the second `---`
 * @param {Set<string>} mine what the act is about, by `idOf`: the old name and the new one @param {import('./yaml.js').Read} [before]
 */
export function whatBreaks(was, now, mine, before = read(was)) {
  if (now === '') return null
  const is = read(now)
  if (is.wrong !== null) return ''
  /** @type {Map<string, string[]>} */
  const have = new Map()
  for (const row of is.rows) {
    const id = idOf(now, row)
    have.set(id, [...(have.get(id) ?? []), now.slice(row.from, row.to)])
  }
  for (const row of before.rows) {
    const id = idOf(was, row)
    if (mine.has(id)) continue
    const same = have.get(id)
    if (same === undefined || same.pop() !== was.slice(row.from, row.to)) return row.name
  }
  // One that was not there before.
  for (const [id, more] of have) if (more.length > 0 && !mine.has(id)) return id
  return turned(was, before.rows, now, is.rows, mine)
}

/** @param {string} text @returns {import('./yaml.js').Read | null} null without any */
const rowsIn = (text) => (text === '' ? null : read(text))

/** The rows that only one of two texts has, as they are written. @param {string} was @param {string} now */
export function differ(was, now) {
  const [a, b] = [was, now].map((t) => (rowsIn(t)?.rows ?? []).map((r) => t.slice(r.from, r.to)))
  const left = [...(b ?? [])]
  const gone = (a ?? []).filter((r) => {
    const at = left.indexOf(r)
    if (at >= 0) left.splice(at, 1)
    return at < 0
  })
  return { was: gone, now: left }
}

/**
 * Whether a step back (or on again) does what the act did, in a text that others wrote to since: the rows that it changes are those of the
 * act, each says what the act left there, and becomes what was there before.
 * @param {string} was @param {string} now @param {readonly { was: readonly string[], now: readonly string[] }[]} acts
 */
export function isStep(was, now, acts) {
  const [a, b] = [rowsIn(was), rowsIn(now)]
  if ((a?.wrong ?? null) !== null || (b?.wrong ?? null) !== null) return false
  const step = differ(was, now)
  if (step.was.length + step.now.length === 0 && acts.some((s) => s.was.length + s.now.length > 0)) return false
  if (!step.was.every((r) => acts.some((s) => s.was.includes(r)))) return false
  if (!step.now.every((r) => acts.some((s) => s.now.includes(r)))) return false
  const names = (/** @type {string} */ t, /** @type {typeof a} */ all, /** @type {string[]} */ some) =>
    (all?.rows ?? []).filter((r) => some.includes(t.slice(r.from, r.to))).map((r) => idOf(t, r))
  return turned(was, a?.rows ?? [], now, b?.rows ?? [], new Set([...names(was, a, step.was), ...names(now, b, step.now)])) === null
}
