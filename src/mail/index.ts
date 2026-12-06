import { readFileSync } from 'fs';
import path from 'path';
import { FieldValue } from 'firebase-admin/firestore';
import * as logger from 'firebase-functions/logger';
import { defineSecret, defineString } from 'firebase-functions/params';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import * as nodemailer from 'nodemailer';
import { sanitizeHeaderValue } from '../forms/index.js';

export interface MailAttachment {
    filename: string;
    content: string;
    contentType?: string;
}

export interface MailMessage {
    subject?: string;
    text?: string;
    html?: string;
    attachments?: MailAttachment[];
}

export interface MailDocument {
    to?: string[];
    replyTo?: string;
    message?: MailMessage;
    delivery?: {
        state?: string;
    };
}

export interface QueuedMailHandlerOptions {
    collection?: string;
    region?: string;
    smtpSecretName?: string;
    mailFromParamName?: string;
    defaultFrom?: string;
}

export interface RenderedMailTemplate {
    subject: string;
    text: string;
}

export interface MailTemplateRendererOptions {
    templatesDir: string;
}

export interface CalendarInviteOptions {
    filename?: string;
    uid: string;
    title: string;
    description?: string;
    location?: string;
    /** ISO 8601 UTC timestamp string (e.g. `2026-12-10T17:00:00Z`) or compact UTC (`20261210T170000Z`). */
    startUtc: string;
    /** ISO 8601 UTC timestamp string (e.g. `2026-12-10T19:00:00Z`) or compact UTC (`20261210T190000Z`). */
    endUtc: string;
    url?: string;
    organizer?: { name: string; email: string };
    attendee?: { name?: string; email: string };
    reminderMinutes?: number;
}

interface ParsedTemplate {
    subjectTemplate: string;
    bodyTemplate: string;
}

function stripWrappingQuotes(value: string): string {
    const trimmed = value.trim();
    if (
        (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
        (trimmed.startsWith("'") && trimmed.endsWith("'"))
    ) {
        return trimmed.slice(1, -1);
    }
    return trimmed;
}

function substituteTemplateVars(template: string, vars: Record<string, string>): string {
    return template.replace(/\{\{(\w+)\}\}/g, (_match, key: string) => vars[key] ?? '');
}

/**
 * Creates a cached Markdown mail template renderer.
 * Templates live in `templatesDir/<name>.md` with YAML frontmatter containing `subject`
 * and a plain-text/Markdown body supporting `{{variable}}` placeholders.
 */
export function createMailTemplateRenderer(options: MailTemplateRendererOptions) {
    const cache = new Map<string, ParsedTemplate>();

    function loadTemplate(templateName: string): ParsedTemplate {
        if (!/^[a-zA-Z0-9_-]+$/.test(templateName)) {
            throw new Error(`Invalid mail template name "${templateName}".`);
        }

        const cached = cache.get(templateName);
        if (cached) return cached;

        const filePath = path.join(options.templatesDir, `${templateName}.md`);
        const raw = readFileSync(filePath, 'utf8').replace(/\r\n/g, '\n');

        const match = raw.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
        if (!match) {
            throw new Error(
                `Mail template "${templateName}" must start with YAML frontmatter containing subject.`
            );
        }

        const frontmatter = match[1];
        const bodyTemplate = match[2].trim();

        let subjectTemplate = '';
        for (const line of frontmatter.split('\n')) {
            const idx = line.indexOf(':');
            if (idx === -1) continue;
            if (line.slice(0, idx).trim() === 'subject') {
                subjectTemplate = stripWrappingQuotes(line.slice(idx + 1));
                break;
            }
        }

        if (!subjectTemplate) {
            throw new Error(`Mail template "${templateName}" is missing a subject in frontmatter.`);
        }

        const parsed = { subjectTemplate, bodyTemplate };
        cache.set(templateName, parsed);
        return parsed;
    }

    return function renderMailTemplate(
        templateName: string,
        vars: Record<string, string>
    ): RenderedMailTemplate {
        const { subjectTemplate, bodyTemplate } = loadTemplate(templateName);
        const subject = sanitizeHeaderValue(substituteTemplateVars(subjectTemplate, vars));
        const text = substituteTemplateVars(bodyTemplate, vars)
            .replace(/\n{3,}/g, '\n\n')
            .trim();

        return { subject, text };
    };
}

function toIcsUtc(value: string): string {
    const compact = value.trim();
    if (/^\d{8}T\d{6}Z$/.test(compact)) {
        return compact;
    }
    const parsed = new Date(compact);
    if (Number.isNaN(parsed.getTime())) {
        throw new Error(`Invalid UTC timestamp for ICS invite: "${value}".`);
    }
    return parsed.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

function escapeIcsText(value: string): string {
    return value
        .replace(/\\/g, '\\\\')
        .replace(/\r?\n/g, '\\n')
        .replace(/;/g, '\\;')
        .replace(/,/g, '\\,');
}

/**
 * Builds an RFC 5545 `.ics` calendar invite attachment with an optional `VALARM` reminder.
 */
export function buildIcsAttachment(options: CalendarInviteOptions): MailAttachment {
    const dtStamp = toIcsUtc(new Date().toISOString());
    const dtStart = toIcsUtc(options.startUtc);
    const dtEnd = toIcsUtc(options.endUtc);
    const reminderMinutes = options.reminderMinutes ?? 30;

    const lines: string[] = [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//comify.art//thuli-link//EN',
        'CALSCALE:GREGORIAN',
        'METHOD:REQUEST',
        'BEGIN:VEVENT',
        `UID:${sanitizeHeaderValue(options.uid)}`,
        `DTSTAMP:${dtStamp}`,
        `DTSTART:${dtStart}`,
        `DTEND:${dtEnd}`,
        `SUMMARY:${escapeIcsText(options.title)}`,
    ];

    if (options.description) {
        lines.push(`DESCRIPTION:${escapeIcsText(options.description)}`);
    }
    if (options.location) {
        lines.push(`LOCATION:${escapeIcsText(options.location)}`);
    }
    if (options.url) {
        lines.push(`URL:${sanitizeHeaderValue(options.url)}`);
    }
    if (options.organizer) {
        lines.push(
            `ORGANIZER;CN="${escapeIcsText(options.organizer.name)}":mailto:${sanitizeHeaderValue(options.organizer.email)}`
        );
    }
    if (options.attendee) {
        const cn = options.attendee.name
            ? `;CN="${escapeIcsText(options.attendee.name)}"`
            : '';
        lines.push(
            `ATTENDEE${cn};RSVP=TRUE:mailto:${sanitizeHeaderValue(options.attendee.email)}`
        );
    }

    if (reminderMinutes > 0) {
        lines.push(
            'BEGIN:VALARM',
            'ACTION:DISPLAY',
            `DESCRIPTION:${escapeIcsText(options.title)}`,
            `TRIGGER:-PT${Math.floor(reminderMinutes)}M`,
            'END:VALARM'
        );
    }

    lines.push('STATUS:CONFIRMED', 'END:VEVENT', 'END:VCALENDAR');

    return {
        filename: sanitizeHeaderValue(options.filename ?? 'event.ics'),
        content: `${lines.join('\r\n')}\r\n`,
        contentType: 'text/calendar; charset=utf-8; method=REQUEST',
    };
}

/**
 * Creates a Firestore `onDocumentCreated` worker that sends queued mail via SMTP.
 */
export function createQueuedMailHandler(options: QueuedMailHandlerOptions = {}) {
    const collection = options.collection ?? 'mail';
    const region = options.region ?? 'us-west1';
    const smtpUri = defineSecret(options.smtpSecretName ?? 'SMTP_URI');
    const mailFrom = defineString(options.mailFromParamName ?? 'MAIL_FROM', {
        default: options.defaultFrom ?? 'No Reply <noreply@example.com>',
    });

    return onDocumentCreated(
        {
            document: `${collection}/{mailId}`,
            region,
            secrets: [smtpUri],
        },
        async (event) => {
            const snapshot = event.data;
            if (!snapshot) return;

            const data = snapshot.data() as MailDocument;
            if (data.delivery?.state === 'SUCCESS') {
                return;
            }

            const toList = Array.isArray(data.to)
                ? data.to.map((addr) => sanitizeHeaderValue(String(addr))).filter(Boolean)
                : [];
            const subject = data.message?.subject
                ? sanitizeHeaderValue(data.message.subject)
                : '';
            const text = data.message?.text;
            const html = data.message?.html;
            const attachments = Array.isArray(data.message?.attachments)
                ? data.message.attachments
                      .filter(
                          (item): item is MailAttachment =>
                              Boolean(item && typeof item.filename === 'string' && typeof item.content === 'string')
                      )
                      .map((item) => ({
                          filename: sanitizeHeaderValue(item.filename),
                          content: item.content,
                          contentType: item.contentType
                              ? sanitizeHeaderValue(item.contentType)
                              : undefined,
                      }))
                : undefined;

            if (toList.length === 0 || !subject || (!text && !html)) {
                logger.warn('Skipping malformed mail document', {
                    mailId: event.params.mailId,
                });
                await snapshot.ref.update({
                    delivery: {
                        state: 'ERROR',
                        error: 'Missing required fields: to, message.subject, and message.text or message.html.',
                        endTime: FieldValue.serverTimestamp(),
                    },
                });
                return;
            }

            const uri = smtpUri.value().trim();
            if (!uri) {
                logger.error('SMTP_URI secret is empty');
                return;
            }

            try {
                if (!uri.startsWith('smtp://') && !uri.startsWith('smtps://')) {
                    throw new Error('SMTP_URI must start with smtps:// or smtp://');
                }
                const transporter = nodemailer.createTransport(uri);
                const info = await transporter.sendMail({
                    from: mailFrom.value(),
                    to: toList.join(', '),
                    replyTo: data.replyTo ? sanitizeHeaderValue(data.replyTo) : undefined,
                    subject,
                    text,
                    html,
                    attachments,
                });

                await snapshot.ref.update({
                    delivery: {
                        state: 'SUCCESS',
                        messageId: info.messageId,
                        endTime: FieldValue.serverTimestamp(),
                    },
                });
                logger.info('Sent queued email', {
                    mailId: event.params.mailId,
                    messageId: info.messageId,
                });
            } catch (err) {
                const message = err instanceof Error ? err.message : String(err);
                logger.error('Failed to send queued email', {
                    mailId: event.params.mailId,
                    error: message,
                });
                await snapshot.ref.update({
                    delivery: {
                        state: 'ERROR',
                        error: message,
                        endTime: FieldValue.serverTimestamp(),
                    },
                });
            }
        }
    );
}
