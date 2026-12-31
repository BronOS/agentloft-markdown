// The page of one Markdown file: the SDK's editor, which reads the file and hands over what is typed, with what this plugin draws in it.
// The text in the editor is always the file.

import { view } from '/sdk/1/view.js'
// As a namespace: see `modes.js`.
import * as sdk from '/sdk/1/editor.js'
import { keysIn } from './bar.js'
import { tooBig } from './big.js'
import { carrying } from './carry.js'
import { mac } from './follow.js'
import { press as format } from './format.js'
import { watching } from './held.js'
import { outline } from './outline.js'
import { begin, modes, next, other, showAs } from './modes.js'
import { hidden, remember } from './properties/fold.js'
import { around, setProps } from './properties/state.js'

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

/** @param {'alert' | 'status'} role @param {string} what @param {string} why */
function noticeOf(role, what, why) {
  const notice = document.createElement('div')
  notice.className = 'al-notice'
  notice.setAttribute('role', role)
  const words = document.createElement('div')
  words.className = 'al-notice-text'
  for (const [tag, text] of [['b', what], ['span', why]]) {
    const part = document.createElement(/** @type {string} */ (tag))
    part.textContent = /** @type {string} */ (text)
    words.append(part)
  }
  notice.append(words)
  return { notice, words }
}

function tooOld() {
  const { notice } = noticeOf('alert', 'This plugin needs agentloft 0.12.0 or newer',
    'Update agentloft to see the file here. Until then “Open with…” above opens it in another editor.')
  notice.classList.add('old')
  page.replaceChildren(notice)
}

function open() {
  let now = begin(file.kept)
  const press = () => {
    for (const b of switches) b.setAttribute('aria-pressed', String(b.dataset.to === now.mode))
    heads.disabled = now.mode === 'source'
  }
  /** The person said how the file is shown: on the page before this one, or while the text was still coming. */
  let chosen = /** @type {any} */ (file.kept)?.mode !== undefined
  /** Whether the properties are folded in this file; null until that is known. @type {boolean | null} */
  let shut = /** @type {any} */ (file.kept)?.shut ?? null
  // For the page that comes when the connection was away. A window that is loaded anew starts in Live.
  const keep = () => file.keep({ ...(chosen ? now : {}), ...(shut === null ? {} : { shut }) })
  /** Why the file is shown as source, until the person shows it another way. @type {HTMLElement | null} */
  let why = null
  /** A text that Live is slow with is shown as source, unless they chose how it is shown. It is their choice then too. */
  const sized = new Proxy(file, {
    get: (of, name) => (name !== 'text' ? Reflect.get(of, name) : async (/** @type {Parameters<typeof file.text>} */ ...how) => {
      const got = await file.text(...how)
      const big = chosen ? null : tooBig(got)
      // Before the editor has the text, so that none of it is drawn twice.
      if (big !== null) asSource(big)
      shut = await hidden(got, shut)
      if (shut !== null) keep()
      if (shut) editor.view.dispatch({ effects: setProps.of({ shut }) })
      return got
    }),
  })
  const noted = carrying(sized)
  const beside = around.of({
    source(from, to) {
      show('source')
      editor.view.dispatch({ selection: { anchor: from, head: to }, effects: sdk.view.EditorView.scrollIntoView(from, { y: 'center' }) })
      editor.focus()
    },
    folded(is) {
      shut = is
      keep()
      remember(is)
    },
  })
  const extensions = [modes(now.mode, file), beside, noted.plugin, watching, belowPanels]
  const editor = sdk.createEditor(text, { file: noted.file, lineNumbers: false, extensions })

  /** @param {Mode} mode */
  const show = (mode) => {
    chosen = true
    if (mode === now.mode) return
    why?.remove()
    why = null
    now = next(now, mode)
    showAs(editor.view, mode)
    press()
    keep()
  }

  /** @param {{ what: string, why: string }} big */
  const asSource = (big) => {
    now = next(now, 'source')
    showAs(editor.view, 'source')
    press()
    const { notice, words } = noticeOf('status', big.what, big.why)
    notice.dataset.tone = 'info'
    notice.insertAdjacentHTML('afterbegin', '<svg class="al-i" viewBox="0 0 24 24" aria-hidden="true">'
      + '<path d="M12 3a9 9 0 100 18 9 9 0 000-18zM12 11v6M12 7.5h.01" /></svg>')
    const actions = document.createElement('div')
    actions.className = 'al-notice-actions'
    const live = document.createElement('button')
    live.type = 'button'
    live.tabIndex = 0
    live.className = 'al-small'
    live.textContent = 'Show it live'
    live.addEventListener('click', () => {
      show('live')
      // The button that had the keys is gone.
      editor.focus()
    })
    actions.append(live)
    words.append(actions)
    why = document.createElement('div')
    why.className = 'why'
    why.append(notice)
    text.before(why)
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
  // The browser would look only for what is on the screen.
  tools.addEventListener('keydown', (e) => {
    if (e.key.toLowerCase() !== 'f' || e.shiftKey || e.altKey || e.metaKey !== mac || e.ctrlKey === mac) return
    e.preventDefault()
    sdk.search.openSearchPanel(editor.view)
  })
  // The key is agentloft's left panel wherever this says no.
  file.onBold(() => {
    const cell = keysIn(editor.view)
    return cell !== undefined && format(editor.view, 'bold', cell)
  })
  outline(heads, /** @type {HTMLElement} */ (document.getElementById('headings')), editor.view)
  press()
  tools.hidden = false
}
