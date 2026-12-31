// A row is dragged by its icon: it follows the hand, a little to the right, and a line says where it goes when it is let go.

import { view as page } from '/sdk/1/view.js'
import { unpop } from '../menu.js'
import { tell } from './say.js'

/** @typedef {import('./part.js').Part} Part */
/** @typedef {import('./row.js').RowView} RowView */

/** How far a hand moves in a click, in pixels. */
const STILL = 4
/** So near an edge of the text it scrolls, and so far at most in a frame. */
const [EDGE, FAST] = [40, 14]

/**
 * A press on the icon of a row: a drag when the hand moves.
 * @param {Part} part @param {RowView} view @param {PointerEvent} press @param {() => void} begun it is no click any more
 */
export function drag(part, view, press, begun) {
  const { dom: row, icon, seen: begunWith } = view
  const { scrollDOM } = part.view
  const box = part.list
  const ends = new AbortController()
  const { signal } = ends
  const id = press.pointerId
  const [top, scrolled] = [press.clientY, scrollDOM.scrollTop]
  const from = part.rows.indexOf(view)
  let [on, y, to] = [false, top, from]
  /** @type {{ dispose(): void } | null} */
  let esc = null

  const place = () => {
    row.style.translate = `14px ${y - top + scrollDOM.scrollTop - scrolled}px`
    const at = y - box.getBoundingClientRect().top
    const all = part.rows.map((r) => r.dom)
    const next = all.findIndex((r) => at < r.offsetTop + r.offsetHeight / 2)
    to = next < 0 ? all.length : next
    const line = all[to]?.offsetTop ?? (all.at(-1)?.offsetTop ?? 0) + (all.at(-1)?.offsetHeight ?? 0)
    box.toggleAttribute('data-drop', to !== from && to !== from + 1)
    box.style.setProperty('--drop', `${line}px`)
  }
  const roll = () => {
    if (signal.aborted) return
    const seen = scrollDOM.getBoundingClientRect()
    const [first, last] = [Math.max(0, seen.top) + EDGE, Math.min(innerHeight, seen.bottom) - EDGE]
    const over = y < first ? y - first : y > last ? y - last : 0
    if (over !== 0) {
      scrollDOM.scrollTop += Math.max(-FAST, Math.min(FAST, Math.sign(over) * Math.ceil(Math.abs(over) / 3)))
      place()
    }
    requestAnimationFrame(roll)
  }
  /** @param {boolean} go */
  const end = (go) => {
    ends.abort()
    esc?.dispose()
    part.dragged = null
    if (!on) return
    document.documentElement.classList.remove('md-dragging')
    box.removeAttribute('data-drop')
    row.classList.remove('md-up')
    const was = row.getBoundingClientRect().top
    row.style.translate = ''
    if (go && to !== from && to !== from + 1) part.moveTo(begunWith, to, null)
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || !row.isConnected) return
    row.animate([{ translate: `0 ${was - row.getBoundingClientRect().top}px` }, { translate: '0 0' }],
        { duration: 140, easing: 'ease-out' })
  }
  // From the press on: where it goes is counted among the rows of now.
  part.dragged = () => end(false)
  icon.setPointerCapture(id)
  icon.addEventListener('pointermove', (e) => {
    if (e.pointerId !== id) return
    // Let go where nobody told of it.
    if (e.buttons === 0) return end(false)
    y = e.clientY
    if (!on && Math.abs(y - top) <= STILL) return
    if (!on) {
      on = true
      begun()
      unpop()
      row.classList.add('md-up')
      document.documentElement.classList.add('md-dragging')
      // Else the key would close the overlay that the file is in.
      esc = page.onEscape(() => {
        end(false)
        tell('Not moved')
        return true
      })
      requestAnimationFrame(roll)
    }
    place()
  }, { signal })
  icon.addEventListener('pointerup', (e) => e.pointerId === id && end(true), { signal })
  for (const way of ['pointercancel', 'lostpointercapture']) icon.addEventListener(way, () => end(false), { signal })
}
