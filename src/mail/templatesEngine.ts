import { FieldValue, type Firestore } from 'firebase-admin/firestore';

export type EmailTemplateCategory = string;

export interface EmailTemplateLayout {
    title?: string;
    subtitle?: string;
    preheader?: string;
    ctaLabel?: string;
    ctaUrlParam?: string;
    rawUrlParam?: string;
    footerNote?: string;
}

export interface EmailTemplateDoc {
    id: string;
    name: string;
    category: EmailTemplateCategory;
    description?: string;
    subjectTemplate: string;
    textTemplate: string;
    bodyHtmlTemplate: string;
    layout?: EmailTemplateLayout;
    allowedParams: string[];
    rawHtmlParams?: string[];
    sampleParams?: Record<string, string>;
    version: number;
    updatedAt?: string | null;
    updatedBy?: string | null;
}

export interface EmailTemplateListItem extends EmailTemplateDoc {
    source: 'db' | 'default';
}

export interface EmailTemplateRevision {
    version: number;
    templateId: string;
    name: string;
    category: EmailTemplateCategory;
    subjectTemplate: string;
    textTemplate: string;
    bodyHtmlTemplate: string;
    layout?: EmailTemplateLayout;
    allowedParams: string[];
    rawHtmlParams?: string[];
    updatedAt: string | null;
    updatedBy: string;
    action: 'save' | 'reset' | 'rollback';
}

export interface EmailThemeConfig {
    brandName: string;
    brandUrl: string;
    contactEmail: string;
    headerBg: string;
    headerAccentBorder: string;
    eyebrowColor: string;
    ctaBg: string;
    ctaGradient: string;
    linkColor: string;
    defaultSubtitle: string;
}

export interface RenderedEmailTemplateResult {
    subject: string;
    text: string;
    html: string;
}

export interface RenderLayoutOptions {
    theme?: Partial<EmailThemeConfig>;
    title: string;
    subtitle?: string;
    preheader?: string;
    bodyHtml: string;
    bannerHtml?: string;
    cta?: {
        label: string;
        url: string;
    };
    rawUrl?: string;
    footerNote?: string;
}

export const DEFAULT_EMAIL_THEME: EmailThemeConfig = {
    brandName: 'Notification',
    brandUrl: 'https://example.com',
    contactEmail: 'support@example.com',
    headerBg: '#0b0f19',
    headerAccentBorder: '#d97706',
    eyebrowColor: '#f59e0b',
    ctaBg: '#d97706',
    ctaGradient: 'linear-gradient(135deg, #f59e0b 0%, #d97706 100%)',
    linkColor: '#d97706',
    defaultSubtitle: '',
};

/**
 * Escapes HTML special characters to prevent broken email layouts or markup injection
 * from user-supplied parameters.
 */
export function escapeHtml(value: string): string {
    return value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

/**
 * Extracts all `{{param}}` placeholder names referenced in one or more template strings.
 */
export function extractTemplateParams(...templates: string[]): string[] {
    const found = new Set<string>();
    const regex = /\{\{([a-zA-Z0-9_]+)\}\}/g;
    for (const tpl of templates) {
        if (!tpl) continue;
        let match: RegExpExecArray | null;
        while ((match = regex.exec(tpl)) !== null) {
            found.add(match[1]);
        }
    }
    return Array.from(found);
}

/**
 * Returns any `{{param}}` placeholders used in the template that are not in `allowedParams`.
 */
export function validateTemplateParams(
    allowedParams: string[],
    ...templates: string[]
): { valid: boolean; unknownParams: string[] } {
    const allowed = new Set(allowedParams);
    const used = extractTemplateParams(...templates);
    const unknownParams = used.filter((key) => !allowed.has(key));
    return {
        valid: unknownParams.length === 0,
        unknownParams,
    };
}

/**
 * Replaces `{{key}}` placeholders with values from `variables`.
 * When `escapeValues` is true, all values are HTML-escaped unless their key is listed in `rawHtmlParams`.
 */
export function renderTemplateString(
    templateString: string,
    variables: Record<string, string>,
    options?: {
        escapeValues?: boolean;
        rawHtmlParams?: string[];
    }
): string {
    const escapeValues = options?.escapeValues ?? false;
    const rawSet = new Set(options?.rawHtmlParams || []);

    return templateString.replace(/\{\{([a-zA-Z0-9_]+)\}\}/g, (_, key: string) => {
        const rawVal = variables[key];
        if (rawVal === undefined) return '';
        if (escapeValues && !rawSet.has(key)) {
            return escapeHtml(rawVal);
        }
        return rawVal;
    });
}

/**
 * Mobile-safe shared email layout shell (Option B).
 * Enforces single outer gutter, <= 16px horizontal padding on <= 620px viewports,
 * and overflow-wrap on long URLs/codes to prevent padding bleed or horizontal scroll.
 */
export function renderMobileSafeEmailLayout(options: RenderLayoutOptions): string {
    const theme: EmailThemeConfig = {
        ...DEFAULT_EMAIL_THEME,
        ...(options.theme || {}),
    };

    const {
        title,
        subtitle = theme.defaultSubtitle,
        preheader = title,
        bodyHtml,
        bannerHtml = '',
        cta,
        rawUrl,
        footerNote = `If you didn't request this email or have any questions, please contact us at ${theme.contactEmail}.`,
    } = options;

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(title)}</title>
  <style>
    body { margin: 0; padding: 0; background-color: #f1f5f9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; -webkit-font-smoothing: antialiased; }
    table { border-collapse: separate; }
    a { color: ${theme.linkColor}; text-decoration: none; }
    @media only screen and (max-width: 620px) {
      .email-body-wrap { padding: 8px 0 !important; }
      .email-outer-cell { padding: 0 8px !important; }
      .email-container { width: 100% !important; border-radius: 12px !important; }
      .header-padding { padding: 20px 16px !important; }
      .content-padding { padding: 20px 16px !important; }
      .footer-padding { padding: 16px !important; }
      .email-cta-btn { display: block !important; width: 100% !important; box-sizing: border-box !important; text-align: center !important; padding: 14px 16px !important; }
    }
  </style>
</head>
<body class="email-body-wrap" style="margin: 0; padding: 20px 0; background-color: #f1f5f9;">
  <span style="display: none; font-size: 1px; color: #f1f5f9; line-height: 1px; max-height: 0px; max-width: 0px; opacity: 0; overflow: hidden;">
    ${escapeHtml(preheader)}
  </span>

  <center>
    <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="table-layout: fixed;">
      <tr>
        <td class="email-outer-cell" align="center" style="padding: 0 12px;">
          <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="600" class="email-container" style="max-width: 600px; width: 100%; background-color: #ffffff; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 12px rgba(15, 23, 42, 0.05);">
            ${bannerHtml}
            <tr>
              <td class="header-padding" style="background-color: ${theme.headerBg}; padding: 28px 32px; border-bottom: 3px solid ${theme.headerAccentBorder}; text-align: left;">
                <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%">
                  <tr>
                    <td>
                      <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.12em; color: ${theme.eyebrowColor}; margin-bottom: 4px;">
                        ${escapeHtml(theme.brandName)}
                      </div>
                      <h1 style="margin: 0; font-size: 21px; font-weight: 700; color: #ffffff; letter-spacing: -0.02em; line-height: 1.25;">
                        ${escapeHtml(title)}
                      </h1>
                      ${subtitle ? `
                      <div style="font-size: 13px; color: #94a3b8; margin-top: 4px;">
                        ${escapeHtml(subtitle)}
                      </div>` : ''}
                    </td>
                  </tr>
                </table>
              </td>
            </tr>

            <tr>
              <td class="content-padding" style="padding: 28px 32px 24px 32px; color: #334155; font-size: 15px; line-height: 1.6; text-align: left;">
                ${bodyHtml}

                ${cta && cta.url ? `
                <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="margin: 26px 0 20px 0;">
                  <tr>
                    <td align="center">
                      <a href="${escapeHtml(cta.url)}" target="_blank" class="email-cta-btn" style="background-color: ${theme.ctaBg}; background-image: ${theme.ctaGradient}; color: #ffffff; padding: 13px 28px; font-size: 15px; font-weight: 700; text-decoration: none; border-radius: 10px; display: inline-block; max-width: 100%; box-sizing: border-box; letter-spacing: -0.01em; box-shadow: 0 4px 12px rgba(217, 119, 6, 0.28);">
                        ${escapeHtml(cta.label)}
                      </a>
                    </td>
                  </tr>
                </table>` : ''}

                ${rawUrl ? `
                <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px 14px; margin: 18px 0; word-break: break-word; overflow-wrap: anywhere; font-size: 12px; color: #64748b; font-family: monospace;">
                  <span style="display: block; font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.05em; color: #475569; margin-bottom: 4px;">Direct Link:</span>
                  <a href="${escapeHtml(rawUrl)}" target="_blank" style="color: ${theme.linkColor}; text-decoration: underline; word-break: break-word; overflow-wrap: anywhere;">${escapeHtml(rawUrl)}</a>
                </div>` : ''}

                <div style="margin-top: 24px; padding-top: 18px; border-top: 1px solid #f1f5f9; font-size: 12.5px; color: #64748b; line-height: 1.5;">
                  ${escapeHtml(footerNote)}
                </div>
              </td>
            </tr>

            <tr>
              <td class="footer-padding" style="background-color: #f8fafc; padding: 18px 32px; border-top: 1px solid #e2e8f0; text-align: center;">
                <div style="font-size: 12px; font-weight: 600; color: #475569; margin-bottom: 4px;">
                  <a href="${theme.brandUrl}" target="_blank" style="color: ${theme.linkColor}; text-decoration: none;">${escapeHtml(theme.brandName)}</a>
                </div>
                <div style="font-size: 11.5px; color: #94a3b8;">
                  Contact: <a href="mailto:${theme.contactEmail}" style="color: #64748b; text-decoration: none;">${theme.contactEmail}</a>
                </div>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </center>
</body>
</html>`;
}

/**
 * Renders a complete email (subject, text, html) from an EmailTemplateDoc and variables.
 */
export function renderEmailFromDoc(
    doc: EmailTemplateDoc,
    variables: Record<string, string>,
    options?: {
        theme?: Partial<EmailThemeConfig>;
        bannerHtml?: string;
    }
): RenderedEmailTemplateResult {
    const rawHtmlParams = doc.rawHtmlParams || [];

    const subject = renderTemplateString(doc.subjectTemplate, variables, { escapeValues: false });
    const text = renderTemplateString(doc.textTemplate, variables, { escapeValues: false });
    const bodyHtml = renderTemplateString(doc.bodyHtmlTemplate, variables, {
        escapeValues: true,
        rawHtmlParams,
    });

    const layout = doc.layout || {};
    const title = renderTemplateString(layout.title || doc.name, variables, { escapeValues: false });
    const subtitle = layout.subtitle
        ? renderTemplateString(layout.subtitle, variables, { escapeValues: false })
        : undefined;
    const preheader = layout.preheader
        ? renderTemplateString(layout.preheader, variables, { escapeValues: false })
        : title;
    const footerNote = layout.footerNote
        ? renderTemplateString(layout.footerNote, variables, { escapeValues: false })
        : undefined;

    const ctaUrl = layout.ctaUrlParam ? variables[layout.ctaUrlParam] || '' : '';
    const rawUrl = layout.rawUrlParam ? variables[layout.rawUrlParam] || '' : '';

    const html = renderMobileSafeEmailLayout({
        theme: options?.theme,
        title,
        subtitle,
        preheader,
        bodyHtml,
        bannerHtml: options?.bannerHtml,
        cta: layout.ctaLabel && ctaUrl ? { label: layout.ctaLabel, url: ctaUrl } : undefined,
        rawUrl: rawUrl || undefined,
        footerNote,
    });

    return { subject, text, html };
}

export interface TemplateActor {
    uid?: string;
    email?: string | null;
}

export interface FirestoreTemplateStoreOptions {
    collectionName?: string;
    revisionsSubcollection?: string;
    auditLogsCollection?: string;
    cacheTtlMs?: number;
}

/**
 * Firestore-backed email template store with TTL cache, code-default fallback,
 * parameter validation, immutable revision snapshots, and optional audit logging.
 */
export class FirestoreEmailTemplateStore {
    private cache = new Map<string, { doc: EmailTemplateDoc | null; expiresAt: number }>();
    private readonly collectionName: string;
    private readonly revisionsSubcollection: string;
    private readonly auditLogsCollection: string;
    private readonly cacheTtlMs: number;

    constructor(
        private readonly db: Firestore,
        options?: FirestoreTemplateStoreOptions
    ) {
        this.collectionName = options?.collectionName || 'email_templates';
        this.revisionsSubcollection = options?.revisionsSubcollection || 'revisions';
        this.auditLogsCollection = options?.auditLogsCollection || 'audit_logs';
        this.cacheTtlMs = options?.cacheTtlMs ?? 60_000;
    }

    invalidateCache(templateId?: string): void {
        if (templateId) {
            this.cache.delete(templateId);
        } else {
            this.cache.clear();
        }
    }

    async getTemplate(
        templateId: string,
        fallback: EmailTemplateDoc
    ): Promise<{ template: EmailTemplateDoc; source: 'db' | 'default' }> {
        const now = Date.now();
        const cached = this.cache.get(templateId);
        if (cached && cached.expiresAt > now) {
            return cached.doc
                ? { template: cached.doc, source: 'db' }
                : { template: fallback, source: 'default' };
        }

        try {
            const snap = await this.db.collection(this.collectionName).doc(templateId).get();
            if (!snap.exists) {
                this.cache.set(templateId, { doc: null, expiresAt: now + this.cacheTtlMs });
                return { template: fallback, source: 'default' };
            }

            const data = snap.data() || {};
            const merged: EmailTemplateDoc = {
                ...fallback,
                name: typeof data.name === 'string' && data.name.trim() ? data.name : fallback.name,
                description:
                    typeof data.description === 'string' ? data.description : fallback.description,
                subjectTemplate:
                    typeof data.subjectTemplate === 'string' && data.subjectTemplate.trim()
                        ? data.subjectTemplate
                        : fallback.subjectTemplate,
                textTemplate:
                    typeof data.textTemplate === 'string' && data.textTemplate.trim()
                        ? data.textTemplate
                        : fallback.textTemplate,
                bodyHtmlTemplate:
                    typeof data.bodyHtmlTemplate === 'string' && data.bodyHtmlTemplate.trim()
                        ? data.bodyHtmlTemplate
                        : fallback.bodyHtmlTemplate,
                layout: data.layout ? { ...fallback.layout, ...data.layout } : fallback.layout,
                version: typeof data.version === 'number' ? data.version : fallback.version,
                updatedAt: data.updatedAt?.toDate ? data.updatedAt.toDate().toISOString() : null,
                updatedBy: typeof data.updatedBy === 'string' ? data.updatedBy : null,
            };

            this.cache.set(templateId, { doc: merged, expiresAt: now + this.cacheTtlMs });
            return { template: merged, source: 'db' };
        } catch (err) {
            console.warn(`[EmailTemplateStore] Failed to load "${templateId}", using default:`, err);
            return { template: fallback, source: 'default' };
        }
    }

    async listTemplates(defaults: EmailTemplateDoc[]): Promise<EmailTemplateListItem[]> {
        const snap = await this.db.collection(this.collectionName).get();
        const dbDocs = new Map<string, FirebaseFirestore.DocumentData>();
        for (const doc of snap.docs) {
            dbDocs.set(doc.id, doc.data());
        }

        return defaults.map((fallback) => {
            const data = dbDocs.get(fallback.id);
            if (!data) {
                return { ...fallback, source: 'default' };
            }
            return {
                ...fallback,
                name: typeof data.name === 'string' && data.name.trim() ? data.name : fallback.name,
                description:
                    typeof data.description === 'string' ? data.description : fallback.description,
                subjectTemplate:
                    typeof data.subjectTemplate === 'string' ? data.subjectTemplate : fallback.subjectTemplate,
                textTemplate:
                    typeof data.textTemplate === 'string' ? data.textTemplate : fallback.textTemplate,
                bodyHtmlTemplate:
                    typeof data.bodyHtmlTemplate === 'string'
                        ? data.bodyHtmlTemplate
                        : fallback.bodyHtmlTemplate,
                layout: data.layout ? { ...fallback.layout, ...data.layout } : fallback.layout,
                version: typeof data.version === 'number' ? data.version : fallback.version,
                updatedAt: data.updatedAt?.toDate ? data.updatedAt.toDate().toISOString() : null,
                updatedBy: typeof data.updatedBy === 'string' ? data.updatedBy : null,
                source: 'db',
            };
        });
    }

    async saveTemplate(
        templateId: string,
        updates: {
            name?: string;
            description?: string;
            subjectTemplate: string;
            textTemplate: string;
            bodyHtmlTemplate: string;
            layout?: EmailTemplateDoc['layout'];
        },
        fallback: EmailTemplateDoc,
        actor: TemplateActor
    ): Promise<EmailTemplateListItem> {
        const validation = validateTemplateParams(
            fallback.allowedParams,
            updates.subjectTemplate,
            updates.textTemplate,
            updates.bodyHtmlTemplate,
            updates.layout?.title || '',
            updates.layout?.subtitle || '',
            updates.layout?.preheader || '',
            updates.layout?.footerNote || ''
        );

        if (!validation.valid) {
            throw new Error(
                `Template references unsupported parameters: ${validation.unknownParams.join(', ')}`
            );
        }

        const docRef = this.db.collection(this.collectionName).doc(templateId);
        const existingSnap = await docRef.get();
        const actorLabel = actor.email || actor.uid || 'admin';

        let nextVersion = 1;
        if (existingSnap.exists) {
            const prev = existingSnap.data()!;
            const prevVersion = typeof prev.version === 'number' ? prev.version : 1;
            nextVersion = prevVersion + 1;

            await docRef.collection(this.revisionsSubcollection).doc(String(prevVersion)).set({
                version: prevVersion,
                templateId,
                name: prev.name || fallback.name,
                category: prev.category || fallback.category,
                subjectTemplate: prev.subjectTemplate || fallback.subjectTemplate,
                textTemplate: prev.textTemplate || fallback.textTemplate,
                bodyHtmlTemplate: prev.bodyHtmlTemplate || fallback.bodyHtmlTemplate,
                layout: prev.layout || fallback.layout || null,
                allowedParams: fallback.allowedParams,
                rawHtmlParams: fallback.rawHtmlParams || [],
                updatedAt: prev.updatedAt || FieldValue.serverTimestamp(),
                updatedBy: prev.updatedBy || 'system',
                action: 'save',
            });
        }

        const payload = {
            id: templateId,
            name: updates.name?.trim() || fallback.name,
            category: fallback.category,
            description: updates.description ?? fallback.description ?? '',
            subjectTemplate: updates.subjectTemplate,
            textTemplate: updates.textTemplate,
            bodyHtmlTemplate: updates.bodyHtmlTemplate,
            layout: updates.layout ? { ...fallback.layout, ...updates.layout } : (fallback.layout || {}),
            allowedParams: fallback.allowedParams,
            rawHtmlParams: fallback.rawHtmlParams || [],
            version: nextVersion,
            updatedAt: FieldValue.serverTimestamp(),
            updatedBy: actorLabel,
        };

        await docRef.set(payload);
        await this.writeAuditLog('EMAIL_TEMPLATE_UPDATED', templateId, actor, {
            version: nextVersion,
        });

        this.invalidateCache(templateId);
        return {
            ...fallback,
            ...payload,
            updatedAt: new Date().toISOString(),
            updatedBy: actorLabel,
            source: 'db',
        };
    }

    async resetTemplate(
        templateId: string,
        fallback: EmailTemplateDoc,
        actor: TemplateActor
    ): Promise<EmailTemplateListItem> {
        const docRef = this.db.collection(this.collectionName).doc(templateId);
        const existingSnap = await docRef.get();

        if (existingSnap.exists) {
            const prev = existingSnap.data()!;
            const prevVersion = typeof prev.version === 'number' ? prev.version : 1;
            await docRef.collection(this.revisionsSubcollection).doc(String(prevVersion)).set({
                version: prevVersion,
                templateId,
                name: prev.name || fallback.name,
                category: prev.category || fallback.category,
                subjectTemplate: prev.subjectTemplate || fallback.subjectTemplate,
                textTemplate: prev.textTemplate || fallback.textTemplate,
                bodyHtmlTemplate: prev.bodyHtmlTemplate || fallback.bodyHtmlTemplate,
                layout: prev.layout || fallback.layout || null,
                allowedParams: fallback.allowedParams,
                rawHtmlParams: fallback.rawHtmlParams || [],
                updatedAt: prev.updatedAt || FieldValue.serverTimestamp(),
                updatedBy: prev.updatedBy || 'system',
                action: 'reset',
            });
            await docRef.delete();
        }

        await this.writeAuditLog('EMAIL_TEMPLATE_RESET', templateId, actor, {});
        this.invalidateCache(templateId);

        return { ...fallback, source: 'default' };
    }

    async listRevisions(templateId: string): Promise<EmailTemplateRevision[]> {
        const snap = await this.db
            .collection(this.collectionName)
            .doc(templateId)
            .collection(this.revisionsSubcollection)
            .orderBy('version', 'desc')
            .limit(20)
            .get();

        return snap.docs.map((d) => {
            const data = d.data();
            return {
                version: Number(data.version || d.id),
                templateId: data.templateId || templateId,
                name: data.name || templateId,
                category: data.category || 'user',
                subjectTemplate: data.subjectTemplate || '',
                textTemplate: data.textTemplate || '',
                bodyHtmlTemplate: data.bodyHtmlTemplate || '',
                layout: data.layout || undefined,
                allowedParams: Array.isArray(data.allowedParams) ? data.allowedParams : [],
                rawHtmlParams: Array.isArray(data.rawHtmlParams) ? data.rawHtmlParams : [],
                updatedAt: data.updatedAt?.toDate ? data.updatedAt.toDate().toISOString() : null,
                updatedBy: data.updatedBy || 'unknown',
                action: data.action || 'save',
            };
        });
    }

    async rollbackTemplate(
        templateId: string,
        targetVersion: number,
        fallback: EmailTemplateDoc,
        actor: TemplateActor
    ): Promise<EmailTemplateListItem> {
        const revSnap = await this.db
            .collection(this.collectionName)
            .doc(templateId)
            .collection(this.revisionsSubcollection)
            .doc(String(targetVersion))
            .get();

        if (!revSnap.exists) {
            throw new Error(`Revision v${targetVersion} not found for template "${templateId}".`);
        }

        const rev = revSnap.data()!;
        const saved = await this.saveTemplate(
            templateId,
            {
                name: rev.name,
                subjectTemplate: rev.subjectTemplate,
                textTemplate: rev.textTemplate,
                bodyHtmlTemplate: rev.bodyHtmlTemplate,
                layout: rev.layout,
            },
            fallback,
            actor
        );

        await this.writeAuditLog('EMAIL_TEMPLATE_ROLLBACK', templateId, actor, {
            restoredFromVersion: targetVersion,
            newVersion: saved.version,
        });

        return saved;
    }

    private async writeAuditLog(
        action: string,
        templateId: string,
        actor: TemplateActor,
        details: Record<string, unknown>
    ): Promise<void> {
        try {
            await this.db.collection(this.auditLogsCollection).add({
                action,
                targetType: 'email_template',
                targetId: templateId,
                actorUid: actor.uid || null,
                actorEmail: actor.email || null,
                details,
                createdAt: FieldValue.serverTimestamp(),
            });
        } catch (err) {
            console.warn('[EmailTemplateStore] Non-fatal audit log write failure:', err);
        }
    }
}
