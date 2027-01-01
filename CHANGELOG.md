# Changelog

## 1.4.0

- Added optional `<name>.html` template rendering to `createMailTemplateRenderer` in `@comify.art/thuli-link/mail` (`{{var}}` HTML-escaped, `{{{raw}}}` unescaped).

## 1.3.0
- Added dynamic DB-backed email template engine to `@comify.art/thuli-link/mail`: `renderEmailFromDoc`, `renderMobileSafeEmailLayout`, `renderTemplateString`, `extractTemplateParams`, `validateTemplateParams`, `escapeEmailHtml`, `DEFAULT_EMAIL_THEME`, and `FirestoreEmailTemplateStore` (`EmailTemplateDoc`, `EmailThemeConfig`).

## 1.2.0

- Added `EventStatus`, `AttendanceStatus`, `EventRecord`, and `EventRegistrationRecord` contracts to `@comify.art/thuli-link/contracts`.
- Added `@comify.art/thuli-link/events` (`resolveEventById` for dynamic Firestore event lookup with fallback, and `eventToCalendarOptions` for `.ics` invite generation).

## 1.1.1

- Fixed `buildIcsAttachment` to convert `(date, time, timezone)` into exact UTC (`YYYYMMDDTHHMMSSZ`) timestamps via `Intl.DateTimeFormat` for full RFC 5545 compatibility across calendar clients.
- Added Dependabot configuration and `npm audit --audit-level=high` check to CI.

## 1.1.0

- Added `createMailTemplateRenderer` to `@comify.art/thuli-link/mail` for Markdown `.md` email templates with YAML frontmatter `subject` and `{{variable}}` substitution.
- Added `attachments` support (`MailAttachment`) to `createQueuedMailHandler` and `buildIcsAttachment` for RFC 5545 `.ics` calendar invite reminders with `VALARM`.

## 1.0.0

- Initial release separating backend Cloud Functions v2 and Admin SDK utilities from `@comify.art/thuli`.
- Added `/contracts` (browser-safe validation & types), `/forms` (honeypot, submit-timing, salted IP rate limiting), `/mail` (queued SMTP worker), `/meta` (dynamic OG tag renderer with HTML escaping and host allowlist), and sanitized `/rules` templates.
