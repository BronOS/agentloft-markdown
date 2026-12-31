# What core's part changes in the plugin's plan

From the last review of core's branch (2026-12-30). To be worked into 20261230-markdown.md before the plugin is built.

## For the plugin's plan (not findings of this branch)

Task 1
- Import the editor as a namespace (`import * as sdk`): a named import of `notesIn` stops the page from loading in an older agentloft, so
  "told so in words" would never show. Ask `typeof view.file.picture === 'function'` before `createEditor`.
- `lineNumbers: false` is fixed at creation. Source needs CodeMirror's `view.lineNumbers()` and `highlightActiveLineGutter()` in the plugin's own Compartment.
- `kept` is for one window, one pane and one file. A mode is not kept over a reload of the window, and a link followed without `split` may
  reuse a preview tab, where the next document starts in Live.

Task 4
- `openLink` takes a path on the disk: take `#heading` off first, then decode `%20`. The page that opens is not told of the heading, so a link to
  `other.md#part` opens at the top (or at `line`); only a heading in the same file scrolls.
- A folder is no file: `hasFiles` says false for `[docs](docs/)` and `openLink` ends in "is not there". Decide how such a link looks, and do not offer to make it.
- `makes` is not told to the page: "not there" is `notFound` whether a file can be made or not. The menu's "Make the file" calls `openLink`; core then asks,
  or says in a toast that nothing opened. The file is made empty, without the mock-up's `# title`.
- Its own page gets `.md` and `.markdown` only, and never a file under `.claude`, `.codex`, `.vscode` and the like: those open in the next opener.
- Call `openLink` in the click's own handler, once a click. In doubt core asks, mostly in Safari: handle `cancelled` and `limited` quietly.
- Mail by `openUrl` has the address alone: subject and text are lost, and an address with `%`, or more than one, is `badParams`.
- `hasFiles`: at most 200 paths a call, 10 calls at once, then 2 a second. Ask for all links on the screen together.
- `picture`: 6 at once in a window, 5 of a page; "no picture" and "over 20 MiB" are `notFound` too.

Task 8
- `notesIn` gives places only. In a cell the plugin draws the mark itself, and `shown` is there for about 0.9 s: scroll and unfold on it.
- Core's Notes button goes by the document's selection and the line block. For a drawn table that block is the whole table, so the cell's
  selection must be mirrored into the document (the trial does), and the button stands at the table's edge, not at the cell.
- The number of a note inside a folded part is not beside the fold's line: only a block drawn in place of lines gathers its notes' numbers.

Task 9
- The handler of `onBold` must return exactly `true`, and look at the cell's editor as well as the document's. In Reading return `false`.
- `onBold` is called only where the app has ⌘B (the ⌘ scheme) and the file can be changed. Bind `Mod-b` in the text and in cells too.

Task 10
- A dropped picture, the menu's Paste and the second picture of one paste are asked about first. After a no the page's pictures are refused
  until the person pastes one. A read-only file is `readOnly`; a file in an allowed folder outside the project is refused.
- SVG is not saved. The path that comes back may have spaces, `(2)`, `#` or `?`: `encodeURI`, as in the guide's sample, leaves `#` and `?`, which task 4
  would then read as a heading. Encode each part of the path with `encodeURIComponent`, and parentheses as well.
