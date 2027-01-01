import { describe, it, expect } from 'vitest';
import {
    escapeHtml,
    validateTemplateParams,
    renderTemplateString,
    renderEmailFromDoc,
    type EmailTemplateDoc,
} from './templatesEngine.js';

describe('thuli-link mail templatesEngine', () => {
    it('escapes HTML special characters in standard parameters', () => {
        expect(escapeHtml('<script>"alert"</script> & \'test\'')).toBe(
            '&lt;script&gt;&quot;alert&quot;&lt;/script&gt; &amp; &#039;test&#039;'
        );
    });

    it('validates allowed parameters across template fields', () => {
        const res = validateTemplateParams(
            ['name', 'company'],
            'Hello {{name}} from {{company}}',
            'Bad {{secretEmail}}'
        );
        expect(res.valid).toBe(false);
        expect(res.unknownParams).toEqual(['secretEmail']);
    });

    it('escapes body params while allowing rawHtmlParams allowlist', () => {
        const doc: EmailTemplateDoc = {
            id: 'welcome',
            name: 'Welcome',
            category: 'user',
            subjectTemplate: 'Welcome {{name}}',
            textTemplate: 'Hi {{name}}',
            bodyHtmlTemplate: '<p>Hi {{name}}</p>{{badgeHtml}}',
            layout: {
                title: 'Welcome',
                ctaLabel: 'Open',
                ctaUrlParam: 'url',
            },
            allowedParams: ['name', 'badgeHtml', 'url'],
            rawHtmlParams: ['badgeHtml'],
            version: 1,
        };

        const rendered = renderEmailFromDoc(
            doc,
            {
                name: '<b>Alex</b>',
                badgeHtml: '<span class="badge">Active</span>',
                url: 'https://example.com',
            },
            {
                theme: {
                    brandName: 'Example Corp',
                    brandUrl: 'https://example.com',
                    contactEmail: 'hello@example.com',
                },
            }
        );

        expect(rendered.subject).toBe('Welcome <b>Alex</b>');
        expect(rendered.html).toContain('&lt;b&gt;Alex&lt;/b&gt;');
        expect(rendered.html).toContain('<span class="badge">Active</span>');
        expect(rendered.html).toContain('@media only screen and (max-width: 620px)');
        expect(rendered.html).toContain('Example Corp');
    });

    it('strips missing placeholders cleanly', () => {
        expect(renderTemplateString('Hi {{missing}}!', {}, { escapeValues: true })).toBe('Hi !');
    });
});
