// The outline: a menu of the document's headings that goes to one, with a mark at the one in sight.

import * as sdk from '/sdk/1/editor.js'
import { view as page } from '/sdk/1/view.js'
import { headings, wordsOf } from './live/headings.js'

const { EditorView } = sdk.view
const { forceParsing } = sdk.language

/** @typedef {import('./live/headings.js').Heading} Heading */
/** @typedef {import('/sdk/1/editor.js').view.EditorView} View */

/** Where a heading that one goes to comes to stand, from the top: below the switch, which lies over the text. */
const TOP = 46

/**
 * The heading whose part one is in: the caret's while that is on the screen, else the part at the top of the screen.
 * @param {View} view @param {readonly Heading[]} all
 */
function inSight(view, all) {
  const { head } = view.state.selection.main
  const { top, bottom } = view.scrollDOM.getBoundingClientRect()
  const line = view.lineBlockAt(head)
  const y = view.documentTop + line.top
  const pos = y + line.height > top && y < bottom ? head : view.lineBlockAtHeight(top + TOP + 4 - view.documentTop).from
  return all.findLast((h) => h.at <= pos) ?? all[0]
}

/** @param {HTMLElement} opener its button @param {HTMLElement} menu the button's popover @param {View} view */
export function outline(opener, menu, view) {
  const items = () => /** @type {HTMLElement[]} */ ([...menu.children].filter((e) => e.role === 'menuitem'))
  const isOpen = () => menu.matches(':popover-open')

  /** @param {Heading} heading @param {string} name @param {boolean} here */
  const row = (heading, name, here) => {
    const [item, words] = [document.createElement('button'), document.createElement('span')]
    item.type = 'button'
    item.className = 'al-mi'
    item.setAttribute('role', 'menuitem')
    item.tabIndex = -1
    item.style.setProperty('--level', String(heading.level))
    if (here) item.setAttribute('aria-current', 'true')
    words.className = 'al-lbl'
    words.textContent = item.title = name
    item.append(words)
    item.addEventListener('click', () => {
      menu.hidePopover()
      view.focus()
      const effects = EditorView.scrollIntoView(heading.words, { y: 'start', yMargin: TOP })
      view.dispatch({ selection: { anchor: heading.words }, effects })
    })
    return item
  }
  const fill = () => {
    forceParsing(view, view.state.doc.length, 500)
    const all = headings(view.state).map((h) => ({ ...h, name: wordsOf(view.state, h) })).filter((h) => h.name !== '')
    const here = inSight(view, all)
    if (all.length > 0) return menu.replaceChildren(...all.map((h) => row(h, h.name, h === here)))
    const none = document.createElement('p')
    none.textContent = 'No headings yet. A line that begins with # is one.'
    menu.replaceChildren(none)
  }

  menu.addEventListener('beforetoggle', (e) => {
    const open = e.newState === 'open'
    opener.setAttribute('aria-expanded', String(open))
    if (open) fill()
  })
  menu.addEventListener('toggle', () => {
    if (!isOpen()) return
    const here = items().find((i) => i.hasAttribute('aria-current')) ?? menu
    here.focus()
  })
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
  // Else the key would close the overlay that the file is in.
  page.onEscape(() => {
    if (!isOpen()) return false
    menu.hidePopover()
    return true
  })
}
