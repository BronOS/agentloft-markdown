// The row of a new property, before it has a name: only with one is it in the file. Below the name are those that are known, and what is
// typed as a name of its own.

import { icon } from '../menu.js'
import { button, LETTERS, make, onTyping } from './fields.js'
import { iconOf, sayLine, WORDS } from './row.js'
import { bare, KNOWN } from './yaml.js'

/** @typedef {import('./part.js').Part} Part */

const ID = 'md-names'
/** No higher than this, in pixels. */
const HIGH = 262

/** What is typed so far: the part may be made anew under it, when another program writes. */
/** @type {WeakMap<import('../live/lines.js').View, string>} */
const typed = new WeakMap()
/** @param {import('../live/lines.js').View} view */
export const typedName = (view) => bare(typed.get(view) ?? '')
/** @param {import('../live/lines.js').View} view */
export const forget = (view) => void typed.delete(view)

export class New {
  /** @param {Part} part */
  constructor(part) {
    this.part = part
    this.input = make('input', 'md-name', {
      ...LETTERS, 'data-part': 'new', placeholder: 'Name', role: 'combobox', 'aria-expanded': 'false', 'aria-controls': ID,
      'aria-autocomplete': 'list', 'aria-label': 'Name of the new property',
    })
    this.input.value = typed.get(part.view) ?? ''
    /** @type {HTMLElement | null} */
    this.said = null
    this.dom = make('div', 'md-pr md-new', { role: 'group', 'aria-label': 'New property' },
      make('span', 'md-type', {}, icon('text')), this.input, make('div', 'md-vl md-none', {}, 'Empty'))
    /** @type {string[]} */
    this.names = []
    this.now = 0
    this.box = make('div', 'md-float', { id: ID, role: 'listbox', 'aria-label': 'Names' })
    this.box.hidden = true
    // The keys stay in the name.
    this.box.addEventListener('mousedown', (e) => e.preventDefault())
    document.getElementById('page')?.append(this.box)
    this.place = this.place.bind(this)
    this.ends = new AbortController()
    const { signal } = this.ends
    part.view.scrollDOM.addEventListener('scroll', this.place, { signal, passive: true })
    addEventListener('resize', this.place, { signal })
    onTyping(this.input, () => {
      this.keep(this.input.value)
      this.say(null)
      this.show()
    })
    // While a word is being chosen the list says nothing of it.
    this.input.addEventListener('compositionstart', () => this.hide())
    this.input.addEventListener('focus', () => this.said ?? this.show())
  }

  /** @param {string} value */
  keep(value) {
    typed.set(this.part.view, value)
  }

  destroy() {
    this.ends.abort()
    this.box.remove()
  }

  get value() {
    return bare(this.input.value)
  }

  /** The names that go on with what is typed, and that one itself. */
  show() {
    const own = this.value
    const letters = own.toLowerCase()
    const have = new Set(this.part.rows.map((r) => r.row.name))
    const known = [...KNOWN.keys()].filter((n) => !have.has(n) && n.includes(letters))
      .toSorted((a, b) => Number(b.startsWith(letters)) - Number(a.startsWith(letters)))
    const mine = own !== '' && !known.includes(own) && !have.has(own)
    this.names = !mine ? known : known[0]?.startsWith(letters) ? [...known, own] : [own, ...known]
    if (this.names.length === 0) return this.hide()
    this.box.replaceChildren(...this.names.map((name, n) => {
      const type = mine && name === own ? undefined : KNOWN.get(name)
      const words = type === undefined ? 'a new name' : /** @type {string} */ (WORDS[type])
      const item = make('div', '', { role: 'option', id: `${ID}-${n}` }, icon(type === undefined ? 'plus' : iconOf(type, name)),
        make('span', 'name', {}, type === undefined ? `“${name}”` : name), make('span', 'hint', {}, words))
      item.addEventListener('pointermove', () => n !== this.now && this.go(n))
      item.addEventListener('click', () => this.part.addNew(name))
      return item
    }))
    this.box.hidden = false
    this.input.setAttribute('aria-expanded', 'true')
    this.go(0)
    this.place()
  }

  hide() {
    this.names = []
    this.box.hidden = true
    this.input.setAttribute('aria-expanded', 'false')
    this.input.removeAttribute('aria-activedescendant')
  }

  /** @param {number} n */
  go(n) {
    this.now = n
    for (const [i, item] of [...this.box.children].entries()) item.setAttribute('aria-selected', String(i === n))
    this.input.setAttribute('aria-activedescendant', `${ID}-${n}`)
    const item = /** @type {HTMLElement} */ (this.box.children[n])
    const { offsetTop: top, offsetHeight: height } = item
    if (top < this.box.scrollTop) this.box.scrollTop = top
    else if (top + height > this.box.scrollTop + this.box.clientHeight) this.box.scrollTop = top + height - this.box.clientHeight
  }

  /** Below the name, or above it where there is no room. */
  place() {
    if (this.box.hidden || !this.input.isConnected) return
    const { box } = this
    const { left, top, bottom } = this.input.getBoundingClientRect()
    const all = Math.min(HIGH, box.scrollHeight + box.offsetHeight - box.clientHeight)
    const [under, over] = [innerHeight - bottom - 12, top - 12]
    const below = all <= under || under >= Math.min(160, over)
    const high = Math.min(all, Math.max(60, below ? under : over))
    box.style.maxHeight = `${high}px`
    box.style.left = `${Math.max(8, Math.min(left, innerWidth - box.offsetWidth - 8))}px`
    box.style.top = `${below ? bottom + 4 : top - 4 - high}px`
  }

  /** What Enter takes: the one that is marked, once something was typed or chosen. @returns {string} */
  taken() {
    const chosen = this.names.length > 0 && (this.now > 0 || this.value !== '')
    return chosen ? /** @type {string} */ (this.names[this.now]) : this.value
  }

  /** @param {HTMLElement | null} line */
  say(line) {
    this.said?.remove()
    this.said = line
    if (line !== null) this.dom.append(line)
    this.dom.classList.toggle('md-asks', line !== null)
  }

  /** @param {string} name what is there already */
  sayTaken(name) {
    this.hide()
    this.input.value = name
    this.keep(name)
    this.say(sayLine(`There is already a “${name}” here.`, 'Go to it', () => this.part.goToName(name)))
    this.input.focus()
  }
}

/** The button for it. @param {() => void} press */
export function moreButton(press) {
  const out = button('md-more-props al-ghost', '', press)
  out.append(icon('plus'), 'Add property')
  return out
}
