# Try-out

One sitting, in this order, in a project with the sample files: `plan.md`, `cells.html`, `door.png`, `notes/`, `pictures/`. On another system
than a Mac, Ctrl stands for ⌘ and Alt for ⌥.

1. Click `plan.md` in the tree and scroll through it. It is a document: properties, boxes, a note, a picture, tables. The wide table goes
   sideways by itself.
2. Click into “What to do”, then “dry”, then “EPDM”. The marks (`##`, `**`, a backtick) come only where the caret is; the `##` hangs in the
   margin, and the heading does not move.
3. Click the box of “Order the wood”. It is ticked and struck out, and “Saved” stands beside the file's name.
4. After “That is all for now.” press Enter twice and type `## Later`, Enter, some words, Enter twice, `- paint it`, Enter, `put up shelves`,
   Enter, Tab, `two for pots`. A heading and a list appear as you type; Tab puts an item further in, Shift+Tab out. Enter on an empty item
   ends the list.
5. Type `| Who | When |` and press Enter. It is a table, and Tab goes from cell to cell and makes a new row after the last. ⌘Enter goes to a
   line below it. Type `/tab` there and press Enter: another table.
6. In “What it costs” click “Boards” and press ⌥↓: the row goes down. Drag a row and a column by the small handles at the edge. A click on a
   row's handle has a menu; “Insert below” makes a row.
7. Open `cells.html` in a browser, copy its table, and paste it on an empty line: it is a table. Copy the picture `door.png` and paste it on
   another empty line: it is shown, and saved in `images/`.
8. Double-click a word and press ⌘B, another and ⌘I, a third and ⌘K, then type an address. The bar over a selected word does the same.
9. Point at “What to do” and click the arrow beside it: the part folds away, and a click on “…” brings it back. The button at the top right
   is the outline: a click on a heading there goes to it.
10. Click the links in the first paragraph. “What it costs” scrolls there, “the measurements” opens in a tab, “the shop” in the Browser. “the
    opening day” is not there yet: “Make” and a yes make the empty file.
11. Press ⌘E for the Markdown itself, and again to come back. In Reading nothing can be typed. Back in Live press ⌘Z until nothing changes
    any more: the text is as it was at the start. ⇧⌘Z brings yours back.
12. Close the tab, right-click `plan.md`, “Open in an overlay”. Select words, then a cell, and press “Add note” for each. In a terminal run
    `sed -i '' 's/^# A garden shed/# My shed/' plan.md`: the title changes, and your notes stay. If you type in that very moment, a bar asks
    which text to keep. Press Esc and open the file from the tree again: it is as you left it.
