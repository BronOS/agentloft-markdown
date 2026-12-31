// The page of one Markdown file: the SDK's editor, which reads the file and hands over what is typed, with what this plugin draws in it.
// The text in the editor is always the file.

import { view } from '/sdk/1/view.js'
// As a namespace: see `modes.js`.
import * as sdk from '/sdk/1/editor.js'
import { keysIn } from './bar.js'
import { carrying } from './carry.js'
import { mac } from './follow.js'
import { press as format } from './format.js'
import { outline } from './outline.js'
import { begin, modes, next, other, showAs } from './modes.js'

/** @typedef {import('./modes.js').Mode} Mode */

const page = /** @type {HTMLElement} */ (document.getElementById('page'))
const tools = /** @type {HTMLElement} */ (document.getElementById('tools'))
const text = /** @type {HTMLElement} */ (document.getElementById('text'))
const heads = /** @type {HTMLButtonElement} */ (document.getElementById('outline'))
const switches = /** @type {HTMLElement[]} */ ([...tools.querySelectorAll('[data-to]')])

/** The switch stands over the text, and below the find bar when that is open. */
const belowPanels = sdk.view.EditorView.updateListener.of((u) => {
  if (!u.geometryChanged) return
  u.view.requestMeasure({
    key: tools,
    read: (v) => v.scrollDOM.offsetTop,
    write: (top) => tools.style.setProperty('--below', `${top}px`),
  })
})

await view.ready
// Every view with the host `file` has one.
const file = /** @type {import('/sdk/1/view.js').OpenFile} */ (view.file)
// No field of the manifest can say which agentloft a plugin needs.
if (typeof file.picture === 'function') open()
else tooOld()

function tooOld() {
  const notice = document.createElement('div')
  notice.className = 'al-notice old'
  notice.setAttribute('role', 'alert')
  const words = document.createElement('div')
  words.className = 'al-notice-text'
  const [what, how] = [document.createElement('b'), document.createElement('span')]
  what.textContent = 'This plugin needs agentloft 0.12.0 or newer'
  how.textContent = 'Update agentloft to see the file here. Until then “Open with…” above opens it in another editor.'
  words.append(what, how)
  notice.append(words)
  page.replaceChildren(notice)
}

function open() {
  let now = begin(file.kept)
  const press = () => {
    for (const b of switches) b.setAttribute('aria-pressed', String(b.dataset.to === now.mode))
    heads.disabled = now.mode === 'source'
  }
  const noted = carrying(file)
  const extensions = [modes(now.mode, file), noted.plugin, belowPanels]
  const editor = sdk.createEditor(text, { file: noted.file, lineNumbers: false, extensions })

  /** @param {Mode} mode */
  const show = (mode) => {
    if (mode === now.mode) return
    now = next(now, mode)
    showAs(editor.view, mode)
    press()
    // For the page that comes when the connection was away. A window that is loaded anew starts in Live.
    file.keep(now)
  }

  for (const b of switches) {
    b.addEventListener('click', (e) => {
      show(/** @type {Mode} */ (b.dataset.to))
      // After a click the keys go to the text; who pressed it with a key stays on it.
      if (e.detail > 0) editor.focus()
    })
  }
  const source = /** @type {HTMLElement} */ (tools.querySelector('[data-to=source]'))
  source.title += mac ? ' (⌘E)' : ' (Ctrl+E)'
  source.setAttribute('aria-keyshortcuts', mac ? 'Meta+E' : 'Control+E')
  // Wherever on the page the keys are, the switch and the find bar too. The letter by its place when the layout has no Latin one.
  addEventListener('keydown', (e) => {
    const letter = /^[a-z]$/i.test(e.key) ? e.key.toLowerCase() : e.code === 'KeyE' ? 'e' : ''
    if (letter !== 'e' || e.shiftKey || e.altKey || e.metaKey !== mac || e.ctrlKey === mac) return
    e.preventDefault()
    e.stopPropagation()
    if (!e.repeat) show(other(now))
  }, { capture: true })
  // The key is agentloft's left panel wherever this says no.
  file.onBold(() => {
    const cell = keysIn(editor.view)
    return cell !== undefined && format(editor.view, 'bold', cell)
  })
  outline(heads, /** @type {HTMLElement} */ (document.getElementById('headings')), editor.view)
  press()
  tools.hidden = false
}
