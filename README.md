# Markdown for agentloft

A plugin for [agentloft](https://github.com/BronOS/agentloft): a `.md` file opens as a document that you read and type in at once. The file
stays plain Markdown, and only what you type changes in it.

![A document with a note, boxes, a table with an open cell and code](screenshot.png)

It needs agentloft 0.12.0 or newer. Install it in Settings › Plugins from a git tag: the address
`https://github.com/BronOS/agentloft-markdown` and the tag `v1.0.0`. Or in a shell:

```sh
aloft plugin install https://github.com/BronOS/agentloft-markdown v1.0.0
```

## What it does

- **Three modes**, with a switch at the top right. **Live**: the document is drawn, and its marks show where the caret is. **Source**: the
  Markdown itself, with line numbers. **Reading**: nothing can be typed, only boxes ticked. A very large file opens in Source and says why.
- **Drawn:** headings, lists, boxes to click, quotes, notes (`> [!NOTE]`), code with colours and Copy, links, pictures and tables. A
  part under a heading folds away, and the outline goes to a heading.
- **Properties** (the YAML between two `---` lines at the very top) are rows: a name with the icon of its type, and a field for its value.
  Text, number, checkbox, date, date and time, link, list and tags; the type is read from how the value is written, and nothing is kept
  anywhere but in the file. The icon has a menu with the types, and drags the row. "Add property" shows while the pointer or the keys are
  there. What is more than a field holds (nested values, comments, several lines) is shown as it is written and stays so. Folded once, they
  are folded in the next file too.
- **Tables** are edited cell by cell. Drag a row or a column by its handle, or use its menu to insert, move, delete, align or line up.
  `+` adds one. A header row (`| Name | Work |`) and Enter makes a table.
- **`/` on an empty line** opens a menu: properties, table, lists, headings, code, quote, callout, picture, rule.
- **Pairs:** a bracket, a quote or a backtick that you type closes by itself, or goes around what is selected; three backticks make a
  block of code.
- **Links** open with a click: a file in agentloft, a web address in its Browser, `#heading` scrolls. A link to a file that is not there
  looks different, and a click offers to make it.
- **Pasting:** cells from a sheet or a page become a table, an address over selected words becomes a link, and a picture that is pasted or
  dropped is saved in `images/` beside the file.
- **Notes for an agent:** open the file in an overlay, select words or a cell, and press Add note.

## Keys

On another system than a Mac, Ctrl stands for ⌘ and Alt for ⌥.

| Key | Does |
|---|---|
| ⌘E | to Source and back |
| ⌘B, ⌘I, ⌘K | bold, italic, link |
| ⌘F | find |
| ⌘⇧V | paste as plain text |
| ⌥F10 | to the bar over selected words |
| Tab, Shift+Tab | the next or the previous cell (Tab in the last one adds a row); a list item in or out |
| Enter, Shift+Enter in a cell | the cell below; a new line in the cell |
| ⌥↑, ⌥↓ in a cell | move the row |
| ⌘/ in a cell | to the table's handles |
| ⌥↑, ⌥↓ in a property | move it |
| Enter in a property | the next one; after the last one, a new one |
| Esc in a property | what was there before; once more: to the text |
| F2 on a link in the properties | change its address |
| ⌘Enter | in a cell: to the line below the table (with Shift, above); in Live on a box: tick it |
| ⌥Enter, ⌘⌥Enter | open the link at the caret; in a split (⌘-click does that too) |
| ⌘⌥[, ⌘⌥] (elsewhere Ctrl+Shift+[, ]) | fold, unfold |

## What it does not do

- Mermaid diagrams come later.
- HTML and footnotes are shown as written.
- A link to a heading in another file opens that file at the top.
- It asks nothing from the web: a picture from there is a box with its address.

## Tests

They need a checkout of agentloft with its tools (`pnpm install`, `scripts/fetch-deno`), at `../agentloft` or where `AGENTLOFT` says.

```sh
node scripts/test.mjs           # node, lint and types
node scripts/test.mjs page      # the page by itself, in Chromium and WebKit
node scripts/test.mjs bytes     # every .md file of agentloft: not a byte of it changes
node scripts/test.mjs e2e       # in Chromium and WebKit, against a test daemon of that checkout
node scripts/test.mjs pictures  # draws card.png and takes screenshot.png again
```

For `page`, `bytes`, `e2e` and `pictures` build there first: `pnpm -C client build`, then
`cargo build -p agentloft-daemon -p aloft -p stand-in-agent`. From an agentloft tab: `env -u AGENTLOFT_TOKEN`.

## Licence

MIT, see [LICENSE](LICENSE).
