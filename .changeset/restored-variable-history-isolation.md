---
'@infinite-canvas-tutorial/ecs': patch
---

Detach restored design-variable definitions from retained history entries so
mutating an inactive getter or notification reference cannot corrupt a later
undo/redo. Preserve filter-only state identity and existing variable bindings.
