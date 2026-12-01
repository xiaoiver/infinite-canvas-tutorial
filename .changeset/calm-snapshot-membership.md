---
'@infinite-canvas-tutorial/core': patch
'@infinite-canvas-tutorial/ecs': patch
---

Avoid redundant omission scans when snapshot comparisons have already seen every previous node ID. Preserve each backend's existing change detection, clone ownership, node order and deletion behavior.
