---
'@infinite-canvas-tutorial/core': minor
'@infinite-canvas-tutorial/ecs': minor
---

Add explicit detached document reads through ECS getNodesSnapshot and Core serializeNodeSnapshot. Preserve existing mutable getters and history semantics. Keep Core bitmap pattern serialization from overwriting the live image handle, including on encoding failure.
