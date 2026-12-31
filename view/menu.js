// What all menus of the page have: the keys, the mouse, Esc, and one that comes up beside a word of the text.

import { view as page } from '/sdk/1/view.js'

/** @param {HTMLElement} menu */
export const isOpen = (menu) => menu.matches(':popover-open')

/** Esc for the menu that is open: only one is at a time. @type {{ menu: HTMLElement, dispose(): void } | null} */
let esc = null

/** Makes a menu of an element with the attribute `popover`. @param {HTMLElement} menu @returns {() => HTMLElement[]} its items */
export function asMenu(menu) {
  const items = () => /** @type {HTMLElement[]} */ ([...menu.children].filter((e) => e.matches('[role^=menuitem]:not(:disabled)')))
  menu.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') return menu.hidePopover()
    if (e.metaKey || e.ctrlKey || e.altKey) return
    const all = items()
    const now = all.findIndex((i) => i === document.activeElement)
    const to = { ArrowDown: (now + 1) % all.length, ArrowUp: (now > 0 ? now : all.length) - 1, Home: 0, End: all.length - 1 }[e.key]
    if (to === undefined) return
    e.preventDefault()
    all[to]?.focus()
  })
  // The one under the mouse is the one with the keys.
  menu.addEventListener('pointermove', (e) => {
    const item = e.target instanceof Element ? e.target.closest('.al-mi') : null
    if (item instanceof HTMLElement && item !== document.activeElement) item.focus({ preventScroll: true })
  })
  menu.addEventListener('beforetoggle', (e) => {
    if (e.newState !== 'open') {
      if (esc?.menu !== menu) return
      esc.dispose()
      esc = null
      return
    }
    // One that another took the place of is gone without a word.
    esc?.dispose()
    // Else the key would close the overlay that the file is in.
    const asked = page.onEscape(() => {
      if (!menu.isConnected || !isOpen(menu)) return false
      menu.hidePopover()
      return true
    })
    esc = { menu, dispose: () => asked.dispose() }
  })
  return items
}

const PATHS = {
  file: 'M7 4h7l4 4v12H7zM14 4v4h4',
  fileplus: 'M12 20H7V4h7l4 4v4M14 4v4h4M17 15v6M14 18h6',
  pen: 'M4 20l4-1 11-11-3-3L5 16zM14 6l3 3',
  globe: 'M12 3a9 9 0 100 18 9 9 0 000-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',
  grip: 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01',
  plus: 'M12 5v14M5 12h14',
  trash: 'M5 7h14M9 7V4h6v3M6 7l1 13h10l1-13',
  fit: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  goleft: 'M19 12H5M11 6l-6 6 6 6',
  goright: 'M5 12h14M13 6l6 6-6 6',
  goup: 'M12 19V5M6 11l6-6 6 6',
  godown: 'M12 5v14M6 13l6 6 6-6',
  left: 'M4 6h16M4 12h10M4 18h13',
  center: 'M4 6h16M7 12h10M5.5 18h13',
  right: 'M4 6h16M10 12h10M7 18h13',
  link: 'M10 14a4 4 0 006 0l3-3a4 4 0 00-6-6l-1 1M14 10a4 4 0 00-6 0l-3 3a4 4 0 006 6l1-1',
  chev: 'M6 9l6 6 6-6',
  close: 'M6 6l12 12M18 6L6 18',
  warn: 'M12 4l9 16H3zM12 10v4M12 17h.01',
  ok: 'M5 12.5l4.5 4.5L19 7.5',
  text: 'M5 7h14M5 12h14M5 17h9',
  list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  number: 'M10 5L8 19M17 5l-2 14M5 10h15M4 15h15',
  checkbox: 'M5 5h14v14H5zM8.5 12l2.5 2.5 4.5-5',
  date: 'M5 6h14v14H5zM5 10h14M9 4v4M15 4v4',
  datetime: 'M12 4a8 8 0 100 16 8 8 0 000-16zM12 8v4l3 2',
  tags: 'M4 5h7l9 9-6 6-10-9zM8 9h.01',
  aliases: 'M5 18v-4a4 4 0 014-4h10M15 6l4 4-4 4',
  raw: 'M9 4c-3 0-3 2-3 4s0 4-2 4c2 0 2 2 2 4s0 4 3 4M15 4c3 0 3 2 3 4s0 4 2 4c-2 0-2 2-2 4s0 4-3 4',
  comment: 'M5 5h14v10H10l-4 4v-4H5z',
}
/** @typedef {keyof typeof PATHS} Icon */
/** agentloft's own pictures, drawn as there. @param {Icon} name */
export function icon(name) {
  const SVG = 'http://www.w3.org/2000/svg'
  const [svg, path] = [document.createElementNS(SVG, 'svg'), document.createElementNS(SVG, 'path')]
  svg.setAttribute('class', 'al-i')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('aria-hidden', 'true')
  path.setAttribute('d', PATHS[name])
  svg.append(path)
  return svg
}

/**
 * @typedef {object} Item
 * @property {Icon} icon
 * @property {string} words
 * @property {() => void} press
 * @property {boolean} [off] it can do nothing here
 * @property {boolean} [on] of several, whether it is the one that is so now
 * @property {string} [hint] what else is to be known of it
 * @property {[string, string]} [key] the key that does the same, as it is shown and as a program reads it
 * @property {boolean} [danger]
 * @property {boolean} [apart] a line above it parts it from the others
 */

/** Of the last one: a second click takes its place. @type {HTMLElement | null} */
let last = null

/**
 * A small menu below a word of the text; without items it only says something.
 * @param {{ left: number, bottom: number }} spot @param {string} words what it is about @param {boolean} seen the words are shown too
 * @param {Item[]} items @param {() => void} [closed] the menu is gone, whatever was pressed
 */
export function pop(spot, words, seen, items, closed) {
  last?.remove()
  const menu = last = document.createElement('div')
  menu.className = 'al-menu md-pop'
  menu.popover = 'auto'
  menu.tabIndex = -1
  menu.setAttribute('role', items.length > 0 ? 'menu' : 'status')
  if (items.length > 0) menu.setAttribute('aria-label', words)
  if (seen) {
    const line = document.createElement('p')
    line.textContent = words
    menu.append(line)
  }
  for (const { icon: name, words: label, press, off = false, on, hint, key, danger = false, apart = false } of items) {
    const [item, text] = [document.createElement('button'), document.createElement('span')]
    item.type = 'button'
    item.className = danger ? 'al-mi al-danger' : 'al-mi'
    item.setAttribute('role', on === undefined ? 'menuitem' : 'menuitemradio')
    if (on !== undefined) item.setAttribute('aria-checked', String(on))
    item.disabled = off
    item.tabIndex = -1
    text.className = 'al-lbl'
    text.textContent = item.title = label
    item.append(icon(name), text)
    for (const [what, words] of [['al-hint', hint], ['al-key al-hint', key?.[0]]]) {
      if (words === undefined) continue
      const part = document.createElement('span')
      part.className = /** @type {string} */ (what)
      part.textContent = words
      if (words === key?.[0]) part.setAttribute('aria-hidden', 'true')
      item.append(part)
    }
    if (key !== undefined) item.setAttribute('aria-keyshortcuts', key[1])
    if (apart) {
      const rule = document.createElement('hr')
      rule.setAttribute('aria-hidden', 'true')
      menu.append(rule)
    }
    item.addEventListener('click', () => {
      menu.hidePopover()
      press()
    })
    menu.append(item)
  }
  const all = asMenu(menu)
  menu.addEventListener('toggle', (e) => {
    if (e.newState !== 'closed') return
    menu.remove()
    closed?.()
  })
  document.getElementById('page')?.append(menu)
  menu.showPopover()
  /** @param {number} at @param {number} size @param {number} room */
  const inside = (at, size, room) => Math.max(8, Math.min(at, room - size - 8))
  menu.style.left = `${inside(spot.left, menu.offsetWidth, innerWidth)}px`
  menu.style.top = `${inside(spot.bottom + 6, menu.offsetHeight, innerHeight)}px`
  // Of one that is chosen among others the keys begin at it, when it is what the menu begins with.
  ;(items[0]?.on === undefined ? all()[0] : all().find((i) => i.matches('[aria-checked=true]')) ?? all()[0])?.focus()
  return menu
}

/** What a click opened stands beside its word no longer. */
export const unpop = () => last?.isConnected && isOpen(last) && last.hidePopover()
