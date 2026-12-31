// What a link means: every address here could be in a document that somebody else wrote.

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { stateOf } from '../testkit/node.mjs'
import { headingFor, meaningOf, says } from '../view/links.js'
import { drawn } from '../view/live/draw.js'
import { addressOf, linkAt, refs } from '../view/live/refs.js'

/** A meaning in one line: `web https://…`, `file docs/a.md:3`, `folder docs/`. */
const line = (to) => {
  if (to === null) return null
  if (to.kind === 'file') return `${to.folder ? 'folder' : 'file'} ${to.path}${to.line === null ? '' : `:${to.line}`}`
  return `${to.kind} ${to.url ?? to.address ?? to.id}`
}

test('what an address means', () => {
  const table = [
    // The web.
    ['https://example.com', 'web https://example.com/'],
    ['HTTP://Example.com/a b?x=1#y', 'web http://example.com/a%20b?x=1#y'],
    ['<https://example.com/a(b)>', 'web https://example.com/a(b)'],
    ['https://example.com/?a=1&amp;b=2', 'web https://example.com/?a=1&b=2'],
    // Mail, with its address alone.
    ['mailto:me@example.com', 'mail me@example.com'],
    ['MAILTO:me@example.com?subject=Hi&bcc=you@example.com', 'mail me@example.com'],
    // Files.
    ['other.md', 'file other.md'],
    ['../src/retry.ts', 'file ../src/retry.ts'],
    ['/docs/deploy.md', 'file /docs/deploy.md'],
    ['./a.md', 'file ./a.md'],
    ['Makefile', 'file Makefile'],
    ['.env', 'file .env'],
    ['with%20space.md', 'file with space.md'],
    ['<with space.md>', 'file with space.md'],
    ['a\\(b\\).md', 'file a(b).md'],
    ['a&amp;b&#46;md', 'file a&b.md'],
    ['%D0%BF%D0%BB%D0%B0%D0%BD.md', 'file план.md'],
    ['100%.md', 'file 100%.md'],
    ['a%23b.md', 'file a#b.md'],
    ['a%3Fb.md', 'file a?b.md'],
    ['shot.png?raw=true', 'file shot.png'],
    // The heading is taken off before anything is decoded; a line is a line.
    ['other.md#part', 'file other.md'],
    ['other.md#a%2Fb', 'file other.md'],
    ['a.ts#L12', 'file a.ts:12'],
    ['a.ts#L12-L20', 'file a.ts:12'],
    ['a.ts#L12C3-L20C1', 'file a.ts:12'],
    ['a.ts#Lines', 'file a.ts'],
    ['src/a.ts:12', 'file src/a.ts:12'],
    ['a.ts:12:5', 'file a.ts:12'],
    ['a.ts#L0', 'file a.ts'],
    // Folders.
    ['docs/', 'folder docs/'],
    ['docs/#part', 'folder docs/'],
    ['..', 'folder ..'],
    ['../.', 'folder ../.'],
    ['.', 'folder .'],
    ['/', 'folder /'],
    // Headings here.
    ['#if-it-goes-wrong', 'heading if-it-goes-wrong'],
    ['#%D0%BF', 'heading п'],
    ['#', 'heading '],
    // Nothing.
    ['', null], ['<>', null], ['   ', null], ['?x=1', null], ['tel:123', null], ['localhost:3000', null],
  ]
  for (const [text, means] of table) assert.equal(line(meaningOf(text)), means, text)
})

test('what a hostile address means: nothing, or only what it plainly says', () => {
  const nothing = [
    // Schemes, however they are written.
    'javascript:alert(1)', 'JaVaScRiPt:alert(1)', ' javascript:alert(1)', '<javascript:alert(1)>', 'javascript&#58;alert(1)',
    'javascript&#x3a;alert(1)', 'javascript\\:alert(1)', 'javascript:a.b:12', 'java\tscript:alert(1)', 'java&#10;script:alert(1)',
    '\u0001javascript:alert(1)', 'vbscript:x', 'data:text/html,<script>', 'data:image/svg+xml;base64,AAAA', 'file:///etc/passwd',
    'FILE:a.md', 'blob:https://example.com/x', 'about:blank', 'view-source:https://example.com', 'vscode://file/etc', 'ftp://example.com/a',
    'C:\\a.md', 'c:/a.md',
    // Another computer.
    '//example.com/x', '///example.com/x', '\\\\\\\\example.com\\x', '/\\example.com', '%5C%5Cexample.com', '<//example.com>',
    // A slash that is hidden, a line break, a zero, and signs that turn the text around.
    'a%2Fb.md', '..%2f..%2fsecret', '%2Fetc%2Fpasswd', '%2F/example.com', 'https:%2F%2Fexample.com', 'a%0Ab.md', 'a%00.md', 'a\nb.md',
    'a&#13;b.md', 'a%E2%80%AEdm.exe', 'a\u202egpj.md', 'a\u2066b.md', '#a%0Ab', '#a\u202eb',
    // Pages that are not where they say, or not whole.
    'https://bank.example@other.example/', 'https://user:word@example.com', 'https:example.com', 'http:/example.com', 'https://',
    'https://exa\nmple.com', 'https://a b/', 'https://example.com/\u202e',
    // Mail to more than one, or with something hidden.
    'mailto:', 'mailto:me', 'mailto:me@example.com,you@example.com', 'mailto:me%0Abcc:you@example.com', 'mailto:me%40example.com',
    'mailto:a b@example.com', 'mailto:me@example.com%2Cyou@example.com',
    'x'.repeat(5000), `https://example.com/${'x'.repeat(5000)}`,
  ]
  for (const text of nothing) assert.equal(line(meaningOf(text)), null, JSON.stringify(text.slice(0, 60)))
  // A name that would be a scheme once it is decoded stays a name.
  assert.equal(line(meaningOf('https%3Aexample.com')), 'file ./https:example.com')
  assert.equal(line(meaningOf('javascript%3Aalert(1)')), 'file ./javascript:alert(1)')
  // Decoded once: agentloft decodes nothing.
  assert.equal(line(meaningOf('a%252Fb.md')), 'file a%2Fb.md')
  // Up as far as it says: how far one may go is agentloft's to decide.
  assert.equal(line(meaningOf('%2E%2E/%2E%2E/x')), 'file ../../x')
  // Another alphabet's letters are seen for what they are.
  assert.equal(line(meaningOf('https://ex\u0430mple.com')), 'web https://xn--exmple-4nf.com/')
  // By itself no sign is an escape, and a browser takes this one for a slash.
  assert.equal(line(meaningOf('https://bank.example\\@other.example')), null)
  assert.equal(line(meaningOf('https://bank.example\\@other.example', true)), 'web https://bank.example/@other.example')
})

test('an address that stands by itself is a page or a mail address, and never a file', () => {
  for (const [text, means] of [
    ['https://example.com/a', 'web https://example.com/a'], ['www.example.com/a', 'web http://www.example.com/a'],
    ['me@example.com', 'mail me@example.com'], ['mailto:me@example.com', 'mail me@example.com'],
    ['javascript:alert(1)', null], ['xmpp:me@example.com', null], ['file:///etc/passwd', null], ['foo:bar', null], ['other.md', null],
    ['www.example.com:pw@other.example', null],
  ]) assert.equal(line(meaningOf(text, true)), means, text)
})

test('where a link goes is told by its address', () => {
  const of = (text, gone) => says(meaningOf(text), gone)
  assert.equal(of('https://other.example'), 'https://other.example/')
  assert.equal(of('mailto:me@example.com?subject=x'), 'me@example.com')
  assert.equal(of('#part'), '#part')
  assert.equal(of('a.ts#L3'), 'a.ts, line 3')
  assert.equal(of('a%20b.md', true), 'a b.md is not there. Click to make it')
  assert.equal(of('docs/', true), 'docs/ is a folder, and does not open here')
})

test('the heading that an address names', () => {
  const all = ['If it goes wrong', 'A & B', 'Notes', 'notes', 'Über größe', 'План работ', 'v1.2 (beta)', 'snake_case', '!!!', 'Notes-1']
  for (const [id, n] of [
    ['if-it-goes-wrong', 0], ['If-It-Goes-Wrong', 0], ['a--b', 1], ['a-b', 1], ['notes', 2], ['notes-1', 3], ['über-größe', 4],
    ['план-работ', 5], ['v12-beta', 6], ['snake_case', 7], ['snake-case', 7], ['notes-1-1', 9], ['if it goes wrong', 0],
    ['nothing', -1], ['', 8], ['constructor', -1], ['-', -1],
  ]) assert.equal(headingFor(all, id), n, id)
  assert.equal(headingFor([], 'a'), -1)
})

/** The address of each link and picture, by the piece it is in. */
async function addresses(text) {
  const { syntaxTree } = (await import('/sdk/1/editor.js')).language
  const state = await stateOf(text, refs)
  const out = {}
  syntaxTree(state).iterate({ enter(n) {
    const address = addressOf(state, n.node)
    if (address === null) return
    assert.equal(state.sliceDoc(address.from, address.to), address.text)
    out[state.sliceDoc(n.from, n.to)] = address.text
  } })
  return out
}

test('an address is the link’s own, whatever address is among its words', async () => {
  assert.deepEqual(await addresses('[https://bank.example](https://other.example) https://a.example <https://b.example>'), {
    '[https://bank.example](https://other.example)': 'https://other.example',
    'https://a.example': 'https://a.example',
    '<https://b.example>': 'https://b.example',
  })
  assert.deepEqual(await addresses('[**https://bank.example**](b.md) [![https://c.example](c.png)](d.md)'), {
    '[**https://bank.example**](b.md)': 'b.md', '![https://c.example](c.png)': 'c.png', '[![https://c.example](c.png)](d.md)': 'd.md',
  })
  // In `<…>` too, a mail address, and in the words of a picture.
  const inner = '[<https://bank.example/>](https://other.example/x) [<me@bank.example>](evil.md) ![<https://c.example>](c.png)'
  assert.deepEqual(await addresses(inner), {
    '[<https://bank.example/>](https://other.example/x)': 'https://other.example/x', '[<me@bank.example>](evil.md)': 'evil.md',
    '![<https://c.example>](c.png)': 'c.png',
  })
  // Brackets that go nowhere are no link: the address in them is one.
  assert.deepEqual(await addresses('[docs: <https://a.example>] [https://b.example] [c https://c.example][id]\n\n[id]: d.md'), {
    '<https://a.example>': 'https://a.example', 'https://b.example': 'https://b.example', '[c https://c.example][id]': 'd.md',
  })
  const state = await stateOf('[https://bank.example](https://other.example)', refs)
  assert.equal(linkAt(state, 4, 1).address.text, 'https://other.example')
  assert.equal(linkAt(state, 4, 1).from, 0)
})

test('an address on a line of its own', async () => {
  const text = `[Words][Id] [id][] [ID] ![pic][id] [none] [x][none] [^1] [code] [two] [a  b] [open]()

[id]: first.md "title"
[id]: second.md
[^1]: word
\`\`\`
[code]: no.md
\`\`\`
> [two]:
> two.md

- [A b]: <a b.md>
`
  assert.deepEqual(await addresses(text), {
    '[Words][Id]': 'first.md', '[id][]': 'first.md', '[ID]': 'first.md', '![pic][id]': 'first.md', '[two]': 'two.md', '[a  b]': '<a b.md>',
  })
})

test('the name of such a line may go on in the next one', async () => {
  const text = '[label][my ref] [b][in a quote] [c][no\\] it] [d][none]\n\n[my\nref]: guide.md\n\n> [in a\n> quote]: <a b.md>\n\n[no\\]\n  it]:\nc.md\n\n[none\n\n]: d.md\n'
  const want = { '[label][my ref]': 'guide.md', '[b][in a quote]': '<a b.md>', '[c][no\\] it]': 'c.md' }
  assert.deepEqual(await addresses(text), want)
  // Also before the parser has come there.
  const { EditorState } = (await import('/sdk/1/editor.js')).state
  const bare = EditorState.create({ doc: text, extensions: refs })
  assert.deepEqual(bare.field(refs).map((r) => r.id), ['my ref', 'in a quote', 'no\\] it'])
})

test('a file of 200,000 such lines opens', async () => {
  const { EditorState } = (await import('/sdk/1/editor.js')).state
  const empty = EditorState.create({ doc: '', extensions: refs })
  const state = empty.update({ changes: { from: 0, insert: Array.from({ length: 200_000 }, (_, n) => `[${n}]: a.md`).join('\n') } }).state
  assert.equal(state.field(refs).length, 200_000)
})

test('such lines are found again after every change, and the parser need not have come to them', async () => {
  const { EditorState } = (await import('/sdk/1/editor.js')).state
  const ids = (state) => state.field(refs).map(({ id, at }) => [id, state.sliceDoc(at, at + 1)])
  const all = (doc) => ids(EditorState.create({ doc, extensions: refs }))
  let state = EditorState.create({ doc: '[a]: 1\n\nwords\n\n[b]: 2\n[c]: 3\n', extensions: refs })
  // Made-up changes, the same with each run.
  let seed = 7
  const random = (n) => (seed = (seed * 1103515245 + 12345) % 2 ** 31) % n
  const pieces = ['[d]: x\n', '\n', ']', '[', ']: ', 'a', '> ', '\n[e]: y\n', '[f\ng]: z\n', '\\', '\n[', '\nh]: ']
  for (let i = 0; i < 3000; i++) {
    const change = () => {
      const from = random(state.doc.length + 1)
      return { from, to: Math.min(state.doc.length, from + random(4)), insert: pieces[random(pieces.length)] }
    }
    const [a, b] = [change(), change()]
    state = state.update({ changes: a.to < b.from ? [a, b] : a }).state
    assert.deepEqual(ids(state), all(state.doc.toString()), state.doc.toString())
  }
  // No parser at all.
  const { syntaxTree } = (await import('/sdk/1/editor.js')).language
  assert.equal(syntaxTree(state).length, 0)
})

test('a link that means nothing stays as it is written, and one that does tells its address', async () => {
  const look = async (text) => {
    const state = await stateOf(text, refs)
    const out = []
    drawn(state, [{ from: 0, to: state.doc.length }], []).between(0, state.doc.length, (from, to, { spec }) => {
      if (/md-link|md-off/.test(spec.class ?? '')) out.push([state.sliceDoc(from, to), spec.attributes?.title ?? ''])
      if (spec.widget?.words !== undefined) out.push([spec.widget.words, 'picture'])
    })
    return out
  }
  for (const text of ['[a](javascript:alert(1))', '[a](//b.example)', '![a](data:image/png;base64,AA)', '![a](file:///a.png)', '![a](#b)',
    '![a](docs/)', '<foo:bar>', '[ ](a.md)', '[](a.md)', '[a]', '[a]()', '![a][b]', '`[a](b.md)`', '![a](mailto:me@example.com)']) {
    assert.deepEqual((await look(text)).filter(([, title]) => title !== '' || !text.startsWith('`')), [], text)
  }
  assert.deepEqual(await look('[https://bank.example](https://other.example)'), [
    ['[', ''], ['https://bank.example', 'https://other.example/'], ['](https://other.example)', ''],
  ])
  assert.deepEqual((await look('![words](a.png)')).filter(([, t]) => t !== ''), [['words', 'picture']])
})
