// Everything at once, by a dice: a person's acts in the properties, each begun and only then done, and another program that writes to the
// file in between. What has to be true after each is said in testkit/page/hands.js. A run that fails says its number, and is done again
// with `RANDOM_FROM=<number> RANDOM_RUNS=1`; a long one has `RANDOM_RUNS=4000`. "No tile at position" in WebKit, once in a thousand or
// two and never yet by its number alone, is not explained: the editor has a length for the block of the properties that is no number.

import { expect, test } from '../../testkit/page/test.mjs'

const [from, runs] = [Number(process.env.RANDOM_FROM ?? 1), Number(process.env.RANDOM_RUNS ?? 48)]
const EACH = Math.min(250, Math.ceil(runs / 2))

for (let first = from; first < from + runs; first += EACH) {
  const last = Math.min(first + EACH, from + runs) - 1
  test(`whoever writes in between, no other row changes and no word is lost (${first} to ${last})`, async ({ doc, page }) => {
    test.setTimeout(20_000 + (last - first) * 4000)
    await doc.open('Words\n')
    const all = []
    for (let seed = first; seed <= last; seed++) {
      if (seed > first) {
        await page.reload()
        await page.waitForFunction(() => globalThis.stand !== undefined, undefined, { polling: 5 })
        await page.evaluate(() => globalThis.stand.ready())
      }
      const wrong = await page.evaluate(async (n) => (await import('/v/page/testkit/page/hands.js')).run(n), seed)
      if (wrong !== null) all.push(wrong)
      if (all.length >= 8) break
    }
    expect(all.map((w) => `${w.seed}: ${w.wrong}\n    ${w.log.join('\n    ')}`).join('\n\n')).toBe('')
  })
}
