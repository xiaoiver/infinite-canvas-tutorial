---
'@infinite-canvas-tutorial/core': patch
'@infinite-canvas-tutorial/ecs': patch
---

Use indexed key comparison loops in ECS document equality and Core shallow equality, preserving their existing deep/shallow eligibility, comparator ordering and early exits while avoiding a per-comparison callback.
