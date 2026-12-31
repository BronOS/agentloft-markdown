import assert from 'node:assert/strict'
import { test } from 'node:test'
import { stateOf } from '../testkit/node.mjs'
import { begin, modeOf, modes, next, other } from '../view/modes.js'

test('a file that is new in a pane starts in Live, and nonsense that was kept counts as none', () => {
  for (const kept of [undefined, null, 'source', 7, [], {}, { mode: 'raw' }]) assert.deepEqual(begin(kept), { mode: 'live', back: 'live' })
  assert.deepEqual(begin({ mode: 'source', back: 'reading' }), { mode: 'source', back: 'reading' })
  assert.deepEqual(begin({ mode: 'source', back: 'source' }), { mode: 'source', back: 'live' })
  assert.deepEqual(begin({ mode: 'reading' }), { mode: 'reading', back: 'live' })
})

test('⌘E goes to Source and back to what was before it', () => {
  let now = begin(undefined)
  const key = () => (now = next(now, other(now))).mode
  assert.deepEqual([key(), key()], ['source', 'live'])
  now = next(now, 'reading')
  assert.deepEqual([key(), key()], ['source', 'reading'])
  // Also when Source was chosen with the switch.
  now = next(next(now, 'live'), 'source')
  assert.equal(key(), 'live')
})

test('only Reading makes a text read-only by itself', async () => {
  for (const mode of ['live', 'source', 'reading']) {
    const state = await stateOf('# One\n', modes(mode, {}))
    assert.equal(modeOf(state), mode)
    assert.equal(state.readOnly, mode === 'reading')
  }
})
