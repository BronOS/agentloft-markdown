// Pictures that the person pastes or drops. agentloft saves each beside the file, and only then a link to it comes into the text, at the
// place where it was put, wherever that is by then: until a picture is saved the text says nothing of it. One act of the person's saves one
// picture; for more, and for a dropped one, agentloft asks them.

import * as sdk from '/sdk/1/editor.js'
import { RAW } from './live/blocks.js'
import { propertiesEnd } from './live/lines.js'
import { pop } from './menu.js'
import { blockAt } from './paste.js'
import { cells } from './tables/cells.js'
import { tdOf } from './tables/drawn.js'
import { setCell, tableAt } from './tables/edits.js'
import { canType, foundAt, placeAt } from './tables/found.js'
import { theFile } from './there.js'

const { Prec, Transaction } = sdk.state
const { EditorView, ViewPlugin, dropCursor, keymap } = sdk.view
const { isolateHistory } = sdk.commands
const { syntaxTree } = sdk.language

/** @typedef {import('./live/lines.js').State} State */
/** @typedef {import('./live/lines.js').View} View */
/** Where a picture goes, instead of what is between. `c`: the column of a cell that its row does not have yet. */
/** @typedef {{ from: number, to: number, c?: number }} Spot */

/** What agentloft saves; an SVG can have a program in it. */
const KINDS = /^image\/(?:png|jpeg|gif|webp|avif)$/
const MOST_BYTES = 20 * 1024 * 1024

/**
 * The pictures of a paste. A sheet gives a picture of its cells too, and a page gives one with words: then the words are meant.
 * @param {DataTransfer} data @param {() => string} html the words of its HTML
 */
export function picturesOf(data, html) {
  const files = [...data.files]
  const pictures = files.filter((f) => f.type.startsWith('image/'))
  if (pictures.length === 0) return []
  const words = data.getData('text/plain').trim()
  // Of files that are copied the text is their names.
  const names = words.split(/\s*[\r\n]\s*/).every((line) => files.some((f) => line === f.name || line.endsWith(`/${f.name}`)))
  return (words === '' ? html() === '' : names) ? pictures : []
}

/** The link to a picture. @param {string} path as agentloft gives it @param {string} says what one reads where it is not shown */
export function linkTo(path, says) {
  const address = path.split('/').map((part) => encodeURIComponent(part).replaceAll('(', '%28').replaceAll(')', '%29')).join('/')
  return `![${says.replace(/[\\[\]`<|*]/g, '\\$&').replace(/\s+/g, ' ')}](${address})`
}

/** A browser calls each picture without a name so. @param {File} file */
const nameOf = ({ name }) => (/^(?:image\.\w+)?$/i.test(name) ? { name: 'pasted.png', says: 'Pasted picture' }
  : { name, says: name.replace(/\.\w+$/, '') })

/**
 * Whether a picture would only be text here: in code, or in the properties at the top.
 * @param {State} state @param {number} pos
 */
function isText(state, pos) {
  if (pos < propertiesEnd(state)) return true
  for (let n = /** @type {import('./live/lines.js').Node | null} */ (syntaxTree(state).resolveInner(pos, -1)); n !== null; n = n.parent) {
    if (RAW.has(n.name) && n.name !== 'Table' && pos <= n.to) return pos > n.from
  }
  return false
}

/**
 * The links come to their place: into the cell that it is in, else on lines of their own.
 * @param {State} state @param {Spot} spot @param {readonly string[]} links
 * @returns {{ changes: import('./tables/edits.js').Change[], caret: number }}
 */
export function linksAt(state, { from, to, c }, links) {
  const place = placeAt(state, from)
  if (place !== null) {
    const { table, r } = place
    const column = c ?? place.c
    const cell = table.rows[r]?.cells[column]
    const text = cell?.text ?? ''
    const [a, b] = [from, to].map((x) => (cell === undefined ? 0 : Math.max(0, Math.min(text.length, x - cell.from))))
    const [before, after] = [text.slice(0, a), text.slice(b)]
    const put = `${before === '' || /\s$/.test(before) ? '' : ' '}${links.join(' ')}`
    const changes = setCell(table, r, column, `${before}${put}${after === '' || /^\s/.test(after) ? '' : ' '}${after}`)
    const then = state.update({ changes, filter: false })
    const row = tableAt(then.state, then.changes.mapPos(table.rows[r]?.from ?? from, 1))?.rows[r]
    return { changes, caret: (row?.cells[column]?.from ?? from) + before.length + put.length }
  }
  if (tableAt(state, from) !== null) {
    // Its lines are shown as they are written.
    const [before, after] = [state.sliceDoc(from - 1, from), state.sliceDoc(to, to + 1)]
    const insert = `${/\S/.test(before) ? ' ' : ''}${links.join(' ')}`
    return { changes: [{ from, to, insert: insert + (/\S/.test(after) ? ' ' : '') }], caret: from + insert.length }
  }
  // Right below a table a line would be a row of it.
  const line = state.doc.lineAt(from)
  const under = line.number > 1 && tableAt(state, line.from - 1) !== null
  const { change, end } = blockAt(state, from, to, (lead) => links.join(`\n${lead}`), under)
  return { changes: [change], caret: end }
}

/** @typedef {{ spot: Spot, over: string, event: string, typed: boolean, links: string[] | null }} Job */

class Saving {
  /** @param {View} view */
  constructor(view) {
    this.view = view
    /** @type {Set<Job>} */
    this.jobs = new Set()
    /** The person said no to the last picture: until one is saved agentloft does not ask again, and refuses without a word. */
    this.no = false
    this.ends = new AbortController()
    /** The cell under what is dragged. @type {HTMLElement | null} */
    this.cell = null
    const { signal } = this.ends
    // Around the text, since a table keeps its events from the editor. The editor's own come first: it shows the caret of a drop.
    view.scrollDOM.addEventListener('dragenter', (e) => this.over(e), { signal })
    view.scrollDOM.addEventListener('dragover', (e) => this.over(e), { signal })
    view.scrollDOM.addEventListener('drop', (e) => { if (!e.defaultPrevented) this.drop(e) }, { signal })
    view.scrollDOM.addEventListener('dragleave', (e) => {
      if (!(e.relatedTarget instanceof Node && view.scrollDOM.contains(e.relatedTarget))) this.into(null)
    }, { signal })
  }

  destroy() {
    this.ends.abort()
    this.jobs.clear()
  }

  /** @param {import('/sdk/1/editor.js').view.ViewUpdate} u */
  update(u) {
    for (const job of this.jobs) {
      if (u.docChanged) {
        const { spot } = job
        const empty = spot.from === spot.to
        // What is typed at the place was typed after it.
        const from = u.changes.mapPos(spot.from, empty ? -1 : 1)
        job.spot = { ...spot, from, to: Math.max(from, u.changes.mapPos(spot.to, -1)) }
        job.typed ||= u.transactions.some((tr) => tr.docChanged && tr.annotation(Transaction.addToHistory) !== false)
      }
      if (job.links !== null) setTimeout(() => this.land(job))
    }
  }

  /** @param {readonly File[]} files @param {Spot} spot @param {string} event */
  async save(files, spot, event) {
    const { view } = this
    const file = view.state.facet(theFile)
    if (file === null) return
    const good = files.filter((f) => KINDS.test(f.type) && f.size <= MOST_BYTES)
    if (isText(view.state, spot.from)) return this.say(spot, 'There is no picture in code. Put it beside it')
    /** @type {Job} */
    const job = { spot, over: view.state.sliceDoc(spot.from, spot.to), event, typed: false, links: null }
    this.jobs.add(job)
    const links = []
    let words = files.some((f) => !KINDS.test(f.type)) ? 'Only PNG, JPEG, GIF, WebP and AVIF pictures can be saved'
      : good.length < files.length ? 'A picture can have at most 20 MB' : ''
    for (const picture of good) {
      const { name, says } = nameOf(picture)
      try {
        links.push(linkTo(await file.savePicture(new Uint8Array(await picture.arrayBuffer()), name), says))
        this.no = false
      } catch (e) {
        const { code, reason } = /** @type {{ code?: string, reason?: string }} */ (e ?? {})
        if (code === 'cancelled') {
          if (this.no) words = 'Not saved: you said no to a picture before. Copy it and paste it here'
          this.no = true
        }
        // Of what went wrong in saving it agentloft has told them.
        else if (code !== 'failed' && !(code === 'refused' && reason !== 'readOnly')) words = 'The picture was not saved'
        break
      }
      if (!this.jobs.has(job)) return
    }
    if (words !== '') this.say(job.spot, words)
    if (links.length === 0) return void this.jobs.delete(job)
    job.links = links
    this.land(job)
  }

  /** Not while nobody can type, nor in the middle of a word that an input method makes: then with the next change. @param {Job} job */
  land(job) {
    const { view } = this
    const { state } = view
    if (!this.jobs.has(job) || job.links === null || !canType(state) || view.composing || view.plugin(cells)?.now?.ed.composing) return
    this.jobs.delete(job)
    const { spot, over, links, event } = job
    // What was selected goes only when it is still the same.
    const whole = state.sliceDoc(spot.from, spot.to) === over
    const to = whole ? spot : { ...spot, from: spot.to }
    const { changes, caret } = linksAt(state, to, links)
    const { main } = state.selection
    const here = main.from === to.from && main.to === to.to
    view.dispatch({
      changes,
      userEvent: event,
      annotations: isolateHistory.of('full'),
      ...(here ? { selection: { anchor: caret }, scrollIntoView: true } : {}),
    })
  }

  /** Undo right after a paste takes the picture back that did not come yet. */
  giveUp() {
    const job = [...this.jobs].findLast((j) => !j.typed)
    return job !== undefined && this.jobs.delete(job)
  }

  /** @param {Spot} spot @param {string} words */
  say({ from }, words) {
    const { view } = this
    const place = placeAt(view.state, from)
    const at = (place && tdOf(view, place.found.from, place.r, place.c)?.getBoundingClientRect()) ?? view.coordsAtPos(from)
    const { left, top } = view.scrollDOM.getBoundingClientRect()
    pop(at ?? { left: left + 16, bottom: top + 16 }, words, true, [])
  }

  // ── Dropped ──

  /** @param {DragEvent} e */
  over(e) {
    const { dataTransfer: data } = e
    if (data === null || !data.types.includes('Files') || !canType(this.view.state)) return
    // Not every browser says before the drop what they are. No picture: agentloft lets nobody drop it.
    const kinds = [...data.items].filter((i) => i.kind === 'file' && i.type !== '')
    if (kinds.length > 0 && !kinds.some((i) => i.type.startsWith('image/'))) return
    e.preventDefault()
    data.dropEffect = 'copy'
    this.into(tdOver(e))
  }

  /** Says which cell a picture would go into. @param {HTMLElement | null} td */
  into(td) {
    if (this.cell === td) return
    this.cell?.classList.remove('md-into')
    td?.classList.add('md-into')
    this.cell = td
    // The caret of the drop would stay in the text: the editor hears nothing of a table.
    if (td !== null) this.view.contentDOM.dispatchEvent(new DragEvent('dragend'))
  }

  /** @param {DragEvent} e @returns {boolean} whether there were files */
  drop(e) {
    const { view } = this
    const { dataTransfer: data } = e
    this.into(null)
    if (data === null || !data.types.includes('Files') || !canType(view.state)) return false
    // Else the editor would put the text of the files in.
    e.preventDefault()
    const td = tdOver(e)
    const spot = td === null ? null : this.cellAt(td)
    const pos = view.posAtCoords({ x: e.clientX, y: e.clientY }, false)
    if (data.files.length > 0) void this.save([...data.files], spot ?? { from: pos, to: pos }, 'input.drop')
    return true
  }

  /** The end of a cell. @param {HTMLTableCellElement} td @returns {Spot | null} */
  cellAt(td) {
    const { view } = this
    const table = /** @type {HTMLElement} */ (td.closest('.md-table'))
    const found = foundAt(view.state, view.posAtDOM(table))
    const r = [...table.querySelectorAll('tr')].findIndex((tr) => tr.contains(td))
    const row = found && tableAt(view.state, found.head)?.rows[r]
    if (!row) return null
    const cell = row.cells[td.cellIndex]
    return cell === undefined ? { from: row.from, to: row.from, c: td.cellIndex } : { from: cell.to, to: cell.to }
  }
}

/** @param {DragEvent} e */
const tdOver = ({ target }) => (target instanceof Element
  ? /** @type {HTMLTableCellElement | null} */ (target.closest('.md-table :is(td, th)')) : null)

const saving = ViewPlugin.fromClass(Saving)

/** @param {View} view @param {readonly File[]} files @param {Spot} spot @param {string} event */
export const savePictures = (view, files, spot, event) => void view.plugin(saving)?.save(files, spot, event)

/** Undo takes back a picture that is on its way. @param {View} view */
export const giveUp = (view) => view.plugin(saving)?.giveUp() ?? false

/** Pictures that are dropped, and those that are saved now. */
export const savedPictures = [
  saving,
  dropCursor(),
  Prec.highest([
    keymap.of([{ key: 'Mod-z', run: giveUp }]),
    // The undo of a menu.
    EditorView.domEventHandlers({
      beforeinput: (e, view) => e.inputType === 'historyUndo' && giveUp(view),
      drop: (e, view) => view.plugin(saving)?.drop(e) ?? false,
    }),
  ]),
]
