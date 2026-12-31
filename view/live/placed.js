// Whether anybody placed the caret yet. In a file that was only opened it stands at the start, where nobody put it, and touches nothing
// there: no marks show, and a link that is the first thing opens by a plain click.

import * as sdk from '/sdk/1/editor.js'

const { StateEffect, StateField, Transaction } = sdk.state
const { EditorView } = sdk.view

/** The person did something at the caret, where it stood already. */
const place = StateEffect.define()

/** @type {import('/sdk/1/editor.js').state.StateField<boolean>} */
export const placed = StateField.define({
  create: () => false,
  update(was, tr) {
    if (was || tr.effects.some((e) => e.is(place))) return true
    if (tr.selection) {
      // The press that gives the text the keys says again where the caret is, also a press on a link. What it was is known at the click.
      return !(tr.isUserEvent('select.pointer') && tr.startState.selection.eq(tr.newSelection))
    }
    // A box that is ticked is no place to type, and a change on the disk is nobody's here.
    return tr.docChanged && tr.annotation(Transaction.addToHistory) !== false && !tr.isUserEvent('input.tick')
  },
})

const ALONE = new Set(['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'Fn'])

/** @param {import('./lines.js').View} view */
const now = (view) => void (view.state.field(placed) || view.dispatch({ effects: place.of(null) }))

export const placing = [
  placed,
  EditorView.domEventObservers({
    click(e, view) {
      if (e.button === 0 && !(e.target instanceof Element && e.target.closest('.md-link, button'))) now(view)
    },
    keydown(e, view) {
      if (e.target === view.contentDOM && !ALONE.has(e.key)) now(view)
    },
  }),
]
