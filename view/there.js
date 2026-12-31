// Which of the files that a document names are there: asked for all that is on the screen together, and again once in a while, since an
// agent may make one meanwhile.

import * as sdk from '/sdk/1/editor.js'
import { RAW } from './live/blocks.js'
import { propertiesEnd } from './live/lines.js'
import { addressOf } from './live/refs.js'
import { meaningOf } from './links.js'
import { tables } from './tables/found.js'

const { Facet, StateEffect, StateField } = sdk.state
const { ViewPlugin } = sdk.view
const { syntaxTree } = sdk.language

/** @typedef {import('./live/lines.js').State} State */
/** @typedef {import('./live/lines.js').View} View */
/** @typedef {import('/sdk/1/view.js').OpenFile} OpenFile */
/** @typedef {ReadonlyMap<string, boolean>} Known by the path as `view.file` takes it */

/**
 * The file that the page shows; null where nobody can be asked.
 * @type {import('/sdk/1/editor.js').state.Facet<OpenFile, OpenFile | null>}
 */
export const theFile = Facet.define({ combine: (all) => all[0] ?? null })

/** agentloft said which files are there. @type {import('/sdk/1/editor.js').state.StateEffectType<Known>} */
export const heard = StateEffect.define()

/** @type {import('/sdk/1/editor.js').state.StateField<Known>} */
export const known = StateField.define({
  create: () => new Map(),
  update: (was, tr) => tr.effects.reduce((now, e) => (e.is(heard) ? new Map([...now, ...e.value]) : now), was),
})

/** Whether it is known that this link opens nothing. @param {State} state @param {import('./links.js').Meaning} to */
export const isGone = (state, to) => to.kind === 'file' && (to.folder || state.field(known, false)?.get(to.path) === false)

/**
 * The folder of a file that is to be made, when it may be missing too: agentloft makes files and no folders, and says only which files are
 * there. Null when it is there for sure: this file's own, one that it is in, or one with a file that is there.
 * @param {State} state @param {string} path
 */
export function newFolder(state, path) {
  const folder = path.slice(0, Math.max(0, path.lastIndexOf('/')))
  if (/^(?:\/|\.{0,2}(?:\/|$))*$/.test(folder)) return null
  return [...state.field(known)].some(([p, is]) => is && p.startsWith(`${folder}/`)) ? null : folder
}

/** So long an answer is good. */
const GOOD_MS = 15_000
/** agentloft takes two questions a second for long, and so many paths in one. */
const LEAST_MS = 600
const PATHS = 200
/** What comes with one step of scrolling is asked for together. */
const SOON_MS = 60

/** The files that links and pictures on the screen name. @param {View} view */
function named({ state, viewport, visibleRanges }) {
  /** @type {Set<string>} */
  const out = new Set()
  const top = propertiesEnd(state)
  // Tables are drawn in place of their lines, which the editor does not count as seen.
  const drawn = state.field(tables, false)?.list.filter((t) => t.to > viewport.from && t.from < viewport.to) ?? []
  for (const { from, to } of [...visibleRanges, ...drawn]) {
    syntaxTree(state).iterate({
      from,
      to,
      enter(n) {
        if (RAW.has(n.name)) return n.name === 'Table'
        if (n.from < top || (n.name !== 'Link' && n.name !== 'Image')) return true
        const address = addressOf(state, n.node)
        const means = address && meaningOf(address.text)
        if (means?.kind === 'file' && !means.folder) out.add(means.path)
        return true
      },
    })
  }
  return out
}

/** Asks while the text is drawn. */
export const asking = ViewPlugin.fromClass(class {
  /** @param {View} view */
  constructor(view) {
    this.view = view
    this.file = view.state.facet(theFile)
    /** When each path was asked for. @type {Map<string, number>} */
    this.asked = new Map()
    this.last = -Infinity
    this.due = Infinity
    this.timer = 0
    this.busy = false
    this.ends = new AbortController()
    // Who comes back to the page may have had the file made in between.
    const { signal } = this.ends
    for (const e of ['focus', 'visibilitychange']) addEventListener(e, () => this.plan(SOON_MS), { signal, capture: true })
    this.plan(SOON_MS)
  }

  /** @param {import('/sdk/1/editor.js').view.ViewUpdate} u */
  update(u) {
    if (u.docChanged || u.viewportChanged || syntaxTree(u.startState) !== syntaxTree(u.state)) this.plan(SOON_MS)
  }

  /** Looks what to ask for in so many milliseconds, unless it does so sooner. @param {number} ms */
  plan(ms) {
    if (this.file === null || this.busy || this.ends.signal.aborted) return
    const now = performance.now()
    const due = Math.max(now + ms, this.last + LEAST_MS)
    // One that is late counts for nothing: a computer that slept wakes up so.
    if (due >= this.due && this.due > now) return
    clearTimeout(this.timer)
    this.due = due
    this.timer = setTimeout(() => void this.ask(), due - now)
  }

  async ask() {
    this.due = Infinity
    if (this.file === null || document.hidden) return
    const now = performance.now()
    const all = named(this.view)
    const paths = [...all].filter((p) => now - (this.asked.get(p) ?? -Infinity) >= GOOD_MS)
    if (paths.length > 0) {
      this.busy = true
      this.last = now
      /** @type {Map<string, boolean>} */
      const news = new Map()
      for (const p of paths) this.asked.set(p, now)
      try {
        for (let i = 0; i < paths.length && !this.ends.signal.aborted; i += PATHS) {
          const part = paths.slice(i, i + PATHS)
          const there = await this.file.hasFiles(part)
          part.forEach((p, k) => news.set(p, there[k] ?? false))
        }
      } catch {
        // The connection is away, or agentloft is busy: next time.
      }
      this.busy = false
      if (this.ends.signal.aborted) return
      const was = this.view.state.field(known)
      for (const [p, is] of news) if (was.get(p) === is) news.delete(p)
      if (news.size > 0) this.view.dispatch({ effects: heard.of(news) })
      // What came on the screen while the answer was on its way.
      this.plan(SOON_MS)
    }
    if (all.size > 0) this.plan(GOOD_MS)
  }

  destroy() {
    clearTimeout(this.timer)
    this.ends.abort()
  }
})
