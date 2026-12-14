import { describe, expect, it, vi } from 'vitest';
import type { Firestore } from 'firebase-admin/firestore';
import type { EventRecord } from '../../contracts/index.js';
import { eventToCalendarOptions, resolveEventById } from '../index.js';

const FALLBACK_EVENT: EventRecord = {
    id: '2027-01-07-redmond',
    title: 'Spacer Labs: Ask & Listen',
    date: '2027-01-07',
    startTime: '9:30 AM',
    durationMinutes: 150,
    timezone: 'America/Los_Angeles',
    venue: 'Robospark',
    address: '4130 148th Avenue NE, Redmond, WA',
    notes: 'Bring an idea or prototype.',
    status: 'upcoming',
    registrationOpen: true,
    organizerName: 'Zanavu Ventures',
    organizerEmail: 'zanavuventures@gmail.com',
    url: 'https://www.zanavu.com/spacer-labs',
};

function createMockDb(docs: Record<string, Partial<EventRecord>>): Firestore {
    return {
        collection: vi.fn(() => ({
            doc: vi.fn((id: string) => ({
                get: vi.fn(async () => ({
                    exists: Boolean(docs[id]),
                    id,
                    data: () => docs[id],
                })),
            })),
        })),
    } as unknown as Firestore;
}

describe('resolveEventById', () => {
    it('returns fallback when eventId is empty or missing', async () => {
        const db = createMockDb({});
        expect(await resolveEventById(db, 'spacer_events', undefined, FALLBACK_EVENT)).toEqual(FALLBACK_EVENT);
        expect(await resolveEventById(db, 'spacer_events', '  ', FALLBACK_EVENT)).toEqual(FALLBACK_EVENT);
    });

    it('returns fallback when document does not exist', async () => {
        const db = createMockDb({});
        const resolved = await resolveEventById(db, 'spacer_events', 'non-existent', FALLBACK_EVENT);
        expect(resolved).toEqual(FALLBACK_EVENT);
    });

    it('returns matching Firestore document with id when found', async () => {
        const db = createMockDb({
            '2027-02-04-redmond': {
                title: 'Spacer Labs: Do & Show',
                date: '2027-02-04',
                status: 'upcoming',
                registrationOpen: true,
            },
        });
        const resolved = await resolveEventById(db, 'spacer_events', '2027-02-04-redmond', FALLBACK_EVENT);
        expect(resolved.id).toBe('2027-02-04-redmond');
        expect(resolved.title).toBe('Spacer Labs: Do & Show');
    });
});

describe('eventToCalendarOptions', () => {
    it('maps EventRecord fields into CalendarInviteOptions with overrides', () => {
        const opts = eventToCalendarOptions(FALLBACK_EVENT, {
            attendee: { name: 'Ada', email: 'ada@example.com' },
        });
        expect(opts.title).toBe('Spacer Labs: Ask & Listen');
        expect(opts.location).toBe('Robospark, 4130 148th Avenue NE, Redmond, WA');
        expect(opts.date).toBe('2027-01-07');
        expect(opts.time).toBe('9:30 AM');
        expect(opts.durationMinutes).toBe(150);
        expect(opts.timezone).toBe('America/Los_Angeles');
        expect(opts.organizer).toEqual({ name: 'Zanavu Ventures', email: 'zanavuventures@gmail.com' });
        expect(opts.attendee).toEqual({ name: 'Ada', email: 'ada@example.com' });
    });
});
