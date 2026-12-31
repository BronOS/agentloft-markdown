// The outline: a menu of the document's headings that goes to one, with a mark at the one in sight.

import * as sdk from '/sdk/1/editor.js'
import { headingAfter, watch } from './held.js'
import { goTo, headings, TOP, wordsOf } from './live/headings.js'
import { asMenu, isOpen } from './menu.js'

const { forceParsing } = sdk.language

/** @typedef {import('./live/headings.js').Heading} Heading */
/** @typedef {import('/sdk/1/editor.js').view.EditorView} View */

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
  const items = asMenu(menu)
  /** The file may change while the menu is open. @type {ReturnType<typeof watch> | null} */
  let since = null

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
      const at = since && headingAfter(since, view.state.doc, heading.at)
      menu.hidePopover()
      // One that is gone leads nowhere.
      if (at !== null) goTo(view, { ...heading, words: heading.words + at - heading.at })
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
    since?.stop()
    since = open ? watch(view) : null
    if (open) fill()
  })
  menu.addEventListener('toggle', () => {
    if (!isOpen(menu)) return
    const here = items().find((i) => i.hasAttribute('aria-current')) ?? menu
    here.focus()
  })
}
