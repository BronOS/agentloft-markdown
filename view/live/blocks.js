// Whole blocks: code, callouts and the properties at the top of a file. Each is drawn line by line, as a box out of the boxes of its lines,
// and never as one piece in place of them. So a block is as high with the caret in it as without: the lines of its fences are always there,
// and only their characters come and go. In Reading, where nobody sees them, they are thinner. Nothing below a block moves when it is drawn or typed in.

import * as sdk from '/sdk/1/editor.js'
import { view as page } from '/sdk/1/view.js'

const { Decoration, EditorView, WidgetType } = sdk.view
const { syntaxTree } = sdk.language
const { countColumn } = sdk.state

/** @typedef {import('./lines.js').State} State */
/** @typedef {import('./lines.js').Line} Line */
/** @typedef {import('./lines.js').Node} Node */
/** @typedef {import('./lines.js').View} View */
/** @typedef {import('./lines.js').Drawn} Drawn */
/** @typedef {import('./lines.js').Touched} Touched */
/** Reads a line: `readLine` of `lines.js`. @typedef {(state: State, line: Line) => { words: number }} Reads */

/** Blocks that are not prose: their lines are shown as they are written. */
export const RAW = new Set(['FencedCode', 'CodeBlock', 'HTMLBlock', 'CommentBlock', 'ProcessingInstructionBlock', 'Table'])
/** How far the words are from the edge of a box, in pixels, its line included. */
export const PAD = 15

/** The kinds that GitHub has, each with its look in `doc.css`. Any other word is a note with a name of its own, as in the mock-up. */
const KINDS = new Set(['note', 'tip', 'important', 'warning', 'caution'])
const CALLOUT = /^>[ \t]?(\[!(\w+)\](?!\()[+-]?[ \t]*)/

/**
 * A callout: a quote that begins with `[!NOTE]`, and may have a title after it.
 * @typedef {object} Callout
 * @property {string} kind one of `KINDS`
 * @property {string} name what it is called without a title
 * @property {number} mark where `[!NOTE]` begins
 * @property {number} title where the words after it begin
 */
/** @param {State} state @param {Node} quote @returns {Callout | null} */
export function calloutOf({ doc }, quote) {
  const line = doc.lineAt(quote.from)
  const found = CALLOUT.exec(line.text.slice(quote.from - line.from))
  if (found === null) return null
  const [all, mark = '', word = ''] = found
  const kind = word.toLowerCase()
  const title = quote.from + all.length
  return { kind: KINDS.has(kind) ? kind : 'note', name: kind.charAt(0).toUpperCase() + kind.slice(1), mark: title - mark.length, title }
}

/**
 * A line of a block that is shown as it is written.
 * @typedef {object} Raw
 * @property {number} from of the whole block, with what stands before its first line
 * @property {number} to
 * @property {boolean} first the block's first line
 * @property {boolean} last
 * @property {boolean} fence this line is a fence
 * @property {boolean} closed a block of code that nobody closed shows its fence, since all below belongs to it
 * @property {boolean} beside the first line of code, which leaves room for what stands at the box's corner
 * @property {string | null} language null when it is not code
 */
/** @param {State} state @param {Line} line @param {Node} node @returns {Raw} */
export function rawLine({ doc }, line, node) {
  const { from, to, name, firstChild: open, lastChild: end } = node
  const [first, last] = [from >= line.from, to <= line.to]
  const fenced = name === 'FencedCode'
  const closed = !fenced || (end !== null && end.name === 'CodeMark' && end.from > from)
  const fence = fenced && (first || (last && closed))
  const code = fenced || name === 'CodeBlock'
  const info = first && fenced ? open?.nextSibling : null
  return {
    from: first ? line.from : doc.lineAt(from).from, to, first, last, fence, closed,
    beside: code && (fenced ? !fence && doc.lineAt(from).to + 1 === line.from : first),
    language: !code ? null : info?.name === 'CodeInfo' ? doc.sliceString(info.from, info.to).split(/[\s{,]/, 1)[0] ?? '' : '',
  }
}

/**
 * How far `to` is right of `from` in this line: a tab goes on to the next fourth column.
 * @param {Line} line @param {number} from @param {number} to
 */
const columns = ({ text, from: at }, from, to) => Math.max(0, countColumn(text, 4, to - at) - countColumn(text, 4, from - at))

/**
 * The line from `words` on, without the spaces and tabs of its first `room` columns.
 * @param {Line} line @param {number} words @param {number} room
 */
function without(line, words, room) {
  let at = words
  while (at < line.to && columns(line, words, at) < room && /[ \t]/.test(line.text[at - line.from] ?? '')) at++
  // Of a tab that goes on over those columns the rest stays, as spaces.
  return ' '.repeat(Math.max(0, columns(line, words, at) - room)) + line.text.slice(at - line.from)
}

/**
 * The code of a block, without its fences and without what the quotes and lists around it put before each line.
 * @param {State} state @param {Node} block @param {Reads} read
 */
export function codeOf(state, block, read) {
  const { doc } = state
  const out = []
  // Four spaces make a block of code, and as many as stand before a fence are not the code's either.
  const top = doc.lineAt(block.from)
  const room = block.name === 'CodeBlock' ? 4 : columns(top, read(state, top).words, block.from)
  for (let at = top.from; at <= block.to;) {
    const line = doc.lineAt(at)
    if (!rawLine(state, line, block).fence) out.push(without(line, read(state, line).words, room))
    at = line.to + 1
  }
  return out.join('\n')
}

/** The block of code on the line of `pos`. @param {State} state @param {number} pos @returns {Node | null} */
export function codeAt(state, pos) {
  const line = state.doc.lineAt(pos)
  /** @type {Node | null} */
  let found = null
  syntaxTree(state).iterate({
    from: line.from,
    to: line.to,
    enter(n) {
      if (n.name === 'FencedCode' || n.name === 'CodeBlock') found ??= n.node
      return found === null
    },
  })
  return found
}

/** What stands at the corner of a block of code: its language, and Copy. */
export class Corner extends WidgetType {
  /** @param {string} language @param {Reads} read */
  constructor(language, read) {
    super()
    this.language = language
    this.read = read
  }

  /** @param {Corner} other @override */
  eq(other) {
    return this.language === other.language
  }

  /** @param {View} view @override */
  toDOM(view) {
    const [out, name, copy] = [document.createElement('span'), document.createElement('span'), document.createElement('button')]
    out.className = 'md-corner'
    name.textContent = this.language
    copy.type = 'button'
    copy.tabIndex = 0
    copy.className = 'al-ghost al-small'
    copy.textContent = 'Copy'
    // Its word changes when it is done.
    copy.setAttribute('aria-live', 'polite')
    // The keys stay in the text, or in a cell. When they are not in this page they come to it: agentloft takes a click for one in this page only then,
    // and else asks before it copies.
    copy.addEventListener('mousedown', (e) => { if (document.hasFocus()) e.preventDefault() })
    copy.addEventListener('click', () => {
      const block = codeAt(view.state, view.posAtDOM(out))
      if (block === null) return
      const say = (/** @type {string} */ words) => {
        copy.textContent = words
        setTimeout(() => { copy.textContent = 'Copy' }, 1500)
      }
      page.copy(codeOf(view.state, block, this.read)).then(
        () => say('Copied'),
        (/** @type {any} */ e) => e?.code === 'cancelled' || say('Not copied'),
      )
    })
    out.append(name, copy)
    return out
  }
}

/** The corner of the block that this line is in, whose lines are elements beside each other. @param {Element | null} line */
function cornerOf(line) {
  while (line !== null && !line.classList.contains('md-raw-top')) {
    line = line.previousElementSibling
    if (line?.classList.contains('md-raw') === false) return null
  }
  return line?.querySelector(':scope > .md-corner') ?? null
}

/** Copy shows while the mouse is anywhere in its block. */
export const corners = EditorView.domEventHandlers({
  mouseover(e, view) {
    const corner = cornerOf(e.target instanceof Element ? e.target.closest('.md-raw') : null)
    for (const was of view.contentDOM.querySelectorAll('.md-corner[data-over]')) if (was !== corner) was.removeAttribute('data-over')
    corner?.setAttribute('data-over', '')
  },
  mouseleave(_, view) {
    for (const was of view.contentDOM.querySelectorAll('.md-corner[data-over]')) was.removeAttribute('data-over')
  },
})

/** Code that no language has read: it has none, or one that nobody knows, or that is late. @param {State} state @param {Line} line */
export const isPlain = (state, line) => syntaxTree(state).resolveInner(line.to, -1).name === 'CodeText'

const KEY = /^([^\s#:'"-][^:]*):(?=\s|$)/

/**
 * A line of the properties at the top, which end at `end`. They are typed in as they are written.
 * @param {Line} line @param {number} end @param {Touched} touched @returns {Drawn[]}
 */
export function drawProperty(line, end, touched) {
  const edge = line.from === 0 || line.to === end
  const names = ['md-prop', ...(edge ? ['md-fence'] : []), ...(touched(0, end) ? ['md-here'] : [])]
  /** @type {Drawn[]} */
  const out = [Decoration.line({ class: names.join(' ') }).range(line.from)]
  if (edge) out.push(Decoration.mark({ class: 'md-line' }).range(line.from, line.to))
  const key = edge ? null : KEY.exec(line.text)
  if (key !== null) {
    const colon = line.from + key[0].length - 1
    // Around the other: the first of two that begin or end together.
    out.push(Decoration.mark({ class: 'md-key' }).range(line.from, colon + 1))
    out.push(Decoration.mark({ class: 'md-colon' }).range(colon, colon + 1))
  }
  return out
}
