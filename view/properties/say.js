// What the page says of an act: in a line at the bottom that goes by itself, with a way back, or only to who listens to it.

import * as sdk from '/sdk/1/editor.js'

const { undo } = sdk.commands

/** @typedef {import('../live/lines.js').View} View */

/** So long one may read it, in milliseconds. */
const READ_MS = 6000

/** @param {string} name @param {string} role */
function box(name, role) {
  const was = document.getElementById(name)
  if (was !== null) return was
  const out = document.createElement('div')
  out.id = name
  out.setAttribute('role', role)
  document.getElementById('page')?.append(out)
  return out
}

/** @type {ReturnType<typeof setTimeout> | undefined} */
let saying
/** To who listens to the page. Not at once: the name of what has the keys now would be said over it. @param {string} words */
export function tell(words) {
  const at = box('md-told', 'status')
  at.className = 'al-sr'
  at.textContent = ''
  clearTimeout(saying)
  saying = setTimeout(() => { at.textContent = words }, 400)
}

/** @type {(() => void) | null} */
let gone = null
/** What was said is over: the text changed, and Undo would take back something else. */
export const hush = () => gone?.()

/** @param {string} words @param {View} [view] with it, Undo takes back the last act @param {() => void} [after] what follows the undo */
export function toast(words, view, after) {
  hush()
  const at = box('md-toast', 'status')
  const [line, text] = [document.createElement('div'), document.createElement('span')]
  line.className = 'al-toast'
  text.textContent = words
  line.append(text)
  const end = () => {
    clearTimeout(timer)
    line.remove()
    gone = null
  }
  // Not while somebody is about to press it.
  const wait = () => setTimeout(() => (line.matches(':hover, :focus-within') ? (timer = wait()) : end()), READ_MS)
  let timer = wait()
  gone = end
  if (view !== undefined) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'al-small'
    button.textContent = 'Undo'
    // The keys stay where they are.
    button.addEventListener('mousedown', (e) => e.preventDefault())
    button.addEventListener('click', () => {
      end()
      undo(view)
      after?.()
    })
    line.append(button)
  }
  at.append(line)
}
