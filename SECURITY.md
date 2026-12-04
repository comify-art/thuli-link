# Security Policy

## Reporting a Vulnerability

Please report security vulnerabilities privately using GitHub **Private Vulnerability Reporting** (Security Advisories) on this repository rather than opening a public issue.

## Security Expectations

- Never commit real credentials, API keys, SMTP URIs, or user/admin email addresses to this repository.
- Use `allow read, write: if false;` for server-only Firestore collections (`mail`, `rate_limits`).
