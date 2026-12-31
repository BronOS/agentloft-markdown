// The person's notes go along with a row or a column, wherever it goes. To the editor such a move is a text that goes and one that comes,
// and a note loses its words with it, or finds them again in another cell that says the same. This page knows where each cell went: it
// takes the notes that stand wrong out of the SDK's editor and gives them back at their place. The editor hears of notes from `view.file`
// alone, so it gets one whose `takeNotes` passes through here.

import * as sdk from '/sdk/1/editor.js'
import { notes } from './notes.js'
import { readLines } from './tables/edits.js'

const { Annotation, StateEffect } = sdk.state
const { invertedEffects } = sdk.commands
const { ViewPlugin } = sdk.view

/** @typedef {import('./live/lines.js').State} State */
/** @typedef {import('./tables/edits.js').Table} Table */
/** @typedef {import('/sdk/1/view.js').OpenFile} OpenFile */
/** @typedef {import('/sdk/1/view.js').FileNote} FileNote */
/** @typedef {import('/sdk/1/editor.js').state.ChangeDesc} ChangeDesc */
/** @typedef {import('/sdk/1/editor.js').state.Transaction} Transaction */
/** @typedef {{ from: number, to: number }} Place */
/**
 * A row or a column of the table that begins at `head` becomes the one at `to`; it goes away when `from` is `to`. So does a table.
 * @typedef {{ kind: 'row' | 'column' | 'table', from: number, to: number, head: number, lines: number }} TableMove
 */
/** A property goes to another line. @typedef {{ kind: 'property', was: Place, now: Place }} RowMove */
/** @typedef {TableMove | RowMove} Move */
/**
 * The same for whoever goes along: where each piece of the text was, and where it is now; null when it is not there. `from` and `to` are
 * numbers of columns, for a cell that its row does not have: one that goes away or comes back has only one of them.
 * @typedef {object} Carry
 * @property {{ was: Place | null, now: Place | null }[]} pieces
 * @property {number | null} from
 * @property {number | null} to
 */
/** A note where it was before a change, with its words. @typedef {Place & { id: number, text: string }} Kept */
/**
 * What an undo, or a redo, of such a change has to know. Other programs may write to the file before it comes: so it is kept in the
 * history with the change itself, and goes along with what happens to the text until then.
 * @typedef {{ carry: Carry, notes: readonly Kept[], back: ChangeDesc }} Way
 */

/** This change is a move of a row or a column. @type {import('/sdk/1/editor.js').state.AnnotationType<Move>} */
export const moving = Annotation.define()

/** @param {Place | null} place @param {ChangeDesc} changes @returns {Place | null} */
function goes(place, changes) {
  if (place === null) return null
  const from = changes.mapPos(place.from, 1)
  return { from, to: Math.max(from, changes.mapPos(place.to, -1)) }
}

/** The history maps this as it maps the change that it belongs to: `was` is in the text of now, and `now` in the one after the undo. */
/** @type {import('/sdk/1/editor.js').state.StateEffectType<Way>} */
const back = StateEffect.define({
  map({ carry, notes: all, back: undoes }, changes) {
    const then = changes.mapDesc(undoes, true)
    const pieces = carry.pieces.map(({ was, now }) => ({ was: goes(was, changes), now: goes(now, then) }))
    const kept = all.map((n) => ({ ...n, .../** @type {Place} */ (goes(n, then)) }))
    return { carry: { ...carry, pieces }, notes: kept, back: undoes.mapDesc(changes) }
  },
})

/** The longest quote of a note, as the SDK has it. */
const QUOTE = 4000

/** By its lines alone, since the parser may be late. @param {State} state @param {TableMove} move */
function tableOf(state, { head, lines }) {
  const { doc } = state
  const last = doc.lineAt(head).number + lines - 1
  return last > doc.lines ? null : readLines(state, head, doc.line(last).from)
}

/** Where the row or the column `n` is after it. @param {number} n @param {number} from @param {number} to */
const after = (n, from, to) => (n === from ? to : from < to ? (n > from && n <= to ? n - 1 : n) : n >= to && n < from ? n + 1 : n)

/** @param {Place | undefined} place @returns {Place | null} */
const placeOf = (place) => (place === undefined ? null : { from: place.from, to: place.to })

/** @param {State} was @param {State} state @param {Move} move @returns {Carry} */
function carryOf(was, state, move) {
  if (move.kind === 'property') return { pieces: [{ was: move.was, now: move.now }], from: null, to: null }
  const { kind, from, to } = move
  const old = tableOf(was, move)
  if (old === null) return { pieces: [], from: null, to: null }
  const column = kind === 'column' ? from : null
  if (kind === 'table') return { pieces: [{ was: placeOf(old), now: null }], from: null, to: null }
  if (from === to) {
    const gone = kind === 'row' ? [old.rows[from]] : old.rows.map((row) => row.cells[from])
    return { pieces: gone.map((p) => ({ was: placeOf(p), now: null })), from: column, to: null }
  }
  const now = tableOf(state, move)
  if (now === null) return { pieces: [], from: null, to: null }
  /** @type {Carry['pieces']} */
  const pieces = []
  old.rows.forEach((row, r) => {
    if (kind === 'row') return pieces.push({ was: placeOf(row), now: placeOf(now.rows[after(r, from, to)]) })
    row.cells.forEach((cell, c) => pieces.push({ was: placeOf(cell), now: placeOf(now.rows[r]?.cells[after(c, from, to)]) }))
  })
  return { pieces, from: column, to: kind === 'column' ? to : null }
}

/** @type {WeakMap<Transaction, Carry | null>} */
const known = new WeakMap()
/** How this change carries the rows or the columns of a table, also when it undoes one that did; null when it does not. */
/** @param {Transaction} tr @returns {Carry | null} */
export function carriedBy(tr) {
  const had = known.get(tr)
  if (had !== undefined) return had
  const move = tr.annotation(moving)
  const way = tr.effects.find((e) => e.is(back))
  const undone = way === undefined ? null : /** @type {Way} */ (way.value).carry
  const carry = move === undefined ? undone : carryOf(tr.startState, tr.state, move)
  known.set(tr, carry)
  return carry
}

/** Where a place in one of the pieces is now, with the piece; undefined when it is in none. @param {Carry} carry @param {Place} place */
function carried({ pieces }, { from, to }) {
  const piece = pieces.find(({ was }) => was !== null && from >= was.from && to <= was.to)
  if (piece === undefined) return undefined
  const { was, now } = piece
  if (was === null || now === null) return null
  const by = now.from - was.from
  return { from: from + by, to: to + by }
}

/**
 * Where something that waits for its place is after a row or a column went elsewhere: it goes along. Null when its cell is deleted.
 * @template {Place & { c?: number }} P `c`: the column of a cell that its row does not have, and then the place is where the row begins
 * @param {Carry} carry @param {P} place @param {P} mapped where it is by the changes alone @param {boolean} here it is in that table
 * @returns {P | null}
 */
export function placeAfter(carry, place, mapped, here) {
  const { from, to } = carry
  const { c } = place
  if (c === undefined || (from === null && to === null)) {
    const now = carried(carry, place)
    return now === null ? null : now === undefined ? mapped : { ...mapped, ...now }
  }
  if (!here) return mapped
  if (from === null) return { ...mapped, c: c >= /** @type {number} */ (to) ? c + 1 : c }
  if (to === null) return c === from ? null : { ...mapped, c: c > from ? c - 1 : c }
  return { ...mapped, c: after(c, from, to) }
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

  const plugin = [
    ViewPlugin.define((view) => ({
      update(u) {
        for (const tr of u.docChanged ? u.transactions : []) {
          const carry = carriedBy(tr)
          if (carry === null) continue
          const { startState: was, state } = tr
          /** @type {Map<number, Place>} */
          const places = new Map()
          for (const [id, place] of placesIn(was)) {
            const to = carried(carry, place)
            if (to && state.sliceDoc(to.from, to.to) === was.sliceDoc(place.from, place.to)) places.set(id, to)
          }
          // Those that were there before what is undone stand where they stood, if their words do.
          for (const e of tr.effects) {
            for (const { id, from, to, text } of e.is(back) ? /** @type {Way} */ (e.value).notes : []) {
              if (state.sliceDoc(from, to) === text) places.set(id, { from, to })
            }
          }
          if (places.size === 0) continue
          // Not while the editor is in the middle of an update, and before anybody sees it.
          queueMicrotask(() => view.state.doc === state.doc && put(view.state, places))
        }
      },
    })),
    invertedEffects.of((tr) => {
      const carry = carriedBy(tr)
      if (carry === null) return []
      const { startState: was, changes } = tr
      return [back.of({
        carry: { pieces: carry.pieces.map((p) => ({ was: p.now, now: p.was })), from: carry.to, to: carry.from },
        notes: [...placesIn(was)].map(([id, p]) => ({ id, ...p, text: was.sliceDoc(p.from, p.to) })),
        back: changes.invertedDesc,
      })]
    }),
  ]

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
