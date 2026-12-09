import { describe, expect, it } from 'vitest';
import { MODEL_CAPABILITIES } from '../constants';
import {
    buildGroundingToolConfig,
    deriveGroundingMode,
    getAvailableGroundingModes,
    getGroundingFlagsFromMode,
} from '../utils/groundingMode';

describe('capability truth', () => {
    it('allows image-plus-text output across all image generation models', () => {
        expect(MODEL_CAPABILITIES['gemini-nano-banana-3'].outputFormats).toContain('images-and-text');
        expect(MODEL_CAPABILITIES['gemini-3.1-flash-image'].outputFormats).toContain('images-and-text');
        expect(MODEL_CAPABILITIES['gemini-3-pro-image'].outputFormats).toContain('images-and-text');
        expect(MODEL_CAPABILITIES['gemini-2.5-flash-image'].outputFormats).toContain('images-and-text');
    });

    it('marks gemini-3-pro-image as supporting standard Google Search grounding', () => {
        expect(MODEL_CAPABILITIES['gemini-3-pro-image'].supportsGoogleSearch).toBe(true);
        expect(MODEL_CAPABILITIES['gemini-3-pro-image'].supportsImageSearch).toBe(false);
    });

    it('marks gemini-nano-banana-3 and 2.1 as not supporting temperature parameter while keeping it on other models', () => {
        expect(MODEL_CAPABILITIES['gemini-nano-banana-3'].supportsTemperature).toBe(false);
        expect(MODEL_CAPABILITIES['gemini-nano-banana-2.1'].supportsTemperature).toBe(false);
        expect(MODEL_CAPABILITIES['gemini-3.1-flash-image'].supportsTemperature).toBe(true);
        expect(MODEL_CAPABILITIES['gemini-3-pro-image'].supportsTemperature).toBe(true);
        expect(MODEL_CAPABILITIES['gemini-2.5-flash-image'].supportsTemperature).toBe(true);
    });

    it('configures gemini-nano-banana-3 with native 1K/2K, 8K support, preferred 2K, native alpha, and creative directives', () => {
        const nb3 = MODEL_CAPABILITIES['gemini-nano-banana-3'];
        expect(nb3.supportedSizes).toEqual(['1K', '2K', '4K', '8K']);
        expect(nb3.nativeSizes).toEqual(['1K', '2K']);
        expect(nb3.preferredSize).toBe('2K');
        expect(nb3.supportsNativeAlpha).toBe(true);
        expect(nb3.supportsCreativeDirectives).toBe(true);
        expect(nb3.thinkingLevels).toEqual(['minimal', 'medium', 'high']);
    });

    it('treats Gemini 3 image models as thought-summary capable and keeps 2.5 flash image disabled', () => {
        expect(MODEL_CAPABILITIES['gemini-3.1-flash-image'].supportsIncludeThoughts).toBe(true);
        expect(MODEL_CAPABILITIES['gemini-3-pro-image'].supportsIncludeThoughts).toBe(true);
        expect(MODEL_CAPABILITIES['gemini-2.5-flash-image'].supportsIncludeThoughts).toBe(false);
    });

    it('only exposes configurable thinking levels on gemini-3.1-flash-image', () => {
        expect(MODEL_CAPABILITIES['gemini-3.1-flash-image'].thinkingLevels).toEqual(['minimal', 'high']);
        expect(MODEL_CAPABILITIES['gemini-3-pro-image'].thinkingLevels).toEqual(['disabled']);
        expect(MODEL_CAPABILITIES['gemini-2.5-flash-image'].thinkingLevels).toEqual(['disabled']);
    });

    it('does not expose a structured-output capability flag on current image generation paths', () => {
        expect('supportsStructuredOutputs' in MODEL_CAPABILITIES['gemini-3.1-flash-image']).toBe(false);
        expect('supportsStructuredOutputs' in MODEL_CAPABILITIES['gemini-3-pro-image']).toBe(false);
        expect('supportsStructuredOutputs' in MODEL_CAPABILITIES['gemini-2.5-flash-image']).toBe(false);
    });

    it('assembles image-only search without silently bundling web search', () => {
        expect(buildGroundingToolConfig('image-search')).toEqual({
            googleSearch: {
                searchTypes: {
                    imageSearch: {},
                },
            },
        });
    });

    it('reports the correct grounding mode for each search combination', () => {
        expect(deriveGroundingMode(false, false)).toBe('off');
        expect(deriveGroundingMode(true, false)).toBe('google-search');
        expect(deriveGroundingMode(false, true)).toBe('image-search');
        expect(deriveGroundingMode(true, true)).toBe('google-search-plus-image-search');
    });

    it('derives grounding flags and available mode options explicitly', () => {
        expect(getGroundingFlagsFromMode('google-search-plus-image-search')).toEqual({
            googleSearch: true,
            imageSearch: true,
        });
        expect(getAvailableGroundingModes(MODEL_CAPABILITIES['gemini-3.1-flash-image'])).toEqual([
            'off',
            'google-search',
            'image-search',
            'google-search-plus-image-search',
        ]);
        expect(getAvailableGroundingModes(MODEL_CAPABILITIES['gemini-3-pro-image'])).toEqual(['off', 'google-search']);
    });
});
