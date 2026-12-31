// The person's notes go along with a row or a column, wherever it goes. To the editor such a move is a text that goes and one that comes,
// and a note loses its words with it, or finds them again in another cell that says the same. This page knows where each cell went: it
// takes the notes that stand wrong out of the SDK's editor and gives them back at their place. The editor hears of notes from `view.file`
// alone, so it gets one whose `takeNotes` passes through here.

import * as sdk from '/sdk/1/editor.js'
import { notes } from './notes.js'
import { readLines } from './tables/edits.js'

const { Annotation } = sdk.state
const { ViewPlugin } = sdk.view

/** @typedef {import('./live/lines.js').State} State */
/** @typedef {import('./tables/edits.js').Table} Table */
/** @typedef {import('/sdk/1/view.js').OpenFile} OpenFile */
/** @typedef {import('/sdk/1/view.js').FileNote} FileNote */
/** @typedef {{ from: number, to: number }} Place */
/**
 * A row or a column of the table that begins at `head` becomes the one at `to`. `from` is `to` when what is changed goes away, and comes
 * back only with an undo.
 * @typedef {{ kind: 'row' | 'column', from: number, to: number, head: number, lines: number }} Move
 */
/**
 * A move that was made, to know it again when it is undone and done once more.
 * @typedef {{ before: State['doc'], after: State['doc'], move: Move, back: Map<number, Place> }} Step
 */

/** This change is a move of a row or a column. @type {import('/sdk/1/editor.js').state.AnnotationType<Move>} */
export const moving = Annotation.define()

/** So many moves are remembered: about as many as one undoes. */
const MOST = 100
/** The longest quote of a note, as the SDK has it. */
const QUOTE = 4000

/** By its lines alone, since the parser may be late. @param {State} state @param {Move} move */
function tableOf(state, { head, lines }) {
  const { doc } = state
  const last = doc.lineAt(head).number + lines - 1
  return last > doc.lines ? null : readLines(state, head, doc.line(last).from)
}

/** Where the row or the column `n` is after it. @param {number} n @param {number} from @param {number} to */
const after = (n, from, to) => (n === from ? to : from < to ? (n > from && n <= to ? n - 1 : n) : n >= to && n < from ? n + 1 : n)

/**
 * Where a place in a table is after a move; null when it is in no single row, or in no single cell of a column.
 * @param {Table} was @param {Table} now @param {Move} move @param {Place} place @returns {Place | null}
 */
function moved(was, now, { kind, from, to }, place) {
  const r = was.rows.findIndex((row) => place.from >= row.from && place.to <= row.to)
  const row = was.rows[r]
  if (row === undefined) return null
  const c = row.cells.findIndex((cell) => place.from >= cell.from && place.to <= cell.to)
  const [old, one] = kind === 'row' ? [row, now.rows[after(r, from, to)]] : [row.cells[c], now.rows[r]?.cells[after(c, from, to)]]
  if (old === undefined || one === undefined) return null
  const by = one.from - old.from
  return { from: place.from + by, to: place.to + by }
}

/**
 * Where something that waits for its place is after a move of a row or a column: it goes along. Null when its cell is deleted.
 * @template {Place & { c?: number }} P `c`: the column of a cell that its row does not have, and then the place is where the row begins
 * @param {State} was @param {State} state @param {Move} move @param {P} place @param {P} mapped where it is by the changes alone
 * @returns {P | null}
 */
export function placeAfter(was, state, move, place, mapped) {
  const old = tableOf(was, move)
  const r = old?.rows.findIndex((row) => place.from >= row.from && place.to <= row.to) ?? -1
  const row = old?.rows[r]
  if (!old || row === undefined) return mapped
  const { kind, from, to } = move
  const c = place.c ?? row.cells.findIndex((cell) => place.from >= cell.from && place.to <= cell.to)
  if (from === to) {
    if (from === (kind === 'row' ? r : c)) return null
    return kind === 'column' && place.c !== undefined && c > from ? { ...mapped, c: c - 1 } : mapped
  }
  const now = tableOf(state, move)
  if (now === null) return mapped
  if (kind === 'row' || place.c === undefined) return { ...mapped, ...moved(old, now, move, place) }
  const at = now.rows[r]?.from ?? mapped.from
  return { ...mapped, from: at, to: at, c: after(c, from, to) }
}

/**
 * The file for the SDK's editor, and what makes the notes go along.
 * @param {OpenFile} file
 */
export function carrying(file) {
  /** @type {readonly FileNote[]} */
  let list = []
  /** @type {((notes: readonly FileNote[] | null) => void) | null} */
  let show = null

  /** @param {State} state @returns {Map<number, Place>} by the notes' ids */
  const placesIn = (state) => {
    const ids = new Map(list.map((n) => [n.number, n.id]))
    return new Map((state.field(notes, false) ?? []).flatMap(({ number, from, to }) => {
      const id = number > 0 ? ids.get(number) : undefined
      return id === undefined ? [] : [[id, { from, to }]]
    }))
  }

  /** Puts notes where they belong, if they are not there. @param {State} state @param {Map<number, Place>} places */
  const put = (state, places) => {
    const now = placesIn(state)
    const wrong = [...places].filter(([id, { from, to }]) => now.get(id)?.from !== from || now.get(id)?.to !== to)
    if (wrong.length === 0 || show === null) return
    const right = new Map(wrong)
    // The editor looks for the place of a note only when it does not know the note.
    show(list.filter((n) => !right.has(n.id)))
    show(list.map((n) => {
      const place = right.get(n.id)
      if (place === undefined) return n
      const { doc } = state
      const [a, b] = [doc.lineAt(place.from), doc.lineAt(place.to)]
      return {
        ...n, line: a.number, column: place.from - a.from, endLine: b.number, endColumn: place.to - b.from,
        quote: doc.sliceString(place.from, Math.min(place.to, place.from + QUOTE), '\n'),
      }
    }))
  }

  const plugin = ViewPlugin.define((view) => {
    /** @type {Step[]} */
    let steps = []
    /** @param {State} was @param {State} state @param {Move} move */
    const go = (was, state, move) => {
      const [old, now] = [tableOf(was, move), tableOf(state, move)]
      /** @type {Map<number, Place>} */
      const places = new Map()
      if (old === null || now === null || move.from === move.to) return places
      for (const [id, place] of placesIn(was)) {
        const to = moved(old, now, move, place)
        if (to !== null && state.sliceDoc(to.from, to.to) === was.sliceDoc(place.from, place.to)) places.set(id, to)
      }
      return places
    }
    return {
      update(u) {
        for (const tr of u.docChanged ? u.transactions : []) {
          const { startState: was, state } = tr
          const move = tr.annotation(moving)
          const undo = tr.isUserEvent('undo')
          /** @type {Map<number, Place>} */
          let places = new Map()
          if (move !== undefined) {
            places = go(was, state, move)
            steps = [...steps, { before: was.doc, after: state.doc, move, back: placesIn(was) }].slice(-MOST)
          } else if (undo || tr.isUserEvent('redo')) {
            const [a, b] = undo ? [state.doc, was.doc] : [was.doc, state.doc]
            const step = steps.findLast((s) => s.before.eq(a) && s.after.eq(b))
            if (step === undefined) continue
            const { from, to } = step.move
            places = go(was, state, undo ? { ...step.move, from: to, to: from } : step.move)
            if (undo) for (const [id, place] of step.back) places.set(id, place)
          }
          if (places.size === 0) continue
          // Not while the editor is in the middle of an update, and before anybody sees it.
          queueMicrotask(() => view.state.doc === state.doc && put(view.state, places))
        }
      },
    }
  })

  /** @type {OpenFile['takeNotes']} */
  const takeNotes = (taker) => {
    show = (all) => taker.show(all)
    return file.takeNotes({
      ...taker,
      show(all) {
        list = all ?? []
        taker.show(all)
      },
    })
  }
  return { file: new Proxy(file, { get: (of, name) => (name === 'takeNotes' ? takeNotes : Reflect.get(of, name)) }), plugin }
}
