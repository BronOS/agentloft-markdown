// Where the parser of the SDK's editor reads a list another way than CommonMark and GitHub do. After
//
//     - words
//     2. more
//
// it takes the second line for more words of the first item, since only a `1.` may end a paragraph. That is so in the paragraph's own item,
// but this line is not in there: it begins a list, which starts with 2. The same goes for a mark that has no words yet.

import * as sdk from '/sdk/1/editor.js'

const { language, Language } = sdk.language
const { Compartment, EditorState, Prec } = sdk.state

const ITEM = /^(?:[-+*]|\d{1,9}[.)])(?:[ \t]|$)/

const ends = {
  name: 'ListBelowWords',
  /**
   * Whether this line ends the words above it. It is asked besides the parser's own rules, so it can only find more lists.
   * @param {{ depth: number }} cx how many blocks the words are in
   * @param {{ text: string, pos: number, depth?: number }} line `depth`: how many of them the line goes on with. The parser does not
   *   promise to say so, and without it all stays as the parser has it.
   */
  endLeaf: (cx, line) => line.depth !== undefined && line.depth < cx.depth && ITEM.test(line.text.slice(line.pos)),
}

/** The language with it. @param {import('/sdk/1/editor.js').language.Language} was */
export function standard(was) {
  const parser = /** @type {any} */ (was.parser)
  return typeof parser.configure === 'function' ? new Language(was.data, parser.configure({ parseBlock: [ends] }), [], was.name) : was
}

const own = new Compartment()

/** The SDK's editor loads its language after the text: ours takes its place in the same step, so nothing is drawn twice. */
export const standardLists = [
  Prec.highest(own.of([])),
  EditorState.transactionExtender.of((tr) => {
    if (tr.effects.length === 0 || tr.startState.facet(language) !== null) return null
    const came = tr.state.facet(language)
    return came === null ? null : { effects: own.reconfigure(language.of(standard(came))) }
  }),
]
