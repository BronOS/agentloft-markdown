// Items of lists that go in and out, and lists that end, as plain functions. The language of the SDK's editor goes on with a list at Enter
// and numbers it; what is here it does another way. An item goes with all that is in it, so its lines keep their places below it.

import * as sdk from '/sdk/1/editor.js'

const { ensureSyntaxTree, indentUnit, syntaxTree } = sdk.language
const { countColumn } = sdk.state

/** @typedef {import('./live/lines.js').State} State */
/** @typedef {import('./live/lines.js').Line} Line */
/** @typedef {import('./live/lines.js').Node} Node */
/** @typedef {import('./tables/edits.js').Change} Change */
/** @typedef {{ changes: import('/sdk/1/editor.js').state.ChangeSet, selection: import('/sdk/1/editor.js').state.EditorSelection }} Done */

const MARK = /^([-+*]|\d{1,9}[.)])([ \t]*)/
/** What quotes put before a line. */
const QUOTES = /^(?:[ \t]*>[ \t]?)*/
/** How long a key may wait for the parser, in milliseconds. */
const PARSE_MS = 200

/** @param {State} state */
const treeOf = (state) => ensureSyntaxTree(state, state.selection.main.to, PARSE_MS) ?? syntaxTree(state)

/** The item that begins on a line, the innermost one. @param {State} state @param {number} n the line's number @returns {Node | null} */
function itemOn(state, n) {
  const { from, to } = state.doc.line(n)
  /** @type {Node | null} */
  let found = null
  treeOf(state).iterate({ from, to, enter: (x) => { if (x.name === 'ListItem' && x.from >= from && x.from <= to) found = x.node } })
  return found
}

/** What is known of an item from its first line. @param {State} state @param {Node} item */
function read({ doc }, item) {
  const line = doc.lineAt(item.from)
  const at = item.from - line.from
  const [, mark = '', gap = ''] = MARK.exec(line.text.slice(at)) ?? []
  const column = countColumn(line.text, 4, at)
  // More than four spaces after the mark are a block of code in it.
  const words = column + mark.length + (gap.length > 4 ? 1 : Math.max(1, gap.length))
  return { line, at, mark, column, words, lead: line.text.slice(0, at), number: /^\d/.test(mark) ? parseInt(mark, 10) : -1 }
}

/** @param {Node | null} node */
const isList = (node) => node?.name === 'BulletList' || node?.name === 'OrderedList'

/**
 * A line goes `by` columns to the right or to the left, after the marks of its quotes.
 * @param {State} state @param {Line} line @param {number} quotes how many of them the item has around it @param {number} by
 * @param {number} least a line that begins further left goes on with the item though it is not indented, and stays
 * @returns {Change[]}
 */
function shift(state, line, quotes, by, least) {
  const marks = quotes === 0 ? '' : new RegExp(`^(?:[ \\t]*>){${quotes}}`).exec(line.text)?.[0]
  if (marks === undefined || by === 0 || !/\S/.test(line.text.slice(marks.length))) return []
  const space = /** @type {RegExpExecArray} */ (/^[ \t]*/.exec(line.text.slice(marks.length)))[0]
  const [start, end] = [countColumn(line.text, 4, marks.length), countColumn(line.text, 4, marks.length + space.length)]
  if (end < least) return []
  const width = Math.max(0, end - start + by)
  const to = line.from + marks.length + space.length
  if (quotes === 0 && (space.includes('\t') || (space === '' && state.facet(indentUnit) === '\t'))) {
    return [{ from: to - space.length, to, insert: '\t'.repeat(Math.floor(width / 4)) + ' '.repeat(width % 4) }]
  }
  if (space.includes('\t')) return [{ from: to - space.length, to, insert: ' '.repeat(width) }]
  return by > 0 ? [{ from: to, to, insert: ' '.repeat(by) }] : [{ from: to - Math.min(-by, space.length), to, insert: '' }]
}

/** The one before it in its list; the marks of a quote stand between them. @param {Node} item @returns {Node | null} */
function before(item) {
  let node = item.prevSibling
  while (node !== null && node.name !== 'ListItem') node = node.prevSibling
  return node
}
/** The list that an item ends with. @param {Node | null} item @returns {Node | null} */
function listIn(item) {
  let node = item?.lastChild ?? null
  while (node?.name === 'QuoteMark') node = node.prevSibling
  return isList(node) ? node : null
}
/** The items of a list, in their order. @param {Node | null} list */
const itemsOf = (list) => (isList(list) ? /** @type {Node} */ (list).getChildren('ListItem') : [])

/**
 * One item a level in, below the one before it, or out, behind the one that it is in. It becomes an item of the list that it comes to.
 * @param {State} state @param {Node} item @param {boolean} out @returns {Change[]}
 */
function moveOne(state, item, out) {
  const { doc } = state
  const is = read(state, item)
  if (/[^\s>]/.test(is.lead)) return []
  const holds = out ? item.parent?.parent ?? null : before(item)
  if (holds?.name !== 'ListItem') return []
  const next = read(state, holds)
  if (/[^\s>]/.test(next.lead)) return []
  const inner = out ? [] : itemsOf(listIn(holds))
  const first = inner[0] && read(state, inner[0])
  const like = out ? next : inner.length > 0 ? read(state, /** @type {Node} */ (inner.at(-1))) : undefined
  let column = out ? next.column : first?.column ?? next.words
  // As deep as a tab goes, in a file that is indented with them.
  if (!out && first === undefined && !is.lead.includes('>') && state.facet(indentUnit) === '\t') column = Math.ceil(column / 4) * 4
  const same = first !== undefined && inner.length > 1 && first.number === like?.number
  const mark = like === undefined ? is.mark.replace(/^\d+/, '1')
    : like.number < 0 ? like.mark : `${like.number + (same ? 0 : 1)}${like.mark.at(-1)}`
  const quotes = is.lead.split('>').length - 1
  const own = shift(state, is.line, quotes, column - is.column, 0)
  const changes = mark === is.mark ? own : [...own, { from: item.from, to: item.from + is.mark.length, insert: mark }]
  const by = column + mark.length - is.column - is.mark.length
  for (let n = is.line.number + 1; n <= doc.lineAt(item.to).number; n++) changes.push(...shift(state, doc.line(n), quotes, by, is.words))
  return changes
}

/**
 * The numbers after items went in or out: each list goes on from its first one.
 * @param {State} state @param {Set<number>} lines where the items of the lists begin that lost or got some
 * @param {Set<number>} firsts those that begin a list as before, and give it its first number
 * @param {number} from the lines before it are as they were @returns {Change[]}
 */
function numbered(state, lines, firsts, from) {
  const { doc } = state
  /** @type {Change[]} */
  const out = []
  treeOf(state).iterate({
    from: doc.line(from).from,
    to: doc.line(Math.max(...lines)).to,
    enter(n) {
      if (n.name !== 'OrderedList') return
      const items = itemsOf(n.node).map((item) => ({ item, ...read(state, item) }))
      if (!items.some((x) => lines.has(x.line.number))) return
      const [head] = items
      let last = head === undefined || firsts.has(head.line.number) ? (head?.number ?? 1) - 1 : 0
      for (const { item, line, mark, number } of items) {
        const wants = line.number < from ? number : last + 1
        const text = `${wants}${mark.at(-1)}`
        // A longer number moves the words, and what is below them in the item would not be in it any more.
        if (text.length > mark.length && doc.lineAt(item.to).number > line.number) return
        if (wants !== number) out.push({ from: item.from, to: item.from + mark.length, insert: text })
        last = wants
      }
    },
  })
  return out
}

/**
 * The items on the selected lines go a level in or out. Null when none of the lines begins an item; without changes when they are as far as
 * they go.
 * @param {State} state @param {boolean} out @returns {Done | null}
 */
export function moveItems(state, out) {
  const { doc } = state
  /** @type {number[]} */
  const chosen = []
  for (const { from, to, empty } of state.selection.ranges) {
    const last = doc.lineAt(to)
    // Of a line at whose start the selection ends nothing is selected.
    const end = !empty && last.from === to ? last.number - 1 : last.number
    for (let n = doc.lineAt(from).number; n <= end; n++) if (itemOn(state, n) !== null) chosen.push(n)
  }
  if (chosen.length === 0) return null
  let [now, all] = [state, state.changes([])]
  /** @type {Set<number>} */
  const lines = new Set()
  /** @type {Set<number>} */
  const firsts = new Set()
  let [done, ones, top] = [0, false, 0]
  for (const n of chosen) {
    // What is in an item goes with it.
    const item = n <= done ? null : itemOn(now, n)
    if (item === null) continue
    const changes = moveOne(now, item, out)
    done = now.doc.lineAt(item.to).number
    if (changes.length === 0) continue
    top ||= n
    for (const list of [item.parent, out ? item.parent?.parent?.parent ?? null : listIn(before(item))]) {
      const items = itemsOf(list).map((x) => read(now, x))
      // Lists that say `1.` for each item are meant so.
      if (items.length > 1 && items[0]?.number === items[1]?.number && (items[0]?.number ?? -1) >= 0) ones = true
      for (const x of items) lines.add(x.line.number)
      const head = items[0]?.line.number
      if (head !== undefined && head !== n) firsts.add(head)
    }
    const step = now.changes(changes)
    now = now.update({ changes: step, filter: false }).state
    all = all.compose(step)
  }
  if (lines.size > 0 && !ones) all = all.compose(now.changes(numbered(now, lines, firsts, top)))
  return { changes: all, selection: state.selection.map(all, 1) }
}

/**
 * Enter on an item without words: it goes a level out, and from the outermost one the list ends. An empty line comes before the next words,
 * or they would be the last item's. Null when the caret is at no such item.
 * @param {State} state @returns {Done | null}
 */
export function endItem(state) {
  const { main, ranges } = state.selection
  if (!main.empty || ranges.length > 1) return null
  const { doc } = state
  const line = doc.lineAt(main.head)
  const item = itemOn(state, line.number)
  if (item === null || main.head < item.from + 1) return null
  const { lead } = read(state, item)
  if (!/^(?:[-+*]|\d{1,9}[.)])[ \t]*(?:\[[ xX]\][ \t]*)?$/.test(line.text.slice(item.from - line.from))) return null
  // With something in it, or beside its own parent's mark, it is not empty.
  if (/\S/.test(doc.sliceString(line.to, item.to)) || /[^\s>]/.test(lead)) return null
  if (item.parent?.parent?.name === 'ListItem') return moveItems(state, true)
  const quotes = /** @type {RegExpExecArray} */ (QUOTES.exec(lead))[0]
  const above = line.number > 1 ? doc.line(line.number - 1).text : ''
  const close = before(item) !== null && /[^\s>]/.test(above)
  const changes = state.changes({ from: line.from, to: line.to, insert: close ? `${quotes.trimEnd()}\n${quotes}` : quotes })
  return { changes, selection: sdk.state.EditorSelection.single(changes.mapPos(line.to, 1)) }
}
