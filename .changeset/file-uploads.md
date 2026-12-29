---
'@mwillbanks/elysia-mcp-adapter': patch
---

Update the opt-in File Uploads draft. Clients must now read staged targets from `_meta["io.modelcontextprotocol/files"].uploads` on `input_required` instead of top-level `uploads` on `upload_required`.
