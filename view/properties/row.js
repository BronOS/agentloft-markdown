// One property on the page: the icon of its type, its name, its value, and a line below when something does not fit.

import { meaningOf } from '../links.js'
import { icon } from '../menu.js'
import { button, FIELDS, LETTERS, make, onTyping, setText } from './fields.js'
import { bare, NEEDS } from './yaml.js'

/** @typedef {import('./yaml.js').Row} Row */
/** @typedef {import('./fields.js').Kind} Kind */
/** @typedef {import('./part.js').Part} Part */
/** @typedef {'icon' | 'name' | 'value' | 'pen'} Piece */

/** What the types are called. @type {Record<string, string>} */
export const WORDS = {
  text: 'Text', list: 'List', number: 'Number', checkbox: 'Checkbox', date: 'Date', datetime: 'Date and time', link: 'Link',
  raw: 'Written as YAML', comment: 'Comment', empty: 'Text',
}

/** The icon of a type; two lists have one of their own. @param {string} type @param {string} [name] @returns {import('../menu.js').Icon} */
export const iconOf = (type, name = '') =>
  /** @type {import('../menu.js').Icon} */ (type === 'list' && (name === 'tags' || name === 'aliases') ? name : type === 'empty' ? 'text' : type)

/** @param {string} text @param {string} label @param {() => void} press */
export function sayLine(text, label, press) {
  const words = make('span', '', {}, text)
  return make('div', 'md-say', { role: 'status' }, icon('warn'), words, button('al-small', label, press))
}

export class RowView {
  /** @param {Part} part @param {Row} row */
  constructor(part, row) {
    this.part = part
    /** What the file has; its place is always the one of now. */
    this.row = row
    /** What one sees of it now. An act begins with this, and `Part.edit` asks for it. @type {import('./part.js').Seen} */
    this.seen = { view: this, text: '' }
    this.fixed = part.fixed
    /** Its type as it is shown, which is what somebody chose while the value does not fit it. */
    this.type = ''
    /** The value does not fit the type that was chosen. */
    this.asked = false
    /** What is typed here and is no number: the file has what was there before. @type {string | null} */
    this.bad = null
    /** Where an address goes; null when it is none that opens. @type {import('../links.js').Meaning | null} */
    this.meaning = null
    this.known = ''
    /** What is shown is not what the file has: somebody types here. */
    this.late = false
    /** How it was when that was said. */
    this.typed = ''
    /** @type {Kind | null} */
    this.kind = null
    /** @type {import('./fields.js').Field | null} */
    this.field = null
    /** @type {HTMLElement | null} */
    this.said = null
    this.dom = make('div', 'md-pr', { role: 'group' })
    this.icon = this.fixed ? make('span', 'md-type') : button('md-type', '', () => {}, false)
    this.dom.append(this.icon)
    if (!this.fixed) {
      this.icon.dataset.part = 'icon'
      this.icon.setAttribute('aria-haspopup', 'menu')
      this.icon.setAttribute('aria-expanded', 'false')
    }
    /** @type {HTMLElement | null} */
    this.name = null
    /** Where the keys can be. @type {HTMLInputElement | null} */
    this.input = null
    if (row.name !== '' || row.key.to > row.key.from) {
      if (this.fixed) this.name = make('div', 'md-name')
      else {
        const input = this.name = this.input = make('input', 'md-name', { ...LETTERS, 'data-part': 'name' })
        onTyping(input, () => {
          input.removeAttribute('aria-invalid')
          if (this.bad === null && !this.asked) this.say(null)
        })
      }
      this.dom.append(this.name)
    } else this.dom.classList.add('md-wide')
  }

  /** What changes the look of a row, in one word. @param {Row} row @param {string} type @param {boolean} asked @param {boolean} edit */
  static signOf = (row, type, asked, edit) =>
    JSON.stringify([row.type, row.name, row.value, row.quote, row.items.map((i) => i.value), type, asked, edit])

  /**
   * @param {Row} row @param {string} type @param {boolean} asked @param {boolean} edit @param {boolean} own what changed was typed here
   */
  show(row, type, asked, edit, own) {
    const sign = RowView.signOf(row, type, asked, edit)
    const was = this.row
    this.row = row
    if (sign === this.known && !this.late) return
    // Nor when all the others are drawn anew, while the keys are here still.
    if (own || (this.late && sign === this.typed && this.part.turn.view === this)) {
      this.typed = sign
      // Under the hands nothing is drawn anew: a `3` that begins a text is no number yet.
      this.late = true
      if (this.asked && !asked) this.say(null)
      this.asked = asked
      return
    }
    this.known = sign
    this.late = false
    this.type = type
    this.asked = asked
    if (row.value !== was.value || type !== 'number') this.bad = null
    this.meaning = row.type === 'link' ? meaningOf(row.value, true) : null
    const label = this.label()
    this.dom.setAttribute('aria-label', label)
    this.icon.replaceChildren(icon(iconOf(row.type === 'raw' || row.type === 'comment' ? row.type : type, row.name)))
    this.icon.title = this.fixed ? WORDS[type] ?? '' : `${WORDS[type]}. Click for the menu, drag to move`
    if (!this.fixed) this.icon.setAttribute('aria-label', `${label}: ${WORDS[type]}. Type, move or delete`)
    if (this.input !== null) {
      // One that is being typed stays, whoever writes to the file meanwhile.
      if (document.activeElement !== this.input || this.input.value === was.name) setText(this.input, row.name)
      this.input.setAttribute('aria-label', `Name of ${row.name}`)
    } else if (this.name !== null) this.name.textContent = row.name
    if (this.name !== null) this.name.title = row.name
    const kind = this.kindOf(type, edit)
    if (kind !== this.kind || this.field === null) {
      const field = FIELDS[kind](this)
      if (this.field === null) this.dom.append(field.dom)
      else this.field.dom.replaceWith(field.dom)
      this.kind = kind
      this.field = field
    }
    this.field.put(row)
    // Where an address opens its own words are its name.
    const named = kind === 'raw' ? `${label}, as written` : kind === 'list' ? `Add to ${label}` : label
    if (kind !== 'link') this.field.el?.setAttribute('aria-label', named)
    this.sayAsked()
  }

  label = () => this.row.name || (this.row.type === 'comment' ? 'Comment' : 'As written')

  /** @param {string} type @param {boolean} edit @returns {Kind} */
  kindOf(type, edit) {
    if (type === 'raw' || type === 'comment') return 'raw'
    if (type === 'list' || type === 'checkbox') return type
    if (type === 'link' && this.meaning?.kind === 'web' && !edit) return 'link'
    if (this.fixed) return 'still'
    return type === 'number' || type === 'date' || type === 'datetime' ? type : 'text'
  }

  /** That the value does not fit, or what was typed. */
  sayAsked() {
    const { row, type } = this
    if (this.asked) {
      const { was = '' } = this.part.is.ask ?? {}
      const words = `“${was.length > 40 ? `${was.slice(0, 40)}…` : was}” is not ${NEEDS[/** @type {keyof typeof NEEDS} */ (type)]}. `
        + `The file keeps it until you give ${type === 'checkbox' ? 'the box a tick' : 'one'}.`
      const keeps = WORDS[row.type === 'link' ? 'text' : row.type]?.toLowerCase()
      this.say(sayLine(words, `Keep the ${keeps}`, () => this.part.keep(this)))
    } else if (this.bad === null) this.say(null)
  }

  /** @param {HTMLElement | null} line */
  say(line) {
    this.said?.remove()
    this.said = line
    if (line !== null) this.dom.append(line)
    this.dom.classList.toggle('md-asks', line !== null)
  }

  /** What was typed is no number, and the keys are elsewhere now. */
  sayBad() {
    const { bad, row } = this
    if (bad === null) return
    this.say(sayLine(`“${bad}” is not a number. The file still has ${row.value || 'nothing here'}.`, 'Make it text', () => {
      this.part.makeText(this.part.begunOf(this), bad)
    }))
  }

  /** @param {string} name what is there already */
  sayTaken(name) {
    this.input?.setAttribute('aria-invalid', 'true')
    this.say(sayLine(`There is already a “${name}” here.`, 'Put the name back', () => {
      this.putBack()
      this.input?.focus()
    }))
  }

  /** What is typed here and not in the file: a name, a value for a list, a number that is none. */
  drafts() {
    const name = this.input !== null && this.input.value !== this.row.name ? bare(this.input.value) : ''
    return [name, this.bad ?? '', this.listed()].filter(Boolean)
  }

  /** Whether the file has it here. @param {string} words */
  has = (words) => [this.row.name, this.row.value, ...this.row.items.map((i) => i.value)].includes(words)

  /** What is typed for a list, and not among its values yet. */
  listed() {
    const el = this.kind === 'list' ? this.field?.el : null
    return el instanceof HTMLInputElement ? bare(el.value) : ''
  }

  /** The name as the file has it. */
  putBack() {
    if (this.input === null) return
    this.input.value = this.row.name
    this.input.removeAttribute('aria-invalid')
    if (!this.asked && this.bad === null) this.say(null)
  }

  /** What is typed goes to the file, and more of it is the same step back. @param {string} yaml @param {string} typed */
  write = (yaml, typed) => this.part.write(this.part.begunOf(this), yaml, typed)
  /** One act. @param {string} yaml */
  set = (yaml) => this.part.set(this.part.begunOf(this), yaml)

  /** What gets the keys. @param {Piece} piece @returns {HTMLElement | null} */
  at(piece) {
    if (piece === 'icon') return this.fixed ? null : this.icon
    if (piece === 'name') return this.input
    return this.dom.querySelector(`[data-part=${piece}]`)
  }

  /** The field selects what the document does, as far as it is in it. @param {{ anchor: number, head: number }} at */
  select({ anchor, head }) {
    const on = document.activeElement
    if (!(on instanceof HTMLInputElement || on instanceof HTMLTextAreaElement) || on.selectionStart === null || this.kind === 'list') return
    const { from, to } = on === this.input ? this.row.key : this.row.at
    const { length } = on.value
    const quotes = to - from - length
    const place = (/** @type {number} */ pos) =>
      Math.max(0, Math.min(length, quotes === 0 || quotes === 2 ? pos - from - quotes / 2 : pos <= from ? 0 : length))
    const [a, b] = [place(anchor), place(head)]
    on.setSelectionRange(Math.min(a, b), Math.max(a, b), b < a ? 'backward' : 'forward')
  }

  crosses = () => /** @type {HTMLElement[]} */ ([...this.dom.querySelectorAll('[data-part=cross]')])

  /**
   * What the document has selected while the keys are here.
   * @param {Element} on what has them @returns {{ anchor: number, head: number }}
   */
  spot(on) {
    const { row } = this
    const cross = this.crosses().indexOf(/** @type {HTMLElement} */ (on))
    const item = row.items[cross]
    if (item !== undefined) return { anchor: item.to, head: item.to }
    if (on === this.icon) return { anchor: row.key.from, head: row.key.from }
    const name = on === this.input
    const at = name ? row.key : row.at
    if (!(on instanceof HTMLInputElement || on instanceof HTMLTextAreaElement) || on.selectionStart === null || row.type === 'list') {
      const last = row.items.at(-1)?.to ?? at.to
      return { anchor: last, head: last }
    }
    const [value, from, to] = [name ? row.name : row.value, on.selectionStart, on.selectionEnd ?? on.selectionStart]
    const written = at.to - at.from
    const quotes = written - value.length
    // Other signs stand for some of the letters: then all of it is meant.
    if (quotes !== 0 && quotes !== 2) return from === to ? { anchor: at.to, head: at.to } : { anchor: at.from, head: at.to }
    const place = (/** @type {number} */ n) => at.from + quotes / 2 + Math.min(n, value.length)
    return on.selectionDirection === 'backward' ? { anchor: place(to), head: place(from) } : { anchor: place(from), head: place(to) }
  }
}
