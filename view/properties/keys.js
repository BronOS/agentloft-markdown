// The keys in the properties: Tab goes from a name to its value to the next row, Enter too, the arrows from row to row and into the text,
// and all that a key does in the document it does here as well, since the document is what changes.

import * as sdk from '/sdk/1/editor.js'
import { mac } from '../follow.js'
import { choose } from './choose.js'
import { forget } from './new.js'
import { lose } from './say.js'
import { bare } from './yaml.js'

const { isolateHistory, redo, undo } = sdk.commands
const { closeSearchPanel, findNext, findPrevious, openSearchPanel } = sdk.search

/** @typedef {import('./part.js').Part} Part */
/** @typedef {import('./row.js').RowView} RowView */
/** @typedef {import('./row.js').Piece} Piece */
/** @typedef {HTMLInputElement | HTMLTextAreaElement} Field */

/** What takes letters, with a caret in it. @param {Element | null} el @returns {el is Field} */
const isText = (el) => el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && el.selectionStart !== null)
/** The browser's own field for a day has the arrows for itself. @param {Element} el */
const isDate = (el) => el instanceof HTMLInputElement && el.type.startsWith('date')

/** @param {Element} el */
function edges(el) {
  if (!isText(el)) return { first: false, last: false }
  const [from, to, all] = [el.selectionStart, el.selectionEnd, el.value.length]
  return { first: from === 0 && to === 0, last: from === all && to === all }
}

/** What the document's keys do, wherever in it one is. @param {Part} part @param {KeyboardEvent} e */
function ofDocument({ view }, e) {
  if (e.altKey) return false
  // By its place on a keyboard without Latin letters.
  const letter = /^[a-z]$/i.test(e.key) ? e.key.toLowerCase() : /^Key[A-Z]$/.test(e.code) ? e.code.slice(3).toLowerCase() : e.key
  const run = letter === 'z' ? (e.shiftKey ? redo : undo) : letter === 'y' && !mac ? redo : letter === 'f' && !e.shiftKey ? openSearchPanel
    : letter === 'g' ? (e.shiftKey ? findPrevious : findNext) : null
  if (run === null) return false
  run(view)
  return true
}

/** @param {Part} part @param {KeyboardEvent} e */
export function onKey(part, e) {
  // The letters of an input method that is still choosing are its own; and Escape comes by the editor (`escape`).
  if (e.isComposing || e.keyCode === 229 || e.key === 'Escape' || e.defaultPrevented) return
  if (press(part, e)) e.preventDefault()
}

/** @param {Part} part @param {KeyboardEvent} e @returns {boolean} whether it did something */
function press(part, e) {
  const on = /** @type {HTMLElement} */ (e.target)
  const mod = mac ? e.metaKey : e.ctrlKey
  if (mod && e.key === 'Enter') {
    if (part.new !== null && part.new.value !== '' && !part.addNew(part.new.value, false)) return true
    part.stopNew()
    const view = part.rowOf(on)
    return (view === undefined || on !== view.input || part.rename(view.seen, true)) && part.toText(true)
  }
  if (mod) return ofDocument(part, e)
  if (e.key === 'F3') {
    (e.shiftKey ? findPrevious : findNext)(part.view)
    return true
  }
  if (e.ctrlKey || e.metaKey) return false
  if (on === part.new?.input) return inNew(part, part.new, e)
  if (on === part.fold) return onHead(part, e)
  if (on === part.more) return onMore(part, e)
  const view = part.rowOf(on)
  return view !== undefined && inRow(part, view, on, e)
}

/** @returns {HTMLElement | undefined} */
export const lastTool = () => /** @type {HTMLElement[]} */ ([...document.querySelectorAll('#tools button:not(:disabled)')]).at(-1)

/** The rows end at the head and at the text. @param {Part} part @param {KeyboardEvent} e */
function onHead(part, e) {
  if (e.key === 'ArrowDown') {
    if (part.is.shut) return part.toText()
    if (part.rows.length > 0) part.goTo(0, 'name')
    else part.more?.focus()
    return true
  }
  // Before it is the text itself, which has the rows in it.
  const before = e.key === 'Tab' && e.shiftKey ? lastTool() : undefined
  if (before) before.focus()
  else if (e.key === 'Tab' && !e.shiftKey && part.is.shut) return part.toText()
  return before !== undefined
}

/** @param {Part} part @param {KeyboardEvent} e */
function onMore(part, e) {
  if (e.key === 'ArrowDown' || (e.key === 'Tab' && !e.shiftKey)) return part.toText()
  if (e.key !== 'ArrowUp') return false
  if (part.rows.length > 0) part.goTo(part.rows.length - 1)
  else part.fold.focus()
  return true
}

/** @param {Part} part @param {import('./new.js').New} row @param {KeyboardEvent} e */
function inNew(part, row, e) {
  const { names, now } = row
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    if (names.length > 0) row.go((now + (e.key === 'ArrowDown' ? 1 : names.length - 1)) % names.length)
    return true
  }
  if (e.key !== 'Enter' && (e.key !== 'Tab' || e.shiftKey)) return false
  const name = row.taken()
  if (name !== '') part.addNew(name)
  else {
    part.stopNew()
    part.toText(e.key === 'Enter')
  }
  return true
}

/** @param {Part} part @param {RowView} view @param {HTMLElement} on @param {KeyboardEvent} e */
function inRow(part, view, on, e) {
  const { key } = e
  const n = part.rows.indexOf(view)
  const piece = /** @type {Piece | 'cross' | undefined} */ (on.dataset.part)
  const seat = piece === 'icon' || piece === 'name' ? piece : 'value'
  if (e.altKey) {
    if (key !== 'ArrowUp' && key !== 'ArrowDown') return false
    if (seat === 'name' && !part.rename(view.seen, true)) return true
    part.moveTo(view.seen, key === 'ArrowUp' ? n - 1 : n + 2, seat)
    return true
  }
  if ((e.shiftKey && key === 'F10') || key === 'ContextMenu') {
    choose(part, view)
    return true
  }
  if (piece === 'cross') return onCross(part, view, on, key)
  if (key === 'Enter' && piece !== 'icon' && piece !== 'pen' && !(on instanceof HTMLButtonElement)) return enter(part, view, on, n)
  if (key === 'F2' && view.row.type === 'link') {
    part.change(view)
    return true
  }
  if (e.shiftKey) return false
  const { first, last } = edges(on)
  if (key === 'Backspace' && view.kind === 'list' && seat === 'value' && first) {
    const { length } = view.row.items
    if (length > 0) part.dropFrom(view.seen, length - 1)
    return length > 0
  }
  // In a text of several lines the arrows are its own, but at its ends.
  const oneLine = !(on instanceof HTMLTextAreaElement) || on.scrollHeight < 1.5 * Number.parseFloat(getComputedStyle(on).minHeight)
  if (!isDate(on) && key === 'ArrowUp' && (oneLine || first)) {
    if (n > 0) part.goTo(n - 1, seat)
    return true
  }
  if (!isDate(on) && key === 'ArrowDown' && (oneLine || last)) {
    part.goTo(n + 1, seat)
    return true
  }
  if (key === 'ArrowRight' && (piece === 'icon' || (piece === 'name' && last))) {
    part.go(view, piece === 'icon' ? 'name' : 'value')
    return true
  }
  if (key === 'ArrowRight' && on instanceof HTMLAnchorElement) {
    view.at('pen')?.focus()
    return true
  }
  if (key === 'ArrowLeft' && piece !== 'icon' && (first || (!isText(on) && !isDate(on)))) {
    const cross = piece === 'value' ? view.crosses().at(-1) : undefined
    if (cross !== undefined) cross.focus()
    else part.go(view, piece === 'pen' ? 'value' : piece === 'name' || view.input === null ? 'icon' : 'name')
    return true
  }
  return false
}

/** @param {Part} part @param {RowView} view @param {HTMLElement} on @param {string} key */
function onCross(part, view, on, key) {
  const all = view.crosses()
  const n = all.indexOf(on)
  if (key === 'ArrowLeft') all[Math.max(0, n - 1)]?.focus()
  else if (key === 'ArrowRight') (all[n + 1] ?? view.at('value'))?.focus()
  else if (key === 'Backspace' || key === 'Delete') part.dropFrom(view.seen, n)
  else return false
  return true
}

/** @param {Part} part @param {RowView} view @param {HTMLElement} on @param {number} n */
function enter(part, view, on, n) {
  // It opens.
  if (on instanceof HTMLAnchorElement) return false
  if (on === view.input) {
    if (part.rename(view.seen, true)) part.go(view)
    return true
  }
  if (view.kind === 'list' && on instanceof HTMLInputElement && bare(on.value) !== '') {
    part.addTo(view.seen, on.value, true)
    return true
  }
  if (view.bad !== null) {
    on.blur()
    view.sayBad()
    return true
  }
  if (n + 1 < part.rows.length) part.goTo(n + 1)
  else part.beginNew()
  return true
}

/**
 * Escape puts back what was there, and once more it leaves to the text. It closes the find bar first, as in the text.
 * @param {Part | undefined} part
 */
export function escape(part) {
  if (!part?.hasKeys()) return false
  if (closeSearchPanel(part.view)) return true
  // Whether or not there is a text below, the key is used.
  const out = () => {
    if (!part.toText()) /** @type {HTMLElement} */ (document.activeElement).blur()
    return true
  }
  const on = document.activeElement
  // One that was just left is still to be written.
  if (part.new?.dom.contains(on)) return leaveNew(part)
  const view = part.rowOf(on)
  if (view === undefined || on === null) return out()
  if (on === view.input && view.input.value !== view.row.name) {
    view.putBack()
    return true
  }
  // Only what is in the field with the keys is taken back without a word.
  if (view.bad !== null && view.field?.el !== on) lose([view.bad], 'It was no number')
  if (view.asked) {
    part.keep(view)
    return true
  }
  if (on === view.input && view.said !== null) {
    view.putBack()
    return true
  }
  if (view.kind === 'list' && isText(on) && on.value !== '') {
    on.value = ''
    return true
  }
  if (view.bad !== null) {
    view.bad = null
    view.field?.put(view.row)
    view.say(null)
    if (!part.turn.typed) return true
  }
  if (part.turn.view === view && part.turn.typed) {
    part.putBack(view)
    return true
  }
  return out()
}

/** @param {Part} part */
function leaveNew(part) {
  const { view } = part
  const way = part.way()
  // It is dropped on purpose.
  forget(view)
  part.stopNew()
  if (way === 'add' && part.rows.length > 0) part.more?.focus()
  // The menu of `/` was opened on a line, and the dashes were typed on one: there the caret is still.
  else if (way !== 'add') {
    view.focus()
    view.dispatch({ scrollIntoView: true, annotations: isolateHistory.of('full') })
  } else if (!part.toText()) part.fold.focus()
  return true
}
