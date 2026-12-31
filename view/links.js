// What a link or a picture in a document means, by its address alone and never by the words around it. A document may come from anybody:
// what is not plainly a web address, a mail address, a file or a heading means nothing, and stays as it is written.

/**
 * @typedef {{ kind: 'web', url: string }} Web
 * @typedef {{ kind: 'mail', address: string }} Mail
 * @typedef {{ kind: 'heading', id: string }} Place a heading of this document
 * @typedef {{ kind: 'file', path: string, line: number | null, folder: boolean }} Near a path as `view.file` takes it
 * @typedef {Web | Mail | Place | Near} Meaning
 */

/** The longest address, in characters: agentloft takes no longer path. */
const LONGEST = 4096
/** Characters that nobody sees, and those that turn around what is read after them: with them one address could look like another. */
const HIDDEN = /[\p{Cc}\u2028\u2029\u202a-\u202e\u2066-\u2069]/u
const SCHEME = /^([a-z][a-z0-9+.-]*):/i
/** One plain address, as agentloft's own rule for a mail link has it. */
const MAIL = /^[\w.!#$&'*+/=^`{|}~-]{1,64}@[a-z0-9-]+(?:\.[a-z0-9-]+)*$/i
/** `src/retry.ts:12`, also with a column. Without a dot or a slash it is a scheme or a port: `tel:12`, `localhost:3000`. */
const AT_LINE = /^([^:]*[./][^:]*):(\d{1,9})(?::\d{1,9})?$/
/** `#L12`, `#L12-L20`. */
const LINE = /^L(\d{1,9})(?:C\d+)?(?:-L?\d+(?:C\d+)?)?$/

/** @type {Record<string, string>} */
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const ESCAPES = /\\([!-/:-@[-`{-~])|&(?:#x([\da-f]{1,6})|#(\d{1,7})|(amp|lt|gt|quot|apos));/gi
/** An address without the escapes of Markdown: `\(`, `&amp;`, `&#40;`. @param {string} text */
const plain = (text) => text.replace(ESCAPES, (all, sign, hex, dec, name) => {
  if (sign !== undefined) return sign
  if (name !== undefined) return NAMED[name.toLowerCase()] ?? all
  const code = hex === undefined ? Number(dec) : Number.parseInt(hex, 16)
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '\ufffd'
})

/** `%20` and the like as what they stand for. An address with a `%` that is none stays as it is. @param {string} text */
function decoded(text) {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}

/** @param {string} text @returns {Web | null} */
function web(text) {
  const u = URL.canParse(text) ? new URL(text) : null
  // `https://bank.example@other.example` is a page of the other one.
  return u === null || u.username !== '' || u.password !== '' ? null : { kind: 'web', url: u.href }
}

/** Of a mail link the address alone counts, as in agentloft. @param {string} text @returns {Mail | null} */
function mail(text) {
  const address = text.split(/[?#]/, 1)[0] ?? ''
  return MAIL.test(address) ? { kind: 'mail', address } : null
}

/**
 * What an address means; null when it means nothing that can be opened.
 * @param {string} written as it is in the document, also between `<` and `>`
 * @param {boolean} [bare] it stands in the text by itself, where `www.example.com` is a page and nothing is a file
 * @returns {Meaning | null}
 */
export function meaningOf(written, bare = false) {
  const text = (bare ? written : plain(written.replace(/^<(.*)>$/s, '$1'))).trim()
  if (text === '' || text.length > LONGEST || HIDDEN.test(text)) return null
  if (/^https?:\/\//i.test(text)) return web(text)
  if (/^mailto:/i.test(text)) return mail(text.slice(7))
  if (bare) return SCHEME.test(text) ? null : /^www\./i.test(text) ? web(`http://${text}`) : mail(text)
  if (text.startsWith('#')) {
    const id = decoded(text.slice(1))
    return HIDDEN.test(id) ? null : { kind: 'heading', id }
  }
  const [address = '', hash = ''] = text.split(/#(.*)/s)
  const [, file, atLine] = AT_LINE.exec(address) ?? []
  if (file === undefined && SCHEME.test(address)) return null
  // No name has a slash in it: this one hides where the path goes.
  if (/%2f/i.test(address)) return null
  // What comes after a `?` is for a server: `shot.png?raw=true`.
  const path = decoded((file ?? address).split('?', 1)[0] ?? '')
  // Two slashes at the start would be another computer.
  if (path === '' || HIDDEN.test(path) || /^[\\/]{2}/.test(path)) return null
  const line = Number(atLine ?? LINE.exec(hash)?.[1] ?? 0)
  return {
    kind: 'file',
    // Else agentloft would take the start of the name for a scheme, and `https%3Aother.example` for a page.
    path: SCHEME.test(path) ? `./${path}` : path,
    line: line > 0 ? line : null,
    folder: /(?:^|\/)\.{0,2}$/.test(path),
  }
}

/**
 * Where a link goes, in words: the real address, whatever the words of the link say.
 * @param {Meaning} to @param {boolean} [gone] no such file is there
 */
export function says(to, gone = false) {
  if (to.kind === 'web') return to.url
  if (to.kind === 'mail') return to.address
  if (to.kind === 'heading') return `#${to.id}`
  if (to.folder) return `${to.path} is a folder, and does not open here`
  return gone ? `${to.path} is not there. Click to make it` : to.path + (to.line === null ? '' : `, line ${to.line}`)
}

/** A heading as an address names it, the way GitHub does. @param {string} words */
const slug = (words) => words.toLowerCase().replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, '').trim().replaceAll(' ', '-')
/** Other programs make one dash of several. @param {string} id */
const loose = (id) => slug(id.normalize()).replace(/[-_]+/g, '-').replace(/^-|-$/g, '')

/**
 * Which of these headings `#id` means, -1 for none. The second one with the same words is `words-1`.
 * @param {readonly string[]} headings their words @param {string} id
 */
export function headingFor(headings, id) {
  /** @type {Map<string, number>} */
  const taken = new Map()
  const names = headings.map((words) => {
    const one = slug(words)
    let name = one
    for (let n = taken.get(one) ?? 0; taken.has(name); name = `${one}-${n}`) taken.set(one, ++n)
    taken.set(name, 0)
    return name
  })
  const exact = names.indexOf(id.toLowerCase())
  const wanted = loose(id)
  return exact >= 0 || wanted === '' ? exact : names.findIndex((name) => loose(name) === wanted)
}
