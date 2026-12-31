// What is pasted. Cells of a sheet or of a page become a table, an address over words makes a link of them, and a picture is saved
// (`saving.js`). Anybody may have written what is on the clipboard: its HTML is read by a parser that runs nothing and asks for nothing,
// and only words leave it. Where it is not plainly a table of cells, the plain text goes in as it always did: so does text with tabs, which
// may be code or what a terminal says. Every program with sheets gives HTML too.

import * as sdk from '/sdk/1/editor.js'
import { wordsIn } from './format.js'
import { meaningOf } from './links.js'
import { addressOf } from './live/refs.js'
import { textAt } from './near.js'
import { picturesOf, savePictures } from './saving.js'
import { parsedTo, tableAt, tableFromCells } from './tables/edits.js'
import { canType } from './tables/found.js'

const { Prec } = sdk.state
const { EditorView, ViewPlugin } = sdk.view
const { isolateHistory } = sdk.commands
const { syntaxTree } = sdk.language

/** @typedef {import('./live/lines.js').State} State */
/** @typedef {import('./live/lines.js').View} View */
/** @typedef {import('./live/lines.js').Node} Node */
/** @typedef {import('./tables/edits.js').Change} Change */
/** Cells that hold words, by rows, and the words over them. @typedef {{ title: string, cells: string[][] }} Sheet */

// ── What is on the clipboard ──

/** More cells than this are plain text. So many are drawn within half a second. */
const MOST_CELLS = 20_000
/** Nor is more HTML than this read, in letters. */
const MOST_HTML = 8_000_000

/** What nobody reads on the page that it comes from. */
const UNSEEN = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'NOSCRIPT', 'SVG', 'MATH', 'IFRAME', 'OBJECT', 'TEXTAREA', 'SELECT', 'TITLE'])
const [ELEMENT, TEXT] = [1, 3]
const BLOCK = /^(?:P|DIV|LI|[UOD]L|D[DT]|H[1-6]|BLOCKQUOTE|SECTION|ARTICLE|FIGURE|HR|TABLE|TR|CAPTION)$/

/** @param {Element} e */
const isUnseen = (e) => UNSEEN.has(e.nodeName.toUpperCase()) || e.hasAttribute('hidden')
  || /(?:^|;)\s*display\s*:\s*none/i.test(e.getAttribute('style') ?? '')

/**
 * The words that one reads in an element, with its lines.
 * @param {Element} top @param {Element | null} [but] not those in here @param {boolean} [signs] and what its pictures say: a page has ticks
 *   and smileys as pictures
 */
function wordsOf(top, but = null, signs = true) {
  let out = ''
  const walk = (/** @type {Element} */ of) => {
    for (const n of of.childNodes) {
      if (n.nodeType === TEXT) out += (n.nodeValue ?? '').replace(/\s+/g, ' ')
      if (n.nodeType !== ELEMENT || n === but) continue
      const e = /** @type {Element} */ (n)
      if (isUnseen(e)) continue
      if (signs && e.nodeName === 'IMG') out += (e.getAttribute('alt') ?? '').replace(/\s+/g, ' ')
      const line = e.nodeName === 'BR' || BLOCK.test(e.nodeName) ? '\n' : ''
      out += line
      walk(e)
      if (e.nodeName !== 'BR') out += line
    }
  }
  walk(top)
  return tidy(out)
}
/** Without spaces around its lines, empty lines, and signs that nobody sees. @param {string} text */
const tidy = (text) => text.replace(/[^\P{Cc}\n]/gu, ' ').replace(/ {2,}/g, ' ').replace(/ ?\n[ \n]*/g, '\n').trim()

/**
 * Cells as they stand in rows, some over several rows or columns: their words come in the first place, and the others are empty. Empty
 * rows and columns at the end go. Null when there are too many.
 * @param {readonly (readonly { words: string, wide: number, high: number }[])[]} rows `high` is 0 for down to the end
 * @param {(r: number) => { end: number, seen: boolean }} [about] a row that is not seen has its cells all the same, which go on below it;
 *   and none goes on after `end`, the first row of the table's next part
 * @returns {string[][] | null}
 */
export function gridOf(rows, about = () => ({ end: rows.length, seen: true })) {
  /** @type {string[][]} */
  const grid = rows.map(() => [])
  let count = 0
  for (const [r, row] of rows.entries()) {
    let c = 0
    const { end } = about(r)
    for (const { words, wide, high } of row) {
      while (grid[r]?.[c] !== undefined) c++
      const down = Math.min(high === 0 ? end : r + high, end)
      count += (down - r) * wide
      if (count > 4 * MOST_CELLS) return null
      for (let y = r; y < down; y++) {
        const cells = /** @type {string[]} */ (grid[y])
        for (let x = c; x < c + wide; x++) cells[x] ??= y === r && x === c ? words : ''
      }
    }
  }
  const full = grid.filter((_, r) => about(r).seen).map((row) => Array.from(row, (w) => w ?? ''))
  while (full.length > 0 && full.at(-1)?.every((w) => w === '')) full.pop()
  const width = Math.max(0, ...full.map((row) => row.findLastIndex((w) => w !== '') + 1))
  return width * full.length > MOST_CELLS ? null : full.map((row) => Array.from({ length: width }, (_, c) => row[c] ?? ''))
}

/** One column of words is a text: a list, or a page of code with its numbers left out. @param {readonly string[][]} cells */
const isSheet = (cells) => (cells[0] ?? []).filter((_, c) => cells.some((row) => row[c] !== '')).length > 1

/**
 * Whether a table shows code: its spaces mean something there, and a table of Markdown has none of them. A cell of a sheet may keep its
 * spaces too, so with that style alone it is code only where there are some to lose.
 * @param {Element} table
 */
const isCode = (table) => table.querySelector('pre') !== null || [...table.querySelectorAll('[style]')].some((e) => {
  const [, how = ''] = /(?:^|;)\s*white-space(?:-collapse)?\s*:\s*([\w-]+)/i.exec(e.getAttribute('style') ?? '') ?? []
  return /^pre$/i.test(how) || (/^(?:pre|break-spaces)/i.test(how) && /^[ \t]+\S|\S(?:\t| {2,})\S/m.test(e.textContent ?? ''))
})

/** @param {string} html */
const parsed = (html) => new DOMParser().parseFromString(html, 'text/html')

/**
 * The cells of a copied table. Null when there is anything else to read: more than one table, one in another, words beside it, or code.
 * @param {string} html @returns {Sheet | null}
 */
export function sheetOf(html) {
  if (html.length > MOST_HTML || !/<t[dh][\s>]/i.test(html)) return null
  const { body } = parsed(html)
  const [table, more] = body.querySelectorAll('table')
  if (table === undefined || more !== undefined || isCode(table)) return null
  if (/^(?:presentation|none)$/.test(table.getAttribute('role') ?? '') || wordsOf(body, table) !== '') return null
  const rows = [...table.rows]
  if (rows.length > MOST_CELLS) return null
  /** @type {{ end: number, seen: boolean }[]} */
  const about = []
  for (let r = rows.length - 1; r >= 0; r--) {
    const [part, next] = [rows[r]?.parentElement, rows[r + 1]?.parentElement]
    const seen = !isUnseen(/** @type {Element} */ (rows[r])) && !(part && isUnseen(part))
    about[r] = { end: part === next ? about[r + 1]?.end ?? rows.length : r + 1, seen }
  }
  const cells = gridOf(rows.map((tr) => [...tr.cells].filter((td) => !isUnseen(td))
    .map((td) => ({ words: wordsOf(td), wide: td.colSpan, high: td.rowSpan }))), (r) => /** @type {(typeof about)[0]} */ (about[r]))
  if (cells === null || !isSheet(cells)) return null
  return { title: table.caption && !isUnseen(table.caption) ? wordsOf(table.caption).replaceAll('\n', ' ') : '', cells }
}

// ── Where it goes ──

/** What a line has before its words: quotes, and the marks of lists. */
const FRONT = /^[\s>]*(?:(?:[-+*]|\d{1,9}[.)])[\s>]+)*/

/**
 * A block gets lines of its own at a place in the text, in the same quote and the same item of a list.
 * @param {State} state @param {number} from @param {number} to what is between goes
 * @param {(lead: string) => string} write its lines; `lead` stands before each but the first
 * @param {boolean} apart it has an empty line between it and words
 * @returns {{ change: Change, start: number, end: number, lead: string }} `start` and `end` of the block in the new text
 */
export function blockAt({ doc }, from, to, write, apart) {
  const [first, last] = [doc.lineAt(from), doc.lineAt(to)]
  const [before, after] = [first.text.slice(0, from - first.from), last.text.slice(to - last.from)]
  const front = /** @type {RegExpExecArray} */ (FRONT.exec(before))[0]
  const lead = front.replace(/[^\s>]/g, ' ')
  const bare = lead.trimEnd()
  const gap = apart ? `\n${bare}\n${lead}` : `\n${lead}`
  let [a, b, open, close] = [from, to, '', '']
  if (front !== before) {
    a = first.from + before.trimEnd().length
    open = gap
  } else if (apart && front === lead && first.number > 1 && /[^\s>]/.test(doc.line(first.number - 1).text)) {
    // The line that was empty parts it from the words above.
    a = first.from + bare.length
    open = `\n${lead}`
  }
  if (after.trim() === '') b = last.to
  else {
    b = to + after.length - after.trimStart().length
    close = gap
  }
  const block = write(lead)
  const start = a + open.length
  return { change: { from: a, to: b, insert: open + block + close }, start, end: start + block.length, lead }
}

/** @typedef {{ changes: Change, caret: number }} Done */

/**
 * A table of these cells where the selection is, with the caret on the line below it. Null where no table can be: in code, in the cells of
 * another one, in the properties at the top.
 * @param {State} state @param {Sheet} sheet @returns {Done | null}
 */
export function tableIn(state, { title, cells }) {
  const { from, to } = state.selection.main
  const { doc } = state
  if (textAt(state, from, to) !== null) return null
  for (const pos of [from, to]) {
    const table = tableAt(state, pos)
    if (table !== null && (from > table.from || to < table.to)) return null
  }
  // A `\` before a pipe is a sign of the cell, and not the one that the pipe gets.
  const words = cells.map((row) => row.map((w) => w.replace(/\\+(?=\|)/g, '$&$&')))
  const write = (/** @type {string} */ lead) => (title === '' ? '' : `${title}\n${lead.trimEnd()}\n${lead}`) + tableFromCells(words, lead)
  const { change, end, lead } = blockAt(state, from, to, write, true)
  // Below it is an empty line, and there one types on.
  const below = lead.includes('>') ? `${lead.trimEnd()} ` : ''
  const next = change.to < doc.length && doc.lineAt(change.to).to === change.to ? doc.lineAt(change.to + 1) : null
  let caret = end + 1
  if (end < change.from + change.insert.length) caret += lead.trimEnd().length
  else if (next !== null && !/[^\s>]/.test(next.text)) caret += next.length
  else {
    change.insert += `\n${below}`
    caret += below.length
  }
  // The parser knows best.
  const then = parsedTo(state.update({ changes: change, filter: false }).state, end)
  const made = then && tableAt(then, end)
  if (then !== null && (made?.rows.length !== cells.length || made.width !== cells[0]?.length)) return null
  return { changes: change, caret }
}

/** An address as a link can hold it. @param {string} address */
function linked(address) {
  let depth = 0
  const even = [...address].every((s) => (depth += s === '(' ? 1 : s === ')' ? -1 : 0) >= 0) && depth === 0
  return (/^www\./i.test(address) ? `https://${address}` : address)
    .replace(even ? /[\\<>|]/g : /[\\<>|()]/g, (s) => `%${s.charCodeAt(0).toString(16).toUpperCase()}`)
}

/**
 * One address that is pasted over words makes a link of them. Null when it is none, and where no link can be: in code, in another link,
 * over a part of something. Over an address the new one takes its place.
 * @param {State} state @param {number} from @param {number} to @param {string} pasted @returns {Change | null}
 */
export function linkOver(state, from, to, pasted) {
  const address = pasted.trim()
  // Without the mark of a heading or an item, which would be only a sign in the link's words.
  const [part, more] = wordsIn(state, from, to)
  if (part === undefined || more !== undefined || !/^(?:https?:\/\/|mailto:|www\.)\S+$/i.test(address)) return null
  const { from: start, to: stop } = part
  const words = state.sliceDoc(start, stop)
  if (meaningOf(words, true) !== null || meaningOf(linked(address)) === null) return null
  // Of two links, one in the other, only the inner one would be left.
  for (let n = /** @type {Node | null} */ (syntaxTree(state).resolveInner(start, 1)); n !== null; n = n.parent) {
    if ((n.name === 'Link' || n.name === 'Image') && addressOf(state, n) !== null) return null
  }
  const changes = { from: start, to: stop, insert: `[${words}](${linked(address)})` }
  const end = start + changes.insert.length
  const then = parsedTo(state.update({ changes, filter: false }).state, end)
  let node = /** @type {Node | null} */ (then && syntaxTree(then).resolveInner(start, 1))
  while (node !== null && !(node.name === 'Link' && node.from === start && node.to === end)) node = node.parent
  return node === null ? null : changes
}

// ── In an editor ──

/** @param {View} ed @param {string} text */
const plainly = (ed, text) => ed.dispatch(ed.state.replaceSelection(text), {
  userEvent: 'input.paste', scrollIntoView: true, annotations: isolateHistory.of('full'),
})

/** @param {View} ed @param {Change} changes @param {number} caret */
const put = (ed, changes, caret) => ed.dispatch({
  changes, selection: { anchor: caret }, userEvent: 'input.paste', scrollIntoView: true, annotations: isolateHistory.of('full'),
})

/** Whether the keys that were pressed last are the ones for plain text. The browser gives other formats all the same. */
const asPlain = ViewPlugin.fromClass(class {
  /** @param {View} view */
  constructor({ dom }) {
    this.on = false
    dom.addEventListener('keydown', (e) => {
      if (e.code === 'KeyV' || e.key.toLowerCase() === 'v') this.on = e.shiftKey && (e.metaKey || e.ctrlKey)
    }, { capture: true })
  }

  /** Once: the next paste may come from a menu. */
  asked() {
    const { on } = this
    this.on = false
    return on
  }
})

/** @param {DataTransfer} data */
const textOf = (data) => data.getData('text/plain') || data.getData('text/uri-list')

/** What is pasted into the text. */
export const pasting = [
  asPlain,
  // Before the language, which makes links of its own.
  Prec.high(EditorView.domEventHandlers({
    paste(e, view) {
      const { clipboardData: data } = e
      const { state } = view
      if (data === null || !canType(state)) return false
      const text = textOf(data)
      const { main, ranges } = state.selection
      if (view.plugin(asPlain)?.asked()) {
        if (text === '') return false
        plainly(view, text)
        return true
      }
      const html = data.getData('text/html')
      const pictures = picturesOf(data, () => wordsOf(parsed(html).body, null, false))
      if (pictures.length > 0) {
        savePictures(view, pictures, { from: main.from, to: main.to }, 'input.paste')
        return true
      }
      if (ranges.length > 1) return false
      const sheet = sheetOf(html)
      const table = sheet && tableIn(state, sheet)
      if (table !== null) {
        put(view, table.changes, table.caret)
        return true
      }
      const link = linkOver(state, main.from, main.to, text)
      if (link !== null) put(view, link, link.from + link.insert.length)
      // The language makes a link of whatever begins like an address, also where it is none.
      else if (!main.empty && /^(?:https?:\/\/|mailto:|xmpp:|\/|www\.)/i.test(text)) plainly(view, text)
      else return false
      return true
    },
  })),
]

/**
 * What is pasted into the editor of a cell: only text, with a space for each tab.
 * @param {View} view the document's @param {() => { from: number, missing: boolean, c: number } | null} at where the cell is in it
 */
export const pastingIn = (view, at) => EditorView.domEventHandlers({
  paste(e, ed) {
    const [{ clipboardData: data }, cell] = [e, at()]
    if (data === null || cell === null) return false
    const plain = view.plugin(asPlain)?.asked()
    const { from, to } = ed.state.selection.main
    const pictures = plain ? [] : picturesOf(data, () => wordsOf(parsed(data.getData('text/html')).body, null, false))
    if (pictures.length > 0) {
      savePictures(view, pictures, { from: cell.from + from, to: cell.from + to, ...(cell.missing ? { c: cell.c } : {}) }, 'input.paste')
      return true
    }
    // A sheet ends its last row too.
    const text = textOf(data).replace(/\r\n?/g, '\n').replace(/\n+$/, '').replaceAll('\t', ' ')
    const link = plain ? null : linkOver(view.state, cell.from + from, cell.from + to, text)
    if (link === null) plainly(ed, text)
    else {
      const start = link.from - cell.from
      put(ed, { from: start, to: link.to - cell.from, insert: link.insert }, start + link.insert.length)
    }
    return true
  },
})
