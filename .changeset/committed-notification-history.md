---
'@infinite-canvas-tutorial/ecs': patch
---

Commit snapshots before synchronous change notifications and isolate each record's capture policy, so nested records and throwing subscribers cannot overwrite newer snapshots or duplicate undo history.
