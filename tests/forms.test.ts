import { describe, expect, it } from 'vitest';
import { hashClientIp, runSubmissionGuards, sanitizeHeaderValue } from '../src/forms/index.js';

describe('forms guards', () => {
    it('strips CR/LF characters from email headers', () => {
        expect(sanitizeHeaderValue('user@example.com\r\nBcc: evil@example.com')).toBe(
            'user@example.com Bcc: evil@example.com'
        );
    });

    it('produces distinct hashes when a salt is provided', () => {
        const unsalted = hashClientIp('203.0.113.10');
        const salted = hashClientIp('203.0.113.10', 'secret-salt');
        expect(unsalted).toHaveLength(24);
        expect(salted).toHaveLength(24);
        expect(salted).not.toBe(unsalted);
    });

    it('rejects non-POST requests with 405', async () => {
        const result = await runSubmissionGuards(
            { method: 'GET', headers: {} } as never,
            { scope: 'contact' }
        );
        expect(result).toEqual({
            ok: false,
            status: 405,
            payload: { ok: false, error: 'Method not allowed.' },
        });
    });

    it('silently accepts honeypot submissions with 200', async () => {
        const result = await runSubmissionGuards(
            {
                method: 'POST',
                headers: {},
                body: { website: 'https://spam.example.com' },
            } as never,
            { scope: 'contact' }
        );
        expect(result).toEqual({
            ok: false,
            status: 200,
            payload: { ok: true },
        });
    });

    it('rejects overly fast submissions', async () => {
        const result = await runSubmissionGuards(
            {
                method: 'POST',
                headers: {},
                body: { startedAt: Date.now() - 200 },
            } as never,
            { scope: 'contact' }
        );
        expect(result.ok).toBe(false);
        if (!result.ok) {
            expect(result.status).toBe(400);
        }
    });
});
