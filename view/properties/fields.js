// The value of a property, as something to read or to type in. Each kind is one small thing with the same few methods, and none of them
// keeps a value: `put` gives it what the file has, and what is typed goes to the file at once (`Part`).

import { icon } from '../menu.js'
import { says } from '../links.js'
import { bare, isNumber, isTime, typed, yaml } from './yaml.js'

/** @typedef {import('./yaml.js').Row} Row */
/** @typedef {import('./row.js').RowView} RowView */
/**
 * @typedef {object} Field
 * @property {HTMLElement} dom
 * @property {HTMLElement | null} el what gets the keys
 * @property {(row: Row) => void} put
 * @property {() => boolean} [wrong] what stands in it is nothing that the file could have
 */
/** @typedef {'text' | 'number' | 'checkbox' | 'date' | 'datetime' | 'link' | 'list' | 'raw' | 'still'} Kind `still`: only to be read */

/**
 * @template {keyof HTMLElementTagNameMap} K
 * @param {K} tag @param {string} name its class @param {Record<string, string>} [attributes] @param {...(Node | string)} inside
 * @returns {HTMLElementTagNameMap[K]}
 */
export function make(tag, name, attributes = {}, ...inside) {
  const out = document.createElement(tag)
  if (name !== '') out.className = name
  for (const [key, value] of Object.entries(attributes)) out.setAttribute(key, value)
  out.append(...inside)
  return out
}

/** A button that does not send a form. `stop`: whether Tab goes there; Safari goes only to those that say so. */
/** @param {string} name @param {string} words @param {() => void} press @param {boolean} [stop] */
export function button(name, words, press, stop = true) {
  const out = make('button', name, { type: 'button', tabindex: stop ? '0' : '-1' })
  out.append(words)
  out.addEventListener('click', press)
  return out
}

/** Letters that are typed one by one, and no word of an input method that is still being chosen. */
/** @param {HTMLInputElement | HTMLTextAreaElement} el @param {() => void} type */
export function onTyping(el, type) {
  el.addEventListener('input', (e) => /** @type {InputEvent} */ (e).isComposing || type())
  el.addEventListener('compositionend', type)
}

/** What takes letters: nobody corrects them, and nothing is offered of what was typed before. */
export const LETTERS = { autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' }

/** The same value with the caret where it was. @param {HTMLInputElement | HTMLTextAreaElement} el @param {string} value */
export function setText(el, value) {
  if (el.value === value) return
  const has = document.activeElement === el
  const [from, to] = has ? [el.selectionStart, el.selectionEnd] : [0, 0]
  el.value = value
  if (has) el.setSelectionRange(Math.min(from ?? 0, value.length), Math.min(to ?? 0, value.length))
}

/** Several lines as one, with a space for each break and what is around it. @param {string} s */
const inOne = (s) => s.split(/[\n\r]/).map((l, n, { length }) => (n === 0 ? l.trimEnd() : n < length - 1 ? l.trim() : l.trimStart()))
  .filter((l, n, { length }) => l !== '' || n === 0 || n === length - 1).join(' ')

/** @param {RowView} view @returns {Field} */
function text(view) {
  const el = make('textarea', 'md-vl', { ...LETTERS, rows: '1', placeholder: 'Empty', 'data-part': 'value' })
  onTyping(el, () => {
    // One line: what is pasted with several becomes one.
    if (/[\n\r]/.test(el.value)) {
      const at = inOne(el.value.slice(0, el.selectionStart)).length
      setText(el, inOne(el.value))
      el.setSelectionRange(at, at)
    }
    const { quote, was, loose } = view.part.turn
    view.write(loose ? typed(el.value) : yaml(quote === '' ? bare(el.value) : el.value, { quote, was }))
    view.part.fit([el])
  })
  return { dom: el, el, put: (row) => setText(el, view.asked ? '' : row.value) }
}

/** @param {RowView} view @returns {Field} */
function number(view) {
  const el = make('input', 'md-vl', { ...LETTERS, inputmode: 'decimal', placeholder: 'Empty', 'data-part': 'value' })
  onTyping(el, () => {
    const s = bare(el.value).replace(/^([-+]?\d+),(\d+)$/, '$1.$2')
    const good = s === '' || isNumber(s)
    if (good) el.removeAttribute('aria-invalid')
    else el.setAttribute('aria-invalid', 'true')
    view.bad = good ? null : bare(el.value)
    if (good && !(view.asked && s === '')) view.write(s)
  })
  return {
    dom: el,
    el,
    put(row) {
      if (view.bad !== null) return
      el.removeAttribute('aria-invalid')
      setText(el, view.asked ? '' : row.value)
    },
  }
}

/** @param {RowView} view @returns {Field} */
function checkbox(view) {
  const el = make('input', '', { type: 'checkbox', tabindex: view.fixed ? '-1' : '0', 'data-part': 'value' })
  /** From the press on: another program may tick it before the hand is up, and the click would say the opposite of what was meant. */
  /** @type {import('./part.js').Seen | null} */
  let seen = null
  if (view.fixed) {
    el.setAttribute('aria-disabled', 'true')
    el.addEventListener('click', (e) => e.preventDefault())
  } else {
    for (const way of ['pointerdown', 'keydown']) el.addEventListener(way, () => { seen = view.part.seen(view) })
    el.addEventListener('change', () => {
      if (seen === null || view.part.holds(seen)) view.set(String(el.checked))
      else view.part.stale(view)
      seen = null
    })
  }
  return {
    dom: make('div', 'md-vl md-tickbox', {}, el),
    el,
    put(row) {
      el.checked = !view.asked && /^true$/i.test(row.value)
      el.indeterminate = view.asked
    },
  }
}

/** The browser's own field for a day, or for a day and a time. @param {'date' | 'datetime'} kind @returns {(view: RowView) => Field} */
const date = (kind) => (view) => {
  const day = kind === 'date'
  const max = day ? '9999-12-31' : '9999-12-31T23:59'
  const el = make('input', 'md-vl', { type: day ? 'date' : 'datetime-local', max, 'data-part': 'value' })
  el.addEventListener('input', () => {
    const { value } = view.row
    // A year that is still being typed is one of long ago.
    if (el.value !== '' && Number(el.value.slice(0, 4)) >= 1000) {
      const seconds = /:\d\d:\d\d$/.test(value) && /T\d\d:\d\d$/.test(el.value) ? ':00' : ''
      view.write((value.includes(' ') ? el.value.replace('T', ' ') : el.value) + seconds)
      el.classList.remove('md-none')
    } else if (el.value === '' && !el.validity.badInput && value !== '' && !view.asked) {
      view.write('')
      el.classList.add('md-none')
    }
  })
  return {
    dom: el,
    el,
    // February 30, or a year of two letters: the browser gives no value for the first.
    wrong: () => el.validity.badInput || (el.value !== '' && Number(el.value.slice(0, 4)) < 1000),
    put(row) {
      if (el.validity.badInput) el.value = ''
      const value = view.asked ? '' : row.value.replace(' ', 'T')
      if (/:\d\d:\d\d$/.test(value)) el.step = '1'
      else el.removeAttribute('step')
      if (el.value !== value) el.value = value
      el.classList.toggle('md-none', value === '')
    },
  }
}

/** @param {RowView} view @returns {Field} */
function link(view) {
  // It goes nowhere by itself: agentloft opens it, for the click that is made here.
  const el = make('a', '', { tabindex: '0', 'data-part': 'value' })
  el.addEventListener('click', (e) => {
    e.preventDefault()
    view.part.follow(view, e)
  })
  el.addEventListener('auxclick', (e) => e.preventDefault())
  const pen = button('al-ghost al-icon', '', () => view.part.change(view), false)
  pen.append(icon('pen'))
  pen.dataset.part = 'pen'
  pen.title = 'Change the address (F2)'
  return {
    dom: make('div', 'md-vl md-address', {}, el, ...(view.fixed ? [] : [pen])),
    el,
    put(row) {
      el.href = row.value
      el.title = view.meaning === null ? row.value : says(view.meaning)
      el.textContent = row.value.replace(/^https?:\/\//, '')
      pen.setAttribute('aria-label', `Change the address of ${row.name}`)
    },
  }
}

/** @param {RowView} view @returns {Field} */
function list(view) {
  const { part, fixed } = view
  const el = make('input', '', { ...LETTERS, enterkeyhint: 'enter', 'data-part': 'value' })
  const dom = make('div', 'md-vl md-chips')
  const place = () => {
    const none = view.row.items.length === 0
    el.placeholder = !none ? '' : document.activeElement === el ? 'Type one and press Enter' : 'Empty'
  }
  if (!fixed) {
    dom.append(el)
    dom.addEventListener('click', (e) => e.target === dom && el.focus({ preventScroll: true }))
    onTyping(el, () => el.value.includes(',') && part.addTo(view, el.value))
    for (const way of ['focus', 'blur']) el.addEventListener(way, place)
  }
  let shown = ''
  return {
    dom,
    el: fixed ? null : el,
    put(row) {
      dom.classList.toggle('md-tags', row.name === 'tags')
      const now = JSON.stringify(row.items.map((i) => i.value))
      if (now !== shown) {
        shown = now
        const chips = row.items.map(({ value }, n) => {
          const chip = make('span', 'al-chip', value.length > 40 ? { title: value } : {}, make('span', '', {}, value))
          if (!fixed) {
            const cross = button('', '', () => part.dropFrom(view, n), false)
            cross.append(icon('close'))
            cross.dataset.part = 'cross'
            cross.setAttribute('aria-label', `Remove ${value}`)
            chip.append(cross)
          }
          return chip
        })
        for (const was of dom.querySelectorAll(':scope > .al-chip, :scope > .md-none')) was.remove()
        dom.prepend(...chips)
        if (fixed && chips.length === 0) dom.append(make('span', 'md-none', {}, 'Empty'))
      }
      place()
    },
  }
}

/** Its YAML, as it is written. @param {RowView} view @returns {Field} */
function raw(view) {
  const el = make('code', '', { tabindex: '0', 'data-part': 'value' })
  const dom = make('div', 'md-vl md-yaml', {}, el)
  if (!view.fixed) dom.append(button('al-ghost al-small', 'Edit in Source', () => view.part.toSource(view)))
  return { dom, el, put: (row) => { el.textContent = row.value } }
}

/** @param {string} s @param {boolean} time */
function inWords(s, time) {
  const at = new Date(time ? s.replace(' ', 'T') : `${s}T00:00`)
  if (Number.isNaN(at.getTime())) return s
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'long', ...(time ? { timeStyle: 'short' } : {}) }).format(at)
}

/** Only to be read. @returns {Field} */
function still() {
  const dom = make('div', 'md-vl')
  return {
    dom,
    el: null,
    put({ type, value }) {
      dom.classList.toggle('md-none', value === '')
      dom.textContent = value === '' ? 'Empty' : type === 'date' || type === 'datetime' ? inWords(value, isTime(value)) : value
    },
  }
}

/** @type {Record<Kind, (view: RowView) => Field>} */
export const FIELDS = { text, number, checkbox, date: date('date'), datetime: date('datetime'), link, list, raw, still }
