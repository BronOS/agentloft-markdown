// Bold, italic, strikethrough, code and links on what is selected, as plain functions: a text in, changes out. A selection is taken
// apart into the words of its lines, each of which gets marks of its own: marks hold no further than their paragraph, and what begins a
// line (a list's `-`, a `>`) stays before them. What is formatted already goes into the new piece, so no marks stand in marks of their
// kind. What comes of it is asked of the parser before it is done: each letter has to be there, in the looks that were asked for, and
// where no marks can do that nothing changes. `press` does it in an editor. What one press did the same press takes back, byte for byte.

import * as sdk from '/sdk/1/editor.js'
import { RAW } from './live/blocks.js'
import { propertiesEnd, readLine } from './live/lines.js'
import { parsedTo, tableAt } from './tables/edits.js'
import { canType } from './tables/found.js'

const { Annotation, EditorSelection, StateField } = sdk.state
const { forceParsing, syntaxTree } = sdk.language
const { isolateHistory } = sdk.commands

/** @typedef {import('./live/lines.js').State} State */
/** @typedef {import('./live/lines.js').View} View */
/** @typedef {import('./live/lines.js').Line} Line */
/** @typedef {import('./live/lines.js').Node} Node */
/** @typedef {import('./tables/edits.js').Change} Change */
/** @typedef {import('/sdk/1/editor.js').state.EditorSelection} Selection */
/** @typedef {'bold' | 'italic' | 'struck' | 'code'} Kind */
/** @typedef {{ from: number, to: number }} Part */
/** @typedef {{ changes: Change[], selection: Selection }} Done */

/** @type {Record<Kind, { node: string, mark: string }>} */
const KINDS = {
  bold: { node: 'StrongEmphasis', mark: '**' },
  italic: { node: 'Emphasis', mark: '*' },
  struck: { node: 'Strikethrough', mark: '~~' },
  code: { node: 'InlineCode', mark: '`' },
}
/** What stands for an address until one writes it, and for words where none are selected. */
const [ADDRESS, WORDS] = ['address', 'words']

// ── What is there ──

/**
 * A piece inside a line: its content is from `a` to `b`, between its marks. Of one that is only whole, a picture for one, both are -1.
 * @typedef {{ name: string, from: number, to: number, a: number, b: number, node: Node }} Piece
 */
const AROUND = new Set(['StrongEmphasis', 'Emphasis', 'Strikethrough', 'InlineCode', 'Subscript', 'Superscript'])
const WHOLE = new Set(['URL', 'Autolink', 'Image', 'Escape', 'Entity', 'HTMLTag', 'Comment', 'ProcessingInstruction', 'Emoji'])

/** The pieces that touch this part, the outer ones first. @param {State} state @param {number} from @param {number} to */
function piecesOf(state, from, to) {
  /** @type {Piece[]} */
  const out = []
  syntaxTree(state).iterate({
    from,
    to,
    enter(n) {
      const { name } = n
      if (WHOLE.has(name)) {
        out.push({ name, from: n.from, to: n.to, a: -1, b: -1, node: n.node })
        return false
      }
      if (name !== 'Link' && !AROUND.has(name)) return true
      const { node } = n
      const [open, close] = name === 'Link' ? node.getChildren('LinkMark') : [node.firstChild, node.lastChild]
      if (!open || !close || open.to > close.from) return true
      let [a, b] = [open.to, close.from]
      // A space at both ends keeps a backtick from the marks, and is a part of them.
      if (name === 'InlineCode' && /^ .*[^ ].* $/s.test(state.sliceDoc(a, b))) [a, b] = [a + 1, b - 1]
      out.push({ name, from: n.from, to: n.to, a, b, node })
      return true
    },
  })
  return out
}

/** Whether a `\` right before `pos` takes the meaning of what comes there. @param {State} state @param {number} pos */
function escaped({ doc }, pos) {
  const line = doc.lineAt(pos)
  return (/\\*$/.exec(line.text.slice(0, pos - line.from))?.[0].length ?? 0) % 2 === 1
}

/** The rows of the tables that were asked for, by where their lines start: a table is read once and not for each of its rows. */
/** @type {WeakMap<import('/sdk/1/editor.js').common.Tree, Map<number, import('./tables/edits.js').Row | null>>} */
const rowsOf = new WeakMap()
/** @param {State} state @param {number} start */
function rowOn(state, start) {
  const tree = syntaxTree(state)
  /** @type {Map<number, import('./tables/edits.js').Row | null>} */
  const known = rowsOf.get(tree) ?? new Map()
  rowsOf.set(tree, known)
  if (!known.has(start)) {
    const table = tableAt(state, start)
    for (const row of table === null ? [] : [table.rule, ...table.rows]) known.set(row.start, row === table?.rule ? null : row)
  }
  return known.get(start) ?? null
}

/** An item or a heading that has no words yet, only its mark and the space that makes it one. */
const BEGUN = /^[\s>]*(?:(?:[-+*]|#{1,6})[ \t])+(?=[ \t]*$)/

/**
 * The parts of a line that have words to format: none in code, a rule or the properties. Of a table's row its cells.
 * @param {State} state @param {Line} line @returns {Part[]}
 */
function proseOf(state, line) {
  if (line.from < propertiesEnd(state)) return []
  const read = readLine(state, line)
  if (read.kind === 'raw') return rowOn(state, line.from)?.cells.map(({ start, end }) => ({ from: start, to: end })) ?? []
  // Signs alone are a list, a rule or a heading to be, whatever the parser takes them for now.
  if (/^[-+*=_~`#>\s]*$/.test(line.text) && /[-+*=_~`#]/.test(line.text)) {
    const begun = read.kind === 'rule' ? null : BEGUN.exec(line.text)
    return begun === null ? [] : [{ from: line.from + begun[0].length, to: line.to }]
  }
  if (read.kind === 'blank') return [{ from: line.from + (/^[\s>]*/.exec(line.text)?.[0].length ?? 0), to: line.to }]
  if (read.kind !== 'text' && read.kind !== 'heading') return []
  let names = false
  syntaxTree(state).iterate({ from: line.from, to: line.to, enter: (n) => { names ||= n.name === 'LinkReference' } })
  return names ? [] : [{ from: Math.max(read.words, read.title?.title ?? 0), to: read.tail }]
}

/**
 * The words between `from` and `to`, line by line, without the spaces at their ends.
 * @param {State} state @param {number} from @param {number} to @returns {Part[]}
 */
export function wordsIn(state, from, to) {
  const { doc } = state
  /** @type {Part[]} */
  const out = []
  for (let at = doc.lineAt(from).from; at <= to;) {
    const line = doc.lineAt(at)
    for (const part of proseOf(state, line)) {
      let [a, b] = [Math.max(from, part.from), Math.min(to, part.to)]
      while (a < b && /\s/.test(doc.sliceString(a, a + 1))) a++
      while (a < b && /\s/.test(doc.sliceString(b - 1, b))) b--
      // A `\` takes the meaning of the mark after it: one at the start comes along, and one at the end, which breaks the line, does not.
      if (a < b && a > part.from && escaped(state, a)) a--
      if (a < b && escaped(state, b)) b--
      if (a < b) out.push({ from: a, to: b })
    }
    at = line.to + 1
  }
  return out
}

/**
 * As far as it must go to cut no piece in two; those of `kind` may be cut.
 * @param {Piece[]} pieces @param {Part} part @param {string} kind
 */
function wholly(pieces, { from, to }, kind) {
  for (let more = true; more;) {
    more = false
    for (const p of pieces) {
      if (p.name === kind || p.to <= from || p.from >= to || (from <= p.from && to >= p.to)) continue
      // In code no mark means anything.
      if (p.a >= 0 && p.name !== 'InlineCode' && from >= p.a && to <= p.b) continue
      ;[from, to] = [Math.min(from, p.from), Math.max(to, p.to)]
      more = true
    }
  }
  return { from, to }
}

/**
 * Of the words of this part, whether all are in pieces of `kind`; null when it has none, but only marks.
 * @param {State} state @param {Piece[]} pieces @param {Part} part @param {string} kind
 */
function isIn(state, pieces, { from, to }, kind) {
  /** 1: a mark, 2: in such a piece. */
  const what = new Uint8Array(to - from)
  /** @param {number} a @param {number} b @param {number} as */
  const fill = (a, b, as) => {
    for (let i = Math.max(a, from); i < Math.min(b, to); i++) what[i - from] = /** @type {number} */ (what[i - from]) | as
  }
  for (const p of pieces) {
    if (p.name === kind) fill(p.from, p.to, 2)
    if (p.a >= 0) {
      fill(p.from, p.a, 1)
      fill(p.b, p.to, 1)
    }
  }
  const text = state.sliceDoc(from, to)
  const words = [...what.keys()].filter((i) => /\S/.test(text[i] ?? '') && what[i] !== 1 && what[i] !== 3)
  return words.length === 0 ? null : words.every((i) => what[i] === 2)
}

// ── What changes ──

/** Marks that go and marks that come, as changes: what goes and comes again at the same place stays. */
class Marks {
  /** @type {Map<number, number>} */
  gone = new Map()
  /** @type {{ at: number, text: string }[]} */
  put = []

  /** @param {Piece} p */
  drop(p) {
    this.gone.set(p.from, p.a)
    this.gone.set(p.b, p.to)
  }

  /** @param {number} at @param {string} text */
  add(at, text) {
    this.put.push({ at, text })
  }

  /** @param {State} state @returns {Change[]} */
  changes(state) {
    let left = this.put
    /** @type {Change[]} */
    const out = []
    for (const [from, to] of [...this.gone].toSorted(([x], [y]) => x - y)) {
      const here = left.filter((p) => p.at === from || p.at === to)
      left = left.filter((p) => !here.includes(p))
      const insert = here.toSorted((x, y) => x.at - y.at).map((p) => p.text).join('')
      if (insert !== state.sliceDoc(from, to)) out.push({ from, to, insert })
    }
    out.push(...left.map(({ at, text }) => ({ from: at, to: at, insert: text })))
    return out.toSorted((x, y) => x.from - y.from)
  }
}

/** `_` marks nothing inside a word. @param {State} state @param {string} mark @param {number} from @param {number} to */
function fitting(state, mark, from, to) {
  const beside = state.sliceDoc(Math.max(0, from - 1), from) + state.sliceDoc(to, to + 1)
  return mark.startsWith('_') && /[\p{L}\p{N}_]/u.test(beside) ? '*'.repeat(mark.length) : mark
}

/** Marks for code that may have backticks in it. @param {string} text @returns {[string, string]} */
function fences(text) {
  const fence = '`'.repeat(Math.max(0, ...(text.match(/`+/g) ?? []).map((s) => s.length)) + 1)
  const room = /^`|`$/.test(text) ? ' ' : ''
  return [fence + room, room + fence]
}

/**
 * Every part gets marks, with the pieces of the same kind that it touches in one with it.
 * @param {State} state @param {Part[]} parts @param {Kind} kind @param {string} mark
 */
function putOn(state, parts, kind, mark) {
  const { node } = KINDS[kind]
  const marks = new Marks()
  /** @type {Part[]} */
  const all = []
  for (let part of parts) {
    const pieces = piecesOf(state, state.doc.lineAt(part.from).from, state.doc.lineAt(part.to).to)
    if (isIn(state, pieces, part, node)) continue
    for (let more = true; more;) {
      more = false
      for (const p of pieces) {
        if (p.name !== node || (p.from >= part.from && p.to <= part.to)) continue
        const gap = p.to < part.from ? state.sliceDoc(p.to, part.from) : p.from > part.to ? state.sliceDoc(part.to, p.from) : ''
        // `**one** two` becomes one piece. Code does not: two pieces of it beside each other are two names.
        if (kind === 'code' ? gap !== '' || p.to < part.from || p.from > part.to : !/^[ \t]*$/.test(gap)) continue
        part = { from: Math.min(part.from, p.from), to: Math.max(part.to, p.to) }
        more = true
      }
    }
    const last = all.at(-1)
    if (last !== undefined && last.to >= part.from) last.to = Math.max(last.to, part.to)
    else all.push(part)
  }
  for (const { from, to } of all) {
    const inside = piecesOf(state, from, to).filter((p) => p.name === node && p.from >= from && p.to <= to)
    for (const p of inside) marks.drop(p)
    let open = fitting(state, mark, from, to)
    let close = open
    if (kind === 'code') {
      let text = state.sliceDoc(from, to)
      for (const p of inside.toReversed()) {
        text = text.slice(0, p.from - from) + text.slice(p.a - from, p.b - from) + text.slice(p.to - from)
      }
      ;[open, close] = fences(text)
    }
    marks.add(from, open)
    marks.add(to, close)
  }
  return marks.changes(state)
}

/**
 * No part is in a piece of this kind any more; what else was in one stays in one.
 * @param {State} state @param {Part[]} parts @param {Kind} kind
 */
function takeOff(state, parts, kind) {
  const { node } = KINDS[kind]
  const marks = new Marks()
  const pieces = piecesOf(state, Math.min(...parts.map((p) => p.from)), Math.max(...parts.map((p) => p.to)))
  const mine = pieces.filter((p) => p.name === node && parts.some((s) => p.from < s.to && p.to > s.from))
  for (const p of mine) marks.drop(p)
  for (const p of mine.filter((x) => !mine.some((q) => q !== x && q.from <= x.from && q.to >= x.to))) {
    const holes = parts.filter((s) => p.from < s.to && p.to > s.from).map((s) => {
      // Of what is in the piece and has the part in it, a link for one, all.
      const around = pieces.filter((n) => n.name !== node && n.from >= p.a && n.to <= p.b && n.from <= s.from && n.to >= s.to)
      return around.reduce((h, n) => ({ from: Math.min(h.from, n.from), to: Math.max(h.to, n.to) }), s)
    })
    /** @type {Part[]} */
    const rest = []
    let at = p.a
    for (const h of [...holes, { from: p.b, to: p.b }]) {
      let [a, b] = [at, Math.min(h.from, p.b)]
      const skip = (/** @type {number} */ x) => /[\s>]/.test(state.sliceDoc(x, x + 1))
      while (a < b && skip(a)) a++
      while (b > a && skip(b - 1)) b--
      if (a < b) rest.push({ from: a, to: b })
      at = Math.max(at, h.to)
    }
    let [open, close] = [state.sliceDoc(p.from, p.a), state.sliceDoc(p.b, p.to)]
    for (const { from: a, to: b } of rest) open = fitting(state, open, a === p.a ? p.from : a, b === p.b ? p.to : b)
    if (open.startsWith('*')) close = open
    for (const { from: a, to: b } of rest) {
      marks.add(a, open)
      marks.add(b, close)
    }
  }
  return marks.changes(state)
}

// ── What comes of it ──

/** What a letter can be in, each a bit: looks, and blocks that a mark at the start of a line could begin or end. */
const IN = ['StrongEmphasis', 'Emphasis', 'Strikethrough', 'InlineCode', 'Link', 'Subscript', 'Superscript', 'Image', 'URL', 'Autolink',
  'HTMLTag', 'FencedCode', 'CodeBlock', 'HTMLBlock', 'CommentBlock', 'HorizontalRule', 'ATXHeading', 'SetextHeading', 'BulletList',
  'OrderedList', 'ListItem', 'ListMark', 'Blockquote', 'QuoteMark', 'Table']
const bitOf = (/** @type {string} */ name) => {
  const at = IN.indexOf(name.replace(/\d$/, ''))
  return at < 0 ? 0 : 1 << at
}
/** Of these blocks each is read by itself: a mark in it pairs with none outside. */
const PARAGRAPH = /^(?:Paragraph|(?:ATX|Setext)Heading\d|Table)$/

/** The lines that these parts are in, with all of their paragraphs. @param {State} state @param {Part[]} parts @returns {Part} */
function linesOf(state, parts) {
  let [from, to] = [Math.min(...parts.map((p) => p.from)), Math.max(...parts.map((p) => p.to))]
  for (const [pos, side] of /** @type {[number, 1 | -1][]} */ ([[from, 1], [to, -1]])) {
    for (let n = /** @type {Node | null} */ (syntaxTree(state).resolveInner(pos, side)); n !== null; n = n.parent) {
      if (PARAGRAPH.test(n.name)) [from, to] = [Math.min(from, n.from), Math.max(to, n.to)]
    }
  }
  return { from: state.doc.lineAt(from).from, to: state.doc.lineAt(to).to }
}

/**
 * Each letter that one reads, with its place and what it is in; marks are none, nor are spaces.
 * @param {State} state @param {Part} lines @returns {{ sign: string, at: number, is: number }[]}
 */
function lettersOf(state, { from, to }) {
  const [is, mark] = [new Uint32Array(to - from), new Uint8Array(to - from)]
  syntaxTree(state).iterate({
    from,
    to,
    enter({ name, from: a, to: b }) {
      const bit = bitOf(name)
      if (bit !== 0) for (let i = Math.max(a, from); i < Math.min(b, to); i++) is[i - from] = /** @type {number} */ (is[i - from]) | bit
    },
  })
  for (const p of piecesOf(state, from, to)) {
    if (p.a < 0 || p.name === 'Link') continue
    mark.fill(1, Math.max(0, p.from - from), Math.max(0, p.a - from)).fill(1, Math.max(0, p.b - from), Math.max(0, p.to - from))
  }
  const text = state.sliceDoc(from, to)
  return [...is.keys()].filter((i) => mark[i] === 0 && /\S/.test(text.charAt(i)))
    .map((i) => ({ sign: text.charAt(i), at: from + i, is: /** @type {number} */ (is[i]) }))
}

/**
 * Whether these changes do what was asked: every letter is there, those of `parts` have the look, or have it no more, and nothing else of
 * any of them is another one. When the parser has no time, they do.
 * @param {State} state @param {Part[]} parts @param {Change[]} changes @param {Kind} kind @param {boolean} on
 */
function does(state, parts, changes, kind, on) {
  const lines = linesOf(state, parts)
  const then = state.update({ changes, filter: false })
  const to = then.changes.mapPos(lines.to, 1)
  const next = parsedTo(then.state, Math.min(then.newDoc.length, to + 1))
  if (next === null) return true
  const bit = bitOf(KINDS[kind].node)
  const asked = new Uint8Array(lines.to - lines.from)
  for (const p of parts) asked.fill(1, p.from - lines.from, p.to - lines.from)
  const all = lettersOf(state, lines)
  let was = all
  // In code all marks but its own are letters.
  if (kind === 'code' && on) {
    const own = new Uint8Array(asked.length)
    for (const p of piecesOf(state, lines.from, lines.to)) {
      if (p.name === 'InlineCode') own.fill(1, p.from - lines.from, p.a - lines.from).fill(1, p.b - lines.from, p.to - lines.from)
    }
    const known = new Map(all.map((l) => [l.at, l.is]))
    was = all.filter((l) => asked[l.at - lines.from] === 0)
    for (const part of parts) {
      const signs = [...state.sliceDoc(part.from, part.to).split('').entries()].map(([i, sign]) => ({ at: part.from + i, sign }))
        .filter(({ at, sign }) => /\S/.test(sign) && own[at - lines.from] === 0)
      const is = signs.reduce((both, l) => both & (known.get(l.at) ?? -1), -1)
      for (const sign of signs) was.push({ ...sign, is })
    }
    was.sort((x, y) => x.at - y.at)
  }
  const now = lettersOf(next, { from: lines.from, to })
  return now.length === was.length && was.every(({ sign, at, is }, i) => {
    const wants = asked[at - lines.from] === 0 ? is : on ? is | bit : is & ~bit
    return now[i]?.sign === sign && now[i]?.is === wants
  })
}

/**
 * `takeOff`, and of the whole pieces where a part of one cannot go: `***b**ot**h***` is not what it looks like. What is taken out of code
 * is read anew, whatever it is then.
 * @param {State} state @param {Part[]} parts @param {Kind} kind @returns {Change[]}
 */
function without(state, parts, kind) {
  const { node } = KINDS[kind]
  // Of a link that has a part in it the whole.
  const holes = parts.map((s) => piecesOf(state, s.from, s.to).filter((n) => n.name === 'Link' && n.from <= s.from && n.to >= s.to)
    .reduce((h, n) => ({ from: Math.min(h.from, n.from), to: Math.max(h.to, n.to) }), s))
  const changes = takeOff(state, holes, kind)
  if (kind === 'code' || does(state, holes, changes, kind, false)) return changes
  const pieces = parts.flatMap((s) => piecesOf(state, s.from, s.to).filter((p) => p.name === node && p.from < s.to && p.to > s.from))
  const all = takeOff(state, pieces, kind)
  return does(state, pieces, all, kind, false) ? all : []
}

/** The other mark for the same look: beside a loose `*` only a `_` is one. @type {Record<string, string>} */
const OTHER = { '**': '__', '*': '_', _: '*' }

/** Up to the next spaces. @param {State} state @param {Part} part @param {string} node @returns {Part} */
function widened(state, part, node) {
  const prose = proseOf(state, state.doc.lineAt(part.from)).find((p) => part.from >= p.from && part.to <= p.to) ?? part
  let { from, to } = part
  while (from > prose.from && /\S/.test(state.sliceDoc(from - 1, from))) from--
  while (to < prose.to && /\S/.test(state.sliceDoc(to, to + 1))) to++
  return wholly(piecesOf(state, from, to), { from, to }, node)
}

/** How long a key looks for the lines that cannot have a look, in milliseconds. */
const LOOK_MS = 500

/**
 * `putOn` in a way that the parser reads so: with the other mark where this one would be only a sign, and around all up to the next spaces
 * where both would (`a**(b)**c`). A line that no marks can do it for stays as it is.
 * @param {State} state @param {Part[]} parts @param {Kind} kind @param {number} [end] @returns {{ changes: Change[], parts: Part[] }}
 */
function withMarks(state, parts, kind, end = performance.now() + LOOK_MS) {
  const { mark, node } = KINDS[kind]
  const wide = parts.map((p) => widened(state, p, node))
  for (const where of [parts, wide]) {
    for (const sign of [mark, OTHER[mark]]) {
      if (sign === undefined) continue
      const changes = putOn(state, where, kind, sign)
      if (does(state, where, changes, kind, true)) return { changes, parts: where }
    }
  }
  const none = { changes: [], parts: [] }
  if (parts.length === 1 || performance.now() > end) return none
  const half = parts.length >> 1
  const [one, two] = [withMarks(state, parts.slice(0, half), kind, end), withMarks(state, parts.slice(half), kind, end)]
  if (one.changes.length === 0 || two.changes.length === 0) return one.changes.length > 0 ? one : two
  const both = { changes: [...one.changes, ...two.changes], parts: [...one.parts, ...two.parts] }
  const apart = Math.max(...one.changes.map((c) => c.to)) < Math.min(...two.changes.map((c) => c.from))
  return apart && does(state, both.parts, both.changes, kind, true) ? both : none
}

/** The same words stay selected. @param {State} state @param {Change[]} changes @returns {Done} */
function done(state, changes) {
  const set = state.changes(changes)
  const ranges = state.selection.ranges.map((r) => {
    if (r.empty) return EditorSelection.cursor(set.mapPos(r.head, 1))
    const from = set.mapPos(r.from, 1)
    const to = Math.max(from, set.mapPos(r.to, -1))
    return r.anchor < r.head ? EditorSelection.range(from, to) : EditorSelection.range(to, from)
  })
  return { changes, selection: EditorSelection.create(ranges, state.selection.mainIndex) }
}

/** @param {number} anchor @param {number} [head] */
const at = (anchor, head = anchor) => EditorSelection.single(anchor, head)

/** The word that has `pos` inside, as far as it is in `prose`. @param {State} state @param {number} pos @param {Part} prose */
function wordAt(state, pos, prose) {
  const word = state.wordAt(pos)
  return word === null || word.from >= pos || word.to <= pos ? null
    : { from: Math.max(word.from, prose.from), to: Math.min(word.to, prose.to) }
}
/** Whether `pos` is in a block that is shown as it is written: there a mark is a sign. @param {State} state @param {number} pos */
function inRaw(state, pos) {
  let node = /** @type {Node | null} */ (syntaxTree(state).resolveInner(pos, -1))
  while (node !== null && !(RAW.has(node.name) && node.name !== 'Table')) node = node.parent
  return node !== null
}
/** @param {State} state @param {number} pos */
const proseAt = (state, pos) => proseOf(state, state.doc.lineAt(pos)).find(({ from, to }) => pos >= from && pos <= to)

/**
 * With nothing selected: the word that the caret is in, or two marks with the caret between them. At the edge of a piece the caret goes
 * over its mark, out of it and in again, and within one the piece loses its marks.
 * @param {State} state @param {Kind} kind @returns {Done | null}
 */
function atCaret(state, kind) {
  const { head: pos } = state.selection.main
  const { node, mark } = KINDS[kind]
  const { doc } = state
  if (pos < propertiesEnd(state) || inRaw(state, pos)) return null
  const pieces = piecesOf(state, pos, pos)
  if (pieces.length === 0) {
    // Marks with nothing between them: the parser knows nothing of them, or takes `****` for a rule.
    const [line, sign] = [doc.lineAt(pos), mark.charAt(0)]
    let n = 0
    while (n < 4 && line.text[pos - line.from - n - 1] === sign && line.text[pos - line.from + n] === sign) n++
    if (n === mark.length || n === 3) return done(state, [{ from: pos - mark.length, to: pos + mark.length, insert: '' }])
  }
  const prose = proseAt(state, pos)
  if (prose === undefined) return null
  const p = pieces.find((x) => x.name === node)
  if (p !== undefined) {
    const to = pos === p.to ? p.b : pos >= p.b ? p.to : pos === p.from ? p.a : pos <= p.a ? p.from : null
    return to === null ? done(state, without(state, [{ from: p.a, to: p.b }], kind)) : { changes: [], selection: at(to) }
  }
  const word = wordAt(state, pos, prose)
  if (word !== null) return done(state, withMarks(state, [wholly(pieces, word, node)], kind).changes)
  // Among the characters of an address or of a mark nothing can begin.
  if (pieces.some((x) => pos > x.from && pos < x.to && (x.name === 'InlineCode' || pos < x.a || pos > x.b))) return null
  return fresh(pos, kind)
}

/** Marks with the caret between them, or a link to be written. @param {number} pos @param {Kind | 'link'} kind @returns {Done} */
function fresh(pos, kind) {
  const mark = kind === 'link' ? '' : KINDS[kind].mark
  if (mark !== '') return { changes: [{ from: pos, to: pos, insert: mark + mark }], selection: at(pos + mark.length) }
  const address = pos + WORDS.length + 3
  return { changes: [{ from: pos, to: pos, insert: `[${WORDS}](${ADDRESS})` }], selection: at(address, address + ADDRESS.length) }
}

/** What is selected, line by line, where there is more than marks. @param {State} state */
const chosenWords = (state) => state.selection.ranges.flatMap((r) => (r.empty ? [] : wordsIn(state, r.from, r.to)))
  .map((part) => ({ part, pieces: piecesOf(state, part.from, part.to) }))
  .filter(({ part, pieces }) => isIn(state, pieces, part, '') !== null)

/**
 * What is selected gets this look, or loses it when all of it that can have it has it already. Null where there is nothing to format, and
 * no changes where no marks can do it.
 * @param {State} state @param {Kind} kind @returns {Done | null}
 */
export function format(state, kind) {
  const { ranges, main } = state.selection
  if (ranges.every((r) => r.empty)) return atCaret(state, kind)
  const { node } = KINDS[kind]
  const parts = chosenWords(state).map(({ part, pieces }) => wholly(pieces, part, node))
  if (parts.length === 0) return null
  const on = parts.filter((w) => isIn(state, piecesOf(state, w.from, w.to), w, node) === true)
  if (on.length < parts.length) {
    const { changes, parts: got } = withMarks(state, parts, kind)
    if (changes.length > 0) {
      const what = inside(state, done(state, changes), node)
      const more = got.filter((g) => g.from < main.from || g.to > main.to)
      if (more.length === 0 || ranges.length > 1) return what
      // Where more than was selected got the look, that is selected: the same press takes it off again.
      const set = state.changes(changes)
      const now = what.selection.main
      const from = Math.min(now.from, ...more.map((p) => set.mapPos(p.from, 1)))
      const to = Math.max(now.to, ...more.map((p) => set.mapPos(p.to, -1)))
      return { changes, selection: main.anchor < main.head ? at(from, to) : at(to, from) }
    }
  }
  return done(state, on.length === 0 ? [] : without(state, on, kind))
}

/** What each mark that is typed makes of the words. @type {Record<string, Kind>} */
const TYPED = { '*': 'italic', _: 'italic', '`': 'code' }

/**
 * A mark that is typed goes around what is selected, and nothing that is there goes away: a second `*` makes `**` of the first. Null when
 * it is no mark, or there are no words to go around.
 * @param {State} state @param {string} sign @returns {Done | null}
 */
export function wrapped(state, sign) {
  const kind = TYPED[sign]
  if (kind === undefined) return null
  const words = chosenWords(state)
  const parts = words.map(({ part, pieces }) => wholly(pieces, part, ''))
  if (parts.length === 0) return null
  const around = (/** @type {(part: Part) => [string, string]} */ marks) => parts.flatMap((part) => {
    const [open, close] = marks(part)
    return [{ from: part.from, to: part.from, insert: open }, { from: part.to, to: part.to, insert: close }]
  })
  const plain = around(({ from, to }) => {
    // Beside one that was typed before, it makes one mark with it.
    const more = from > 0 && state.sliceDoc(from - 1, from) === sign && state.sliceDoc(to, to + 1) === sign
    const mark = more ? sign : fitting(state, sign, from, to)
    return [mark, mark]
  })
  const has = parts.some((w) => isIn(state, piecesOf(state, w.from, w.to), w, KINDS[kind].node) !== false)
  const second = OTHER[sign] ?? sign
  const other = around(({ from, to }) => (kind === 'code' ? fences(state.sliceDoc(from, to)) : [second, second]))
  // The person wrote this sign: another one comes only where it does what this one does not.
  const better = !has && !does(state, parts, plain, kind, true) && does(state, parts, other, kind, true)
  return done(state, better ? other : plain)
}

/**
 * One piece of which the selection has one mark and not the other: only its words are selected.
 * @param {State} state @param {Done} what @param {string} node @returns {Done}
 */
function inside(state, what, node) {
  const { changes, selection: { main, ranges } } = what
  const then = state.update({ changes, filter: false }).state
  const next = ranges.length > 1 || main.to > then.doc.lineAt(main.from).to ? null : parsedTo(then, main.to)
  if (next === null) return what
  let { from, to } = main
  for (const p of piecesOf(next, from, to)) {
    if (p.name !== node) continue
    if (from >= p.from && from < p.a && to <= p.b) from = Math.min(p.a, to)
    if (to > p.b && to <= p.to && from >= p.a) to = Math.max(p.b, from)
  }
  return { changes, selection: main.anchor < main.head ? at(from, to) : at(to, from) }
}

/**
 * What the bar shows of a selection: which looks all of it has, and whether it can be a link. Null when nothing of it can be formatted.
 * @param {State} state @returns {{ on: Set<Kind>, link: boolean } | null}
 */
export function looksOf(state) {
  const words = chosenWords(state)
  if (words.length === 0) return null
  const kinds = /** @type {Kind[]} */ (Object.keys(KINDS))
  const on = kinds.filter((k) => words.every(({ part, pieces }) => isIn(state, pieces, wholly(pieces, part, KINDS[k].node), KINDS[k].node)))
  return { on: new Set(on), link: words.length === 1 }
}

/**
 * What is selected becomes a link, with its address selected to be written. In a link the address is selected, and one that has none yet
 * is words again. An address that is selected gets words. Null where no link can be.
 * @param {State} state @returns {Done | null}
 */
export function link(state) {
  const { main } = state.selection
  const { empty, from: first, to: last } = main
  const pieces = piecesOf(state, first, last)
  const is = pieces.find((p) => p.name === 'Link' && (empty ? p.from < first && p.to > first : p.from < last && p.to > first))
  if (is !== undefined) {
    // An address among its words is words.
    const url = is.node.getChildren('URL').find((u) => u.from > is.b)
    if (url === undefined) return null
    if (state.sliceDoc(url.from, url.to) !== ADDRESS) return { changes: [], selection: at(url.from, url.to) }
    const marks = new Marks()
    marks.drop(is)
    return { changes: marks.changes(state), selection: at(is.from, is.from + is.b - is.a) }
  }
  /** @type {Part | undefined} */
  let part
  if (empty) {
    const prose = proseAt(state, first)
    if (prose === undefined) return null
    const inside = pieces.find((p) => (p.a < 0 || p.name === 'InlineCode') && p.from < first && p.to > first)
    part = inside ?? wordAt(state, first, prose) ?? undefined
    const inMark = pieces.some((p) => p.from < first && p.to > first && (first < p.a || first > p.b))
    if (part === undefined) return inMark ? null : fresh(first, 'link')
  } else {
    const words = wordsIn(state, first, last)
    if (words.length !== 1) return null
    part = /** @type {Part} */ (words[0])
  }
  const { from, to } = wholly(pieces, part, '')
  if (pieces.some((p) => p.name === 'URL' && p.from === from && p.to === to)) {
    const changes = [{ from, to: from, insert: `[${WORDS}](` }, { from: to, to, insert: ')' }]
    return { changes, selection: at(from + 1, from + 1 + WORDS.length) }
  }
  const changes = [{ from, to: from, insert: '[' }, { from: to, to, insert: `](${ADDRESS})` }]
  return { changes, selection: at(to + 3, to + 3 + ADDRESS.length) }
}

// ── In an editor ──

/** This change came from `press`. @type {import('/sdk/1/editor.js').state.AnnotationType<Kind | 'link'>} */
export const formatted = Annotation.define()

/** @typedef {{ kind: string, back: import('/sdk/1/editor.js').state.ChangeSet, was: Selection, now: Selection }} Last */
/** The last press, for as long as the text and the selection are as it left them: the same one again takes it back. */
export const lastFormat = StateField.define({
  create: () => /** @type {Last | null} */ (null),
  update(was, tr) {
    const kind = tr.annotation(formatted)
    if (kind !== undefined && tr.docChanged) {
      return { kind, back: tr.changes.invert(tr.startState.doc), was: tr.startState.selection, now: tr.newSelection }
    }
    return was === null || tr.docChanged || !was.now.eq(tr.newSelection) ? null : was
  },
})

/** How long a press may wait for the parser, in milliseconds. */
const PARSE_MS = 200
/** The cell of a table that is typed in: changes go through its own editor. @typedef {{ ed: View, from: number, to: number }} Into */

/**
 * Changes of the document, by the editor that has the keys. One step to undo.
 * @param {View} view @param {Into | null | undefined} cell @param {Done} what @param {any[]} annotations
 */
function send(view, cell, { changes, selection }, annotations) {
  const how = { userEvent: 'input.format', scrollIntoView: true, annotations: changes.length > 0 ? annotations : [] }
  if (!cell) return view.dispatch({ changes, selection, ...how })
  const { ed, from, to } = cell
  if (changes.some((c) => c.from < from || c.to > to)) return
  ed.dispatch({
    changes: changes.map((c) => ({ ...c, from: c.from - from, to: c.to - from })),
    selection: { anchor: selection.main.anchor - from, head: selection.main.head - from },
    ...how,
  })
}

/**
 * A look for what is selected, in the text or in the open cell of a table, or a link.
 * @param {View} view the document's @param {Kind | 'link'} kind @param {Into | null | undefined} cell
 * @returns {boolean} whether there was something that it is for
 */
export function press(view, kind, cell) {
  if (!canType(view.state)) return false
  forceParsing(view, view.state.selection.main.to, PARSE_MS)
  const { state } = view
  const annotations = [isolateHistory.of('full'), formatted.of(kind)]
  const last = state.field(lastFormat)
  if (last?.kind === kind) {
    view.dispatch({ changes: last.back, selection: last.was, annotations, userEvent: 'input.format', scrollIntoView: true })
    return true
  }
  // An empty cell may not be in the text yet.
  const what = cell && cell.from === cell.to ? fresh(cell.from, kind) : kind === 'link' ? link(state) : format(state, kind)
  if (what === null) return false
  send(view, cell, what, annotations)
  return true
}

/**
 * A sign that is typed over what is selected, if it is a mark.
 * @param {View} view @param {string} sign @param {Into | null | undefined} cell
 */
export function wrap(view, sign, cell) {
  if (!canType(view.state)) return false
  forceParsing(view, view.state.selection.main.to, PARSE_MS)
  const what = wrapped(view.state, sign)
  if (what !== null) send(view, cell, what, [isolateHistory.of('full')])
  return what !== null
}
