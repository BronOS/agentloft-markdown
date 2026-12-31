// A bracket, a quote or a backtick that is typed brings its closing half, right of the caret. CodeMirror does the most of it: it knows
// which halves it put there, steps over them, and takes both away. Here is what it cannot know: which quote begins something in prose (it
// would ask the tree of a programming language), and the fence of a block of code. In code with a language that language says what pairs.

import * as sdk from '/sdk/1/editor.js'
import { wrap } from './format.js'
import { propertiesEnd } from './live/lines.js'
import { parsedTo } from './tables/edits.js'
import { canType } from './tables/found.js'

const { EditorState, Prec } = sdk.state
const { EditorView, keymap } = sdk.view
const { closeBrackets, deleteBracketPair, insertBracket } = sdk.autocomplete
const { language, syntaxTree } = sdk.language
const { isolateHistory } = sdk.commands

/** @typedef {import('./live/lines.js').View} View */
/** @typedef {import('./live/lines.js').State} State */
/** @typedef {import('./keys.js').At} At */

const TOKENS = ['(', '[', '{', '"', "'", '`']
/** These end with the sign that they begin with. */
const SAME = new Set(['"', "'", '`'])
/** So many characters beside the caret say what is there. */
const NEAR = 20
/** Something ends here, or nothing follows. Marks and quotes end something only when no word comes after them. */
const ENDS = /^["'`*_~]*(?:$|[\s)\]}:;>.,?|…]|!(?!\[))/
/** A word, with the marks that may close right after it, or a `\`: a quote is an apostrophe or an end there. */
const AFTER_WORD = /(?:[\p{L}\p{N}\p{M}]["'*_~`)\]]*|\\)$/u
/** A line with nothing but the marks of its quotes and items, and two backticks. */
const FENCE = /^((?:[ \t>]|(?:[-+*]|\d{1,9}[.)])[ \t])*)``$/

/** @param {State} state @param {number} pos */
const hasRoom = (state, pos) => ENDS.test(state.sliceDoc(pos, Math.min(pos + NEAR, state.doc.lineAt(pos).to)))

/** Whether a quote or a backtick at `pos` can be the first of two. @param {State} state @param {number} pos @param {string} sign */
function begins(state, pos, sign) {
  const before = state.sliceDoc(Math.max(state.doc.lineAt(pos).from, pos - NEAR), pos)
  return !before.endsWith(sign) && !AFTER_WORD.test(before)
}

/** In a block of code with a language of its own, or in HTML. A cell has none. @param {State} state @param {number} pos */
function inOther(state, pos) {
  const own = state.facet(language)
  return own !== null && !own.isActiveAt(state, pos, -1)
}

/** What pairs in prose. In front of what CodeMirror would take, but for code. */
const inProse = EditorState.languageData.of((state, pos) => (inOther(state, pos) ? [] : [{
  // A space is never asked for.
  closeBrackets: { brackets: TOKENS, before: hasRoom(state, pos) ? state.sliceDoc(pos, pos + 1) || ' ' : ' ' },
}]))

/** The marks at the start of a line as the lines below it have them. @param {string} lead */
const blank = (lead) => lead.replace(/[-+*]|\d{1,9}[.)]/g, (mark) => ' '.repeat(mark.length))

/**
 * The third backtick on an empty line: the fence that ends the block comes on a line below. Null where it begins no block, as in one that
 * is open above, which it ends.
 * @param {State} state
 */
function fenced(state) {
  const { main, ranges } = state.selection
  const line = state.doc.lineAt(main.head)
  const lead = FENCE.exec(line.text)?.[1]
  if (!main.empty || ranges.length > 1 || main.head !== line.to || lead === undefined || line.from < propertiesEnd(state)) return null
  const what = { changes: { from: line.to, insert: `\`\n${blank(lead)}\`\`\`` }, selection: { anchor: line.to + 1 } }
  const then = state.update({ ...what, filter: false }).state
  const at = line.from + lead.length
  /** @type {import('./live/lines.js').Node | null} */
  let node = syntaxTree(parsedTo(then, line.to + 1) ?? then).resolveInner(at, 1)
  while (node !== null && node.name !== 'FencedCode') node = node.parent
  return node?.from === at ? what : null
}

/**
 * What typing this sign does, null when it is only typed.
 * @param {State} state @param {string} sign @returns {import('/sdk/1/editor.js').state.TransactionSpec | null}
 */
export function paired(state, sign) {
  const { main, ranges } = state.selection
  const other = inOther(state, main.head)
  if (SAME.has(sign)) {
    const next = main.empty && state.sliceDoc(main.head, main.head + 1) === sign
    // A third backtick makes a fence of two, in code too: there it ends the block.
    if (sign === '`' && !next && ranges.some((r) => r.empty && state.sliceDoc(Math.max(0, r.head - 1), r.head) === sign)) {
      return other ? null : fenced(state)
    }
    if (!other && next) {
      // Over the half that came by itself. CodeMirror would also put two in front of any other one that a piece begins with.
      const over = insertBracket(state, sign)
      return over?.newDoc.length === state.doc.length ? over : null
    }
    if (!other) {
      if (ranges.some((r) => r.empty && !(begins(state, r.head, sign) && hasRoom(state, r.head)))) return null
      // As a bracket, for which it asks no tree; the places are the same.
      const as = insertBracket(state, '(')
      if (as === null) return null
      return {
        changes: ranges.flatMap((r) => (r.empty ? { from: r.head, insert: sign + sign }
          : [{ from: r.from, insert: sign }, { from: r.to, insert: sign }])),
        selection: as.newSelection,
        effects: as.effects,
      }
    }
  }
  return insertBracket(state, sign)
}

/** @param {(ed: View) => At} at */
const typing = (at) => EditorView.inputHandler.of((ed, from, to, text) => {
  const { state } = ed
  const { main } = state.selection
  // What an input method writes is its own.
  if (ed.composing || ed.compositionStarted || from !== main.from || to !== main.to) return false
  if (!(TOKENS.includes(text) || /^[)\]}]$/.test(text)) || !canType(state)) return false
  const { view, cell } = at(ed)
  // Of code it knows more: words that have backticks in them, and marks that are there.
  if (text === '`' && !main.empty && !inOther(state, main.head) && wrap(view, text, cell)) return true
  const what = paired(state, text)
  const { changes = [], selection, effects = [] } = what ?? state.replaceSelection(text)
  // CodeMirror remembers with an effect which half came by itself. One undo takes back the pair with what was typed in it, and nothing
  // before it. A fence is one with its first two backticks.
  const pair = [effects].flat().length > 0
  ed.dispatch({
    changes,
    ...(selection ? { selection } : {}),
    effects,
    userEvent: 'input.type',
    scrollIntoView: true,
    annotations: pair ? isolateHistory.of(main.empty ? 'before' : 'full') : [],
  })
  return true
})

/** Backspace between the halves of an empty pair. @param {View} view */
function deletePair(view) {
  const { state } = view
  if (!canType(state)) return false
  // Between the end of one quote and the start of the next there is none.
  const none = state.selection.ranges.some(({ head }) => {
    const sign = state.sliceDoc(Math.max(0, head - 1), head)
    return SAME.has(sign) && !inOther(state, head) && !begins(state, head - 1, sign)
  })
  return !none && deleteBracketPair(view)
}

/**
 * Enter in a block of code goes on in its quote or its item. The language does so everywhere but in code.
 * @param {View} view
 */
function nextLine(view) {
  const { state } = view
  const { main, ranges } = state.selection
  if (!canType(state) || !main.empty || ranges.length > 1) return false
  /** @type {import('./live/lines.js').Node | null} */
  let node = syntaxTree(state).resolveInner(main.head, -1)
  while (node !== null && node.name !== 'FencedCode') node = node.parent
  if (node === null) return false
  const [first, line] = [state.doc.lineAt(node.from), state.doc.lineAt(main.head)]
  const lead = blank(first.text.slice(0, node.from - first.from))
  const begun = line.number === first.number
  // Below its first line the editor keeps the room at the start of a line by itself, but no `>`.
  if (lead === '' || !(begun || lead.includes('>'))) return false
  // Behind the fence that ends it one is out of it.
  if (!begun && node.getChildren('CodeMark').length > 1 && line.to >= node.to) return false
  if (!begun && !line.text.startsWith(lead.trimEnd())) return false
  const own = begun ? '' : /^[ \t]*/.exec(line.text.slice(lead.length, Math.max(lead.length, main.head - line.from)))?.[0] ?? ''
  const insert = `\n${lead}${own}`
  view.dispatch({
    changes: { from: main.head, insert },
    selection: { anchor: main.head + insert.length },
    userEvent: 'input',
    scrollIntoView: true,
  })
  return true
}

/** Pairs, for the text and for a cell. @param {(ed: View) => At} at */
export const pairs = (at) => [
  Prec.highest([inProse, typing(at)]),
  closeBrackets(),
  Prec.highest(keymap.of([{ key: 'Backspace', run: deletePair }])),
]

/** In the text, in Live and in Source. */
export const textPairs = [
  pairs((view) => ({ view, cell: null })),
  Prec.highest(keymap.of([{ key: 'Enter', run: nextLine }])),
]
