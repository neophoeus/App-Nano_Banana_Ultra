import zlib from 'zlib';
import { EventEmitter } from 'events';
import { describe, expect, it, vi } from 'vitest';
import { executeNb3ObjectSegmentation } from '../plugins/utils/nb3Segmentation';
import { registerGenerateRoutes } from '../plugins/routes/generateRoutes';

const PNG_SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function crc32(buf: Buffer): number {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i += 1) {
        c ^= buf[i];
        for (let k = 0; k < 8; k += 1) {
            c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        }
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

function createTinyPngUrl(): string {
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(4, 0);
    ihdr.writeUInt32BE(4, 4);
    ihdr[8] = 8;
    ihdr[9] = 6;
    const raw = Buffer.alloc(4 * (1 + 16), 255);
    const idat = zlib.deflateSync(raw);
    const buf = Buffer.concat([PNG_SIG, pngChunk('IHDR', ihdr), pngChunk('IDAT', idat), pngChunk('IEND', Buffer.alloc(0))]);
    return `data:image/png;base64,${buf.toString('base64')}`;
}

async function invokePostRoute(
    handler: (req: any, res: any) => Promise<void>,
    url: string,
    body: Record<string, unknown>,
): Promise<{ status: number; json: any }> {
    const req = new EventEmitter() as any;
    req.method = 'POST';
    req.headers = { 'content-type': 'application/json' };
    req.url = url;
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
        if (chunk) rawBody += chunk.toString();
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

describe('nb3Segmentation and dense perception routes', () => {
    const pngUrl = createTinyPngUrl();

    it('segments objects from point + query, clamps coords, and synthesizes box polygon fallback', async () => {
        const generateContent = vi.fn().mockResolvedValue({
            text: JSON.stringify({
                objects: [
                    {
                        label: 'cat',
                        box_2d: [100, 200, 1200, 800],
                        polygon: [
                            [-20, 100],
                            [500, 100],
                            [500, 1500],
                        ],
                    },
                    {
                        label: 'box_only',
                        box_2d: [50, 60, 250, 360],
                        polygon: [[60, 50]],
                    },
                ],
            }),
        });

        const result = await executeNb3ObjectSegmentation({
            getAIClient: () => ({ models: { generateContent } }) as any,
            imageDataUrl: pngUrl,
            point: { x: 400, y: 500 },
            query: 'the cat',
            resolvedDir: process.cwd(),
        });

        expect(generateContent).toHaveBeenCalledTimes(1);
        expect(generateContent.mock.calls[0][0].config.responseMimeType).toBe('application/json');
        expect(result.objects).toHaveLength(2);
        expect(result.objects[0].box2d).toEqual([100, 200, 1000, 800]);
        expect(result.objects[0].polygon).toEqual([
            [0, 100],
            [500, 100],
            [500, 1000],
        ]);
        expect(result.objects[1].polygon).toEqual([
            [60, 50],
            [360, 50],
            [360, 250],
            [60, 250],
        ]);
    });

    it('rejects non-image MIME and missing point+query with 400 on /api/images/segment', async () => {
        const routes = new Map<string, (req: any, res: any) => Promise<void>>();
        registerGenerateRoutes(
            { use: (route: string, fn: any) => routes.set(route, fn) },
            { getAIClient: () => ({ models: { generateContent: vi.fn() } }) as any, resolvedDir: process.cwd() },
        );

        const segmentHandler = routes.get('/api/images/segment')!;
        const badMime = await invokePostRoute(segmentHandler, '/api/images/segment', {
            imageDataUrl: `data:text/plain;base64,${Buffer.from('hi').toString('base64')}`,
            query: 'dog',
        });
        expect(badMime.status).toBe(400);

        const missingInputs = await invokePostRoute(segmentHandler, '/api/images/segment', {
            imageDataUrl: pngUrl,
        });
        expect(missingInputs.status).toBe(400);
    });

    it('handles POST /api/images/nb3-perception for depth & normals and rejects non-image input', async () => {
        const routes = new Map<string, (req: any, res: any) => Promise<void>>();
        const create = vi.fn().mockResolvedValue({
            id: 'inter_depth_1',
            steps: [
                {
                    type: 'model_output',
                    content: [{ type: 'image', mime_type: 'image/png', data: pngUrl.split(',')[1] }],
                },
            ],
        });

        registerGenerateRoutes(
            { use: (route: string, fn: any) => routes.set(route, fn) },
            { getAIClient: () => ({ interactions: { create } }) as any, resolvedDir: process.cwd() },
        );

        const handler = routes.get('/api/images/nb3-perception')!;

        const bad = await invokePostRoute(handler, '/api/images/nb3-perception', {
            imageDataUrl: `data:text/plain;base64,${Buffer.from('bad').toString('base64')}`,
            mode: 'depth',
        });
        expect(bad.status).toBe(400);

        const depthRes = await invokePostRoute(handler, '/api/images/nb3-perception', {
            imageDataUrl: pngUrl,
            mode: 'depth',
        });
        expect(depthRes.status).toBe(200);
        expect(depthRes.json.mode).toBe('depth');
        expect(depthRes.json.imageUrl).toContain('data:image/png;base64,');
        expect(depthRes.json.interactionId).toBe('inter_depth_1');

        const normalsRes = await invokePostRoute(handler, '/api/images/nb3-perception', {
            imageDataUrl: pngUrl,
            mode: 'normals',
        });
        expect(normalsRes.status).toBe(200);
        expect(normalsRes.json.mode).toBe('normals');
    });
});
