// Pictures that the person pastes or drops. agentloft saves each beside the file, and only then a link to it comes into the text, at the
// place where it was put, wherever that is by then: until a picture is saved the text says nothing of it. One act of the person's saves one
// picture; for more, and for a dropped one, agentloft asks them.

import * as sdk from '/sdk/1/editor.js'
import { carriedBy, placeAfter } from './carry.js'
import { pop } from './menu.js'
import { freeAt, spotAfter, textAt } from './near.js'
import { blockAt } from './paste.js'
import { cells } from './tables/cells.js'
import { tdOf } from './tables/drawn.js'
import { parsedTo, setCell, tableAt } from './tables/edits.js'
import { canType, foundAt, placeAt } from './tables/found.js'
import { theFile } from './there.js'

const { Prec, Transaction } = sdk.state
const { EditorView, ViewPlugin, dropCursor, keymap } = sdk.view
const { isolateHistory, undoDepth } = sdk.commands

/** @typedef {import('./live/lines.js').State} State */
/** @typedef {import('./live/lines.js').View} View */
/** @typedef {import('./tables/edits.js').Change} Change */
/** Where a picture goes, instead of what is between. @typedef {import('./near.js').Spot} Spot */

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
 * The links come to their place: into the cell that it is in, else on lines of their own.
 * @param {State} state @param {Spot} spot @param {readonly string[]} links
 * @param {boolean} [apart] beside a table, or beside code: with an empty line between them
 * @returns {{ changes: Change[], start: number, caret: number }} the first of them begins at `start`, and the last ends at the caret
 */
export function linksAt(state, { from, to, c }, links, apart = false) {
  if (apart) return onLines(state, from, to, links, true)
  const [inFront, behind] = [tableAt(state, from), tableAt(state, to)]
  // Also where a table is shown as it is written a row gets the cell that it lacks.
  const short = c === undefined || inFront === null ? null
    : { table: inFront, r: Math.max(0, inFront.rows.findLastIndex((x) => x.start <= from)), c }
  const place = placeAt(state, from) ?? short
  // Selected from its start to its end or further it goes, as other text does. The caret at its start is in its first cell.
  const all = from < to && inFront !== null && from <= inFront.from && to >= inFront.to
  // Where a table is selected in part nothing goes: the picture comes into the cell where that ends.
  if (place === null && from < to && behind !== null && from < behind.from && to < behind.to && placeAt(state, to) !== null) {
    return linksAt(state, { from: to, to }, links)
  }
  if (place !== null && !all) {
    const { table, r } = place
    const column = c ?? place.c
    const cell = table.rows[r]?.cells[column]
    const text = cell?.text ?? ''
    // What is selected beyond the cell stays, and then what is selected in it does too.
    const [a, b] = [from, cell !== undefined && to > cell.end ? from : to]
      .map((x) => (cell === undefined ? 0 : Math.max(0, Math.min(text.length, x - cell.from))))
    const [before, after] = [text.slice(0, a), text.slice(b)]
    const put = `${before === '' || /\s$/.test(before) ? '' : ' '}${links.join(' ')}`
    const changes = setCell(table, r, column, `${before}${put}${after === '' || /^\s/.test(after) ? '' : ' '}${after}`)
    const then = state.update({ changes, filter: false })
    const row = tableAt(then.state, then.changes.mapPos(table.rows[r]?.from ?? from, 1))?.rows[r]
    const caret = (row?.cells[column]?.from ?? from) + before.length + put.length
    return { changes, start: caret - links.join(' ').length, caret }
  }
  if (inFront !== null && !all) {
    // Its lines are shown as they are written.
    const [before, after] = [state.sliceDoc(from - 1, from), state.sliceDoc(to, to + 1)]
    const room = /\S/.test(before) ? ' ' : ''
    const insert = `${room}${links.join(' ')}`
    const changes = [{ from, to, insert: insert + (/\S/.test(after) ? ' ' : '') }]
    return { changes, start: from + room.length, caret: from + insert.length }
  }
  // Right below a table a line would be a row of it.
  const line = state.doc.lineAt(from)
  return onLines(state, from, to, links, line.number > 1 && tableAt(state, line.from - 1) !== null)
}

/** @param {State} state @param {number} from @param {number} to @param {readonly string[]} links @param {boolean} apart */
function onLines(state, from, to, links, apart) {
  const { change, start, end } = blockAt(state, from, to, (lead) => links.join(`\n${lead}`), apart)
  return { changes: [change], start, caret: end }
}

/** Whether a picture on a line of its own, apart from what is around `pos`, is one there. @param {State} state @param {number} pos */
function isFree(state, pos) {
  const { changes, start } = linksAt(state, { from: pos, to: pos }, ['![a](a)'], true)
  const then = state.update({ changes, filter: false })
  const now = parsedTo(then.state, start + 1)
  return now !== null && textAt(now, start) === null
}

/** Whether a place is in a table, and not all of a table. @param {State} state @param {Spot} spot */
function inTable(state, { from, to }) {
  const table = tableAt(state, from)
  return table !== null && !(from < to && from <= table.from && to >= table.to)
}

/**
 * @typedef {object} Job
 * @property {number} n in the order in which they were pasted
 * @property {Spot} spot
 * @property {boolean} cell it is for a cell of a table
 * @property {string} over what was selected there
 * @property {string} event
 * @property {number} since how many steps of undo were made after it
 * @property {string[] | null} links once they are saved
 */

class Saving {
  /** @param {View} view */
  constructor(view) {
    this.view = view
    /** @type {Set<Job>} */
    this.jobs = new Set()
    /** The person said no to the last picture: until one is saved agentloft does not ask again, and refuses without a word. */
    this.no = false
    this.count = 0
    /** A picture comes into the text now, which is no step after those that wait. */
    this.landing = false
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
      for (const tr of u.docChanged ? u.transactions : []) if (tr.docChanged && this.jobs.has(job)) this.follow(job, tr)
      if (job.links !== null) setTimeout(() => this.land(job))
    }
  }

  /** The place of a picture goes along with the text. @param {Job} job @param {import('/sdk/1/editor.js').state.Transaction} tr */
  follow(job, tr) {
    const { spot } = job
    const { startState: was, state, changes } = tr
    // What is typed at the place was typed after it.
    const from = changes.mapPos(spot.from, spot.from === spot.to ? -1 : 1)
    const mapped = { ...spot, from, to: Math.max(from, changes.mapPos(spot.to, -1)) }
    const [undo, redo] = [tr.isUserEvent('undo'), tr.isUserEvent('redo')]
    const carry = carriedBy(tr)
    const other = tr.annotation(Transaction.addToHistory) === false
    if (carry !== null) {
      const now = placeAfter(carry, spot, mapped, job.cell)
      if (now === null) return void this.jobs.delete(job)
      job.spot = now
    } else if (other) {
      const read = (/** @type {State} */ s, /** @type {number} */ to) => parsedTo(s, Math.min(s.doc.length, to + 1)) ?? s
      Object.assign(job, spotAfter(read(was, spot.to), read(state, mapped.to), changes, spot, mapped, job.cell))
    } else {
      const row = job.cell ? tableAt(was, spot.from)?.rows.findLast((r) => r.start <= spot.from) : undefined
      // Who deletes all of its row, or more, by whatever way, takes the picture back with it.
      if (row !== undefined && changes.touchesRange(row.from, row.to) === 'cover') return void this.jobs.delete(job)
      job.spot = mapped
    }
    // The history forgets its oldest steps, so its length alone does not say how many there were.
    if (undo) job.since--
    else if (redo) job.since++
    else if (!other && undoDepth(state) !== undoDepth(was) && !(this.landing && job.since === 0)) {
      job.since++
    }
  }

  /** @param {readonly File[]} files @param {Spot} spot @param {string} event */
  async save(files, spot, event) {
    const { view } = this
    const file = view.state.facet(theFile)
    if (file === null) return
    const good = files.filter((f) => KINDS.test(f.type) && f.size <= MOST_BYTES)
    const text = textAt(view.state, spot.from, spot.to)
    if (text !== null) return this.say(spot, `There is no picture in ${text}. Put it beside it`)
    /** @type {Job} */
    const job = {
      spot, cell: inTable(view.state, spot), over: view.state.sliceDoc(spot.from, spot.to), event, n: this.count++, since: 0, links: null,
    }
    this.jobs.add(job)
    // What is typed next is a step of its own, and does not go away with what was typed before.
    view.dispatch({ annotations: isolateHistory.of('full') })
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
    const now = parsedTo(state, Math.min(state.doc.length, spot.to + 1)) ?? state
    // What was selected goes only when it is still the same.
    const whole = state.sliceDoc(spot.from, spot.to) === over && (spot.from === spot.to || textAt(now, spot.from, spot.to) === null)
    let to = whole ? spot : { ...spot, from: spot.to }
    // Of those that were pasted at the same place each comes after the ones before it, whichever is saved first.
    const same = [...this.jobs].filter(({ spot: s }) => s.c === to.c && s.from >= to.from && s.to <= to.to)
    let apart = false
    if (to.from === to.to) {
      const { pos, ...free } = freeAt(now, to.from, job.cell && inTable(now, to), (at) => isFree(now, at))
      if (pos !== to.from) to = { from: pos, to: pos }
      ;({ apart } = free)
    }
    const { changes, start, caret } = linksAt(now, to, links, apart)
    const { main } = state.selection
    const here = main.from === to.from && main.to === to.to
    this.landing = true
    view.dispatch({
      changes,
      userEvent: event,
      annotations: isolateHistory.of('full'),
      ...(here ? { selection: { anchor: caret }, scrollIntoView: true } : {}),
    })
    this.landing = false
    for (const j of same) j.spot = j.n > job.n ? { from: caret, to: caret } : { from: start, to: start }
  }

  /** Undo right after a paste takes the picture back that did not come yet. */
  giveUp() {
    const job = [...this.jobs].findLast((j) => j.since === 0)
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
