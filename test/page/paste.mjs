// Pasting and dropping, with what programs and browsers put on the clipboard. The HTML is as they write it, shortened to a few cells.

import { expect, test } from '../../testkit/page/test.mjs'

const is = (doc, text) => expect.poll(() => doc.text()).toBe(text)
const cells = (doc, r, c) => doc.page.locator('.md-table tr').nth(r).locator('td, th').nth(c)
const said = (doc) => doc.page.locator('.md-pop')
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAIAAAA2iEnWAAAAEElEQVR4nGP4z8AARAwQCgAf7gP9i18U1AAAAABJRU5ErkJggg=='
const shot = { name: 'image.png', type: 'image/png', base64: PNG }
const PICTURE = '![Pasted picture](images/pasted-1.png)'
const TABLE = '| Item | Cost |\n|---|---|\n| Tea | 4 |\n'

const SHEETS = {
  'Google Sheets': {
    'text/plain': 'Item\tCost\n"Tea\ngreen"\t4|5',
    'text/html': `<meta charset='utf-8'><google-sheets-html-origin><style type="text/css"><!--td {border: 1px solid #cccccc;}br {mso-data-placement:same-cell;}--></style><table xmlns="http://www.w3.org/1999/xhtml" cellspacing="0" cellpadding="0" dir="ltr" border="1" style="table-layout:fixed;font-size:10pt;font-family:Arial;width:0px;border-collapse:collapse;border:none" data-sheets-root="1" data-sheets-baot="1"><colgroup><col width="100"/><col width="100"/></colgroup><tbody><tr style="height:21px;"><td style="overflow:hidden;padding:2px 3px 2px 3px;vertical-align:bottom;font-weight:bold;">Item</td><td style="overflow:hidden;">Cost</td></tr><tr style="height:21px;"><td style="overflow:hidden;">Tea<br/>green</td><td style="overflow:hidden;text-align:right;" data-sheets-value="{&quot;1&quot;:2}">4|5</td></tr></tbody></table>`,
  },
  Excel: {
    'text/plain': 'Item\tCost\r\n"Tea\ngreen"\t4|5\r\n',
    'text/html': `<html xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
<head><meta http-equiv=Content-Type content="text/html; charset=utf-8"><meta name=ProgId content=Excel.Sheet>
<!--[if gte mso 9]><xml><x:ExcelWorkbook></x:ExcelWorkbook></xml><![endif]-->
<style><!--table {mso-displayed-decimal-separator:"\\.";} .xl65 {white-space:normal;}--></style></head>
<body link="#0563C1" vlink="#954F72">
<table border=0 cellpadding=0 cellspacing=0 width=174 style='border-collapse:collapse;width:130pt'>
<!--StartFragment-->
 <col width=87 span=2 style='width:65pt'>
 <tr height=21 style='height:16.0pt'>
  <td height=21 width=87 style='height:16.0pt;width:65pt'>Item</td>
  <td width=87 style='width:65pt'>Cost</td>
 </tr>
 <tr height=0 style='display:none;mso-height-source:userset'><td>hidden</td><td>row</td></tr>
 <tr height=21 style='height:16.0pt'>
  <td height=21 class=xl65 style='height:16.0pt'>Tea<br>
    green</td>
  <td align=right>4|5</td>
 </tr>
<!--EndFragment-->
</table></body></html>`,
  },
  LibreOffice: {
    'text/plain': 'Item\tCost\n"Tea\ngreen"\t4|5\n',
    'text/html': `<!DOCTYPE html><html><head><meta http-equiv="content-type" content="text/html; charset=utf-8"/><title></title><meta name="generator" content="LibreOffice"/><style type="text/css">body,div,table{ font-family:"Liberation Sans" } a.comment-indicator:hover + comment { display:block }</style></head><body><table cellspacing="0" border="0"><colgroup span="2" width="85"></colgroup><tr><td height="17" align="left"><b>Item</b></td><td align="left">Cost</td></tr><tr><td height="17" align="left">Tea<br>green</td><td align="right" sdval="4" sdnum="1033;">4|5</td></tr></table></body></html>`,
  },
  Word: {
    'text/plain': 'Item\tCost\nTea\ngreen\t4|5\n',
    'text/html': `<html xmlns:w="urn:schemas-microsoft-com:office:word"><head><style><!-- p.MsoNormal {margin:0cm;} --></style></head><body lang=EN-US><!--StartFragment--><table class=MsoTableGrid border=1 cellspacing=0><tr><td width=300 valign=top><p class=MsoNormal><b>Item</b><o:p></o:p></p></td><td width=300><p class=MsoNormal>Cost<o:p></o:p></p></td></tr><tr><td width=300><p class=MsoNormal>Tea</p><p class=MsoNormal>green<o:p></o:p></p></td><td width=300><p class=MsoNormal>4|5<o:p></o:p></p></td></tr></table><p class=MsoNormal><o:p>&nbsp;</o:p></p><!--EndFragment--></body></html>`,
  },
  'a page in Chrome': {
    'text/plain': 'Item\tCost\nTea\ngreen\t4|5',
    'text/html': `<meta charset='utf-8'><table style="box-sizing: border-box; display: block;"><thead><tr><th style="padding: 6px 13px;">Item</th><th>Cost</th></tr></thead><tbody><tr><td><p>Tea</p><p><a href="https://x.example/">green</a></p></td><td><code>4|5</code></td></tr></tbody></table><br class="Apple-interchange-newline">`,
  },
}

for (const [from, kinds] of Object.entries(SHEETS)) {
  test(`cells from ${from} become a table, in one step of undo`, async ({ doc }) => {
    await doc.open('Before\n\nx\n\nAfter\n')
    await doc.at('x', { select: true })
    await doc.paste(kinds)
    const text = 'Before\n\n| Item | Cost |\n|---|---|\n| Tea<br>green | 4\\|5 |\n\nAfter\n'
    await is(doc, text)
    await expect(cells(doc, 1, 1)).toHaveText('4|5')
    // One types on below it.
    await doc.type('More')
    await is(doc, text.replace('\n\nAfter', '\n\nMore\nAfter'))
    await doc.press('Mod+z', 'Mod+z')
    await is(doc, 'Before\n\nx\n\nAfter\n')
  })
}

test('what is not plainly a table of cells goes in as text', async ({ doc }) => {
  const T = '<table><tr><td>a</td><td>b</td></tr></table>'
  for (const [what, html] of [
    ['one cell', '<table><tr><td>a</td></tr></table>'],
    ['one column', '<table><tr><td>a</td></tr><tr><td>b</td></tr></table>'],
    ['code with its numbers left out', '<table><tr><td></td><td>let a</td></tr><tr><td></td><td>let b</td></tr></table>'],
    ['words beside it', `<p>Words</p>${T}`],
    ['two tables', T + T],
    ['one in another', `<table><tr><td>a</td><td>${T}</td></tr></table>`],
    ['code', '<table><tr><td>1</td><td><pre>let a</pre></td></tr></table>'],
    ['a page laid out with it', T.replace('<table', '<table role="presentation"')],
    ['code by its style', '<table><tr><td>1</td><td style="white-space: pre">let a</td></tr><tr><td>2</td><td>let b</td></tr></table>'],
    ['code with indents', '<table><tr><td>1</td><td style="white-space-collapse: preserve">    let a</td></tr><tr><td>2</td><td>}</td></tr></table>'],
    ['too many cells', `<table>${`<tr>${'<td>a</td>'.repeat(300)}</tr>`.repeat(300)}</table>`],
  ]) {
    await doc.open('Words ')
    await doc.at('Words ', { after: true })
    await doc.paste({ 'text/plain': 'as text', 'text/html': html })
    expect(await doc.text(), what).toBe('Words as text')
  }
})

test('merged cells, a name over the table, one row', async ({ doc }) => {
  const paste = async (html) => {
    await doc.open('')
    await doc.at('')
    await doc.paste({ 'text/plain': 'as text', 'text/html': html })
    return doc.text()
  }
  expect(await paste('<table><caption>What it <b>costs</b></caption><tr><th colspan="2">Both</th><th>c</th></tr>'
    + '<tr><td rowspan="2">down</td><td>1</td><td>2</td></tr><tr><td>3</td><td>4</td></tr></table>'))
    .toBe('What it costs\n\n| Both |  | c |\n|---|---|---|\n| down | 1 | 2 |\n|  | 3 | 4 |\n')
  expect(await paste('<table><tr><td>a</td><td>b</td></tr></table>')).toBe('| a | b |\n|---|---|\n')
  // A row that is not seen, over which a cell goes on, and a cell that ends with the head of the table.
  expect(await paste('<table><tr><td rowspan="3">A</td><td>1</td></tr><tr style="display:none"><td>2</td></tr><tr><td>3</td></tr>'
    + '<tr><td>B</td><td>4</td></tr></table>')).toBe('| A | 1 |\n|---|---|\n|  | 3 |\n| B | 4 |\n')
  expect(await paste('<table><thead><tr><th rowspan="0">A</th><th rowspan="2">B</th></tr></thead><tbody><tr><td>1</td><td>2</td></tr></tbody>'
    + '</table>')).toBe('| A | B |\n|---|---|\n| 1 | 2 |\n')
  // Signs that a page has as pictures, and a cell that keeps its spaces without having any to lose.
  expect(await paste('<table><tr><td>Tea</td><td>Done</td></tr><tr><td style="white-space: pre-wrap">green tea</td><td><img alt="\u2705" src="x.png">'
    + '</td></tr></table>')).toBe('| Tea | Done |\n|---|---|\n| green tea | \u2705 |\n')
})

test('hostile HTML runs nothing, asks for nothing, and leaves only its words', async ({ doc, page }) => {
  await doc.open('')
  await doc.at('')
  const asked = []
  page.on('request', (r) => asked.push(r.url()))
  const URL = 'https://spy.example'
  await doc.paste({
    'text/plain': 'as text',
    'text/html': `<html><head><link rel="stylesheet" href="${URL}/a.css"><style>@import url(${URL}/b.css); td { background: url(${URL}/c.png) }</style>
<script>globalThis.hurt = 1</script><base href="${URL}/"></head><body onload="globalThis.hurt = 2" background="${URL}/d.png">
<table style="background: url(${URL}/e.png)"><tr><td>Name<img src="${URL}/f.png" onerror="globalThis.hurt = 3"><script>globalThis.hurt = 4</script></td>
<td>Value<iframe src="${URL}/g" srcdoc="<script>parent.hurt = 5</script>"></iframe><svg onload="globalThis.hurt = 6"><text>drawn</text></svg></td></tr>
<tr><td onclick="globalThis.hurt = 7"><a href="javascript:globalThis.hurt = 8">link</a><video src="${URL}/h.mp4" autoplay></video></td>
<td>&lt;img src=x onerror="globalThis.hurt = 9"&gt;<span style="display: none">not seen</span><object data="${URL}/i"></object>\u0007</td></tr></table></body></html>`,
  })
  await is(doc, '| Name | Value |\n|---|---|\n| link | <img src=x onerror="globalThis.hurt = 9"> |\n')
  await doc.drawn()
  // A picture has a moment to fail in.
  await page.evaluate(() => new Promise((r) => { setTimeout(r, 100) }))
  expect(await page.evaluate(() => globalThis.hurt)).toBe(undefined)
  expect(asked).toEqual([])
  // Chromium says of the `<base>` that the page's policy stopped it.
  expect(doc.wrong.splice(0).filter((w) => !w.includes("base-uri 'none'"))).toEqual([])
})

test('in a quote and in an item the table stays in them; in code and in a cell it is text', async ({ doc }) => {
  const kinds = SHEETS['Google Sheets']
  const L = ['| Item | Cost |', '|---|---|', '| Tea<br>green | 4\\|5 |']
  for (const [text, at, out] of [
    ['> Words\n', 'Words', `> Words\n>\n> ${L.join('\n> ')}\n`],
    ['- one\n- two\n', 'one', `- one\n\n  ${L.join('\n  ')}\n\n- two\n`],
    ['```\ncode\n```\n', 'code', '```\ncodeItem\tCost\n"Tea\ngreen"\t4|5\n```\n'],
  ]) {
    await doc.open(text)
    await doc.at(at, { after: true })
    await doc.paste(kinds)
    await expect.poll(async () => (await doc.text()).replace(/\n$/, '')).toBe(out.replace(/\n$/, ''))
  }
  await doc.open(TABLE)
  await cells(doc, 1, 0).click()
  await doc.press('Mod+a')
  await doc.paste({ 'text/plain': 'a\tb\r\nc|d\t"e"\r\n', 'text/html': '<table><tr><td>a</td><td>b</td></tr><tr><td>c|d</td><td>"e"</td></tr></table>' })
  await is(doc, TABLE.replace('Tea', 'a b<br>c\\|d "e"'))
  await doc.press('Mod+z')
  await is(doc, TABLE)
})

test('over a whole table, and text with tabs stays text', async ({ doc }) => {
  await doc.open(`${TABLE}\nAfter\n`)
  await doc.page.evaluate(async (n) => {
    const v = await globalThis.stand.view()
    v.focus()
    v.dispatch({ selection: { anchor: 0, head: n } })
  }, TABLE.length - 1)
  await doc.paste(SHEETS.Excel)
  await is(doc, '| Item | Cost |\n|---|---|\n| Tea<br>green | 4\\|5 |\n\nAfter\n')
  // Text with tabs may be code or what a terminal says: not a sign of it changes.
  for (const text of ['x int\t// one\ny int\t// two', '"yes"\t1\n"no"\t2', 'k\t"one\nl\ttwo"\nm\tn']) {
    await doc.open('')
    await doc.at('')
    await doc.paste({ 'text/plain': text })
    await is(doc, text)
  }
})

test('the keys for plain text paste plain text, whatever comes', async ({ doc }) => {
  const plain = async (kinds) => {
    // The browser's own paste is held back: the test's clipboard is this one.
    await doc.page.evaluate(() => addEventListener('keydown', (e) => e.code === 'KeyV' && e.preventDefault(), { once: true }))
    await doc.press('Mod+Shift+v')
    await doc.paste(kinds)
  }
  await doc.open('Some words')
  await doc.at('words', { select: true })
  await plain(SHEETS['Google Sheets'])
  await is(doc, 'Some Item\tCost\n"Tea\ngreen"\t4|5')
  await doc.open('Some words')
  await doc.at('words', { select: true })
  await plain({ 'text/plain': 'https://x.example' })
  await is(doc, 'Some https://x.example')
  await doc.open(TABLE)
  await cells(doc, 1, 0).dblclick()
  await plain({ 'text/plain': 'https://x.example' })
  await is(doc, TABLE.replace('Tea', 'https://x.example'))
  // And only that once.
  await cells(doc, 1, 1).dblclick()
  await doc.paste({ 'text/plain': 'https://x.example' })
  await is(doc, TABLE.replace('Tea', 'https://x.example').replace('4', '[4](https://x.example)'))
})

test('an address over words makes a link, in the text and in a cell', async ({ doc }) => {
  const text = `Some words\n\n${TABLE}`
  await doc.open(text)
  await doc.at('words', { select: true })
  await doc.paste({ 'text/plain': 'https://x.example/a_(b)' })
  const one = text.replace('words', '[words](https://x.example/a_(b))')
  await is(doc, one)
  await cells(doc, 1, 0).dblclick()
  await doc.paste({ 'text/plain': 'https://x.example/?a|b' })
  await is(doc, one.replace('Tea', '[Tea](https://x.example/?a%7Cb)'))
  await doc.press('Mod+z')
  await is(doc, one)
  // What only begins like one is text.
  await doc.at('Some', { select: true })
  await doc.paste({ 'text/plain': 'https://x.example and more' })
  await is(doc, one.replace('Some', 'https://x.example and more'))
})

test('an address over a whole line leaves its mark where it is', async ({ doc }) => {
  await doc.open('# Title\n\n- one\n')
  await doc.body.locator('.cm-line', { hasText: 'Title' }).click({ clickCount: 3 })
  await doc.paste({ 'text/plain': 'https://x.example' })
  await expect.poll(async () => (await doc.text()).trimEnd()).toMatch(/^# \[Title\]\(https:\/\/x\.example\)\n/)
})

test('Reading and a read-only file take nothing', async ({ doc, page }) => {
  const text = `Some words\n\n${TABLE}`
  for (const given of [{}, { readOnly: true }]) {
    await doc.open(text, given)
    if (!given.readOnly) await doc.mode('Reading')
    await doc.body.locator('.cm-line').first().click()
    await page.evaluate(async () => (await globalThis.stand.view()).contentDOM.focus())
    for (const [kinds, files] of [[SHEETS.Excel], [{ 'text/plain': 'https://x.example' }], [{}, [shot]]]) await doc.paste(kinds, files)
    expect(await doc.drop(await doc.body.locator('.cm-line').first().boundingBox(), [shot])).toBe(false)
    await doc.drawn()
    expect(await doc.text()).toBe(text)
    expect(await doc.calls('savePicture')).toEqual([])
  }
})

// ── Pictures ──

const saved = (doc) => expect.poll(() => doc.page.evaluate(() => globalThis.stand.save())).toBe(1)
const pic = (n) => `![Pasted picture](images/pasted-${n}.png)`

test('pictures that wait at one place come in the order in which they were pasted', async ({ doc }) => {
  await doc.open(`One\n\n${TABLE}`, { slowSave: true })
  await doc.at('One', { after: true })
  await doc.paste({}, [shot])
  await doc.paste({}, [shot])
  await cells(doc, 1, 0).click()
  await doc.press('End')
  await doc.paste({}, [shot])
  await doc.paste({}, [shot])
  for (let left = 4; left > 0;) left -= await doc.page.evaluate(() => globalThis.stand.save())
  await is(doc, `One\n${pic(1)}\n${pic(2)}\n\n${TABLE.replace('Tea', `Tea ${pic(3)} ${pic(4)}`)}`)
})

test('undo takes back what came after a picture first, then the picture that waits, and then what was before it', async ({ doc }) => {
  await doc.open('One', { slowSave: true })
  await doc.at('One', { after: true })
  await doc.type(' x')
  await doc.paste({}, [shot])
  await doc.type(' y')
  await is(doc, 'One x y')
  await doc.press('Mod+z')
  await is(doc, 'One x')
  await doc.press('Mod+z')
  await saved(doc)
  await expect.poll(async () => (await doc.calls('savePicture')).length).toBe(1)
  await doc.drawn()
  await is(doc, 'One x')
  await doc.press('Mod+z')
  await is(doc, 'One')
})

test('a picture that waits goes along with its row and its column, and away with them', async ({ doc }) => {
  const T = '| a | b |\n|---|---|\n| c | d |\n| e | f |\n'
  const act = async (kind, words) => {
    const { x, y, width, height } = await cells(doc, 1, 0).boundingBox()
    await doc.page.mouse.move(x + width / 2, y + height / 2)
    await doc.drawn()
    await doc.page.locator(`.md-${kind === 'row' ? 'rh' : 'ch'}`).click()
    await doc.page.locator('.md-pop .al-mi', { hasText: words }).click()
    await expect(doc.page.locator('.md-pop[role=menu]')).toHaveCount(0)
  }
  for (const [kind, words, out, undo] of [
    ['row', 'Move down', `| a | b |\n|---|---|\n| e | f |\n| c ${pic(1)} | d |\n`, T],
    ['column', 'Move right', `| b | a |\n|---|---|\n| d | c ${pic(1)} |\n| f | e |\n`, T],
    ['row', 'Delete the row', '| a | b |\n|---|---|\n| e | f |\n', null],
    ['column', 'Delete the column', '| b |\n|---|\n| d |\n| f |\n', null],
  ]) {
    for (const back of undo === null ? [false] : [false, true]) {
      await doc.open(T, { slowSave: true })
      await cells(doc, 1, 0).click()
      await doc.press('End')
      await doc.paste({}, [shot])
      await act(kind, words)
      if (back) await doc.press('Mod+z')
      await saved(doc)
      await expect.poll(async () => (await doc.calls('savePicture')).length).toBe(1)
      await doc.drawn()
      await is(doc, back ? T.replace('c', `c ${pic(1)}`) : out)
    }
  }
})

/** Pastes a picture at a place of `text`, which another program then writes anew, and only now it is saved. */
const late = async (doc, text, at, disk, then) => {
  await doc.open(text, { slowSave: true })
  await at()
  await doc.paste({}, [shot])
  await doc.disk(disk)
  await then?.()
  await saved(doc)
  await expect.poll(async () => (await doc.calls('savePicture')).length).toBe(1)
  await doc.drawn()
  return doc.text()
}

test('a picture whose place another program wrote anew cuts no word, code or address, and is lost in none', async ({ doc }) => {
  const at = (words) => () => doc.at(words, { after: true })
  const P = pic(1)
  for (const [text, words, disk, out] of [
    // At the end of its line, and between words.
    ['One two\n', 'two', 'One two and three\n', `One two and three\n${P}\n`],
    ['One two three\n', 'One', 'Onward two three\n', `Onward\n${P}\ntwo three\n`],
    ['A few words\n\nend\n', 'few', 'Something else entirely\n\nend\n', null],
    // In what is code, an address or a table now.
    ['One\n\ntwo\n\nend\n', 'two', '```\nOne\n\ntwo\n```\n\nend\n', `\`\`\`\nOne\n\ntwo\n\`\`\`\n\n${P}\n\nend\n`],
    ['One\n\ntwo\n\nend\n', 'two', 'One\n\n```\ntwo\n\nend\n', `One\n\n${P}\n\n\`\`\`\ntwo\n\nend\n`],
    ['One two three\n', 'two', 'One `two three`\n', `One \`two three\`\n${P}\n`],
    ['One\n\ntwo\n', 'One', '---\ntitle: One\n---\n\ntwo\n', `---\ntitle: One\n---\n\n${P}\n\ntwo\n`],
    ['One\n\nend\n', 'One', '| One | b |\n|---|---|\n| c | d |\n\nend\n', `| One | b |\n|---|---|\n| c | d |\n\n${P}\n\nend\n`],
  ]) {
    const now = await late(doc, text, at(words), disk)
    if (out !== null) expect(now).toBe(out)
    // All words of the file are there as they were.
    expect(now.replace(P, '').split(/\s+/).filter(Boolean)).toEqual(disk.split(/\s+/).filter(Boolean))
  }
})

test('a picture for a cell goes into that cell, wherever another program put it, and beside the table when it is gone', async ({ doc }) => {
  const T = '| a | b |\n|---|---|\n| c | d |\n| e | f |\n'
  const P = pic(1)
  const at = (r, c) => async () => {
    await cells(doc, r, c).click()
    await doc.press('End')
  }
  for (const [text, r, c, disk, out] of [
    [T, 1, 0, T.replace('| c | d |\n| e | f |\n', '| e | f |\n| c | d |\n'), T.replace('| c | d |\n| e | f |\n', `| e | f |\n| c ${P} | d |\n`)],
    [T, 1, 0, T.replace('| c | d |\n', ''), `| a | b |\n|---|---|\n| e | f |\n\n${P}\n`],
    ['| a |\n|---|\n| c |\n| e |\n', 1, 0, '| a |\n|---|\n| e |\n', `| a |\n|---|\n| e |\n\n${P}\n`],
    [T, 1, 0, T.replace('| c |', '| come on |'), T.replace('| c |', `| come on ${P} |`)],
    [T, 1, 0, `New\n\n${T}`, `New\n\n${T.replace('c', `c ${P}`)}`],
    // A cell that its row does not have.
    [T.replace('| c | d |', '| c |'), 1, 1, `New\n\n${T.replace('| c | d |', '| c |')}`, `New\n\n${T.replace('| c | d |', `| c | ${P} |`)}`],
    [`${T}\nend\n`, 1, 0, 'No table\n\nend\n', null],
  ]) {
    const now = await late(doc, text, at(r, c), disk)
    if (out !== null) expect(now).toBe(out)
    expect(now.replace(P, '').replace(/\s+/g, '')).toBe(out === null ? disk.replace(/\s+/g, '') : out.replace(P, '').replace(/\s+/g, ''))
  }
  // Shown as Source meanwhile.
  const short = T.replace('| c | d |', '| c |')
  expect(await late(doc, short, at(1, 1), short, () => doc.mode('Source'))).toBe(T.replace('| c | d |', `| c | ${P} |`))
})

test('a picture that waits goes away with its table', async ({ doc }) => {
  await doc.open(`One\n\n${TABLE}\nend\n`, { slowSave: true })
  await cells(doc, 1, 0).click()
  await doc.paste({}, [shot])
  await doc.page.locator('.md-rh').click()
  await doc.page.getByRole('menuitem', { name: 'Delete the table' }).click()
  const without = await doc.text()
  expect(without).not.toContain('Tea')
  await saved(doc)
  await expect.poll(async () => (await doc.calls('savePicture')).length).toBe(1)
  await doc.drawn()
  await is(doc, without)
})

test('pictures over the same words stand in the order in which they were pasted, whichever is saved first', async ({ doc }) => {
  await doc.open('One two three', { slowSave: true })
  await doc.at('two', { select: true })
  await doc.paste({}, [shot])
  await doc.paste({}, [shot])
  const waits = () => doc.page.evaluate(() => globalThis.stand.saving())
  await expect.poll(waits).toBe(2)
  await doc.page.evaluate(() => globalThis.stand.save(1))
  await is(doc, `One\n${pic(1)}\nthree`)
  await doc.page.evaluate(() => globalThis.stand.save())
  await is(doc, `One\n${pic(2)}\n${pic(1)}\nthree`)
})

test('a picture over all that is selected takes its place, a table at its start too', async ({ doc }) => {
  await doc.open(`${TABLE}\nMore words\n`)
  await doc.at('More')
  await doc.press('Mod+a')
  await doc.paste({}, [shot])
  await is(doc, pic(1))
})

test('a pasted picture is saved and shown, in the text and in a cell, each one step of undo', async ({ doc }) => {
  await doc.open(`Some words\n\n${TABLE}`, { pictures: { 'images/pasted-1.png': PNG, 'images/pasted-2.png': PNG } })
  await doc.at('words', { after: true })
  await doc.paste({}, [shot])
  const one = `Some words\n${PICTURE}\n\n${TABLE}`
  await is(doc, one)
  await expect(doc.page.locator('img')).toHaveCount(1)
  const [[bytes, name]] = await doc.calls('savePicture')
  expect([Buffer.from(bytes).toString('base64'), name]).toEqual([PNG, 'pasted.png'])
  // One types on after it.
  await doc.type(' x')
  await is(doc, one.replace(PICTURE, `${PICTURE} x`))
  await doc.press('Mod+z')
  await cells(doc, 1, 0).click()
  await doc.press('End')
  await doc.paste({ 'text/html': '<meta charset="utf-8"><img src="https://x.example/a.png">' }, [{ ...shot, name: 'My [shot].png' }])
  const two = one.replace('Tea', 'Tea ![My \\[shot\\]](images/pasted-2.png)')
  await is(doc, two)
  await doc.press('Mod+z')
  await is(doc, one)
  await doc.press('Mod+z')
  await is(doc, `Some words\n\n${TABLE}`)
})

test('a sheet that comes with its picture is a table, and several pictures come one below the other', async ({ doc }) => {
  await doc.open('')
  await doc.at('')
  await doc.paste(SHEETS.Excel, [shot])
  await is(doc, '| Item | Cost |\n|---|---|\n| Tea<br>green | 4\\|5 |\n')
  await doc.open('')
  await doc.at('')
  await doc.paste({ 'text/plain': 'one.png\ntwo.png' }, [{ ...shot, name: 'one.png' }, { ...shot, name: 'two.png' }])
  await is(doc, '![one](images/pasted-1.png)\n![two](images/pasted-2.png)')
})

test('a picture comes to its place, whatever is typed while it is saved', async ({ doc }) => {
  await doc.open(`One two\n\n${TABLE}`, { slowSave: true })
  await doc.at('One', { after: true })
  await doc.paste({}, [shot])
  await doc.at('Tea', { select: true })
  await doc.type('Milk')
  await doc.at('One')
  await doc.type('Now ')
  await doc.at('two', { after: true })
  await doc.type(' three')
  const typed = `Now One two three\n\n${TABLE.replace('Tea', 'Milk')}`
  // Nothing says of it before it is there.
  await is(doc, typed)
  await expect.poll(() => doc.page.evaluate(() => globalThis.stand.save())).toBe(1)
  await is(doc, typed.replace('One two', `One\n${PICTURE}\ntwo`))
  // The caret stays where one types.
  await doc.type('!')
  await is(doc, typed.replace('One two', `One\n${PICTURE}\ntwo`).replace('three', 'three!'))
  await doc.press('Mod+z', 'Mod+z')
  await is(doc, typed)
})

test('undo while a picture is saved takes it back, and in Reading it waits', async ({ doc }) => {
  await doc.open(`One\n\n${TABLE}`, { slowSave: true })
  // Its bytes are read first.
  const save = () => expect.poll(() => doc.page.evaluate(() => globalThis.stand.save())).toBe(1)
  await doc.at('One', { after: true })
  await doc.type(' two')
  await doc.paste({}, [shot])
  await doc.press('Mod+z')
  await save()
  await expect.poll(async () => (await doc.calls('savePicture')).length).toBe(1)
  await doc.drawn()
  // Only the picture went, and not what was typed before it.
  await is(doc, `One two\n\n${TABLE}`)
  await cells(doc, 1, 0).click()
  await doc.paste({}, [shot])
  await doc.press('Mod+z')
  await save()
  await expect.poll(async () => (await doc.calls('savePicture')).length).toBe(2)
  await doc.drawn()
  await is(doc, `One two\n\n${TABLE}`)

  await doc.at('two', { after: true })
  await doc.paste({}, [shot])
  await doc.mode('Reading')
  await save()
  await expect.poll(async () => (await doc.calls('savePicture')).length).toBe(3)
  await doc.drawn()
  await is(doc, `One two\n\n${TABLE}`)
  await doc.mode('Live')
  await is(doc, `One two\n![Pasted picture](images/pasted-3.png)\n\n${TABLE}`)
})

test('what cannot be saved is said in words, and leaves nothing in the text', async ({ doc }) => {
  await doc.open('One\n\n```\ncode\n```\n')
  const paste = async (at, files, words) => {
    await doc.at(at, { after: true })
    await doc.paste({}, files)
    await expect(said(doc)).toHaveText(words)
    await doc.press('Escape')
    await expect(said(doc)).toHaveCount(0)
  }
  const kinds = 'Only PNG, JPEG, GIF, WebP and AVIF pictures can be saved'
  await paste('One', [{ name: 'a.svg', type: 'image/svg+xml', base64: btoa('<svg onload="alert(1)"/>') }], kinds)
  await paste('One', [{ name: 'a.heic', type: 'image/heic', base64: PNG }], kinds)
  await paste('code', [shot], 'There is no picture in code. Put it beside it')
  await doc.open('One\n\n```\ncode\n```\n\nRun `npm run` or [this](x.md)\n')
  await paste('npm', [shot], 'There is no picture in code. Put it beside it')
  await paste('x.', [shot], 'There is no picture in an address. Put it beside it')
  await doc.open('One\n\n```\ncode\n```\n')
  expect(await doc.calls('savePicture')).toEqual([])
  const refuse = (code) => doc.page.evaluate((c) => globalThis.stand.refuse({ savePicture: c }), code)
  await refuse('limited')
  await paste('One', [shot], 'The picture was not saved')
  // The person said no, and knows it. For the next one they are not asked.
  await refuse('cancelled')
  await doc.at('One', { after: true })
  await doc.paste({}, [shot])
  await doc.drawn()
  await expect(said(doc)).toHaveCount(0)
  await paste('One', [shot], /^Not saved: you said no/)
  // Of these agentloft tells them itself.
  for (const code of ['failed', 'refused/notPicture', 'refused/tooBig']) {
    await refuse(code)
    await doc.paste({}, [shot])
    await doc.drawn()
    await expect(said(doc)).toHaveCount(0)
  }
  await is(doc, 'One\n\n```\ncode\n```\n')
})

test('a dropped picture goes where it is dropped, in the text and in a cell; other files do not', async ({ doc }) => {
  await doc.open(`One\n\nTwo\n\n${TABLE}`)
  const middle = async (at) => {
    const { x, y, width, height } = await at.boundingBox()
    return { x: x + width / 2, y: y + height / 2 }
  }
  const two = doc.body.locator('.cm-line', { hasText: 'Two' })
  // While it is held over the text, a caret says where it goes, and over a table its cell.
  const [caret, into] = [doc.page.locator('.cm-dropCursor'), doc.page.locator('.md-into')]
  await doc.drop(await middle(two), [shot], false)
  await expect(caret).toBeVisible()
  await expect(into).toHaveCount(0)
  await doc.drop(await middle(cells(doc, 1, 1)), [shot], false)
  await expect(into).toHaveText('4')
  await expect(caret).toHaveCount(0)
  expect(await doc.drop(await middle(two), [{ ...shot, name: 'My (1).png' }])).toBe(true)
  await expect(into.or(caret)).toHaveCount(0)
  const one = `One\n\nTwo\n![My (1)](images/pasted-1.png)\n\n${TABLE}`
  await is(doc, one)
  expect(await doc.drop(await middle(cells(doc, 1, 1)), [{ ...shot, name: 'b.png' }])).toBe(true)
  await is(doc, one.replace('| 4 |', '| 4 ![b](images/pasted-2.png) |'))
  // The SDK's page lets nobody drop what no page takes, and the text of a file never comes in.
  await doc.drop(await middle(two), [{ name: 'a.txt', type: 'text/plain', base64: btoa('hello') }])
  await doc.drop(await middle(two), [{ name: 'a.svg', type: 'image/svg+xml', base64: btoa('<svg/>') }])
  await expect(said(doc)).toHaveText(/^Only PNG/)
  await is(doc, one.replace('| 4 |', '| 4 ![b](images/pasted-2.png) |'))
})
