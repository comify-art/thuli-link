import { existsSync, readFileSync } from 'fs';
import path from 'path';
import { FieldValue } from 'firebase-admin/firestore';
import * as logger from 'firebase-functions/logger';
import { defineSecret, defineString } from 'firebase-functions/params';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import * as nodemailer from 'nodemailer';
import { sanitizeHeaderValue } from '../forms/index.js';

export {
    DEFAULT_EMAIL_THEME,
    escapeHtml as escapeEmailHtml,
    extractTemplateParams,
    validateTemplateParams,
    renderTemplateString,
    renderMobileSafeEmailLayout,
    renderEmailFromDoc,
    FirestoreEmailTemplateStore,
    type EmailTemplateCategory,
    type EmailTemplateLayout,
    type EmailTemplateDoc,
    type EmailTemplateListItem,
    type EmailTemplateRevision,
    type EmailThemeConfig,
    type RenderedEmailTemplateResult,
    type RenderLayoutOptions,
    type TemplateActor,
    type FirestoreTemplateStoreOptions,
} from './templatesEngine.js';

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
    html?: string;
}

export interface MailTemplateRendererOptions {
    templatesDir: string;
}

export interface CalendarInviteOptions {
    filename?: string;
    title: string;
    description?: string;
    location?: string;
    /** Local event date in `YYYY-MM-DD` format (mirrored with `@comify.art/thuli/integrations/calendar`). */
    date: string;
    /** Local start time, e.g. `"9:00 AM"` or `"14:00"` (default `"10:00 AM"`). */
    time?: string;
    /** Event duration in minutes (default `30`). */
    durationMinutes?: number;
    /** IANA timezone (default `"America/Los_Angeles"`). */
    timezone?: string;
    organizer?: {
        name?: string;
        email: string;
    };
    attendee?: {
        name?: string;
        email: string;
    };
    uid?: string;
    url?: string;
    method?: 'REQUEST' | 'PUBLISH';
    reminderMinutes?: number;
}

interface ParsedTemplate {
    subjectTemplate: string;
    bodyTemplate: string;
    htmlTemplate?: string;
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

function escapeHtmlValue(value: string): string {
    return value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function substituteTemplateVars(template: string, vars: Record<string, string>): string {
    return template.replace(/\{\{(\w+)\}\}/g, (_match, key: string) => vars[key] ?? '');
}

function substituteHtmlTemplateVars(template: string, vars: Record<string, string>): string {
    return template
        .replace(/\{\{\{(\w+)\}\}\}/g, (_match, key: string) => vars[key] ?? '')
        .replace(/\{\{(\w+)\}\}/g, (_match, key: string) => escapeHtmlValue(vars[key] ?? ''));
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

        const htmlPath = path.join(options.templatesDir, `${templateName}.html`);
        const htmlTemplate = existsSync(htmlPath)
            ? readFileSync(htmlPath, 'utf8').replace(/\r\n/g, '\n').trim()
            : undefined;

        const parsed = { subjectTemplate, bodyTemplate, htmlTemplate };
        cache.set(templateName, parsed);
        return parsed;
    }

    return function renderMailTemplate(
        templateName: string,
        vars: Record<string, string>
    ): RenderedMailTemplate {
        const { subjectTemplate, bodyTemplate, htmlTemplate } = loadTemplate(templateName);
        const subject = sanitizeHeaderValue(substituteTemplateVars(subjectTemplate, vars));
        const text = substituteTemplateVars(bodyTemplate, vars)
            .replace(/\n{3,}/g, '\n\n')
            .trim();
        const html = htmlTemplate
            ? substituteHtmlTemplateVars(htmlTemplate, vars)
            : undefined;

        return html !== undefined ? { subject, text, html } : { subject, text };
    };
}

function parseEventTime(timeStr?: string): { hours: number; minutes: number } {
    if (!timeStr) return { hours: 10, minutes: 0 };

    const match12 = timeStr.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i);
    if (match12) {
        let hours = parseInt(match12[1], 10);
        const minutes = parseInt(match12[2], 10);
        const meridiem = match12[3]?.toUpperCase();
        if (meridiem === 'PM' && hours < 12) hours += 12;
        if (meridiem === 'AM' && hours === 12) hours = 0;
        return { hours, minutes };
    }

    const match24 = timeStr.trim().match(/^(\d{1,2}):(\d{2})$/);
    if (match24) {
        return {
            hours: parseInt(match24[1], 10),
            minutes: parseInt(match24[2], 10),
        };
    }

    return { hours: 10, minutes: 0 };
}

function escapeIcsText(value: string): string {
    return value
        .replace(/\\/g, '\\\\')
        .replace(/;/g, '\\;')
        .replace(/,/g, '\\,')
        .replace(/\r\n|\n|\r/g, '\\n');
}

function wallClockInTimezoneToUtc(
    year: number,
    month: number,
    day: number,
    hours: number,
    minutes: number,
    timezone: string
): Date {
    const guessMs = Date.UTC(year, month - 1, day, hours, minutes, 0);
    const formatter = new Intl.DateTimeFormat('en-US', {
        timeZone: timezone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
    });

    const getOffsetMs = (utcMs: number): number => {
        const parts = formatter.formatToParts(new Date(utcMs));
        const map: Record<string, number> = {};
        for (const p of parts) {
            if (p.type !== 'literal') {
                map[p.type] = Number(p.value);
            }
        }
        const tzHour = map.hour === 24 ? 0 : map.hour;
        const asUtcMs = Date.UTC(map.year, map.month - 1, map.day, tzHour, map.minute, map.second);
        return asUtcMs - utcMs;
    };

    const offset1 = getOffsetMs(guessMs);
    const candidateMs = guessMs - offset1;
    const offset2 = getOffsetMs(candidateMs);
    return new Date(guessMs - offset2);
}

function formatIcsUtc(date: Date): string {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`;
}

/**
 * Builds an RFC 5545 `.ics` calendar invite attachment with UTC timestamps (avoiding
 * `VTIMEZONE` compatibility issues across calendar clients) and an optional `VALARM` reminder.
 * Mirrors `CalendarEventOptions` from `@comify.art/thuli/integrations/calendar` without
 * introducing a cross-package dependency.
 */
export function buildIcsAttachment(options: CalendarInviteOptions): MailAttachment {
    const durationMinutes = options.durationMinutes ?? 30;
    const timezone = sanitizeHeaderValue(options.timezone ?? 'America/Los_Angeles');
    const method = options.method ?? 'REQUEST';
    const reminderMinutes = options.reminderMinutes ?? 30;

    const [year, month, day] = options.date.split('T')[0].split('-').map(Number);
    if (!year || !month || !day) {
        throw new Error(`Invalid event date for ICS invite: "${options.date}". Expected YYYY-MM-DD.`);
    }

    const { hours, minutes } = parseEventTime(options.time);
    const startUtc = wallClockInTimezoneToUtc(year, month, day, hours, minutes, timezone);
    const endUtc = new Date(startUtc.getTime() + durationMinutes * 60000);

    const dtStamp = formatIcsUtc(new Date());
    const eventUid = sanitizeHeaderValue(
        options.uid || `evt-${Date.now()}-${Math.random().toString(36).slice(2, 9)}@thuli-link`
    );

    const lines: string[] = [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//comify.art//thuli-link//EN',
        'CALSCALE:GREGORIAN',
        `METHOD:${method}`,
        'BEGIN:VEVENT',
        `UID:${eventUid}`,
        `DTSTAMP:${dtStamp}`,
        `DTSTART:${formatIcsUtc(startUtc)}`,
        `DTEND:${formatIcsUtc(endUtc)}`,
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
        const cn = options.organizer.name
            ? `;CN="${escapeIcsText(options.organizer.name)}"`
            : '';
        lines.push(
            `ORGANIZER${cn}:mailto:${sanitizeHeaderValue(options.organizer.email)}`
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

    const defaultSlug = options.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'event';
    return {
        filename: sanitizeHeaderValue(options.filename ?? `${defaultSlug}.ics`),
        content: `${lines.join('\r\n')}\r\n`,
        contentType: `text/calendar; charset=utf-8; method=${method}`,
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
