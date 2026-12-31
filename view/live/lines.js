// What a line is, and how it is drawn: headings, lists, boxes, quotes and rules. The marks at its start hang left of its words, out of the
// flow of the text, both when they are seen and when they are not: so the words stand where they stand.

import * as sdk from '/sdk/1/editor.js'
import { draft } from '../properties/draft.js'
import { read } from '../properties/yaml.js'
import { calloutOf, Corner, isPlain, PAD, RAW, rawLine } from './blocks.js'

const { countColumn } = sdk.state
const { Decoration, WidgetType } = sdk.view
const { syntaxTree } = sdk.language

/** @typedef {import('/sdk/1/editor.js').state.EditorState} State */
/** @typedef {import('/sdk/1/editor.js').state.Line} Line */
/** @typedef {import('/sdk/1/editor.js').common.SyntaxNode} Node */
/** @typedef {import('/sdk/1/editor.js').view.EditorView} View */
/** @typedef {import('/sdk/1/editor.js').state.Range<import('/sdk/1/editor.js').view.Decoration>} Drawn */
/** Whether the caret or the selection touches this part of the text. @typedef {(from: number, to: number) => boolean} Touched */

/** How far a list moves its words to the right, in pixels, and a quote. */
const ITEM = 24
const QUOTE = 19

/**
 * A mark at the start of a line. It ends where the words begin that stand `at` pixels from the text's edge.
 * @typedef {object} Mark
 * @property {'quote' | 'item' | 'number' | 'box' | 'heading' | 'space'} kind
 * @property {number} from
 * @property {number} to
 * @property {number} at
 */
/**
 * @typedef {object} Read
 * @property {'text' | 'blank' | 'heading' | 'under' | 'rule' | 'raw'} kind `under` is the line of `===` below a heading
 * @property {number} level of a heading
 * @property {Mark[]} marks
 * @property {number} words where they begin
 * @property {number} indent how far right the words are, in pixels
 * @property {number[]} bars where the lines beside a quote are, in pixels
 * @property {number} box the place of the space or the `x` in `[ ]`, -1 without one
 * @property {boolean} done the words are of a ticked box
 * @property {number} tail where the marks at the end of a heading begin (`## Words ##`), or the line's end
 * @property {number} from the lines whose marks show together: this one, or a heading of several
 * @property {number} to
 * @property {boolean} rtl
 * @property {import('./blocks.js').Raw | null} raw the block that this line is a part of, when its kind is `raw`
 * @property {{ kind: string, first: boolean, last: boolean, at: number } | null} callout the box that this line is in, `at` pixels from the
 *   edge: the outermost one, those in it are quotes
 * @property {import('./blocks.js').Callout | null} title this line begins a callout
 */

/** Words that begin in a script written from right to left. */
const RTL = /^\P{L}*[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u
const LIST = /^(?:[-+*]|(\d{1,9}[.)]))([ \t]+)/
const BOX = /^\[([ xX])\][ \t]+/

/** So many lines the properties may have. A file that begins with a rule is not looked through to its end. */
const MOST = 3000
/** It is asked for each line that is drawn. @type {WeakMap<State['doc'], number>} */
const ends = new WeakMap()

/**
 * The end of the properties at the top of a file (`---`), 0 without them. The parser takes them for a rule and a heading. While the first
 * of them is being named (`properties/draft.js`) there are none yet, whatever dashes come below.
 * @param {State} state
 */
export function propertiesEnd(state) {
  return state.field(draft, false) === 'dash' ? 0 : endOf(state.doc)
}

/** The same, whatever is being named. @param {State['doc']} doc */
export function endOf(doc) {
  let end = ends.get(doc)
  if (end === undefined) ends.set(doc, end = endIn(doc))
  return end
}

/** Where the next line of dashes ends, or 0. @param {State['doc']} doc @param {number} [most] no line after this one is looked at */
export function closingIn(doc, most = doc.lines) {
  for (let n = 2; n <= Math.min(doc.lines, most); n++) {
    const line = doc.line(n)
    if (/^(?:---|\.\.\.)[ \t]*$/.test(line.text)) return line.to
  }
  return 0
}

/** The same for a text that is not in the editor yet. @param {State['doc']} doc */
export function endIn(doc) {
  if (!/^---[ \t]*$/.test(doc.line(1).text) || doc.lines < 3) return 0
  const end = closingIn(doc, MOST)
  if (end === 0 || /\S/.test(doc.line(2).text)) return end
  // A rule and an empty line begin many a text. They are properties when all up to the next rule is, and one of them has a name.
  const { rows, wrong } = read(doc.sliceString(0, end))
  return wrong === null && rows.some((r) => r.name !== '') ? end : 0
}

/**
 * Whether other programs may take the start of this text for properties though it is not drawn as some: too long, not closed yet, or
 * unreadable after an empty line. New ones above it would hide them. A file that only begins with a rule is one of these as well: nobody
 * can say which it is. @param {State['doc']} doc
 */
export const hidesProperties = (doc) => /^---[ \t]*$/.test(doc.line(1).text) && endOf(doc) === 0

/** A list's mark with the room after it: more than four spaces are a block of code in the item. @param {RegExpExecArray} mark */
function lengthOf([all, , gap = '']) {
  return gap.length > 4 ? all.length - gap.length + 1 : all.length
}

/** Where an item's mark is. The parser counts more spaces before it than its list needs as the item's. @param {Node} item */
export const markOf = (item) => item.getChild('ListMark')?.from ?? item.from

/** The column where the words of a list's item begin, on each of its lines. @param {State} state @param {Node} item */
function columnOf(state, item) {
  const at = markOf(item)
  const line = state.doc.lineAt(at)
  const mark = LIST.exec(line.text.slice(at - line.from))
  const long = mark === null ? 0 : lengthOf(mark)
  return countColumn(line.text, 4, at - line.from + long)
}

/**
 * How wide the marks at the start of a line are, at most, in the size of its letters. Where the room beside the words is less, they are
 * made smaller (`doc.css`).
 * @param {string} text
 */
const wide = (text) => [...text].reduce((n, c) => n + (c === '\t' ? .58 : /[\s.]/.test(c) ? .29 : .66), 0).toFixed(2)

/** What a line is. @param {State} state @param {Line} line @returns {Read} */
export function readLine(state, line) {
  const { text } = line
  /** @type {Read} */
  const read = {
    kind: /\S/.test(text) ? 'text' : 'blank', level: 0, marks: [], words: line.from, indent: 0, bars: [], box: -1, done: false,
    tail: line.to, from: line.from, to: line.to, rtl: false, raw: null, callout: null, title: null,
  }
  // The quotes and the items that this line is in, from the outside in, and what it is in there.
  /** @type {Node[]} */
  const inside = []
  /** @type {Node | null} */
  let block = null
  syntaxTree(state).iterate({
    from: line.from,
    to: line.to,
    enter(n) {
      if (n.name === 'Blockquote' || n.name === 'ListItem') inside.push(n.node)
      else if (RAW.has(n.name) || n.name === 'HorizontalRule' || /^(?:ATX|Setext)Heading/.test(n.name)) block = n.node
      else if (n.name === 'Task') read.done = /[xX]/.test(state.sliceDoc(n.from + 1, n.from + 2))
      else return true
      return block === null
    },
  })
  const of = /** @type {Node | null} */ (block)
  const raw = of !== null && RAW.has(of.name)
  if (read.kind === 'blank' && !raw) return read

  let at = 0
  const space = () => /** @type {RegExpExecArray} */ (/^[ \t]*/.exec(text.slice(at)))[0].length
  for (const n of inside) {
    const start = at
    if (n.name === 'Blockquote') {
      const callout = calloutOf(state, n)
      const box = callout !== null && read.callout === null
      if (callout !== null && n.from >= line.from) read.title = callout
      if (callout !== null && box) read.callout = { kind: callout.kind, first: n.from >= line.from, last: n.to <= line.to, at: read.indent }
      else read.bars.push(read.indent)
      // A line may go on with a quote without its mark.
      if (text[at + space()] === '>') {
        at += space() + 1
        if (/[ \t]/.test(text[at] ?? '')) at++
        read.marks.push({ kind: 'quote', from: line.from + start, to: line.from + at, at: read.indent })
      }
      read.indent += box ? PAD : QUOTE
      continue
    }
    if (n.from < line.from) {
      read.indent += ITEM
      continue
    }
    at = markOf(n) - line.from
    const mark = LIST.exec(text.slice(at))
    // A `-` alone is not a list yet: the word after it may make it one.
    if (mark === null) {
      at = start
      break
    }
    read.indent += ITEM
    at += lengthOf(mark)
    const box = raw ? null : BOX.exec(text.slice(at))
    if (box !== null) {
      read.box = line.from + at + 1
      at += box[0].length
    }
    const kind = box !== null ? 'box' : mark[1] !== undefined ? 'number' : 'item'
    read.marks.push({ kind, from: line.from + start, to: line.from + at, at: read.indent })
  }
  // The room at the start of a line that goes on with an item. Of a block of code only the item's part of it.
  const item = inside.findLast((n) => n.name === 'ListItem' && n.from < line.from)
  if (inside.length > 0 && space() > 0) {
    const start = at
    const end = at + space()
    const upTo = raw ? (item === undefined ? 0 : columnOf(state, item)) : Infinity
    while (at < end && countColumn(text, 4, at + 1) <= upTo) at++
    if (at > start) read.marks.push({ kind: 'space', from: line.from + start, to: line.from + at, at: read.indent })
  }
  if (of !== null) asBlock(state, line, of, read, at)
  const last = read.marks.at(-1)
  if (last !== undefined) read.words = last.to
  if (read.kind !== 'raw') read.rtl = RTL.test(state.sliceDoc(read.title?.title ?? read.words, line.to))
  return read
}

/**
 * A line of a heading, a rule or a raw block.
 * @param {State} state @param {Line} line @param {Node} block @param {Read} read @param {number} at
 */
function asBlock(state, line, block, read, at) {
  const { text } = line
  if (RAW.has(block.name)) {
    read.kind = 'raw'
    read.raw = rawLine(state, line, block)
  }
  else if (block.name === 'HorizontalRule') read.kind = 'rule'
  else if (block.name.startsWith('ATX')) {
    const mark = /^[ \t]*(#{1,6})[ \t]+/.exec(text.slice(at))
    // `##` alone is no heading yet.
    if (mark === null) return
    read.kind = 'heading'
    read.level = /** @type {string} */ (mark[1]).length
    const to = line.from + at + mark[0].length
    read.marks.push({ kind: 'heading', from: line.from + at, to, at: read.indent })
    const end = block.lastChild
    if (end !== null && end.name === 'HeaderMark' && end.from > to) {
      read.tail = to + state.sliceDoc(to, end.from).trimEnd().length
    }
  } else {
    const mark = block.lastChild
    // One `-` below a line is mostly the list that somebody begins to write.
    if (mark === null || mark.to - mark.from < 3) return
    read.level = block.name.endsWith('1') ? 1 : 2
    read.kind = mark.from >= line.from && mark.from <= line.to ? 'under' : 'heading'
    read.from = Math.min(block.from, read.from)
    read.to = Math.max(block.to, read.to)
  }
}

/**
 * The change that ticks the box of the line at `pos`, or takes the tick away; null when there is none.
 * @param {State} state @param {number} pos
 */
export function tickAt(state, pos) {
  const { box } = readLine(state, state.doc.lineAt(pos))
  return box < 0 ? null : { from: box, to: box + 1, insert: isTicked(state, box) ? ' ' : 'x' }
}
/** @param {State} state @param {number} box */
export const isTicked = (state, box) => state.sliceDoc(box, box + 1) !== ' '

/** The box of a task whose `- [ ]` is not shown. */
class Box extends WidgetType {
  /**
   * @param {boolean} ticked @param {string} words @param {number} at
   * @param {((view: View, pos: number) => void) | null} tick null: nobody can tick it
   */
  constructor(ticked, words, at, tick) {
    super()
    this.is = { ticked, words, at, locked: tick === null }
    this.tick = tick
  }

  /** @param {Box} other @override */
  eq(other) {
    const [a, b] = [this.is, other.is]
    return a.ticked === b.ticked && a.words === b.words && a.at === b.at && a.locked === b.locked
  }

  /** @param {View} view @override */
  toDOM(view) {
    const [out, box] = [document.createElement('span'), document.createElement('input')]
    out.className = 'md-hang md-box'
    box.type = 'checkbox'
    // Safari goes by Tab only to what says so itself.
    box.tabIndex = 0
    // The keys stay in the text; who comes with Tab ticks with Space.
    box.addEventListener('mousedown', (e) => e.preventDefault())
    box.addEventListener('change', () => this.tick?.(view, view.posAtDOM(out)))
    out.append(box)
    this.updateDOM(out)
    return out
  }

  /** The same element stays, so the keys stay on a box that was ticked with them. @param {HTMLElement} out @override */
  updateDOM(out) {
    const box = /** @type {HTMLInputElement} */ (out.firstChild)
    out.style.setProperty('--at', `${this.is.at}px`)
    box.checked = this.is.ticked
    box.disabled = this.is.locked
    box.setAttribute('aria-label', this.is.words || 'To do')
    return true
  }
}

/**
 * One line as it is drawn.
 * @param {State} state @param {Line} line @param {Touched} touched @param {((view: View, pos: number) => void) | null} tick
 * @returns {Drawn[]}
 */
export function drawLine(state, line, touched, tick) {
  const read = readLine(state, line)
  const on = touched(read.from, read.to)
  const { kind, indent, raw, callout, title } = read
  /** @type {Drawn[]} */
  const out = []
  const names = [`md-${kind}`]
  if (kind === 'heading') names.push(`md-h${Math.min(read.level, 4)}`)
  if (read.bars.length > 0) names.push('md-quote')
  if (read.done && kind === 'text') names.push('md-done')
  if (raw !== null) {
    names.push(...['fence', 'beside'].filter((is) => raw[/** @type {'fence'} */ (is)]).map((is) => `md-${is}`))
    if (raw.first) names.push('md-raw-top')
    if (raw.last) names.push('md-raw-end')
    if (isPlain(state, line)) names.push('md-plain')
  }
  if (callout !== null) {
    names.push('md-callout', `md-${callout.kind}`)
    if (callout.first) names.push('md-callout-top')
    if (callout.last) names.push('md-callout-end')
  }
  // The fences of a block show with the caret anywhere in it.
  if (raw === null ? on : touched(raw.from, raw.to) || !raw.closed) names.push('md-here')
  const side = read.rtl ? 'right' : 'left'
  const [first] = read.marks
  const style = [
    indent > 0 || raw !== null ? `--in: ${indent + (raw === null ? 0 : PAD)}px` : '',
    callout !== null && callout.at > 0 ? `--callout: ${callout.at}px` : '',
    raw !== null && indent > 0 ? `--raw: ${indent}px` : '',
    on && kind === 'heading' && first !== undefined ? `--marks: ${wide(state.sliceDoc(first.from, read.words))}` : '',
    read.bars.length > 0 ? `--bars: ${read.bars.map(() => 'var(--bar)').join(', ')}` : '',
    read.bars.length > 0 ? `--bars-at: ${read.bars.map((x) => `${side} calc(var(--before) + ${x}px) top 0`).join(', ')}` : '',
  ].filter(Boolean).join('; ')
  out.push(Decoration.line({
    class: names.join(' '),
    attributes: { ...(style ? { style } : {}), ...(read.rtl ? { dir: 'rtl' } : {}) },
  }).range(line.from))

  /** @param {number} from @param {number} to @param {number} at @param {string} name */
  const hang = (from, to, at, name) => {
    const style = `--at: ${at}px; --wide-as: ${wide(state.sliceDoc(from, to))}`
    out.push(Decoration.mark({ class: `md-hang ${name}`, attributes: { style } }).range(from, to))
  }
  if (on && first !== undefined && read.marks.at(-1)?.kind === 'heading') {
    // `> ## ` and `- ## ` hang in one piece: a heading's mark has no room of its own in there.
    hang(first.from, read.words, first.at, first.kind === 'quote' || first.kind === 'heading' ? 'md-seen' : 'md-item md-seen')
  } else {
    for (const m of read.marks) {
      if (on) {
        const item = m.kind === 'item' || m.kind === 'number' || m.kind === 'box'
        hang(m.from, m.to, m.at, `${item ? 'md-item ' : ''}${m.kind === 'box' && tick !== null ? 'md-tick ' : ''}md-seen`)
      } else if (m.kind === 'box') {
        const words = state.sliceDoc(m.to, line.to)
        out.push(Decoration.replace({ widget: new Box(isTicked(state, read.box), words, m.at, tick) }).range(m.from, m.to))
      } else hang(m.from, m.to, m.at, m.kind === 'number' ? 'md-item md-seen' : m.kind === 'item' ? 'md-item md-dot' : '')
    }
  }
  if (title !== null) {
    if (on) out.push(Decoration.mark({ class: 'md-mark' }).range(title.mark, title.title))
    else {
      const named = title.title < line.to ? {} : { 'data-name': title.name }
      const names = title.title < line.to ? 'md-off' : 'md-off md-named'
      out.push(Decoration.mark({ class: names, attributes: named }).range(title.mark, title.title))
    }
    if (title.title < line.to) out.push(Decoration.mark({ class: `md-title md-${title.kind}` }).range(title.title, line.to))
  }
  if (raw?.first && raw.language !== null) {
    out.push(Decoration.widget({ widget: new Corner(raw.language, readLine), side: -1 }).range(line.from))
  }
  if (read.tail < line.to) out.push(Decoration.mark({ class: on ? 'md-tail' : 'md-off' }).range(read.tail, line.to))
  if ((kind === 'rule' || kind === 'under' || raw?.fence) && read.words < line.to) {
    out.push(Decoration.mark({ class: 'md-line' }).range(read.words, line.to))
  }
  return out
}
