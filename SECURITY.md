# Security Policy

## Supported versions

| Version | Supported |
| --- | --- |
| 1.x | Yes |

## Reporting a vulnerability

Please report security issues privately through GitHub's
[private vulnerability reporting](https://github.com/wai55555/muse-ai-extension/security/advisories/new)
instead of a public issue. Include the extension version, Chrome version, and reproduction
steps. Do not include conversation content or account credentials.

## Design boundaries

The extension is intentionally read-only with respect to muse.ai:

- It calls only read-only page RPCs (pending approvals and task status). It never decides
  approvals, grants `allow_always`, or changes permission policies.
- It does not store account credentials and does not reimplement muse.ai's encrypted
  WebSocket protocol.
- Conversation content never leaves the page. Only allow-listed values (ids, types,
  statuses, counts, hashes) cross into the service worker, notifications, or diagnostics.
- It never reloads monitored tabs and never front-loads a tab except when the user clicks a
  notification.
- It does not modify page APIs, synthesize clicks, or depend on class-name selectors.

These boundaries are enforced by automated tests (`test/manifest.test.js`) in addition to
code review.
