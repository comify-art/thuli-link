import type { Firestore } from 'firebase-admin/firestore';
import type { EventRecord } from '../contracts/index.js';
import type { CalendarInviteOptions } from '../mail/index.js';

/**
 * Looks up an event document by ID in Firestore, falling back to `fallbackEvent`
 * when `eventId` is empty or no matching document exists.
 */
export async function resolveEventById<T extends EventRecord = EventRecord>(
    db: Firestore,
    collectionName: string,
    eventId: string | undefined,
    fallbackEvent: T
): Promise<T> {
    const trimmed = eventId?.trim();
    if (!trimmed) {
        return fallbackEvent;
    }

    const snap = await db.collection(collectionName).doc(trimmed).get();
    if (!snap.exists) {
        return fallbackEvent;
    }

    return {
        ...(snap.data() as Omit<T, 'id'>),
        id: snap.id,
    } as T;
}

/**
 * Converts an `EventRecord` into `CalendarInviteOptions` for `.ics` generation.
 */
export function eventToCalendarOptions(
    event: EventRecord,
    overrides: Partial<CalendarInviteOptions> = {}
): CalendarInviteOptions {
    const location = [event.venue, event.address].filter(Boolean).join(', ');
    const organizer = event.organizerEmail
        ? {
              name: event.organizerName,
              email: event.organizerEmail,
          }
        : undefined;

    return {
        title: event.title,
        description: event.notes,
        location: location || undefined,
        date: event.date,
        time: event.startTime,
        durationMinutes: event.durationMinutes,
        timezone: event.timezone,
        organizer,
        url: event.url,
        ...overrides,
    };
}
