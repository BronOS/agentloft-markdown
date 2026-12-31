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
/** What can be undone by what is said now. @type {View | null} */
let undoing = null
/** What was said is over: the text changed, and Undo would take back something else. */
export const hush = () => gone?.()
/** Another program wrote: the button stays only while it does what it says. @param {(view: View) => boolean} can */
export const recheck = (can) => {
  if (undoing !== null && !can(undoing)) hush()
}

/** A line that goes by itself. @param {string} words @param {() => void} [then] */
function show(words, then) {
  const [line, text] = [document.createElement('div'), document.createElement('span')]
  line.className = 'al-toast'
  text.textContent = words
  line.append(text)
  const end = () => {
    clearTimeout(timer)
    line.remove()
    then?.()
  }
  // Not while somebody is about to press it.
  const wait = () => setTimeout(() => (line.matches(':hover, :focus-within') ? (timer = wait()) : end()), READ_MS)
  let timer = wait()
  box('md-toast', 'status').append(line)
  return { line, end }
}

/** What stays until it was read, whatever is done and said next: nowhere else is it to be found. @param {string} words */
export const stay = (words) => void show(words)

/** By the reason. @type {Map<string, Set<string>>} */
const losses = new Map()
/**
 * What somebody typed and has no place in the file is said, and never lost in silence: this is the one way to drop it.
 * @param {readonly string[]} typed @param {string} [why]
 */
export function lose(typed, why = 'The file changed meanwhile') {
  const words = typed.filter((s) => /\S/.test(s))
  if (words.length === 0) return
  // The page may be in the middle of being drawn, and more may come.
  if (losses.size === 0) queueMicrotask(() => {
    const all = [...losses]
    losses.clear()
    for (const [because, some] of all) {
      const list = [...some].map((s) => `“${s.length > 60 ? `${s.slice(0, 60)}…` : s}”`).join(', ')
      stay(`${because}, so what you typed is not in the file: ${list}`)
    }
  })
  losses.set(why, new Set([...(losses.get(why) ?? []), ...words]))
}

/** @param {string} words @param {View} [view] with it, Undo takes back the last act @param {() => void} [after] what follows the undo */
export function toast(words, view, after) {
  hush()
  const { line, end } = show(words, () => { gone = undoing = null })
  gone = end
  if (view !== undefined) {
    undoing = view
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
}
