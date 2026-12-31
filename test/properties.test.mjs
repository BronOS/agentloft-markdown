// The rows of the properties, as plain functions: what is read of their YAML, what stays raw, and that an act changes nothing but its own.

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { after, idOf, isStep, whatBreaks } from '../view/properties/check.js'
import {
  add, addItems, as, dropItem, isDate, isTime, keyOf, move, read, remove, rename, setList, setValue, typed, yaml,
} from '../view/properties/yaml.js'

const of = (...lines) => `---\n${lines.join('\n')}\n---`
/** @param {string} text @param {{ from: number, to: number, insert: string }[]} changes as an editor takes them, all for the text before */
const apply = (text, changes) =>
  changes.toSorted((a, b) => b.from - a.from || b.to - a.to).reduce((t, c) => t.slice(0, c.from) + c.insert + t.slice(c.to), text)
const row = (line, ...under) => {
  const { rows, wrong } = read(of(line, ...under))
  assert.equal(wrong, null, `${line}: ${wrong?.why}`)
  assert.equal(rows.length, 1, line)
  return rows[0]
}
const is = (line, ...under) => {
  const { type, value, items } = row(line, ...under)
  return type === 'list' ? [type, items.map((i) => i.value)] : [type, value]
}
const wrong = (...lines) => {
  const { wrong: bad, rows } = read(of(...lines))
  assert.deepEqual(rows, [], 'no rows with it')
  return bad && [bad.line, bad.why]
}

test('the type of a value is guessed from how it is written', () => {
  for (const [line, type, value] of [
    ['a: in progress', 'text', 'in progress'], ['a: 3', 'number', '3'], ['a: -3.5', 'number', '-3.5'], ['a: 007', 'number', '007'],
    ['a: 1e3', 'number', '1e3'], ['a: true', 'checkbox', 'true'], ['a: False', 'checkbox', 'False'], ['a: 2026-12-29', 'date', '2026-12-29'],
    ['a: 2027-01-04T14:30', 'datetime', '2027-01-04T14:30'], ['a: 2027-01-04 14:30:10', 'datetime', '2027-01-04 14:30:10'],
    ['a: https://x.example/a#b', 'link', 'https://x.example/a#b'], ['a:', 'empty', ''], ['a: null', 'empty', ''], ['a: ~', 'empty', ''],
    ['a: 2026-02-30', 'text', '2026-02-30'], ['a: 2026-13-01', 'text', '2026-13-01'], ['a: 2026-01-01T25:00', 'text', '2026-01-01T25:00'],
    ['a: yes', 'text', 'yes'], ['a: 12:30', 'text', '12:30'], ['a: C#', 'text', 'C#'], ['a: a:b', 'text', 'a:b'],
    ['a: "3"', 'text', '3'], ["a: 'it''s'", 'text', "it's"], ['a: "x: y # z"', 'text', 'x: y # z'], ['a: "say \\"hi\\""', 'text', 'say "hi"'],
    ['a: ""', 'text', ''], ['a: "https://x.example"', 'link', 'https://x.example'], ['a  :   b  ', 'text', 'b'],
    ['a: ---', 'text', '---'], ['a: \u00a0b', 'text', '\u00a0b'],
  ]) assert.deepEqual(is(line), [type, value], line)
  assert.equal(isDate('2028-02-29') && !isDate('2100-02-29') && isDate('2000-02-29'), true)
  assert.equal(isTime('2026-12-29T24:00'), false)
})

test('both ways to write a list are lists', () => {
  assert.deepEqual(is('a: [x, "y, z", \'w\' , 3 ]'), ['list', ['x', 'y, z', 'w', '3']])
  assert.deepEqual(is('a: []'), ['list', []])
  assert.deepEqual(is('a: [ x, ]'), ['list', ['x']])
  assert.deepEqual(is('a:', '  - x', '', '  -   "y: z"  '), ['list', ['x', 'y: z']])
  assert.deepEqual(is('a:', '- x', '- y'), ['list', ['x', 'y']])
})

test('names', () => {
  for (const [line, name] of [
    ['review meeting: x', 'review meeting'], ['"a: b": x', 'a: b'], ["'it''s': x", "it's"], ['a:b: x', 'a:b'], ['a#b: x', 'a#b'],
    ['-a: x', '-a'], ['1: x', '1'], ['имя: x', 'имя'], ['constructor: x', 'constructor'], ['__proto__: x', '__proto__'], ['"": x', ''],
  ]) assert.equal(row(line).name, name, line)
  for (const [name, key] of [
    ['a', 'a'], ['a b', 'a b'], ['a: b', '"a: b"'], ['a:', '"a:"'], ['# a', '"# a"'], ['a # b', '"a # b"'], ['[a]', '"[a]"'], ['"a"', '"\\"a\\""'],
    ['- a', '"- a"'], ['? a', '"? a"'], ['a:b', 'a:b'], ['a#b', 'a#b'], ['---', '"---"'],
    ['... x', '"... x"'], ['<<', '"<<"'], ['True', '"True"'], ['null', '"null"'], ['12', '"12"'], ['on', '"on"'],
    ['*a', '"*a"'], ['a\nb', 'a b'],
  ]) {
    assert.equal(keyOf(name), key)
    assert.equal(row(`${key}: x`).name, name.replace('\n', ' '))
  }
})

test('what is not a simple row stays as it is written', () => {
  for (const [lines, shown] of [
    [['a: 3 # days'], '3 # days'], [['a: # nothing'], '# nothing'], [['a: "x" # y'], '"x" # y'], [['a: [x, y] # z'], '[x, y] # z'],
    [['a: &b x'], '&b x'], [['a: *b'], '*b'], [['a: !!str 3'], '!!str 3'], [['a: {b: c}'], '{b: c}'], [['a: [x, [y]]'], '[x, [y]]'],
    [['a: [b: c]'], '[b: c]'], [['a: [x, , y]'], '[x, , y]'], [['a: [x, ~]'], '[x, ~]'],
    [['a: |', '  one', '  # two', '', '    three'], '|\none\n# two\n\n  three'], [['a: one', '  two'], 'one\ntwo'],
    [['a: "one', '  two"'], '"one\ntwo"'], [['a: [x,', '  y]'], '[x,\ny]'],
    [['a:', '  version: 2', '  steps:', '    - x'], 'version: 2\nsteps:\n  - x'], [['a:', '  - b: c'], '- b: c'], [['a:', '  - x', '    y'], '- x\n  y'],
    [['a:', '  - x', '  # note', '  - y'], '- x\n# note\n- y'], [['a:', '  - x', '# note', '  - y'], '  - x\n# note\n  - y'],
    [['a:', '  - x # y'], '- x # y'], [['a:', '  -', '  - x'], '-\n- x'],
    [['a: "\\x41"'], '"\\x41"'], [['a: "one\\ntwo"'], '"one\\ntwo"'], [['a: @x'], '@x'], [['a: - x'], '- x'], [['a: \u2028b'], '\u2028b'],
    [['"\\x41": b'], 'b'],
  ]) {
    const { type, value } = row(...lines)
    assert.deepEqual([type, value], ['raw', shown], lines.join(' / '))
  }
  const { rows } = read(of('# one', 'a: 1', '  # two', '&x b: 1', '? c', '*y : 1', '<<: *y'))
  assert.deepEqual(rows.map((r) => [r.type, r.name, r.value]), [
    ['comment', '', '# one'], ['number', 'a', '1'], ['comment', '', '# two'], ['raw', '', '&x b: 1'], ['raw', '', '? c'], ['raw', '', '*y : 1'],
    ['raw', '<<', '*y'],
  ])
})

test('what is no YAML says the line and why', () => {
  assert.deepEqual(wrong('a: 1', 'tags: [x, y', 'b: 2'), [3, 'a bracket [ is opened and not closed'])
  assert.deepEqual(wrong('a: {x: 1'), [2, 'a bracket { is opened and not closed'])
  assert.deepEqual(wrong('a: "x'), [2, 'a quote " is opened and not closed'])
  assert.deepEqual(wrong("a: 'x", '  y'), [2, "a quote ' is opened and not closed"])
  assert.deepEqual(wrong('a: "x" y'), [2, 'there is text after the closing quote'])
  assert.deepEqual(wrong('a: [x] y'), [2, 'there is text after the closing bracket'])
  assert.deepEqual(wrong('a: b: c'), [2, 'there is a second colon. A value with a colon goes in quotes'])
  assert.deepEqual(wrong('a: 1', '\tb: 2'), [3, 'it starts with a tab. YAML takes spaces only'])
  assert.deepEqual(wrong('a:', '\t- b'), [3, 'it starts with a tab. YAML takes spaces only'])
  assert.deepEqual(wrong('', '  a: 1'), [3, 'it is indented and belongs to nothing above it'])
  assert.deepEqual(wrong('a: 1', '  b: 2'), [3, 'it is indented and belongs to nothing above it'])
  assert.deepEqual(wrong('a: 1', 'words'), [3, 'it is not “name: value”'])
  assert.deepEqual(wrong('a:b'), [2, 'it is not “name: value”'])
  assert.deepEqual(wrong('a: 1', '', '"a": 2'), [4, '“a” is there already, on line 2'])
})

test('a text is written without quotes only where it reads back as the same text', () => {
  for (const s of ['in progress', 'https://x.example/a?b=c#d', 'a:b', 'C#', "it's", 'a, b', '-x', '3 apples', '...']) assert.equal(yaml(s), s)
  for (const s of [
    '3', '007', '1e3', '.5', '1_000', '0x1F', '.inf', 'true', 'Yes', 'off', 'null', '~', '2026-12-29', '2026-2-3', '2026-02-30', '12:30', 'a: b',
    'a:', 'a # b', '# a', '- a', '-', '[a', '{a', '&a', '*a', '!a', '|', '>', "'a'", '"a"', '%a', '@a', '`a', ' a', 'a ', '=',
  ]) assert.equal(yaml(s), JSON.stringify(s))
  assert.equal(yaml("it's", { quote: "'" }), "'it''s'")
  assert.equal(yaml('a', { quote: '"' }), '"a"')
  assert.equal(yaml('a, b', { inFlow: true }), '"a, b"')
  assert.equal(yaml('one\ntwo'), 'one two')
  // Who corrects a time that has no quotes gets none.
  assert.equal(yaml('12:45', { was: '12:30' }), '12:45')
  assert.equal(yaml('no', { was: 'yes' }), 'no')
  assert.equal(yaml('45', { was: '12:30' }), '"45"')
  assert.equal(yaml('12:45', { was: 'noon' }), '"12:45"')
})

test('what is typed into an empty property gets the type that it looks like', () => {
  for (const s of ['3', '2026-12-29', 'true', 'https://x.example', 'words']) assert.equal(typed(s), s)
  for (const s of ['yes', 'null', '2026-02-30', 'a: b']) assert.equal(typed(s), JSON.stringify(s))
})

test('as another type', () => {
  const to = (line, type, ...under) => as(row(line, ...under), type)
  assert.equal(to('a: in progress', 'number'), undefined)
  assert.equal(to('a: "3"', 'number'), '3')
  assert.equal(to('a: 3', 'text'), '"3"')
  assert.equal(to('a: true', 'text'), '"true"')
  assert.equal(to('a: yes', 'checkbox'), 'true')
  assert.equal(to('a:', 'checkbox'), 'false')
  assert.equal(to('a: maybe', 'checkbox'), undefined)
  assert.equal(to('a: 2026-12-29T10:00', 'date'), '2026-12-29')
  assert.equal(to('a: 2026-12-29', 'datetime'), '2026-12-29T00:00')
  assert.equal(to('a: 3', 'date'), undefined)
  assert.deepEqual(to('a: x, y ,', 'list'), ['x', 'y'])
  assert.deepEqual(to('a: https://x.example/a,b', 'list'), ['https://x.example/a,b'])
  assert.equal(to('a: [x, "y: z"]', 'text'), '"x, y: z"')
})

test('an act changes only its own letters', () => {
  const text = of('a:   one  ', '"b c": [x, y]', 'd:', '  -   p', '  -   q', 'e:', '# end')
  const { rows } = read(text)
  const now = (changes) => apply(text, changes)
  assert.equal(now(setValue(text, rows[0], 'two')), text.replace('one', 'two'))
  assert.equal(now(setValue(text, rows[0], '')), text.replace('one', ''))
  assert.equal(now(setValue(text, rows[3], '3')), text.replace('e:', 'e: 3'))
  assert.equal(now(setValue(text, rows[2], '"p, q"')), text.replace('d:\n  -   p\n  -   q', 'd: "p, q"'))
  assert.equal(now(setList(text, rows[0], ['x', '3'])), text.replace('a:   one  ', 'a:\n  - x\n  - "3"'))
  assert.equal(now(addItems(text, rows[1], ['z', 'a, b'])), text.replace('y]', 'y, z, "a, b"]'))
  assert.equal(now(addItems(text, rows[2], ['r'])), text.replace('q\n', 'q\n  -   r\n'))
  assert.equal(now(addItems(text, rows[3], ['r'])), text.replace('e:', 'e:\n  - r'))
  assert.equal(now(dropItem(text, rows[1], 0)), text.replace('x, ', ''))
  assert.equal(now(dropItem(text, rows[1], 1)), text.replace(', y', ''))
  assert.equal(now(dropItem(text, rows[2], 0)), text.replace('  -   p\n', ''))
  assert.equal(now(dropItem(text, rows[2], 1)), text.replace('  -   q\n', ''))
  assert.equal(now(rename(text, rows[1], 'b: c')), text.replace('"b c"', '"b: c"'))
  assert.equal(now(rename(text, rows[0], 'k')), text.replace('a:', 'k:'))
  const one = of('d:', '  - p')
  assert.equal(apply(one, dropItem(one, read(one).rows[0], 0)), of('d: []'))
  assert.deepEqual(setValue(text, rows[0], 'one'), [])
})

test('rows go, come and move with their lines', () => {
  const text = of('a: 1', '', 'b:', '  - x', '# c', 'd: 2')
  const all = read(text)
  const now = (changes) => apply(text, changes)
  assert.equal(now(move(text, all, 1, 0)), of('b:', '  - x', 'a: 1', '', '# c', 'd: 2'))
  assert.equal(now(move(text, all, 0, 4)), of('', 'b:', '  - x', '# c', 'd: 2', 'a: 1'))
  assert.deepEqual([move(text, all, 1, 1), move(text, all, 1, 2), move(text, all, 0, -1), move(text, all, 3, 5)], [[], [], [], []])
  assert.equal(now(remove(text, all, 1, true)), of('a: 1', '', '# c', 'd: 2'))
  const { changes, caret } = add(all, 'e')
  assert.equal(now(changes), of('a: 1', '', 'b:', '  - x', '# c', 'd: 2', 'e:'))
  assert.equal(now(changes).slice(0, caret).endsWith('\ne:'), true)
  const last = `${of('', 'a: 1')}\nText`
  assert.equal(apply(last, remove(last.slice(0, -5), read(last.slice(0, -5)), 0, true)), 'Text')
  assert.equal(apply('Text', add(null, 'draft').changes), '---\ndraft: false\n---\nText')
  assert.equal(apply('---\n\nText', add(null, 'a', true).changes), '---\na:\n---\n\nText')
})

test('the last value goes with the comma behind it', () => {
  for (const [line, now] of [['a: [x, ]', 'a: [ ]'], ['a: [ x ]', 'a: [  ]'], ['a: ["x" ,]', 'a: []']]) {
    const text = of(line)
    assert.equal(apply(text, dropItem(text, read(text).rows[0], 0)), of(now))
  }
  const text = of('a: [x, y, ]')
  assert.equal(apply(text, dropItem(text, read(text).rows[0], 1)), of('a: [x, ]'))
})

test('clearing a value leaves the spaces around it', () => {
  for (const [line, now] of [['a: x', 'a: '], ['a: \t x\t  ', 'a: \t \t  '], ['a: x  ', 'a:   ']]) {
    const text = of(line)
    assert.equal(apply(text, setValue(text, read(text).rows[0], '')), of(now))
    assert.equal(row(now).type, 'empty')
  }
})

test('empty lines that a text keeps are a part of its row', () => {
  const text = of('first: |+', '  first', '', '', 'b: 1')
  const all = read(text)
  const now = apply(text, move(text, all, 0, 2))
  assert.equal(now, of('b: 1', 'first: |+', '  first', '', ''))
  assert.equal(whatBreaks(text, now, new Set()), null)
  // Of any other the empty lines stay where they are.
  const plain = of('first: |', '  first', '', 'b: 1')
  assert.equal(apply(plain, move(plain, read(plain), 0, 2)), of('', 'b: 1', 'first: |', '  first'))
})

test('only the head of a text says that it keeps the empty lines', () => {
  const text = of('a: |', '  clip this - |+', '', '# c', '', 'b: 1')
  assert.equal(whatBreaks(text, after(text, remove(text, read(text), 1, false)), new Set(['\n# c'])), null)
})

test('a step is taken back only where it was made', () => {
  const act = [{ was: ['a: 22'], now: ['a: 2'] }]
  assert.equal(isStep(of('a: 22', 'b: 1'), of('a: 2', 'b: 1'), act), true)
  assert.equal(isStep(of('c: 22', 'b: 1'), of('c: 2', 'b: 1'), act), false)
  assert.equal(isStep(of('a: 225', 'b: 1'), of('a: 25', 'b: 1'), act), false)
  assert.equal(isStep(of('a: 22', 'b: 1'), of('a: 2', 'b: 4'), act), false)
  assert.equal(isStep(of('b: 1'), of('b: 1'), act), false)
  assert.equal(isStep(of('b: [', 'a: 22'), of('b: [', 'a: 2'), act), false)
  // All of them came with the first, and others put one more there.
  assert.equal(isStep(of('a:', 'b: 1'), '', [{ was: ['a:'], now: [] }]), false)
  assert.equal(isStep(of('a:'), '', [{ was: ['a:'], now: [] }]), true)
  assert.equal(isStep(of('b: 1'), of('a:'), [{ was: [], now: ['a:'] }]), false)
})

test('what would change another property is found before it is written', () => {
  const breaks = (/** @type {string} */ text, /** @type {any[]} */ changes, /** @type {string[]} */ ...mine) =>
    whatBreaks(text, after(text, changes), new Set(mine))
  const alias = of('first: &shared stable', 'second: *shared', 'third: 1')
  const all = read(alias)
  assert.equal(breaks(alias, move(alias, all, 0, 2)), 'second')
  assert.equal(breaks(alias, move(alias, all, 1, 0)), 'second')
  assert.equal(breaks(alias, remove(alias, all, 0, false), 'first'), 'second')
  assert.equal(breaks(alias, move(alias, all, 2, 0)), null)
  // The same name twice: each stands for the one before it.
  const twice = of('a: &k 1', 'b: *k', 'c: &k 2')
  assert.equal(breaks(twice, move(twice, read(twice), 2, 1)), 'b')
  // One that has no name to stand for yet, or gets another one.
  const none = of('a: &shared stable', 'b: *shared')
  assert.equal(breaks(none, move(none, read(none), 1, 0), 'b'), 'b')
  // Each of several is one of its own.
  const both = of('base: &x first', 'moving: &x second', 'both: [*x, &x third, *x]', 'end: 1')
  assert.equal(breaks(both, move(both, read(both), 1, 3), 'moving'), 'both')
  assert.equal(breaks(both, move(both, read(both), 3, 0), 'end'), null)
  assert.equal(breaks(both, rename(both, read(both).rows[1], 'k'), 'moving', 'k'), null)
  // Stars and signs in words are none.
  const words = of('a: |', '  *much* & more', 'b: 1', 'c: "&k"', 'd: x *k')
  assert.equal(breaks(words, move(words, read(words), 0, 3)), null)
  // A row between a text that keeps its empty lines and some empty lines.
  const lines = of('a: |+', '  x', 'b: 1', '', 'c: 2')
  assert.equal(breaks(lines, remove(lines, read(lines), 1, false), 'b'), 'a')
})

test('an empty line is not left as the first one when no name follows', () => {
  const text = of('a: 1', '', '# c')
  assert.equal(apply(text, remove(text, read(text), 0, false)), of('# c'))
})

test('a long line is read at once', () => {
  const gap = ' '.repeat(40_000)
  const text = of(`a: b${gap}c`, `b: "x${gap}y"`, 'c:', `  - x${gap}y`, 'd: x',
    `  go${gap}on`, `e${gap}: 1`, `f: [x${gap}y]`, `g: ${'1_'.repeat(20_000)}x`)
  const began = performance.now()
  const all = read(text)
  assert.equal(all.wrong, null)
  assert.equal(all.rows.length, 7)
  yaml(all.rows[6].value)
  yaml(`a${gap}b`)
  typed(`a${gap}b`)
  keyOf(`a${gap}b`)
  assert.ok(performance.now() - began < 200, `${performance.now() - began} ms`)
})

/** The same numbers each time. @param {number} seed */
const dice = (seed) => (/** @type {number} */ n) => {
  seed = (seed * 1103515245 + 12345) % 2147483648
  return Math.floor((seed / 2147483648) * n)
}

test('whatever is done, in whatever order, every other line keeps all its letters', () => {
  const KINDS = [
    ['x: in progress'], ['x:   3  '], ['x: "a: b"'], ["x: 'it''s'"], ['x: [a,  "b, c" , d]'], ['x:', '  - a', '', '  -  "b: c"  '], ['x:', '- a', '- b'], ['x:'],
    ['x: []'], ['x: true'], ['x: 2026-12-29'], ['x: 2026-12-29 10:00'], ['x: https://x.example/#a'], ['# a comment '], [''], ['x: 3 # days'],
    ['x: |', '  text', '', '   more  '], ['x:', '    version: 2', '    # why', '    steps: [a]'], ['x: &k v'], ['x: 12:30'], ['x: ~'],
    ['x: [a, ]'], ['x: |+', '  kept', '', ''], ['x: *k'], ['x: [*k]'],
  ]
  const WORDS = ['', 'a', 'b: c', '3', '007', 'yes', 'null', '# x', "it's \"so\"", '2026-01-01', ' x ', '[z]', 'ü, ö', '- d', 'x:', 'tab\there', 'back\\slash']
  let [acts, refused] = [0, 0]
  for (let seed = 1; seed <= 2000; seed++) {
    const roll = dice(seed)
    const pick = (/** @type {any[]} */ all) => all[roll(all.length)]
    let text = of(...Array.from({ length: 1 + roll(8) }, (_, n) => pick(KINDS).map((l) => l.replace('x', `name ${n}`))).flat())
    for (let step = 0; step < 8 && text !== ''; step++) {
      const was = read(text)
      assert.equal(was.wrong, null, text)
      const n = roll(was.rows.length || 1)
      const r = was.rows[n]
      const plain = r !== undefined && r.type !== 'raw' && r.type !== 'comment'
      const word = pick(WORDS)
      const taken = was.rows.some((o) => o.name === word)
      /** @type {{ from: number, to: number, insert: string }[]} */
      let changes = []
      /** What the row says after it. @type {((row: any) => void) | null} */
      let check = null
      const act = roll(8)
      if (act === 0 && plain) {
        changes = setValue(text, r, yaml(word, { quote: r.quote }))
        check = (o) => assert.equal(o.value, r.quote === '' && word === '' ? '' : word)
      } else if (act === 1 && plain && r.type === 'list') {
        changes = addItems(text, r, [word || 'z'])
        check = (o) => assert.deepEqual(o.items.map((/** @type {any} */ i) => i.value), [...r.items.map((i) => i.value), word || 'z'])
      } else if (act === 2 && r?.items.length) {
        const k = roll(r.items.length)
        changes = dropItem(text, r, k)
        check = (o) => assert.deepEqual(o.items.map((/** @type {any} */ i) => i.value), r.items.map((i) => i.value).filter((_, i) => i !== k))
      } else if (act === 3 && plain && r.type !== 'list') {
        changes = setList(text, r, [word || 'z', 'b'])
        check = (o) => assert.deepEqual(o.items.map((/** @type {any} */ i) => i.value), [word || 'z', 'b'])
      } else if (act === 4 && r !== undefined) changes = move(text, was, n, roll(was.rows.length + 1))
      else if (act === 5 && r !== undefined && was.rows.length > 1) changes = remove(text, was, n, false)
      else if (act === 6 && !taken && word !== '') changes = add(was, word).changes
      else if (act === 7 && r !== undefined && r.name !== '' && !taken && word !== '') changes = rename(text, r, word)
      const now = apply(text, changes)
      const mine = r === undefined ? [] : [act === 6 || act === 4 ? '' : idOf(text, r)]
      acts++
      // Only for a row that others lean on, and beside a text that keeps its empty lines.
      if (whatBreaks(text, now, new Set([...mine, ...(act >= 6 ? [word.replace(/\n/g, ' ')] : [])])) !== null) {
        assert.ok(act === 4 || act === 5 || act === 7, `act ${act}:\n${text}\n→\n${now}`)
        refused++
        continue
      }
      const is = read(now)
      const what = `seed ${seed}, step ${step}, act ${act} (${word}):\n${text}\n→\n${now}`
      assert.equal(is.wrong, null, what)
      // Every row that the act was not for is there, letter by letter, and so is every line between the rows.
      const lines = (/** @type {string} */ t, /** @type {typeof is} */ all, /** @type {(row: any, i: number) => boolean} */ but) =>
        all.rows.filter((o, i) => !but(o, i)).map((o) => t.slice(o.from, o.to))
      const blanks = (/** @type {string} */ t, /** @type {typeof is} */ all) => {
        let out = t
        for (const o of all.rows.toReversed()) out = out.slice(0, o.from) + out.slice(o.to + 1)
        return out
      }
      // An empty line above an item that goes is no longer in the list.
      const between = (/** @type {string} */ t) => (act === 2 ? t.replace(/\n+/g, '\n') : t)
      assert.equal(between(blanks(now, is)), between(blanks(text, was)), what)
      const old = lines(text, was, (_, i) => i === n && act !== 6)
      const kept = lines(now, is, (o) => act === 6 && changes.length > 0 && o.name === word)
      if (act === 4) assert.deepEqual(kept.toSorted(), lines(text, was, () => false).toSorted(), what)
      else for (const line of old) assert.ok(kept.includes(line), what)
      if (check !== null) check(is.rows[n])
      text = now
    }
  }
  assert.ok(refused > 0 && refused < acts / 20, `${refused} of ${acts} acts were refused`)
})
