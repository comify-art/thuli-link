import { getFirestore } from 'firebase-admin/firestore';
import * as logger from 'firebase-functions/logger';
import { onRequest } from 'firebase-functions/v2/https';

export interface RouteMeta {
    title: string;
    description: string;
    url: string;
    imageUrl: string;
    ogType: 'website' | 'article';
}

export interface StaticRouteMetaConfig {
    title: string;
    description: string;
    imagePath: string;
}

export interface DynamicMetaRendererOptions {
    region?: string;
    defaultOrigin: string;
    allowedHosts?: string[];
    defaultTitle: string;
    defaultDescription: string;
    defaultImagePath?: string;
    blogCollection?: string;
    mediaCollection?: string;
    staticRoutes?: Record<string, StaticRouteMetaConfig>;
    cacheControl?: string;
}

export function escapeHtml(value: string): string {
    return value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

export function injectMetaTags(html: string, meta: RouteMeta): string {
    const safeTitle = escapeHtml(meta.title);
    const safeDesc = escapeHtml(meta.description);
    const safeUrl = escapeHtml(meta.url);
    const safeImg = escapeHtml(meta.imageUrl);

    const tags = [
        `<title>${safeTitle}</title>`,
        `<meta name="description" content="${safeDesc}" />`,
        `<meta property="og:type" content="${meta.ogType}" />`,
        `<meta property="og:title" content="${safeTitle}" />`,
        `<meta property="og:description" content="${safeDesc}" />`,
        `<meta property="og:url" content="${safeUrl}" />`,
        `<meta property="og:image" content="${safeImg}" />`,
        `<meta name="twitter:card" content="summary" />`,
        `<meta name="twitter:title" content="${safeTitle}" />`,
        `<meta name="twitter:description" content="${safeDesc}" />`,
        `<meta name="twitter:image" content="${safeImg}" />`,
    ].join('\n    ');

    let updated = html
        .replace(/<title>[\s\S]*?<\/title>/gi, '')
        .replace(/<meta[^>]+name=["']description["'][^>]*>/gi, '')
        .replace(/<meta[^>]+property=["']og:[^"']+["'][^>]*>/gi, '')
        .replace(/<meta[^>]+name=["']twitter:[^"']+["'][^>]*>/gi, '');

    if (updated.includes('</head>')) {
        updated = updated.replace('</head>', `    ${tags}\n  </head>`);
    } else {
        updated = `${tags}\n${updated}`;
    }
    return updated;
}

/**
 * Creates a Firebase HTTPS v2 handler that injects OG/Twitter metadata for SPA routes.
 */
export function createDynamicMetaRenderer(options: DynamicMetaRendererOptions) {
    const blogCollection = options.blogCollection ?? 'blog_posts';
    const mediaCollection = options.mediaCollection ?? 'media_items';
    const defaultImagePath = options.defaultImagePath ?? '/assets/og-default.png';
    const allowedHosts = new Set(
        options.allowedHosts ?? [new URL(options.defaultOrigin).host]
    );

    return onRequest(
        {
            region: options.region ?? 'us-west1',
        },
        async (req, res) => {
            const rawHost = (req.headers['x-forwarded-host'] || req.headers.host || '')
                .toString()
                .split(',')[0]
                .trim();
            const origin =
                rawHost && allowedHosts.has(rawHost)
                    ? `https://${rawHost}`
                    : options.defaultOrigin;
            const normalizedPath = req.path.replace(/\/+$/, '') || '/';

            try {
                const indexRes = await fetch(`${origin}/index.html`);
                if (!indexRes.ok) {
                    throw new Error(`Failed to fetch index.html: ${indexRes.status}`);
                }
                let html = await indexRes.text();

                const staticMeta = options.staticRoutes?.[normalizedPath];
                if (staticMeta) {
                    html = injectMetaTags(html, {
                        title: staticMeta.title,
                        description: staticMeta.description,
                        url: `${origin}${normalizedPath}`,
                        imageUrl: `${origin}${staticMeta.imagePath}`,
                        ogType: 'website',
                    });
                } else if (normalizedPath === '/blog') {
                    html = injectMetaTags(html, {
                        title: options.defaultTitle,
                        description: options.defaultDescription,
                        url: `${origin}/blog`,
                        imageUrl: `${origin}${defaultImagePath}`,
                        ogType: 'website',
                    });
                } else if (normalizedPath.startsWith('/blog/')) {
                    const slug = decodeURIComponent(
                        normalizedPath.slice('/blog/'.length)
                    ).trim();
                    if (slug) {
                        const db = getFirestore();
                        const snap = await db
                            .collection(blogCollection)
                            .where('slug', '==', slug)
                            .limit(1)
                            .get();

                        if (!snap.empty) {
                            const post = snap.docs[0].data() as {
                                title?: string;
                                description?: string;
                                coverImageUrl?: string;
                                coverImageId?: string;
                                status?: string;
                            };

                            if (post.status === 'published') {
                                const title = post.title || options.defaultTitle;
                                const description =
                                    post.description?.trim() || options.defaultDescription;
                                const pageUrl = `${origin}/blog/${encodeURIComponent(slug)}`;

                                let imageUrl =
                                    post.coverImageUrl &&
                                    post.coverImageUrl.startsWith('http')
                                        ? post.coverImageUrl
                                        : '';
                                if (!imageUrl && post.coverImageId) {
                                    const mediaSnap = await db
                                        .collection(mediaCollection)
                                        .doc(post.coverImageId)
                                        .get();
                                    const mediaUrl = mediaSnap.data()?.url;
                                    if (
                                        typeof mediaUrl === 'string' &&
                                        mediaUrl.startsWith('http')
                                    ) {
                                        imageUrl = mediaUrl;
                                    }
                                }
                                if (!imageUrl) {
                                    imageUrl = `${origin}${defaultImagePath}`;
                                }

                                html = injectMetaTags(html, {
                                    title,
                                    description,
                                    url: pageUrl,
                                    imageUrl,
                                    ogType: 'article',
                                });
                            }
                        }
                    }
                }

                res.set(
                    'Cache-Control',
                    options.cacheControl ?? 'public, max-age=300, s-maxage=600'
                );
                res.status(200).type('text/html').send(html);
            } catch (err) {
                logger.error('Failed to render dynamic page meta', {
                    path: normalizedPath,
                    error: err instanceof Error ? err.message : String(err),
                });
                res.redirect(302, '/');
            }
        }
    );
}
