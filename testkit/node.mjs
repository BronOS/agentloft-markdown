// Lets a module of `view/` that imports the SDK's editor run in Node, for the tests of what decides about text without a browser:
// `node --import ./testkit/node.mjs --test …`, which `scripts/test.mjs node` does. The editor is the checkout's; the page module is a stub.

import { readdirSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { SDK } from './agentloft.mjs'

const STUB = 'data:text/javascript,export const view = {}; export class AgentloftError extends Error {}'

registerHooks({
  resolve(what, context, next) {
    const fromSdk = context.parentURL?.includes('/sdk/releases/')
    if (what === '/sdk/1/view.js' || (what === './view.js' && fromSdk)) return { url: STUB, shortCircuit: true }
    if (what.startsWith('/sdk/1/')) return { url: pathToFileURL(join(SDK, what.slice('/sdk/1/'.length))).href, shortCircuit: true }
    return next(what, context)
  },
})

/** So long a text may take on the busiest computer, in milliseconds. */
const MOST = 60_000

/** The state of an editor with a Markdown text, parsed to its end however busy the computer is. @param {string} doc */
export async function stateOf(doc, extensions = []) {
  const sdk = await import('/sdk/1/editor.js')
  const file = readdirSync(join(SDK, 'editor')).find((f) => /^markdown-\w+\.js$/.test(f))
  const { markdown } = await import(`/sdk/1/editor/${file}`)
  // As the page has it.
  const { standard } = await import('../view/standard.js')
  const support = markdown([])
  const language = sdk.language.language.of(standard(support.language))
  const state = sdk.state.EditorState.create({ doc, extensions: [extensions, language, support] })
  const end = performance.now() + MOST
  while (sdk.language.ensureSyntaxTree(state, doc.length, 1000) === null) {
    if (performance.now() > end) throw new Error(`the parser did not come to the end of a text of ${doc.length} characters`)
  }
  // A state keeps the tree that it was made with, as far as that came in 20 ms. The next one has what the parser knows by now.
  const read = state.update({}).state
  if (sdk.language.syntaxTree(read).length < doc.length) throw new Error('the state has no tree of all of its text')
  return read
}
