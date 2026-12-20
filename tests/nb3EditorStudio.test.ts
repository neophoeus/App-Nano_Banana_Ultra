/** @vitest-environment jsdom */

import { describe, expect, it, vi } from 'vitest';
import {
    buildLocalizedTextEditPrompt,
    canDirectUpscaleTo8K,
    exportBinaryMaskDataUrl,
    exportOutpaintHardMaskPair,
    hasActiveMaskShapes,
    normalizeSelectionRect,
    renderMaskShapesToCompositeCanvas,
    renderMaskShapesToOverlayCanvas,
    type MaskShape,
} from '../utils/nb3EditorStudio';

function createMockCanvasContext(options?: { pixels?: Uint8ClampedArray }) {
    const fillRect = vi.fn();
    const clearRect = vi.fn();
    const strokeRect = vi.fn();
    const drawImage = vi.fn();
    const beginPath = vi.fn();
    const moveTo = vi.fn();
    const lineTo = vi.fn();
    const stroke = vi.fn();
    const save = vi.fn();
    const restore = vi.fn();
    const translate = vi.fn();
    const rotate = vi.fn();
    const scale = vi.fn();
    const setLineDash = vi.fn();
    const getImageData = vi.fn((_x: number, _y: number, w: number, h: number) => ({
        data: options?.pixels ?? new Uint8ClampedArray(w * h * 4),
    }));

    const ctx = {
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 1,
        lineCap: 'butt',
        lineJoin: 'miter',
        globalCompositeOperation: 'source-over',
        imageSmoothingEnabled: true,
        imageSmoothingQuality: 'high',
        fillRect,
        clearRect,
        strokeRect,
        drawImage,
        beginPath,
        moveTo,
        lineTo,
        stroke,
        save,
        restore,
        translate,
        rotate,
        scale,
        setLineDash,
        getImageData,
    } as unknown as CanvasRenderingContext2D;

    return {
        ctx,
        fillRect,
        clearRect,
        strokeRect,
        drawImage,
        beginPath,
        moveTo,
        lineTo,
        stroke,
        save,
        restore,
        setLineDash,
        getImageData,
    };
}

describe('nb3EditorStudio helpers', () => {
    describe('normalizeSelectionRect', () => {
        it('normalizes inverted drag coordinates and clamps to image bounds', () => {
            expect(normalizeSelectionRect({ x: 180, y: 220 }, { x: 20, y: 10 }, { w: 150, h: 200 })).toEqual({
                x: 20,
                y: 10,
                width: 130,
                height: 190,
            });
        });

        it('ignores tiny accidental drags smaller than 4px', () => {
            expect(normalizeSelectionRect({ x: 10, y: 10 }, { x: 13, y: 40 })).toBeNull();
            expect(normalizeSelectionRect({ x: 10, y: 10 }, { x: 40, y: 12 })).toBeNull();
        });
    });

    describe('hasActiveMaskShapes', () => {
        it('returns false for empty arrays or eraser-only arrays', () => {
            expect(hasActiveMaskShapes([])).toBe(false);
            expect(
                hasActiveMaskShapes([
                    {
                        kind: 'eraser',
                        points: [{ x: 10, y: 10 }],
                        brushSize: 20,
                        color: '#000000',
                    },
                ]),
            ).toBe(false);
        });

        it('returns true when a valid brush stroke or selection rectangle is present', () => {
            expect(
                hasActiveMaskShapes([
                    {
                        kind: 'brush',
                        points: [{ x: 10, y: 10 }],
                        brushSize: 20,
                        color: '#ff3232',
                    },
                ]),
            ).toBe(true);
            expect(
                hasActiveMaskShapes([
                    {
                        kind: 'rect',
                        x: 10,
                        y: 20,
                        width: 40,
                        height: 30,
                        color: '#ff3232',
                    },
                ]),
            ).toBe(true);
        });
    });

    describe('canvas rendering & null-safety', () => {
        it('handles null 2D contexts gracefully without throwing', () => {
            const shapes: MaskShape[] = [
                { kind: 'rect', x: 10, y: 10, width: 50, height: 50, color: '#ff3232' },
            ];
            expect(() => renderMaskShapesToOverlayCanvas(null, shapes)).not.toThrow();
            expect(() =>
                renderMaskShapesToCompositeCanvas(null, {} as CanvasImageSource, 100, 100, shapes),
            ).not.toThrow();
            expect(exportBinaryMaskDataUrl(100, 100, shapes)).toBeNull();
            expect(
                exportOutpaintHardMaskPair({
                    img: {} as CanvasImageSource,
                    frameDims: { w: 100, h: 100 },
                    originalDims: { w: 80, h: 80 },
                    imgTransform: { x: 0, y: 0, scale: 1, rotation: 0 },
                }),
            ).toBeNull();
        });

        it('renders rect, brush, eraser (destination-out), and draft preview on overlay canvas', () => {
            const mock = createMockCanvasContext();
            const shapes: MaskShape[] = [
                { kind: 'rect', x: 10, y: 20, width: 80, height: 60, color: '#ff3232' },
                {
                    kind: 'brush',
                    points: [
                        { x: 5, y: 5 },
                        { x: 25, y: 25 },
                    ],
                    brushSize: 12,
                    color: '#ff3232',
                },
                {
                    kind: 'eraser',
                    points: [
                        { x: 15, y: 15 },
                        { x: 30, y: 30 },
                    ],
                    brushSize: 10,
                    color: '#000000',
                },
            ];

            renderMaskShapesToOverlayCanvas(mock.ctx, shapes, {
                strokeStyle: '#ff3232',
                draftRect: { x: 5, y: 5, width: 20, height: 20 },
            });

            expect(mock.fillRect).toHaveBeenCalledWith(10, 20, 80, 60);
            expect(mock.stroke).toHaveBeenCalledTimes(2);
            expect(mock.strokeRect).toHaveBeenCalledWith(5, 5, 20, 20);
            expect(mock.setLineDash).toHaveBeenCalledWith([6, 4]);
        });

        it('exports composite canvas with #00ff00 mask and eraser support', () => {
            const mainMock = createMockCanvasContext();
            const offscreenMock = createMockCanvasContext();
            const originalCreateElement = document.createElement.bind(document);
            const spy = vi.spyOn(document, 'createElement').mockImplementation((tagName: string) => {
                if (tagName === 'canvas') {
                    return {
                        width: 0,
                        height: 0,
                        getContext: () => offscreenMock.ctx,
                    } as unknown as HTMLCanvasElement;
                }
                return originalCreateElement(tagName);
            });

            try {
                const img = {} as CanvasImageSource;
                renderMaskShapesToCompositeCanvas(mainMock.ctx, img, 200, 150, [
                    { kind: 'rect', x: 10, y: 10, width: 40, height: 40, color: '#ff3232' },
                    { kind: 'eraser', points: [{ x: 20, y: 20 }], brushSize: 10, color: '#000000' },
                ]);

                expect(mainMock.drawImage).toHaveBeenCalledWith(img, 0, 0, 200, 150);
                expect(offscreenMock.fillRect).toHaveBeenCalledWith(10, 10, 40, 40);
                expect(offscreenMock.stroke).toHaveBeenCalledTimes(1);
                expect(mainMock.drawImage).toHaveBeenCalledTimes(2);
            } finally {
                spy.mockRestore();
            }
        });

        it('exports binary mask PNG when white pixels remain and returns null when all erased', () => {
            const whitePixels = new Uint8ClampedArray([255, 255, 255, 255]);
            const blackPixels = new Uint8ClampedArray([0, 0, 0, 255]);
            const originalCreateElement = document.createElement.bind(document);

            let activePixels = whitePixels;
            const spy = vi.spyOn(document, 'createElement').mockImplementation((tagName: string) => {
                if (tagName === 'canvas') {
                    const ctxMock = createMockCanvasContext({ pixels: activePixels });
                    return {
                        width: 0,
                        height: 0,
                        getContext: () => ctxMock.ctx,
                        toDataURL: () => 'data:image/png;base64,MASKDATA',
                    } as unknown as HTMLCanvasElement;
                }
                return originalCreateElement(tagName);
            });

            try {
                const shapes: MaskShape[] = [
                    { kind: 'rect', x: 0, y: 0, width: 20, height: 20, color: '#ff3232' },
                ];
                expect(exportBinaryMaskDataUrl(100, 100, shapes)).toBe('data:image/png;base64,MASKDATA');

                activePixels = blackPixels;
                expect(exportBinaryMaskDataUrl(100, 100, shapes)).toBeNull();
            } finally {
                spy.mockRestore();
            }
        });

        it('exports outpaint clean base + binary margin mask pair', () => {
            const originalCreateElement = document.createElement.bind(document);
            const createdCanvases: Array<{ label: string; fillStyles: string[] }> = [];
            let count = 0;

            const spy = vi.spyOn(document, 'createElement').mockImplementation((tagName: string) => {
                if (tagName === 'canvas') {
                    const idx = count++;
                    const entry = { label: idx === 0 ? 'base' : 'mask', fillStyles: [] as string[] };
                    createdCanvases.push(entry);
                    const ctxMock = createMockCanvasContext();
                    const origFillRect = ctxMock.fillRect;
                    ctxMock.ctx.fillRect = ((x: number, y: number, w: number, h: number) => {
                        entry.fillStyles.push(String(ctxMock.ctx.fillStyle));
                        origFillRect(x, y, w, h);
                    }) as CanvasRenderingContext2D['fillRect'];

                    return {
                        width: 0,
                        height: 0,
                        getContext: () => ctxMock.ctx,
                        toDataURL: () =>
                            idx === 0 ? 'data:image/png;base64,BASE' : 'data:image/png;base64,MASK',
                    } as unknown as HTMLCanvasElement;
                }
                return originalCreateElement(tagName);
            });

            try {
                const pair = exportOutpaintHardMaskPair({
                    img: {} as CanvasImageSource,
                    frameDims: { w: 1024, h: 576 },
                    originalDims: { w: 512, h: 512 },
                    imgTransform: { x: 0, y: 0, scale: 1, rotation: 0 },
                });

                expect(pair).toEqual({
                    baseImageInput: 'data:image/png;base64,BASE',
                    maskImageInput: 'data:image/png;base64,MASK',
                });
                expect(createdCanvases[1].fillStyles).toEqual(['#FFFFFF', '#000000']);
            } finally {
                spy.mockRestore();
            }
        });
    });

    describe('canDirectUpscaleTo8K', () => {
        it('requires source longest edge >= 2048px', () => {
            expect(canDirectUpscaleTo8K(1024, 1024)).toBe(false);
            expect(canDirectUpscaleTo8K(2047, 1500)).toBe(false);
            expect(canDirectUpscaleTo8K(2048, 1024)).toBe(true);
            expect(canDirectUpscaleTo8K(1024, 3000)).toBe(true);
            expect(canDirectUpscaleTo8K(0, 0)).toBe(false);
        });
    });

    describe('buildLocalizedTextEditPrompt', () => {
        it('returns base prompt untouched when targetText is empty', () => {
            expect(buildLocalizedTextEditPrompt('Clean sign', { targetText: '   ' })).toBe('Clean sign');
            expect(buildLocalizedTextEditPrompt('Clean sign', null)).toBe('Clean sign');
        });

        it('builds structured replacement instruction with sanitized font, normalized hex, and style preservation', () => {
            const prompt = buildLocalizedTextEditPrompt('Keep neon reflections.', {
                originalText: 'OPEN',
                targetText: 'WELCOME',
                fontFamily: '  "Bebas Neue"\n<script> ',
                brandHex: 'f0a',
                preserveSceneStyle: true,
            });

            expect(prompt).toContain('Keep neon reflections.');
            expect(prompt).toContain('Replace the existing text "OPEN" with "WELCOME" inside the selected region.');
            expect(prompt).toContain('Use Bebas Neue script typography.');
            expect(prompt).toContain('Use exact brand color #FF00AA for the lettering.');
            expect(prompt).toContain('Match the surrounding scene lighting');
        });

        it('omits style preservation instruction when disabled and ignores invalid hex', () => {
            const prompt = buildLocalizedTextEditPrompt('', {
                targetText: 'SALE 50%',
                brandHex: 'not-a-hex',
                preserveSceneStyle: false,
            });

            expect(prompt).toBe('Render the exact text "SALE 50%" inside the selected region.');
        });

        it('escapes quotes/backslashes, strips control chars, collapses whitespace, and caps length at 240 chars', () => {
            const longText = `A${'x'.repeat(280)}`;
            const prompt = buildLocalizedTextEditPrompt('', {
                originalText: `OLD\n\x07  "PATH\\1"  ${longText}`,
                targetText: `NEW\r\n\t "DIR\\2"   ${longText}`,
                preserveSceneStyle: false,
            });

            const expectedOrigPrefix = `OLD \\"PATH\\\\1\\" ${'A' + 'x'.repeat(226)}`;
            const expectedTargetPrefix = `NEW \\"DIR\\\\2\\" ${'A' + 'x'.repeat(227)}`;
            expect(prompt).not.toMatch(/[\x00-\x1F\x7F]/);
            expect(prompt).toContain(`"${expectedOrigPrefix}"`);
            expect(prompt).toContain(`"${expectedTargetPrefix}"`);
            const match = prompt.match(/Replace the existing text "((?:\\.|[^"\\])*)" with "((?:\\.|[^"\\])*)"/);
            expect(match).not.toBeNull();
            const unescapedOrig = match![1].replace(/\\"/g, '"').replace(/\\\\/g, '\\');
            const unescapedTarget = match![2].replace(/\\"/g, '"').replace(/\\\\/g, '\\');
            expect(unescapedOrig.length).toBeLessThanOrEqual(240);
            expect(unescapedTarget.length).toBeLessThanOrEqual(240);
        });
    });
});
