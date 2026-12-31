// Whether the properties are folded is one answer for every file. The plugin's backend has it (`backend/main.ts`), since a page keeps
// nothing. It is asked as soon as the page is there; a document with properties waits for the answer a moment, so that they do not fold
// under the eyes of who reads. A backend that is slow or fails keeps no document from opening: then they are unfolded, and stay so.

import { view as page } from '/sdk/1/view.js'

/**
 * So long a document waits for it at most, in milliseconds, from when the page began. Measured: a backend that runs answers in 7 to 21,
 * and one that has to start first in 200 to 257, which the text itself takes a part of.
 */
const WAIT = 400
/** An answer that comes later is of no use. */
const LATE = 5000

const began = performance.now()
/** @returns {Promise<boolean | null>} null when nobody answers */
const ask = () => page.request({ q: 'folded' }, { timeoutMs: LATE }).then(
  (answer) => /** @type {any} */ (answer)?.folded === true,
  () => null,
)
/** Before there is a text, for a backend that has to start first. */
const asked = ask()

/**
 * What to show this text with; null without properties.
 * @param {string} text of the file @param {boolean | null} known what this pane showed before @returns {Promise<boolean | null>}
 */
export async function hidden(text, known) {
  if (known !== null || !/^---[ \t]*\r?\n/.test(text)) return known
  const left = Math.max(0, WAIT - (performance.now() - began))
  /** @type {Promise<null>} */
  const over = new Promise((done) => setTimeout(() => done(null), left))
  // Once more: they may have been folded in another file while this one came. The first answer is for when the second is late.
  const now = ask()
  return (await Promise.race([now, over])) ?? (await Promise.race([asked, Promise.resolve(null)])) ?? false
}

/** From now on every file that opens is so. @param {boolean} folded */
export const remember = async (folded) => {
  try {
    await page.post({ folded })
  } catch {
    // This file is folded all the same, and the next one opens as before.
  }
}
