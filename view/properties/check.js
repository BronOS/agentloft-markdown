// Whether an act leaves every other property as it was, asked before it is written. The acts are made so that they do; but YAML has ways
// for one line to mean something to another (`&name` and `*name`, a text that keeps the empty lines below it), and a file that says
// something else after a click would be worse than a click that does nothing. Plain functions, as in `yaml.js`.

import { bare, read } from './yaml.js'

/** @typedef {import('./yaml.js').Row} Row */
/** @typedef {import('./yaml.js').Change} Change */

/** The text after these changes, all of which are for the one before. @param {string} text @param {readonly Change[]} changes */
export const after = (text, changes) =>
  changes.toSorted((a, b) => b.from - a.from || b.to - a.to).reduce((t, c) => t.slice(0, c.from) + c.insert + t.slice(c.to), text)

/** What a row is known by: its name, or without one all of it. No name has a line break. @param {string} text @param {Row} row */
export const idOf = (text, { name, key, from, to }) => (key.to > key.from ? name : `\n${text.slice(from, to)}`)

const SIGN = /(?:^|[[{,][ \t]*|[-:?][ \t]+|![^ \t]*[ \t]+)([&*])([^\s,[\]{}]+)/g

/**
 * Which row the `*name`s of each row mean: that of the last `&name` before.
 * @param {string} text @param {readonly Row[]} rows @param {Set<string>} mine
 */
function meant(text, rows, mine) {
  /** @type {Map<string, string>} */
  const anchors = new Map()
  /** @type {Map<string, string>} */
  const out = new Map()
  for (const row of rows) {
    if (row.type !== 'raw') continue
    const id = mine.has(idOf(text, row)) ? '\n' : idOf(text, row)
    const all = text.slice(row.key.to > row.key.from ? row.colon : row.from, row.to).split('\n')
    // The lines of a text are only words.
    const lines = /^[ \t]*(?:[&!]\S*[ \t]+)*[|>]/.test(all[0] ?? '') ? all.slice(0, 1) : all
    for (const line of lines) {
      const plain = bare(line).replace(/"(?:[^"\\]|\\.)*"|'(?:[^']|'')*'/g, '""').replace(/(?:^|[ \t])#.*$/, '')
      for (const [, sign, name = ''] of plain.matchAll(SIGN)) {
        const has = anchors.get(name)
        if (sign === '&') anchors.set(name, id)
        else if (has !== undefined) out.set(`${id}*${name}`, has)
      }
    }
  }
  return out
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
  const then = meant(now, is.rows, mine)
  for (const [of, row] of meant(was, before.rows, mine)) {
    if (then.get(of) !== row && !of.startsWith('\n*')) return of.slice(0, of.lastIndexOf('*'))
  }
  return null
}
