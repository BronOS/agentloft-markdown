---
worth: soon
where: test/page/random.mjs, view/properties/drawn.js
added: 2026-12-31
---
# "No tile at position" in WebKit, once in a thousand random runs

In `test/page/random.mjs`, WebKit alone, about once in 1,000 to 2,000 runs of quick acts in the properties, CodeMirror throws "No tile at
position" (`resolveBlock` in `@codemirror/view`), and one run hung. The block of the properties has a length there that is no number. The
same run by its number alone passes, and so did 500 runs with traps in the code. Chromium: none in 4,000.

What a person would see: in Safari the page of the file stops answering. The text typed up to then is agentloft's already.

To find out: where the length comes from (`view/properties/drawn.js` gives the block its end), and whether it is an engine's bug, with the
newest WebKit first.
