import { Modality, ThinkingLevel, type HttpOptions } from '@google/genai/node';
import { type OutputFormat, type ThinkingLevel as AppThinkingLevel } from '../../types';

export type RequestCacheControlMode = 'OFF';

export interface RequestCacheControlPayload {
    mode: RequestCacheControlMode;
}

export const GEMINI_4_CACHE_WRITE_OFF_EXTRA_BODY: Readonly<{
    cacheControl: Readonly<RequestCacheControlPayload>;
}> = Object.freeze({
    cacheControl: Object.freeze({
        mode: 'OFF' as const,
    }),
});

const GEMINI_4_FAMILY_MODEL_PATTERN = /^(?:gemini-4(?:-|$)|gemini-helium(?:-|$))/i;

/**
 * Identifies whether the given model identifier belongs to the Gemini 4 / gemini-helium family
 * (e.g., gemini-4, gemini-4-hydrogen, gemini-4-neon, gemini-4-carbon, gemini-4-argon, gemini-helium).
 */
export function isGemini4FamilyModel(model?: string | null): boolean {
    if (typeof model !== 'string') {
        return false;
    }

    const normalized = model.trim();
    if (!normalized) {
        return false;
    }

    return GEMINI_4_FAMILY_MODEL_PATTERN.test(normalized);
}

/**
 * Builds HttpOptions with root-level `cacheControl: { mode: 'OFF' }` for stateless single-turn
 * Gemini 4 calls so automatic implicit cache writes are opted out without mutating existing options.
 * Returns `existingHttpOptions` untouched for non-Gemini 4 models (e.g. gemini-3.5-flash-lite).
 */
export function buildSingleTurnCacheControlHttpOptions(
    model?: string | null,
    existingHttpOptions?: HttpOptions,
): HttpOptions | undefined {
    if (!isGemini4FamilyModel(model)) {
        return existingHttpOptions;
    }

    return {
        ...(existingHttpOptions ?? {}),
        extraBody: {
            ...(existingHttpOptions?.extraBody ?? {}),
            cacheControl: {
                ...GEMINI_4_CACHE_WRITE_OFF_EXTRA_BODY.cacheControl,
            },
        },
    };
}

export function toGeminiThinkingLevel(thinkingLevel: AppThinkingLevel): ThinkingLevel | undefined {
    switch (thinkingLevel) {
        case 'minimal':
            return ThinkingLevel.MINIMAL;
        case 'medium':
            return ThinkingLevel.MEDIUM;
        case 'high':
            return ThinkingLevel.HIGH;
        default:
            return undefined;
    }
}

export function toPromptGeminiThinkingLevel(thinkingLevel?: string): ThinkingLevel {
    switch (thinkingLevel) {
        case 'low':
            return ThinkingLevel.LOW;
        case 'medium':
            return ThinkingLevel.MEDIUM;
        case 'high':
            return ThinkingLevel.HIGH;
        case 'minimal':
        default:
            return ThinkingLevel.MINIMAL;
    }
}

export function buildGeminiResponseModalities(
    outputFormat: OutputFormat | undefined,
    requiresTextResponse: boolean,
): string[] {
    if (outputFormat === 'images-and-text' || requiresTextResponse) {
        return [Modality.IMAGE, Modality.TEXT];
    }

    return [Modality.IMAGE];
}
