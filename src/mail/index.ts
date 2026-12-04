import { FieldValue } from 'firebase-admin/firestore';
import * as logger from 'firebase-functions/logger';
import { defineSecret, defineString } from 'firebase-functions/params';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import * as nodemailer from 'nodemailer';
import { sanitizeHeaderValue } from '../forms/index.js';

export interface MailMessage {
    subject?: string;
    text?: string;
    html?: string;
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
