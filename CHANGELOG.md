# Changelog

## 1.1.0

- Added `createMailTemplateRenderer` to `@comify.art/thuli-link/mail` for Markdown `.md` email templates with YAML frontmatter `subject` and `{{variable}}` substitution.
- Added `attachments` support (`MailAttachment`) to `createQueuedMailHandler` and `buildIcsAttachment` for RFC 5545 `.ics` calendar invite reminders with `VALARM`.

## 1.0.0

- Initial release separating backend Cloud Functions v2 and Admin SDK utilities from `@comify.art/thuli`.
- Added `/contracts` (browser-safe validation & types), `/forms` (honeypot, submit-timing, salted IP rate limiting), `/mail` (queued SMTP worker), `/meta` (dynamic OG tag renderer with HTML escaping and host allowlist), and sanitized `/rules` templates.
