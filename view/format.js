// Bold, italic, strikethrough, code and links on what is selected, as plain functions: a text in, changes out. A selection is taken
// apart into the words of its lines, each of which gets marks of its own: marks hold no further than their paragraph, and what begins a
// line (a list's `-`, a `>`) stays before them. What is formatted already goes into the new piece, so no marks stand in marks of their
// kind. `press` does it in an editor. What one press did the same press takes back, byte for byte, when nothing else happened since.

import * as sdk from '/sdk/1/editor.js'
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

/**
 * The parts of a line that have words to format: none in code, a rule or the properties. Of a table's row its cells.
 * @param {State} state @param {Line} line @returns {Part[]}
 */
function proseOf(state, line) {
  // Signs alone are a list, a rule or a heading to be, whatever the parser takes them for now.
  if (line.from < propertiesEnd(state) || (line.length > 0 && /^[-+*=_~`#>\s]*$/.test(line.text) && /[-+*=_~`#]/.test(line.text))) return []
  const read = readLine(state, line)
  if (read.kind === 'raw') {
    const row = tableAt(state, line.from)?.rows.find((r) => r.start === line.from)
    return row?.cells.map(({ start, end }) => ({ from: start, to: end })) ?? []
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
function wordsIn(state, from, to) {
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
      const fence = '`'.repeat(Math.max(0, ...(text.match(/`+/g) ?? []).map((s) => s.length)) + 1)
      const room = /^`|`$/.test(text) ? ' ' : ''
      ;[open, close] = [fence + room, room + fence]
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

/** What one reads there: all but the marks. @param {State} state @param {number} from @param {number} to */
function readable(state, from, to) {
  const marks = piecesOf(state, from, to).flatMap(({ a, b, ...p }) => (a < 0 ? [] : [{ from: p.from, to: a }, { from: b, to: p.to }]))
  let [out, last] = ['', from]
  for (const m of marks.toSorted((x, y) => x.from - y.from)) {
    out += state.sliceDoc(last, Math.max(last, m.from))
    last = Math.max(last, m.to)
  }
  return out + state.sliceDoc(last, to)
}

/**
 * Whether the marks are marks after these changes, and one reads the same.
 * @param {State} state @param {Part[]} parts @param {Change[]} changes
 */
function reads(state, parts, changes) {
  const from = state.doc.lineAt(Math.min(...parts.map((p) => p.from))).from
  const { to } = state.doc.lineAt(Math.max(...parts.map((p) => p.to)))
  const then = state.update({ changes, filter: false })
  const end = then.changes.mapPos(to, 1)
  const next = parsedTo(then.state, end)
  return next === null || readable(next, from, end) === readable(state, from, to)
}

/**
 * `takeOff`, and of the whole pieces where a part of one cannot go: `***b**ot**h***` is not what it looks like.
 * @param {State} state @param {Part[]} parts @param {Kind} kind
 */
function without(state, parts, kind) {
  const changes = takeOff(state, parts, kind)
  if (reads(state, parts, changes)) return changes
  const { node } = KINDS[kind]
  const pieces = parts.flatMap((s) => piecesOf(state, s.from, s.to).filter((p) => p.name === node && p.from < s.to && p.to > s.from))
  return takeOff(state, pieces, kind)
}

/**
 * `putOn`, and around all up to the next spaces where marks would be only signs: `a**(b)**c`.
 * @param {State} state @param {Part[]} parts @param {Kind} kind @param {string} mark
 */
function withMarks(state, parts, kind, mark) {
  const changes = putOn(state, parts, kind, mark)
  if (reads(state, parts, changes)) return changes
  const wide = parts.map((part) => {
    const line = state.doc.lineAt(part.from)
    const prose = proseOf(state, line).find((p) => part.from >= p.from && part.to <= p.to) ?? part
    let { from, to } = part
    while (from > prose.from && /\S/.test(state.sliceDoc(from - 1, from))) from--
    while (to < prose.to && /\S/.test(state.sliceDoc(to, to + 1))) to++
    return wholly(piecesOf(state, from, to), { from, to }, KINDS[kind].node)
  })
  const wider = putOn(state, wide, kind, mark)
  return reads(state, wide, wider) ? wider : changes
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
    return to === null ? done(state, takeOff(state, [{ from: p.a, to: p.b }], kind)) : { changes: [], selection: at(to) }
  }
  const word = wordAt(state, pos, prose)
  if (word !== null) return done(state, putOn(state, [wholly(pieces, word, node)], kind, mark))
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
 * What is selected gets this look, or loses it when all of it has it already. Null where there is nothing to format.
 * @param {State} state @param {Kind} kind @param {string} [mark] another one for the same: `_`
 * @returns {Done | null}
 */
export function format(state, kind, mark = KINDS[kind].mark) {
  if (state.selection.ranges.every((r) => r.empty)) return atCaret(state, kind)
  const { node } = KINDS[kind]
  const parts = chosenWords(state).map(({ part, pieces }) => wholly(pieces, part, node))
  if (parts.length === 0) return null
  const on = parts.every((w) => isIn(state, piecesOf(state, w.from, w.to), w, node) === true)
  return on ? done(state, without(state, parts, kind)) : inside(state, done(state, withMarks(state, parts, kind, mark)), node)
}

/**
 * One piece of which the selection has one mark and not the other: only its words are selected.
 * @param {State} state @param {Done} what @param {string} node @returns {Done}
 */
function inside(state, what, node) {
  const { changes, selection: { main, ranges } } = what
  if (ranges.length > 1) return what
  const text = state.changes(changes).apply(state.doc)
  const run = node === 'InlineCode' ? /^`+ ?/ : /^[*_~]+/
  const back = node === 'InlineCode' ? / ?`+$/ : /[*_~]+$/
  const line = text.lineAt(main.from)
  if (main.to > line.to) return what
  const [a, b] = [main.from - line.from, main.to - line.from]
  const open = run.exec(line.text.slice(a, b))?.[0].length ?? 0
  const close = back.exec(line.text.slice(a, b))?.[0].length ?? 0
  const [before, after] = [back.test(line.text.slice(0, a)), run.test(line.text.slice(b))]
  const from = main.from + (open > 0 && close === 0 && after ? open : 0)
  const to = main.to - (close > 0 && open === 0 && before ? close : 0)
  if (from >= to) return what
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
    const url = is.node.getChild('URL')
    if (url === null) return null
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
 * A look for what is selected, in the text or in the open cell of a table, or a link. One step to undo.
 * @param {View} view the document's @param {Kind | 'link'} kind @param {Into | null | undefined} cell @param {string} [mark]
 * @returns {boolean} whether it did something
 */
export function press(view, kind, cell, mark) {
  if (!canType(view.state)) return false
  forceParsing(view, view.state.selection.main.to, PARSE_MS)
  const { state } = view
  const how = { userEvent: 'input.format', scrollIntoView: true }
  const annotations = [isolateHistory.of('full'), formatted.of(kind)]
  const last = state.field(lastFormat)
  if (last?.kind === kind) {
    view.dispatch({ changes: last.back, selection: last.was, annotations, ...how })
    return true
  }
  // An empty cell may not be in the text yet.
  const what = cell && cell.from === cell.to ? fresh(cell.from, kind) : kind === 'link' ? link(state) : format(state, kind, mark)
  if (what === null) return false
  const { changes, selection } = what
  const notes = changes.length > 0 ? annotations : []
  if (!cell) {
    view.dispatch({ changes, selection, annotations: notes, ...how })
    return true
  }
  const { ed, from, to } = cell
  if (changes.some((c) => c.from < from || c.to > to)) return false
  ed.dispatch({
    changes: changes.map((c) => ({ ...c, from: c.from - from, to: c.to - from })),
    selection: { anchor: selection.main.anchor - from, head: selection.main.head - from },
    annotations: notes,
    ...how,
  })
  return true
}
