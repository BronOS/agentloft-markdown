// A person's hands in the properties, and another program that writes to the file between any two of their moves; drawn by a dice, so that
// a run can be done again by its number. After each move three things are true (test/page/random.mjs):
//
//   - only the row that the act was begun on is another one, and for a press it said then what it says now;
//   - what was typed is in the file, in a field, or was said in a line below;
//   - there is one block of properties at most.
//
// What it knows of the rows comes from `read`; the rest is worked out here in a plain way, and not by the code that it looks after.

import * as sdk from '/sdk/1/editor.js'
import { read } from '../../view/properties/yaml.js'

const { undo, redo } = sdk.commands
const { Prec, StateEffect, Transaction } = sdk.state
const BODY = 'Title\n\nSome words here.\n'

const FIRST = [
  '---\na: 2\nb: important\ntags: [x, y]\nday: 2026-12-29\ndone: false\n---\n',
  '---\nn: 3\nlist:\n  - 1\n  - "1"\nat: 2026-12-29T11:30\ntext: |\n  *much* - |+\n\n# why\n\nz: 1\n---\n',
  '---\nbase: &x first\nmoving: &x second\nboth: [*x, &x third, *x]\nend: *x\nfree: 1\n---\n',
  '---\nonly: 1\n---\n',
  '---\ntags: [1, "1", x]\nempty:\nraw: { q: 1 }\nurl: https://example.test/a\n---\n',
  '\n',
]

/** @param {number} seed */
const dice = (seed) => {
  let s = (seed * 2654435761) % 2147483647 || 1
  return (/** @type {number} */ n) => {
    s = (s * 48271) % 2147483647
    return Math.floor((s / 2147483647) * n)
  }
}

/** @typedef {{ name: string, text: string, from: number, to: number, type: string }} Row */
/** @param {string} doc @returns {{ end: number, rows: Row[], ok: boolean }} */
function look(doc) {
  const [, all] = /^(---[ \t]*\n(?:[\s\S]*?\n)??(?:---|\.\.\.)[ \t]*)(?:\n|$)/.exec(doc) ?? []
  if (all === undefined) return { end: 0, rows: [], ok: true }
  const { rows, wrong } = read(all)
  return {
    end: all.length, ok: wrong === null,
    rows: rows.map((r) => ({ name: r.name || `\n${r.value}`, text: all.slice(r.from, r.to), from: r.from, to: r.to, type: r.type })),
  }
}

/** What each `*name` stands for, by its row and its place there. @param {string} doc */
function means(doc) {
  /** @type {Map<string, string>} */
  const [now, out] = [new Map(), new Map()]
  for (const { name, text, type } of look(doc).rows) {
    if (type !== 'raw' || /: [|>]/.test(text)) continue
    let k = 0
    for (const [, sign, word = ''] of text.matchAll(/([&*])(\w+)/g)) {
      const id = `${name}#${k++}`
      if (sign === '&') now.set(word, id)
      else out.set(id, now.get(word) ?? 'nothing')
    }
  }
  return out
}

const tick = () => new Promise((r) => setTimeout(r))
const $ = (/** @type {string} */ s, /** @type {any} */ on = document) => /** @type {any} */ (on.querySelector(s))
const $$ = (/** @type {string} */ s, /** @type {any} */ on = document) => /** @type {any[]} */ ([...on.querySelectorAll(s)])
const fire = (/** @type {Element} */ el, /** @type {string} */ type) =>
  el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, button: 0 }))
/** In the properties alone: in the text it would be typed. */
const key = (/** @type {string} */ k, /** @type {object} */ more = {}) =>
  $('.md-props :focus')?.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...more }))
const input = (/** @type {Element} */ el) => el.dispatchEvent(new InputEvent('input', { bubbles: true }))
function click(/** @type {any} */ el) {
  fire(el, 'pointerup')
  el.click()
}

/** One run, in a page of its own. Answers what went wrong, with all that was done; null when nothing did. */
/** @param {number} seed @param {number} [most] */
export async function run(seed, most = 14) {
  const { stand } = /** @type {any} */ (globalThis)
  const view = await stand.view()
  const roll = dice(seed)
  const pick = (/** @type {any[]} */ all) => all[roll(all.length)]
  const text = () => view.state.doc.toString()
  /** @type {string[]} */
  const log = []
  let wrong = ''
  let count = 0
  const fail = (/** @type {string} */ what) => { wrong ||= what }

  // ── What is watched ──

  /** The rows that acts go on with: what each is called, what it said, and whether it has to say that still. */
  /** @type {{ name: string, text: string, press: boolean, fresh: Set<string> }[]} */
  let open = []
  /** Rows as the person's acts left and found them, which is all that a step back may bring. @type {Set<string>} */
  const known = new Set()
  /** What was typed, until it is seen in the file or in a line. @type {Set<string>} */
  const typed = new Set()
  const said = new Set()
  let quiet = true
  const heard = (/** @type {any} */ u) => {
    // What another program writes over later was in the file.
    for (const w of typed) if (u.transactions.some((/** @type {any} */ tr) => tr.newDoc.toString().includes(w))) typed.delete(w)
    if (quiet || !u.docChanged || u.startState.doc.eq(u.state.doc)) return
    for (const tr of u.transactions) {
      if (!tr.docChanged || tr.annotation(Transaction.addToHistory) === false) continue
      const [was, now] = [tr.startState.doc.toString(), tr.newDoc.toString()]
      const [a, b] = [look(was), look(now)]
      const left = b.rows.map((r) => r.text)
      const gone = a.rows.filter((r) => {
        const at = left.indexOf(r.text)
        if (at >= 0) left.splice(at, 1)
        return at < 0
      })
      const come = left.map((t) => /** @type {any} */ (b.rows.find((r) => r.text === t)))
      const how = [was, now].map((s) => JSON.stringify(s.replace(/(# c\n){9,}/, '…').slice(0, 300))).join(' → ')
      const fences = (/** @type {string} */ s) => s.split('\n').filter((l) => l === '---').length
      if (fences(now) > Math.max(2, fences(was))) fail(`a second block: ${how}`)
      if (fences(was) > 1 && was.startsWith('---') && now !== was && now.endsWith(was)) fail(`a block above another: ${how}`)
      if (a.ok && a.rows.length > 0 && !b.ok) fail(`it cannot be read any more: ${how}`)
      if (tr.isUserEvent('undo') || tr.isUserEvent('redo')) {
        for (const r of [...gone, ...come]) if (!known.has(r.text)) fail(`a step back changed another row, “${r.text}”: ${how}`)
        // The dashes that a new block begins with are a step of their own.
        const bare = (/** @type {string} */ t, /** @type {number} */ end) => (end > 0 ? t.slice(end + 1) : t.replace(/^---\n?/, '')).trim()
        const dashes = bare(was, a.end) === bare(now, b.end)
        if (!dashes && was.slice(a.end + 1) !== now.slice(b.end + 1) && !/^\n?$/.test(was) && !/^\n?$/.test(now)) {
          if (was.slice(a.end).trim() !== now.slice(b.end).trim()) fail(`a step back changed the text: ${how}`)
        }
        for (const o of open) if (gone.length === 1 && come.length === 1 && gone[0]?.name === o.name) o.fresh.add(come[0]?.name)
        continue
      }
      const names = new Set(open.flatMap((o) => [o.name, ...o.fresh]))
      for (const r of [...gone, ...come]) if (!names.has(r.name)) fail(`“${r.name}” is not what the act was for: ${how}`)
      for (const o of open) {
        const before = gone.find((r) => r.name === o.name)
        if (before === undefined) continue
        if (o.press && before.text !== o.text) fail(`“${o.text}” was seen, and “${before.text}” was changed: ${how}`)
        o.text = come.find((r) => r.name === o.name)?.text ?? o.text
      }
      const [m, n] = [means(was), means(now)]
      const renamed = gone.length === 1 && come.length === 1 && gone[0]?.name !== come[0]?.name
      for (const o of open) if (renamed && gone[0]?.name === o.name) o.fresh.add(come[0]?.name)
      for (const [id, of] of m) {
        if (!b.rows.some((r) => id.startsWith(`${r.name}#`))) continue
        const to = renamed ? of.replace(`${gone[0]?.name}#`, `${come[0]?.name}#`) : of
        if (n.get(id) !== to) fail(`${id} stood for ${of} and stands for ${n.get(id)}: ${how}`)
      }
      if (fences(was) !== 1 && was.slice(a.end).trim() !== now.slice(b.end).trim()) fail(`the text below changed: ${how}`)
      for (const r of [...gone, ...come]) known.add(r.text)
    }
  }
  view.dispatch({ effects: StateEffect.appendConfig.of(Prec.highest(sdk.view.EditorView.updateListener.of(heard))) })
  const watch = new MutationObserver((all) => {
    const lines = all.flatMap((m) => /** @type {any[]} */ ([...m.addedNodes])).filter((n) => n.classList?.contains('al-toast'))
    for (const n of lines) said.add(n.textContent)
  })
  watch.observe(/** @type {Element} */ ($('#page')), { childList: true, subtree: true })
  const lookAfter = (/** @type {string} */ when) => {
    const now = text()
    const fields = $$('#page input, #page textarea').map((e) => String(e.value))
    for (const w of typed) {
      if (now.includes(w) || [...said].some((s) => s.includes(w))) typed.delete(w)
      else if (!fields.some((f) => f.includes(w))) fail(`“${w}” is nowhere, ${when}`)
    }
    const { rows, ok } = look(now)
    const seen = $$('.md-pr:not(.md-new)').length
    const drawn = ok && now.split('\n').length < 3000 && $('#text > .cm-editor').dataset.mode === 'live' && !$('.md-broken')
    if (drawn && rows.length !== seen) fail(`${seen} rows are shown of ${rows.length}, ${when}`)
  }

  // ── The other program ──

  const disk = () => {
    const now = text()
    const { end, rows } = look(now)
    const body = end === 0 ? now.replace(/^---\n/, '') : now.slice(end + 1)
    const lines = rows.map((r) => r.text)
    const n = roll(lines.length || 1)
    const line = lines[n] ?? ''
    const name = /^[\w"]+(?=:)/.exec(line)?.[0]
    const day = '2027-01-15'
    const some = pick(['disabled', '7', '[p, q]', 'true', day, `${day}T10:00`, '', '\n  - 1\n  - o', '{ a: 1 }', '|\n  deep\n'])
    const other = `d${roll(6)}`
    const free = lines.every((l) => !l.startsWith(`${other}:`))
    const all = (/** @type {string[]} */ some_) => (some_.length === 0 ? body : `---\n${some_.join('\n')}\n---\n${body}`)
    const how = roll(20)
    let next = now
    if (how < 4 && name && free) next = all(lines.with(n, line.replace(name, other)))
    else if (how < 9 && name) next = all(lines.with(n, `${name}: ${some}`))
    else if (how < 11) next = all(lines.toSpliced(n, 1))
    else if (how < 13 && lines.length > 1) next = all([...lines.toSpliced(n, 1), line])
    else if (how < 14 && line.includes('1, "1"')) next = all(lines.with(n, line.replace('1, "1"', '"1", 1')))
    else if (how < 15 && free) next = all([`${other}: ${some}`, ...lines])
    else if (how < 16) next = body
    else if (how < 17) next = `---\nbad: [\n${lines.join('\n')}\n---\n${body}`
    else if (how < 18) next = `---\n---\n${body}`
    else if (how < 19) next = `${body}More ${roll(100)}.\n`
    else if (roll(5) === 0) next = `---\n${[...lines, ...Array.from({ length: 3010 }, () => '# c')].join('\n')}\n---\n${body}`
    if (end > 0 && how === 18) next = now + 'More.\n'
    log.push(`disk ${JSON.stringify(next.replace(/(# c\n){9,}/, '…').slice(0, 200))}`)
    stand.disk(next)
  }

  // ── The hands ──

  const word = (/** @type {string} */ kind = 'w') => {
    const w = `${kind}${seed}x${count++}`
    typed.add(w)
    return w
  }
  /** @type {(() => void) | null} */
  let then = null
  const begin = (/** @type {any} */ row, /** @type {boolean} */ press) => {
    const name = row.getAttribute('aria-label')
    const is = look(text()).rows.find((r) => r.name === name || (/^(?:Comment|As written)$/.test(name) && r.name.startsWith('\n')))
    const one = { name: is?.name ?? name, text: is?.text ?? '', press, fresh: /** @type {Set<string>} */ (new Set()) }
    open.push(one)
    return one
  }
  const elsewhere = () => (roll(2) ? view.focus() : ($('.md-props-head button') ?? view.contentDOM).focus())
  /** Escape takes back what is in the field, and in no other. */
  const dropped = () => {
    const on = $('.md-props :focus')
    for (const w of typed) if (String(on?.value).includes(w)) typed.delete(w)
  }
  const act = () => {
    const rows = $$('.md-pr:not(.md-new)').filter((r) => r.getClientRects().length > 0)
    const row = pick(rows)
    const what = roll(18)
    if (row === undefined || what < 2) {
      const more = $('.md-more-props')
      if ($('.md-new')) return
      if (more && !more.hidden && more.getClientRects().length > 0) more.click()
      else if (text().startsWith('\n') && look(text()).end === 0) {
        view.focus()
        quiet = true
        view.dispatch({ changes: { from: 0, insert: '---' }, selection: { anchor: 3 }, userEvent: 'input.type' })
        quiet = false
      }
      const el = $('.md-new input')
      if (!el) return
      const w = roll(4) === 0 && rows.length > 0 ? pick(rows).getAttribute('aria-label') : word('n')
      log.push(`a new one, ${w}`)
      const one = { name: w, text: '', press: false, fresh: /** @type {Set<string>} */ (new Set()) }
      open.push(one)
      el.value = w
      input(el)
      // Enter takes the name that is marked in the list.
      then = pick([() => {
        one.fresh.add($('#md-names [aria-selected=true] .name')?.textContent ?? '')
        key('Enter')
      }, elsewhere])
      return
    }
    const [name, value, icon] = ['name', 'value', 'icon'].map((p) => $(`[data-part=${p}]`, row))
    if (what < 5 && name) {
      const one = begin(row, false)
      const w = roll(6) === 0 ? 'x'.repeat(201) : word()
      if (w.startsWith('x')) typed.add(w.slice(0, 60))
      one.fresh.add(w)
      log.push(`the name of ${one.name}, ${w.slice(0, 20)}`)
      name.focus()
      for (const old of typed) if (old !== w && name.value.includes(old)) typed.delete(old)
      name.value = w
      input(name)
      then = pick([() => key('Enter'), elsewhere, () => {
        dropped()
        key('Escape')
      }])
    } else if (what < 9 && value) {
      // An address is no field.
      const kind = 'value' in value ? value.type : undefined
      const one = begin(row, kind === 'checkbox' || kind?.startsWith('date'))
      log.push(`the value of ${one.name}, ${kind}`)
      fire(value, 'pointerdown')
      value.focus()
      if (kind === 'checkbox') then = () => click(value)
      else if (kind?.startsWith('date')) {
        const day = `2026-0${1 + roll(9)}-1${roll(9)}`
        then = () => {
          fire(value, 'pointerup')
          value.value = kind === 'date' ? day : `${day}T09:15`
          typed.add(day)
          input(value)
        }
      } else if (kind === undefined) fire(value, 'pointerup')
      else {
        fire(value, 'pointerup')
        // What stood there is typed over by the same hand.
        const over = value.inputMode === 'decimal' || row.querySelector('.md-chips')
        for (const w of typed) if (over && value.value.includes(w)) typed.delete(w)
        if (value.inputMode === 'decimal') value.value = roll(2) ? String(roll(99)) : word('1w')
        else if (row.querySelector('.md-chips')) value.value = word()
        else value.value += word()
        input(value)
        then = pick([() => key('Enter'), elsewhere, elsewhere, () => {
          dropped()
          key('Escape')
        }])
      }
    } else if (what < 11 && $('[data-part=cross]', row)) {
      const cross = pick($$('[data-part=cross]', row))
      const one = begin(row, true)
      log.push(`a cross of ${one.name}`)
      fire(cross, 'pointerdown')
      then = () => click(cross)
    } else if (what < 12 && $('.md-say button', row)) {
      const press = $('.md-say button', row)
      const one = begin(row, false)
      log.push(`“${press.textContent}” of ${one.name}`)
      typed.clear()
      fire(press, 'pointerdown')
      then = () => click(press)
    } else if (what < 16 && icon) {
      const one = begin(row, true)
      icon.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
      const item = pick($$('.md-pop button').filter((b) => !b.disabled && !/Source/.test(b.textContent)))
      log.push(`the menu of ${one.name}, ${item?.textContent}`)
      if (item) {
        fire(item, 'pointerdown')
        then = () => click(item)
      }
    } else {
      const one = begin(row, true)
      icon?.focus()
      log.push(`${one.name} by the keys`)
      key(pick(['ArrowUp', 'ArrowDown']), { altKey: true })
    }
  }
  const step = () => {
    const what = roll(3)
    log.push(['undo', 'redo', 'the Undo below'][what] ?? '')
    if (what === 0) undo(view)
    else if (what === 1) redo(view)
    else $('#md-toast button')?.click()
  }
  const other = () => {
    const to = pick(['live', 'live', 'source', 'reading'])
    log.push(to)
    $(`[data-to=${to}]`).click()
  }

  stand.disk(`${pick(FIRST)}${BODY}`)
  $('[data-to=live]').click()
  await tick()
  quiet = false
  for (let n = 0; n < most && wrong === ''; n++) try {
    const mode = $('#text > .cm-editor').dataset.mode
    then = null
    if (mode !== 'live') $('[data-to=live]').click()
    const what = roll(10)
    if (what < 7) act()
    else if (what < 9) step()
    else other()
    for (let k = roll(3); k > 0; k--) {
      disk()
      if (roll(2)) await tick()
    }
    if (roll(8) === 0) step()
    if (roll(12) === 0) other()
    const go = /** @type {any} */ (then)
    go?.()
    if (roll(3) === 0) disk()
    fire(document.body, 'pointerup')
    await tick()
    await new Promise((r) => setTimeout(r, 45))
    lookAfter(`after ${log.at(-1)}`)
    // What is still in a field may be written by any later step.
    open = typed.size > 0 || $('.md-new') ? open.filter((o) => !o.press) : []
  } catch (e) {
    fail(`${e}\n${/** @type {Error} */ (e).stack}`)
  }
  watch.disconnect()
  if (!wrong) return null
  return { seed, wrong, log, text: text().slice(0, 500) }
}
