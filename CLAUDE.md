# Markdown, a plugin for agentloft

`bronos.markdown`: a `.md` file opens as a document that is read and typed in at once, one file at a time, in three modes: Live, Source,
Reading. In the agentloft checkout (`../agentloft`): `docs/design/023-markdown/design.md` is the design, `docs/ux/screens/markdown.html`
the approved mock-up (what it shows is what is built), `docs/plugins/guide.md` the plugin API. Change nothing there from here. The plan is
in `docs/plans/completed/`. It needs agentloft 0.12.0.

## Layout

- `view/`: the page, all of the plugin. `doc.html`, `doc.css` and `doc.js` put it together: the SDK's editor with our extensions.
  `modes.js` has the modes: one compartment with the extensions of each. What draws asks whether the text can be typed in
  (`editable`, `readOnly`), and not for the mode. How a mode looks is in `doc.css`, by `data-mode` on the editor.
- `view/standard.js`: the one thing that the SDK's parser reads another way than CommonMark: a list that begins right below another's words
  with a number other than 1 (`test/standard.test.mjs`, whose answers are GitHub's). The standard alone says what is drawn: bullets with
  too few spaces below a number are a list of their own.
- `view/held.js`: a place that is kept while the document changes, for the outline, a link's menu and folded parts. `near.js` is the same
  for a picture that is being saved, with a place near by when its own is gone.
- `view/live/`: what is drawn in Live and Reading. `draw.js` is the editor's plugin: what is on the screen, where marks show, the mouse
  held, ticking. `lines.js` reads a line (heading, list, box, quote, rule) and hangs its marks beside the words; `marks.js` has the pieces
  inside a line. Hidden marks stay in the page (`md-off`, `md-hang`), so that the words neither move nor part; `edges.js` keeps the caret
  and what is deleted out of the marks at the edge of a line. `blocks.js` has code and callouts, `headings.js`
  the document's headings and what is folded, `still.js` keeps the caret's line in place when the parser comes to the text around it.
  `placed.js` knows whether anybody placed the caret yet: until then no marks show at the start of the file.
  `refs.js` finds the address of a link or a picture, also one that stands on a line of its own (`[id]: address`).
- `view/tables/`: `found.js` knows every table of the text and draws it in place of its lines, `drawn.js` is what one sees of it, `cells.js`
  the one cell that is typed in, with an editor of its own. `handles.js` has what lies around a table: the handles to drag and with a menu,
  and the `+`. `made.js` knows the first cell of a table that Enter just made. All of it goes through `edit` in `cells.js`: one change,
  one step to undo, and the caret in the cell where one goes on.
- `view/tables/edits.js`: a table read out of the text, and its edits as plain functions: changes out, no page. An outer pipe is added only
  where the row would be no row without it. `test/edits.test.mjs` tries thousands of random tables; after a change there run it once with
  many more (`seed <= 200000`, half a minute).
- `view/properties/`: the properties at the top, one block in place of their lines. `yaml.js` reads the rows and writes a value, a name or a
  row, as plain functions: changes out, no page. What it is not sure of is `raw` (shown as it is written, never rewritten) or `broken` (the
  notice and the text). `state.js` is what the editor knows of them, `part.js` what one sees, with `row.js` (a row), `fields.js` (a field of
  each type), `choose.js` (the icon's menu), `drag.js`, `new.js` (a row that has no name yet), `broken.js` and `keys.js`. `drawn.js` hangs
  it into the editor and keeps typing beside it from breaking it, `check.js` says whether an act leaves the other properties alone,
  `steps.js` whether Undo does, `draft.js` is the `---` that somebody just typed, `say.js` has what is told, and `fold.js` whether they
  open folded.
- `view/links.js`: what an address means, `follow.js`: a click or a key opens it, `there.js`: which files on the screen are there,
  `pictures.js`: pictures, loaded and given back.
- `view/notes.js`: where the person's notes for an agent are (the SDK's editor has them, and marks them in the text). The cells of a table
  and a folded part show them themselves. `carry.js` keeps them on their words when a row or a column moves. `view/tables/picked.js`: what
  the mouse selects in a table that nobody types in, for a note on it.
- `view/format.js`: bold, italic, struck, code and links on what is selected, as plain functions, and `press`, which does it in an editor
  (`bar.js`: the bar, `keys.js`: the keys, both for the text and for cells). `lists.js`: items in and out, where a list ends, and
  where a bullet goes that is typed below a number.
  `insert.js`: the menu of `/`.
- `view/pairs.js`: brackets, quotes and backticks that close by themselves, and the fence below three backticks, over CodeMirror's
  `closeBrackets` (`test/page/pairs.mjs`).
- `view/source.js`: the little that Source draws. `brackets.js`: boxes around matching brackets, only in code.
- `view/paste.js`: what is pasted: cells of a sheet or a page as a table, an address over words as a link, only text into a cell.
  `saving.js`: pictures that are pasted or dropped, saved by agentloft first and linked then.
- `view/outline.js`: the outline, a menu of the headings. `menu.js` has the keys of a menu, and the small one beside a word.
- `view/big.js`: which text opens in Source by itself, since Live would be slow with it. `doc.js` says why above the text, with a button.
- `backend/main.ts`: remembers for all files whether the person folded the properties, and nothing else.
- `test/*.test.mjs`: plain functions, in Node (`testkit/node.mjs` lets a module of `view/` that imports the SDK's editor run there, and
  `stateOf` gives a parsed document). `test/page/`: the page by itself. `test/bytes/`: the "no byte changes" run.
- `testkit/page/`: the bare page. `test.mjs` gives a test `doc` (open a text, type, press, switch the mode, ask what was handed over),
  `view.js` stands in for the window's side of `view.file`, `hands.js` is who presses and types by a dice
  (`random.mjs`). The editor, the stylesheet and the frame's CSP are agentloft's.
- `e2e/`: a real window on a test daemon with throwaway data. `markdown.ts` starts it: `Loft.start()`, then `project(page, files)`.
  `e2e/pictures/` draws `card.png` (from `card.svg`) and takes `screenshot.png`.

## Commands

The tests take their tools from the agentloft checkout: `../agentloft`, or the folder that `AGENTLOFT` names, with its client and debug
daemon built.

- `node scripts/test.mjs`: plain functions, lint, types.
- `node scripts/test.mjs page [file] [chromium|webkit] [-g "words"]`: both engines at once when none is named.
- `node scripts/test.mjs bytes [chromium|webkit]`: about a minute for both. After any change of what is drawn.
- `node scripts/test.mjs e2e [file] [chromium|webkit] [-g "words"]`: only for what core alone can answer (saving, keys, links, pictures,
  notes).
- `node scripts/test.mjs pictures`: after the look changed; look at both pictures before a commit.

## Rules

- **The editor's text is always the file.** Drawing is decorations only; an edit is a change of the document, as small as it can be.
- **How much to test** (the owner's rule): while working, only the tests of the code you changed; before the commit, the page tests of the
  changed behaviour once in each engine that matters; after a small correction, only what failed or what it touches. All suites once, at
  the end of a big piece of work.
- **A block is as high with the caret in it as without.** It is a box out of its lines' own boxes, never a piece in place of them; its
  fences are always there, with room for them in Live and thinner in Reading, and only their characters come and go
  (`test/page/blocks.mjs`).
- **An act in the properties changes the bytes of its own value, name or row**, and one step takes it back. `test/properties.test.mjs` does
  random acts on random rows, and each line that the act is not about has to be the same, line end included. A text that YAML would read as
  another type is written in quotes. The fields' text is never the truth: each is drawn anew from the document after every change, but for
  the one that is typed in, and what does not fit there (a number that is none) stays out of the file and is told of.
- **Other programs write to the file at any moment, also between a press and its click.** So an act begins with what the person saw
  (`RowView.seen`, or `Part.begunOf` for a press, a key or a word that began earlier), and `Part.edit`, the one way to a row, takes nothing
  else and writes only when the row is that one still. `check.js` refuses what would make another property say something else.
- **What was typed is in the file, in a field, or said** (`lose` in `say.js`): no other way to drop it.
- Undo and Redo go by places in the text, wherever those are by now. `steps.js` remembers the rows of each step, and `modes.js` passes over
  one that would change anything else.
- `test/page/random.mjs` does all of that at once, by a dice: run a long one (`RANDOM_RUNS=1000`) after a change of these.
- There is one block. What may be one and is not drawn (`hidesProperties` in `view/live/lines.js`) gets no other above it.
- The block of the properties is one element for as long as they are there: were it drawn anew, the field would lose the keys. A selection
  in a field is the document's too, so that undo, find and a note know the place.
- What the backend remembers never keeps a file from opening: `fold.js` waits a short while for it, only in a file with properties, and what
  is drawn then stays. The number is measured, and stands there. Only the fold button changes it.
- A cell's change goes into the document first, and the cell takes it only when the document did: undo, the guard of a text that is only
  read and a change on disk are the document's alone. Which cell is open says the document's selection. The open cell's element is never
  moved on the page while the table changes around it, or Safari loses the caret. Whatever is typed, the table keeps its shape and its
  other cells (`test/page/cells.mjs`, a random test among them).
- Whatever the person changes beside a table, the table stays as it is: `kept` in `view/tables/found.js` looks at what the change leaves,
  and no list of keys does (`test/page/rules.mjs`). A deletion spares the lines between them, and anything else gets an empty line there.
  What the find bar replaces in a table is written as its cells have it (`replaced`, `test/found.test.mjs`).
  What is selected in a drawn table is one cell's or all of the table, so that one sees it (`heldIn`).
  An arrow never changes the file: a line beside a table at the file's edge is made by ⌘Enter or a click there.
- A key costs no more in a file of 10,000 lines than in a short one (`test/page/budget.mjs`): what runs with each key looks at the screen,
  not at the whole tree. The tables are all known, so `found.js` looks at the blocks beside the change, and only shifts the others; it goes
  through all of the tree when the parser comes further, and while somebody writes a table as text (`test/found.test.mjs`).
- **A place that is kept goes along with every change, and is asked again right before it is used.** Other programs write to the file while
  a menu is open, a cell is typed in or a picture is saved. A row of a table is known by all of its cells and by its neighbours, never by
  its place (`cellAfter`). When what stood there is gone, the thing closes or does nothing; only a picture that is saved already goes to a
  place near by, and never into a word, code, an address or a cell that is another one's. What an undo has to know goes into the history
  (`invertedEffects` in `carry.js`), which maps it along.
- A text over 5,000,000 letters or with a table of more than 5,000 cells opens in Source (`test/page/big.mjs`). Both limits are measured,
  the numbers are in `view/big.js`: measure again before you change one. That choice is never kept, and what the person chose for the file
  before comes first.
- Everybody's page (`test/page/access.mjs`, on one document that has everything): words stand out 4.5 to 1 and signs 3 to 1 in each theme,
  so on a tint the accent is `--on-soft`; what a background or a shadow says has an outline in `forced-colors`; nothing is cut off at 320
  pixels; each control has a name, a ring and `tabindex`, without which Safari passes buttons by; Escape and then Tab leaves the text.
- A button that asks agentloft for something (Copy, a link) must let the press bring the keys into the page when they are elsewhere: a click
  without them does not count as one, and agentloft asks the person first.
- A document may come from anybody. `meaningOf` in `view/links.js` alone decides what an address means, and its table is
  `test/links.test.mjs`: what it does not know is no link and stays as it is written. Words of a document reach the page only as text, and
  nothing in the page asks the web: a picture from there is a box (`test/page/pictures.mjs`).
- What is on the clipboard may come from anybody too: its HTML is read by `DOMParser` alone, never put into the page, and only words
  leave it (`test/page/paste.mjs`). What is not plainly a table of cells goes in as plain text (text with tabs always, since it may be
  code), and ⌘⇧V always does.
- A picture is in the text only once it is saved, at the place where it was pasted, wherever that is by then, along with its row or column
  and behind those that were pasted there before it. An undo before that takes it back, after all that was done since. In a test on a real
  window nobody looks into it before agentloft's question is there: WebKit counts that as an act of the person's.
- A mark or a list is changed only in a way that the parser reads as it was meant (`does` in `view/format.js`): random texts and lists in
  `test/keys.test.mjs` try it.
- `view.file.openLink` is called right in the handler of the person's act, once an act. A link's title is its real address.
- Reading changes nothing but a box that the person ticks: one named exception (`ticked`) in the guard of `modes.js`. A read-only file never
  changes.
- What a note says never comes to this page, only where it is. A note goes along with its row or column any way, and back with an undo: the
  SDK's editor would lose it or put it on the same words elsewhere, so `view/carry.js` puts it where its cell went. One over several cells
  of a column that moves is left to the SDK, since its words are not beside each other any more (`test/page/notes.mjs`).
- Plain JavaScript, its types checked from JSDoc. No build step, no dependency, no code of others, and no extensions by other plugins.
- `/sdk/1/editor.js` is imported as a namespace, never by a name: a name that an older agentloft lacks stops the page before it can say
  so.
- A rule of `doc.css` for the editor begins with `#text >` and goes child by child: CodeMirror's styles come later, and a table's cell has
  an editor of its own.
- The page has no storage, reaches no web and runs no inline script. What it keeps for its next page goes through `view.file.keep`, 1 KiB
  at most.
- No trace or video pictures in WebKit on a Mac: they end the login session.
- No private data here: no names, addresses or paths of a person's computer; every text in a test is made up.
