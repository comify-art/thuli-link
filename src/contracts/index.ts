export const CONTRACT_VERSION = 1 as const;

export interface FormGuardPayload {
    website?: string;
    startedAt?: number;
}

export interface FormSubmissionResponse {
    ok: boolean;
    error?: string;
}

export interface SpamGuardConfig {
    minElapsedMs: number;
    minMessageLength: number;
    minWordCount: number;
    maxGmailDots: number;
}

export const DEFAULT_SPAM_GUARD_CONFIG: SpamGuardConfig = {
    minElapsedMs: 1500,
    minMessageLength: 10,
    minWordCount: 2,
    maxGmailDots: 5,
};

/**
 * Validates email format and rejects heavily dot-stuffed Gmail addresses.
 */
export function isValidEmail(
    email: string,
    config: Pick<SpamGuardConfig, 'maxGmailDots'> = DEFAULT_SPAM_GUARD_CONFIG
): boolean {
    const trimmed = email.trim();
    if (trimmed.length < 3 || trimmed.length > 200) return false;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed)) return false;

    const [localPart, domain] = trimmed.toLowerCase().split('@');
    if ((domain === 'gmail.com' || domain === 'googlemail.com') && localPart) {
        const dotCount = (localPart.match(/\./g) || []).length;
        if (dotCount >= config.maxGmailDots) return false;
    }
    return true;
}

function countCaseTransitions(token: string): number {
    let transitions = 0;
    let prevUpper: boolean | null = null;
    for (const ch of token) {
        if (ch >= 'a' && ch <= 'z') {
            if (prevUpper === true) transitions += 1;
            prevUpper = false;
        } else if (ch >= 'A' && ch <= 'Z') {
            if (prevUpper === false) transitions += 1;
            prevUpper = true;
        }
    }
    return transitions;
}

/**
 * Detects empty, single-token, or mixed-case random gibberish text.
 */
export function isLikelyGibberishText(
    text: string,
    config: Pick<SpamGuardConfig, 'minMessageLength' | 'minWordCount'> = DEFAULT_SPAM_GUARD_CONFIG
): boolean {
    const trimmed = text.trim();
    if (trimmed.length < config.minMessageLength) return true;
    const words = trimmed.split(/\s+/).filter(Boolean);
    if (words.length < config.minWordCount) return true;

    for (const word of words) {
        if (
            word.length >= 16 &&
            !word.startsWith('http://') &&
            !word.startsWith('https://') &&
            countCaseTransitions(word) >= 5
        ) {
            return true;
        }
    }
    return false;
}

export type EventStatus = 'draft' | 'upcoming' | 'completed' | 'archived';

export type AttendanceStatus = 'registered' | 'attended' | 'no_show' | 'cancelled';

export interface EventRecord {
    id: string;
    badge?: string;
    title: string;
    date: string;
    dateLabel?: string;
    timeLabel?: string;
    startTime?: string;
    durationMinutes?: number;
    timezone?: string;
    venue?: string;
    address?: string;
    mapsUrl?: string;
    notes?: string;
    status: EventStatus;
    registrationOpen: boolean;
    recapBlogSlug?: string | null;
    url?: string;
    organizerName?: string;
    organizerEmail?: string;
}

export interface EventRegistrationRecord {
    id: string;
    eventId: string;
    sessionDate?: string;
    name: string;
    email: string;
    stage?: string;
    idea?: string;
    profileUrl?: string;
    attendanceStatus?: AttendanceStatus;
    crmNotes?: string;
    tags?: string[];
}
