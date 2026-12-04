import { describe, expect, it } from 'vitest';
import { escapeHtml, injectMetaTags } from '../src/meta/index.js';

describe('meta renderer helpers', () => {
    it('escapes HTML special characters', () => {
        expect(escapeHtml('<script>"alert"</script> & \'test\'')).toBe(
            '&lt;script&gt;&quot;alert&quot;&lt;/script&gt; &amp; &#39;test&#39;'
        );
    });

    it('replaces existing title and meta tags safely', () => {
        const input = `<!doctype html><html><head><title>Old</title><meta name="description" content="Old desc" /></head><body></body></html>`;
        const output = injectMetaTags(input, {
            title: 'New <Title>',
            description: 'Clean summary',
            url: 'https://example.com/blog/test',
            imageUrl: 'https://example.com/assets/og.jpg',
            ogType: 'article',
        });

        expect(output).toContain('<title>New &lt;Title&gt;</title>');
        expect(output).toContain('<meta property="og:type" content="article" />');
        expect(output).toContain('<meta name="twitter:card" content="summary" />');
        expect(output).not.toContain('<title>Old</title>');
    });
});
