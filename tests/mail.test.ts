import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildIcsAttachment, createMailTemplateRenderer } from '../src/mail/index.js';

describe('mail templates and ICS attachments', () => {
    const tempDirs: string[] = [];

    afterEach(() => {
        for (const dir of tempDirs.splice(0)) {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    it('renders Markdown mail templates with frontmatter subject and variable substitution', () => {
        const dir = mkdtempSync(path.join(tmpdir(), 'thuli-link-mail-'));
        tempDirs.push(dir);

        writeFileSync(
            path.join(dir, 'welcome.md'),
            [
                '---',
                'subject: "Welcome {{name}}"',
                '---',
                'Hi {{name}},',
                '',
                '{{optionalLine}}',
                '',
                'Thanks!',
            ].join('\n'),
            'utf8'
        );

        const render = createMailTemplateRenderer({ templatesDir: dir });
        const rendered = render('welcome', {
            name: 'Ada\r\nLovelace',
            optionalLine: '',
        });

        expect(rendered.subject).toBe('Welcome Ada Lovelace');
        expect(rendered.text).toBe('Hi Ada\r\nLovelace,\n\nThanks!');
    });

    it('rejects invalid template names to prevent path traversal', () => {
        const render = createMailTemplateRenderer({ templatesDir: '/tmp' });
        expect(() => render('../secret', {})).toThrow(/Invalid mail template name/);
    });

    it('builds a valid RFC 5545 ICS calendar invite with reminder alarm', () => {
        const attachment = buildIcsAttachment({
            filename: 'session.ics',
            uid: 'session-1@example.com',
            title: 'Founder Meetup',
            description: 'Weekly demo session',
            location: '123 Example St, Seattle, WA',
            date: '2026-12-10',
            time: '9:00 AM',
            durationMinutes: 120,
            timezone: 'America/Los_Angeles',
            url: 'https://example.com/events',
            organizer: { name: 'Example Org', email: 'noreply@example.com' },
            attendee: { name: 'Ada', email: 'ada@example.com' },
            reminderMinutes: 30,
        });

        expect(attachment.filename).toBe('session.ics');
        expect(attachment.contentType).toBe('text/calendar; charset=utf-8; method=REQUEST');
        expect(attachment.content).toContain('BEGIN:VCALENDAR');
        expect(attachment.content).toContain('METHOD:REQUEST');
        expect(attachment.content).toContain('DTSTART;TZID=America/Los_Angeles:20261210T090000');
        expect(attachment.content).toContain('DTEND;TZID=America/Los_Angeles:20261210T110000');
        expect(attachment.content).toContain('TRIGGER:-PT30M');
        expect(attachment.content).toContain('END:VCALENDAR');
    });
});
