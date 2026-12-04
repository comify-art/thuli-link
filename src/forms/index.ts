import { createHash, createHmac } from 'crypto';
import { FieldValue, getFirestore, Timestamp } from 'firebase-admin/firestore';
import * as logger from 'firebase-functions/logger';
import { onRequest } from 'firebase-functions/v2/https';
import type { Request } from 'firebase-functions/v2/https';
import { DEFAULT_SPAM_GUARD_CONFIG, type SpamGuardConfig } from '../contracts/index.js';

export interface RateLimitOptions {
    collection?: string;
    windowMs?: number;
    maxRequests?: number;
    salt?: string;
    ttlMs?: number;
}

export interface FormHandlerOptions {
    region?: string;
    cors?: boolean | string | RegExp | Array<string | RegExp>;
    scope: string;
    honeypotField?: string;
    maxBodyBytes?: number;
    spamGuard?: Partial<SpamGuardConfig>;
    rateLimit?: RateLimitOptions;
    onSubmit: (
        body: Record<string, unknown>,
        context: { clientIpHash: string }
    ) => Promise<{ status?: number; payload?: Record<string, unknown> } | void>;
}

const DEFAULT_RATE_LIMIT: Required<Omit<RateLimitOptions, 'salt'>> = {
    collection: 'rate_limits',
    windowMs: 15 * 60 * 1000,
    maxRequests: 5,
    ttlMs: 24 * 60 * 60 * 1000,
};

/**
 * Strips CR and LF characters to prevent email header injection.
 */
export function sanitizeHeaderValue(value: string): string {
    return value.replace(/[\r\n]+/g, ' ').trim();
}

export function getClientIp(req: Request): string {
    const forwarded = req.headers['x-forwarded-for'];
    if (typeof forwarded === 'string' && forwarded.trim()) {
        return forwarded.split(',')[0].trim();
    }
    if (Array.isArray(forwarded) && forwarded.length > 0) {
        return forwarded[0].trim();
    }
    return req.ip || 'unknown';
}

export function hashClientIp(ip: string, salt?: string): string {
    if (salt) {
        return createHmac('sha256', salt).update(ip).digest('hex').slice(0, 24);
    }
    return createHash('sha256').update(ip).digest('hex').slice(0, 24);
}

export async function checkRateLimit(
    scope: string,
    ipHash: string,
    options: RateLimitOptions = {}
): Promise<boolean> {
    const collection = options.collection ?? DEFAULT_RATE_LIMIT.collection;
    const windowMs = options.windowMs ?? DEFAULT_RATE_LIMIT.windowMs;
    const maxRequests = options.maxRequests ?? DEFAULT_RATE_LIMIT.maxRequests;
    const ttlMs = options.ttlMs ?? DEFAULT_RATE_LIMIT.ttlMs;

    const db = getFirestore();
    const docRef = db.collection(collection).doc(`${scope}_${ipHash}`);
    const now = Date.now();
    const expireAt = Timestamp.fromMillis(now + ttlMs);

    return db.runTransaction(async (tx) => {
        const snap = await tx.get(docRef);
        const data = snap.data() as { count?: number; windowStart?: number } | undefined;

        if (
            !data ||
            typeof data.windowStart !== 'number' ||
            now - data.windowStart > windowMs
        ) {
            tx.set(docRef, {
                count: 1,
                windowStart: now,
                expireAt,
                updatedAt: FieldValue.serverTimestamp(),
            });
            return true;
        }

        const nextCount = (data.count ?? 0) + 1;
        if (nextCount > maxRequests) {
            return false;
        }

        tx.update(docRef, {
            count: nextCount,
            expireAt,
            updatedAt: FieldValue.serverTimestamp(),
        });
        return true;
    });
}

export type GuardResult =
    | { ok: true; body: Record<string, unknown>; clientIpHash: string }
    | { ok: false; status: number; payload: Record<string, unknown> };

export async function runSubmissionGuards(
    req: Request,
    options: Pick<
        FormHandlerOptions,
        'scope' | 'honeypotField' | 'maxBodyBytes' | 'spamGuard' | 'rateLimit'
    >
): Promise<GuardResult> {
    if (req.method !== 'POST') {
        return { ok: false, status: 405, payload: { ok: false, error: 'Method not allowed.' } };
    }

    const maxBodyBytes = options.maxBodyBytes ?? 16 * 1024;
    const contentLength = Number(req.headers['content-length'] ?? 0);
    if (Number.isFinite(contentLength) && contentLength > maxBodyBytes) {
        return { ok: false, status: 413, payload: { ok: false, error: 'Payload too large.' } };
    }

    const body = (
        typeof req.body === 'object' && req.body !== null ? req.body : {}
    ) as Record<string, unknown>;

    const honeypotField = options.honeypotField ?? 'website';
    const honeypotValue = body[honeypotField];
    if (typeof honeypotValue === 'string' && honeypotValue.trim().length > 0) {
        logger.info('Honeypot triggered', { scope: options.scope });
        return { ok: false, status: 200, payload: { ok: true } };
    }

    const minElapsedMs =
        options.spamGuard?.minElapsedMs ?? DEFAULT_SPAM_GUARD_CONFIG.minElapsedMs;
    if (typeof body.startedAt === 'number' && Number.isFinite(body.startedAt)) {
        const elapsedMs = Date.now() - body.startedAt;
        if (elapsedMs >= 0 && elapsedMs < minElapsedMs) {
            logger.warn('Submission rejected due to fast submit timing', {
                scope: options.scope,
                elapsedMs,
            });
            return {
                ok: false,
                status: 400,
                payload: {
                    ok: false,
                    error: 'Please take a moment to review your message before submitting.',
                },
            };
        }
    }

    const clientIpHash = hashClientIp(getClientIp(req), options.rateLimit?.salt);
    const allowed = await checkRateLimit(options.scope, clientIpHash, options.rateLimit);
    if (!allowed) {
        logger.warn('Rate limit exceeded', { scope: options.scope });
        return {
            ok: false,
            status: 429,
            payload: {
                ok: false,
                error: 'Too many submissions. Please wait a few minutes and try again.',
            },
        };
    }

    return { ok: true, body, clientIpHash };
}

/**
 * Creates a Firebase HTTPS v2 form handler protected by honeypot, timing, and rate limiting.
 */
export function createFormHandler(options: FormHandlerOptions) {
    return onRequest(
        {
            region: options.region ?? 'us-west1',
            cors: options.cors ?? false,
        },
        async (req, res) => {
            const guard = await runSubmissionGuards(req, options);
            if (!guard.ok) {
                res.status(guard.status).json(guard.payload);
                return;
            }

            const result = await options.onSubmit(guard.body, {
                clientIpHash: guard.clientIpHash,
            });

            if (result) {
                res.status(result.status ?? 200).json(result.payload ?? { ok: true });
                return;
            }
            res.status(200).json({ ok: true });
        }
    );
}
