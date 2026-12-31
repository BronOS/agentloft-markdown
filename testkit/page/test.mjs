// What a test of the page takes: `import { expect, test } from '../../testkit/page/test.mjs'`, then
// `test('…', async ({ doc, page }) => …)`.
//
// The page is the real `view/doc.html` with agentloft's own editor and stylesheet, under the headers a window's frame has. Around it
// is nothing: `view.js` beside this file stands in for the window. An error on the page fails the test.

import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'
import { AGENTLOFT, load, PLUGIN, SDK } from '../agentloft.mjs'

const { expect, test: base } = await load('client/node_modules/@playwright/test/index.mjs')
export { expect }

/** @type {Record<string, string>} */
const TYPES = {
  '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2',
}
/** Where each address is on the disk, the longest first. */
const PLACES = [
  ['/sdk/1/real-view.js', join(SDK, 'view.js')],
  ['/sdk/1/view.js', join(PLUGIN, 'testkit/page/view.js')],
  ['/sdk/1/', SDK],
  ['/theme/', join(AGENTLOFT, 'client/dist/theme')],
  ['/v/page/', PLUGIN],
]

const serve = createServer(async (ask, answer) => {
  const path = decodeURIComponent(new URL(ask.url ?? '/', 'http://x').pathname)
  const [at, to] = PLACES.find(([from]) => path.startsWith(from)) ?? []
  const origin = `http://${ask.headers.host}`
  const code = `${origin}/v/page/ ${origin}/sdk/`
  try {
    if (at === undefined || normalize(path) !== path) throw new Error('nothing there')
    let body = await readFile(at.endsWith('/') ? join(to, path.slice(at.length)) : to)
    answer.setHeader('content-type', TYPES[extname(path)] ?? 'application/octet-stream')
    // As the daemon says it for a view's page (its `view_csp`); the theme's variables, which a window hands in, are one more stylesheet.
    if (path.endsWith('.html')) {
      answer.setHeader('content-security-policy', [
        `sandbox allow-scripts; default-src 'none'; script-src ${code}; style-src ${code} ${origin}/theme/ 'unsafe-inline'`,
        `img-src ${code} data: blob:; font-src ${code} ${origin}/theme/fonts/; form-action 'none'; base-uri 'none'`,
      ].join('; '))
      body = Buffer.from(body.toString().replace('<head>', '<head><link rel="stylesheet" href="/theme/theme.css" />'))
    }
    // The page is of no origin, so its modules come from another one.
    answer.setHeader('access-control-allow-origin', '*')
    answer.setHeader('cache-control', 'max-age=600')
    answer.end(body)
  } catch {
    answer.writeHead(404).end()
  }
})

/** The page of one document, as a test drives it. */
class Doc {
  /** @param {any} page @param {string} url @param {string[]} wrong the errors on the page until now */
  constructor(page, url, wrong) {
    this.wrong = wrong
    this.page = page
    this.url = url
    /** The text one types in. */
    this.body = page.locator('#text > .cm-editor > .cm-scroller > .cm-content')
    this.scroller = page.locator('#text > .cm-editor > .cm-scroller')
  }

  /** Opens a file with this text; what else there is to give: `Given` in `view.js`. */
  async open(text, given = {}) {
    await this.page.addInitScript((g) => { globalThis.given = g }, { ...given, text })
    await this.page.goto(`${this.url}/v/page/view/doc.html`)
    if (given.old) return
    try {
      // The modules may still come: `ready` is asked once the first of them is there, and not frame by frame.
      await this.page.waitForFunction(() => globalThis.stand !== undefined, undefined, { polling: 10 })
      if (given.slowText) return
      await this.page.evaluate(() => globalThis.stand.ready())
    } catch (e) {
      // What stopped the page says more than that nothing came.
      throw this.wrong.length > 0 ? new Error(`the page did not open: ${this.wrong.join('; ')}`) : e
    }
    await this.drawn()
  }

  /** The editor has measured and drawn what changed until now. */
  drawn = () => this.page.evaluate(() => globalThis.stand.drawn())

  /** The parser has read the text to its end, and what it found is drawn. */
  parsed = () => this.page.evaluate(() => globalThis.stand.parsed())

  /** The document as it is now. */
  text = () => this.page.evaluate(async () => (await globalThis.stand.view()).state.doc.toString())
  /** The text handed over last, null when none was. */
  edited = () => this.page.evaluate(() => globalThis.stand.edited)
  /** What the page asked of agentloft by this name: the arguments of each call. */
  calls = (name) => this.page.evaluate((n) => globalThis.stand.calls.filter((c) => c.call === n).map((c) => c.args), name)
  /** The file has another text on the disk. */
  disk = (text) => this.page.evaluate((t) => globalThis.stand.disk(t), text)
  notes = (notes) => this.page.evaluate((n) => globalThis.stand.notes(n), notes)
  reveal = (id) => this.page.evaluate((i) => globalThis.stand.reveal(i), id)
  bold = () => this.page.evaluate(() => globalThis.stand.bold())

  /** Where the caret is in the document, or `[from, to]` of what is selected. */
  caret = () => this.page.evaluate(async () => {
    const { from, to, empty } = (await globalThis.stand.view()).state.selection.main
    return empty ? from : [from, to]
  })

  /** Puts the caret before `words` (their first place in the text), or selects them, and gives the text the keys. */
  async at(words, { select = false, after = false } = {}) {
    await this.page.evaluate(async ([w, s, a]) => {
      const v = await globalThis.stand.view()
      const from = v.state.doc.toString().indexOf(w)
      if (from < 0) throw new Error(`“${w}” is not in the text`)
      v.focus()
      v.dispatch({ selection: s ? { anchor: from, head: from + w.length } : { anchor: a ? from + w.length : from }, scrollIntoView: true })
    }, [words, select, after])
    await this.drawn()
  }

  /** Keys one after another; `Mod` is ⌘ on a Mac and Ctrl elsewhere. */
  async press(...keys) {
    for (const k of keys) await this.page.keyboard.press(k.replace('Mod+', 'ControlOrMeta+'))
  }
  type = (text) => this.page.keyboard.type(text)

  /** Pastes as a browser does: by kind (`text/plain`, `text/html`) and files (`{ name, type, base64 }`), into what has the keys. */
  paste = (kinds, files = []) => this.page.evaluate(([all, some]) => {
    const data = new DataTransfer()
    for (const [kind, words] of Object.entries(all)) data.setData(kind, words)
    for (const { name, type, base64 } of some) {
      data.items.add(new File([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], name, { type }))
    }
    document.activeElement?.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  }, [kinds, files])

  /** Files are held over a place on the screen, and dropped there when they may be, unless `letGo` is false. Answers whether they were. */
  drop = ({ x, y }, files, letGo = true) => this.page.evaluate(([at, some, go]) => {
    const data = new DataTransfer()
    for (const { name, type, base64 } of some) {
      data.items.add(new File([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], name, { type }))
    }
    // Of a drag that a script makes no browser keeps what the page says.
    Object.defineProperty(data, 'dropEffect', { value: 'none', writable: true })
    const tell = (type) => {
      const how = { dataTransfer: data, clientX: at.x, clientY: at.y, bubbles: true, cancelable: true }
      return !document.elementFromPoint(at.x, at.y)?.dispatchEvent(new DragEvent(type, how))
    }
    tell('dragenter')
    // agentloft's module holds back what no page takes, and says `none`.
    return tell('dragover') && data.dropEffect !== 'none' && go && tell('drop')
  }, [{ x, y }, files, letGo])

  /** Presses one of the switch's buttons: Live, Source, Reading. */
  async mode(name) {
    const button = this.page.getByRole('button', { name, exact: true })
    // By the mouse alone: Playwright's own `click` waits for frames, of which a busy computer has few.
    const { x, y, width, height } = await button.boundingBox()
    await this.page.mouse.click(x + width / 2, y + height / 2)
    await expect(button).toHaveAttribute('aria-pressed', 'true')
    await this.drawn()
  }

  /** Scrolls to a place, in pixels from the top, and waits until the page has heard of it: when a text at its very top gets the keys,
   * CodeMirror goes back to the last place it heard of. */
  async scrollTo(top) {
    await this.scroller.evaluate((e, to) => new Promise((done) => {
      if (e.scrollTop === to) return done(undefined)
      e.addEventListener('scroll', () => done(undefined), { once: true })
      e.scrollTop = to
    }), top)
    await this.drawn()
  }

  /** Scrolls from the top to the end, a screen at a time, each one drawn. */
  through = () => this.page.evaluate(() => globalThis.stand.through())
}

export const test = base.extend({
  // One server a worker, on a port of its own.
  // oxlint-disable-next-line no-empty-pattern -- Playwright reads what a fixture needs from this pattern
  site: [async ({}, use) => {
    await new Promise((up) => serve.listen(0, '127.0.0.1', () => up(undefined)))
    await use(`http://127.0.0.1:${/** @type {any} */ (serve.address()).port}`)
    serve.closeAllConnections()
    serve.close()
  }, { scope: 'worker' }],
  doc: async ({ page, site }, use) => {
    const wrong = []
    page.on('pageerror', (e) => wrong.push(e.message))
    page.on('console', (m) => m.type() === 'error' && wrong.push(m.text()))
    await use(new Doc(page, site, wrong))
    expect(wrong, 'errors on the page').toEqual([])
  },
})
