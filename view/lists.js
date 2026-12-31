// Items of lists that go in and out, and lists that end, as plain functions. The language of the SDK's editor goes on with a list at Enter
// and numbers it; what is here it does another way. An item goes with all that is in it, so its lines keep their places below it.

import * as sdk from '/sdk/1/editor.js'
import { markOf } from './live/lines.js'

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

/** @param {State} state @param {number} to */
const treeOf = (state, to) => ensureSyntaxTree(state, to, PARSE_MS) ?? syntaxTree(state)

/** The item that begins on a line, the innermost one. @param {State} state @param {number} n the line's number @returns {Node | null} */
function itemOn(state, n) {
  const { from, to } = state.doc.line(n)
  /** @type {Node | null} */
  let found = null
  treeOf(state, to).iterate({ from, to, enter: (x) => { if (x.name === 'ListItem' && x.from >= from && x.from <= to) found = x.node } })
  return found
}

/** What is known of an item from its first line. @param {State} state @param {Node} item */
function read({ doc }, item) {
  const from = markOf(item)
  const line = doc.lineAt(from)
  const at = from - line.from
  const [, mark = '', gap = ''] = MARK.exec(line.text.slice(at)) ?? []
  const column = countColumn(line.text, 4, at)
  // More than four spaces after the mark are a block of code in it.
  const words = column + mark.length + (gap.length > 4 ? 1 : Math.max(1, gap.length))
  return { line, from, mark, column, words, lead: line.text.slice(0, at), number: /^\d/.test(mark) ? parseInt(mark, 10) : -1 }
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

/** @typedef {ReturnType<typeof read>} Read */
/** Lists that say `1.` for each item are meant so. @param {readonly Read[]} items */
const isOnes = ([one, two]) => one !== undefined && two !== undefined && one.number >= 0 && one.number === two.number

/**
 * An item with all that is in it goes so many columns to the right.
 * @param {State} state @param {Node} item @param {Read} is @param {number} by
 */
function whole(state, item, is, by) {
  const quotes = is.lead.split('>').length - 1
  const out = shift(state, is.line, quotes, by, 0)
  const last = state.doc.lineAt(item.to).number
  for (let n = is.line.number + 1; n <= last; n++) out.push(...shift(state, state.doc.line(n), quotes, by, is.words))
  return out
}

/**
 * Items beside each other go a level in, below the one before them, or out, behind the one that they are in. They become items of the list
 * that they come to. Null when they cannot.
 * @param {State} state @param {Node[]} items @param {boolean} out @returns {Change[] | null}
 */
function moveAll(state, items, out) {
  const [first] = items
  const holds = first === undefined ? null : out ? first.parent?.parent ?? null : before(first)
  if (first === undefined || holds?.name !== 'ListItem') return null
  const [is, next] = [read(state, first), read(state, holds)]
  if (/[^\s>]/.test(is.lead + next.lead)) return null
  const there = itemsOf(out ? holds.parent : listIn(holds)).map((x) => read(state, x))
  const like = out ? next : there.at(-1)
  let column = out ? next.column : there[0]?.column ?? next.words
  // As deep as a tab goes, in a file that is indented with them.
  if (!out && like === undefined && !is.lead.includes('>') && state.facet(indentUnit) === '\t') column = Math.ceil(column / 4) * 4
  const siblings = itemsOf(first.parent)
  const ones = isOnes(there.length > 1 ? there : siblings.slice(0, 2).map((x) => read(state, x)))
  const { mark, number } = like ?? is
  /** @type {Change[]} */
  const changes = []
  let words = column
  for (const [n, item] of items.entries()) {
    const it = read(state, item)
    const start = like === undefined ? 1 : ones ? number : number + 1
    const now = number < 0 ? mark : `${ones ? start : start + n}${mark.at(-1)}`
    const by = column + now.length - it.column - it.mark.length
    const [own, rest] = [shift(state, it.line, it.lead.split('>').length - 1, column - it.column, 0), whole(state, item, it, by)]
    changes.push(...own, ...rest.filter((c) => c.from > it.line.to))
    if (now !== it.mark) changes.push({ from: it.from, to: it.from + it.mark.length, insert: now })
    words = it.words + by
  }
  if (!out) return changes
  // The items after them in the list that they leave are in the last of them now, and have to stand below its words.
  const last = /** @type {Node} */ (items.at(-1))
  const inner = itemsOf(listIn(last)).map((x) => read(state, x))
  const below = inner[0] && inner[0].column + words - read(state, last).words
  // So is what else stands below them in the item that they leave: a paragraph, code, a table.
  const list = /** @type {Node} */ (first.parent)
  const quotes = is.lead.split('>').length - 1
  for (let n = state.doc.lineAt(list.to).number + 1; n <= state.doc.lineAt(holds.to).number; n++) {
    changes.push(...shift(state, state.doc.line(n), quotes, words - next.words, next.words))
  }
  // Below words only a list that begins with 1 is one.
  let [start, was] = [(inner.at(-1)?.number ?? -1) < 0 ? 1 : 0, 0]
  for (const item of siblings.filter((x) => x.from > last.from)) {
    const it = read(state, item)
    const to = below ?? (it.column >= words && it.column < words + 4 ? it.column : words)
    changes.push(...whole(state, item, it, to - it.column))
    if (it.number < 0 || start === 0 || (start > 1 && it.number !== was + 1)) start = 0
    else {
      changes.push({ from: it.from, to: it.from + it.mark.length, insert: `${start++}${it.mark.at(-1)}` })
      was = it.number
    }
  }
  return changes
}

/**
 * What is known of the numbers of a list before some of its items go or come: the line of the one before each, and whether its number was
 * the next one.
 * @typedef {Map<number, { after: number, follows: boolean }>} Order
 */
/** @param {State} state @param {Node | null} list @param {Order} order */
function noteOrder(state, list, order) {
  /** @type {Read | undefined} */
  let last
  for (const x of itemsOf(list).map((item) => read(state, item))) {
    const follows = last !== undefined && last.number >= 0 && x.number === last.number + 1
    order.set(x.line.number, { after: last?.line.number ?? 0, follows })
    last = x
  }
}

/**
 * The numbers after items went in or out: what followed on the number before it does so again, and the first one that did not ends that,
 * since the person has numbers of their own from there.
 * @param {State} state @param {Set<number>} moved the lines of the items that went, which have their numbers @param {Order} order
 * @returns {Change[]}
 */
function numbered(state, moved, order) {
  const { doc } = state
  /** @type {Change[]} */
  const out = []
  const lines = [...order.keys()]
  const to = doc.line(Math.max(...lines)).to
  treeOf(state, to).iterate({
    from: doc.line(Math.min(...lines)).from,
    to,
    enter(n) {
      if (n.name !== 'OrderedList') return
      let [last, on, above] = [0, false, 0]
      for (const item of itemsOf(n.node)) {
        const { line, from, mark, number, words, lead } = read(state, item)
        const was = order.get(line.number)
        const mine = moved.has(line.number)
        on ||= mine || (was !== undefined && was.after !== above)
        above = line.number
        if (!mine && on) {
          if (was?.follows !== true) return
          const text = `${last + 1}${mark.at(-1)}`
          if (text !== mark) out.push({ from, to: from + mark.length, insert: text })
          // A longer number moves the words, and what is below them goes along to stay in the item.
          const by = text.length - mark.length
          const quotes = lead.split('>').length - 1
          const end = doc.lineAt(item.to).number
          for (let k = line.number + 1; by > 0 && k <= end; k++) out.push(...shift(state, doc.line(k), quotes, by, words))
          last++
        } else last = number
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
  /** The lines of items beside each other, that go together. @type {number[][]} */
  const runs = []
  let [done, found] = [0, false]
  /** @type {Node | null} */
  let last = null
  for (const { from, to, empty } of state.selection.ranges) {
    const end = doc.lineAt(to)
    // Of a line at whose start the selection ends nothing is selected.
    const most = !empty && end.from === to ? end.number - 1 : end.number
    for (let n = Math.max(done + 1, doc.lineAt(from).number); n <= most; n++) {
      const item = itemOn(state, n)
      if (item === null) continue
      found = true
      const beside = last !== null && before(item)?.from === last.from
      if (beside) runs.at(-1)?.push(n)
      else runs.push([n])
      // What is in an item goes with it.
      n = done = doc.lineAt(item.to).number
      last = item
    }
  }
  if (!found) return null
  let [now, all] = [state, state.changes([])]
  for (let run of runs) {
    // The first item of a list has none to go into.
    const [top] = run
    if (!out && top !== undefined && before(/** @type {Node} */ (itemOn(now, top))) === null) run = run.slice(1)
    const items = run.flatMap((n) => itemOn(now, n) ?? [])
    const [first] = items
    const changes = moveAll(now, items, out)
    if (first === undefined || changes === null) continue
    /** @type {Order} */
    const order = new Map()
    noteOrder(now, first.parent, order)
    noteOrder(now, out ? first.parent?.parent?.parent ?? null : listIn(before(first)), order)
    for (const again of [false, true]) {
      const step = now.changes(again ? numbered(now, new Set(run), order) : changes)
      now = now.update({ changes: step, filter: false }).state
      all = all.compose(step)
    }
  }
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
  if (item === null) return null
  const { lead, from } = read(state, item)
  if (main.head < from + 1 || !/^(?:[-+*]|\d{1,9}[.)])[ \t]*(?:\[[ xX]\][ \t]*)?$/.test(line.text.slice(from - line.from))) return null
  // With something in it, or beside its own parent's mark, it is not empty.
  if (/\S/.test(doc.sliceString(line.to, item.to)) || /[^\s>]/.test(lead)) return null
  if (item.parent?.parent?.name === 'ListItem') return moveItems(state, true)
  const quotes = /** @type {RegExpExecArray} */ (QUOTES.exec(lead))[0]
  const above = line.number > 1 ? doc.line(line.number - 1).text : ''
  const close = before(item) !== null && /[^\s>]/.test(above)
  const changes = state.changes({ from: line.from, to: line.to, insert: close ? `${quotes.trimEnd()}\n${quotes}` : quotes })
  return { changes, selection: sdk.state.EditorSelection.single(changes.mapPos(line.to, 1)) }
}
