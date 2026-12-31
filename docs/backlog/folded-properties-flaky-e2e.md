---
worth: later
where: e2e/properties.spec.ts, view/properties/fold.js
added: 2026-12-31
---
# e2e "folded in one file they are in the next" fails once in some thirty runs

`e2e/properties.spec.ts`: 1 of 30 runs failed on a9d1e5a, 1 of 60 on 8441621. The next file sometimes opens unfolded. Not known: whether the
test opens it before the backend has kept the choice, or whether the page asks too early and does not hear of it later.
