import zlib from 'zlib';
import type { GoogleGenAI } from '@google/genai/node';
import type { Nb3StudioRequestPayload, Nb3StudioTask, ResultPart } from '../../types';
import { getRegisteredClientSelection } from './apiKeyRouter';
import {
    extractImageDimensionsFromBase64,
    extractImageHasAlphaFromBase64,
    type ImageDimensions,
} from './imageDimensions';
import { normalizeReferenceImages, resolveInlineImageInput } from './imageReferences';
import type { ExtractedGeneratedContent } from '../routes/generateRoutes';

const NB3_MODEL_ID = 'gemini-nano-banana-3';
const NB3_INTERACTIONS_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/interactions';
const NB3_API_REVISION = '2026-05-20';
const NB3_REQUEST_TIMEOUT_MS = 300_000;
const MAX_PNG_DIMENSION = 16_384;
const MAX_PNG_PIXELS = 100_000_000;
const MAX_PNG_INFLATED_BYTES = 256 * 1024 * 1024;
const MAX_UPSTREAM_ERROR_LENGTH = 500;
const MAX_NB3_TOTAL_INPUT_IMAGES = 14;
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

const ALLOWED_NB3_INPUT_IMAGE_MIMES = new Set([
    'image/png',
    'image/jpeg',
    'image/webp',
    'image/gif',
    'image/heic',
    'image/heif',
]);

const ALLOWED_NB3_OUTPUT_IMAGE_MIMES = new Set([
    'image/png',
    'image/jpeg',
    'image/webp',
    'image/gif',
    'image/svg+xml',
]);

const getErrorMessage = (error: unknown, fallback: string): string =>
    error instanceof Error && error.message.trim().length > 0 ? error.message : fallback;

const sanitizeUpstreamErrorText = (raw: string): string =>
    raw
        .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, ' ')
        .trim()
        .slice(0, MAX_UPSTREAM_ERROR_LENGTH);

const VALID_NB3_TASKS = new Set<Nb3StudioTask>([
    'hard_mask_edit',
    'upscale',
    'layer_decomposition',
    'transparent_cutout',
    'svg_layering',
]);

export type Nb3StudioBodyLike = {
    prompt?: string;
    model?: string;
    aspectRatio?: string;
    imageSize?: string;
    editingInput?: string;
    sourceImageInput?: string;
    objectImageInputs?: string[];
    characterImageInputs?: string[];
    styleImageInputs?: string[];
    outputFormat?: 'images-only' | 'images-and-text';
    thinkingLevel?: 'disabled' | 'minimal' | 'medium' | 'high';
    includeThoughts?: boolean;
    nb3StudioRequest?: Nb3StudioRequestPayload;
};

type InteractionThinkingLevel = 'minimal' | 'medium' | 'high';

const CRC32_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let i = 0; i < 256; i += 1) {
        let c = i;
        for (let k = 0; k < 8; k += 1) {
            c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        }
        table[i] = c >>> 0;
    }
    return table;
})();

function crc32(buffer: Buffer): number {
    let crc = 0xffffffff;
    for (let i = 0; i < buffer.length; i += 1) {
        crc = CRC32_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
}

function paethPredictor(a: number, b: number, c: number): number {
    const p = a + b - c;
    const pa = Math.abs(p - a);
    const pb = Math.abs(p - b);
    const pc = Math.abs(p - c);
    if (pa <= pb && pa <= pc) return a;
    if (pb <= pc) return b;
    return c;
}

function buildPngChunk(type: string, data: Buffer): Buffer {
    const lengthBuf = Buffer.allocUnsafe(4);
    lengthBuf.writeUInt32BE(data.length, 0);
    const typeBuf = Buffer.from(type, 'ascii');
    const crcBuf = Buffer.allocUnsafe(4);
    crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
    return Buffer.concat([lengthBuf, typeBuf, data, crcBuf]);
}

/**
 * Zeroes sparse low-alpha pixels (`alpha < alphaThreshold`) on non-interlaced 8-bit RGBA PNG buffers.
 * Safely returns the original buffer untouched for interlaced, non-RGBA, or malformed PNGs.
 */
export function thresholdPngSparseAlpha(buffer: Buffer, alphaThreshold = 16): Buffer {
    if (!Buffer.isBuffer(buffer) || buffer.length < 33 || !buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
        return buffer;
    }

    try {
        let offset = 8;
        let width = 0;
        let height = 0;
        let bitDepth = 0;
        let colorType = 0;
        let compressionMethod = 0;
        let filterMethod = 0;
        let interlaceMethod = 0;
        let hasIhdr = false;
        let hasIend = false;

        const idatChunks: Buffer[] = [];
        const beforeIdatChunks: Array<{ type: string; data: Buffer }> = [];
        const afterIdatChunks: Array<{ type: string; data: Buffer }> = [];
        let seenIdat = false;

        while (offset + 12 <= buffer.length) {
            const length = buffer.readUInt32BE(offset);
            const type = buffer.toString('ascii', offset + 4, offset + 8);
            const dataStart = offset + 8;
            const dataEnd = dataStart + length;
            if (dataEnd + 4 > buffer.length) {
                return buffer;
            }
            const data = buffer.subarray(dataStart, dataEnd);
            offset = dataEnd + 4;

            if (type === 'IHDR') {
                if (length !== 13) {
                    return buffer;
                }
                width = data.readUInt32BE(0);
                height = data.readUInt32BE(4);
                bitDepth = data[8];
                colorType = data[9];
                compressionMethod = data[10];
                filterMethod = data[11];
                interlaceMethod = data[12];
                hasIhdr = true;
                beforeIdatChunks.push({ type, data });
            } else if (type === 'IDAT') {
                seenIdat = true;
                idatChunks.push(data);
            } else if (type === 'IEND') {
                hasIend = true;
                afterIdatChunks.push({ type, data });
                break;
            } else if (!seenIdat) {
                beforeIdatChunks.push({ type, data });
            } else {
                afterIdatChunks.push({ type, data });
            }
        }

        if (
            !hasIhdr ||
            !hasIend ||
            idatChunks.length === 0 ||
            width <= 0 ||
            height <= 0 ||
            width > MAX_PNG_DIMENSION ||
            height > MAX_PNG_DIMENSION ||
            width * height > MAX_PNG_PIXELS ||
            bitDepth !== 8 ||
            colorType !== 6 ||
            compressionMethod !== 0 ||
            filterMethod !== 0 ||
            interlaceMethod !== 0
        ) {
            return buffer;
        }

        const bytesPerPixel = 4;
        const stride = width * bytesPerPixel;
        const expectedInflatedLength = height * (1 + stride);
        if (
            !Number.isSafeInteger(expectedInflatedLength) ||
            expectedInflatedLength <= 0 ||
            expectedInflatedLength > MAX_PNG_INFLATED_BYTES
        ) {
            return buffer;
        }
        const inflated = zlib.inflateSync(Buffer.concat(idatChunks), {
            maxOutputLength: expectedInflatedLength,
        });
        if (inflated.length !== expectedInflatedLength) {
            return buffer;
        }

        const rawPixels = Buffer.allocUnsafe(height * stride);
        let modified = false;

        for (let row = 0; row < height; row += 1) {
            const srcRowStart = row * (1 + stride);
            const filterType = inflated[srcRowStart];
            const dstRowStart = row * stride;
            const prevRowStart = (row - 1) * stride;

            for (let col = 0; col < stride; col += 1) {
                const raw = inflated[srcRowStart + 1 + col];
                const left = col >= bytesPerPixel ? rawPixels[dstRowStart + col - bytesPerPixel] : 0;
                const up = row > 0 ? rawPixels[prevRowStart + col] : 0;
                const upLeft =
                    row > 0 && col >= bytesPerPixel ? rawPixels[prevRowStart + col - bytesPerPixel] : 0;

                let decoded = raw;
                if (filterType === 1) {
                    decoded = (raw + left) & 0xff;
                } else if (filterType === 2) {
                    decoded = (raw + up) & 0xff;
                } else if (filterType === 3) {
                    decoded = (raw + Math.floor((left + up) / 2)) & 0xff;
                } else if (filterType === 4) {
                    decoded = (raw + paethPredictor(left, up, upLeft)) & 0xff;
                } else if (filterType !== 0) {
                    return buffer;
                }

                rawPixels[dstRowStart + col] = decoded;
            }
        }

        // Apply sparse-alpha cleanup in a second pass after all rows are unfiltered
        // so Up/Average/Paeth filters on subsequent rows read intact source pixels.
        for (let pxOffset = 0; pxOffset < rawPixels.length; pxOffset += bytesPerPixel) {
            const alpha = rawPixels[pxOffset + 3];
            if (alpha > 0 && alpha < alphaThreshold) {
                rawPixels[pxOffset] = 0;
                rawPixels[pxOffset + 1] = 0;
                rawPixels[pxOffset + 2] = 0;
                rawPixels[pxOffset + 3] = 0;
                modified = true;
            }
        }

        if (!modified) {
            return buffer;
        }

        const filteredOutput = Buffer.allocUnsafe(expectedInflatedLength);
        for (let row = 0; row < height; row += 1) {
            const dstStart = row * (1 + stride);
            filteredOutput[dstStart] = 0;
            rawPixels.copy(filteredOutput, dstStart + 1, row * stride, (row + 1) * stride);
        }

        const deflated = zlib.deflateSync(filteredOutput);
        const rebuiltChunks: Buffer[] = [PNG_SIGNATURE];
        for (const chunk of beforeIdatChunks) {
            rebuiltChunks.push(buildPngChunk(chunk.type, chunk.data));
        }
        rebuiltChunks.push(buildPngChunk('IDAT', deflated));
        for (const chunk of afterIdatChunks) {
            rebuiltChunks.push(buildPngChunk(chunk.type, chunk.data));
        }

        return Buffer.concat(rebuiltChunks);
    } catch {
        return buffer;
    }
}

function normalizeNb3ThinkingLevel(
    requested: Nb3StudioBodyLike['thinkingLevel'],
    task: Nb3StudioTask,
): InteractionThinkingLevel {
    if (task === 'layer_decomposition') {
        return 'high';
    }
    if (task === 'svg_layering') {
        return requested === 'high' ? 'high' : 'medium';
    }
    if (requested === 'minimal' || requested === 'medium' || requested === 'high') {
        return requested;
    }
    return 'medium';
}

function resolveNb3ImageSize(imageSize: string | undefined, task: Nb3StudioTask): string {
    const normalized = imageSize === '512px' ? '512' : imageSize;
    if (task === 'upscale') {
        if (normalized === '2K' || normalized === '4K' || normalized === '8K') {
            return normalized;
        }
        return '2K';
    }
    if (normalized === '1K' || normalized === '2K' || normalized === '4K' || normalized === '8K') {
        return normalized;
    }
    return '2K';
}

function getBaseImageInput(body: Nb3StudioBodyLike): string | undefined {
    const candidate = body.nb3StudioRequest?.baseImageInput || body.editingInput || body.sourceImageInput;
    return typeof candidate === 'string' && candidate.trim().length > 0 ? candidate.trim() : undefined;
}

export function validateNb3StudioRequest(
    model: string,
    body: Nb3StudioBodyLike,
    resolvedDir: string,
): { status: number; error: string } | null {
    const studioRequest = body.nb3StudioRequest;
    if (!studioRequest) {
        return null;
    }

    if (typeof studioRequest !== 'object') {
        return {
            status: 400,
            error: 'Invalid nb3StudioRequest payload.',
        };
    }

    if (model !== NB3_MODEL_ID) {
        return {
            status: 400,
            error: `Nano Banana 3 Studio tasks require ${NB3_MODEL_ID}.`,
        };
    }

    if (typeof studioRequest.task !== 'string' || !VALID_NB3_TASKS.has(studioRequest.task as Nb3StudioTask)) {
        const taskLabel = typeof studioRequest.task === 'string' ? studioRequest.task : typeof studioRequest.task;
        return {
            status: 400,
            error: `Unsupported Nano Banana 3 Studio task: ${taskLabel}`,
        };
    }

    const baseInput = getBaseImageInput(body);

    if (studioRequest.task === 'hard_mask_edit') {
        if (!baseInput) {
            return { status: 400, error: 'hard_mask_edit requires a baseImageInput.' };
        }
        if (typeof studioRequest.maskImageInput !== 'string' || !studioRequest.maskImageInput.trim()) {
            return { status: 400, error: 'hard_mask_edit requires a lossless binary PNG maskImageInput.' };
        }

        let resolvedBase;
        let resolvedMask;
        try {
            resolvedBase = resolveInlineImageInput(baseInput, resolvedDir);
            resolvedMask = resolveInlineImageInput(studioRequest.maskImageInput, resolvedDir);
        } catch (error: unknown) {
            return { status: 400, error: getErrorMessage(error, 'Failed to resolve base or mask image input.') };
        }

        if (!ALLOWED_NB3_INPUT_IMAGE_MIMES.has(resolvedBase.mimeType.toLowerCase().split(';')[0].trim())) {
            return { status: 400, error: `Unsupported base image MIME type: ${resolvedBase.mimeType}.` };
        }

        if (resolvedMask.mimeType.toLowerCase().split(';')[0].trim() !== 'image/png') {
            return { status: 400, error: 'hard_mask_edit maskImageInput must be image/png.' };
        }

        const baseDims = extractImageDimensionsFromBase64(resolvedBase.data, resolvedBase.mimeType);
        const maskDims = extractImageDimensionsFromBase64(resolvedMask.data, resolvedMask.mimeType);
        if (
            !baseDims ||
            !maskDims ||
            baseDims.width <= 0 ||
            baseDims.height <= 0 ||
            maskDims.width <= 0 ||
            maskDims.height <= 0
        ) {
            return {
                status: 400,
                error: 'Could not read image dimensions for hard_mask_edit base or mask PNG.',
            };
        }

        if (baseDims.width !== maskDims.width || baseDims.height !== maskDims.height) {
            return {
                status: 400,
                error: `Mask dimensions (${maskDims.width}x${maskDims.height}) must match base image dimensions (${baseDims.width}x${baseDims.height}).`,
            };
        }

        const { objectImageInputs, characterImageInputs } = normalizeReferenceImages(body);
        const referenceInputs = [...objectImageInputs, ...characterImageInputs];
        if (2 + referenceInputs.length > MAX_NB3_TOTAL_INPUT_IMAGES) {
            return {
                status: 400,
                error: `hard_mask_edit supports at most ${MAX_NB3_TOTAL_INPUT_IMAGES} total images (including base image and mask).`,
            };
        }
        for (const refInput of referenceInputs) {
            if (typeof refInput !== 'string' || !refInput.trim()) {
                return { status: 400, error: 'Reference image inputs must be non-empty strings.' };
            }
            try {
                const resolvedRef = resolveInlineImageInput(refInput, resolvedDir);
                if (!ALLOWED_NB3_INPUT_IMAGE_MIMES.has(resolvedRef.mimeType.toLowerCase().split(';')[0].trim())) {
                    return { status: 400, error: `Unsupported reference image MIME type: ${resolvedRef.mimeType}.` };
                }
            } catch (error: unknown) {
                return { status: 400, error: getErrorMessage(error, 'Failed to resolve reference image input.') };
            }
        }

        return null;
    }

    if (studioRequest.task === 'upscale') {
        if (!baseInput) {
            return { status: 400, error: 'Direct upscale requires a source image input.' };
        }
        let resolvedBase;
        try {
            resolvedBase = resolveInlineImageInput(baseInput, resolvedDir);
        } catch (error: unknown) {
            return { status: 400, error: getErrorMessage(error, 'Failed to resolve upscale image input.') };
        }

        if (!ALLOWED_NB3_INPUT_IMAGE_MIMES.has(resolvedBase.mimeType.toLowerCase().split(';')[0].trim())) {
            return { status: 400, error: `Unsupported upscale image MIME type: ${resolvedBase.mimeType}.` };
        }

        const resolvedSize = resolveNb3ImageSize(body.imageSize, 'upscale');
        if (resolvedSize === '8K') {
            const dims = extractImageDimensionsFromBase64(resolvedBase.data, resolvedBase.mimeType);
            if (!dims || Math.max(dims.width, dims.height) < 2048) {
                return {
                    status: 400,
                    error: 'Direct 8K upscale requires a source image with longest edge >= 2048px.',
                };
            }
        }
        return null;
    }

    if (studioRequest.task === 'layer_decomposition' || studioRequest.task === 'transparent_cutout') {
        if (!baseInput) {
            return { status: 400, error: `${studioRequest.task} requires a base image input.` };
        }
        try {
            const resolvedBase = resolveInlineImageInput(baseInput, resolvedDir);
            if (!ALLOWED_NB3_INPUT_IMAGE_MIMES.has(resolvedBase.mimeType.toLowerCase().split(';')[0].trim())) {
                return { status: 400, error: `Unsupported base image MIME type: ${resolvedBase.mimeType}.` };
            }
        } catch (error: unknown) {
            return { status: 400, error: getErrorMessage(error, 'Failed to resolve base image input.') };
        }
        return null;
    }

    if (studioRequest.task === 'svg_layering') {
        if (baseInput) {
            try {
                const resolvedBase = resolveInlineImageInput(baseInput, resolvedDir);
                if (!ALLOWED_NB3_INPUT_IMAGE_MIMES.has(resolvedBase.mimeType.toLowerCase().split(';')[0].trim())) {
                    return { status: 400, error: `Unsupported SVG layering base image MIME type: ${resolvedBase.mimeType}.` };
                }
            } catch (error: unknown) {
                return {
                    status: 400,
                    error: getErrorMessage(error, 'Failed to resolve SVG layering base image input.'),
                };
            }
        } else if (typeof body.prompt !== 'string' || !body.prompt.trim()) {
            return { status: 400, error: 'svg_layering requires either a base image input or a text prompt.' };
        }
        return null;
    }

    return null;
}

function buildNb3InteractionPayload(
    body: Nb3StudioBodyLike,
    resolvedDir: string,
): {
    interactionBody: Record<string, unknown>;
    resolvedResponseModalities: string[];
    effectiveThinkingLevel: InteractionThinkingLevel;
    shouldIncludeThoughts: boolean;
    task: Nb3StudioTask;
} {
    const studioRequest = body.nb3StudioRequest!;
    const task = studioRequest.task;
    const effectiveThinkingLevel = normalizeNb3ThinkingLevel(body.thinkingLevel, task);
    const shouldIncludeThoughts = Boolean(body.includeThoughts);
    const resolvedSize = resolveNb3ImageSize(body.imageSize, task);
    const aspectRatio = typeof body.aspectRatio === 'string' && body.aspectRatio.trim() ? body.aspectRatio.trim() : undefined;
    const baseInput = getBaseImageInput(body);
    const trimmedPrompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';

    if (task === 'upscale') {
        const resolvedBase = resolveInlineImageInput(baseInput!, resolvedDir);
        const interactionBody: Record<string, unknown> = {
            model: NB3_MODEL_ID,
            input: [
                {
                    type: 'image',
                    mime_type: resolvedBase.mimeType,
                    data: resolvedBase.data,
                },
            ],
            response_modalities: ['image'],
            generation_config: {
                image_config: {
                    task: 'upscale',
                },
            },
            response_format: {
                type: 'image',
                mime_type: 'image/png',
                image_size: resolvedSize,
            },
        };
        return {
            interactionBody,
            resolvedResponseModalities: ['IMAGE'],
            effectiveThinkingLevel,
            shouldIncludeThoughts: false,
            task,
        };
    }

    if (task === 'hard_mask_edit') {
        const resolvedBase = resolveInlineImageInput(baseInput!, resolvedDir);
        const resolvedMask = resolveInlineImageInput(studioRequest.maskImageInput!, resolvedDir);
        const { objectImageInputs, characterImageInputs } = normalizeReferenceImages(body);
        const inputItems: Array<Record<string, unknown>> = [
            {
                type: 'image',
                mime_type: resolvedBase.mimeType,
                data: resolvedBase.data,
                annotations: [{ type: 'image_metadata', reference_type: 'base_image' }],
            },
            {
                type: 'image',
                mime_type: 'image/png',
                data: resolvedMask.data,
                annotations: [{ type: 'image_metadata', reference_type: 'mask' }],
            },
        ];

        for (const refInput of [...objectImageInputs, ...characterImageInputs]) {
            const resolvedRef = resolveInlineImageInput(refInput, resolvedDir);
            inputItems.push({
                type: 'image',
                mime_type: resolvedRef.mimeType,
                data: resolvedRef.data,
            });
        }

        const effectivePrompt =
            trimmedPrompt || 'Edit only the white masked region seamlessly while preserving all black regions identically.';
        inputItems.push({ type: 'text', text: effectivePrompt });

        const wantsText = body.outputFormat === 'images-and-text';
        const responseModalities = wantsText ? ['text', 'image'] : ['image'];
        const interactionBody: Record<string, unknown> = {
            model: NB3_MODEL_ID,
            input: inputItems,
            response_modalities: responseModalities,
            generation_config: {
                thinking_level: effectiveThinkingLevel,
            },
            response_format: {
                type: 'image',
                mime_type: 'image/png',
                image_size: resolvedSize,
                ...(aspectRatio ? { aspect_ratio: aspectRatio } : {}),
            },
        };
        return {
            interactionBody,
            resolvedResponseModalities: wantsText ? ['TEXT', 'IMAGE'] : ['IMAGE'],
            effectiveThinkingLevel,
            shouldIncludeThoughts,
            task,
        };
    }

    if (task === 'layer_decomposition') {
        const resolvedBase = resolveInlineImageInput(baseInput!, resolvedDir);
        const decompositionPrompt =
            trimmedPrompt ||
            'Decompose this image into 3 to 6 clean, registered, aligned full-canvas PNG layers separating background, mid-ground/subjects, foreground elements, and text/graphics.';
        const interactionBody: Record<string, unknown> = {
            model: NB3_MODEL_ID,
            input: [
                {
                    type: 'image',
                    mime_type: resolvedBase.mimeType,
                    data: resolvedBase.data,
                },
                {
                    type: 'text',
                    text: decompositionPrompt,
                },
            ],
            response_modalities: ['text', 'image'],
            generation_config: {
                thinking_level: 'high',
            },
            response_format: {
                type: 'image',
                background: 'auto',
                mime_type: 'image/png',
                image_size: resolvedSize,
                ...(aspectRatio ? { aspect_ratio: aspectRatio } : {}),
            },
        };
        return {
            interactionBody,
            resolvedResponseModalities: ['TEXT', 'IMAGE'],
            effectiveThinkingLevel: 'high',
            shouldIncludeThoughts,
            task,
        };
    }

    if (task === 'transparent_cutout') {
        const resolvedBase = resolveInlineImageInput(baseInput!, resolvedDir);
        const cutoutPrompt =
            trimmedPrompt ||
            'Isolate the main subject on a clean, true transparent RGBA alpha background with crisp silhouette edges and zero halo or backdrop fill.';
        const interactionBody: Record<string, unknown> = {
            model: NB3_MODEL_ID,
            input: [
                {
                    type: 'image',
                    mime_type: resolvedBase.mimeType,
                    data: resolvedBase.data,
                },
                {
                    type: 'text',
                    text: cutoutPrompt,
                },
            ],
            response_modalities: ['image'],
            generation_config: {
                thinking_level: effectiveThinkingLevel,
            },
            response_format: {
                type: 'image',
                background: 'transparent',
                mime_type: 'image/png',
                image_size: resolvedSize,
                ...(aspectRatio ? { aspect_ratio: aspectRatio } : {}),
            },
        };
        return {
            interactionBody,
            resolvedResponseModalities: ['IMAGE'],
            effectiveThinkingLevel,
            shouldIncludeThoughts,
            task,
        };
    }

    // svg_layering (single-turn only: no previous_interaction_id, no tools)
    const svgPrompt =
        trimmedPrompt ||
        'Convert this composition into clean, layered, editable vector SVG artwork accompanied by a raster preview PNG.';
    const input = baseInput
        ? (() => {
              const resolvedBase = resolveInlineImageInput(baseInput, resolvedDir);
              return [
                  {
                      type: 'image',
                      mime_type: resolvedBase.mimeType,
                      data: resolvedBase.data,
                  },
                  {
                      type: 'text',
                      text: svgPrompt,
                  },
              ];
          })()
        : svgPrompt;

    const interactionBody: Record<string, unknown> = {
        model: NB3_MODEL_ID,
        input,
        response_modalities: ['text', 'image'],
        generation_config: {
            image_config: {
                task: 'svg_layering',
            },
            thinking_level: effectiveThinkingLevel,
        },
        response_format: {
            type: 'image',
            image_size: resolvedSize,
            ...(aspectRatio ? { aspect_ratio: aspectRatio } : {}),
        },
    };
    return {
        interactionBody,
        resolvedResponseModalities: ['TEXT', 'IMAGE'],
        effectiveThinkingLevel,
        shouldIncludeThoughts,
        task,
    };
}

function extractThoughtSummaryText(summary: unknown): string | undefined {
    if (typeof summary === 'string' && summary.trim()) {
        return summary.trim();
    }
    if (Array.isArray(summary)) {
        const joined = summary
            .map((entry) => {
                if (typeof entry === 'string') return entry;
                if (entry && typeof entry === 'object') {
                    const candidate = (entry as { text?: unknown }).text;
                    if (typeof candidate === 'string') {
                        return candidate;
                    }
                }
                return '';
            })
            .filter(Boolean)
            .join('\n')
            .trim();
        return joined || undefined;
    }
    return undefined;
}

function mapInteractionUsageToMetadata(usage: unknown): Record<string, number> | undefined {
    if (!usage || typeof usage !== 'object') {
        return undefined;
    }
    const raw = usage as Record<string, unknown>;
    const toCount = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : 0);

    const promptTokenCount = toCount(raw.input_tokens ?? raw.prompt_tokens ?? raw.promptTokenCount);
    const candidatesTokenCount = toCount(raw.output_tokens ?? raw.completion_tokens ?? raw.candidatesTokenCount);
    const thoughtsTokenCount = toCount(raw.thought_tokens ?? raw.reasoning_tokens ?? raw.thoughtsTokenCount);
    const cachedContentTokenCount = toCount(raw.cached_tokens ?? raw.cachedContentTokenCount);
    const totalTokenCount =
        toCount(raw.total_tokens ?? raw.totalTokenCount) || promptTokenCount + candidatesTokenCount + thoughtsTokenCount;

    if (
        promptTokenCount === 0 &&
        candidatesTokenCount === 0 &&
        thoughtsTokenCount === 0 &&
        cachedContentTokenCount === 0 &&
        totalTokenCount === 0
    ) {
        return undefined;
    }

    return {
        promptTokenCount,
        candidatesTokenCount,
        thoughtsTokenCount,
        totalTokenCount,
        cachedContentTokenCount,
    };
}

function extractNb3InteractionResponse(
    interaction: unknown,
    task: Nb3StudioTask,
): {
    extracted: ExtractedGeneratedContent;
    rawResponseForUsage: { usageMetadata?: Record<string, number> };
} {
    const record = (interaction && typeof interaction === 'object' ? interaction : {}) as Record<string, unknown>;
    const resultParts: ResultPart[] = [];
    const textPieces: string[] = [];
    const thoughtPieces: string[] = [];
    let thoughtSignature: string | undefined;
    let sequence = 0;

    const imageEntries: Array<{
        imageUrl: string;
        mimeType: string;
        dimensions: ImageDimensions | null;
        hasAlpha?: boolean;
    }> = [];

    const pushImage = (rawData: string, rawMimeType?: string) => {
        let base64Data = rawData.trim();
        let mimeType = (rawMimeType || 'image/png').trim() || 'image/png';
        const dataUrlMatch = base64Data.match(/^data:([^;]+);base64,(.+)$/i);
        if (dataUrlMatch?.[2]) {
            mimeType = dataUrlMatch[1] || mimeType;
            base64Data = dataUrlMatch[2];
        }

        mimeType = mimeType.toLowerCase().split(';')[0].trim();
        if (!ALLOWED_NB3_OUTPUT_IMAGE_MIMES.has(mimeType)) {
            return;
        }

        if (task === 'transparent_cutout' && mimeType === 'image/png') {
            const rawBuffer = Buffer.from(base64Data, 'base64');
            const cleanedBuffer = thresholdPngSparseAlpha(rawBuffer, 16);
            base64Data = cleanedBuffer.toString('base64');
        }

        const imageUrl = `data:${mimeType};base64,${base64Data}`;
        const dimensions = extractImageDimensionsFromBase64(base64Data, mimeType);
        const hasAlpha = extractImageHasAlphaFromBase64(base64Data, mimeType);
        imageEntries.push({ imageUrl, mimeType, dimensions, hasAlpha });
        resultParts.push({
            sequence: sequence++,
            kind: 'output-image',
            imageUrl,
            mimeType,
        });
    };

    const steps = Array.isArray(record.steps) ? record.steps : [];
    for (const step of steps) {
        if (!step || typeof step !== 'object') {
            continue;
        }
        const stepObj = step as Record<string, unknown>;
        if (stepObj.type === 'thought') {
            if (typeof stepObj.signature === 'string' && stepObj.signature.trim()) {
                thoughtSignature = stepObj.signature.trim();
            }
            const summaryText = extractThoughtSummaryText(stepObj.summary);
            if (summaryText) {
                thoughtPieces.push(summaryText);
                resultParts.push({
                    sequence: sequence++,
                    kind: 'thought-text',
                    text: summaryText,
                });
            }
            continue;
        }

        if (stepObj.type === 'model_output' && Array.isArray(stepObj.content)) {
            for (const item of stepObj.content) {
                if (!item || typeof item !== 'object') {
                    continue;
                }
                const contentItem = item as Record<string, unknown>;
                if (contentItem.type === 'text' && typeof contentItem.text === 'string' && contentItem.text.length > 0) {
                    textPieces.push(contentItem.text);
                    resultParts.push({
                        sequence: sequence++,
                        kind: 'output-text',
                        text: contentItem.text,
                    });
                } else if (contentItem.type === 'image' && typeof contentItem.data === 'string' && contentItem.data.trim()) {
                    const mimeType =
                        typeof contentItem.mime_type === 'string'
                            ? contentItem.mime_type
                            : typeof contentItem.mimeType === 'string'
                              ? contentItem.mimeType
                              : 'image/png';
                    pushImage(contentItem.data, mimeType);
                }
            }
        }
    }

    // Fallback to top-level convenience fields if steps omitted content
    if (textPieces.length === 0 && typeof record.output_text === 'string' && record.output_text.trim()) {
        textPieces.push(record.output_text);
        resultParts.push({
            sequence: sequence++,
            kind: 'output-text',
            text: record.output_text,
        });
    }

    if (imageEntries.length === 0 && record.output_image) {
        if (typeof record.output_image === 'string' && record.output_image.trim()) {
            pushImage(record.output_image, 'image/png');
        } else if (typeof record.output_image === 'object') {
            const outImg = record.output_image as Record<string, unknown>;
            if (typeof outImg.data === 'string' && outImg.data.trim()) {
                const mimeType =
                    typeof outImg.mime_type === 'string'
                        ? outImg.mime_type
                        : typeof outImg.mimeType === 'string'
                          ? outImg.mimeType
                          : 'image/png';
                pushImage(outImg.data, mimeType);
            }
        }
    }

    let primaryImage = imageEntries[0];
    if (task === 'svg_layering') {
        const svgEntry = imageEntries.find((entry) => entry.mimeType.toLowerCase() === 'image/svg+xml');
        if (svgEntry) {
            primaryImage = svgEntry;
        }
    }

    const usageMetadata = mapInteractionUsageToMetadata(record.usage);

    return {
        extracted: {
            imageUrl: primaryImage?.imageUrl,
            imageMimeType: primaryImage?.mimeType,
            imageDimensions: primaryImage?.dimensions ?? null,
            imageHasAlpha: primaryImage?.hasAlpha,
            text: textPieces.length > 0 ? textPieces.join('\n') : undefined,
            thoughts: thoughtPieces.length > 0 ? thoughtPieces.join('\n') : undefined,
            resultParts: resultParts.length > 0 ? resultParts : undefined,
            thoughtSignaturePresent: Boolean(thoughtSignature),
            thoughtSignature,
            candidateCount: steps.length > 0 || imageEntries.length > 0 || textPieces.length > 0 ? 1 : 0,
            partCount: resultParts.length,
            imagePartCount: imageEntries.length,
            thoughtImagePartCount: 0,
            outputImagePartCount: imageEntries.length,
            extractionIssue: imageEntries.length === 0 ? 'no-image-data' : undefined,
        },
        rawResponseForUsage: usageMetadata ? { usageMetadata } : {},
    };
}

export async function executeNb3StudioInteraction(args: {
    ai: GoogleGenAI;
    body: Nb3StudioBodyLike;
    resolvedDir: string;
    abortSignal?: AbortSignal;
}): Promise<{
    extracted: ExtractedGeneratedContent;
    rawResponseForUsage: { usageMetadata?: Record<string, number> };
    resolvedResponseModalities: string[];
    effectiveThinkingLevel: InteractionThinkingLevel;
    shouldIncludeThoughts: boolean;
    task: Nb3StudioTask;
}> {
    const { ai, body, resolvedDir, abortSignal } = args;
    const { interactionBody, resolvedResponseModalities, effectiveThinkingLevel, shouldIncludeThoughts, task } =
        buildNb3InteractionPayload(body, resolvedDir);

    const interactionsClient = (ai as unknown as {
        interactions?: {
            create?: (params: Record<string, unknown>, options?: Record<string, unknown>) => Promise<unknown>;
        };
    }).interactions;

    let rawInteraction: unknown;
    if (typeof interactionsClient?.create === 'function') {
        rawInteraction = await interactionsClient.create(
            {
                api_version: 'v1beta',
                ...interactionBody,
            },
            {
                headers: { 'Api-Revision': NB3_API_REVISION },
                timeout: NB3_REQUEST_TIMEOUT_MS,
                ...(abortSignal ? { signal: abortSignal } : {}),
            },
        );
    } else {
        const apiKey = getRegisteredClientSelection(ai)?.apiKey;
        if (!apiKey) {
            throw new Error('Missing API key for Nano Banana 3 v1beta Interactions request.');
        }

        if (abortSignal?.aborted) {
            throw new Error('ABORTED');
        }

        const timeoutController = new AbortController();
        const timeoutId = setTimeout(() => {
            timeoutController.abort(new Error('Nano Banana 3 Interactions request timed out.'));
        }, NB3_REQUEST_TIMEOUT_MS);
        const onExternalAbort = () => {
            timeoutController.abort(abortSignal?.reason ?? new Error('ABORTED'));
        };
        if (abortSignal) {
            abortSignal.addEventListener('abort', onExternalAbort, { once: true });
        }

        try {
            const response = await fetch(NB3_INTERACTIONS_ENDPOINT, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'x-goog-api-key': apiKey,
                    'Api-Revision': NB3_API_REVISION,
                },
                body: JSON.stringify(interactionBody),
                signal: timeoutController.signal,
            });

            if (!response.ok) {
                const rawErrorText = await response.text().catch(() => '');
                const sanitizedErrorText = sanitizeUpstreamErrorText(rawErrorText);
                const err = new Error(
                    sanitizedErrorText || `Nano Banana 3 Interactions request failed with status ${response.status}.`,
                ) as Error & { status?: number };
                err.status = response.status;
                throw err;
            }

            rawInteraction = await response.json();
        } finally {
            clearTimeout(timeoutId);
            abortSignal?.removeEventListener('abort', onExternalAbort);
        }
    }

    const { extracted, rawResponseForUsage } = extractNb3InteractionResponse(rawInteraction, task);
    return {
        extracted,
        rawResponseForUsage,
        resolvedResponseModalities,
        effectiveThinkingLevel,
        shouldIncludeThoughts,
        task,
    };
}
