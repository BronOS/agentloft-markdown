// Stands in for the page module, `/sdk/1/view.js`, on a page without an agentloft around it: a `view.file` out of what the test gives, and
// a list of what the page asked for. The editor beside it is the real one, and all but `view` is the real module's (`real-view.js`).
//
// `globalThis.given` is what the test gave `doc.open` (testkit/page/test.mjs); `globalThis.stand` is what it asks here.

import { AgentloftError, view as real } from '/sdk/1/real-view.js'

export { AgentloftError }

/** @typedef {import('/sdk/1/real-view.js').OpenFile} OpenFile */
/** @typedef {import('/sdk/1/real-view.js').FileNote} FileNote */
/**
 * @typedef {object} Given
 * @property {string} text
 * @property {string} [name]
 * @property {boolean} [readOnly]
 * @property {number} [line]
 * @property {any} [kept]
 * @property {'light' | 'dark'} [scheme]
 * @property {string[]} [files] the files that are there, as the document's links name them
 * @property {Record<string, string>} [pictures] base64 by path, of a `.svg` its text
 * @property {boolean} [slow] pictures come only when the test says so: `stand.give()`
 * @property {boolean} [slowText] the text comes only when the test says so, `stand.come()`: then `doc.open` waits for nothing
 * @property {boolean} [slowSave] pictures are saved only when the test says so: `stand.save()`
 * @property {Record<string, string>} [refuses] by the name of a call, the code it is refused with, and its reason after a `/`
 * @property {boolean} [old] an agentloft before 0.12.0
 * @property {boolean} [folded] what the backend remembers of the properties
 * @property {number} [slowBackend] its answer takes so many milliseconds
 */

const given = /** @type {Given} */ (/** @type {any} */ (globalThis).given)
/** What the page asked for: the name of each call and what it gave. @type {{ call: string, args: any[] }[]} */
const calls = []
/** @type {{ [name: string]: ((...args: any[]) => any)[] }} */
const heard = {}

/** @param {string} name @returns {(handler: any) => import('/sdk/1/real-view.js').Registration} */
const on = (name) => (handler) => {
  const all = (heard[name] ??= [])
  all.push(handler)
  const dispose = () => void all.splice(all.indexOf(handler), 1)
  return { dispose, [Symbol.dispose]: dispose }
}
/** @param {string} name @param {any[]} args */
const tell = (name, ...args) => (heard[name] ?? []).toReversed().map((h) => h(...args))
/** The newest is asked first, and the first that used it ends it. @param {string} name */
const used = (name) => (heard[name] ?? []).toReversed().some((h) => h() === true)
/** @param {string} call @param {any[]} args */
const asked = (call, ...args) => {
  calls.push({ call, args })
  const code = given.refuses?.[call]
  if (code === undefined) return
  const [what = '', reason] = code.split('/')
  throw new AgentloftError(/** @type {any} */ (what), `${call}: refused by the test`, reason ? { reason } : {})
}
/** @param {string} path */
const none = (path) => new AgentloftError('failed', `${path} is not there`, { reason: 'notFound' })

/** The pictures that wait. @type {(() => void)[]} */
const waiting = []
/** And those that are being saved. @type {(() => void)[]} */
const saves = []

/** The text comes. */
let come = () => {}

/** @type {string | null} */
let edited = null
let text = given.text
let saved = 0

/** @type {OpenFile} */
const file = {
  name: given.name ?? 'plan.md',
  line: given.line,
  readOnly: given.readOnly ?? false,
  async text(how) {
    calls.push({ call: 'text', args: [{ ends: how?.signal instanceof AbortSignal, within: how?.timeoutMs }] })
    if (given.slowText) await new Promise((r) => { come = () => r(undefined) })
    return text
  },
  bytes: async () => new TextEncoder().encode(text),
  onLine: on('line'),
  onChange: on('change'),
  onBytesChange: on('bytes'),
  edited(now) {
    if (file.readOnly) throw new AgentloftError('refused', 'this file cannot be changed here', { reason: 'readOnly' })
    calls.push({ call: 'edited', args: [now] })
    text = edited = now
  },
  takeNotes(page) {
    const taken = on('notes')(page)
    return {
      ...taken,
      selected: (passage, at) => void calls.push({ call: 'selected', args: [passage, at] }),
      moved: (notes) => void calls.push({ call: 'moved', args: [notes] }),
      pressed: (id) => void calls.push({ call: 'pressed', args: [id] }),
    }
  },
  async picture(path) {
    asked('picture', path)
    if (given.slow) await new Promise((r) => waiting.push(() => r(undefined)))
    const data = given.pictures?.[path]
    if (data === undefined) throw none(path)
    if (path.endsWith('.svg')) return new Blob([data], { type: 'image/svg+xml' })
    return new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type: 'image/png' })
  },
  async hasFiles(paths) {
    asked('hasFiles', [...paths])
    return paths.map((p) => given.files?.includes(p) ?? false)
  },
  async openLink(path, options) {
    asked('openLink', path, options ?? null)
    if (!/^https?:/.test(path) && !given.files?.includes(path)) throw none(path)
  },
  async savePicture(bytes, name) {
    if (given.slowSave) await new Promise((r) => saves.push(() => r(undefined)))
    asked('savePicture', [...bytes], name)
    return `images/pasted-${++saved}.png`
  },
  onBold: on('bold'),
  kept: given.kept,
  keep: (value) => asked('keep', JSON.parse(JSON.stringify(value))),
}
/** What came with 0.12.0. */
const NEW = ['picture', 'hasFiles', 'openLink', 'savePicture', 'onBold', 'kept', 'keep']
if (given.old) for (const name of NEW) Reflect.deleteProperty(file, name)

/** @type {Partial<import('/sdk/1/real-view.js').View>} */
const mine = {
  ready: Promise.resolve(),
  host: 'file',
  file,
  onEscape: on('escape'),
  openUrl: async (url) => asked('openUrl', url),
  copy: async (words) => asked('copy', words),
  request: async (message) => {
    asked('request', message)
    if (given.slowBackend) await new Promise((r) => setTimeout(r, given.slowBackend))
    return { folded: given.folded ?? false }
  },
  post: async (message) => asked('post', message),
}
export const view = new Proxy(real, { get: (of, name) => Reflect.get(name in mine ? mine : of, name) })

// Esc goes to the page's own handlers first, as in the real module.
addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey && used('escape')) e.preventDefault()
}, { capture: true })

if (given.scheme) document.documentElement.dataset.scheme = given.scheme

const sdk = import('/sdk/1/editor.js')
const measured = async () => /** @type {{ measure(): void }} */ (/** @type {unknown} */ (await stand.view())).measure()
const stand = {
  calls,
  /** The text the page handed over last; null when it never did. */
  get edited() {
    return edited
  },
  /** CodeMirror's own view of the document. */
  async view() {
    const { EditorView } = (await sdk).view
    const v = EditorView.findFromDOM(/** @type {HTMLElement} */ (document.querySelector('#text > .cm-editor')))
    if (v === null) throw new Error('there is no editor')
    return v
  },
  /** The text is there, and its language, which comes a moment later. */
  async ready() {
    const { language } = (await sdk).language
    const soon = Date.now() + 5000
    while (document.querySelector('#text > .cm-editor') === null && Date.now() < soon) await new Promise((r) => setTimeout(r, 5))
    const v = await stand.view()
    while (v.dom.hasAttribute('data-waiting') || v.state.facet(language) === null) await new Promise((r) => setTimeout(r, 5))
  },
  /** The editor has measured and drawn what changed until now. By itself it does so in the next frame, and a busy computer has few. */
  async drawn() {
    await measured()
    await new Promise((r) => setTimeout(r))
    await measured()
    // A font is asked for when the first letters of it are laid out. Until it is there they have the sizes of another one, though nobody
    // sees them, and a test that measures now and once more later finds that they moved.
    const late = [...document.fonts].filter((f) => f.status === 'loading')
    if (late.length === 0) return
    await Promise.all(late.map((f) => f.loaded))
    await measured()
  },
  /** The parser reads the text to its end now, and what it finds is drawn. By itself it stops early on a busy computer, and long before the
   * end of a long text. */
  async parsed() {
    const v = await stand.view()
    const { forceParsing } = (await sdk).language
    if (!forceParsing(v, v.state.doc.length, 15_000)) throw new Error('the text is too long for the parser')
    await stand.drawn()
  },
  /** Scrolls from the top to the end, a screen at a time, each one drawn. */
  async through() {
    const { scrollDOM } = await stand.view()
    scrollDOM.scrollTop = 0
    for (let last = -1, n = 0; scrollDOM.scrollTop !== last; n++) {
      last = scrollDOM.scrollTop
      await measured()
      // Now and then what goes on in the background has its turn, the parser above all.
      if (n % 8 === 0) await new Promise((r) => setTimeout(r))
      scrollDOM.scrollTop += scrollDOM.clientHeight
    }
    await stand.drawn()
  },
  /** All of the document in each mode, in one go. Answers the text there is in each. */
  async everywhere() {
    const seen = []
    for (const mode of ['live', 'source', 'reading']) {
      const button = /** @type {HTMLElement} */ (document.querySelector(`[data-to=${mode}]`))
      button.click()
      if (button.getAttribute('aria-pressed') !== 'true') throw new Error(`the text is not shown as ${mode}`)
      await stand.through()
      seen.push((await stand.view()).state.doc.toString())
    }
    /** @type {HTMLElement} */ (document.querySelector('[data-to=live]')).click()
    return [...seen, (await stand.view()).state.doc.toString()]
  },
  /** The file has another text on the disk. @param {string} now */
  disk: (now) => {
    text = now
    tell('change', now)
  },
  /** The person's notes. @param {FileNote[] | null} notes */
  notes: (notes) => void heard.notes?.forEach((/** @type {any} */ p) => p.show(notes)),
  /** @param {number} id */
  reveal: (id) => void heard.notes?.forEach((/** @type {any} */ p) => p.reveal(id)),
  /** The files that are there from now on, and their pictures. @param {string[]} files @param {Record<string, string>} pictures */
  there(files, pictures = {}) {
    Object.assign(given, { files, pictures: { ...given.pictures, ...pictures } })
  },
  /** From now on pictures wait. */
  hold: () => { given.slow = true },
  /** The pictures asked for until now come. Answers how many. */
  give: () => waiting.splice(0).map((go) => go()).length,
  /** The pictures that came to be saved until now are, or only those from the one at `from` on. Answers how many. */
  save: (from = 0) => saves.splice(from).map((go) => go()).length,
  /** How many wait for that. */
  saving: () => saves.length,
  /** What is refused from now on. @param {Record<string, string>} refuses */
  refuse: (refuses) => { given.refuses = refuses },
  come: () => {
    given.slowText = false
    come()
  },
  /** How many listen for something. @param {string} name */
  listen: (name) => heard[name]?.length ?? 0,
  /** agentloft's key for bold; whether the page used it. */
  bold: () => used('bold'),
}
Object.assign(globalThis, { stand })
