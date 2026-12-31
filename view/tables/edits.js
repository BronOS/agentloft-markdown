// A table's edits as plain functions: they read a table out of the text and answer with changes of it, and touch no page. A change is as
// small as it can be, since the caret, notes and undo go by what is left alone: a row keeps its odd spaces, its missing outer pipes and
// what a quote or a list puts before it, unless the table would come apart. A function answers `[]` where there is nothing to do.
//
// What a table and a cell are is what the parser says (`@lezer/markdown`): a pipe ends a cell also in code, unless a `\` stands before it.

import * as sdk from '/sdk/1/editor.js'

const { ensureSyntaxTree, syntaxTree } = sdk.language
const { countColumn } = sdk.state

/** @typedef {import('../live/lines.js').State} State */
/** @typedef {import('../live/lines.js').Node} Node */
/** @typedef {{ from: number, to: number, insert: string }} Change */
/** @typedef {'left' | 'center' | 'right'} Side */

/**
 * A cell. Its text is `from` to `to`, without the spaces around it; an empty one has its place after its first space.
 * @typedef {object} Cell
 * @property {number} start right after the pipe before it
 * @property {number} from
 * @property {number} to
 * @property {number} end at the pipe after it, or at the end of its text when none is there
 * @property {string} text as it is written: `\|` for a pipe
 */
/**
 * @typedef {object} Row
 * @property {number} start of its line
 * @property {number} from after what a quote, a list or an indent puts before it
 * @property {number} to the end of its line
 * @property {string} text from `from` on
 * @property {boolean} open a pipe stands before its first cell
 * @property {boolean} close and after its last
 * @property {Cell[]} cells as many as are written: fewer than the table has, or more, which nobody sees
 */
/**
 * @typedef {object} Table
 * @property {number} from
 * @property {number} to
 * @property {Row[]} rows the header is the first; the line of dashes is none of them
 * @property {Row} rule the line of dashes
 * @property {(Side | null)[]} align of each column
 * @property {number} width how many columns it has
 */

// ── Reading ──

/** Whether a `\` at the end of this text takes the meaning of what comes next. @param {string} text */
const escapes = (text) => (/\\*$/.exec(text)?.[0].length ?? 0) % 2 === 1

/** @param {State} state @param {number} from where the row begins, after what stands before it @returns {Row} */
function rowAt({ doc }, from) {
  const line = doc.lineAt(from)
  const text = line.text.slice(from - line.from)
  const words = text.replace(/[ \t]+$/, '').length
  const first = /^[ \t]*/.exec(text)?.[0].length ?? 0
  const open = text[first] === '|'
  /** @type {Cell[]} */
  const cells = []
  let close = open
  for (let at = open ? first + 1 : first; at < words;) {
    let end = at
    while (end < words && text[end] !== '|') end += text[end] === '\\' ? 2 : 1
    // A `\` before the spaces at the end takes one of them; the text ends before it all the same.
    end = Math.min(end, words)
    close = end < words
    const all = text.slice(at, end)
    const inner = all.replace(/^[ \t]+|[ \t]+$/g, '')
    const lead = inner === '' ? Math.min(1, all.length) : all.indexOf(inner)
    cells.push({ start: from + at, from: from + at + lead, to: from + at + lead + inner.length, end: from + end, text: inner })
    at = end + 1
  }
  return { start: line.from, from, to: line.to, text, open, close, cells }
}

/** @param {string} dashes @returns {Side | null} */
function sideOf(dashes) {
  const [left, right] = [dashes.startsWith(':'), dashes.endsWith(':')]
  return left ? (right ? 'center' : 'left') : right ? 'right' : null
}

/** A `Table` of the syntax tree. @param {State} state @param {Node} node @returns {Table | null} */
export function readTable(state, node) {
  const header = node.getChild('TableHeader')
  const dashes = node.getChild('TableDelimiter')
  if (header === null || dashes === null) return null
  const rows = [header, ...node.getChildren('TableRow')].map((n) => rowAt(state, n.from))
  const rule = rowAt(state, dashes.from)
  return { from: node.from, to: node.to, rows, rule, align: rule.cells.map((c) => sideOf(c.text)), width: rule.cells.length }
}

/**
 * The same by the lines alone, for a table that is known and that the parser has not come to again after a change: a busy computer reads a
 * long text in parts. Null when these lines are none.
 * @param {State} state @param {number} head where the header begins @param {number} last a place in the last line @returns {Table | null}
 */
export function readLines(state, head, last) {
  const { doc } = state
  const [header, end] = [rowAt(state, head), doc.lineAt(last).number]
  /** @type {Row[]} */
  const rows = []
  for (let n = doc.lineAt(head).number + 1; n <= end; n++) {
    const line = doc.line(n)
    const row = rowAt(state, line.from + /** @type {RegExpExecArray} */ (/^[\s>]*/.exec(line.text))[0].length)
    if (row.text === '') return null
    rows.push(row)
  }
  const rule = rows.shift()
  if (rule === undefined || rule.cells.length === 0 || rule.cells.length !== header.cells.length) return null
  if (rule.cells.some((c) => !/^:?-+:?$/.test(c.text))) return null
  const align = rule.cells.map((c) => sideOf(c.text))
  return { from: head, to: rows.at(-1)?.to ?? rule.to, rows: [header, ...rows], rule, align, width: rule.cells.length }
}

/** The table on the line of `pos`. @param {State} state @param {number} pos @returns {Table | null} */
export function tableAt(state, pos) {
  const line = state.doc.lineAt(pos)
  /** @type {Node | null} */
  let found = null
  syntaxTree(state).iterate({
    from: line.from,
    to: line.to,
    enter(n) {
      if (n.name === 'Table' && n.to > line.from && n.from < line.to) found ??= n.node
      return found === null
    },
  })
  return found && readTable(state, found)
}

/** All tables on the lines from `from` to `to`. @param {State} state @param {number} from @param {number} to */
export function tablesIn(state, from, to) {
  /** @type {Table[]} */
  const out = []
  syntaxTree(state).iterate({
    from: state.doc.lineAt(from).from,
    to: state.doc.lineAt(to).to,
    enter(n) {
      const table = n.name === 'Table' ? readTable(state, n.node) : null
      if (table !== null) out.push(table)
      return n.name !== 'Table'
    },
  })
  return out
}

// ── The text of a cell ──

/**
 * Words as a cell can hold them: `|` is `\|` and a line break `<br>`. What has its `\` already stays, so this may be done twice.
 * @param {string} text
 */
export function toSource(text) {
  return text.replace(/(\\?)(\r\n?|\n)|\\[^]|\|/g, (m, slash = '', end) => {
    // A `\` right before the `<br>` would make words of it.
    if (end !== undefined) return slash === '' ? '<br>' : '\\ <br>'
    return m === '|' ? '\\|' : m
  })
}

/** What a cell's source says, for where it is read as words. @param {string} source */
export function fromSource(source) {
  return source.replace(/\\([^])|<br[ \t]*\/?>/gi, (m, next) => (next === undefined ? '\n' : next === '|' ? '|' : m))
}

/**
 * What a cell cannot hold as it is, as changes of its source: a pipe gets its `\`, a line break becomes `<br>`.
 * @param {string} source @returns {Change[]}
 */
export function mended(source) {
  /** @type {Change[]} */
  const out = []
  for (const { 0: all, 1: slash = '', 2: end, index } of source.matchAll(/(\\?)(\r\n?|\n)|\\[^]|\|/g)) {
    if (end !== undefined) out.push({ from: index + slash.length, to: index + all.length, insert: slash === '' ? '<br>' : ' <br>' })
    else if (all === '|') out.push({ from: index, to: index, insert: '\\' })
  }
  return out
}

// ── Writing a row ──

/** A part of a row that is written anew: text, or what is kept of the file, by its place. */
/** @typedef {{ from: number, to: number } | string} Part */
/**
 * A cell that is written. The first cell of a line without a pipe before it has no `lead`, and the last without one after it no `trail`:
 * null, which becomes a space once there is a pipe.
 * @typedef {object} Slot
 * @property {Part[] | null} lead the spaces before its text
 * @property {Part[]} text
 * @property {Part[] | null} trail
 * @property {Part[]} pipe the one after it; none when it has none yet
 * @property {string} says its text, to know what it does to the line
 */

/** An empty cell, or one with a text of its own. @param {string} [text] @param {string} [space] @returns {Slot} */
const fresh = (text = '', space = ' ') => ({ lead: [space], text: [text], trail: [space], pipe: [], says: text })

/**
 * What stays and what is new when `now` takes the place of `was`.
 * @param {number} from @param {string} was @param {string} now @returns {Part[]}
 */
function instead(from, was, now) {
  const most = Math.min(was.length, now.length)
  let a = 0
  while (a < most && was[a] === now[a]) a++
  let z = 0
  while (z < most - a && was.at(-1 - z) === now.at(-1 - z)) z++
  return [{ from, to: from + a }, now.slice(a, now.length - z), { from: from + was.length - z, to: from + was.length }]
}

/** @param {Row} row @returns {Slot[]} */
const slotsOf = ({ cells, open, close }) => cells.map((c, i) => ({
  lead: i === 0 && !open ? null : [{ from: c.start, to: c.from }],
  text: [{ from: c.from, to: c.to }],
  trail: i === cells.length - 1 && !close ? null : [{ from: c.to, to: c.end }],
  pipe: i === cells.length - 1 && !close ? [] : [{ from: c.end, to: c.end + 1 }],
  says: c.text,
}))

/**
 * A slot that goes to another place in its row, as text: only what stays in its place can be kept.
 * @param {Row} row @param {Slot} slot @returns {Slot}
 */
function lifted(row, slot) {
  /** @param {Part[]} parts */
  const say = (parts) => [said(row, parts)]
  return { lead: slot.lead && say(slot.lead), text: say(slot.text), trail: slot.trail && say(slot.trail), pipe: [], says: slot.says }
}

/** @param {Row} row @param {Part[]} parts */
const said = (row, parts) => parts.map((p) => (typeof p === 'string' ? p : row.text.slice(p.from - row.from, p.to - row.from))).join('')

/** Words that may begin a line without a pipe before them: they make no list, heading, quote, rule or anything else that ends a table. */
const PLAIN = /^(?:\p{L}|\d+(?![\d.)])|\*\*[^*\s]|__[^_\s]|`(?!``)|\[(?![ xX]\](?:\s|$)|!|[^\]]*\]:))/u
/** A mark that begins a list or a heading once a space follows it: `1.|x` is a row, and `1. |x` is none. */
const BARE = /^(?:#{1,6}|[-+*]|\d{1,9}[.)])$/
/** The same for the first of the dashes: a single one makes a list. */
const DASHES = /^:?--|^:-/

/**
 * The changes that make a row of these cells. A row gets an outer pipe only when it needs one to stay what it is.
 * @param {Row} row @param {Slot[]} slots @param {{ whole?: boolean, dashes?: boolean, open?: boolean, close?: boolean }} [how] `whole`: a
 *   header or the line of dashes (`dashes`), which need a pipe to be a table's; `open` and `close` ask for the outer pipes
 * @returns {Change[]}
 */
function write(row, slots, { whole = false, dashes = false, open = row.open, close = row.close } = {}) {
  // A line without any sign would end the table; one with a pipe is a row whose cells are all empty.
  const all = slots.length === 0 && !row.open ? [fresh()] : slots
  const [first, last] = [all[0], all.at(-1)]
  // A row's own first words may stay without a pipe, but not when the row has no other: `===` alone makes a heading.
  const alone = whole && all.length === 1
  const begins = first?.lead !== null || (all.length === 1 && row.cells.length > 1)
  // Its last cell has no space after it, and a mark alone in a line below another one begins nothing.
  const spaced = (all.length > 1 || close) && BARE.test(first?.says ?? '') && /^[ \t]/.test(said(row, first?.trail ?? [' ']))
  const opened = open || alone || spaced || first?.says === '' || (begins && !(dashes ? DASHES : PLAIN).test(first?.says ?? ''))
  const closed = close || alone || last?.says === ''
  const bar = row.from + row.text.indexOf('|')
  /** @type {Part[]} */
  const parts = opened ? [row.open ? { from: bar, to: bar + 1 } : '|'] : []
  all.forEach((slot, i) => {
    const ends = i === all.length - 1 && !closed
    if (i > 0 || opened) parts.push(...(slot.lead ?? [' ']))
    parts.push(...slot.text)
    if (ends) return
    const trail = slot.trail ?? [' ']
    parts.push(...trail)
    // Else the `\` at the end of the text would take the pipe.
    if (escapes(slot.says) && trail.every((p) => (typeof p === 'string' ? p === '' : p.from === p.to))) parts.push(' ')
    parts.push(...(slot.pipe.length > 0 ? slot.pipe : ['|']))
  })
  // The parser takes no spaces after the last pipe of the dashes; those at the end of any other row stay as they are.
  const end = row.close ? Math.max(bar + 1, (row.cells.at(-1)?.end ?? bar) + 1) : row.cells.at(-1)?.to ?? row.to
  if (!dashes || !closed || row.close) parts.push({ from: end, to: row.to })
  return changesOf(row, parts)
}

/** @param {Pick<Row, 'from' | 'to' | 'text'>} row @param {Part[]} parts what is kept, in its order @returns {Change[]} */
function changesOf(row, parts) {
  /** @type {Change[]} */
  const out = []
  let done = row.from
  let insert = ''
  const until = (/** @type {number} */ to) => {
    if (row.text.slice(done - row.from, to - row.from) !== insert) out.push({ from: done, to, insert })
    insert = ''
  }
  for (const part of parts) {
    if (typeof part === 'string') insert += part
    else if (part.to > part.from) {
      until(part.from)
      done = part.to
    }
  }
  until(row.to)
  return out
}

// ── Cells ──

/**
 * A cell gets another text: `text` is its source, and what a cell cannot hold is written the way Markdown has it. A row that is too short
 * for it gets its missing cells.
 * @param {Table} table @param {number} r 0 is the header @param {number} c @param {string} text @returns {Change[]}
 */
export const setCell = (table, r, c, text) => setCells(table, r, new Map([[c, text]]))

/** The same for several cells of a row. @param {Table} table @param {number} r @param {ReadonlyMap<number, string>} texts by the column */
export function setCells(table, r, texts) {
  const row = table.rows[r]
  if (row === undefined) return []
  const slots = slotsOf(row)
  let open = row.open
  let same = true
  for (const [c, text] of texts) {
    const now = toSource(text)
    const cell = row.cells[c]
    if (c < 0 || c >= table.width || now === (cell?.text ?? '')) continue
    same = false
    while (slots.length <= c) slots.push(fresh())
    const slot = /** @type {Slot} */ (slots[c])
    slot.text = cell === undefined ? [now] : instead(cell.from, cell.text, now)
    slot.says = now
    // An empty cell without room gets some; one without any text left keeps what it has.
    if (cell !== undefined && cell.text === '') {
      if (cell.from === cell.start) slot.lead = [' ']
      if (cell.to === cell.end) slot.trail = [' ']
    }
    // What was the first word of its line may not begin one any more.
    open ||= c === 0 && !PLAIN.test(now)
  }
  return same ? [] : write(row, slots, { whole: r === 0, open })
}

/**
 * What has to come around a cell for it to hold `text`, when the text itself is typed at its place: the pipes that its row lacks, and the
 * cells that a short row does not have. A cell that is not there yet has its place at `at`.
 * @param {Table} table @param {number} r @param {number} c @param {string} text
 * @param {number} [to] where the text ends that it takes the place of, when that has spaces at its end that somebody typed
 * @returns {{ start: string, before: string, after: string }}
 *   `start` goes to the row's first place, `before` and `after` right around the cell
 */
export function around(table, r, c, text, to) {
  const row = /** @type {Row} */ (table.rows[r])
  const { cells } = row
  if (c >= cells.length) {
    const closed = row.close || cells.length === 0
    const alone = !row.open && !closed && cells.length === 1 && BARE.test(cells[0]?.text ?? '')
    return { start: alone ? '| ' : '', before: `${closed ? '' : ' |'}${'  |'.repeat(c - cells.length)} `, after: ' |' }
  }
  const cell = /** @type {Cell} */ (cells[c])
  const last = c === cells.length - 1 && !row.close
  const [opens, closes] = [c === 0 && !row.open && !PLAIN.test(text), last && text.trim() === '']
  // Without a space the `\` at the end of the text would take the pipe.
  const room = !last && escapes(text) && (to ?? cell.to) >= cell.end
  return { start: '', before: opens ? '| ' : '', after: closes ? ' |' : room ? ' ' : '' }
}

/** Where the text of a cell goes that its row does not have yet. @param {Row} row */
export const endOf = ({ from, text, close, cells }) => {
  const last = cells.at(-1)
  if (last === undefined) return from + text.indexOf('|') + 1
  return close ? last.end + 1 : last.to
}

/**
 * The rows as keys to compare them by: only the columns that both tables have.
 * @param {Table} was @param {Table} now @param {number[]} to where each column is now, -1 without one
 */
function keysOf(was, now, to) {
  const keys = (/** @type {Table} */ t, /** @type {number[]} */ all) =>
    t.rows.map((row, i) => (i === 0 ? '' : JSON.stringify(all.map((x) => row.cells[x]?.text ?? ''))))
  return [keys(was, to.flatMap((x, i) => (x < 0 ? [] : [i]))), keys(now, to.filter((x) => x >= 0))]
}

/**
 * Which row the row `r` is after another program wrote the table; null when it is gone, and also when nobody can tell. Its place alone says
 * nothing: a new row right above may begin with the same cells. So a row whose every cell is as before is that row, and of several that say
 * the same all through it is the one whose neighbours are as before.
 * @param {Table} was @param {number} r @param {Table} now @param {number[]} to where each column is now, -1 without one
 * @returns {number | null}
 */
function rowAfter(was, r, now, to) {
  if (r === 0) return 0
  const [old = [], all = []] = keysOf(was, now, to)
  const mine = old[r]
  const more = all.length - old.length
  // As many rows from the top as are the same, and from the bottom: only what lies between was changed.
  const most = Math.min(old.length, all.length)
  let [top, end] = [1, 0]
  while (top < most && old[top] === all[top]) top++
  while (end < most - 1 && old.at(-1 - end) === all.at(-1 - end)) end++
  // When rows only came or only went, it may be at several places among rows that say the same. In there nobody can tell which is which.
  const only = top + end >= most
  const [first, last] = only ? [most - end, top + Math.max(0, -more)] : [top, old.length - end]
  if (r < first || (only && more === 0)) return r
  if (r >= last) return r + more
  if (only) return null

  const like = (/** @type {number} */ a, /** @type {number} */ b) => Number(old[a - 1] === all[b - 1]) + Number(old[a + 1] === all[b + 1])
  const between = (/** @type {string[]} */ keys) => keys.flatMap((key, i) => (i >= top && i < keys.length - end ? [{ key, i }] : []))
  const [before, after] = [between(old).filter(({ i }) => i !== r), between(all)]
  const twins = after.filter(({ key }) => key === mine).map(({ i }) => ({ i, fits: like(r, i) }))
  if (twins.length > 0) {
    const others = before.filter(({ key }) => key === mine)
    const best = Math.max(...twins.map(({ fits }) => fits))
    const [one, two] = twins.filter(({ fits }) => fits === best)
    const rival = Math.max(-1, ...others.map(({ i }) => like(i, one?.i ?? 0)))
    return one && !two && best > rival ? one.i : null
  }

  // The rows that another one of before says are not it.
  /** @type {Map<string, number>} */
  const others = new Map()
  for (const { key } of before) others.set(key, (others.get(key) ?? 0) + 1)
  const text = (/** @type {Table} */ t, /** @type {number} */ n, /** @type {number} */ x) => t.rows[n]?.cells[x]?.text ?? ''
  const words = to.flatMap((x, y) => (x >= 0 && text(was, r, y) !== '' ? [{ x, word: text(was, r, y) }] : []))
  let [best, at, sure] = [-1, -1, false]
  for (const { key, i } of after) {
    const left = others.get(key) ?? 0
    if (left > 0) {
      others.set(key, left - 1)
      continue
    }
    const same = words.filter(({ x, word }) => text(now, i, x) === word).length
    const score = same * 3 + like(r, i)
    if (score < best) continue
    // Most of its words, or its neighbours, or its place among as many rows. Less may be a new row that begins like it.
    sure = score > best && (same * 2 > words.length || like(r, i) === 2 || (i === r && more === 0 && same > 0))
    ;[best, at] = [score, i]
  }
  return sure ? at : null
}

/**
 * The open cell, or one that a picture is for, after another program wrote the table; null when it is not there any more, or when
 * nobody can tell which it is. A row is known by all of its cells and by its neighbours, a column by its header.
 * @param {Table} was @param {number} r @param {number} c @param {Table} now
 * @param {{ r: number, c: number } | null} [at] the place that it has by the changes alone
 * @param {boolean} [touched] something changed right there
 * @returns {{ r: number, c: number } | null}
 */
export function cellAfter(was, r, c, now, at = null, touched = true) {
  const names = (/** @type {Table} */ t) => Array.from({ length: t.width }, (_, x) => t.rows[0]?.cells[x]?.text ?? '')
  const [heads, all] = [names(was), names(now)]
  const to = heads.map((name, i) => {
    if (all[i] === name || (heads.length === all.length && !all.includes(name))) return i
    return name === '' ? -1 : all.indexOf(name)
  })
  let column = to[c] ?? -1
  // A header that is empty, or that several have, does not say which column it is; one that its row lacks has no place of its own.
  const named = heads[c] !== '' && all.indexOf(heads[c] ?? '') === all.lastIndexOf(heads[c] ?? '')
  if (at !== null && !touched && !named && was.rows[r]?.cells[c] !== undefined) column = at.c
  if (column < 0) return null
  const row = rowAfter(was, r, now, to)
  return row === null ? null : { r: row, c: column }
}

// ── Rows ──

/**
 * The line that a row comes after when it follows the row `r`: below the header that is the line of dashes.
 * @param {Table} table @param {number} r
 */
const lineAbove = (table, r) => (r < 1 ? table.rule : table.rows[r] ?? table.rule)

/**
 * A line of its own that becomes the row `at`. It goes to the start of the line below it, and not to the end of the one above: so each
 * line that is there keeps its own end in a file that mixes them. The new one has the end that most lines of the file have, also when it is
 * a row that was elsewhere.
 * @param {State} state @param {Table} table @param {number} at @param {string} text @returns {Change}
 */
function lineIn({ doc }, table, at, text) {
  const { to } = lineAbove(table, at - 1)
  return to < doc.length ? { from: to + 1, to: to + 1, insert: `${text}\n` } : { from: to, to, insert: `\n${text}` }
}

/** The line of a row away. @param {State} state @param {Table} table @param {number} r @returns {Change} */
function lineOut({ doc }, table, r) {
  const { start, to } = /** @type {Row} */ (table.rows[r])
  return to < doc.length ? { from: start, to: to + 1, insert: '' } : { from: lineAbove(table, r - 1).to, to, insert: '' }
}

/** What a line has before its row. @param {State} state @param {Row} row */
const before = ({ doc }, row) => doc.sliceString(row.start, row.from)

/**
 * An empty row that becomes the row `at`; 1 is the first below the header.
 * @param {State} state @param {Table} table @param {number} at @returns {Change[]}
 */
export function addRow(state, table, at) {
  if (at < 1 || at > table.rows.length) return []
  return [lineIn(state, table, at, `${before(state, lineAbove(table, at - 1))}|${'  |'.repeat(table.width)}`)]
}

/** The header stays: without it there is no table. @param {State} state @param {Table} table @param {number} r @returns {Change[]} */
export function deleteRow(state, table, r) {
  return r < 1 || r >= table.rows.length ? [] : [lineOut(state, table, r)]
}

/**
 * The row `r` becomes the row `to`; the header is neither.
 * @param {State} state @param {Table} table @param {number} r @param {number} to @returns {Change[]}
 */
export function moveRow(state, table, r, to) {
  const row = table.rows[r]
  if (row === undefined || r < 1 || to < 1 || to >= table.rows.length || r === to) return []
  const into = lineIn(state, table, to > r ? to + 1 : to, state.doc.sliceString(row.start, row.to))
  return [into, lineOut(state, table, r)].toSorted((a, b) => a.from - b.from)
}

/**
 * All of it, up to an empty line where it was. What a quote or a list has before its first line stays.
 * @param {State} state @param {Table} table @returns {Change[]}
 */
export function deleteTable(state, { rows, rule }) {
  const [header, last] = [/** @type {Row} */ (rows[0]), rows.at(-1)]
  const from = before(state, header).trim() === '' ? header.start : header.from
  return [{ from, to: Math.max(rule.to, last?.to ?? 0), insert: '' }]
}

// ── Columns ──

/** The rows and the line of dashes, in the order of the text. @param {Table} table */
const lines = ({ rows: [header, ...body], rule }) => [
  ...(header ? [{ row: header, whole: true, dashes: false }] : []),
  { row: rule, whole: true, dashes: true },
  ...body.map((row) => ({ row, whole: false, dashes: false })),
]

/** An empty column that becomes the column `at`. @param {Table} table @param {number} at @returns {Change[]} */
export function addColumn(table, at) {
  if (at < 0 || at > table.width) return []
  return lines(table).flatMap(({ row, whole, dashes }) => {
    // The cells that a short row does not have are empty already.
    if (at > row.cells.length || (at === row.cells.length && at < table.width)) return []
    const slots = slotsOf(row)
    // Dashes with room around them, as the others have it.
    const room = !(row.open && row.close) || row.cells.some((c) => c.from > c.start || c.to < c.end)
    slots.splice(at, 0, dashes ? fresh('---', room ? ' ' : '') : fresh())
    return write(row, slots, { whole, dashes })
  })
}

/** A table keeps its last column. @param {Table} table @param {number} c @returns {Change[]} */
export function deleteColumn(table, c) {
  if (c < 0 || c >= table.width || table.width === 1) return []
  const has = lines(table).filter(({ row }) => c < row.cells.length)
  return has.flatMap(({ row, whole, dashes }) => write(row, slotsOf(row).toSpliced(c, 1), { whole, dashes }))
}

/**
 * The column `c` becomes the column `to`. The others stay where they are in the text.
 * @param {Table} table @param {number} c @param {number} to @returns {Change[]}
 */
export function moveColumn(table, c, to) {
  if (c === to || Math.min(c, to) < 0 || Math.max(c, to) >= table.width) return []
  return lines(table).flatMap(({ row, whole, dashes }) => {
    const has = row.cells.length
    if (Math.min(c, to) >= has) return []
    const slots = slotsOf(row)
    while (slots.length <= Math.max(c, to)) slots.push(fresh())
    const [slot] = slots.splice(c, 1)
    if (slot === undefined) return []
    slots.splice(to, 0, lifted(row, slot))
    // A short row gets no more cells than it needs.
    for (let last = slots.at(-1); slots.length > has && last?.says === '' && last.pipe.length === 0; last = slots.at(-1)) slots.pop()
    return write(row, slots, { whole, dashes })
  })
}

/**
 * Where the words of a column stand. A long line of dashes stays as long as it is, so what was lined up is still.
 * @param {Table} table @param {number} c @param {Side} side @returns {Change[]}
 */
export function alignColumn(table, c, side) {
  const cell = table.rule.cells[c]
  // Without a colon the words stand at the left as well.
  if (cell === undefined || (table.align[c] ?? 'left') === side) return []
  const [left, right] = [cell.text.startsWith(':'), cell.text.endsWith(':')]
  let dashes = cell.text.replaceAll(':', '').length
  /**
   * @param {boolean} has @param {boolean} wants @param {number} edge where the colon is, or a dash that it may take the place of
   * @param {number} beside where it goes when it takes none
   */
  const colon = (has, wants, edge, beside) => {
    if (has === wants) return []
    if (has) {
      dashes++
      return [{ from: edge, to: edge + 1, insert: '-' }]
    }
    if (dashes <= 3) return [{ from: beside, to: beside, insert: ':' }]
    dashes--
    return [{ from: edge, to: edge + 1, insert: ':' }]
  }
  return [...colon(left, side === 'center', cell.from, cell.from), ...colon(right, side !== 'left', cell.to - 1, cell.to)]
}

// ── Lined up ──

/** Letters that take the room of two in a font whose letters are all as wide: East Asian ones, and pictures. */
const WIDE = /^[\p{Emoji_Presentation}\p{RI}\p{sc=Han}\p{sc=Hira}\p{sc=Kana}\p{sc=Hang}\p{sc=Bopo}\p{sc=Yi}]/u
/** Their punctuation belongs to no script. */
const WIDE_SIGN = /^[\u3000-\u303e\u30fb\u30fc\uff01-\uff60\uffe0-\uffe6]/
/** Katakana and Hangul have small forms too. */
const NARROW = /^[\uff61-\uffdc]/
/** What is on the page only with another letter, or not at all. */
const NONE = /^[\p{M}\p{Cf}\p{Cc}]+$/u
const letters = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

/** How many letters wide a text is in the source. @param {string} text */
export function widthOf(text) {
  if (/^[ -~]*$/.test(text)) return text.length
  let width = 0
  for (const { segment } of letters.segment(text)) {
    if (NONE.test(segment)) continue
    // U+FE0F makes a picture of a sign that is a letter without it.
    width += (WIDE.test(segment) && !NARROW.test(segment)) || WIDE_SIGN.test(segment) || segment.includes('\ufe0f') ? 2 : 1
  }
  return width
}

/**
 * The pipes of all rows one below the other: only spaces and dashes change, and outer pipes come where some rows have them.
 * @param {State} state @param {Table} table @returns {Change[]}
 */
export function lineUp(state, table) {
  const all = lines(table)
  const words = all.filter((l) => !l.dashes)
  const columns = Array.from({ length: table.width }, (_, c) => Math.max(3, ...words.map(({ row }) => widthOf(row.cells[c]?.text ?? ''))))
  // One row with an outer pipe, and all have it.
  const close = all.some(({ row }) => row.close)
  // So also when a first word may have no space after it without one.
  const open = all.some(({ row }) => row.open) || words.some(({ row }) => (row.cells.length > 1 || close) && BARE.test(row.cells[0]?.text ?? ''))
  return all.flatMap(({ row, whole, dashes }) => {
    const slots = slotsOf(row)
    while (close && slots.length < table.width) slots.push(fresh())
    columns.forEach((width, c) => {
      const slot = slots[c]
      if (slot === undefined) return
      const cell = row.cells[c]
      const was = cell?.text ?? ''
      let text = was
      if (dashes) {
        const [left, right] = [was.startsWith(':') ? ':' : '', was.endsWith(':') ? ':' : '']
        text = left + '-'.repeat(width - left.length - right.length) + right
      }
      const room = ' '.repeat(width - widthOf(text) + 1)
      // An empty cell is all spaces: its place is after the first.
      const lead = cell === undefined ? [' '] : instead(cell.start, state.sliceDoc(cell.start, cell.from), ' ')
      if (slot.lead !== null || open) slot.lead = lead
      slot.text = cell === undefined ? [text] : instead(cell.from, was, text)
      slot.trail = cell === undefined ? [room] : instead(cell.to, state.sliceDoc(cell.to, cell.end), room)
      slot.says = text
    })
    // A row without a pipe may be one only because it begins where nothing else can (`===` left of its list), so it stays there.
    const stays = !open && !dashes && !PLAIN.test(row.cells[0]?.text ?? '')
    return [...(stays ? [] : indent(state, table, row)), ...write(row, slots, { whole, dashes, open, close })]
  })
}

/**
 * The spaces before a row, so that it begins below the header, which stays.
 * @param {State} state @param {Table} table @param {Row} row @returns {Change[]}
 */
function indent(state, table, row) {
  const header = table.rows[0]
  if (header === undefined || row === header) return []
  const columnOf = (/** @type {string} */ text) => countColumn(text, 4)
  const was = before(state, row)
  const marks = was.trimEnd()
  const room = ' '.repeat(Math.max(0, columnOf(before(state, header)) - columnOf(marks)))
  const [from, text] = [row.start + marks.length, was.slice(marks.length)]
  return changesOf({ from, to: row.from, text }, instead(from, text, room))
}

// ── New tables ──

/** How long the key that makes a table may wait for the parser, in milliseconds. */
const PARSE_MS = 200
/**
 * The state with what the parser finds up to `to`; null when it takes too long. A state keeps the tree that it was made with, which ends
 * early on a busy computer: only the next one has the rest.
 * @param {State} state @param {number} to @returns {State | null}
 */
export const parsedTo = (state, to) => (ensureSyntaxTree(state, to, PARSE_MS) === null ? null : state.update({ filter: false }).state)
/** A pipe that is not written with a `\`. */
const PIPE = /^(?:[^\\|]|\\[^])*\|/

/**
 * The lines below a header row (`| Name | Status |`) that somebody wrote: the dashes and an empty row. `[]` when the line at `pos` is no
 * such row, or has them already.
 * @param {State} state @param {number} pos @returns {Change[]}
 */
export function tableFromHeader(state, pos) {
  const { doc } = state
  const line = doc.lineAt(pos)
  const at = line.text.indexOf('|')
  if (at < 0) return []
  // Only in a paragraph: not in code, nor in a table.
  let node = /** @type {Node | null} */ (syntaxTree(state).resolveInner(line.from + at, 1))
  while (node !== null && node.name !== 'Paragraph') node = node.parent
  if (node === null) return []
  const row = rowAt(state, line.from + at)
  // A pipe among words is no table: this one has them at both ends.
  const front = line.text.slice(0, row.from - line.from)
  if (!row.open || !row.close || row.cells.length === 0 || !/^[\s>]*(?:(?:[-+*]|\d{1,9}[.)])[\s>]+)*$/.test(front)) return []
  // The mark of a list stands only before its first line.
  const lead = front.replace(/[^\s>]/g, ' ')
  const next = node.to > line.to ? doc.lineAt(line.to + 1) : null
  if (next !== null && /^[\s>]*\|[\s|:-]*-[\s|:-]*$/.test(next.text)) return []
  let insert = `\n${lead}|${'---|'.repeat(row.cells.length)}`
  // Rows that are there already become the table's. Any other text right below would become a row of it, so an empty line comes between.
  const rows = next !== null && /^[\s>]*\|/.test(next.text)
  if (!rows) insert += `\n${lead}|${'  |'.repeat(row.cells.length)}${next === null ? '' : `\n${lead.trimEnd()}`}`
  /** @type {Change[]} */
  const changes = [{ from: line.to, to: line.to, insert }]
  // The parser begins no table in a paragraph that has a pipe already.
  if (node.from < line.from && PIPE.test(doc.sliceString(node.from, line.from))) {
    changes.unshift({ from: line.from, to: line.from, insert: `${lead.trimEnd()}\n` })
  }
  // It knows best: four spaces before the row make none either.
  const then = state.update({ changes, filter: false })
  const made = then.changes.mapPos(row.from, 1)
  const parsed = parsedTo(then.state, then.changes.mapPos(line.to, 1))
  if (parsed !== null && tableAt(parsed, made) === null) return []
  return changes
}

/**
 * A table of cells that hold words, as a sheet has them; the first row is the header. '' without any.
 * @param {readonly (readonly string[])[]} cells @param {string} [lead] what stands before each line but the first
 */
export function tableFromCells(cells, lead = '') {
  const width = Math.max(0, ...cells.map((r) => r.length))
  if (width === 0) return ''
  /** @param {readonly string[]} r */
  const row = (r) => `|${Array.from({ length: width }, (_, c) => ` ${toSource((r[c] ?? '').trim())} |`).join('')}`
  const [header = [], ...body] = cells
  return [row(header), `|${'---|'.repeat(width)}`, ...body.map(row)].join(`\n${lead}`)
}
