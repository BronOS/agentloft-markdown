// The properties at the top of a file: rows in place of their YAML. Each act is done as a person does it, with real keys and the mouse, and
// what counts is the text of the file afterwards: only the act's own characters are others, and one step takes it back.

import { expect, test } from '../../testkit/page/test.mjs'

const BODY = '# Title\n\nSome words here.\n'
const DOC = `---
status: in progress   # not in a hurry
state: open
tags:
  - webhooks
  - delivery
effort: 3
updated: 2026-12-29
reviewed: false
ticket: https://tracker.example.com/HARB-214
---
${BODY}`

const part = (doc) => doc.page.getByRole('region', { name: 'Properties' })
const row = (doc, name) => part(doc).getByRole('group', { name, exact: true })
const nameOf = (doc, name) => row(doc, name).getByLabel(`Name of ${name}`, { exact: true })
/** The value of a row, as what a person types in. */
const value = (doc, name) => row(doc, name).locator('[data-part=value]')
const iconOf = (doc, name) => row(doc, name).locator('[data-part=icon]')
const rows = (doc) => part(doc).locator('.md-pr').evaluateAll((all) => all.map((r) => r.getAttribute('aria-label')))
const chips = (doc, name) => row(doc, name).locator('.al-chip').allTextContents()
const text = (doc, now) => expect.poll(() => doc.text()).toBe(now)
const pick = (doc, words) => doc.page.getByRole('menu').getByText(words, { exact: true }).click()
const menu = async (doc, name, words) => {
  await iconOf(doc, name).click()
  await pick(doc, words)
}
const toast = (doc) => doc.page.locator('#md-toast')

// ── What is shown ──

test('each property is a row of its type, and showing them changes nothing', async ({ doc, page }) => {
  await doc.open(DOC)
  expect(await rows(doc)).toEqual(['status', 'state', 'tags', 'effort', 'updated', 'reviewed', 'ticket'])
  // A comment behind a value is more than a field holds: all of the row is shown as it is written.
  await expect(value(doc, 'status')).toHaveText('in progress   # not in a hurry')
  await expect(value(doc, 'state')).toHaveValue('open')
  expect(await chips(doc, 'tags')).toEqual(['webhooks', 'delivery'])
  await expect(value(doc, 'effort')).toHaveValue('3')
  await expect(value(doc, 'updated')).toHaveValue('2026-12-29')
  await expect(value(doc, 'updated')).toHaveAttribute('type', 'date')
  await expect(value(doc, 'reviewed')).not.toBeChecked()
  await expect(row(doc, 'ticket').getByRole('link')).toHaveText('tracker.example.com/HARB-214')
  await expect(iconOf(doc, 'effort')).toHaveAccessibleName('effort: Number. Type, move or delete')
  // Nothing of it is on the page a second time as text.
  await expect(doc.body.locator('.cm-line').first()).toHaveText('# Title')
  // Through all of it with the keys, and nothing is another thing.
  await nameOf(doc, 'status').click()
  const inside = () => part(doc).evaluate((e) => e.contains(document.activeElement))
  for (let n = 0; n < 40 && await inside(); n++) await page.keyboard.press('Tab')
  await expect(doc.body).toBeFocused()
  await doc.mode('Reading')
  await doc.mode('Source')
  await doc.mode('Live')
  expect(await doc.edited()).toBe(null)
  expect(await doc.text()).toBe(DOC)
})

test('Add property is seen only with the pointer or the keys in the part, and nothing moves', async ({ doc, page }) => {
  await doc.open(DOC)
  await page.mouse.move(500, 690)
  const more = part(doc).getByRole('button', { name: 'Add property' })
  await expect(more).toHaveCSS('opacity', '0')
  const was = await doc.body.locator('.md-h1').boundingBox()
  await row(doc, 'effort').hover()
  await expect(more).toHaveCSS('opacity', '1')
  expect(await doc.body.locator('.md-h1').boundingBox()).toEqual(was)
  await page.mouse.move(500, 690)
  await expect(more).toHaveCSS('opacity', '0')
  await value(doc, 'effort').focus()
  await expect(more).toHaveCSS('opacity', '1')
})

test('Reading shows them and changes nothing', async ({ doc, page }) => {
  await doc.open(DOC.replace('state: open', 'state:\nwhen: 2027-01-04T14:30'))
  await doc.mode('Reading')
  await expect(row(doc, 'effort')).toContainText('3')
  await expect(row(doc, 'updated')).toContainText('December 29, 2026')
  await expect(row(doc, 'when')).toContainText(/January 4, 2027.*2:30/)
  await expect(row(doc, 'state')).toContainText('Empty')
  await expect(part(doc).locator('input:not([type=checkbox]), textarea')).toHaveCount(0)
  await expect(part(doc).getByRole('button')).toHaveText(['Properties'])
  await value(doc, 'reviewed').click({ force: true })
  await expect(value(doc, 'reviewed')).not.toBeChecked()
  // Its words can be taken along.
  await row(doc, 'effort').locator('.md-vl').dblclick({ position: { x: 12, y: 15 } })
  await expect.poll(() => page.evaluate(() => getSelection()?.toString().trim())).toBe('3')
  await row(doc, 'ticket').getByRole('link').click()
  expect(await doc.calls('openLink')).toEqual([['https://tracker.example.com/HARB-214', { split: false }]])
  expect(await doc.text()).not.toBe(DOC)
  expect(await doc.edited()).toBe(null)
})

test('a file that cannot be changed shows them as Reading does', async ({ doc }) => {
  await doc.open(DOC, { readOnly: true })
  await expect(part(doc).locator('input:not([type=checkbox]), textarea')).toHaveCount(0)
  await expect(row(doc, 'updated')).toContainText('December 29, 2026')
})

// ── Values ──

test('a text is typed as it is, in quotes where it would be another type, and one step takes a turn back', async ({ doc, page }) => {
  await doc.open(DOC)
  await value(doc, 'state').click()
  await doc.press('End')
  await doc.type(' again')
  await text(doc, DOC.replace('state: open', 'state: open again'))
  // Longer than the editor by itself takes for one go.
  await page.waitForTimeout(700)
  await doc.type(': yes # no')
  await text(doc, DOC.replace('state: open', 'state: "open again: yes # no"'))
  await expect(value(doc, 'state')).toHaveValue('open again: yes # no')
  await doc.press('Mod+z')
  await text(doc, DOC)
  await expect(value(doc, 'state')).toBeFocused()
  await expect(value(doc, 'state')).toHaveValue('open')
  await doc.press('Mod+Shift+z')
  await text(doc, DOC.replace('state: open', 'state: "open again: yes # no"'))
  await doc.press('Mod+z', 'Mod+a')
  for (const typed of ['yes', '2026-12-31', '007', 'null', '- a']) {
    await doc.press('Mod+a')
    await doc.type(typed)
    await text(doc, DOC.replace('state: open', `state: "${typed}"`))
  }
})

test('Escape puts back what was there, and once more goes to the text', async ({ doc }) => {
  await doc.open(DOC)
  await value(doc, 'state').click()
  await doc.type('xyz')
  await expect.poll(() => doc.text()).not.toBe(DOC)
  await doc.press('Escape')
  await text(doc, DOC)
  await expect(value(doc, 'state')).toBeFocused()
  await expect(value(doc, 'state')).toHaveValue('open')
  await doc.press('Escape')
  await expect(doc.body).toBeFocused()
  expect(await doc.caret()).toBe(DOC.indexOf('# Title'))
})

test('a number is typed with a comma too, and what is none stays out of the file', async ({ doc }) => {
  await doc.open(DOC)
  await value(doc, 'effort').click()
  await doc.press('Mod+a')
  await doc.type('3,5')
  await text(doc, DOC.replace('effort: 3', 'effort: 3.5'))
  await doc.type(' days')
  await expect(value(doc, 'effort')).toHaveAttribute('aria-invalid', 'true')
  await text(doc, DOC.replace('effort: 3', 'effort: 3.5'))
  await doc.press('Tab')
  await expect(row(doc, 'effort').getByRole('status')).toContainText('“3,5 days” is not a number. The file still has 3.5.')
  await row(doc, 'effort').getByRole('button', { name: 'Make it text' }).click()
  await text(doc, DOC.replace('effort: 3', 'effort: 3,5 days'))
  await expect(value(doc, 'effort')).toHaveValue('3,5 days')
  await expect(iconOf(doc, 'effort')).toHaveAccessibleName(/Text/)
})

test('a box is ticked, with the mouse and with Space', async ({ doc }) => {
  await doc.open(DOC)
  await value(doc, 'reviewed').click()
  await text(doc, DOC.replace('reviewed: false', 'reviewed: true'))
  await expect(value(doc, 'reviewed')).toBeFocused()
  await doc.press('Space')
  await text(doc, DOC)
  await doc.press('Mod+z')
  await text(doc, DOC.replace('reviewed: false', 'reviewed: true'))
  await expect(value(doc, 'reviewed')).toBeChecked()
})

test('a date is written as the file has it, and cleared', async ({ doc }) => {
  const from = DOC.replace('effort: 3', 'when: 2027-01-04 14:30:20')
  await doc.open(from)
  await value(doc, 'updated').fill('2027-02-03')
  await text(doc, from.replace('2026-12-29', '2027-02-03'))
  await value(doc, 'when').fill('2027-01-04T15:45:10')
  await text(doc, from.replace('2026-12-29', '2027-02-03').replace('14:30:20', '15:45:10'))
  await value(doc, 'updated').fill('')
  await text(doc, from.replace('updated: 2026-12-29', 'updated: ').replace('14:30:20', '15:45:10'))
})

test('a day that there is not stays out of the file, and the field does not keep it', async ({ doc, page }) => {
  await doc.open(DOC)
  await value(doc, 'updated').click({ position: { x: 14, y: 15 } })
  // February 29, 2026.
  await doc.type('02')
  await expect.poll(() => value(doc, 'updated').evaluate((e) => e.validity.badInput)).toBe(true)
  await page.locator('.md-h1').click()
  // In Safari the 0 is January already, before the 2 comes.
  const has = test.info().project.name === 'webkit' ? '2026-01-29' : '2026-12-29'
  await expect(toast(doc)).toContainText(`That is no date. The file still has ${has}`)
  await expect(value(doc, 'updated')).toHaveValue(has)
  await text(doc, DOC.replace('2026-12-29', has))
})

test('an address opens, and is changed with the pen or F2', async ({ doc, page }) => {
  await doc.open(DOC)
  await row(doc, 'ticket').getByRole('link').click()
  await row(doc, 'ticket').getByRole('link').click({ modifiers: ['ControlOrMeta'] })
  const at = 'https://tracker.example.com/HARB-214'
  expect(await doc.calls('openLink')).toEqual([[at, { split: false }], [at, { split: true }]])
  await row(doc, 'ticket').getByRole('link').focus()
  await doc.press('F2', 'ArrowRight')
  await doc.type('/a')
  await text(doc, DOC.replace('HARB-214', 'HARB-214/a'))
  await doc.press('Escape')
  await text(doc, DOC)
  await page.locator('.md-h1').click()
  await expect(row(doc, 'ticket').getByRole('link')).toBeVisible()
  await row(doc, 'ticket').getByRole('button', { name: 'Change the address of ticket' }).click()
  await expect(value(doc, 'ticket')).toHaveValue(at)
})

// ── Lists ──

test('chips are added with Enter and a comma, and taken away', async ({ doc, page }) => {
  await doc.open(DOC)
  await row(doc, 'tags').locator('.md-chips').click({ position: { x: 400, y: 10 } })
  await expect(value(doc, 'tags')).toBeFocused()
  await doc.type('#queue')
  await doc.press('Enter')
  const one = DOC.replace('  - delivery\n', '  - delivery\n  - queue\n')
  await text(doc, one)
  await doc.type('a b,')
  const two = one.replace('  - queue\n', '  - queue\n  - a b\n')
  await text(doc, two)
  expect(await chips(doc, 'tags')).toEqual(['webhooks', 'delivery', 'queue', 'a b'])
  await expect(value(doc, 'tags')).toBeFocused()
  // One that is there only shows itself.
  await doc.type('queue')
  await doc.press('Enter')
  await expect(row(doc, 'tags').locator('.md-again')).toHaveText('queue')
  await text(doc, two)
  await doc.press('Backspace')
  await text(doc, one)
  await doc.press('ArrowLeft', 'ArrowLeft', 'Delete')
  await text(doc, one.replace('  - delivery\n', ''))
  await expect(value(doc, 'tags')).toBeFocused()
  await doc.press('Mod+z')
  await text(doc, one)
  await row(doc, 'tags').getByRole('button', { name: 'Remove webhooks' }).click()
  await text(doc, one.replace('  - webhooks\n', ''))
  // What is typed and left is a chip too.
  await doc.type('last')
  await page.locator('.md-h1').click()
  await text(doc, one.replace('  - webhooks\n', '').replace('  - queue\n', '  - queue\n  - last\n'))
})

test('a list in brackets stays one, with its spaces', async ({ doc }) => {
  const from = `---\ntags: [ a,  "b, c" ]\n---\n${BODY}`
  await doc.open(from)
  await value(doc, 'tags').focus()
  await doc.type('d')
  await doc.press('Enter')
  await text(doc, from.replace('"b, c" ]', '"b, c", d ]'))
  await doc.press('Mod+z', 'Backspace', 'Backspace')
  await text(doc, from.replace('[ a,  "b, c" ]', '[  ]'))
  await expect(value(doc, 'tags')).toHaveAttribute('placeholder', 'Type one and press Enter')
})

// ── Names, places, types ──

test('a name is changed alone, and one that is there is refused', async ({ doc }) => {
  await doc.open(DOC)
  await nameOf(doc, 'state').click()
  await doc.press('Mod+a')
  await doc.type('effort')
  await doc.press('Enter')
  await expect(row(doc, 'state').getByRole('status')).toContainText('There is already a “effort” here.')
  await text(doc, DOC)
  await row(doc, 'state').getByRole('button', { name: 'Put the name back' }).click()
  await expect(nameOf(doc, 'state')).toHaveValue('state')
  await doc.press('Mod+a')
  await doc.type('effort')
  await doc.press('Tab')
  await expect(toast(doc)).toContainText('There is already a “effort” here and the name stays “state”')
  await expect(nameOf(doc, 'state')).toHaveValue('state')
  await nameOf(doc, 'state').click()
  await doc.press('End')
  await doc.type(': of it')
  await doc.press('Enter')
  await text(doc, DOC.replace('state: open', '"state: of it": open'))
  await expect(value(doc, 'state: of it')).toBeFocused()
  await doc.press('Mod+z')
  await text(doc, DOC)
})

test('a row moves by the keys and by the menu', async ({ doc }) => {
  await doc.open(DOC)
  await value(doc, 'effort').click()
  await doc.press('Alt+ArrowUp')
  const up = DOC.replace('effort: 3\n', '').replace('tags:', 'effort: 3\ntags:')
  await text(doc, up)
  await expect(value(doc, 'effort')).toBeFocused()
  await expect(doc.page.locator('#md-told')).toHaveText('effort: now 3 of 7')
  await doc.press('Alt+ArrowDown')
  await text(doc, DOC)
  await menu(doc, 'state', 'Move down')
  await text(doc, DOC.replace('state: open\n', '').replace('effort:', 'state: open\neffort:'))
  await expect(iconOf(doc, 'state')).toBeFocused()
})

test('a row is dragged by its icon, and Escape leaves it where it was', async ({ doc, page }) => {
  await doc.open(DOC)
  const at = async (name) => {
    const { x, y, width, height } = await iconOf(doc, name).boundingBox()
    return { x: x + width / 2, y: y + height / 2 }
  }
  const [from, to] = [await at('effort'), await at('state')]
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x, from.y - 20, { steps: 4 })
  await page.mouse.move(to.x, to.y - 8, { steps: 4 })
  await expect(part(doc).locator('.md-rows')).toHaveAttribute('data-drop', '')
  await doc.press('Escape')
  await expect(part(doc).locator('.md-rows')).not.toHaveAttribute('data-drop')
  await page.mouse.up()
  await text(doc, DOC)
  await expect(page.getByRole('menu')).toHaveCount(0)
  // It goes back to its place, and takes a moment for it.
  await expect.poll(() => at('effort')).toEqual(from)
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x, from.y - 20, { steps: 4 })
  await page.mouse.move(to.x, to.y - 8, { steps: 4 })
  await page.mouse.up()
  await text(doc, DOC.replace('effort: 3\n', '').replace('state:', 'effort: 3\nstate:'))
  await expect(page.getByRole('menu')).toHaveCount(0)
  await doc.press('Mod+z')
  await text(doc, DOC)
})

test('another type writes the value anew, or asks for one that fits', async ({ doc }) => {
  await doc.open(DOC)
  await menu(doc, 'effort', 'Text')
  await text(doc, DOC.replace('effort: 3', 'effort: "3"'))
  await expect(value(doc, 'effort')).toHaveValue('3')
  await menu(doc, 'effort', 'Number')
  await text(doc, DOC)
  await menu(doc, 'state', 'List')
  await text(doc, DOC.replace('state: open', 'state:\n  - open'))
  await menu(doc, 'state', 'Text')
  await text(doc, DOC)
  // It does not fit: the file keeps it.
  await iconOf(doc, 'state').click()
  await expect(doc.page.getByRole('menuitemradio', { name: /^Number/ })).toHaveText(/needs a number/)
  await pick(doc, 'Number')
  await expect(row(doc, 'state').getByRole('status')).toContainText('“open” is not a number. The file keeps it until you give one.')
  await expect(value(doc, 'state')).toBeFocused()
  await text(doc, DOC)
  await doc.press('Escape')
  await expect(row(doc, 'state').getByRole('status')).toHaveCount(0)
  await expect(value(doc, 'state')).toHaveValue('open')
  await menu(doc, 'state', 'Number')
  await doc.type('12')
  await text(doc, DOC.replace('state: open', 'state: 12'))
  await expect(row(doc, 'state').getByRole('status')).toHaveCount(0)
  await doc.press('Mod+z')
  await text(doc, DOC)
})

test('a time that a date has no room for is said, and comes back', async ({ doc, page }) => {
  const from = `---\nwhen: 2027-01-04T14:30\n---\n${BODY}`
  await doc.open(from)
  await menu(doc, 'when', 'Date')
  await text(doc, from.replace('T14:30', ''))
  await expect(toast(doc)).toContainText('The time, 14:30, is gone from the file')
  await toast(doc).getByRole('button', { name: 'Undo' }).click()
  await text(doc, from)
  await expect(page.locator('#md-toast .al-toast')).toHaveCount(0)
})

test('Delete takes the row, says so, and the last one takes the dashes along', async ({ doc }) => {
  await doc.open(`---\na: 1\n# why\nb: 2\n---\n${BODY}`)
  await menu(doc, 'a', 'Delete')
  await text(doc, `---\n# why\nb: 2\n---\n${BODY}`)
  await expect(toast(doc)).toContainText('Deleted “a”')
  await toast(doc).getByRole('button', { name: 'Undo' }).click()
  await text(doc, `---\na: 1\n# why\nb: 2\n---\n${BODY}`)
  await menu(doc, 'a', 'Delete')
  await menu(doc, 'Comment', 'Delete')
  await expect(toast(doc)).toContainText('Deleted the comment')
  await expect(nameOf(doc, 'b')).toBeFocused()
  await menu(doc, 'b', 'Delete')
  await text(doc, BODY)
  await expect(part(doc)).toHaveCount(0)
  await expect(doc.body).toBeFocused()
  await doc.press('Mod+z')
  await text(doc, `---\nb: 2\n---\n${BODY}`)
  await expect(row(doc, 'b')).toBeVisible()
})

// ── New ones ──

test('a new property gets its name first, from those that are known or its own', async ({ doc, page }) => {
  await doc.open(DOC)
  await part(doc).getByRole('button', { name: 'Add property' }).click()
  const names = page.getByRole('listbox', { name: 'Names' })
  await expect(names.getByRole('option')).toHaveText(['aliasesList', 'dateDate', 'authorText', 'titleText', 'dueDate', 'draftCheckbox'])
  await doc.type('da')
  await expect(names.getByRole('option')).toHaveText(['dateDate', '“da”a new name'])
  await text(doc, DOC)
  await doc.press('Enter')
  const added = DOC.replace('HARB-214\n', 'HARB-214\ndate:\n')
  await text(doc, added)
  await expect(value(doc, 'date')).toBeFocused()
  await expect(value(doc, 'date')).toHaveAttribute('type', 'date')
  await doc.press('Mod+z')
  await text(doc, DOC)
  // Enter behind the last row begins one, and Enter with no name goes to the text.
  await value(doc, 'ticket').focus()
  await doc.press('F2', 'Enter')
  await expect(page.getByLabel('Name of the new property')).toBeFocused()
  await doc.type('kind')
  await doc.press('Tab')
  await expect(value(doc, 'kind')).toBeFocused()
  await doc.type('12')
  await text(doc, DOC.replace('HARB-214\n', 'HARB-214\nkind: 12\n'))
  await doc.press('Enter')
  await expect(page.getByLabel('Name of the new property')).toBeFocused()
  // Once one is elsewhere it looks as what it is.
  await expect(iconOf(doc, 'kind')).toHaveAccessibleName(/Number/)
  await doc.press('Enter')
  await expect(doc.body).toBeFocused()
  await expect(page.getByLabel('Name of the new property')).toHaveCount(0)
})

test('a new name that is there already leads to it', async ({ doc, page }) => {
  await doc.open(DOC)
  await part(doc).getByRole('button', { name: 'Add property' }).click()
  await doc.type('effort')
  await doc.press('Enter')
  await expect(part(doc).getByRole('status')).toContainText('There is already a “effort” here.')
  await page.getByRole('button', { name: 'Go to it' }).click()
  await expect(value(doc, 'effort')).toBeFocused()
  await text(doc, DOC)
})

test('three dashes on an empty first line begin the properties', async ({ doc, page }) => {
  await doc.open(`\n${BODY}`)
  await doc.at('\n')
  await doc.type('---')
  await expect(page.getByLabel('Name of the new property')).toBeFocused()
  await doc.type('status')
  await doc.press('Enter')
  await text(doc, `---\nstatus:\n---\n${BODY}`)
  await doc.type('new')
  await text(doc, `---\nstatus: new\n---\n${BODY}`)
  await doc.press('Mod+z')
  await text(doc, `---\nstatus:\n---\n${BODY}`)
  await doc.press('Mod+z')
  await text(doc, `---\n${BODY}`)
})

test('three dashes stay what they are after Escape, also with a rule below', async ({ doc, page }) => {
  await doc.open(`\n${BODY}\n---\n\nThe end.\n`)
  await doc.at('\n')
  await doc.type('---')
  await expect(page.getByLabel('Name of the new property')).toBeFocused()
  await expect(page.locator('.md-h1')).toBeVisible()
  await doc.press('Escape')
  await text(doc, `---\n${BODY}\n---\n\nThe end.\n`)
  expect(await doc.caret()).toBe(3)
})

test('the menu of / has them, where they can be', async ({ doc, page }) => {
  await doc.open(`${BODY}\n`)
  const add = page.getByRole('listbox', { name: 'Add' })
  await doc.at('here.\n', { after: true })
  await doc.press('Mod+ArrowDown')
  await doc.type('/prop')
  await expect(add.getByRole('option')).toHaveText(['---Propertiesat the top'])
  await doc.press('Enter')
  await expect(page.getByLabel('Name of the new property')).toBeFocused()
  await text(doc, `${BODY}\n`)
  await doc.press('Escape')
  await expect(doc.body).toBeFocused()
  expect(await doc.caret()).toBe(BODY.length + 1)
  await doc.type('/prop')
  await doc.press('Enter')
  await doc.type('draft')
  await doc.press('Enter')
  await text(doc, `---\ndraft: false\n---\n${BODY}\n`)
  await expect(value(doc, 'draft')).toBeFocused()
  await doc.at('here.\n\n', { after: true })
  await doc.type('/prop')
  await expect(add.getByRole('option')).toHaveText(['---Propertyat the top'])
  await doc.press('Escape')
  await doc.disk(`---\na: [\n---\n${BODY}\n`)
  await doc.at('here.\n\n', { after: true })
  await doc.type('/prop')
  await expect(add).toHaveText('Nothing by that name')
})

// ── The keys ──

test('Tab, Enter and the arrows go from row to row and into the text', async ({ doc }) => {
  await doc.open(DOC)
  await doc.at('# Title')
  await doc.press('ArrowUp')
  await expect(value(doc, 'ticket')).toBeFocused()
  await doc.press('ArrowUp')
  await expect(value(doc, 'reviewed')).toBeFocused()
  // A field for a day has the arrows for itself.
  await doc.press('Shift+Tab', 'ArrowUp')
  await expect(nameOf(doc, 'updated')).toBeFocused()
  await doc.press('ArrowUp')
  await expect(nameOf(doc, 'effort')).toBeFocused()
  await doc.press('ArrowRight')
  await expect(value(doc, 'effort')).toBeFocused()
})

test('beside a row without a name the arrows go on', async ({ doc }) => {
  await doc.open(`---\na: 1\n# why\nb: 2\n---\n${BODY}`)
  await nameOf(doc, 'a').click()
  await doc.press('ArrowLeft', 'ArrowLeft')
  await expect(iconOf(doc, 'a')).toBeFocused()
  await doc.press('ArrowDown')
  await expect(iconOf(doc, 'Comment')).toBeFocused()
  await doc.press('ArrowRight')
  await expect(value(doc, 'Comment')).toBeFocused()
  await doc.press('ArrowDown', 'Enter')
  await expect(doc.page.getByLabel('Name of the new property')).toBeFocused()
  await doc.press('Escape', 'Tab')
  await expect(doc.body).toBeFocused()
  await doc.press('ArrowUp', 'ControlOrMeta+Enter')
  await expect(doc.body).toBeFocused()
  await text(doc, `---\na: 1\n# why\nb: 2\n---\n${BODY}`)
})

test('typing at the edges of the properties leaves them whole', async ({ doc, page }) => {
  await doc.open(DOC)
  // Nobody placed the caret yet: it stands at the start of the file.
  await page.evaluate(async () => (await globalThis.stand.view()).focus())
  await doc.type('A')
  await text(doc, DOC.replace('# Title', 'A# Title'))
  await doc.press('Mod+z', 'Home', 'Backspace')
  await text(doc, DOC)
  await doc.press('Alt+ArrowUp')
  await text(doc, DOC)
  await doc.press('Mod+a', 'Backspace')
  await text(doc, '')
  await doc.press('Mod+z')
  await text(doc, DOC)
})

test('the first key takes the caret that nobody placed into the rows, and one that does nothing does not', async ({ doc, page }) => {
  await doc.open('---\na: 1\n---\nWords\n')
  await doc.press('Shift')
  await expect(doc.body).toBeFocused()
  await expect(page.locator('.md-here, .md-seen, .md-mark')).toHaveCount(0)
  await doc.press('ArrowLeft')
  await expect(value(doc, 'a')).toBeFocused()
  await text(doc, '---\na: 1\n---\nWords\n')
})

test('in a file that has nothing but properties one writes the first line below them', async ({ doc, page }) => {
  const from = '---\na: x\n---'
  await doc.open(from)
  await doc.type('Hi there')
  await text(doc, `${from}\nHi there`)
  await doc.open(from)
  await doc.press('ArrowDown')
  await expect(part(doc).getByRole('button', { name: 'Properties', exact: true })).toBeFocused()
  await text(doc, from)
  // Held as long as a hand holds it.
  await page.mouse.click(400, 500, { delay: 80 })
  await expect(doc.body).toBeFocused()
  await doc.type('Hi')
  await text(doc, `${from}\nHi`)
})

test('an input method is left alone until its word is there', async ({ doc, page }) => {
  await doc.open(DOC)
  await value(doc, 'state').click()
  await doc.press('Mod+a')
  const compose = (type, data, inside) => page.evaluate(([t, d, v]) => {
    const el = document.activeElement
    if (v !== undefined) el.value = v
    el.dispatchEvent(t === 'input' ? new InputEvent('input', { data: d, isComposing: true, bubbles: true })
      : t === 'Enter' ? new KeyboardEvent('keydown', { key: 'Enter', keyCode: 229, isComposing: true, bubbles: true, cancelable: true })
      : new CompositionEvent(t, { data: d, bubbles: true }))
  }, [type, data, inside])
  await compose('compositionstart', '')
  await compose('input', 'に', 'に')
  await compose('Enter')
  await expect(value(doc, 'state')).toBeFocused()
  expect(await doc.text()).toBe(DOC)
  await compose('compositionend', '日本', '日本')
  await text(doc, DOC.replace('state: open', 'state: 日本'))
})

// ── Others change the file ──

test('a change on the disk leaves the field that one types in', async ({ doc }) => {
  await doc.open(DOC)
  await value(doc, 'state').click()
  await doc.press('End')
  await doc.disk(DOC.replace('effort: 3', 'effort: 4').replace('state: open', 'first: 1\nstate: open'))
  await expect(value(doc, 'effort')).toHaveValue('4')
  await expect(value(doc, 'state')).toBeFocused()
  await doc.type('!')
  await text(doc, DOC.replace('effort: 3', 'effort: 4').replace('state: open', 'first: 1\nstate: open!'))
  // Its own value is another one now, and then the row is gone.
  await doc.disk(DOC.replace('state: open', 'state: closed'))
  await expect(value(doc, 'state')).toHaveValue('closed')
  await expect(value(doc, 'state')).toBeFocused()
  await doc.disk(DOC.replace('state: open\n', ''))
  await expect(row(doc, 'state')).toHaveCount(0)
  await expect(part(doc).locator(':focus')).toHaveCount(1)
})

test('a name that is being typed stays while others write', async ({ doc }) => {
  await doc.open(DOC)
  await nameOf(doc, 'state').click()
  await doc.press('End')
  await doc.type('ment')
  await doc.disk(DOC.replace('effort: 3', 'effort: 4'))
  await expect(value(doc, 'effort')).toHaveValue('4')
  await expect(row(doc, 'state').locator('[data-part=name]')).toHaveValue('statement')
  await doc.press('Enter')
  await text(doc, DOC.replace('effort: 3', 'effort: 4').replace('state:', 'statement:'))
})

// ── Another program writes at the same time ──

const WAS = '---\na: 2\nb: important\n---\nWords\n'
const lost = (doc, words) => expect(toast(doc)).toContainText(`what you typed is not in the file: “${words}”`)

test('a menu goes with the row that it was opened for', async ({ doc, page }) => {
  await doc.open(WAS)
  await iconOf(doc, 'a').click()
  await expect(page.getByRole('menu')).toBeVisible()
  // Of another row nothing changes for it.
  await doc.disk(WAS.replace('important', 'urgent'))
  await expect(page.getByRole('menu')).toBeVisible()
  await doc.disk('---\nb: urgent\n---\nWords\n')
  await expect(page.getByRole('menu')).toHaveCount(0)
  await iconOf(doc, 'b').click()
  await doc.disk('---\nb: later\n---\nWords\n')
  await expect(page.getByRole('menu')).toHaveCount(0)
  await text(doc, '---\nb: later\n---\nWords\n')
})

test('a press on a menu that is too late does nothing, and says so', async ({ doc, page }) => {
  await doc.open(WAS)
  for (const words of ['Text', 'List', 'Move down', 'Delete']) {
    await doc.disk(WAS)
    await iconOf(doc, 'a').click()
    // The press comes in the same moment as the text.
    await page.evaluate(([now, label]) => {
      const item = [...document.querySelectorAll('.md-pop button')].find((b) => b.title === label)
      globalThis.stand.disk(now)
      item.click()
    }, ['---\nb: important\nc: 1\n---\nWords\n', words])
    await expect(toast(doc)).toContainText('changed in the file meanwhile, so nothing was done')
    await text(doc, '---\nb: important\nc: 1\n---\nWords\n')
  }
})

test('a row that another one took the place of keeps nothing of what was typed', async ({ doc }) => {
  await doc.open(WAS)
  await nameOf(doc, 'a').click()
  await doc.press('End')
  await doc.type('lpha')
  const now = WAS.replace('a: 2', 'c: 2')
  await doc.disk(now)
  await lost(doc, 'alpha')
  await expect(nameOf(doc, 'c')).toHaveValue('c')
  // Whoever goes on typing types into nothing.
  await doc.type('bet')
  await text(doc, now)
  // The same for a value of a list, and a number that is none.
  await doc.disk('---\ntags: [x]\nn: 1\n---\nWords\n')
  await value(doc, 'tags').focus()
  await doc.type('half')
  await doc.disk('---\nn: 1\n---\nWords\n')
  await lost(doc, 'half')
  await value(doc, 'n').click()
  await doc.press('End')
  await doc.type('x')
  await doc.disk('---\nn: 5\n---\nWords\n')
  await lost(doc, '1x')
  await expect(value(doc, 'n')).toHaveValue('5')
  await doc.type('y')
  await doc.disk('Words\n')
  await lost(doc, '5y')
  await text(doc, 'Words\n')
})

test('a box, a day and a cross write nothing for a row that is gone', async ({ doc, page }) => {
  const from = '---\ndone: false\nday: 2026-12-29\ntags: [x, y]\nend: 1\n---\nWords\n'
  await doc.open(from)
  for (const [name, act] of [['day', 'day'], ['tags', 'cross']]) {
    await doc.disk(from)
    const gone = '---\nend: 1\n---\nWords\n'
    await page.evaluate(([n, how, now]) => {
      const row = document.querySelector(`.md-pr[aria-label=${n}]`)
      const el = row.querySelector(how === 'cross' ? '[data-part=cross]' : '[data-part=value]')
      globalThis.stand.disk(now)
      if (how === 'day') {
        // The browser's calendar is open still.
        el.value = '2027-01-01'
        el.dispatchEvent(new Event('input'))
      } else el.click()
    }, [name, act, gone])
    await expect(toast(doc)).toContainText(`“${name}” changed in the file meanwhile`)
    await text(doc, gone)
  }
  // Ticked by somebody else between the press and the click: nobody meant to take that back.
  await doc.disk(from)
  const box = await value(doc, 'done').boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await doc.disk(from.replace('false', 'true'))
  await page.mouse.up()
  await expect(toast(doc)).toContainText('so nothing was done')
  await expect(value(doc, 'done')).toBeChecked()
  await text(doc, from.replace('false', 'true'))
})

test('Escape puts back its own field alone, whoever wrote meanwhile', async ({ doc }) => {
  await doc.open(WAS)
  await value(doc, 'b').click()
  await doc.press('End')
  await doc.type('!')
  await value(doc, 'a').click()
  await doc.press('End')
  await doc.type('2')
  await doc.disk('---\na: 7\nb: important!\n---\nWords\n')
  await expect(value(doc, 'a')).toHaveValue('7')
  await doc.press('Escape')
  await text(doc, '---\na: 7\nb: important!\n---\nWords\n')
  // Another row changed: then it still puts back this one.
  await value(doc, 'a').click()
  await doc.press('End')
  await doc.type('0')
  await doc.disk('---\na: 70\nb: gone\n---\nWords\n')
  await doc.press('Escape')
  await text(doc, '---\na: 7\nb: gone\n---\nWords\n')
  await expect(value(doc, 'a')).toBeFocused()
})

test('a new property joins those that came while it got its name', async ({ doc, page }) => {
  const name = page.getByLabel('Name of the new property')
  await doc.open(`\n${BODY}`)
  await doc.at('\n')
  await doc.type('---')
  await doc.type('status')
  await doc.disk(`---\nexternal: keep\n---\n${BODY}`)
  await expect(row(doc, 'external')).toBeVisible()
  await expect(name).toHaveValue('status')
  await expect(name).toBeFocused()
  await doc.press('Enter')
  await text(doc, `---\nexternal: keep\nstatus:\n---\n${BODY}`)
  // Begun by the button, and what came cannot be read.
  await part(doc).getByRole('button', { name: 'Add property' }).click()
  await doc.type('effort')
  await doc.disk(`---\nexternal: [\n---\n${BODY}`)
  await lost(doc, 'effort')
  await expect(name).toHaveCount(0)
  await text(doc, `---\nexternal: [\n---\n${BODY}`)
})

test('dashes that somebody else wrote over take the name along, and say so', async ({ doc, page }) => {
  for (const now of [`Else\n${BODY}`, `---\nexternal: [\n---\n${BODY}`]) {
    await doc.open(`\n${BODY}`)
    await doc.at('\n')
    await doc.type('---')
    await doc.type('status')
    await doc.disk(now)
    await lost(doc, 'status')
    await expect(page.getByLabel('Name of the new property')).toHaveCount(0)
    await text(doc, now)
    if (now.startsWith('Else')) continue
    // Whoever goes on typing types into nothing.
    await doc.type('es')
    await text(doc, now)
  }
})

/** Something in the page, and in the same moment another text on the disk: no hand is so fast, and a test need not be. */
const between = (doc, now, find, act) => doc.page.evaluate(([to, sel, how]) => {
  const el = document.querySelector(sel)
  const fire = (type) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0 }))
  if (how === 'press') fire('pointerdown')
  if (how === 'leave') el.blur()
  globalThis.stand.disk(to)
  if (how === 'press') {
    fire('pointerup')
    el.click()
  }
}, [now, find, act])

test('what is begun on a value goes to no other one that came meanwhile', async ({ doc, page }) => {
  // The words are typed, and before they are looked at the list is none any more.
  await doc.open('---\ntags: [x]\nday: 2026-12-29\n---\nWords\n')
  await value(doc, 'tags').focus()
  await doc.type('pending')
  const none = '---\ntags: disabled\nday: 2026-12-29\n---\nWords\n'
  await between(doc, none, '.md-chips input', 'leave')
  await lost(doc, 'pending')
  await text(doc, none)
  // And while they are still typed.
  await doc.disk('---\ntags: [x]\nday: 2026-12-29\n---\nWords\n')
  await value(doc, 'tags').focus()
  await doc.type('waiting')
  await doc.disk(none)
  await lost(doc, 'waiting')
  // The calendar shows the old day.
  await value(doc, 'day').click({ position: { x: 14, y: 15 } })
  const now = none.replace('2026-12-29', '2027-01-15')
  await doc.disk(now)
  await value(doc, 'day').evaluate((el) => {
    el.value = '2026-12-30'
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await expect(toast(doc)).toContainText('“day” changed in the file meanwhile')
  await expect(value(doc, 'day')).toHaveValue('2027-01-15')
  await text(doc, now)
  // The two look the same, and one is a number.
  await doc.disk('---\ntags: [1, "1"]\n---\nWords\n')
  await expect(row(doc, 'tags').locator('.al-chip')).toHaveCount(2)
  await between(doc, '---\ntags: ["1", 1]\n---\nWords\n', '[data-part=cross]', 'press')
  await expect(toast(doc)).toContainText('“tags” changed in the file meanwhile, so nothing was done')
  await text(doc, '---\ntags: ["1", 1]\n---\nWords\n')
  await expect(page.locator('.md-dragging')).toHaveCount(0)
})

test('Undo in what was said goes away when its row is another one, and no step back changes one', async ({ doc }) => {
  await doc.open('---\na: 2026-12-29T11:30\nb: 1\n---\nWords\n')
  await menu(doc, 'a', 'Date')
  const undo = toast(doc).getByRole('button', { name: 'Undo' })
  await expect(undo).toBeVisible()
  // Another row is no reason.
  await doc.disk('---\na: 2026-12-29\nb: 2\n---\nWords\n')
  await expect(undo).toBeVisible()
  const now = '---\nc: 2026-12-29\nb: 2\n---\nWords\n'
  await doc.disk(now)
  await expect(undo).toHaveCount(0)
  await doc.at('Words')
  await doc.type('!')
  await doc.press('Mod+z')
  await text(doc, now)
  await doc.press('Mod+z')
  await expect(toast(doc)).toContainText('Not undone: the properties changed in the file meanwhile')
  await text(doc, now)
  await doc.press('Mod+z')
  await text(doc, now)
})

test('a row that goes elsewhere takes the keys along', async ({ doc }) => {
  await doc.open('---\na: 1\nb: 2\nc: 3\n---\nWords\n')
  await nameOf(doc, 'b').click()
  await doc.press('End')
  await doc.type('ig')
  await doc.disk('---\nb: 2\nc: 3\na: 1\n---\nWords\n')
  await doc.type('ger')
  await doc.press('Enter')
  await text(doc, '---\nbigger: 2\nc: 3\na: 1\n---\nWords\n')
})

test('a value that is being typed keeps its field, whatever is drawn anew around it', async ({ doc }) => {
  await doc.open('---\nkind:\nb: 1\n---\nWords\n')
  await value(doc, 'kind').click()
  await doc.type('1')
  await doc.disk('---\nkind: 1\nb: 2\n---\nWords\n')
  await doc.type('2')
  await text(doc, '---\nkind: 12\nb: 2\n---\nWords\n')
  await expect(value(doc, 'kind')).toBeFocused()
  await value(doc, 'b').focus()
  await expect(iconOf(doc, 'kind')).toHaveAccessibleName(/Number/)
})

test('a number that is none stays with its property when that gets another name', async ({ doc }) => {
  await doc.open('---\na: true\nb: 1\n---\nWords\n')
  await menu(doc, 'a', 'Number')
  await doc.type('w1')
  await nameOf(doc, 'a').click()
  await doc.press('End')
  await doc.type('x')
  await doc.press('Enter')
  await text(doc, '---\nax: true\nb: 1\n---\nWords\n')
  await expect(value(doc, 'ax')).toHaveValue('w1')
  // Escape is about the name first.
  await nameOf(doc, 'ax').click()
  await doc.press('End')
  await doc.type('y')
  await doc.press('Escape')
  await expect(nameOf(doc, 'ax')).toHaveValue('ax')
  await expect(value(doc, 'ax')).toHaveValue('w1')
  await doc.press('Escape')
  await lost(doc, 'w1')
  await expect(value(doc, 'ax')).toBeChecked()
  // The same where nothing was asked.
  await value(doc, 'b').click()
  await doc.press('End')
  await doc.type('w')
  await nameOf(doc, 'b').click()
  await doc.press('Escape')
  await lost(doc, '1w')
  await expect(value(doc, 'b')).toHaveValue('1')
})

test('a row that was put behind typed dashes does not come back without them', async ({ doc, page }) => {
  await doc.open(`\n${BODY}`)
  await doc.at('\n')
  await doc.type('---')
  await doc.type('status')
  await doc.press('Enter')
  await text(doc, `---\nstatus:\n---\n${BODY}`)
  await page.evaluate(() => /** @type {HTMLElement} */ (document.activeElement).blur())
  await doc.press('Mod+z')
  await doc.disk(BODY)
  await doc.press('Mod+Shift+z')
  await text(doc, BODY)
})

test('Escape takes back the step itself, so Undo goes on with the one before', async ({ doc }) => {
  await doc.open('---\na: 2\nb: 1\n---\nWords\n')
  await value(doc, 'b').click()
  await doc.press('End')
  await doc.type('1')
  await value(doc, 'a').click()
  await doc.press('End')
  await doc.type('2')
  await text(doc, '---\na: 22\nb: 11\n---\nWords\n')
  await doc.press('Escape')
  await text(doc, '---\na: 2\nb: 11\n---\nWords\n')
  await doc.press('Mod+z')
  await text(doc, '---\na: 2\nb: 1\n---\nWords\n')
})

test('an undone row and another mode say what was typed and is not in the file', async ({ doc, page }) => {
  await doc.open(WAS)
  await part(doc).getByRole('button', { name: 'Add property' }).click()
  await doc.type('status')
  await doc.press('Enter')
  await nameOf(doc, 'status').click()
  await doc.press('End')
  await doc.type('es')
  await doc.press('Mod+z')
  await lost(doc, 'statuses')
  await text(doc, WAS)
  await part(doc).getByRole('button', { name: 'Add property' }).click()
  await doc.type('external')
  await doc.disk(WAS.replace('b:', 'external: keep\nb:'))
  await expect(page.getByLabel('Name of the new property')).toHaveValue('external')
  await doc.press('Mod+e')
  await expect(toast(doc)).toContainText('There is already a “external” here, so what you typed is not in the file: “external”')
})

test('dashes that somebody else closed meanwhile are one block', async ({ doc, page }) => {
  await doc.open(`\n${BODY}`)
  await doc.at('\n')
  await doc.type('---')
  await doc.type('status')
  await doc.disk(`---\n---\n${BODY}`)
  await expect(page.getByLabel('Name of the new property')).toHaveValue('status')
  await doc.press('Enter')
  await text(doc, `---\nstatus:\n---\n${BODY}`)
  // The end goes out of sight while a name is typed.
  await part(doc).getByRole('button', { name: 'Add property' }).click()
  await doc.type('effort')
  const long = `---\n-id: keep\n${'# c\n'.repeat(3010)}---\nWords\n\n`
  await doc.disk(long)
  await doc.press('Enter')
  await expect(toast(doc)).toContainText('The properties here cannot be read')
  await expect(page.getByLabel('Name of the new property')).toHaveValue('effort')
  await doc.press('Mod+e')
  await lost(doc, 'effort')
  await text(doc, long)
  await doc.press('Mod+e')
  await doc.at('Words\n\n', { after: true })
  await doc.type('/prop')
  await expect(page.getByRole('listbox', { name: 'Add' })).toHaveText('Nothing by that name')
})

test('another mode writes what is typed, as leaving the field does', async ({ doc, page }) => {
  await doc.open(WAS)
  const more = part(doc).getByRole('button', { name: 'Add property' })
  await more.click()
  await doc.type('status')
  await doc.press('Mod+e')
  await text(doc, WAS.replace('\n---\nW', '\nstatus:\n---\nW'))
  await doc.press('Mod+e')
  expect(await rows(doc)).toEqual(['a', 'b', 'status'])
  await expect(page.getByLabel('Name of the new property')).toHaveCount(0)
  // Nothing is typed, or a name that is there: nothing comes of it.
  await more.click()
  await doc.type('b')
  await doc.press('Mod+e')
  await doc.press('Mod+e')
  expect(await rows(doc)).toEqual(['a', 'b', 'status'])
  await nameOf(doc, 'a').click()
  await doc.press('End')
  await doc.type('lpha')
  await doc.mode('Reading')
  await text(doc, WAS.replace('a:', 'alpha:').replace('\n---\nW', '\nstatus:\n---\nW'))
  await doc.mode('Live')
  await value(doc, 'alpha').click()
  await doc.type('x')
  await doc.press('Mod+e')
  await expect(toast(doc)).toContainText('is not a number. The file still has 2')
})

test('what would make another property say something else is not done', async ({ doc }) => {
  const from = '---\nfirst: &shared stable\nsecond: *shared\nthird: 1\n---\nWords\n'
  await doc.open(from)
  await menu(doc, 'first', 'Move down')
  await expect(toast(doc)).toContainText('“second” would not mean the same any more, so nothing was done')
  await menu(doc, 'first', 'Delete')
  await expect(toast(doc)).toContainText('so nothing was done')
  await text(doc, from)
  await menu(doc, 'third', 'Move up')
  await text(doc, '---\nfirst: &shared stable\nthird: 1\nsecond: *shared\n---\nWords\n')
})

test('a name has an end, and one that YAML reads as something else is in quotes', async ({ doc, page }) => {
  await doc.open('---\ntrue: keep\nflag: 1\n---\nWords\n')
  await nameOf(doc, 'flag').fill('True')
  await doc.press('Enter')
  await text(doc, '---\ntrue: keep\n"True": 1\n---\nWords\n')
  const long = 'n'.repeat(201)
  await nameOf(doc, 'True').fill(long)
  await doc.press('Enter')
  await expect(toast(doc)).toContainText('A name has 200 letters at most')
  await doc.press('Escape')
  await expect(nameOf(doc, 'True')).toHaveValue('True')
  await part(doc).getByRole('button', { name: 'Add property' }).click()
  await page.getByLabel('Name of the new property').fill(long)
  await doc.press('Enter')
  await expect(toast(doc)).toContainText('A name has 200 letters at most')
  await text(doc, '---\ntrue: keep\n"True": 1\n---\nWords\n')
})

test('there is never a second block above the one that is there', async ({ doc, page }) => {
  // The first row goes, and an empty line is the first one now.
  await doc.open('---\na: 1\n\nb: 2\n---\nWords\n\n')
  await menu(doc, 'a', 'Delete')
  await text(doc, '---\n\nb: 2\n---\nWords\n\n')
  expect(await rows(doc)).toEqual(['b'])
  const add = page.getByRole('listbox', { name: 'Add' })
  const long = Array.from({ length: 3100 }, (_, n) => `k${n}: 1`).join('\n')
  // Of the last one nobody can say whether it is a rule.
  for (const top of ['---\n\nb: [2\n---\n', `---\n${long}\n---\n`, '---\n\nSome words\n\n---\n\n']) {
    await doc.open(`${top}Words\n\n`)
    await doc.at('Words\n\n', { after: true })
    await doc.type('/prop')
    await expect(add).toHaveText('Nothing by that name')
    await doc.press('Escape')
  }
})

test('several lines that are pasted become one, and no word of them is lost', async ({ doc }) => {
  await doc.open('---\na: x\ntags: [y]\n---\nWords\n')
  await value(doc, 'a').click()
  await doc.press('End')
  await value(doc, 'a').evaluate((el) => {
    el.setRangeText(' first  \n\n   second\nthird', 1, 1, 'end')
    el.dispatchEvent(new InputEvent('input', { inputType: 'insertFromPaste' }))
  })
  await text(doc, '---\na: x first second third\ntags: [y]\n---\nWords\n')
  await doc.type('!')
  await text(doc, '---\na: x first second third!\ntags: [y]\n---\nWords\n')
})

test('an address opens as it is written', async ({ doc }) => {
  await doc.open('---\na: https://example.test/?a=1&amp;b=2\n---\nWords\n')
  await row(doc, 'a').getByRole('link').click()
  expect(await doc.calls('openLink')).toEqual([['https://example.test/?a=1&amp;b=2', { split: false }]])
})

// ── What cannot be read ──

test('what is more than a field holds is shown as it is written, and goes to Source', async ({ doc, page }) => {
  const from = `---\na: 1\nrelease:\n  version: 2.4\n  steps:\n    - staging\nb: |\n  two\n  lines\n---\n${BODY}`
  await doc.open(from)
  await expect(value(doc, 'release')).toHaveText('version: 2.4\nsteps:\n  - staging', { useInnerText: true })
  await iconOf(doc, 'release').click()
  await expect(page.getByRole('menu').getByRole('menuitem')).toHaveText(['Edit in Source', 'Move up⌥↑', 'Move down⌥↓', 'Delete']
    .map((w) => new RegExp(`^${w.replace(/⌥(.)/, '(⌥|Alt\\+)$1')}$`)))
  await pick(doc, 'Edit in Source')
  await expect(page.getByRole('button', { name: 'Source', exact: true })).toHaveAttribute('aria-pressed', 'true')
  expect(await doc.caret()).toEqual([from.indexOf('release'), from.indexOf('\nb: |')])
  await doc.mode('Live')
  await value(doc, 'a').click()
  await doc.press('Mod+a')
  await doc.type('5')
  await text(doc, from.replace('a: 1', 'a: 5'))
})

test('YAML that is broken is told of, and repaired as text', async ({ doc, page }) => {
  const from = `---\nstatus: open\ntags: [a, b\n---\n${BODY}`
  await doc.open(from)
  await expect(part(doc).getByRole('status')).toContainText('These properties cannot be read')
  await expect(part(doc).getByRole('status')).toContainText('Line 3: a bracket [ is opened and not closed.')
  const yaml = page.getByLabel('Properties, as written')
  await expect(yaml).toHaveValue('status: open\ntags: [a, b')
  await yaml.click()
  await doc.press('Mod+End', 'End')
  await doc.type(']')
  await text(doc, from.replace('a, b', 'a, b]'))
  await expect(part(doc).getByRole('status')).toContainText('They can be read again')
  await expect(yaml).toBeFocused()
  await doc.press('Escape')
  await expect(doc.body).toBeFocused()
  await expect.poll(() => rows(doc)).toEqual(['status', 'tags'])
  await doc.mode('Reading')
  await doc.disk(from)
  await expect(page.getByLabel('Properties, as written')).toHaveJSProperty('readOnly', true)
})

// ── Folding ──

test('one press folds them, for this file and those that open later', async ({ doc, page }) => {
  await doc.open(DOC)
  const head = part(doc).getByRole('button', { name: 'Properties', exact: true })
  await expect(head).toHaveAttribute('aria-expanded', 'true')
  await head.click()
  await expect(part(doc).getByRole('button', { name: '7 properties' })).toHaveAttribute('aria-expanded', 'false')
  await expect(row(doc, 'state')).toHaveCount(0)
  expect(await doc.calls('post')).toEqual([[{ folded: true }]])
  expect((await doc.calls('keep')).at(-1)).toEqual([{ shut: true }])
  // The caret goes past them, and up it goes to the head.
  await doc.at('# Title')
  await doc.press('ArrowUp')
  await expect(part(doc).getByRole('button')).toBeFocused()
  await doc.press('Enter')
  expect(await doc.calls('post')).toEqual([[{ folded: true }], [{ folded: false }]])
  await expect(row(doc, 'state')).toBeVisible()
  await page.keyboard.press('ArrowDown')
  await expect(nameOf(doc, 'status')).toBeFocused()
})

test('a file opens folded when they were folded, and never first unfolded', async ({ doc, page }) => {
  // What is drawn from the first moment on.
  await page.addInitScript(() => {
    globalThis.seen = []
    new MutationObserver(() => {
      const head = document.querySelector('.md-props-head button')
      if (head) globalThis.seen.push(head.getAttribute('aria-expanded'))
    }).observe(document, { subtree: true, childList: true, attributes: true })
  })
  await doc.open(DOC, { folded: true, slowBackend: 150 })
  await expect(part(doc).getByRole('button', { name: '7 properties' })).toBeVisible()
  expect(await page.evaluate(() => globalThis.seen.includes('true'))).toBe(false)
  // What opens them for this file alone is no wish for the others.
  await doc.at('here.', { after: true })
  await doc.press('Enter')
  await doc.type('/prop')
  await doc.press('Enter')
  await expect(page.getByLabel('Name of the new property')).toBeFocused()
  await doc.press('Escape')
  await expect(row(doc, 'state')).toBeVisible()
  expect(await doc.calls('post')).toEqual([])
})

const POOR = [['is slow', { folded: true, slowBackend: 3000 }], ['fails', { folded: true, refuses: { request: 'unavailable' } }]]
for (const [how, given] of POOR) {
  test(`a backend that ${how} keeps no file from opening`, async ({ doc }) => {
    const from = Date.now()
    await doc.open(DOC, given)
    await expect(row(doc, 'state')).toBeVisible()
    expect(Date.now() - from).toBeLessThan(2900)
    await doc.page.waitForTimeout(how === 'is slow' ? 3200 : 100)
    await expect(row(doc, 'state')).toBeVisible()
  })
}

test('folded in another file while this one opens, they open folded', async ({ doc, page }) => {
  await doc.open(DOC, { folded: false, slowText: true })
  await page.waitForFunction(() => globalThis.stand?.calls.some((c) => c.call === 'request'))
  await page.evaluate(async () => {
    await new Promise((done) => setTimeout(done, 50))
    globalThis.given.folded = true
    globalThis.stand.come()
    await globalThis.stand.ready()
  })
  await expect(part(doc).getByRole('button', { name: '7 properties' })).toBeVisible()
})

test('a file without properties waits for nothing', async ({ doc }) => {
  await doc.open(BODY, { folded: true, slowBackend: 5000 })
  await expect(part(doc)).toHaveCount(0)
  expect(await doc.calls('keep')).toEqual([])
})

test('a page that comes anew shows them as this one did', async ({ doc }) => {
  await doc.open(DOC, { folded: true, kept: { shut: false } })
  await expect(row(doc, 'state')).toBeVisible()
})

// ── Find and notes ──

test('the find bar gets into them, and shows where', async ({ doc, page }) => {
  await doc.open(DOC, { folded: true })
  await doc.at('# Title')
  await doc.press('Mod+f')
  await doc.type('delivery')
  await doc.press('Enter')
  await expect(row(doc, 'tags').locator('.md-found-here')).toBeVisible()
  await doc.press('Escape')
  await expect(value(doc, 'tags')).toBeFocused()
  await expect(part(doc).locator('.md-found')).toHaveCount(0)
  expect(await doc.calls('post')).toEqual([])
  await value(doc, 'state').click()
  await doc.press('Mod+f')
  await expect(page.locator('.cm-panels-top')).toBeVisible()
})

test('Replace all changes words in them, and never what they are made of', async ({ doc, page }) => {
  await doc.open(DOC)
  const replaceAll = async (from, to) => {
    await doc.at('# Title')
    await doc.press('Mod+f')
    await page.getByRole('textbox', { name: 'Find' }).fill(from)
    await page.getByRole('textbox', { name: 'Replace with' }).fill(to)
    await page.getByRole('button', { name: 'Replace all' }).click()
    await doc.press('Escape')
  }
  await replaceAll('e', 'E')
  await text(doc, DOC.replaceAll('e', 'E').replaceAll('E', 'e').replaceAll('e', 'E'))
  await doc.press('Mod+z')
  await text(doc, DOC)
  await replaceAll('-', '*')
  await text(doc, DOC)
})

test('a note on a value marks its field, and what is selected there can have one', async ({ doc }) => {
  await doc.open(DOC, { folded: true })
  const line = DOC.slice(0, DOC.indexOf('state:')).split('\n').length
  const note = { id: 1, number: 1, line, column: 7, endLine: line, endColumn: 11, quote: 'open' }
  await doc.notes([note])
  await doc.reveal(1)
  await expect(value(doc, 'state')).toHaveClass(/al-note/)
  await value(doc, 'effort').click()
  await doc.press('Mod+a')
  await expect.poll(async () => (await doc.calls('selected')).at(-1)?.[0]?.quote).toBe('3')
})

test('a note goes along with the row that it is on, and back with an undo', async ({ doc }) => {
  await doc.open(DOC)
  const line = DOC.slice(0, DOC.indexOf('state:')).split('\n').length
  await doc.notes([{ id: 1, number: 1, line, column: 7, endLine: line, endColumn: 11, quote: 'open' }])
  const at = async () => (await doc.calls('moved')).at(-1)?.[0]?.map(({ line: l, column, gone }) => (gone ? 'gone' : `${l}:${column}`))
  await value(doc, 'state').click()
  await doc.press('Alt+ArrowUp')
  await expect.poll(at).toEqual([`${line - 1}:7`])
  await expect(value(doc, 'state')).toHaveClass(/al-note/)
  await doc.press('Mod+z')
  await expect.poll(at).toEqual([`${line}:7`])
})

// ── All of it ──

test('CRLF stays, whatever is done', async ({ doc }) => {
  const crlf = (s) => s.replaceAll('\n', '\r\n')
  await doc.open(crlf(DOC))
  await value(doc, 'state').click()
  await doc.press('End')
  await doc.type('!')
  await value(doc, 'tags').focus()
  await doc.type('q')
  await doc.press('Enter', 'Alt+ArrowUp')
  await part(doc).getByRole('button', { name: 'Add property' }).click()
  await doc.type('kind')
  await doc.press('Enter')
  const now = DOC.replace('state: open\ntags:\n  - webhooks\n  - delivery\n', 'tags:\n  - webhooks\n  - delivery\n  - q\nstate: open!\n')
    .replace('HARB-214\n', 'HARB-214\nkind:\n')
  await expect.poll(() => doc.edited()).toBe(crlf(now))
})

test('500 rows are drawn, and a key in one is quick', async ({ doc, page }) => {
  const many = `---\n${Array.from({ length: 500 }, (_, n) => `key${n}: some value ${n}`).join('\n')}\n---\n${BODY}`
  await doc.open(many)
  await expect(part(doc).locator('.md-pr')).toHaveCount(500)
  await value(doc, 'key250').click()
  const times = await page.evaluate(async () => {
    const v = await globalThis.stand.view()
    const el = document.activeElement
    const all = []
    for (let n = 0; n < 20; n++) {
      const from = performance.now()
      el.value += 'x'
      el.dispatchEvent(new InputEvent('input', { data: 'x', inputType: 'insertText', bubbles: true }))
      v.measure()
      void v.contentDOM.offsetHeight
      all.push(performance.now() - from)
      await new Promise((r) => setTimeout(r))
    }
    return all
  })
  // The quickest counts: other programs make some of them slow, and hardly all.
  expect(Math.min(...times)).toBeLessThan(16)
  await text(doc, many.replace('some value 250', `some value 250${'x'.repeat(20)}`))
})
