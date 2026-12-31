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

/** The line of dashes of a table, in a quote or a list too. */
const RULE = /^[\s>]*\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?\s*$/

/**
 * The most cells that a table of the text has, near enough: by its lines alone, since the parser has not seen it yet.
 * @param {string} text
 */
export function cellsIn(text) {
  let [most, wide, rows] = [0, 0, 0]
  for (let from = 0; from <= text.length;) {
    const found = text.indexOf('\n', from)
    const to = found < 0 ? text.length : found
    const pipe = text.indexOf('|', from)
    if (pipe < 0) break
    if (pipe >= to) {
      // A line without a pipe ends the table, and the next one begins no sooner than there is another.
      wide = 0
      from = text.lastIndexOf('\n', pipe) + 1
      continue
    }
    if (wide > 0) most = Math.max(most, wide * ++rows)
    else if (to - from < 10_000) {
      const line = text.slice(from, to)
      if (RULE.test(line)) [wide, rows] = [line.split('|').filter((cell) => cell.includes('-')).length, 1]
    }
    from = to + 1
  }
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
