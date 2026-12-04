import { describe, expect, it } from 'vitest';
import {
    CONTRACT_VERSION,
    isLikelyGibberishText,
    isValidEmail,
} from '../src/contracts/index.js';

describe('contracts', () => {
    it('exposes contract version 1', () => {
        expect(CONTRACT_VERSION).toBe(1);
    });

    it('validates normal emails and rejects dot-stuffed gmail addresses', () => {
        expect(isValidEmail('founder@example.com')).toBe(true);
        expect(isValidEmail('first.last@gmail.com')).toBe(true);
        expect(isValidEmail('a.b.c.d.e.f.g@gmail.com')).toBe(false);
        expect(isValidEmail('not-an-email')).toBe(false);
    });

    it('rejects single-token gibberish and accepts normal multi-word notes', () => {
        expect(isLikelyGibberishText('sMxgTrsZErpapwCoXZKa')).toBe(true);
        expect(isLikelyGibberishText('hello')).toBe(true);
        expect(
            isLikelyGibberishText('Interested in building a developer tool for teams.')
        ).toBe(false);
        expect(
            isLikelyGibberishText('See our project at https://example.com/aBcDeFgHiJkLmNoPqR')
        ).toBe(false);
    });
});
