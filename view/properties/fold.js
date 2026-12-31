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
/** @type {Promise<boolean | null>} */
const asked = page.request({ q: 'folded' }, { timeoutMs: LATE }).then(
  (answer) => /** @type {any} */ (answer)?.folded === true,
  () => null,
)

/**
 * What to show this text with; null without properties.
 * @param {string} text of the file @param {boolean | null} known what this pane showed before @returns {Promise<boolean | null>}
 */
export async function hidden(text, known) {
  if (known !== null || !/^---[ \t]*\r?\n[^\r\n]/.test(text)) return known
  const left = Math.max(0, WAIT - (performance.now() - began))
  /** @type {Promise<null>} */
  const over = new Promise((done) => setTimeout(() => done(null), left))
  return (await Promise.race([asked, over])) ?? false
}

/** From now on every file that opens is so. @param {boolean} folded */
export const remember = (folded) => void page.post({ folded }).catch(() => {})
