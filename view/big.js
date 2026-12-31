// Files that Live is slow with are opened as Source, which says so. What is slow was measured, and it is hardly the length: in 5 MB a key
// takes some 10 to 20 ms, against 10 in 1 MB (Safari: up to 40 in both Live and Source). It is a large table, since all of its cells are on the page as soon as one is in sight, and the time
// after a long text opens, in which its end has no looks yet.

/**
 * So many cells one table may have. The slowest place in a table of 4,000 took 22 ms a key in Chromium and 35 in Safari, of 8,000 it was
 * 58 and 76, and of 20,000 it was 93 and 170, against 24 in Source.
 */
export const MOST_CELLS = 5000
/**
 * So many letters a text may have. The parser reads about a million in a second, and until it comes there Live shows the marks and lines
 * of the end as they are written. A longer one cannot be saved either.
 */
export const MOST_TEXT = 5_000_000

/** What a line has before its words: quotes, and the marks of lists. */
const FRONT = /^[ \t>]*(?:(?:[-+*]|\d{1,9}[.)])[ \t>]+)*/
const LEAD = /^[ \t>]*/
/** What begins right below a table without an empty line, and ends it. Any other words there are a row, with a pipe or without one. */
const ENDS = new RegExp(['#{1,6}(?:[ \t]|$)', '`{3,}[^`]*$', '~{3}', '[-+*][ \t]+\\S', '1[.)][ \t]+\\S', '<(?:!--|\\?|![A-Z])',
  '</?(?:address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption'
    + '|figure|footer|form|frame|frameset|h[1-6]|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option'
    + '|p|param|section|source|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul)(?:[ \t]|/?>|$)',
  '<(?:script|pre|style|textarea)(?:[ \t>]|$)'].map((x) => `^${x}`).join('|'), 'i')

/** The cells of a row, as the parser counts them. @param {string} row */
function widthOf(row) {
  let [count, words, first] = [0, false, true]
  for (let i = 0; i < row.length; i++) {
    const sign = row[i]
    if (sign === '|') {
      if (words || !first) count++
      ;[words, first] = [false, false]
    } else if (sign !== ' ' && sign !== '\t' && sign !== '\r') words = true
    // What comes after a `\` is only a sign.
    if (sign === '\\') i++
  }
  return words ? count + 1 : count
}

/** The columns that a line of dashes makes; 0 when it is none. @param {string} row */
function dashesIn(row) {
  if (/[^ \t\r|:-]/.test(row) || !row.includes('|')) return 0
  const cells = row.split('|').map((cell) => cell.trim())
  // The outer pipes.
  if (cells[0] === '') cells.shift()
  if (cells.at(-1) === '') cells.pop()
  return cells.every((cell) => /^:?-+:?$/.test(cell)) ? cells.length : 0
}

/** Whether a row is only three or more of one sign. @param {string} row */
const isRule = (row) => /^[-*_]/.test(row) && /^(?:-{3,}|\*{3,}|_{3,})$/.test(row.replace(/[ \t\r]+/g, ''))

const quotesIn = (/** @type {string} */ lead) => lead.split('>').length

/** Whether a line begins a paragraph. @param {string} text @param {number} from */
function isFirst(text, from) {
  if (from === 0) return true
  const row = text.slice(text.lastIndexOf('\n', from - 2) + 1, from - 1).replace(LEAD, '')
  return row.trim() === '' || /^#{1,6}[ \t]/.test(row) || isRule(row)
}

/**
 * The most cells that a table of the text has, near enough: by its lines alone, since the parser has not seen it yet.
 * @param {string} text
 */
export function cellsIn(text) {
  let [most, wide, rows, quotes] = [0, 0, 0, 0]
  /** The line before this one, when it may be a header. */
  let above = -1
  /** Words whose first line has a pipe and is no header: no line below it in the same paragraph is one, for the parser. */
  let words = false
  const close = () => {
    most = Math.max(most, wide * rows)
    wide = 0
  }
  for (let from = 0; from <= text.length;) {
    const found = text.indexOf('\n', from)
    const to = found < 0 ? text.length : found
    if (wide === 0 && !words) {
      const pipe = text.indexOf('|', from)
      if (pipe < 0) break
      if (pipe >= to) {
        // The next table begins no sooner than there is another pipe.
        from = text.lastIndexOf('\n', pipe) + 1
        above = -1
        continue
      }
    }
    const line = text.slice(from, to)
    const lead = /** @type {RegExpExecArray} */ (LEAD.exec(line))[0]
    const row = line.slice(lead.length)
    if (words) {
      if (row.trim() === '' || ENDS.test(row) || isRule(row) || /^=+[ \t\r]*$/.test(row)) words = false
      else {
        from = to + 1
        continue
      }
    }
    if (wide > 0) {
      const same = quotesIn(lead) === quotes
      // A line of `-` or `=` makes a heading of all of it.
      if (same && /^(?:-+|=+)[ \t\r]*$/.test(row)) wide = 0
      else if (row.trim() === '' || quotesIn(lead) > quotes || ENDS.test(row) || isRule(row)) close()
      else rows++
    } else if (above >= 0) {
      const dashes = dashesIn(row)
      const header = dashes === 0 ? '' : text.slice(above, from - 1)
      if (dashes > 0 && widthOf(header.replace(FRONT, '')) === dashes) [wide, rows, quotes] = [dashes, 1, quotesIn(lead)]
      else words = isFirst(text, above)
    }
    above = from
    from = to + 1
  }
  close()
  return most
}

/**
 * Why a text is not shown live at first, in words; null for all but very few.
 * @param {string} text @returns {{ what: string, why: string } | null}
 */
export function tooBig(text) {
  if (text.length > MOST_TEXT) {
    const size = Math.round(new Blob([text]).size / 1e6)
    return { what: `Shown as source: this file is ${size} MB`, why: 'Live can be slow with a text this long.' }
  }
  const cells = cellsIn(text)
  if (cells <= MOST_CELLS) return null
  return { what: `Shown as source: a table here has ${cells.toLocaleString('en')} cells`, why: 'Live can be slow with a table this large.' }
}
