---
'@mwillbanks/elysia-mcp-adapter': minor
'@mwillbanks/elysia-mcp-adapter-ui': minor
---

Try the adapter and UI together with matching `canary` builds. Stable releases now version each package independently and publish concise changelogs with expanded release notes.

## Details

For a paired installation, resolve the UI `canary` tag once and pin both packages to that exact version. Use the default npm tag for stable installations.

### Other changes since the previous release

- Register non-blocking interceptor sinks after enforcement permits an operation. The current interceptor revision is `5ce90487`, replacing `07c89a24`. Sinks receive isolated snapshots and must acknowledge delivery with their own boolean `recorded` field. Delivery skips snapshots that cannot be isolated.
- Migrate deprecated Trust Annotation flags to the `basic.v1` Data Labels scheme for results. Primitive Annotations separately describe listed definitions. The current Events Beta profile supports optional event titles. Earlier approved revisions remain selectable.
- For the opt-in File Uploads draft, read staged targets from `_meta["io.modelcontextprotocol/files"].uploads` on `input_required` instead of top-level `uploads` on `upload_required`.
- Deleted sessions reject variant subscriptions and close late provider iterators. Task subscriptions close once when clients disconnect during setup.
- UI registration supports Elysia 2 and updates connected host context without replacing the bridge client. The adapter and UI examples cover Elysia 1.4.34 and 2.0.0-rc.13.
