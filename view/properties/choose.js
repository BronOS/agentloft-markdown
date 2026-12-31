// The menu of a row, on its icon: its type, its place, and Delete.

import { mac } from '../follow.js'
import { icon, pop, unpop } from '../menu.js'
import { WORDS } from './row.js'
import { as, NEEDS } from './yaml.js'

/** @typedef {import('./part.js').Part} Part */
/** @typedef {import('./row.js').RowView} RowView */
/** @typedef {import('./yaml.js').Type} Type */
/** @typedef {import('../menu.js').Item} Item */

/** @type {readonly Type[]} */
const TYPES = ['text', 'list', 'number', 'checkbox', 'date', 'datetime']

/** The row whose menu is open, to know it from a second press on its icon, and what it said. */
/** @type {{ view: RowView, menu: HTMLElement, seen: import('./part.js').Seen } | null} */
let now = null
/** @param {RowView} view */
export const isChoosing = (view) => now?.view === view && now.menu.isConnected && now.menu.matches(':popover-open')

/** The menu goes when its row is another one now, or says something else: it was opened for what was there. @param {Part} part */
export function closeStale(part) {
  if (now !== null && now.view.part === part && !part.holds(now.seen)) unpop()
}

/** @param {Part} part @param {RowView} view */
export function choose(part, view) {
  const { row } = view
  const n = part.rows.indexOf(view)
  const seen = part.seen(view)
  /** Should a press come all the same. @param {() => void} act */
  const still = (act) => () => (part.holds(seen) ? act() : part.stale(view))
  // Others may come and go above it while the menu is open.
  const to = (/** @type {number} */ by) => still(() => part.moveTo(view, part.rows.indexOf(view) + by, 'icon'))
  const plain = row.type === 'raw' || row.type === 'comment'
  // An address is a text that opens; and while a value does not fit, no type is the one that it is.
  const is = view.asked ? null : row.type === 'link' || view.type === 'empty' ? 'text' : view.type
  /** @type {Item[]} */
  const types = TYPES.map((type) => ({
    icon: type,
    words: /** @type {string} */ (WORDS[type]),
    on: type === is,
    ...(type !== is && as(row, type) === undefined ? { hint: `needs ${NEEDS[/** @type {keyof typeof NEEDS} */ (type)]}` } : {}),
    press: still(() => type !== is && part.turnTo(view, type)),
  }))
  const alt = mac ? '⌥' : 'Alt+'
  const { left, bottom } = view.icon.getBoundingClientRect()
  view.icon.setAttribute('aria-expanded', 'true')
  const menu = pop({ left, bottom: bottom - 2 }, view.label(), false, [
    ...(plain ? [{ icon: /** @type {const} */ ('pen'), words: 'Edit in Source', press: still(() => part.toSource(view)) }] : types),
    { icon: 'goup', words: 'Move up', key: [`${alt}↑`, 'Alt+ArrowUp'], off: n === 0, apart: true, press: to(-1) },
    {
      icon: 'godown', words: 'Move down', key: [`${alt}↓`, 'Alt+ArrowDown'], off: n === part.rows.length - 1,
      press: to(2),
    },
    { icon: 'trash', words: 'Delete', danger: true, apart: true, press: still(() => part.remove(view)) },
  ], () => {
    if (now?.menu !== menu) return
    now = null
    view.icon.setAttribute('aria-expanded', 'false')
  })
  now = { view, menu, seen }
  // The two arrows of the mock-up.
  menu.querySelectorAll('.al-i').forEach((svg) => {
    const words = svg.nextElementSibling?.textContent
    if (words !== 'Move up' && words !== 'Move down') return
    const chev = icon('chev')
    if (words === 'Move up') chev.style.rotate = '180deg'
    svg.replaceWith(chev)
  })
}
