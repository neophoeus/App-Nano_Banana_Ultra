/** @vitest-environment jsdom */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import React from 'react';
import { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import GeneratedImage from '../components/GeneratedImage';
import NanoBananaCreativeDirectivesBar from '../components/NanoBananaCreativeDirectivesBar';
import SizeSelector from '../components/SizeSelector';
import WorkspaceViewerOverlay from '../components/WorkspaceViewerOverlay';
import { imageSavePlugin } from '../plugins/imageSavePlugin';
import { extractGeneratedContent } from '../plugins/routes/generateRoutes';
import { DEFAULT_MAX_JSON_BODY_BYTES, readJsonBody } from '../plugins/utils/apiHelpers';
import {
    extractImageDetailsFromDataUrl,
    extractPngHasAlpha,
    extractSvgDimensions,
} from '../plugins/utils/imageDimensions';
import {
    PART_MEDIA_RESOLUTION_LEVEL,
    resolveRoleMediaResolution,
    supportsModelPerPartMediaResolution,
} from '../plugins/utils/mediaResolution';
import { buildPromptEnhancerInstruction } from '../plugins/utils/promptHelpers';
import { findClosestImageSize } from '../utils/canvasWorkspace';
import {
    LAYER_DECOMPOSITION_DIRECTIVE,
    TRANSPARENT_ALPHA_DIRECTIVE,
    hasLayerDecompositionDirective,
    hasTransparentBackgroundDirective,
    insertBrandHexDirective,
    insertTypographyFontDirective,
    normalizeHexColorCode,
    sanitizeTypographyFontName,
    toggleLayerDecompositionDirective,
    toggleTransparentBackgroundDirective,
} from '../utils/creativeDirectives';
import { normalizeImageSidecarMetadata } from '../utils/imageSidecarMetadata';
import {
    MODEL_CAPABILITIES,
    normalizeImageSizeValue,
    normalizeSavedImageModel,
    resolveFallbackModelSize,
} from '../utils/modelCapabilities';
import { normalizeViewerComposerSettingsSnapshot } from '../utils/viewerComposerSettings';

type MockRequest = Readable & {
    method: string;
    url: string;
    headers: Record<string, string>;
};

type MockResponse = {
    writableEnded: boolean;
    destroyed: boolean;
    writeHead: (status: number, headers?: Record<string, string | number>) => void;
    flushHeaders: () => void;
    write: (chunk: Buffer | string) => void;
    end: (chunk?: Buffer | string) => void;
};

type MiddlewareHandler = (req: MockRequest, res: MockResponse, next?: () => void) => void | Promise<void>;

const tempDirs: string[] = [];

function createPngBuffer(options: {
    width: number;
    height: number;
    colorType: 0 | 2 | 3 | 4 | 6;
    includeTrns?: boolean;
}): Buffer {
    const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const ihdrData = Buffer.alloc(13);
    ihdrData.writeUInt32BE(options.width, 0);
    ihdrData.writeUInt32BE(options.height, 4);
    ihdrData[8] = 8; // bit depth
    ihdrData[9] = options.colorType;

    const makeChunk = (type: string, data: Buffer) => {
        const len = Buffer.alloc(4);
        len.writeUInt32BE(data.length, 0);
        const typeBuf = Buffer.from(type, 'ascii');
        const crc = Buffer.alloc(4);
        return Buffer.concat([len, typeBuf, data, crc]);
    };

    const chunks = [signature, makeChunk('IHDR', ihdrData)];
    if (options.includeTrns) {
        chunks.push(makeChunk('tRNS', Buffer.from([0x00])));
    }
    chunks.push(makeChunk('IDAT', Buffer.from([0x00])));
    chunks.push(makeChunk('IEND', Buffer.alloc(0)));
    return Buffer.concat(chunks);
}

async function invokeRoute(
    handler: MiddlewareHandler,
    options: {
        method: 'GET' | 'POST';
        url?: string;
        body?: unknown;
    },
): Promise<{ status: number; headers: Record<string, string | number>; bodyBuffer: Buffer; json: unknown }> {
    const bodyText = options.body !== undefined ? JSON.stringify(options.body) : '';
    const req = Readable.from(bodyText ? [Buffer.from(bodyText, 'utf8')] : []) as MockRequest;
    req.method = options.method;
    req.url = options.url || '/';
    req.headers = {
        host: 'localhost:5173',
        origin: 'http://localhost:5173',
        'content-type': 'application/json',
    };

    return new Promise((resolve) => {
        let status = 200;
        let headers: Record<string, string | number> = {};
        const chunks: Buffer[] = [];

        const res: MockResponse = {
            writableEnded: false,
            destroyed: false,
            writeHead(nextStatus: number, nextHeaders: Record<string, string | number> = {}) {
                status = nextStatus;
                headers = { ...headers, ...nextHeaders };
            },
            flushHeaders() {},
            write(chunk: Buffer | string) {
                chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8'));
            },
            end(chunk?: Buffer | string) {
                if (chunk) {
                    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8'));
                }
                res.writableEnded = true;
                const bodyBuffer = Buffer.concat(chunks);
                let json: unknown = null;
                try {
                    json = JSON.parse(bodyBuffer.toString('utf8'));
                } catch {
                    json = null;
                }
                resolve({ status, headers, bodyBuffer, json });
            },
        };

        void Promise.resolve(handler(req, res));
    });
}

describe('gemini-nano-banana-3 capabilities, 2K/8K pipeline, creative directives, Alpha/SVG, and viewer', () => {
    let container: HTMLDivElement;
    let root: Root;

    beforeEach(() => {
        (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
        container = document.createElement('div');
        document.body.appendChild(container);
        root = createRoot(container);
    });

    afterEach(() => {
        act(() => {
            root.unmount();
        });
        container.remove();
        delete (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT;

        while (tempDirs.length > 0) {
            const dir = tempDirs.pop();
            if (dir && fs.existsSync(dir)) {
                fs.rmSync(dir, { recursive: true, force: true });
            }
        }
    });

    it('exposes native 2K preference, 8K support, and smart size fallback/downgrade rules', () => {
        const nb3 = MODEL_CAPABILITIES['gemini-nano-banana-3'];
        const nb21 = MODEL_CAPABILITIES['gemini-nano-banana-2.1'];
        const lite = MODEL_CAPABILITIES['gemini-3.1-flash-lite-image'];
        const legacy = MODEL_CAPABILITIES['gemini-2.5-flash-image'];

        expect(nb3.supportedSizes).toEqual(['1K', '2K', '4K', '8K']);
        expect(nb3.nativeSizes).toEqual(['1K', '2K']);
        expect(nb3.preferredSize).toBe('2K');
        expect(nb3.supportsNativeAlpha).toBe(true);
        expect(nb3.supportsCreativeDirectives).toBe(true);
        expect(normalizeImageSizeValue('8K')).toBe('8K');
        expect(normalizeSavedImageModel('gemini-nano-banana-3-preview')).toBe('gemini-nano-banana-3');

        // Switching from unsupported 512 to NB3 prioritizes native 2K
        expect(resolveFallbackModelSize(nb3, '512')).toBe('2K');
        expect(resolveFallbackModelSize(nb3, null)).toBe('2K');
        expect(resolveFallbackModelSize(nb3, '8K')).toBe('8K');

        // Switching from 8K to 4K-capped models smartly downgrades to 4K
        expect(resolveFallbackModelSize(nb21, '8K')).toBe('4K');
        // Switching from 8K to 1K-capped Lite downgrades to 1K
        expect(resolveFallbackModelSize(lite, '8K')).toBe('1K');
        expect(resolveFallbackModelSize(legacy, '8K')).toBe('1K');

        const viewerNormalized = normalizeViewerComposerSettingsSnapshot({
            aspectRatio: '1:1',
            imageSize: '8K',
            imageStyle: 'None',
            imageModel: 'gemini-nano-banana-2.1',
            batchSize: 1,
        });
        expect(viewerNormalized.imageSize).toBe('4K');
    });

    it('supports 8K across canvasWorkspace, sidecar metadata, mediaResolution, and 120 MiB JSON body cap', async () => {
        expect(findClosestImageSize(8192, 8192)).toBe('8K');

        const sidecar = normalizeImageSidecarMetadata({
            model: 'gemini-nano-banana-3',
            requestedImageSize: '8K',
            actualOutput: { width: 8192, height: 8192, mimeType: 'image/png', hasAlpha: true },
        });
        expect(sidecar?.size).toBe('8K');
        expect(sidecar?.actualOutput?.hasAlpha).toBe(true);

        expect(supportsModelPerPartMediaResolution('gemini-nano-banana-3')).toBe(true);
        expect(
            resolveRoleMediaResolution({
                model: 'gemini-nano-banana-3',
                role: 'source',
                imageSize: '8K',
                optimizationMode: 'quality',
            }),
        ).toEqual({ level: PART_MEDIA_RESOLUTION_LEVEL.ULTRA_HIGH });
        expect(
            resolveRoleMediaResolution({
                model: 'gemini-nano-banana-3',
                role: 'edit',
                imageSize: '8K',
                optimizationMode: 'eco',
            }),
        ).toEqual({ level: PART_MEDIA_RESOLUTION_LEVEL.HIGH });

        expect(DEFAULT_MAX_JSON_BODY_BYTES).toBe(120 * 1024 * 1024);

        const smallReq = Readable.from([Buffer.from(JSON.stringify({ ok: true }), 'utf8')]);
        await expect(readJsonBody<{ ok: boolean }>(smallReq)).resolves.toEqual({ ok: true });

        const oversizedReq = Readable.from([Buffer.alloc(1024, 97)]);
        await expect(readJsonBody(oversizedReq, 512)).rejects.toMatchObject({ statusCode: 413 });
    });

    it('renders native 2K badge/hint and 8K advisory in SizeSelector while disabling 8K for unsupported models', () => {
        act(() => {
            root.render(
                React.createElement(SizeSelector, {
                    selectedSize: '8K',
                    onSelect: vi.fn(),
                    supportedSizes: MODEL_CAPABILITIES['gemini-nano-banana-3'].supportedSizes,
                    nativeSizes: MODEL_CAPABILITIES['gemini-nano-banana-3'].nativeSizes,
                    currentLanguage: 'en',
                }),
            );
        });

        expect(container.querySelector('[data-testid="size-selector-native-badge-2k"]')?.textContent).toBe('Native');
        expect(container.querySelector('[data-testid="size-selector-native-2k-hint"]')).not.toBeNull();
        const advisory = container.querySelector('[data-testid="size-selector-8k-advisory"]');
        expect(advisory).not.toBeNull();
        expect(advisory?.getAttribute('role')).toBe('note');

        const buttons = Array.from(container.querySelectorAll('button'));
        const button8k = buttons.find((btn) => btn.textContent?.includes('8K'));
        const button512 = buttons.find((btn) => btn.textContent?.includes('512'));
        expect(button8k?.disabled).toBe(false);
        expect(button512?.disabled).toBe(true);

        // Non-NB3 model disables 8K and hides native 2K badge
        act(() => {
            root.render(
                React.createElement(SizeSelector, {
                    selectedSize: '2K',
                    onSelect: vi.fn(),
                    supportedSizes: MODEL_CAPABILITIES['gemini-nano-banana-2.1'].supportedSizes,
                    nativeSizes: MODEL_CAPABILITIES['gemini-nano-banana-2.1'].nativeSizes,
                    currentLanguage: 'en',
                }),
            );
        });

        const nb21Buttons = Array.from(container.querySelectorAll('button'));
        const nb21Button8k = nb21Buttons.find((btn) => btn.textContent?.includes('8K'));
        expect(nb21Button8k?.disabled).toBe(true);
        expect(container.querySelector('[data-testid="size-selector-native-badge-2k"]')).toBeNull();
        expect(container.querySelector('[data-testid="size-selector-8k-advisory"]')).toBeNull();
    });

    it('handles creative directive toggles, #HEX validation, font sanitization, and Smart Rewrite preservation rules', () => {
        expect(hasTransparentBackgroundDirective('')).toBe(false);
        const withAlpha = toggleTransparentBackgroundDirective('');
        expect(withAlpha).toBe(TRANSPARENT_ALPHA_DIRECTIVE);
        expect(hasTransparentBackgroundDirective(withAlpha)).toBe(true);
        expect(toggleTransparentBackgroundDirective(withAlpha)).toBe('');

        const withBoth = toggleLayerDecompositionDirective('Studio product');
        expect(hasLayerDecompositionDirective(withBoth)).toBe(true);
        expect(withBoth).toContain(LAYER_DECOMPOSITION_DIRECTIVE);
        expect(toggleLayerDecompositionDirective(withBoth)).toBe('Studio product');

        expect(normalizeHexColorCode('abc')).toBe('#AABBCC');
        expect(normalizeHexColorCode(' #ff5500 ')).toBe('#FF5500');
        expect(normalizeHexColorCode('#ZZZZZZ')).toBeNull();
        expect(normalizeHexColorCode('1234')).toBeNull();

        const withHex = insertBrandHexDirective('Brand icon', '#abc');
        expect(withHex).toBe('Brand icon\nUse exact brand color #AABBCC.');
        // Idempotent duplicate hex insertion
        expect(insertBrandHexDirective(withHex, 'AABBCC')).toBe(withHex);
        expect(insertBrandHexDirective('Brand icon', 'invalid')).toBe('Brand icon');

        expect(sanitizeTypographyFontName('  "Inter" <script>  ')).toBe('Inter script');
        expect(sanitizeTypographyFontName('"""')).toBeNull();
        expect(insertTypographyFontDirective('Poster', '"Playfair Display"')).toBe(
            'Poster\nRender typography using Playfair Display font.',
        );

        const enhancerPrompt = buildPromptEnhancerInstruction('zh_TW');
        expect(enhancerPrompt).toContain('CREATIVE DIRECTIVE PRESERVATION');
        expect(enhancerPrompt).toContain('#HEX');
    });

    it('drives NanoBananaCreativeDirectivesBar interactions cleanly', () => {
        let promptValue = 'Minimalist badge';
        const onPromptChange = vi.fn((next: string) => {
            promptValue = next;
        });

        const renderBar = () => {
            act(() => {
                root.render(
                    React.createElement(NanoBananaCreativeDirectivesBar, {
                        prompt: promptValue,
                        onPromptChange,
                        currentLanguage: 'en',
                    }),
                );
            });
        };

        renderBar();
        const transparentBtn = container.querySelector('[data-testid="nb3-directive-transparent"]') as HTMLButtonElement;
        act(() => {
            transparentBtn.click();
        });
        expect(hasTransparentBackgroundDirective(promptValue)).toBe(true);
        renderBar();
        expect((container.querySelector('[data-testid="nb3-directive-transparent"]') as HTMLButtonElement).getAttribute('aria-pressed')).toBe('true');

        // Hex popover validation + insert
        act(() => {
            (container.querySelector('[data-testid="nb3-directive-hex-trigger"]') as HTMLButtonElement).click();
        });
        const hexInput = container.querySelector('[data-testid="nb3-directive-hex-input"]') as HTMLInputElement;
        act(() => {
            const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
            setValue.call(hexInput, 'not-hex');
            hexInput.dispatchEvent(new Event('input', { bubbles: true }));
        });
        act(() => {
            (container.querySelector('[data-testid="nb3-directive-hex-apply"]') as HTMLButtonElement).click();
        });
        expect(container.querySelector('[data-testid="nb3-directive-hex-error"]')).not.toBeNull();

        act(() => {
            const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
            setValue.call(hexInput, '#0f9');
            hexInput.dispatchEvent(new Event('input', { bubbles: true }));
        });
        act(() => {
            (container.querySelector('[data-testid="nb3-directive-hex-apply"]') as HTMLButtonElement).click();
        });
        expect(promptValue).toContain('#00FF99');

        // Font popover preset insertion
        renderBar();
        act(() => {
            (container.querySelector('[data-testid="nb3-directive-font-trigger"]') as HTMLButtonElement).click();
        });
        const fontPopover = container.querySelector('[data-testid="nb3-directive-font-popover"]')!;
        const interPreset = Array.from(fontPopover.querySelectorAll('button')).find((b) => b.textContent === 'Inter')!;
        act(() => {
            interPreset.click();
        });
        expect(promptValue).toContain('Render typography using Inter font.');
    });

    it('detects PNG alpha channels, parses SVG dimensions, and enforces sandboxed CSP headers on SVG load', async () => {
        const rgbaPng = createPngBuffer({ width: 128, height: 128, colorType: 6 });
        const grayAlphaPng = createPngBuffer({ width: 64, height: 64, colorType: 4 });
        const rgbOpaquePng = createPngBuffer({ width: 128, height: 128, colorType: 2 });
        const indexedTrnsPng = createPngBuffer({ width: 32, height: 32, colorType: 3, includeTrns: true });

        expect(extractPngHasAlpha(rgbaPng)).toBe(true);
        expect(extractPngHasAlpha(grayAlphaPng)).toBe(true);
        expect(extractPngHasAlpha(rgbOpaquePng)).toBe(false);
        expect(extractPngHasAlpha(indexedTrnsPng)).toBe(true);

        const svgWithSize = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="512px" height="256"></svg>');
        const svgWithViewBox = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 768"></svg>');
        const svgWithHyphenatedAttr = Buffer.from(
            '<svg xmlns="http://www.w3.org/2000/svg" stroke-width="2" line-height="12" viewBox="0 0 512 512"></svg>',
        );
        const svgSubPixel = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="0.2" height="0.2"></svg>');
        expect(extractSvgDimensions(svgWithSize)).toEqual({ width: 512, height: 256 });
        expect(extractSvgDimensions(svgWithViewBox)).toEqual({ width: 1024, height: 768 });
        expect(extractSvgDimensions(svgWithHyphenatedAttr)).toEqual({ width: 512, height: 512 });
        expect(extractSvgDimensions(svgSubPixel)).toBeNull();

        const rgbaDetails = extractImageDetailsFromDataUrl(`data:image/png;base64,${rgbaPng.toString('base64')}`);
        expect(rgbaDetails).toEqual({
            mimeType: 'image/png',
            dimensions: { width: 128, height: 128 },
            hasAlpha: true,
        });

        const svgDetails = extractImageDetailsFromDataUrl(`data:image/svg+xml;base64,${svgWithViewBox.toString('base64')}`);
        expect(svgDetails).toEqual({
            mimeType: 'image/svg+xml',
            dimensions: { width: 1024, height: 768 },
        });

        const outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nb3-svg-alpha-'));
        tempDirs.push(outputDir);
        const handlers = new Map<string, MiddlewareHandler>();
        const plugin = imageSavePlugin({ geminiApiKey: 'test-key', outputDir });
        const configureServer =
            typeof plugin.configureServer === 'function' ? plugin.configureServer : plugin.configureServer?.handler;
        const mockServer = {
            middlewares: {
                use(route: string, handler: MiddlewareHandler) {
                    handlers.set(route, handler);
                },
            },
        };
        configureServer?.(mockServer as unknown as Parameters<NonNullable<typeof configureServer>>[0]);

        const saveHandler = handlers.get('/api/save-image')!;
        const loadHandler = handlers.get('/api/load-image')!;

        const saveSvgRes = await invokeRoute(saveHandler, {
            method: 'POST',
            body: {
                data: `data:image/svg+xml;base64,${svgWithViewBox.toString('base64')}`,
                filename: 'vector-layer.svg',
                metadata: { model: 'gemini-nano-banana-3', prompt: 'Vector graphic' },
            },
        });
        expect(saveSvgRes.status).toBe(200);
        expect(fs.existsSync(path.join(outputDir, 'vector-layer.svg'))).toBe(true);

        const loadSvgRes = await invokeRoute(loadHandler, {
            method: 'GET',
            url: '/api/load-image?filename=vector-layer.svg',
        });
        expect(loadSvgRes.status).toBe(200);
        expect(loadSvgRes.headers['Content-Type']).toBe('image/svg+xml');
        expect(String(loadSvgRes.headers['Content-Security-Policy'])).toContain('sandbox');
        expect(loadSvgRes.headers['X-Content-Type-Options']).toBe('nosniff');

        const saveAlphaRes = await invokeRoute(saveHandler, {
            method: 'POST',
            body: {
                data: `data:image/png;base64,${rgbaPng.toString('base64')}`,
                filename: 'alpha-cutout.png',
                metadata: { model: 'gemini-nano-banana-3', prompt: 'Cutout' },
            },
        });
        expect(saveAlphaRes.status).toBe(200);
        const sidecarJson = JSON.parse(fs.readFileSync(path.join(outputDir, 'alpha-cutout.json'), 'utf8'));
        expect(sidecarJson.actualOutput.hasAlpha).toBe(true);
    });

    it('stably selects the first equal-area output-image layer and preserves all layers in resultParts', () => {
        const layer0 = createPngBuffer({ width: 2048, height: 2048, colorType: 2 }).toString('base64');
        const layer1 = createPngBuffer({ width: 2048, height: 2048, colorType: 6 }).toString('base64');

        const extracted = extractGeneratedContent({
            candidates: [
                {
                    finishReason: 'STOP',
                    content: {
                        parts: [
                            { inlineData: { mimeType: 'image/png', data: layer0 } },
                            { inlineData: { mimeType: 'image/png', data: layer1 } },
                        ],
                    },
                },
            ],
        });

        expect(extracted.imageUrl).toBe(`data:image/png;base64,${layer0}`);
        expect(extracted.outputImagePartCount).toBe(2);
        expect(extracted.resultParts).toHaveLength(2);
    });

    it('toggles alpha checkerboard on GeneratedImage stage and switches/resets layers in WorkspaceViewerOverlay', () => {
        act(() => {
            root.render(
                React.createElement(GeneratedImage, {
                    imageUrls: ['https://example.com/layer0.png'],
                    isLoading: false,
                    onGenerate: vi.fn(),
                    currentLanguage: 'en',
                }),
            );
        });

        const stageToggle = container.querySelector('[data-testid="stage-alpha-checkerboard-toggle"]') as HTMLButtonElement;
        expect(stageToggle.getAttribute('aria-pressed')).toBe('false');
        act(() => {
            stageToggle.click();
        });
        expect(stageToggle.getAttribute('aria-pressed')).toBe('true');

        const outputLayers = [
            { sequence: 0, imageUrl: 'https://example.com/layer0.png', mimeType: 'image/png' },
            { sequence: 1, imageUrl: 'https://example.com/layer1.png', mimeType: 'image/png' },
        ];

        const renderViewer = (activeViewerImage: string, isOpen = true) => {
            act(() => {
                root.render(
                    React.createElement(WorkspaceViewerOverlay, {
                        currentLanguage: 'en',
                        isOpen,
                        activeViewerImage,
                        generatedImageCount: 1,
                        outputLayers,
                        prompt: 'Layered artwork',
                        effectiveThoughts: null,
                        thoughtStateMessage: 'None',
                        provenancePanel: null,
                        sessionHintEntries: [],
                        formatSessionHintKey: (k) => k,
                        formatSessionHintValue: (_k, v) => String(v),
                        onClose: vi.fn(),
                        onMoveViewer: vi.fn(),
                    }),
                );
            });
        };

        renderViewer('https://example.com/layer0.png', true);

        const viewerToggle = container.querySelector('[data-testid="viewer-alpha-checkerboard-toggle"]') as HTMLButtonElement;
        act(() => {
            viewerToggle.click();
        });
        expect(viewerToggle.getAttribute('aria-pressed')).toBe('true');

        const layer1Btn = container.querySelector('[data-testid="viewer-output-layer-1"]') as HTMLButtonElement;
        act(() => {
            layer1Btn.click();
        });
        const img = container.querySelector('[data-testid="workspace-viewer-overlay"] img') as HTMLImageElement;
        expect(img.getAttribute('src')).toBe('https://example.com/layer1.png');

        // Switching activeViewerImage resets selectedLayerIndex to 0
        renderViewer('https://example.com/another-turn.png', true);
        const resetImg = container.querySelector('[data-testid="workspace-viewer-overlay"] img') as HTMLImageElement;
        expect(resetImg.getAttribute('src')).toBe('https://example.com/layer0.png');
    });
});
