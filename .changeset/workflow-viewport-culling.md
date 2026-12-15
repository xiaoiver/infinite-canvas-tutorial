---
'@infinite-canvas-tutorial/ecs': patch
---

Reduce work during camera navigation by checking viewport crossings in the spatial
index. Reuse indexed boxes for removal and avoid building a full document index
when dragging a small set of nodes. Preserve visibility updates and snapshot comparisons.
Apply queued drawing-buffer size changes before rendering so idle canvases remain
visible after a resize.
