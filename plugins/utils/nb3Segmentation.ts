import type { GoogleGenAI } from '@google/genai/node';
import type { OptimizationMode } from '../../types';
import type { ApiClientLookupOptions } from './apiKeyRouter';
import { cleanResponseText } from './apiHelpers';
import { buildSingleTurnCacheControlHttpOptions } from './geminiApiConfig';
import { resolveInlineImageInput } from './imageReferences';
import { executePromptToolWithFallback } from './promptHelpers';

const ALLOWED_SEGMENT_IMAGE_MIMES = new Set([
    'image/png',
    'image/jpeg',
    'image/webp',
    'image/gif',
    'image/heic',
    'image/heif',
]);

const MAX_SEGMENT_QUERY_LENGTH = 240;
const MAX_SEGMENT_OBJECTS = 16;
const MAX_POLYGON_VERTICES = 512;

export interface Nb3SegmentPoint {
    x: number;
    y: number;
}

export interface Nb3SegmentedObject {
    label: string;
    box2d: [number, number, number, number];
    polygon: Array<[number, number]>;
}

export interface Nb3SegmentResponse {
    objects: Nb3SegmentedObject[];
    model?: string;
}

export interface Nb3SegmentRequestError extends Error {
    status: number;
}

function createBadRequestError(message: string): Nb3SegmentRequestError {
    const err = new Error(message) as Nb3SegmentRequestError;
    err.status = 400;
    return err;
}

function clampCoord(value: unknown): number {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
        return 0;
    }
    return Math.max(0, Math.min(1000, Math.round(value * 10) / 10));
}

function parseBox2d(raw: unknown): [number, number, number, number] | null {
    if (!Array.isArray(raw) || raw.length !== 4) {
        return null;
    }
    if (!raw.every((n) => typeof n === 'number' && Number.isFinite(n))) {
        return null;
    }
    const yMin = clampCoord(Math.min(raw[0], raw[2]));
    const xMin = clampCoord(Math.min(raw[1], raw[3]));
    const yMax = clampCoord(Math.max(raw[0], raw[2]));
    const xMax = clampCoord(Math.max(raw[1], raw[3]));
    return [yMin, xMin, yMax, xMax];
}

function parsePolygon(raw: unknown): Array<[number, number]> {
    if (!Array.isArray(raw)) {
        return [];
    }
    const pts: Array<[number, number]> = [];
    for (const entry of raw) {
        if (pts.length >= MAX_POLYGON_VERTICES) {
            break;
        }
        if (
            Array.isArray(entry) &&
            entry.length >= 2 &&
            typeof entry[0] === 'number' &&
            Number.isFinite(entry[0]) &&
            typeof entry[1] === 'number' &&
            Number.isFinite(entry[1])
        ) {
            pts.push([clampCoord(entry[0]), clampCoord(entry[1])]);
        } else if (
            entry &&
            typeof entry === 'object' &&
            typeof (entry as { x?: unknown }).x === 'number' &&
            Number.isFinite((entry as { x: number }).x) &&
            typeof (entry as { y?: unknown }).y === 'number' &&
            Number.isFinite((entry as { y: number }).y)
        ) {
            pts.push([clampCoord((entry as { x: number }).x), clampCoord((entry as { y: number }).y)]);
        }
    }
    return pts;
}

function countDistinctPoints(points: Array<[number, number]>): number {
    const unique = new Set<string>();
    for (const [x, y] of points) {
        unique.add(`${x},${y}`);
    }
    return unique.size;
}

function synthesizeBoxPolygon(box2d: [number, number, number, number]): Array<[number, number]> {
    const [yMin, xMin, yMax, xMax] = box2d;
    return [
        [xMin, yMin],
        [xMax, yMin],
        [xMax, yMax],
        [xMin, yMax],
    ];
}

function parseSegmentationJson(rawText: string): Nb3SegmentedObject[] {
    const cleaned = cleanResponseText(rawText, '')
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();

    if (!cleaned) {
        return [];
    }

    let parsed: unknown;
    try {
        parsed = JSON.parse(cleaned);
    } catch {
        const jsonMatch = cleaned.match(/[\[{][\s\S]*[\]}]/);
        if (!jsonMatch) {
            return [];
        }
        try {
            parsed = JSON.parse(jsonMatch[0]);
        } catch {
            return [];
        }
    }

    const rawList = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === 'object' && Array.isArray((parsed as { objects?: unknown }).objects)
          ? ((parsed as { objects: unknown[] }).objects)
          : [];

    const objects: Nb3SegmentedObject[] = [];
    for (const item of rawList) {
        if (objects.length >= MAX_SEGMENT_OBJECTS) {
            break;
        }
        if (!item || typeof item !== 'object') {
            continue;
        }
        const record = item as Record<string, unknown>;
        const label =
            typeof record.label === 'string' && record.label.trim()
                ? record.label.trim().slice(0, 80)
                : `object_${objects.length + 1}`;
        const rawBox = record.box_2d ?? record.box2d;
        const box2d = parseBox2d(rawBox) ?? [0, 0, 0, 0];
        let polygon = parsePolygon(record.polygon);

        const hasPositiveBoxArea = box2d[2] > box2d[0] && box2d[3] > box2d[1];
        if (countDistinctPoints(polygon) < 3 && hasPositiveBoxArea) {
            polygon = synthesizeBoxPolygon(box2d);
        }

        if (polygon.length < 3 && !hasPositiveBoxArea) {
            continue;
        }

        objects.push({ label, box2d, polygon });
    }

    return objects;
}

export function validateNb3SegmentationInput({
    imageDataUrl,
    point,
    query,
    resolvedDir,
}: {
    imageDataUrl?: unknown;
    point?: unknown;
    query?: unknown;
    resolvedDir: string;
}): {
    resolvedImage: { data: string; mimeType: string };
    normalizedPoint?: Nb3SegmentPoint;
    normalizedQuery?: string;
} {
    if (typeof imageDataUrl !== 'string' || !imageDataUrl.trim()) {
        throw createBadRequestError('imageDataUrl is required for segmentation.');
    }

    let resolvedImage: { data: string; mimeType: string };
    try {
        resolvedImage = resolveInlineImageInput(imageDataUrl.trim(), resolvedDir);
    } catch (err) {
        throw createBadRequestError(err instanceof Error ? err.message : 'Invalid imageDataUrl.');
    }

    const baseMime = resolvedImage.mimeType.toLowerCase().split(';')[0].trim();
    if (!ALLOWED_SEGMENT_IMAGE_MIMES.has(baseMime)) {
        throw createBadRequestError(`Unsupported image MIME type for segmentation: ${resolvedImage.mimeType}`);
    }

    let normalizedPoint: Nb3SegmentPoint | undefined;
    if (point !== undefined && point !== null) {
        if (typeof point !== 'object') {
            throw createBadRequestError('point must be an object with finite x and y in [0, 1000].');
        }
        const px = (point as { x?: unknown }).x;
        const py = (point as { y?: unknown }).y;
        if (
            typeof px !== 'number' ||
            typeof py !== 'number' ||
            !Number.isFinite(px) ||
            !Number.isFinite(py) ||
            px < 0 ||
            px > 1000 ||
            py < 0 ||
            py > 1000
        ) {
            throw createBadRequestError('point coordinates x and y must be finite numbers between 0 and 1000.');
        }
        normalizedPoint = { x: Math.round(px * 10) / 10, y: Math.round(py * 10) / 10 };
    }

    let normalizedQuery: string | undefined;
    if (query !== undefined && query !== null) {
        if (typeof query !== 'string') {
            throw createBadRequestError('query must be a string.');
        }
        const trimmed = query.trim();
        if (trimmed.length > MAX_SEGMENT_QUERY_LENGTH) {
            throw createBadRequestError(`query must be ${MAX_SEGMENT_QUERY_LENGTH} characters or fewer.`);
        }
        if (trimmed.length > 0) {
            normalizedQuery = trimmed;
        }
    }

    if (!normalizedPoint && !normalizedQuery) {
        throw createBadRequestError('Segmentation requires at least one of point or query.');
    }

    return {
        resolvedImage: { data: resolvedImage.data, mimeType: baseMime },
        normalizedPoint,
        normalizedQuery,
    };
}

export async function executeNb3ObjectSegmentation({
    getAIClient,
    imageDataUrl,
    point,
    query,
    optimizationMode,
    resolvedDir,
    abortSignal,
}: {
    getAIClient: (options?: ApiClientLookupOptions | string) => GoogleGenAI;
    imageDataUrl: string;
    point?: Nb3SegmentPoint | null;
    query?: string | null;
    optimizationMode?: OptimizationMode;
    resolvedDir: string;
    abortSignal?: AbortSignal;
}): Promise<Nb3SegmentResponse> {
    const { resolvedImage, normalizedPoint, normalizedQuery } = validateNb3SegmentationInput({
        imageDataUrl,
        point,
        query,
        resolvedDir,
    });

    const instructions: string[] = [
        'Segment the target object(s) in this image and return ONLY strict JSON with schema:',
        '{"objects":[{"label":"short label","box_2d":[ymin,xmin,ymax,xmax],"polygon":[[x,y],...]}]}',
        'Use normalized coordinates from 0 to 1000 where (0,0) is top-left and (1000,1000) is bottom-right.',
        'Trace a tight clockwise polygon outline with up to 64 vertices per object. Return at most 16 objects.',
    ];
    if (normalizedPoint) {
        instructions.push(
            `Target object located at point (x=${normalizedPoint.x}, y=${normalizedPoint.y}).`,
        );
    }
    if (normalizedQuery) {
        const safeQuotedQuery = normalizedQuery
            .replace(/[\x00-\x1F\x7F]/g, ' ')
            .replace(/\s+/g, ' ')
            .trim()
            .replace(/\\/g, '\\\\')
            .replace(/"/g, '\\"');
        if (safeQuotedQuery) {
            instructions.push(`Target query: "${safeQuotedQuery}"`);
        }
    }

    const promptText = instructions.join('\n');

    const result = await executePromptToolWithFallback(
        getAIClient,
        async (client, target) => {
            const httpOptions = buildSingleTurnCacheControlHttpOptions(target.model);
            const config: Record<string, unknown> = {
                responseMimeType: 'application/json',
                ...(httpOptions ? { httpOptions } : {}),
                ...(abortSignal ? { abortSignal } : {}),
            };
            const response = await client.models.generateContent({
                model: target.model,
                contents: {
                    parts: [
                        {
                            inlineData: {
                                data: resolvedImage.data,
                                mimeType: resolvedImage.mimeType,
                            },
                        },
                        { text: promptText },
                    ],
                },
                config,
            });
            const rawText =
                typeof response.text === 'string'
                    ? response.text
                    : response.candidates?.[0]?.content?.parts
                          ?.map((part: { text?: string }) => (typeof part.text === 'string' ? part.text : ''))
                          .join('') || '';
            return parseSegmentationJson(rawText);
        },
        { optimizationMode },
    );

    return {
        objects: result.value,
        model: result.model,
    };
}
