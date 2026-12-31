// The properties at the top of a file, as plain functions: which rows their YAML has, and what an act changes in it. The file is the only
// store, so the type of a value is guessed from how it is written. This is no reader of YAML: it knows the rows that a field can show, and
// takes all else as it is written (`raw`). What it is not sure of is raw too, and nobody writes that but the person, in Source.

/** @typedef {{ from: number, to: number }} Span */
/** @typedef {{ from: number, to: number, insert: string }} Change */
/** The types that one can choose. @typedef {'text' | 'list' | 'number' | 'checkbox' | 'date' | 'datetime'} Type */
/** @typedef {Span & { value: string }} Item a value of a list, with its quotes */
/**
 * A property, from the start of its first line to the end of its last, or a comment.
 * @typedef {object} Row
 * @property {Type | 'link' | 'empty' | 'raw' | 'comment'} type
 * @property {string} name none of a comment, nor of a line that is YAML and still not `name: value`
 * @property {Span} key where the name is written
 * @property {number} from
 * @property {number} to
 * @property {number} colon right after the `:`
 * @property {Span} at where the value is written, on the line of the name: without the spaces around it
 * @property {string} value of a list nothing, and of what is raw or a comment the text to show
 * @property {string} quote
 * @property {'flow' | 'block'} style of a list: `[a, b]`, or one item a line
 * @property {Item[]} items
 * @property {string} lead what stands before each item of a `block`
 */
/** @typedef {{ line: number, why: string }} Wrong the line of the file, from 1 */
/**
 * @typedef {object} Read
 * @property {Row[]} rows none when it cannot be read
 * @property {Wrong | null} wrong
 * @property {Span} inner all between the two `---`, without the last line break
 * @property {number} close where the line of the second `---` begins
 * @property {number} end where it ends
 */

/** What a value of this type is, for a line that says what is missing. */
export const NEEDS = { number: 'a number', checkbox: 'true or false', date: 'a date', datetime: 'a date with a time' }
/** The names that are offered for a new property, and what an empty one of that name is. @type {ReadonlyMap<string, Type>} */
export const KNOWN = new Map([
  ['tags', 'list'], ['aliases', 'list'], ['date', 'date'], ['status', 'text'], ['author', 'text'], ['title', 'text'], ['due', 'date'],
  ['draft', 'checkbox'],
])

// ── What a value is ──

/** @param {string} s */
export const isNumber = (s) => /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?$/i.test(s)

/** @param {string} s a day of the calendar: 2026-02-30 is none */
export function isDate(s) {
  const [, y, m, d] = (/^(\d{4})-(\d\d)-(\d\d)$/.exec(s) ?? []).map(Number)
  if (y === undefined || m === undefined || d === undefined || m < 1 || m > 12 || d < 1) return false
  const leap = y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0)
  return d <= /** @type {number} */ ([31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1])
}
/** @param {string} s */
export function isTime(s) {
  const [, day = '', hour, minute, second = '0'] = /^([\d-]{10})[T ](\d\d):(\d\d)(?::(\d\d))?$/.exec(s) ?? []
  return isDate(day) && Number(hour) < 24 && Number(minute) < 60 && Number(second) < 60
}
/** @param {string} s */
export const isLink = (s) => /^https?:\/\/\S+$/.test(s)

/** @param {string} s a value without quotes */
function guess(s) {
  if (/^(?:~|null|Null|NULL|)$/.test(s)) return 'empty'
  if (isNumber(s)) return 'number'
  if (/^(?:true|True|TRUE|false|False|FALSE)$/.test(s)) return 'checkbox'
  return isDate(s) ? 'date' : isTime(s) ? 'datetime' : isLink(s) ? 'link' : 'text'
}

/**
 * What another program may take these letters for when they have no quotes, though they are meant as text; '' when all read text. Older
 * readers know more of these than YAML has now: `yes`, `12:30`, `0x1F`.
 * @param {string} s
 */
function other(s) {
  if (/^(?:~|null|)$/i.test(s)) return 'nothing'
  if (/^(?:true|false|yes|no|on|off|y|n)$/i.test(s)) return 'yes or no'
  if (/^\d{4}-\d\d?-\d\d?(?:$|[Tt\s])/.test(s)) return 'a date'
  if (/^[-+]?\d[\d_]*(?::\d+)+(?:\.\d*)?$/.test(s)) return 'a time'
  if (isNumber(s) || /^[-+]?(?:0[box][\da-f_]+|(?=_*\d)[\d_]+(?:\.[\d_]*)?(?:e[-+]?\d+)?|\.(?:inf|nan))$/i.test(s)) return 'a number'
  return /^(?:=|<<)$/.test(s) ? 'a sign' : ''
}

/** What no line of a field can hold. */
// oxlint-disable-next-line no-control-regex -- these are the ones meant
const HIDDEN = /[\u0000-\u0008\u000a-\u001f\u007f-\u009f\u2028\u2029\ufeff\ud800-\udfff]/u

/** @param {string} s without the spaces around it, which here are only what YAML takes for spaces */
export function bare(s) {
  // One by one from both ends: an expression would begin anew at each space of a long gap in the middle.
  let [a, z] = [0, s.length]
  while (a < z && (s[a] === ' ' || s[a] === '\t')) a++
  while (z > a && (s[z - 1] === ' ' || s[z - 1] === '\t')) z--
  return s.slice(a, z)
}

// ── Reading ──

/** It is no YAML: the line and why. */
class Bad extends Error {
  /** @param {number} at a place in the line @param {string} why */
  constructor(at, why) {
    super(why)
    this.at = at
  }
}

const QUOTED = /^(?:"(?:[^"\\]|\\.)*"|'(?:[^']|'')*')/

/**
 * The name that a line begins with, and how long it is with its `:`; null when it is no `name: value`.
 * @param {string} s @returns {{ key: string, length: number } | null}
 */
function headOf(s) {
  const ends = (/** @type {number} */ n) => s[n] === undefined || s[n] === ' ' || s[n] === '\t'
  if (/^["']/.test(s)) {
    const [key] = QUOTED.exec(s) ?? []
    if (key === undefined) return null
    let n = key.length
    while (s[n] === ' ' || s[n] === '\t') n++
    return s[n] === ':' && ends(n + 1) ? { key, length: n + 1 } : null
  }
  // Three dashes or dots and a space begin or end a whole document.
  if (!/^(?:[^\s#?:,[\]{}&*!|>'"%@`-]|[-?:](?=[^\s#]))/.test(s) || /^(?:---|\.\.\.)[ \t]/.test(s)) return null
  for (let n = s.indexOf(':', 1); n > 0; n = s.indexOf(':', n + 1)) {
    if (!ends(n + 1)) {
      if (/\s/.test(s.charAt(n + 1))) return null
      continue
    }
    const key = bare(s.slice(0, n))
    return /\s#/.test(key) ? null : { key, length: n + 1 }
  }
  return null
}

/** What is in the quotes; null when a field cannot hold it. @param {string} s */
function unquoted(s) {
  /** @type {string} */
  let value
  if (s.startsWith("'")) value = s.slice(1, -1).replaceAll("''", "'")
  else {
    try {
      // The signs that JSON has after a `\` YAML has too, and the others are left alone.
      value = JSON.parse(s)
    } catch {
      return null
    }
  }
  return HIDDEN.test(value) ? null : value
}

/**
 * One value on one line; null when it is something a field cannot hold.
 * @param {string} s @param {number} at where it stands
 */
function scalar(s, at) {
  if (/^["']/.test(s)) {
    const [all] = QUOTED.exec(s) ?? []
    if (all === undefined) throw new Bad(at, `a quote ${s.charAt(0)} is opened and not closed`)
    const rest = s.slice(all.length)
    if (rest !== '') {
      if (/^[ \t]+#/.test(rest)) return null
      throw new Bad(at, 'there is text after the closing quote')
    }
    const value = unquoted(all)
    return value === null ? null : { type: isLink(value) ? /** @type {const} */ ('link') : /** @type {const} */ ('text'), value, quote: s.charAt(0) }
  }
  if (/^(?:[&*!|>{}[\]%@`#,]|[-?:](?:[ \t]|$))/.test(s) || /[ \t]#/.test(s) || HIDDEN.test(s)) return null
  if (/:(?:[ \t]|$)/.test(s)) throw new Bad(at, 'there is a second colon. A value with a colon goes in quotes')
  const type = guess(s)
  return { type, value: type === 'empty' ? '' : s, quote: '' }
}

/** What stands between the brackets of a list on one line; null when it is more than a list of values. */
/** @param {string} s @param {number} at @returns {Item[] | null} */
function flow(s, at) {
  /** @type {Item[]} */
  const items = []
  let i = 1
  const space = () => {
    while (/[ \t]/.test(s[i] ?? '')) i++
  }
  for (;;) {
    space()
    if (s[i] === ']') break
    if (i >= s.length) throw new Bad(at, 'a bracket [ is opened and not closed')
    const [text = ''] = (/["']/.test(s[i] ?? '') ? QUOTED : /^[^,[\]{}]*/).exec(s.slice(i)) ?? []
    const item = bare(text)
    // Two commas, a list or names in the list, a quote that is not closed.
    if (item === '') {
      if (!s.includes(']', i)) throw new Bad(at, 'a bracket [ is opened and not closed')
      return null
    }
    const one = /:(?:[ \t]|$)/.test(item) && !/^["']/.test(item) ? null : scalar(item, at)
    if (one === null || one.type === 'empty') return null
    items.push({ from: at + i, to: at + i + item.length, value: one.value })
    i += text.length
    space()
    if (s[i] === ',') i++
    else if (i >= s.length) throw new Bad(at, 'a bracket [ is opened and not closed')
    else if (s[i] !== ']') return null
  }
  if (i === s.length - 1) return items
  if (/^[ \t]+#/.test(s.slice(i + 1))) return null
  throw new Bad(at, 'there is text after the closing bracket')
}

/** @typedef {Span & { text: string }} Line */

/** One item a line; null when it is more than that. @param {Line[]} lines @returns {{ lead: string, items: Item[] } | null} */
function block(lines) {
  let lead = ''
  /** @type {Item[]} */
  const items = []
  for (const [n, { text, from }] of lines.entries()) {
    if (bare(text) === '') continue
    const [all, before = ''] = /^( *- +)\S/.exec(text) ?? []
    if (all === undefined || (items.length > 0 && before.indexOf('-') !== lead.indexOf('-'))) return null
    if (items.length === 0) lead = before
    const item = bare(text.slice(before.length))
    // Names of their own, or a list, below the `-`.
    if (headOf(item) !== null || (/:(?:[ \t]|$)/.test(item) && !/^["']/.test(item))) return null
    // Its quote may be closed on a line below.
    if (/^["']/.test(item) && !closes(item) && closes([item, ...lines.slice(n + 1).map((l) => l.text)].join('\n'))) return null
    const one = scalar(item, from)
    if (one === null || one.type === 'empty') return null
    items.push({ from: from + before.length, to: from + before.length + item.length, value: one.value })
  }
  return { lead, items }
}

/** Whether what a value begins with on this line is closed on those below. @param {string} s all of it */
function closes(s) {
  if (/^["']/.test(s)) return QUOTED.test(s)
  const inner = s.replace(/"(?:[^"\\]|\\.)*"|'(?:[^']|'')*'/g, '')
  return s.startsWith('[') ? inner.includes(']') : inner.includes('}')
}

/**
 * @param {string} text the start of a file, up to the end of its second `---`; a line break is one letter
 * @returns {Read}
 */
export function read(text) {
  /** @type {Line[]} */
  const lines = []
  for (let at = 0; at <= text.length;) {
    const end = text.indexOf('\n', at)
    const to = end < 0 ? text.length : end
    lines.push({ text: text.slice(at, to), from: at, to })
    at = to + 1
  }
  const last = /** @type {Line} */ (lines.at(-1))
  const first = /** @type {Line} */ (lines[0])
  const inner = { from: first.to + 1, to: Math.max(first.to + 1, last.from - 1) }
  const all = { inner, close: last.from, end: last.to }
  try {
    return { ...all, rows: rowsOf(lines.slice(1, -1)), wrong: null }
  } catch (e) {
    if (!(e instanceof Bad)) throw e
    return { ...all, rows: [], wrong: { line: lines.findLastIndex((l) => l.from <= e.at) + 1, why: e.message } }
  }
}

/** The start of such a text, as all of a value, or behind a name or a `-`. */
const KEEPS = /(?:^|[-:][ \t]+)(?:[&!]\S*[ \t]+)*[|>](?:\d\+|\+\d?)(?:[ \t]+#.*)?$/

/** @param {Line[]} lines @returns {Row[]} */
function rowsOf(lines) {
  /** @type {Row[]} */
  const rows = []
  /** @type {Map<string, number>} */
  const seen = new Map()
  for (let i = 0; i < lines.length;) {
    // The first line of the file is the one with the dashes.
    const number = i + 2
    const { text, from, to } = /** @type {Line} */ (lines[i])
    if (bare(text) === '') {
      i++
      continue
    }
    /** @type {Row} */
    const row = {
      type: 'raw', name: '', key: { from, to: from }, from, to, colon: from, at: { from, to }, value: bare(text), quote: '',
      style: 'block', items: [], lead: '  - ',
    }
    if (/^[ \t]*#/.test(text)) {
      rows.push({ ...row, type: 'comment' })
      i++
      continue
    }
    if (/^ *\t/.test(text)) throw new Bad(from, 'it starts with a tab. YAML takes spaces only')
    if (text.startsWith(' ')) throw new Bad(from, 'it is indented and belongs to nothing above it')
    const head = headOf(text)
    const key = head?.key ?? ''
    const v = bare(text.slice(head?.length ?? 0))
    // The lines below that are a part of it: those further in, and the items of a list that begin where the name does.
    const mine = (/** @type {string} */ s) => /^[ \t]+[^\s#]/.test(s) || (/^(?:#|$)/.test(v) && head !== null && /^-(?:[ \t]|$)/.test(s))
    const deep = /^[|>]/.test(v) || (/^(?:[&!]\S*[ \t]+)+[|>]/.test(v))
    let j = i + 1
    for (let k = j; k < lines.length; k++) {
      const s = /** @type {Line} */ (lines[k]).text
      if (mine(s) || (deep && /^[ \t]+\S/.test(s))) j = k + 1
      else if (bare(s) !== '' && !/^[ \t]*#/.test(s)) break
    }
    // A text that keeps the empty lines below it (`|+`): they are what it says.
    if ([v, ...lines.slice(i + 1, j).map((l) => bare(l.text))].some((s) => KEEPS.test(s))) {
      while (j < lines.length && bare(/** @type {Line} */ (lines[j]).text) === '') j++
    }
    const under = lines.slice(i + 1, j)
    row.to = /** @type {Line} */ (lines[j - 1]).to
    i = j
    if (head === null) {
      // YAML has more ways to begin a line: an anchor, a tag, `? `, names in braces. They have no name that a row could show.
      if (!/^(?:[&!*{]|\?(?:[ \t]|$))/.test(text)) throw new Bad(from, 'it is not “name: value”')
      rows.push({ ...row, value: written(under, text) })
      continue
    }
    const name = /^["']/.test(key) ? unquoted(key) : key
    const colon = from + head.length
    const begins = v === '' ? colon : from + text.indexOf(v, head.length)
    Object.assign(row, { name: name ?? key, key: { from, to: from + key.length }, colon, at: { from: begins, to: begins + v.length } })
    const before = seen.get(row.name)
    if (before !== undefined) throw new Bad(from, `“${row.name}” is there already, on line ${before}`)
    seen.set(row.name, number)
    rows.push(name === null || key === '<<' ? { ...row, value: written(under, v) } : { ...row, ...valueOf(v, begins, under, deep) })
  }
  return rows
}

/** @param {string} v @param {number} at @param {Line[]} under @param {boolean} deep @returns {Partial<Row>} */
function valueOf(v, at, under, deep) {
  const raw = { value: written(under, v) }
  if (under.length > 0) {
    // Below words that go on, and below nothing, the spaces mean something.
    const words = !/^["'[{|>&*!#]/.test(v)
    const tab = words ? under.find((l) => /^ *\t/.test(l.text) && bare(l.text) !== '') : undefined
    if (tab !== undefined) throw new Bad(tab.from, 'it starts with a tab. YAML takes spaces only')
    const deeper = words && v !== '' ? under.find((l) => headOf(bare(l.text)) !== null) : undefined
    if (deeper !== undefined) throw new Bad(deeper.from, 'it is indented and belongs to nothing above it')
    if (!deep && /^["'[{]/.test(v) && !closes([v, ...under.map((l) => l.text)].join('\n'))) {
      throw new Bad(at, /^["']/.test(v) ? `a quote ${v.charAt(0)} is opened and not closed`
        : `a bracket ${v.charAt(0)} is opened and not closed`)
    }
    const list = v === '' ? block(under) : null
    return list === null ? raw : { type: 'list', style: 'block', value: '', ...list }
  }
  if (v.startsWith('{') && !closes(v)) throw new Bad(at, 'a bracket { is opened and not closed')
  if (v.startsWith('[')) {
    const items = flow(v, at)
    return items === null ? raw : { type: 'list', style: 'flow', value: '', items }
  }
  return scalar(v, at) ?? raw
}

/** What is raw, as one reads it: without the spaces that all its lines begin with. @param {Line[]} under @param {string} v */
function written(under, v) {
  const deep = Math.min(...under.filter((l) => bare(l.text) !== '').map((l) => /** @type {RegExpExecArray} */ (/^ */.exec(l.text))[0].length))
  return [...(v === '' ? [] : [v]), ...under.map((l) => l.text.slice(deep))].join('\n')
}

// ── Writing ──

/** @param {string} s in one line, without what a line cannot hold */
const oneLine = (s) => s.replace(/[\n\r\u0085\u2028\u2029]+/g, ' ').replace(new RegExp(HIDDEN, 'gu'), '')

/**
 * A text as YAML: without quotes when it reads back as the same text, else in them.
 * @param {string} text
 * @param {{ quote?: string, inFlow?: boolean, was?: string | undefined }} [how] `quote`: those it has already;
 *   `was`: what it was without quotes, when the person began.
 *   `12:30` had none though an older reader takes it for a number, so `12:45` gets none either.
 */
export function yaml(text, { quote = '', inFlow = false, was } = {}) {
  const s = oneLine(text)
  if (quote === "'") return `'${s.replaceAll("'", "''")}'`
  if (s === '' && quote === '') return ''
  const like = other(s)
  const plain = quote === '' && s === bare(s) && (like === '' || (was !== undefined && other(was) === like && guess(s) === 'text'))
    && !/^(?:[-?:](?:[ \t]|$)|[,[\]{}#&*!|>'"%@`])/.test(s) && !/:(?:[ \t]|$)|[ \t]#/.test(s) && !(inFlow && /[,[\]{}]|^[-?:]/.test(s))
  return plain ? s : JSON.stringify(s)
}

/** What is typed into a property that has nothing yet: a number is a number then, and a date a date. @param {string} text */
export function typed(text) {
  const s = bare(oneLine(text))
  return ['text', 'empty', 'link'].includes(guess(s)) ? yaml(s) : s
}

/** So long a name may be. YAML takes no more than 1,024 letters, with the quotes and what stands for a letter in them. */
export const LONGEST = 200

/** A name that would be a number, a date or yes to somebody is a name in quotes. @param {string} name */
export function keyOf(name) {
  const s = oneLine(name)
  return headOf(`${s}: x`)?.key === s && other(s) === '' && !/^(?:["']|---|\.\.\.$)|:$/.test(s) && !HIDDEN.test(s) ? s : JSON.stringify(s)
}

/** What a row says as text: of a list its values. @param {Row} row */
export const textOf = ({ type, items, value }) => (type === 'list' ? items.map((i) => i.value).join(', ') : value)

/**
 * The value of a row as another type: YAML, or the values of a list. Undefined when it does not fit.
 * @param {Row} row @param {Type} type @returns {string | string[] | undefined}
 */
export function as(row, type) {
  const text = textOf(row)
  const s = bare(text)
  if (type === 'text') return yaml(text)
  if (type === 'list') return row.type === 'link' ? [s] : s.split(',').map(bare).filter(Boolean)
  if (type === 'number') return s === '' || isNumber(s) ? s : undefined
  if (type === 'checkbox') return /^(?:true|yes|on|1)$/i.test(s) ? 'true' : /^(?:false|no|off|0|)$/i.test(s) ? 'false' : undefined
  if (type === 'date') return s === '' || isDate(s) ? s : isTime(s) ? s.slice(0, 10) : undefined
  return s === '' || isTime(s) ? s : isDate(s) ? `${s}T00:00` : undefined
}

// ── Acts: what each changes in the text, and nothing else ──

/** Only what is another one: what is around it stays, with the notes on it. @param {string} text @param {Span} at @param {string} now */
export function only(text, { from, to }, now) {
  const was = text.slice(from, to)
  const most = Math.min(was.length, now.length)
  let a = 0
  while (a < most && was[a] === now[a]) a++
  let z = 0
  while (z < most - a && was.at(-1 - z) === now.at(-1 - z)) z++
  return was === now ? [] : [{ from: from + a, to: to - z, insert: now.slice(a, now.length - z) }]
}

/** The value of a row becomes this one. @param {string} text @param {Row} row @param {string} now @returns {Change[]} */
export function setValue(text, row, now) {
  const { colon, at, type, style } = row
  // Of a list with an item a line all of them go.
  if (type === 'list' && style === 'block') return [{ from: colon, to: row.to, insert: now === '' ? '' : ` ${now}` }]
  // The one space that each row has before its value goes along; others are the person's.
  if (now === '') {
    const from = at.from === colon + 1 && text[colon] === ' ' ? colon : at.from
    return at.to > at.from ? [{ from, to: at.to, insert: '' }] : []
  }
  if (at.to > at.from) return only(text, at, now)
  // After a `name:` that has nothing the spaces are at the end of a line, where nobody sees them.
  return text[colon] === ' ' ? [{ from: colon + 1, to: colon + 1, insert: now }] : [{ from: colon, to: colon, insert: ` ${now}` }]
}

/**
 * A row becomes a list of these, one a line.
 * @param {string} text @param {Row} row @param {readonly string[]} values @returns {Change[]}
 */
export function setList(text, row, values) {
  if (values.length === 0) return setValue(text, row, '[]')
  return [{ from: row.colon, to: row.to, insert: values.map((v) => `\n  - ${yaml(v)}`).join('') }]
}

/** More values at the end of a list. @param {string} text @param {Row} row @param {readonly string[]} values @returns {Change[]} */
export function addItems(text, row, values) {
  const last = row.items.at(-1)
  if (values.length === 0) return []
  if (row.type !== 'list' || last === undefined) return setList(text, row, values)
  if (row.style === 'flow') return [{ from: last.to, to: last.to, insert: values.map((v) => `, ${yaml(v, { inFlow: true })}`).join('') }]
  return [{ from: row.to, to: row.to, insert: values.map((v) => `\n${row.lead}${yaml(v)}`).join('') }]
}

/** @param {string} text @param {Row} row @param {number} n which of its values goes @returns {Change[]} */
export function dropItem(text, row, n) {
  const { items, style } = row
  const [item, before, after] = [items[n], items[n - 1], items[n + 1]]
  if (item === undefined) return []
  if (style === 'flow') {
    if (after !== undefined) return [{ from: item.from, to: after.from, insert: '' }]
    // A comma may stand behind the last one, and never alone.
    const comma = text.indexOf(',', item.to)
    if (before === undefined && comma >= 0 && comma < row.at.to) return [{ from: item.from, to: comma + 1, insert: '' }]
    return [{ from: before?.to ?? item.from, to: item.to, insert: '' }]
  }
  if (items.length === 1) return setValue(text, row, '[]')
  const end = text.indexOf('\n', item.to)
  return [{ from: text.lastIndexOf('\n', item.from), to: end < 0 ? text.length : end, insert: '' }]
}

/** @param {string} text @param {Row} row @param {string} name @returns {Change[]} */
export const rename = (text, row, name) => only(text, row.key, keyOf(name))

/**
 * A row goes to another place: before the one that is `to` now, or below the last.
 * @param {string} text @param {Read} read @param {number} from @param {number} to @returns {Change[]}
 */
export function move(text, { rows }, from, to) {
  const row = rows[from]
  const next = rows[to]
  const last = rows.at(-1)
  if (row === undefined || last === undefined || to === from || to === from + 1 || to < 0 || to > rows.length) return []
  const lines = text.slice(row.from, row.to + 1)
  const at = next?.from ?? last.to + 1
  const changes = [{ from: row.from, to: row.to + 1, insert: '' }, { from: at, to: at, insert: lines }]
  return to < from ? changes.toReversed() : changes
}

/**
 * A row goes away, and with the last one the two `---`.
 * @param {string} text all up to the end of the second `---` @param {Read} read @param {number} n @param {boolean} more a line is below it
 * @returns {Change[]}
 */
export function remove(text, { rows, end, inner }, n, more) {
  const row = rows[n]
  if (row === undefined) return []
  if (rows.length === 1) return [{ from: 0, to: more ? end + 1 : end, insert: '' }]
  let to = row.to + 1
  // An empty line below the `---` with no name after it is a rule and some text, and no properties (`endIn`, ../live/lines.js).
  if (row.from === inner.from && rows.every((r) => r === row || r.name === '')) {
    for (let next = text.indexOf('\n', to); next >= 0 && bare(text.slice(to, next)) === ''; next = text.indexOf('\n', to)) to = next + 1
  }
  return [{ from: row.from, to, insert: '' }]
}

/**
 * A new property, below the last one. Without any the two `---` come with it.
 * @param {Read | null} read @param {string} name @param {boolean} [dash] the first `---` is there already
 * @returns {{ changes: Change[], caret: number }} `caret`: where its value would be
 */
export function add(read, name, dash = false) {
  const line = `${keyOf(name)}:${KNOWN.get(name) === 'checkbox' ? ' false' : ''}`
  if (dash) return { changes: [{ from: 3, to: 3, insert: `\n${line}\n---` }], caret: 4 + line.length }
  if (read === null) return { changes: [{ from: 0, to: 0, insert: `---\n${line}\n---\n` }], caret: 4 + line.length }
  return { changes: [{ from: read.close, to: read.close, insert: `${line}\n` }], caret: read.close + line.length }
}
