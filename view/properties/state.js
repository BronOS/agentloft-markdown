// What the page knows of the properties: their rows, read from the text each time, and what is no part of the file: that they are folded,
// a type that somebody chose and whose value is still missing.

import * as sdk from '/sdk/1/editor.js'
import { propertiesEnd } from '../live/lines.js'
import { shownNote } from '../notes.js'
import { draft } from './draft.js'
import { KNOWN, read, textOf } from './yaml.js'

const { Annotation, Facet, StateEffect, StateField } = sdk.state

/** @typedef {import('../live/lines.js').State} State */
/** @typedef {import('./yaml.js').Row} Row */
/** @typedef {import('./yaml.js').Type} Type */
/** A type that the value does not fit. The file keeps `was` until there is one. @typedef {{ name: string, type: Type, was: string }} Ask */
/**
 * @typedef {object} Props
 * @property {number} end where they end in the text, 0 without them
 * @property {string} text all of it up to there
 * @property {import('./yaml.js').Read | null} read
 * @property {boolean} shut they are folded
 * @property {Ask | null} ask
 * @property {string | null} edit the property whose address is changed, and not opened
 * @property {ReadonlyMap<string, Type>} hints what an empty property was before, or what somebody chose for it
 */

/** @type {import('/sdk/1/editor.js').state.StateEffectType<Partial<Pick<Props, 'shut' | 'ask' | 'edit'>> & { hint?: [string, Type] }>} */
export const setProps = StateEffect.define()
/** This step was made in the part itself, which knows where its keys are. */
export const own = Annotation.define()

/** What the page around the editor does. @typedef {{ source(from: number, to: number): void, folded(shut: boolean): void }} Around */
/** @type {import('/sdk/1/editor.js').state.Facet<Around, Around | null>} */
export const around = Facet.define({ combine: (all) => all[0] ?? null })

/** @type {Props} */
const NONE = { end: 0, text: '', read: null, shut: false, ask: null, edit: null, hints: new Map() }

/** @param {State} state @param {Props} was @returns {Props} */
function again(state, was) {
  const end = propertiesEnd(state)
  if (end === 0) return was.end === 0 ? was : { ...was, end, text: '', read: null, ask: null, edit: null }
  const text = state.sliceDoc(0, end)
  if (text === was.text) return was
  const now = read(text)
  const row = (/** @type {string | undefined} */ name) => now.rows.find((r) => r.name === name)
  // It has another value now, or is gone.
  const asked = was.ask && row(was.ask.name)
  const ask = asked && textOf(asked) === was.ask?.was ? was.ask : null
  return { ...was, end, text, read: now, ask, edit: row(was.edit ?? undefined)?.name ?? null }
}

/** @type {import('/sdk/1/editor.js').state.StateField<Props>} */
export const props = StateField.define({
  create: (state) => again(state, NONE),
  update(was, tr) {
    let now = was
    // A key in the text below them changes nothing here.
    const below = was.end > 0 && tr.docChanged && !tr.changes.touchesRange(0, was.end)
    if ((tr.docChanged && !below) || tr.startState.field(draft) !== tr.state.field(draft)) now = again(tr.state, now)
    for (const e of tr.effects) {
      if (!e.is(setProps)) continue
      const { hint, ...more } = e.value
      now = { ...now, ...more, ...(hint ? { hints: new Map([...now.hints, hint]) } : {}) }
    }
    // Who goes into them sees them: with the find bar, to a line, to a note.
    if (now.shut && now.end > 0 && tr.annotation(own) === undefined) {
      const { from, to } = tr.newSelection.main
      const note = shownNote(tr)
      if ((tr.selection && from > 0 && to > 3 && from <= now.end) || (note !== null && note.from <= now.end)) now = { ...now, shut: false }
    }
    return now
  },
})

/** What a row is: one that has nothing yet is what somebody chose, or what its name says. @param {Props} now @param {Row} row */
export const typeOf = ({ hints }, { type, name }) => (type === 'empty' ? hints.get(name) ?? KNOWN.get(name) ?? 'empty' : type)

/** The properties where the text is drawn, and null without any. @param {State} state */
export const propsOf = (state) => {
  const now = state.field(props, false)
  return now === undefined || now.end === 0 ? null : now
}
