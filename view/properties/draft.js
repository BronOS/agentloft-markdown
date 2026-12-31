// Whether a new property is being begun, and how. It stands alone since `propertiesEnd` (../live/lines.js) asks for it: who typed `---` at
// the top of a file means its properties, and until the first has a name nothing below is a part of them.

import * as sdk from '/sdk/1/editor.js'

const { StateEffect, StateField } = sdk.state

/** By the button, by the menu of `/`, or by the three dashes. @typedef {'add' | 'slash' | 'dash'} Way */

/** @type {import('/sdk/1/editor.js').state.StateEffectType<Way | null>} */
export const setDraft = StateEffect.define()

/** @type {import('/sdk/1/editor.js').state.StateField<Way | null>} */
export const draft = StateField.define({
  create: () => /** @type {Way | null} */ (null),
  update(was, tr) {
    for (const e of tr.effects) if (e.is(setDraft)) was = e.value
    // Undone, or written over by another program.
    return was === 'dash' && tr.newDoc.line(1).text !== '---' ? null : was
  },
})
