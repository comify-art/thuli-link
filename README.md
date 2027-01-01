# `@comify.art/thuli-link`

[![License](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](https://opensource.org/licenses/Apache-2.0)

Backend Firebase Cloud Functions v2, Admin SDK, anti-spam form gateway, outbound mail worker, and dynamic OG metadata helpers for `@comify.art/thuli` applications.

## Subpaths

| Subpath | Runtime | Highlights |
| :--- | :--- | :--- |
| `@comify.art/thuli-link/contracts` | Browser & Node.js | Zero-dependency `CONTRACT_VERSION`, `FormGuardPayload`, `isValidEmail`, `isLikelyGibberishText` |
| `@comify.art/thuli-link/forms` | Node.js (Cloud Functions v2) | `createFormHandler`, `runSubmissionGuards`, `checkRateLimit` (salted IP hash + TTL), `sanitizeHeaderValue` |
| `@comify.art/thuli-link/mail` | Node.js (Cloud Functions v2) | `createQueuedMailHandler` (`onDocumentCreated` SMTP worker with `delivery.state` tracking), `createMailTemplateRenderer`, `renderEmailFromDoc`, `renderMobileSafeEmailLayout`, `FirestoreEmailTemplateStore`, `escapeEmailHtml`, `validateTemplateParams` |
| `@comify.art/thuli-link/meta` | Node.js (Cloud Functions v2) | `createDynamicMetaRenderer`, `injectMetaTags`, `escapeHtml` |

## Installation

```bash
npm install @comify.art/thuli-link firebase-admin firebase-functions
```

If using `@comify.art/thuli-link/mail`, also install `nodemailer`:

```bash
npm install nodemailer
```

## Quick Start

```ts
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { createFormHandler } from '@comify.art/thuli-link/forms';
import { createQueuedMailHandler } from '@comify.art/thuli-link/mail';
import { createDynamicMetaRenderer } from '@comify.art/thuli-link/meta';
import { isLikelyGibberishText, isValidEmail } from '@comify.art/thuli-link/contracts';

initializeApp();

export const sendQueuedMail = createQueuedMailHandler({
    region: 'us-west1',
    defaultFrom: 'Example App <noreply@example.com>',
});

export const submitContact = createFormHandler({
    scope: 'contact',
    cors: ['https://example.com'],
    onSubmit: async (body) => {
        const email = String(body.email ?? '').trim();
        const message = String(body.message ?? '').trim();
        if (!isValidEmail(email)) {
            return { status: 400, payload: { ok: false, error: 'Invalid email.' } };
        }
        if (isLikelyGibberishText(message)) {
            return { status: 400, payload: { ok: false, error: 'Message too short.' } };
        }
        await getFirestore().collection('mail').add({
            to: ['team@example.com'],
            replyTo: email,
            message: { subject: 'Contact Inquiry', text: message },
        });
    },
});

export const renderMeta = createDynamicMetaRenderer({
    defaultOrigin: 'https://example.com',
    defaultTitle: 'Example App',
    defaultDescription: 'Example description',
});
```

## Firestore Rules Template

See [rules/firestore.rules.template](./rules/firestore.rules.template) for a baseline ruleset locking `mail` and `rate_limits` to Admin SDK access only.
