// Right after a header row and Enter made a table, some go on by habit with the line of dashes, `|---|---|`, which is there already. In the
// first empty cell, with Enter after it, it is taken for that line, and the cell is empty again. Nothing else is guessed.

import * as sdk from '/sdk/1/editor.js'
import { fromSource } from './edits.js'
import { fromCell } from './found.js'

const { StateEffect, StateField } = sdk.state

/** Enter made a table; the value is where its first empty cell is. @type {import('/sdk/1/editor.js').state.StateEffectType<number>} */
export const making = StateEffect.define()

/** Where that cell is, as long as the person did nothing else than to type in it; -1 without one. */
/** @type {import('/sdk/1/editor.js').state.StateField<number>} */
export const made = StateField.define({
  create: () => -1,
  update(was, tr) {
    const now = tr.effects.find((e) => e.is(making))
    if (now !== undefined) return now.value
    if (was < 0 || !(tr.docChanged || tr.selection)) return was
    const from = tr.annotation(fromCell)?.from ?? -1
    return from >= tr.changes.mapPos(was, -1) && from <= tr.changes.mapPos(was, 1) ? from : -1
  },
})

/** This text of a cell is a line of dashes for so many columns. @param {string} text @param {number} width */
export function isRule(text, width) {
  const parts = fromSource(text).trim().replace(/^\||\|$/g, '').split('|')
  // One `-` alone in a cell says that there is nothing.
  const dashes = fromSource(text).includes('|') ? /^\s*-+\s*$/ : /^\s*-{3,}\s*$/
  return parts.length === width && parts.every((p) => dashes.test(p))
}
