// The person's notes for an agent. agentloft has them, and the SDK's editor marks them in the text, puts their numbers beside the lines
// and says what is selected. This page hears where a note is, never what it says, and marks it itself where it draws something else than
// the text: in the cells of a table (`tables/drawn.js`, `tables/cells.js`) and at a folded part (`live/headings.js`).

import * as sdk from '/sdk/1/editor.js'

const { StateField } = sdk.state

/** @typedef {import('./live/lines.js').State} State */
/** @typedef {import('/sdk/1/editor.js').NotePlace} NotePlace */

/** Where the notes are, in the order of the text. @type {import('/sdk/1/editor.js').state.StateField<readonly NotePlace[]>} */
export const notes = StateField.define({
  create: (state) => sdk.notesIn(state),
  update(was, tr) {
    const now = sdk.notesIn(tr.state)
    return was.length + now.length === 0 ? was : now
  },
})

/** @param {State} state */
const all = (state) => state.field(notes, false) ?? []

/** Notes came, went, or are at another place. @param {State} was @param {State} now */
export const marked = (was, now) => all(was) !== all(now)

/** A note looks as in the text, by the SDK's own names for it. @param {NotePlace} note */
const lookOf = ({ number, shown }) => (shown ? 'al-note al-flash' : number === 0 ? 'al-note al-writing' : 'al-note')

/** What is noted from `from` to `to`, and how it looks. @param {State} state @param {number} from @param {number} to */
export const noteMarks = (state, from, to) => all(state).filter((n) => n.from < to && n.to > from)
  .map((n) => ({ from: Math.max(from, n.from), to: Math.min(to, n.to), name: lookOf(n) }))

/** The numbers of the notes that begin in this part. @param {State} state @param {number} from @param {number} to */
export const numbersIn = (state, from, to) => all(state).filter((n) => n.number > 0 && n.from > from && n.from <= to)
  .map((n) => n.number).toSorted((a, b) => a - b)

/** The note that the person asks to see with this step; null when they ask for none. */
/** @param {import('/sdk/1/editor.js').state.Transaction} tr */
export function shownNote({ startState, state }) {
  const note = all(state).find((n) => n.shown)
  return note === undefined || all(startState).some((n) => n.shown && n.number === note.number) ? null : note
}
