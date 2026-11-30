---
'@infinite-canvas-tutorial/ecs': patch
'@infinite-canvas-tutorial/webcomponents': patch
---

Release binary export download URLs and temporary anchors on activation failure
or page exit, and defer normal release until the browser can acquire the file.
Apply the policy to IC documents, both GLB export APIs and animation outputs;
reuse the same internal helper for the WebComponents screenshot consumer.
Preserve exported bytes, filenames, download-disabled events and error propagation.
