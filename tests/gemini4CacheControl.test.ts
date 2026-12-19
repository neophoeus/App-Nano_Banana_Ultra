import { afterEach, describe, expect, it, vi } from 'vitest';
import { GoogleGenAI, ThinkingLevel, type HttpOptions } from '@google/genai/node';
import {
    GEMINI_4_CACHE_WRITE_OFF_EXTRA_BODY,
    buildSingleTurnCacheControlHttpOptions,
    isGemini4FamilyModel,
    toPromptGeminiThinkingLevel,
} from '../plugins/utils/geminiApiConfig';

describe('Gemini 4 family detection and single-turn cacheControl opt-out', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('matches Gemini 4 and gemini-helium family models accurately and rejects lookalikes or empty values', () => {
        expect(isGemini4FamilyModel('gemini-helium')).toBe(true);
        expect(isGemini4FamilyModel('  GEMINI-HELIUM  ')).toBe(true);
        expect(isGemini4FamilyModel('gemini-4')).toBe(true);
        expect(isGemini4FamilyModel('gemini-4-hydrogen')).toBe(true);
        expect(isGemini4FamilyModel('gemini-4-neon')).toBe(true);
        expect(isGemini4FamilyModel('gemini-4-carbon')).toBe(true);
        expect(isGemini4FamilyModel('gemini-4-argon')).toBe(true);
        expect(isGemini4FamilyModel('GEMINI-4-HYDROGEN')).toBe(true);
        expect(isGemini4FamilyModel('  gemini-4-hydrogen  ')).toBe(true);

        expect(isGemini4FamilyModel('gemini-helium2')).toBe(false);
        expect(isGemini4FamilyModel('gemini-40')).toBe(false);
        expect(isGemini4FamilyModel('gemini-40-flash')).toBe(false);
        expect(isGemini4FamilyModel('gemini-3.8-flash')).toBe(false);
        expect(isGemini4FamilyModel('gemini-3.5-flash-lite')).toBe(false);
        expect(isGemini4FamilyModel('gemini-nano-banana-3')).toBe(false);
        expect(isGemini4FamilyModel('')).toBe(false);
        expect(isGemini4FamilyModel('   ')).toBe(false);
        expect(isGemini4FamilyModel(null)).toBe(false);
        expect(isGemini4FamilyModel(undefined)).toBe(false);
    });

    it('exposes frozen GEMINI_4_CACHE_WRITE_OFF_EXTRA_BODY payload', () => {
        expect(Object.isFrozen(GEMINI_4_CACHE_WRITE_OFF_EXTRA_BODY)).toBe(true);
        expect(Object.isFrozen(GEMINI_4_CACHE_WRITE_OFF_EXTRA_BODY.cacheControl)).toBe(true);
        expect(GEMINI_4_CACHE_WRITE_OFF_EXTRA_BODY).toEqual({
            cacheControl: { mode: 'OFF' },
        });
    });

    it('builds HttpOptions for Gemini 4 and gemini-helium models and omits it for non-matching models', () => {
        expect(buildSingleTurnCacheControlHttpOptions('gemini-helium')).toEqual({
            extraBody: {
                cacheControl: { mode: 'OFF' },
            },
        });
        expect(buildSingleTurnCacheControlHttpOptions('gemini-4-hydrogen')).toEqual({
            extraBody: {
                cacheControl: { mode: 'OFF' },
            },
        });

        expect(buildSingleTurnCacheControlHttpOptions('gemini-3.5-flash-lite')).toBeUndefined();
        expect(buildSingleTurnCacheControlHttpOptions('gemini-helium2')).toBeUndefined();
        expect(buildSingleTurnCacheControlHttpOptions(null)).toBeUndefined();
        expect(buildSingleTurnCacheControlHttpOptions(undefined)).toBeUndefined();
    });

    it('maps prompt thinking levels with MINIMAL default in toPromptGeminiThinkingLevel', () => {
        expect(toPromptGeminiThinkingLevel(undefined)).toBe(ThinkingLevel.MINIMAL);
        expect(toPromptGeminiThinkingLevel('minimal')).toBe(ThinkingLevel.MINIMAL);
        expect(toPromptGeminiThinkingLevel('low')).toBe(ThinkingLevel.LOW);
        expect(toPromptGeminiThinkingLevel('medium')).toBe(ThinkingLevel.MEDIUM);
        expect(toPromptGeminiThinkingLevel('high')).toBe(ThinkingLevel.HIGH);
    });

    it('merges into existingHttpOptions immutably and returns existing options untouched for non-Gemini 4 models', () => {
        const originalExtraBody: Record<string, unknown> = { customFlag: true };
        const originalHeaders: Record<string, string> = { 'x-trace-id': 'abc-123' };
        const existingHttpOptions: HttpOptions = {
            timeout: 15000,
            headers: originalHeaders,
            extraBody: originalExtraBody,
        };

        const merged = buildSingleTurnCacheControlHttpOptions('gemini-4-hydrogen', existingHttpOptions);

        expect(merged).toEqual({
            timeout: 15000,
            headers: { 'x-trace-id': 'abc-123' },
            extraBody: {
                customFlag: true,
                cacheControl: { mode: 'OFF' },
            },
        });
        expect(merged).not.toBe(existingHttpOptions);
        expect(merged?.extraBody).not.toBe(originalExtraBody);
        expect(originalExtraBody).toEqual({ customFlag: true });
        expect('cacheControl' in originalExtraBody).toBe(false);

        const untouched = buildSingleTurnCacheControlHttpOptions('gemini-3.5-flash-lite', existingHttpOptions);
        expect(untouched).toBe(existingHttpOptions);
    });

    it('serializes root-level cacheControl.mode=OFF on the wire via real @google/genai/node for gemini-helium and gemini-4-hydrogen and omits it for gemini-3.5-flash-lite', async () => {
        const capturedRequests: Array<{ url: string; body: Record<string, unknown>; rawBody: string }> = [];

        const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
            const rawBody = typeof init?.body === 'string' ? init.body : '';
            capturedRequests.push({
                url: String(input),
                rawBody,
                body: rawBody ? (JSON.parse(rawBody) as Record<string, unknown>) : {},
            });

            return new Response(
                JSON.stringify({
                    candidates: [
                        {
                            content: {
                                parts: [{ text: 'ok' }],
                            },
                        },
                    ],
                }),
                {
                    status: 200,
                    headers: { 'content-type': 'application/json' },
                },
            );
        });

        vi.stubGlobal('fetch', fetchMock);

        const ai = new GoogleGenAI({ apiKey: 'test-key' });

        const heliumHttpOptions = buildSingleTurnCacheControlHttpOptions('gemini-helium');
        await ai.models.generateContent({
            model: 'gemini-helium',
            config: {
                ...(heliumHttpOptions ? { httpOptions: heliumHttpOptions } : {}),
                systemInstruction: 'Return concise text.',
            },
            contents: 'Hello Gemini Helium',
        });

        const g4HttpOptions = buildSingleTurnCacheControlHttpOptions('gemini-4-hydrogen');
        await ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            config: {
                ...(g4HttpOptions ? { httpOptions: g4HttpOptions } : {}),
                systemInstruction: 'Return concise text.',
            },
            contents: 'Hello Gemini 4',
        });

        const fallbackHttpOptions = buildSingleTurnCacheControlHttpOptions('gemini-3.5-flash-lite');
        await ai.models.generateContent({
            model: 'gemini-3.5-flash-lite',
            config: {
                ...(fallbackHttpOptions ? { httpOptions: fallbackHttpOptions } : {}),
                systemInstruction: 'Return concise text.',
            },
            contents: 'Hello fallback',
        });

        expect(fetchMock).toHaveBeenCalledTimes(3);
        expect(capturedRequests).toHaveLength(3);

        const heliumRequest = capturedRequests[0];
        expect(heliumRequest.url).toContain('gemini-helium');
        expect(heliumRequest.rawBody).toContain('"cacheControl":{"mode":"OFF"}');
        expect(heliumRequest.body.cacheControl).toEqual({ mode: 'OFF' });

        const g4Request = capturedRequests[1];
        expect(g4Request.url).toContain('gemini-4-hydrogen');
        expect(g4Request.rawBody).toContain('"cacheControl":{"mode":"OFF"}');
        expect(g4Request.body.cacheControl).toEqual({ mode: 'OFF' });

        const fallbackRequest = capturedRequests[2];
        expect(fallbackRequest.url).toContain('gemini-3.5-flash-lite');
        expect('cacheControl' in fallbackRequest.body).toBe(false);
        expect(fallbackRequest.rawBody).not.toContain('cacheControl');
    });
});
