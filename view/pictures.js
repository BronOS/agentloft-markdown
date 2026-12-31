// Pictures. One near the file comes from agentloft by its path, and its bytes are kept only while it is on the screen or was a moment ago.
// One from the web is never asked for, since its server would learn that the document was opened: a box says where it is.

import * as sdk from '/sdk/1/editor.js'
import { follow } from './follow.js'
import { linkAt } from './live/refs.js'
import { inPlace } from './live/still.js'
import { meaningOf } from './links.js'
import { icon } from './menu.js'
import { heard, known, theFile } from './there.js'

const { EditorSelection } = sdk.state
const { EditorView, ViewPlugin, WidgetType, keymap } = sdk.view

/** @typedef {import('./live/lines.js').View} View */
/**
 * @typedef {object} Kept
 * @property {string} path
 * @property {'waits' | 'comes' | 'here' | 'none' | 'failed'} is
 * @property {boolean | null} there what agentloft said last about the file
 * @property {string} url of its bytes; empty when they were given back
 * @property {number} width its own size, which stays known; 0 when it has none, or it is not known yet
 * @property {number} height
 * @property {boolean} wide it has no size of its own but only its shape: as wide as the text
 * @property {number} bytes
 * @property {number} tries how often it came and could not be shown
 * @property {Map<HTMLElement, () => void>} shown where it is on the page, and what draws it there
 */

/** agentloft gives one page five at once; the rest wait here, and those that are gone from the screen meanwhile are not asked for. */
const AT_ONCE = 4
/** What is kept of pictures that are not on the screen: so many, and so many bytes. */
const AWAY = 12
const AWAY_BYTES = 32 * 1024 * 1024
/** A path that somebody types is asked for when they stop. */
const TYPED_MS = 400
/** One that did not come for another reason than that there is none is asked for again. */
const AGAIN_MS = 15_000
/** So often also one that no browser shows: somebody may be writing it. */
const TRIES = 3

/** The size of a picture that the browser can show; fails when it cannot. @param {string} url @returns {Promise<[number, number]>} */
const sizeOf = (url) => new Promise((done, fail) => {
  const img = new Image()
  img.addEventListener('load', () => done([img.naturalWidth, img.naturalHeight]))
  img.addEventListener('error', () => fail(new Error('no picture')))
  img.src = url
})

/** An SVG often says only what shape it has, and browsers make up a size. @param {Blob} blob */
export async function isShape(blob) {
  if (blob.type !== 'image/svg+xml') return false
  const text = await blob.slice(0, 64 * 1024).text()
  // Looked for once: one expression for all of the tag tries every `<svg` of a file that never ends it.
  const from = text.search(/<svg\b/i)
  const root = from < 0 ? '' : text.slice(from, text.indexOf('>', from) + 1)
  return /\sviewBox\s*=/i.test(root) && !/\swidth\s*=\s*["']\s*[\d.]+\s*(?!%)[a-z"'\s]/i.test(root)
}

class Album {
  /** @param {View} view */
  constructor(view) {
    this.view = view
    this.file = view.state.facet(theFile)
    /** @type {Map<string, Kept>} */
    this.all = new Map()
    /** @type {Kept[]} */
    this.waiting = []
    this.busy = 0
    this.typed = -Infinity
    this.timer = 0
    this.over = false
  }

  /** @param {import('/sdk/1/editor.js').view.ViewUpdate} u */
  update(u) {
    // Not when the file's text comes, or another one from the disk.
    if (u.transactions.some((tr) => tr.docChanged && (tr.isUserEvent('input') || tr.isUserEvent('delete')))) this.typed = performance.now()
    for (const tr of u.transactions) for (const e of tr.effects) if (e.is(heard)) this.heard(e.value)
  }

  /** @param {ReadonlyMap<string, boolean>} news */
  heard(news) {
    for (const [path, there] of news) {
      const kept = this.all.get(path)
      if (kept === undefined) continue
      const made = kept.there === false && there
      kept.there = there
      if (kept.is !== 'none') continue
      if (made) this.want(kept)
      // Its words may be others now. An update cannot begin another one.
      queueMicrotask(() => this.draw(kept))
    }
  }

  /** @param {string} path @param {HTMLElement} at @param {() => void} draw @returns {Kept} */
  show(path, at, draw) {
    let kept = this.all.get(path)
    if (kept === undefined) {
      kept = { path, is: 'waits', there: null, url: '', width: 0, height: 0, wide: false, bytes: 0, tries: 0, shown: new Map() }
      this.all.set(path, kept)
    }
    kept.shown.set(at, draw)
    if (kept.url === '' && kept.is !== 'comes' && kept.is !== 'none') this.want(kept)
    // To the end: the pictures that were away longest go first.
    this.all.delete(path)
    this.all.set(path, kept)
    return kept
  }

  /** @param {Kept} kept @param {HTMLElement} at */
  hide(kept, at) {
    kept.shown.delete(at)
    this.tidy()
  }

  /** Gives back the bytes of what is away for long. */
  tidy() {
    let [count, bytes] = [0, 0]
    for (const kept of [...this.all.values()].toReversed()) {
      if (kept.url === '' || kept.shown.size > 0) continue
      count++
      bytes += kept.bytes
      if (count > AWAY || bytes > AWAY_BYTES) this.drop(kept)
    }
  }

  /** @param {Kept} kept */
  drop(kept) {
    if (kept.url !== '') URL.revokeObjectURL(kept.url)
    kept.url = ''
    kept.is = 'waits'
  }

  /** @param {Kept} kept */
  want(kept) {
    kept.is = 'waits'
    if (this.waiting.includes(kept)) return
    this.waiting.push(kept)
    this.soon()
  }

  /** How long to wait until nobody has typed for a moment. */
  get calm() {
    return Math.max(0, this.typed + TYPED_MS - performance.now())
  }

  soon() {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.next(), this.calm)
  }

  next() {
    // Somebody typed on since the wait began.
    if (this.waiting.length > 0 && this.calm > 0) return this.soon()
    while (this.busy < AT_ONCE && !this.over) {
      const kept = this.waiting.shift()
      if (kept === undefined) return
      if (kept.shown.size > 0 && kept.is === 'waits') void this.fetch(kept)
    }
  }

  /** @param {Kept} kept */
  async fetch(kept) {
    if (this.file === null) return
    this.busy++
    kept.is = 'comes'
    let url = ''
    try {
      const blob = await this.file.picture(kept.path)
      url = URL.createObjectURL(blob)
      const [[width, height], wide] = await Promise.all([sizeOf(url), isShape(blob)])
      if (!this.over) Object.assign(kept, { is: 'here', tries: 0, url, width, height, wide, bytes: blob.size })
    } catch (/** @type {any} */ e) {
      if (url !== '') URL.revokeObjectURL(url)
      // Bytes that no browser shows are as good as none.
      kept.is = url !== '' || e?.reason === 'notFound' ? 'none' : 'failed'
      // Known from here too: when it is made, agentloft tells only what is new to a link that asked before. Of a file that is there and no
      // picture it says the same as of none.
      if (kept.is === 'none') kept.there = url !== '' || this.view.state.field(known).get(kept.path) === true
      if (kept.is === 'failed' || (url !== '' && kept.tries++ < TRIES)) {
        const { is } = kept
        setTimeout(() => { if (kept.is === is && !this.over) this.want(kept) }, AGAIN_MS)
      }
    }
    this.busy--
    if (this.over) return URL.revokeObjectURL(url)
    this.draw(kept)
    this.tidy()
    this.next()
  }

  /** @param {Kept} kept */
  draw(kept) {
    if (this.over || kept.shown.size === 0) return
    inPlace(this.view, () => { for (const draw of kept.shown.values()) draw() })
  }

  destroy() {
    this.over = true
    clearTimeout(this.timer)
    for (const kept of this.all.values()) this.drop(kept)
  }
}

/** Lives as long as the editor, so that a picture comes back in its size after Source. */
export const pictures = ViewPlugin.fromClass(Album)

/** The line on the page that `pos` is in. @param {View} view @param {number} pos */
function lineOf(view, pos) {
  const { node, offset } = view.domAtPos(pos)
  const at = node === view.contentDOM ? node.childNodes[offset] : node
  return (at instanceof Element ? at : at?.parentElement)?.closest('.cm-line') ?? null
}

/**
 * The arrows stop at a picture's line. The editor looks for the next letters on the screen, and would go over a line that shows none.
 * @param {boolean} down @param {boolean} select @returns {(view: View) => boolean}
 */
const toPicture = (down, select) => (view) => {
  const { selection } = view.state
  if (!view.state.facet(EditorView.editable)) return false
  let stops = false
  const ranges = selection.ranges.map((r) => {
    if (!r.empty && !select) return r
    const to = view.moveVertically(r, down)
    const [from, end] = [lineOf(view, r.head), lineOf(view, to.head)]
    for (let line = from; end !== null && line !== null && line !== end;) {
      line = down ? line.nextElementSibling : line.previousElementSibling
      if (line === end || !line?.matches('.md-pic')) continue
      stops = true
      const pos = view.posAtDOM(line)
      return select ? EditorSelection.range(r.anchor, pos, to.goalColumn) : EditorSelection.cursor(pos, 1, undefined, to.goalColumn)
    }
    return select ? EditorSelection.range(r.anchor, to.head, to.goalColumn) : to
  })
  if (!stops) return false
  view.dispatch({ selection: EditorSelection.create(ranges, selection.mainIndex), scrollIntoView: true, userEvent: 'select' })
  return true
}
export const arrows = keymap.of([
  { key: 'ArrowDown', run: toPicture(true, false), shift: toPicture(true, true) },
  { key: 'ArrowUp', run: toPicture(false, false), shift: toPicture(false, true) },
])

/** @param {string} name @param {...(Node | string)} kids */
const span = (name, ...kids) => {
  const out = document.createElement('span')
  out.className = name
  out.append(...kids)
  return out
}

/** Which of the album is drawn in an element. @type {WeakMap<HTMLElement, { album: Album, kept: Kept }>} */
const drawnIn = new WeakMap()

/** A picture after its words in the text, which are hidden until the caret is in them. */
export class Picture extends WidgetType {
  /**
   * @param {import('./links.js').Web | import('./links.js').Near} to @param {string} words
   * @param {{ alone: boolean, linked: string, stop: boolean }} is `alone`: on a line of its own, and so as large as it is. `linked`: where
   *   a click on it goes. `stop`: Tab stops at it, where there is no caret to go there with
   */
  constructor(to, words, is) {
    super()
    this.to = to
    this.words = words
    this.is = is
  }

  /** All but its words. */
  get key() {
    const { alone, linked, stop } = this.is
    return JSON.stringify([this.to, alone, linked, stop])
  }

  /** @param {Picture} other @override */
  eq(other) {
    return this.words === other.words && this.key === other.key
  }

  /** @param {View} view @override */
  toDOM(view) {
    const out = document.createElement(this.is.alone ? 'figure' : 'span')
    out.className = 'md-picture'
    if (this.is.linked !== '') {
      out.title = this.is.linked
      out.classList.add('md-goes')
      out.setAttribute('role', 'link')
      out.setAttribute('aria-label', this.words || 'Picture')
      if (this.is.stop) out.tabIndex = 0
    }
    out.addEventListener('mousedown', (e) => { if (document.hasFocus()) e.preventDefault() })
    out.addEventListener('click', (e) => this.press(view, out, e))
    out.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.repeat && e.target === out) this.press(view, out, e)
    })
    if (this.to.kind === 'web') out.append(this.box(this.to.url, 'globe', true))
    else {
      const album = view.plugin(pictures)
      if (album === null) return out
      const kept = album.show(this.to.path, out, () => this.draw(out, kept))
      drawnIn.set(out, { album, kept })
      this.draw(out, kept)
    }
    return out
  }

  /** Who types its words sees the same picture all the while. @param {HTMLElement} out @param {View} _ @param {Picture} from @override */
  updateDOM(out, _, from) {
    const is = drawnIn.get(out)
    if (is === undefined || this.key !== from.key) return false
    is.kept.shown.set(out, () => this.draw(out, is.kept))
    if (this.is.linked !== '') out.setAttribute('aria-label', this.words || 'Picture')
    this.draw(out, is.kept)
    return true
  }

  /** @param {HTMLElement} out @override */
  destroy(out) {
    const is = drawnIn.get(out)
    is?.album.hide(is.kept, out)
    drawnIn.delete(out)
  }

  /** @param {View} view @param {HTMLElement} out @param {MouseEvent | KeyboardEvent} e */
  press(view, out, e) {
    // Of a double click the first is the one.
    if (e.type === 'click' && e.detail > 1) return
    const split = e.metaKey || e.ctrlKey
    const { left, bottom } = out.getBoundingClientRect()
    const pos = view.posAtDOM(out)
    const link = this.is.linked === '' ? null : linkAt(view.state, pos, -1)
    if (link !== null) {
      const to = meaningOf(link.address.text)
      if (to !== null) follow(view, to, { left, bottom }, split, link.address)
    } else if (this.to.kind === 'web' && e.target instanceof Element && e.target.closest('button')) {
      follow(view, this.to, { left, bottom }, split, { text: '', from: pos, to: pos, bare: false })
    } else if (view.state.facet(EditorView.editable)) {
      view.focus()
      view.dispatch({ selection: { anchor: pos } })
    }
  }

  /** @param {string} says @param {'globe' | 'file'} name @param {boolean} web */
  box(says, name, web) {
    const words = span('md-words', this.words || 'Picture', ' ', Object.assign(document.createElement('small'), { textContent: says }))
    const [goes, { alone }] = [web && this.is.linked === '', this.is]
    const button = document.createElement('button')
    button.type = 'button'
    button.tabIndex = 0
    if (alone || !goes) {
      const out = span('md-frame', icon(name), words)
      button.className = 'al-small'
      button.textContent = 'Open in the Browser'
      if (goes) out.append(button)
      return out
    }
    button.className = 'md-frame'
    button.title = `${says}. Click to open it in the Browser`
    button.append(icon(name), words)
    return button
  }

  /** @param {HTMLElement} out @param {Kept} kept */
  draw(out, kept) {
    const { path, is, there, url, width, height, wide } = kept
    if (is === 'none' || is === 'failed' || (url === '' && width === 0)) {
      const why = is === 'none' ? (there ? ' cannot be shown here' : ' is not there') : is === 'failed' ? ' did not come yet' : ''
      const box = this.box(path + why, 'file', false)
      box.classList.toggle('md-late', why === '')
      return out.replaceChildren(box)
    }
    // In its size also while the bytes are on their way again: nothing moves.
    const old = out.querySelector('img')
    const image = url === '' ? span('') : old?.src === url ? old : new Image()
    image.className = 'md-image'
    if (width > 0 && height > 0) {
      image.style.width = wide && this.is.alone ? '100%' : `${width}px`
      image.style.aspectRatio = `${width} / ${height}`
    }
    if (image instanceof HTMLImageElement) {
      image.alt = this.words
      image.draggable = false
      if (image !== old) image.src = url
    }
    out.replaceChildren(image)
    if (!this.is.alone || this.words === '') return
    const caption = document.createElement('figcaption')
    caption.textContent = this.words
    // Read out once, as what the picture is.
    caption.setAttribute('aria-hidden', 'true')
    out.append(caption)
  }
}
