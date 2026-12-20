import zlib from 'zlib';
import { EventEmitter } from 'events';
import { describe, expect, it, vi } from 'vitest';
import { createApiClientRouter } from '../plugins/utils/apiKeyRouter';
import {
    executeNb3StudioInteraction,
    thresholdPngSparseAlpha,
    validateNb3StudioRequest,
} from '../plugins/utils/nb3Interactions';
import { registerGenerateRoutes } from '../plugins/routes/generateRoutes';

const PNG_SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

const CRC_TABLE = (() => {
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

function crc32(buf: Buffer): number {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i += 1) {
        c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const t = Buffer.from(type, 'ascii');
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
    return Buffer.concat([len, t, data, crc]);
}

function createSyntheticRgbaPng(
    width: number,
    height: number,
    pixels: number[][],
    options?: { interlace?: number; filterType?: number },
): Buffer {
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(width, 0);
    ihdr.writeUInt32BE(height, 4);
    ihdr[8] = 8; // bitDepth
    ihdr[9] = 6; // RGBA
    ihdr[10] = 0; // compression
    ihdr[11] = 0; // filter
    ihdr[12] = options?.interlace ?? 0;

    const filterType = options?.filterType ?? 0;
    const stride = width * 4;
    const raw = Buffer.alloc(height * (1 + stride));

    for (let y = 0; y < height; y += 1) {
        const rowStart = y * (1 + stride);
        raw[rowStart] = filterType;
        for (let x = 0; x < width; x += 1) {
            const idx = y * width + x;
            const px = pixels[idx] || [0, 0, 0, 255];
            const prevPx = x > 0 ? pixels[y * width + (x - 1)] || [0, 0, 0, 255] : [0, 0, 0, 0];
            const upPx = y > 0 ? pixels[(y - 1) * width + x] || [0, 0, 0, 255] : [0, 0, 0, 0];
            for (let c = 0; c < 4; c += 1) {
                if (filterType === 1) {
                    raw[rowStart + 1 + x * 4 + c] = (px[c] - prevPx[c]) & 0xff;
                } else if (filterType === 2) {
                    raw[rowStart + 1 + x * 4 + c] = (px[c] - upPx[c]) & 0xff;
                } else {
                    raw[rowStart + 1 + x * 4 + c] = px[c];
                }
            }
        }
    }

    const idat = zlib.deflateSync(raw);
    return Buffer.concat([PNG_SIG, pngChunk('IHDR', ihdr), pngChunk('IDAT', idat), pngChunk('IEND', Buffer.alloc(0))]);
}

function readRgbaPixelsFromPng(buffer: Buffer): Array<[number, number, number, number]> {
    let offset = 8;
    let width = 0;
    let height = 0;
    const idats: Buffer[] = [];
    while (offset + 12 <= buffer.length) {
        const len = buffer.readUInt32BE(offset);
        const type = buffer.toString('ascii', offset + 4, offset + 8);
        const data = buffer.subarray(offset + 8, offset + 8 + len);
        offset += 12 + len;
        if (type === 'IHDR') {
            width = data.readUInt32BE(0);
            height = data.readUInt32BE(4);
        } else if (type === 'IDAT') {
            idats.push(data);
        } else if (type === 'IEND') {
            break;
        }
    }
    const inflated = zlib.inflateSync(Buffer.concat(idats));
    const result: Array<[number, number, number, number]> = [];
    const stride = width * 4;
    for (let y = 0; y < height; y += 1) {
        const rowStart = y * (1 + stride);
        for (let x = 0; x < width; x += 1) {
            const p = rowStart + 1 + x * 4;
            result.push([inflated[p], inflated[p + 1], inflated[p + 2], inflated[p + 3]]);
        }
    }
    return result;
}

function createFakePngHeaderOnlyDataUrl(width: number, height: number): string {
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(width, 0);
    ihdr.writeUInt32BE(height, 4);
    ihdr[8] = 8;
    ihdr[9] = 6;
    const buf = Buffer.concat([PNG_SIG, pngChunk('IHDR', ihdr), pngChunk('IEND', Buffer.alloc(0))]);
    return `data:image/png;base64,${buf.toString('base64')}`;
}

async function invokeGenerateRoute(
    handler: (req: any, res: any) => Promise<void>,
    body: Record<string, unknown>,
): Promise<{ status: number; json: any }> {
    const req = new EventEmitter() as any;
    req.method = 'POST';
    req.headers = { 'content-type': 'application/json' };
    req.url = '/api/images/generate';
    req.destroyed = false;

    let statusCode = 200;
    let rawBody = '';
    const res = new EventEmitter() as any;
    res.writableEnded = false;
    res.destroyed = false;
    res.headersSent = false;
    res.setHeader = vi.fn();
    res.writeHead = vi.fn((code: number) => {
        statusCode = code;
        res.headersSent = true;
    });
    res.end = vi.fn((chunk?: string | Buffer) => {
        if (chunk) {
            rawBody += chunk.toString();
        }
        res.writableEnded = true;
    });

    const promise = handler(req, res);
    setImmediate(() => {
        req.emit('data', Buffer.from(JSON.stringify(body)));
        req.emit('end');
    });
    await promise;
    return {
        status: statusCode,
        json: rawBody ? JSON.parse(rawBody) : null,
    };
}

describe('nb3Interactions', () => {
    describe('thresholdPngSparseAlpha', () => {
        it('zeroes sparse alpha < 16 pixels including sub-filtered scanlines and preserves alpha >= 16', () => {
            const input = createSyntheticRgbaPng(
                2,
                1,
                [
                    [200, 100, 50, 12],
                    [220, 150, 80, 16],
                ],
                { filterType: 1 },
            );
            const cleaned = thresholdPngSparseAlpha(input, 16);
            expect(cleaned.equals(input)).toBe(false);
            const pixels = readRgbaPixelsFromPng(cleaned);
            expect(pixels).toEqual([
                [0, 0, 0, 0],
                [220, 150, 80, 16],
            ]);
        });

        it('returns interlaced Adam7 PNGs and malformed buffers untouched without throwing', () => {
            const interlaced = createSyntheticRgbaPng(2, 1, [[10, 20, 30, 5], [40, 50, 60, 255]], {
                interlace: 1,
            });
            expect(thresholdPngSparseAlpha(interlaced, 16)).toBe(interlaced);

            const malformed = Buffer.from('not-a-png');
            expect(thresholdPngSparseAlpha(malformed, 16)).toBe(malformed);
        });

        it('unfilters all rows before zeroing sparse alpha so multi-row Up-filtered scanlines stay intact', () => {
            const input = createSyntheticRgbaPng(
                2,
                2,
                [
                    [100, 150, 200, 10],
                    [50, 80, 120, 255],
                    [140, 190, 230, 255],
                    [90, 110, 130, 255],
                ],
                { filterType: 2 },
            );
            const cleaned = thresholdPngSparseAlpha(input, 16);
            expect(readRgbaPixelsFromPng(cleaned)).toEqual([
                [0, 0, 0, 0],
                [50, 80, 120, 255],
                [140, 190, 230, 255],
                [90, 110, 130, 255],
            ]);
        });
    });

    describe('validateNb3StudioRequest', () => {
        const png100 = createFakePngHeaderOnlyDataUrl(100, 100);
        const png200 = createFakePngHeaderOnlyDataUrl(200, 100);
        const png2048 = createFakePngHeaderOnlyDataUrl(2048, 1024);

        it('rejects non-NB3 models', () => {
            const err = validateNb3StudioRequest(
                'gemini-3.1-flash-image',
                { nb3StudioRequest: { task: 'upscale', baseImageInput: png100 } },
                process.cwd(),
            );
            expect(err?.status).toBe(400);
        });

        it('enforces PNG format and matching dimensions for hard_mask_edit', () => {
            const mismatch = validateNb3StudioRequest(
                'gemini-nano-banana-3',
                {
                    nb3StudioRequest: {
                        task: 'hard_mask_edit',
                        baseImageInput: png100,
                        maskImageInput: png200,
                    },
                },
                process.cwd(),
            );
            expect(mismatch?.status).toBe(400);
            expect(mismatch?.error).toContain('200x100');

            const wrongMime = validateNb3StudioRequest(
                'gemini-nano-banana-3',
                {
                    nb3StudioRequest: {
                        task: 'hard_mask_edit',
                        baseImageInput: png100,
                        maskImageInput: 'data:image/jpeg;base64,/9j/4AAQ',
                    },
                },
                process.cwd(),
            );
            expect(wrongMime?.status).toBe(400);

            expect(
                validateNb3StudioRequest(
                    'gemini-nano-banana-3',
                    {
                        nb3StudioRequest: {
                            task: 'hard_mask_edit',
                            baseImageInput: png100,
                            maskImageInput: png100,
                        },
                    },
                    process.cwd(),
                ),
            ).toBeNull();
        });

        it('gates 8K direct upscale on longest edge >= 2048px', () => {
            const rejected = validateNb3StudioRequest(
                'gemini-nano-banana-3',
                {
                    imageSize: '8K',
                    nb3StudioRequest: { task: 'upscale', baseImageInput: png100 },
                },
                process.cwd(),
            );
            expect(rejected?.status).toBe(400);

            expect(
                validateNb3StudioRequest(
                    'gemini-nano-banana-3',
                    {
                        imageSize: '8K',
                        nb3StudioRequest: { task: 'upscale', baseImageInput: png2048 },
                    },
                    process.cwd(),
                ),
            ).toBeNull();
        });
    });

    describe('executeNb3StudioInteraction payloads & extraction', () => {
        const pngBase = createSyntheticRgbaPng(4, 4, Array(16).fill([100, 120, 140, 255]));
        const pngBaseUrl = `data:image/png;base64,${pngBase.toString('base64')}`;
        const pngMaskUrl = `data:image/png;base64,${pngBase.toString('base64')}`;

        it('sends hard_mask_edit with base_image + mask annotations, Api-Revision, timeout, and omits temperature/max_output_tokens', async () => {
            const create = vi.fn().mockResolvedValue({
                steps: [
                    { type: 'thought', signature: 'sig-1', summary: 'Editing mask area' },
                    {
                        type: 'model_output',
                        content: [{ type: 'image', mime_type: 'image/png', data: pngBase.toString('base64') }],
                    },
                ],
                usage: { input_tokens: 100, output_tokens: 200, thought_tokens: 50, total_tokens: 350, cached_tokens: 10 },
            });

            const result = await executeNb3StudioInteraction({
                ai: { interactions: { create } } as any,
                body: {
                    model: 'gemini-nano-banana-3',
                    prompt: 'Turn jacket red',
                    imageSize: '2K',
                    aspectRatio: '1:1',
                    thinkingLevel: 'disabled',
                    nb3StudioRequest: {
                        task: 'hard_mask_edit',
                        baseImageInput: pngBaseUrl,
                        maskImageInput: pngMaskUrl,
                    },
                },
                resolvedDir: process.cwd(),
            });

            expect(create).toHaveBeenCalledTimes(1);
            const [params, options] = create.mock.calls[0];
            expect(params.api_version).toBe('v1beta');
            expect(params.temperature).toBeUndefined();
            expect(params.max_output_tokens).toBeUndefined();
            expect(params.generation_config).toEqual({ thinking_level: 'medium' });
            expect(params.input[0].annotations).toEqual([{ type: 'image_metadata', reference_type: 'base_image' }]);
            expect(params.input[1].annotations).toEqual([{ type: 'image_metadata', reference_type: 'mask' }]);
            expect(options.headers).toEqual({ 'Api-Revision': '2026-05-20' });
            expect(options.timeout).toBe(300_000);
            expect(result.extracted.thoughtSignature).toBe('sig-1');
            expect(result.rawResponseForUsage.usageMetadata).toEqual({
                promptTokenCount: 100,
                candidatesTokenCount: 200,
                thoughtsTokenCount: 50,
                totalTokenCount: 350,
                cachedContentTokenCount: 10,
            });
        });

        it('sends upscale with image-only input, no text, no aspect_ratio, no tools', async () => {
            const create = vi.fn().mockResolvedValue({
                output_image: { mime_type: 'image/png', data: pngBase.toString('base64') },
            });

            await executeNb3StudioInteraction({
                ai: { interactions: { create } } as any,
                body: {
                    model: 'gemini-nano-banana-3',
                    prompt: 'Should be ignored',
                    imageSize: '4K',
                    aspectRatio: '16:9',
                    nb3StudioRequest: { task: 'upscale', baseImageInput: pngBaseUrl },
                },
                resolvedDir: process.cwd(),
            });

            const [params] = create.mock.calls[0];
            expect(params.input).toHaveLength(1);
            expect(params.input[0].type).toBe('image');
            expect(params.generation_config).toEqual({ image_config: { task: 'upscale' } });
            expect(params.response_format).toEqual({ type: 'image', mime_type: 'image/png', image_size: '4K' });
            expect(params.response_format.aspect_ratio).toBeUndefined();
            expect(params.tools).toBeUndefined();
        });

        it('forces thinking_level high for layer_decomposition and preserves all output layers', async () => {
            const create = vi.fn().mockResolvedValue({
                steps: [
                    {
                        type: 'model_output',
                        content: [
                            { type: 'image', mime_type: 'image/png', data: pngBase.toString('base64') },
                            { type: 'image', mime_type: 'image/png', data: pngBase.toString('base64') },
                            { type: 'image', mime_type: 'image/png', data: pngBase.toString('base64') },
                        ],
                    },
                ],
            });

            const result = await executeNb3StudioInteraction({
                ai: { interactions: { create } } as any,
                body: {
                    model: 'gemini-nano-banana-3',
                    thinkingLevel: 'minimal',
                    nb3StudioRequest: { task: 'layer_decomposition', baseImageInput: pngBaseUrl },
                },
                resolvedDir: process.cwd(),
            });

            const [params] = create.mock.calls[0];
            expect(params.generation_config).toEqual({ thinking_level: 'high' });
            expect(params.response_format.background).toBe('auto');
            expect(result.extracted.resultParts).toHaveLength(3);
        });

        it('runs transparent_cutout sparse alpha cleanup and svg_layering minimal->medium upgrade', async () => {
            const sparsePng = createSyntheticRgbaPng(2, 1, [
                [255, 0, 0, 8],
                [0, 255, 0, 200],
            ]);
            const create = vi
                .fn()
                .mockResolvedValueOnce({
                    steps: [
                        {
                            type: 'model_output',
                            content: [{ type: 'image', mime_type: 'image/png', data: sparsePng.toString('base64') }],
                        },
                    ],
                })
                .mockResolvedValueOnce({
                    steps: [
                        {
                            type: 'model_output',
                            content: [
                                {
                                    type: 'image',
                                    mime_type: 'image/png',
                                    data: pngBase.toString('base64'),
                                },
                                {
                                    type: 'image',
                                    mime_type: 'image/svg+xml',
                                    data: Buffer.from('<svg width="64" height="64"></svg>').toString('base64'),
                                },
                            ],
                        },
                    ],
                });

            const cutoutResult = await executeNb3StudioInteraction({
                ai: { interactions: { create } } as any,
                body: {
                    model: 'gemini-nano-banana-3',
                    nb3StudioRequest: { task: 'transparent_cutout', baseImageInput: pngBaseUrl },
                },
                resolvedDir: process.cwd(),
            });
            expect(create.mock.calls[0][0].response_format.background).toBe('transparent');
            const outB64 = cutoutResult.extracted.imageUrl!.split(',')[1];
            expect(readRgbaPixelsFromPng(Buffer.from(outB64, 'base64'))).toEqual([
                [0, 0, 0, 0],
                [0, 255, 0, 200],
            ]);

            const svgResult = await executeNb3StudioInteraction({
                ai: { interactions: { create } } as any,
                body: {
                    model: 'gemini-nano-banana-3',
                    thinkingLevel: 'minimal',
                    nb3StudioRequest: { task: 'svg_layering', baseImageInput: pngBaseUrl },
                },
                resolvedDir: process.cwd(),
            });
            expect(create.mock.calls[1][0].generation_config).toEqual({
                image_config: { task: 'svg_layering' },
                thinking_level: 'medium',
            });
            expect(svgResult.extracted.imageMimeType).toBe('image/svg+xml');
            expect(svgResult.extracted.resultParts).toHaveLength(2);
        });

        it('falls back to REST fetch using registered router API key when ai.interactions is unavailable', async () => {
            const router = createApiClientRouter(
                { geminiPaidApiKey: 'test-paid-key' },
                () => ({}) as any,
            );
            const ai = router.getAIClient({ model: 'gemini-nano-banana-3' });
            const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
                new Response(
                    JSON.stringify({
                        output_image: { mime_type: 'image/png', data: pngBase.toString('base64') },
                    }),
                    { status: 200, headers: { 'Content-Type': 'application/json' } },
                ),
            );

            try {
                const res = await executeNb3StudioInteraction({
                    ai,
                    body: {
                        model: 'gemini-nano-banana-3',
                        nb3StudioRequest: { task: 'upscale', baseImageInput: pngBaseUrl },
                    },
                    resolvedDir: process.cwd(),
                });
                expect(res.extracted.imageUrl).toContain('data:image/png;base64,');
                expect(fetchSpy).toHaveBeenCalledWith(
                    'https://generativelanguage.googleapis.com/v1beta/interactions',
                    expect.objectContaining({
                        method: 'POST',
                        headers: expect.objectContaining({
                            'x-goog-api-key': 'test-paid-key',
                            'Api-Revision': '2026-05-20',
                        }),
                    }),
                );
            } finally {
                fetchSpy.mockRestore();
            }
        });
    });

    describe('/api/images/generate route integration', () => {
        it('returns 400 on invalid NB3 studio request and 200 with resultParts on valid layer_decomposition', async () => {
            const routes = new Map<string, (req: any, res: any) => Promise<void>>();
            const server = { use: (route: string, fn: any) => routes.set(route, fn) };
            const png = createSyntheticRgbaPng(4, 4, Array(16).fill([10, 20, 30, 255]));
            const pngUrl = `data:image/png;base64,${png.toString('base64')}`;

            const create = vi.fn().mockResolvedValue({
                steps: [
                    {
                        type: 'model_output',
                        content: [
                            { type: 'image', mime_type: 'image/png', data: png.toString('base64') },
                            { type: 'image', mime_type: 'image/png', data: png.toString('base64') },
                        ],
                    },
                ],
                usage: { input_tokens: 10, output_tokens: 20, total_tokens: 30 },
            });

            registerGenerateRoutes(server, {
                getAIClient: () => ({ interactions: { create } }) as any,
                resolvedDir: process.cwd(),
            });

            const handler = routes.get('/api/images/generate')!;
            const bad = await invokeGenerateRoute(handler, {
                model: 'gemini-3.1-flash-image',
                prompt: 'upscale',
                nb3StudioRequest: { task: 'upscale', baseImageInput: pngUrl },
            });
            expect(bad.status).toBe(400);

            const ok = await invokeGenerateRoute(handler, {
                model: 'gemini-nano-banana-3',
                prompt: 'decompose',
                nb3StudioRequest: { task: 'layer_decomposition', baseImageInput: pngUrl },
            });
            expect(ok.status).toBe(200);
            expect(ok.json.resultParts).toHaveLength(2);
            expect(ok.json.metadata.tokenUsage.totalTokenCount).toBe(30);

            const streamHandler = routes.get('/api/images/generate-stream')!;
            const streamInvalid = await invokeGenerateRoute(streamHandler, {
                model: 'gemini-3.1-flash-image',
                prompt: 'decompose',
                nb3StudioRequest: { task: 'layer_decomposition', baseImageInput: pngUrl },
            });
            expect(streamInvalid.status).toBe(400);

            const streamCreate = vi.fn().mockImplementation(async () => {
                async function* gen() {
                    yield {
                        type: 'step.delta',
                        id: 'inter_stream_99',
                        step_type: 'thought',
                        delta: { type: 'thought', text: 'Planning layers...' },
                    };
                    yield {
                        type: 'interaction.completed',
                        interaction: {
                            id: 'inter_stream_99',
                            steps: [
                                {
                                    type: 'model_output',
                                    content: [
                                        { type: 'image', mime_type: 'image/png', data: png.toString('base64') },
                                    ],
                                },
                            ],
                        },
                    };
                }
                return gen();
            });
            const streamRoutes = new Map<string, (req: any, res: any) => Promise<void>>();
            registerGenerateRoutes(
                { use: (route: string, fn: any) => streamRoutes.set(route, fn) },
                { getAIClient: () => ({ interactions: { create: streamCreate } }) as any, resolvedDir: process.cwd() },
            );
            const streamOkHandler = streamRoutes.get('/api/images/generate-stream')!;
            const streamReq = new EventEmitter() as any;
            streamReq.method = 'POST';
            streamReq.headers = { 'content-type': 'application/json' };
            streamReq.url = '/api/images/generate-stream';
            streamReq.destroyed = false;
            let streamText = '';
            const streamRes = new EventEmitter() as any;
            streamRes.writableEnded = false;
            streamRes.destroyed = false;
            streamRes.headersSent = false;
            streamRes.setHeader = vi.fn();
            streamRes.writeHead = vi.fn(() => {
                streamRes.headersSent = true;
            });
            streamRes.write = vi.fn((chunk: string | Buffer) => {
                streamText += chunk.toString();
                return true;
            });
            streamRes.end = vi.fn((chunk?: string | Buffer) => {
                if (chunk) streamText += chunk.toString();
                streamRes.writableEnded = true;
            });
            const streamPromise = streamOkHandler(streamReq, streamRes);
            setImmediate(() => {
                streamReq.emit(
                    'data',
                    Buffer.from(
                        JSON.stringify({
                            model: 'gemini-nano-banana-3',
                            prompt: 'decompose',
                            includeThoughts: true,
                            nb3StudioRequest: { task: 'layer_decomposition', baseImageInput: pngUrl },
                        }),
                    ),
                );
                streamReq.emit('end');
            });
            await streamPromise;
            const ndjsonEvents = streamText
                .trim()
                .split('\n')
                .filter(Boolean)
                .map((line) => JSON.parse(line));
            expect(ndjsonEvents.map((e: any) => e.type)).toEqual(['start', 'result-part', 'complete']);
            expect(ndjsonEvents[1].part).toMatchObject({ kind: 'thought-text', text: 'Planning layers...' });
            expect(ndjsonEvents[2].response.sessionHints.nb3InteractionId).toBe('inter_stream_99');

            // Ineligible stream requests (upscale or includeThoughts: false) must return HTTP 400
            const streamUpscaleRejected = await invokeGenerateRoute(streamOkHandler, {
                model: 'gemini-nano-banana-3',
                includeThoughts: true,
                nb3StudioRequest: { task: 'upscale', baseImageInput: pngUrl },
            });
            expect(streamUpscaleRejected.status).toBe(400);

            const streamNoThoughtsRejected = await invokeGenerateRoute(streamOkHandler, {
                model: 'gemini-nano-banana-3',
                includeThoughts: false,
                nb3StudioRequest: { task: 'layer_decomposition', baseImageInput: pngUrl },
            });
            expect(streamNoThoughtsRejected.status).toBe(400);

            // Validate previousInteractionId HTTP 400 on hard_mask_edit and layer_decomposition
            expect(
                validateNb3StudioRequest(
                    'gemini-nano-banana-3',
                    {
                        nb3StudioRequest: {
                            task: 'hard_mask_edit',
                            baseImageInput: pngUrl,
                            maskImageInput: pngUrl,
                            previousInteractionId: 'bad id with spaces;drop',
                        },
                    },
                    process.cwd(),
                )?.status,
            ).toBe(400);
            expect(
                validateNb3StudioRequest(
                    'gemini-nano-banana-3',
                    {
                        nb3StudioRequest: {
                            task: 'layer_decomposition',
                            baseImageInput: pngUrl,
                            previousInteractionId: 999 as unknown as string,
                        },
                    },
                    process.cwd(),
                )?.status,
            ).toBe(400);
        });

        it('forwards previous_interaction_id on hard_mask_edit, strips it on svg_layering/upscale/dense_perception, and supports dense_perception', async () => {
            const png = createSyntheticRgbaPng(4, 4, Array(16).fill([10, 20, 30, 255]));
            const pngUrl = `data:image/png;base64,${png.toString('base64')}`;
            const create = vi.fn().mockResolvedValue({
                id: 'inter_out_1',
                output_image: { mime_type: 'image/png', data: png.toString('base64') },
            });
            const ai = { interactions: { create } } as any;

            const editRes = await executeNb3StudioInteraction({
                ai,
                body: {
                    model: 'gemini-nano-banana-3',
                    prompt: 'refine',
                    nb3StudioRequest: {
                        task: 'hard_mask_edit',
                        baseImageInput: pngUrl,
                        maskImageInput: pngUrl,
                        previousInteractionId: 'inter_prev_7',
                    },
                },
                resolvedDir: process.cwd(),
            });
            expect(create.mock.calls[0][0].previous_interaction_id).toBe('inter_prev_7');
            expect(editRes.interactionId).toBe('inter_out_1');

            await executeNb3StudioInteraction({
                ai,
                body: {
                    model: 'gemini-nano-banana-3',
                    prompt: 'vectorize',
                    nb3StudioRequest: {
                        task: 'svg_layering',
                        baseImageInput: pngUrl,
                        previousInteractionId: 'inter_prev_7',
                    },
                },
                resolvedDir: process.cwd(),
            });
            expect(create.mock.calls[1][0].previous_interaction_id).toBeUndefined();

            await executeNb3StudioInteraction({
                ai,
                body: {
                    model: 'gemini-nano-banana-3',
                    nb3StudioRequest: {
                        task: 'dense_perception',
                        baseImageInput: pngUrl,
                        perceptionMode: 'normals',
                        previousInteractionId: 'inter_prev_7',
                    },
                },
                resolvedDir: process.cwd(),
            });
            expect(create.mock.calls[2][0].previous_interaction_id).toBeUndefined();
            expect(create.mock.calls[2][0].response_format).toEqual({
                type: 'image',
                mime_type: 'image/png',
                image_size: '1K',
            });
            expect(create.mock.calls[2][0].input[1].text).toContain('normal map');
        });

        it('rejects non-string maskImageInput / prompt with 400, bounds oversized PNG IHDR safely, and filters untrusted output MIME types', async () => {
            const png = createSyntheticRgbaPng(4, 4, Array(16).fill([10, 20, 30, 255]));
            const pngUrl = `data:image/png;base64,${png.toString('base64')}`;

            const nonStringMask = validateNb3StudioRequest(
                'gemini-nano-banana-3',
                {
                    nb3StudioRequest: {
                        task: 'hard_mask_edit',
                        baseImageInput: pngUrl,
                        maskImageInput: 123 as unknown as string,
                    },
                },
                process.cwd(),
            );
            expect(nonStringMask?.status).toBe(400);

            const nonStringPrompt = validateNb3StudioRequest(
                'gemini-nano-banana-3',
                {
                    prompt: { nested: true } as unknown as string,
                    nb3StudioRequest: { task: 'svg_layering' },
                },
                process.cwd(),
            );
            expect(nonStringPrompt?.status).toBe(400);

            // Synthetic PNG header claiming > 16384 width must be returned untouched without allocating
            const oversizedPng = Buffer.from(png);
            oversizedPng.writeUInt32BE(20000, 16);
            expect(thresholdPngSparseAlpha(oversizedPng, 16)).toBe(oversizedPng);

            // Untrusted upstream MIME type (text/html) must be dropped by pushImage
            const create = vi.fn().mockResolvedValue({
                steps: [
                    {
                        type: 'model_output',
                        content: [
                            { type: 'image', mime_type: 'text/html', data: Buffer.from('<script>alert(1)</script>').toString('base64') },
                            { type: 'image', mime_type: 'image/png', data: png.toString('base64') },
                        ],
                    },
                ],
            });
            const result = await executeNb3StudioInteraction({
                ai: { interactions: { create } } as any,
                body: {
                    model: 'gemini-nano-banana-3',
                    prompt: 'edit',
                    imageSize: '2K',
                    nb3StudioRequest: { task: 'transparent_cutout', baseImageInput: pngUrl },
                },
                resolvedDir: process.cwd(),
            });
            expect(result.extracted.outputImagePartCount).toBe(1);
            expect(result.extracted.imageMimeType).toBe('image/png');
        });

        it('handles hostile task objects, 0x0 PNGs, >14 image caps, disallowed input MIME, and REST error sanitization', async () => {
            const png = createSyntheticRgbaPng(4, 4, Array(16).fill([10, 20, 30, 255]));
            const pngUrl = `data:image/png;base64,${png.toString('base64')}`;
            const zeroPngUrl = createFakePngHeaderOnlyDataUrl(0, 0);

            const nullToStringTask = validateNb3StudioRequest(
                'gemini-nano-banana-3',
                { nb3StudioRequest: { task: { toString: null } as unknown as 'upscale' } },
                process.cwd(),
            );
            expect(nullToStringTask?.status).toBe(400);
            expect(nullToStringTask?.error).toContain('object');

            const zeroDims = validateNb3StudioRequest(
                'gemini-nano-banana-3',
                { nb3StudioRequest: { task: 'hard_mask_edit', baseImageInput: zeroPngUrl, maskImageInput: zeroPngUrl } },
                process.cwd(),
            );
            expect(zeroDims?.status).toBe(400);

            const tooManyImages = validateNb3StudioRequest(
                'gemini-nano-banana-3',
                {
                    objectImageInputs: Array(13).fill(pngUrl),
                    nb3StudioRequest: { task: 'hard_mask_edit', baseImageInput: pngUrl, maskImageInput: pngUrl },
                },
                process.cwd(),
            );
            expect(tooManyImages?.status).toBe(400);

            const badInputMime = validateNb3StudioRequest(
                'gemini-nano-banana-3',
                {
                    nb3StudioRequest: {
                        task: 'transparent_cutout',
                        baseImageInput: `data:text/plain;base64,${Buffer.from('hello').toString('base64')}`,
                    },
                },
                process.cwd(),
            );
            expect(badInputMime?.status).toBe(400);

            // REST fetch fallback strips control characters from upstream errors and honors pre-aborted signals
            const router = createApiClientRouter({ geminiPaidApiKey: 'test-paid-key' }, () => ({}) as any);
            const ai = router.getAIClient({ model: 'gemini-nano-banana-3' });
            const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
                new Response('bad\x00request\x07payload', { status: 502 }),
            );
            try {
                await expect(
                    executeNb3StudioInteraction({
                        ai,
                        body: { model: 'gemini-nano-banana-3', nb3StudioRequest: { task: 'upscale', baseImageInput: pngUrl } },
                        resolvedDir: process.cwd(),
                    }),
                ).rejects.toThrow('bad request payload');

                const aborted = new AbortController();
                aborted.abort();
                await expect(
                    executeNb3StudioInteraction({
                        ai,
                        body: { model: 'gemini-nano-banana-3', nb3StudioRequest: { task: 'upscale', baseImageInput: pngUrl } },
                        resolvedDir: process.cwd(),
                        abortSignal: aborted.signal,
                    }),
                ).rejects.toThrow('ABORTED');
                expect(fetchSpy).toHaveBeenCalledTimes(1);
            } finally {
                fetchSpy.mockRestore();
            }
        });

        it('throws sanitized error on SSE error events and avoids duplicate thought-text parts after streaming', async () => {
            const { executeNb3StudioInteractionStream } = await import('../plugins/utils/nb3Interactions');
            const png = createSyntheticRgbaPng(4, 4, Array(16).fill([10, 20, 30, 255]));
            const pngUrl = `data:image/png;base64,${png.toString('base64')}`;

            const errCreate = vi.fn().mockImplementation(async () => {
                async function* gen() {
                    yield { type: 'error', error: { code: 503, message: 'backend\x07overloaded' } };
                }
                return gen();
            });
            await expect(
                executeNb3StudioInteractionStream({
                    ai: { interactions: { create: errCreate } } as any,
                    body: { model: 'gemini-nano-banana-3', nb3StudioRequest: { task: 'layer_decomposition', baseImageInput: pngUrl } },
                    resolvedDir: process.cwd(),
                    onPart: () => {},
                }),
            ).rejects.toThrow('backend overloaded');

            const dedupCreate = vi.fn().mockImplementation(async () => {
                async function* gen() {
                    yield { type: 'step.delta', step_type: 'thought', delta: { type: 'thought', text: 'Step A ' } };
                    yield { type: 'step.delta', step_type: 'thought', delta: { type: 'thought', text: 'Step B' } };
                    yield {
                        type: 'interaction.completed',
                        interaction: {
                            id: 'inter_dedup_1',
                            steps: [
                                { type: 'thought', summary: 'Step A Step B' },
                                { type: 'model_output', content: [{ type: 'image', mime_type: 'image/png', data: png.toString('base64') }] },
                            ],
                        },
                    };
                }
                return gen();
            });
            const emitted: unknown[] = [];
            const res = await executeNb3StudioInteractionStream({
                ai: { interactions: { create: dedupCreate } } as any,
                body: { model: 'gemini-nano-banana-3', nb3StudioRequest: { task: 'layer_decomposition', baseImageInput: pngUrl } },
                resolvedDir: process.cwd(),
                onPart: (p) => emitted.push(p),
            });
            expect(emitted).toHaveLength(2);
            const thoughtParts = (res.extracted.resultParts || []).filter((p) => p.kind === 'thought-text');
            expect(thoughtParts).toHaveLength(2);
            expect(res.extracted.imageUrl).toContain('data:image/png;base64,');
        });
    });
});
