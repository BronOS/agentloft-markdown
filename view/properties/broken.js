// Properties whose YAML cannot be read: the reason, and the text itself to repair it in.

import { icon } from '../menu.js'
import { button, LETTERS, make, onTyping, setText } from './fields.js'
import { lose } from './say.js'
import { own } from './state.js'

/** @typedef {import('./part.js').Part} Part */

export class Broken {
  /** @param {Part} part */
  constructor(part) {
    this.part = part
    this.said = ''
    this.typed = false
    /** @type {import('./yaml.js').Read | null} */
    this.read = null
    this.notice = make('div', 'al-notice', { role: 'status' })
    this.el = make('textarea', 'md-broken-text', { ...LETTERS, rows: '1', 'aria-label': 'Properties, as written', 'data-part': 'yaml' })
    this.el.readOnly = part.fixed
    this.dom = make('div', '', {}, this.notice, this.el)
    this.el.addEventListener('focus', () => { this.typed = false })
    // A word is chosen for the text that was there when it was begun.
    let begun = ''
    this.el.addEventListener('compositionstart', () => { begun = part.is.text })
    onTyping(this.el, (word) => {
      if (word === null || begun === part.is.text) return this.write()
      lose([word])
      if (this.read !== null) this.el.value = part.is.text.slice(this.read.inner.from, this.read.inner.to)
    })
  }

  hasKeys() {
    return document.activeElement === this.el
  }

  /** @param {import('./yaml.js').Read} read */
  show(read) {
    this.read = read
    setText(this.el, this.part.is.text.slice(read.inner.from, read.inner.to))
    const { wrong } = read
    const said = wrong === null ? '' : `Line ${wrong.line}: ${wrong.why}.`
    if (said === this.said && this.notice.firstChild !== null) return
    this.said = said
    const [title, text] = wrong === null ? ['They can be read again', 'Leave the text to see the rows.']
      : ['These properties cannot be read', said]
    const words = make('div', 'al-notice-text', {}, make('b', '', {}, title), make('span', '', {}, text))
    if (wrong !== null && !this.part.fixed) {
      const { from, to } = this.part.view.state.doc.line(wrong.line)
      words.append(make('div', 'al-notice-actions', {},
        button('al-small', 'Edit in Source', () => this.part.toSource(/** @type {any} */ ({ row: { from, to } })))))
    }
    this.notice.dataset.tone = wrong === null ? 'ok' : 'warn'
    this.notice.replaceChildren(icon(wrong === null ? 'ok' : 'warn'), words)
  }

  /** Only what is another one changes in the file. */
  write() {
    const { part, read } = this
    const { view } = part
    if (read === null || !part.isNow()) return
    const [was, now] = [part.is.text.slice(read.inner.from, read.inner.to), this.el.value]
    const most = Math.min(was.length, now.length)
    let a = 0
    while (a < most && was[a] === now[a]) a++
    let z = 0
    while (z < most - a && was.at(-1 - z) === now.at(-1 - z)) z++
    const { doc } = view.state
    const from = read.inner.from + a
    view.dispatch({
      changes: { from, to: read.inner.to - z, insert: now.slice(a, now.length - z) },
      selection: { anchor: from + now.length - z - a },
      userEvent: this.typed ? 'input.type.compose' : 'input.type',
      annotations: own.of(true),
    })
    if (view.state.doc === doc) setText(this.el, was)
    else this.typed = true
    part.fit([this.el])
  }

  /** The document's selection is in it. @param {{ anchor: number, head: number }} at */
  take({ anchor, head }) {
    const from = this.read?.inner.from ?? 0
    const at = (/** @type {number} */ pos) => Math.max(0, Math.min(this.el.value.length, pos - from))
    this.el.focus({ preventScroll: true })
    this.el.setSelectionRange(Math.min(at(anchor), at(head)), Math.max(at(anchor), at(head)))
    return true
  }
}
