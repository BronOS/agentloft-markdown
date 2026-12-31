// A link is followed: by a click, by a key at the caret, or by Enter on a link that has the keys. agentloft opens it only for an act of the
// person's in this page, so it is asked right in the handler of that act, once.

import * as sdk from '/sdk/1/editor.js'
import { view as page } from '/sdk/1/view.js'
import { stillAt, watch } from './held.js'
import { goTo, headings, wordsOf } from './live/headings.js'
import { linkAt } from './live/refs.js'
import { headingFor, meaningOf } from './links.js'
import { pop, unpop } from './menu.js'
import { heard, isGone, known, newFolder, theFile } from './there.js'

const { EditorSelection } = sdk.state
const { EditorView, ViewPlugin, keymap } = sdk.view
const { forceParsing, syntaxTree } = sdk.language

/** @typedef {import('./live/lines.js').View} View */
/** @typedef {import('./live/refs.js').Address} Address */
/** Where on the screen a word is, for what comes up beside it. @typedef {{ left: number, bottom: number }} Spot */

/** As CodeMirror tells it, whose keys these stand beside. */
export const mac = /Mac|iP(hone|[oa]d)/.test(navigator.platform)
/** The key that opens beside this file. @param {MouseEvent | KeyboardEvent} e */
export const beside = (e) => (mac ? e.metaKey : e.ctrlKey)
/** How far a hand moves in a click, in pixels. */
const STILL = 4

/** The link that an address belongs to, with its words: by these it is known again. @param {View} view @param {Address} address */
function around({ state }, { from, to }) {
  const link = syntaxTree(state).resolveInner(from, 1).parent
  const line = state.doc.lineAt(from)
  return link !== null && /^(?:Link|Image|LinkReference|Autolink)$/.test(link.name) ? link : { from: line.from, to: Math.max(to, line.to) }
}

/** The file may change while a menu about a link is open. @type {ReturnType<typeof watch> | null} */
let since = null

/**
 * Opens what an address means. Only right in the handler of the person's act.
 * @param {View} view @param {import('./links.js').Meaning} to @param {Spot} spot @param {boolean} split
 * @param {Address} address where it is written
 */
export function follow(view, to, spot, split, address) {
  const file = view.state.facet(theFile)
  if (file === null) return
  /** @param {Promise<void>} opening @param {string | null} [folder] the file was to be made in this one, and nobody knows if it is there */
  const quietly = (opening, folder = null) => {
    const learn = (/** @type {boolean} */ is) => {
      if (to.kind !== 'file' || (view.state.field(known).get(to.path) ?? true) === is) return
      view.dispatch({ effects: heard.of(new Map([[to.path, is]])) })
    }
    opening.then(() => learn(true), (/** @type {any} */ e) => {
      // The person said no, or was asked too often; and that there is no such file agentloft told them.
      if (e?.reason === 'notFound') {
        learn(false)
        if (folder !== null) pop(spot, `Not made: there is no folder “${folder}” here`, true, [])
      }
      else if (e?.code !== 'cancelled' && e?.code !== 'limited') pop(spot, 'This link could not be opened', true, [])
    })
  }
  if (to.kind === 'web') return quietly(file.openLink(to.url, { split }))
  if (to.kind === 'mail') return quietly(page.openUrl(`mailto:${to.address}`))
  const link = around(view, address)
  /** @type {Parameters<typeof pop>[3]} */
  const change = view.state.readOnly ? [] : [{
    icon: 'pen',
    words: 'Change the link',
    press() {
      const now = since && stillAt(since, view.state.doc, link.from, link.to)
      view.focus()
      // One that is gone cannot be changed.
      if (now === null) return
      const end = now + address.to - link.from
      view.dispatch({ selection: { anchor: address.text.endsWith('>') ? end - 1 : end }, scrollIntoView: true })
    },
  }]
  /** @param {string} words @param {boolean} seen @param {Parameters<typeof pop>[3]} items */
  const ask = (words, seen, items) => {
    since?.stop()
    const mine = since = watch(view)
    pop(spot, words, seen, items, () => mine.stop())
  }
  if (to.kind === 'heading') {
    forceParsing(view, view.state.doc.length, 500)
    const all = headings(view.state)
    const heading = all[headingFor(all.map((h) => wordsOf(view.state, h)), to.id)]
    if (heading !== undefined) return goTo(view, heading)
    // As in a browser, when no heading has that name.
    if (/^(?:top)?$/i.test(to.id)) return void (view.scrollDOM.scrollTop = 0)
    return ask('There is no such heading here', true, change)
  }
  const open = (folder = /** @type {string | null} */ (null)) =>
    quietly(file.openLink(to.path, { split, ...(to.line === null ? {} : { line: to.line }) }), folder)
  if (to.folder) return ask('This is a folder, and does not open here', true, change)
  if (!isGone(view.state, to)) return open()
  // agentloft asks before it makes the file.
  const make = () => open(newFolder(view.state, to.path))
  ask('This file is not there', false, [{ icon: 'fileplus', words: `Make ${to.path}`, press: make }, ...change])
}

/**
 * Follows the link at `pos`; false when there is none.
 * @param {View} view @param {number} pos @param {-1 | 1} side @param {boolean} split @param {Spot | null} spot
 */
export function followAt(view, pos, side, split, spot = view.coordsAtPos(pos)) {
  const { address, shows } = linkAt(view.state, pos, side) ?? {}
  const to = address && meaningOf(address.text, address.bare)
  // A picture that is drawn has nothing to open; one from the web is only told of.
  if (!address || !to || (shows && to.kind !== 'web')) return false
  follow(view, to, spot ?? { left: 0, bottom: 0 }, split, address)
  return true
}

/** The link that a click goes to; one with the caret in it is typed in, and opens only with ⌘. @param {MouseEvent} e */
const linkUnder = (e) =>
  e.target instanceof Element ? /** @type {HTMLElement | null} */ (e.target.closest(beside(e) ? '.md-link' : '.md-link:not(.md-on)')) : null

/** The press that may become a click on a link. */
const pressing = ViewPlugin.define(() => ({
  /** @type {{ event: MouseEvent, from: number, moved: boolean } | null} */
  now: null,
}))

const byMouse = EditorView.domEventHandlers({
  mousedown(e, view) {
    const plugin = view.plugin(pressing)
    const link = linkUnder(e)
    if (plugin === null) return false
    const other = e.button !== 0 || e.shiftKey || e.altKey || (mac && e.ctrlKey)
    plugin.now = link === null || other || e.detail > 1 ? null : { event: e, from: view.posAtDOM(link), moved: false }
    return false
  },
  click(e, view) {
    const press = view.plugin(pressing)?.now
    const link = e.target instanceof Element ? /** @type {HTMLElement | null} */ (e.target.closest('.md-link')) : null
    if (!press || link === null || press.moved || press.from !== view.posAtDOM(link)) return false
    const { clientX: x, clientY: y } = press.event
    if (Math.hypot(e.clientX - x, e.clientY - y) >= STILL) return false
    const { bottom } = [...link.getClientRects()].find((r) => y >= r.top && y <= r.bottom) ?? link.getBoundingClientRect()
    return followAt(view, press.from, 1, beside(press.event), { left: link.getBoundingClientRect().left, bottom })
  },
  keydown(e, view) {
    // In Reading Tab goes from link to link.
    const link = e.target instanceof HTMLElement ? e.target.closest('.md-link[tabindex]') : null
    if (e.key !== 'Enter' || e.repeat || link === null || link !== document.activeElement) return false
    return followAt(view, view.posAtDOM(link), 1, beside(e), link.getBoundingClientRect())
  },
  scroll: () => void unpop(),
})

/** A press on a link leaves the caret where it is. From there one can still select. */
const noCaret = EditorView.mouseSelectionStyle.of((view, e) => {
  const press = view.plugin(pressing)?.now
  if (!press || press.event !== e) return null
  let from = view.posAtCoords({ x: e.clientX, y: e.clientY }, false)
  let was = view.state.selection
  return {
    get(now) {
      if (!press.moved && Math.hypot(now.clientX - e.clientX, now.clientY - e.clientY) < STILL) return was
      press.moved = true
      return EditorSelection.single(from, view.posAtCoords({ x: now.clientX, y: now.clientY }, false))
    },
    update(u) {
      if (!u.docChanged) return
      from = u.changes.mapPos(from)
      was = was.map(u.changes)
    },
  }
})

/** The key for the link at the caret. @param {boolean} split @returns {(view: View) => boolean} */
const here = (split) => (view) => {
  const { head } = view.state.selection.main
  return followAt(view, head, 1, split) || followAt(view, head, -1, split)
}

export const following = [
  pressing,
  byMouse,
  noCaret,
  keymap.of([{ key: 'Alt-Enter', run: here(false) }, { key: 'Mod-Alt-Enter', run: here(true) }]),
]
