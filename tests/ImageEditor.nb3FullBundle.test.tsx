/** @vitest-environment jsdom */

import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ImageEditor from '../components/ImageEditor';
import type { EditorLayerItem } from '../types';
import { encodeSvgToDataUrl } from '../utils/nb3SvgInspector';

function createMockCtx(fillStyleLog?: string[], pixels?: Uint8ClampedArray) {
    const ctx: Record<string, unknown> = {
        canvas: { width: 1024, height: 1024 },
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 1,
        lineCap: 'butt',
        lineJoin: 'miter',
        globalAlpha: 1,
        globalCompositeOperation: 'source-over',
        imageSmoothingEnabled: true,
        imageSmoothingQuality: 'high',
        clearRect: vi.fn(),
        fillRect: vi.fn(function (this: any) {
            fillStyleLog?.push(String(this.fillStyle));
        }),
        strokeRect: vi.fn(),
        drawImage: vi.fn(),
        beginPath: vi.fn(),
        closePath: vi.fn(),
        moveTo: vi.fn(),
        lineTo: vi.fn(),
        arc: vi.fn(),
        fill: vi.fn(),
        stroke: vi.fn(),
        save: vi.fn(),
        restore: vi.fn(),
        translate: vi.fn(),
        rotate: vi.fn(),
        scale: vi.fn(),
        setLineDash: vi.fn(),
        createImageData: vi.fn((w: number, h: number) => ({
            data: new Uint8ClampedArray(w * h * 4),
            width: w,
            height: h,
        })),
        putImageData: vi.fn(),
        getImageData: vi.fn((_x: number, _y: number, w: number, h: number) => ({
            data: pixels ?? new Uint8ClampedArray(w * h * 4).fill(0),
            width: w,
            height: h,
        })),
    };
    return ctx as unknown as CanvasRenderingContext2D;
}

function setInputValue(input: HTMLInputElement | HTMLSelectElement, value: string) {
    const proto = Object.getPrototypeOf(input);
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    setter?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
}

describe('ImageEditor NB3 Full 6-Pillar Bundle', () => {
    let container: HTMLDivElement;
    let root: Root;
    let originalImage: typeof Image;
    let getContextSpy: ReturnType<typeof vi.spyOn>;
    let toDataURLSpy: ReturnType<typeof vi.spyOn>;
    let rectSpy: ReturnType<typeof vi.spyOn>;
    let fetchSpy: ReturnType<typeof vi.spyOn>;
    let originalClientWidth: PropertyDescriptor | undefined;
    let originalClientHeight: PropertyDescriptor | undefined;
    let fillStyles: string[];
    let mockPixels: Uint8ClampedArray;
    let nextCanvasIdx: number;

    beforeEach(() => {
        (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
        container = document.createElement('div');
        document.body.appendChild(container);
        root = createRoot(container);

        fillStyles = [];
        mockPixels = new Uint8ClampedArray([255, 255, 255, 255]);
        nextCanvasIdx = 0;

        originalClientWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
        originalClientHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientHeight');
        Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 1024 });
        Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 1024 });
        rectSpy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
            left: 0,
            top: 0,
            right: 1024,
            bottom: 1024,
            width: 1024,
            height: 1024,
            x: 0,
            y: 0,
            toJSON: () => ({}),
        } as DOMRect);

        originalImage = globalThis.Image;
        class MockImage {
            width = 1024;
            height = 1024;
            crossOrigin = '';
            onload: (() => void) | null = null;
            private _src = '';
            set src(value: string) {
                this._src = value;
                queueMicrotask(() => {
                    this.onload?.();
                });
            }
            get src() {
                return this._src;
            }
        }
        globalThis.Image = MockImage as unknown as typeof Image;

        getContextSpy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => {
            return createMockCtx(fillStyles, mockPixels);
        });
        toDataURLSpy = vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(() => {
            return `data:image/png;base64,CANVAS_${nextCanvasIdx++}`;
        });
        fetchSpy = vi.spyOn(globalThis, 'fetch');
    });

    afterEach(() => {
        act(() => {
            root.unmount();
        });
        container.remove();
        globalThis.Image = originalImage;
        getContextSpy.mockRestore();
        toDataURLSpy.mockRestore();
        rectSpy.mockRestore();
        fetchSpy.mockRestore();
        if (originalClientWidth) {
            Object.defineProperty(HTMLElement.prototype, 'clientWidth', originalClientWidth);
        }
        if (originalClientHeight) {
            Object.defineProperty(HTMLElement.prototype, 'clientHeight', originalClientHeight);
        }
        (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
    });

    const renderEditor = async (overrides: Partial<React.ComponentProps<typeof ImageEditor>> = {}) => {
        const onGenerate = vi.fn();
        const onModeChange = vi.fn();
        const onRatioChange = vi.fn();
        const onCancel = vi.fn();

        await act(async () => {
            root.render(
                <ImageEditor
                    initialImageUrl="data:image/png;base64,SOURCE_IMG"
                    initialPreparedSource={{ width: 1024, height: 1024, wasResized: false }}
                    initialPrompt="Studio prompt"
                    initialObjectImages={[]}
                    initialCharacterImages={[]}
                    initialRatio="1:1"
                    initialSize="2K"
                    initialBatchSize={1}
                    prompt="Studio prompt"
                    onPromptChange={vi.fn()}
                    objectImages={[]}
                    onObjectImagesChange={vi.fn()}
                    characterImages={[]}
                    onCharacterImagesChange={vi.fn()}
                    mode="inpaint"
                    onModeChange={onModeChange}
                    ratio="1:1"
                    onRatioChange={onRatioChange}
                    size="2K"
                    onSizeChange={vi.fn()}
                    batchSize={1}
                    onBatchSizeChange={vi.fn()}
                    onGenerate={onGenerate}
                    onCancel={onCancel}
                    isGenerating={false}
                    currentLanguage="en"
                    error={null}
                    imageModel="gemini-nano-banana-3"
                    leftDockTopOffset={120}
                    {...overrides}
                />,
            );
            await Promise.resolve();
        });

        return { onGenerate, onModeChange, onRatioChange, onCancel };
    };

    it('Pillar 1: supports lasso, smart-select (/api/images/segment), invert mask, magic erase, and move-selection', async () => {
        fetchSpy.mockResolvedValueOnce(
            new Response(
                JSON.stringify({
                    objects: [
                        {
                            label: 'mug',
                            box2d: [100, 100, 400, 400],
                            polygon: [
                                [100, 100],
                                [400, 100],
                                [400, 400],
                                [100, 400],
                            ],
                        },
                    ],
                }),
                { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
        );

        const { onGenerate } = await renderEditor();
        const surface = container.querySelector('[data-testid="editor-event-surface"]') as HTMLDivElement;
        const PointerCtor = window.PointerEvent || MouseEvent;

        // Freeform lasso
        act(() => {
            (container.querySelector('[data-testid="editor-tool-lasso"]') as HTMLButtonElement).click();
        });
        act(() => {
            surface.dispatchEvent(new PointerCtor('pointerdown', { bubbles: true, clientX: 100, clientY: 100, button: 0 }));
        });
        act(() => {
            surface.dispatchEvent(new PointerCtor('pointermove', { bubbles: true, clientX: 200, clientY: 100, button: 0 }));
        });
        act(() => {
            surface.dispatchEvent(new PointerCtor('pointermove', { bubbles: true, clientX: 150, clientY: 220, button: 0 }));
        });
        act(() => {
            surface.dispatchEvent(new PointerCtor('pointerup', { bubbles: true }));
        });

        // Invert mask toggle
        const invertBtn = container.querySelector('[data-testid="editor-mask-invert-toggle"]') as HTMLButtonElement;
        act(() => {
            invertBtn.click();
        });
        expect(invertBtn.getAttribute('aria-pressed')).toBe('true');

        // Smart select query
        act(() => {
            (container.querySelector('[data-testid="editor-tool-smart-select"]') as HTMLButtonElement).click();
        });
        const queryInput = container.querySelector('[data-testid="editor-smart-select-query"]') as HTMLInputElement;
        act(() => {
            setInputValue(queryInput, 'ceramic mug');
        });
        await act(async () => {
            (container.querySelector('[data-testid="editor-smart-select-run"]') as HTMLButtonElement).click();
            await Promise.resolve();
            await Promise.resolve();
        });
        expect(fetchSpy).toHaveBeenCalledWith(
            '/api/images/segment',
            expect.objectContaining({ method: 'POST' }),
        );

        // Magic Erase (with invert ON, mock buffer needs a black/unselected pixel that inverts to white)
        mockPixels = new Uint8ClampedArray([0, 0, 0, 255]);
        act(() => {
            (container.querySelector('[data-testid="editor-magic-erase-btn"]') as HTMLButtonElement).click();
        });
        expect(onGenerate).toHaveBeenCalledTimes(1);
        expect(onGenerate.mock.calls[0][4]).toBe('Magic Erase');
        expect(onGenerate.mock.calls[0][9].task).toBe('hard_mask_edit');

        // Move selection enabled & submits Object Reposition
        act(() => {
            (container.querySelector('[data-testid="editor-tool-move-selection"]') as HTMLButtonElement).click();
        });
        act(() => {
            surface.dispatchEvent(new PointerCtor('pointerdown', { bubbles: true, clientX: 200, clientY: 200, button: 0 }));
        });
        act(() => {
            surface.dispatchEvent(new PointerCtor('pointermove', { bubbles: true, clientX: 260, clientY: 230, button: 0 }));
        });
        act(() => {
            surface.dispatchEvent(new PointerCtor('pointerup', { bubbles: true }));
        });
        act(() => {
            (container.querySelector('[data-testid="editor-generate"]') as HTMLButtonElement).click();
        });
        expect(onGenerate).toHaveBeenCalledTimes(2);
        expect(onGenerate.mock.calls[1][4]).toBe('Object Reposition');
        expect(onGenerate.mock.calls[1][9]).toMatchObject({ task: 'hard_mask_edit' });

        // Smart Select canvas click-point mode
        fetchSpy.mockResolvedValueOnce(
            new Response(
                JSON.stringify({ objects: [] }),
                { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
        );
        act(() => {
            (container.querySelector('[data-testid="editor-tool-smart-select"]') as HTMLButtonElement).click();
        });
        await act(async () => {
            surface.dispatchEvent(new PointerCtor('pointerdown', { bubbles: true, clientX: 512, clientY: 512, button: 0 }));
            await Promise.resolve();
            await Promise.resolve();
        });
        const segPointCall = fetchSpy.mock.calls.find(
            (call: unknown[]) =>
                call[0] === '/api/images/segment' && String((call[1] as RequestInit | undefined)?.body || '').includes('"point"'),
        );
        expect(segPointCall).toBeDefined();
    });

    it('Pillar 2 & 3: reorders/deletes/transforms/flattens/harmonizes layers and edits SVG live without calling onGenerate', async () => {
        const svgDataUrl = encodeSvgToDataUrl(
            '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><g id="bg" fill="#111111"><rect width="200" height="100"/></g><text x="10" y="50" fill="#ffffff" font-size="20">Hello</text></svg>',
        );
        const layers: EditorLayerItem[] = [
            { id: 'l1', label: 'SVG Layer', imageUrl: svgDataUrl, mimeType: 'image/svg+xml', visible: true },
            { id: 'l2', label: 'Raster Layer', imageUrl: 'data:image/png;base64,RASTER', mimeType: 'image/png', visible: true },
        ];

        const { onGenerate } = await renderEditor({ mode: 'layers', initialLayers: layers });

        // Live SVG inspector visible and updates layer imageUrl immediately without calling onGenerate
        expect(container.querySelector('[data-testid="nb3-svg-inspector"]')).not.toBeNull();
        const svgTextInput = container.querySelector('[data-testid="nb3-svg-text-input-0"]') as HTMLInputElement;
        act(() => {
            setInputValue(svgTextInput, 'Updated Vector');
        });
        expect(onGenerate).not.toHaveBeenCalled();
        const svgImg = container.querySelector('[data-testid="editor-layer-canvas-img-l1"]') as HTMLImageElement;
        expect(svgImg.src).not.toBe(svgDataUrl);

        // Live SVG group color input holds partial typing without snapping back, then commits valid hex
        const groupColorInput = container.querySelector('[data-testid="nb3-svg-group-color-0"]') as HTMLInputElement;
        act(() => {
            setInputValue(groupColorInput, '#00f');
        });
        expect(groupColorInput.value).toBe('#00f');
        act(() => {
            setInputValue(groupColorInput, '#00ff88');
        });
        expect(decodeURIComponent(atob(svgImg.src.split(',')[1]))).toContain('#00FF88');

        // Opacity, scale, rotation sliders
        act(() => {
            setInputValue(container.querySelector('[data-testid="editor-layer-opacity-slider"]') as HTMLInputElement, '50');
            setInputValue(container.querySelector('[data-testid="editor-layer-scale-slider"]') as HTMLInputElement, '1.5');
            setInputValue(container.querySelector('[data-testid="editor-layer-rotation-slider"]') as HTMLInputElement, '30');
        });
        expect(svgImg.style.opacity).toBe('0.5');
        expect(svgImg.style.transform).toContain('rotate(30deg)');
        expect(svgImg.style.transform).toContain('scale(1.5)');

        // Canvas drag reposition in layers mode
        const layerSurface = container.querySelector('[data-testid="editor-event-surface"]') as HTMLDivElement;
        const PointerCtor = window.PointerEvent || MouseEvent;
        act(() => {
            layerSurface.dispatchEvent(new PointerCtor('pointerdown', { bubbles: true, clientX: 200, clientY: 200, button: 0 }));
        });
        act(() => {
            layerSurface.dispatchEvent(new PointerCtor('pointermove', { bubbles: true, clientX: 240, clientY: 220, button: 0 }));
        });
        act(() => {
            layerSurface.dispatchEvent(new PointerCtor('pointerup', { bubbles: true }));
        });
        expect(svgImg.style.transform).toContain('translate(');

        // Z-index reorder up then down
        act(() => {
            (container.querySelector('[data-testid="editor-layer-up-l1"]') as HTMLButtonElement).click();
        });
        let layerImgs = Array.from(container.querySelectorAll('[data-testid^="editor-layer-canvas-img-"]'));
        expect(layerImgs[1].getAttribute('data-testid')).toBe('editor-layer-canvas-img-l1');
        act(() => {
            (container.querySelector('[data-testid="editor-layer-down-l1"]') as HTMLButtonElement).click();
        });
        layerImgs = Array.from(container.querySelectorAll('[data-testid^="editor-layer-canvas-img-"]'));
        expect(layerImgs[0].getAttribute('data-testid')).toBe('editor-layer-canvas-img-l1');

        // Flatten PNG button exists, runs, and triggers anchor download
        const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
        try {
            await act(async () => {
                (container.querySelector('[data-testid="editor-layers-flatten-btn"]') as HTMLButtonElement).click();
                await Promise.resolve();
                await Promise.resolve();
                await Promise.resolve();
            });
            expect(clickSpy).toHaveBeenCalledTimes(1);
        } finally {
            clickSpy.mockRestore();
        }

        // AI Harmonize calls onGenerate
        await act(async () => {
            (container.querySelector('[data-testid="editor-nb3-action-harmonize"]') as HTMLButtonElement).click();
            await Promise.resolve();
        });
        expect(onGenerate).toHaveBeenCalledTimes(1);
        expect(onGenerate.mock.calls[0][4]).toBe('Layer Harmonize');

        // Delete layer
        act(() => {
            (container.querySelector('[data-testid="editor-layer-delete-l2"]') as HTMLButtonElement).click();
        });
        expect(container.querySelector('[data-testid="editor-layer-item-l2"]')).toBeNull();
    });

    it('Pillar 4: fetches NB3 neural depth and submits Revolve Hard Mask on NB3 (while non-NB3 keeps #00ff00)', async () => {
        fetchSpy.mockResolvedValueOnce(
            new Response(
                JSON.stringify({
                    imageUrl: 'data:image/png;base64,DEPTHMAP',
                    mimeType: 'image/png',
                    mode: 'depth',
                }),
                { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
        );

        const { onGenerate } = await renderEditor({ mode: 'revolve' });
        const depthBtn = container.querySelector('[data-testid="editor-revolve-nb3-depth-btn"]') as HTMLButtonElement;
        expect(depthBtn).not.toBeNull();

        await act(async () => {
            depthBtn.click();
            await Promise.resolve();
            await Promise.resolve();
            await Promise.resolve();
        });
        expect(fetchSpy).toHaveBeenCalledWith(
            '/api/images/nb3-perception',
            expect.objectContaining({ method: 'POST' }),
        );
        expect(container.querySelector('[data-testid="editor-revolve-neural-depth-badge"]')).not.toBeNull();

        // Provide opaque pixels for building the point cloud, then zero-alpha for the coverage mask readback
        // so exportRevolveHardMaskPair detects uncovered disocclusion pixels and emits hard_mask_edit.
        const opaquePixel = new Uint8ClampedArray(1024 * 1024 * 4);
        for (let i = 0; i < opaquePixel.length; i += 4) {
            opaquePixel[i] = 180;
            opaquePixel[i + 1] = 120;
            opaquePixel[i + 2] = 90;
            opaquePixel[i + 3] = 255;
        }
        const transparentPixel = new Uint8ClampedArray(1024 * 1024 * 4);
        let readbackCount = 0;
        getContextSpy.mockImplementation(() => {
            const ctx = createMockCtx(fillStyles, opaquePixel);
            ctx.getImageData = vi.fn((_x: number, _y: number, w: number, h: number) => {
                // First call builds submissionCloud (opaque), subsequent calls check coverage (transparent gap)
                readbackCount += 1;
                const src = readbackCount === 1 ? opaquePixel : transparentPixel;
                return {
                    data: src.subarray(0, w * h * 4),
                    width: w,
                    height: h,
                } as ImageData;
            });
            return ctx;
        });
        act(() => {
            (container.querySelector('[data-testid="editor-generate"]') as HTMLButtonElement).click();
        });
        expect(onGenerate).toHaveBeenCalledTimes(1);
        expect(onGenerate.mock.calls[0][4]).toBe('Revolve Hard Mask');
        expect(onGenerate.mock.calls[0][9].task).toBe('hard_mask_edit');

        // Non-NB3 keeps #00ff00 green background
        fillStyles.length = 0;
        const { onGenerate: onLegacyGen } = await renderEditor({
            mode: 'revolve',
            imageModel: 'gemini-3.1-flash-image',
        });
        act(() => {
            (container.querySelector('[data-testid="editor-generate"]') as HTMLButtonElement).click();
        });
        expect(onLegacyGen).toHaveBeenCalledTimes(1);
        expect(onLegacyGen.mock.calls[0].length).toBe(9);
        expect(fillStyles).toContain('#00ff00');
    });

    it('Pillar 5: supports Outpaint 8-way drag handles and Mask Dilation selector (0/3/6)', async () => {
        const { onRatioChange } = await renderEditor({ mode: 'outpaint' });
        const handleN = container.querySelector('[data-testid="editor-outpaint-handle-n"]') as HTMLButtonElement;
        expect(handleN).not.toBeNull();
        expect(container.querySelector('[data-testid="editor-outpaint-handle-se"]')).not.toBeNull();

        const PointerCtor = window.PointerEvent || MouseEvent;
        act(() => {
            handleN.dispatchEvent(new PointerCtor('pointerdown', { bubbles: true, clientX: 500, clientY: 200, button: 0 }));
        });
        act(() => {
            window.dispatchEvent(new Event('mousemove'));
            container.querySelector('[data-testid="editor-event-surface"]')!.dispatchEvent(
                new PointerCtor('pointermove', { bubbles: true, clientX: 500, clientY: 100, button: 0 }),
            );
        });
        act(() => {
            container.querySelector('[data-testid="editor-event-surface"]')!.dispatchEvent(
                new PointerCtor('pointerup', { bubbles: true }),
            );
        });
        expect(onRatioChange).toHaveBeenCalled();

        // Check dilation select in inpaint mode
        const { onGenerate } = await renderEditor({ mode: 'inpaint' });
        const dilationSelect = container.querySelector('[data-testid="editor-mask-dilation-select"]') as HTMLSelectElement;
        act(() => {
            setInputValue(dilationSelect, '6');
        });
        const surface = container.querySelector('[data-testid="editor-event-surface"]') as HTMLDivElement;
        act(() => {
            (container.querySelector('[data-testid="editor-tool-rect"]') as HTMLButtonElement).click();
        });
        act(() => {
            surface.dispatchEvent(new PointerCtor('pointerdown', { bubbles: true, clientX: 50, clientY: 50, button: 0 }));
        });
        act(() => {
            surface.dispatchEvent(new PointerCtor('pointermove', { bubbles: true, clientX: 200, clientY: 200, button: 0 }));
        });
        act(() => {
            surface.dispatchEvent(new PointerCtor('pointerup', { bubbles: true }));
        });
        act(() => {
            (container.querySelector('[data-testid="editor-generate"]') as HTMLButtonElement).click();
        });
        expect(onGenerate.mock.calls[0][9].maskDilationPx).toBe(6);
    });

    it('Pillar 6: forwards keepEditorOpen and previousInteractionId only on eligible tasks when Stay in Studio is enabled', async () => {
        const { onGenerate } = await renderEditor({
            mode: 'inpaint',
            initialNb3InteractionId: 'inter_prev_42',
        });

        const stayToggle = container.querySelector('[data-testid="editor-stay-in-studio-toggle"]') as HTMLInputElement;
        expect(stayToggle.checked).toBe(false);

        act(() => {
            stayToggle.click();
        });
        expect(stayToggle.checked).toBe(true);

        const surface = container.querySelector('[data-testid="editor-event-surface"]') as HTMLDivElement;
        const PointerCtor = window.PointerEvent || MouseEvent;
        act(() => {
            (container.querySelector('[data-testid="editor-tool-rect"]') as HTMLButtonElement).click();
        });
        act(() => {
            surface.dispatchEvent(new PointerCtor('pointerdown', { bubbles: true, clientX: 50, clientY: 50, button: 0 }));
        });
        act(() => {
            surface.dispatchEvent(new PointerCtor('pointermove', { bubbles: true, clientX: 200, clientY: 200, button: 0 }));
        });
        act(() => {
            surface.dispatchEvent(new PointerCtor('pointerup', { bubbles: true }));
        });
        act(() => {
            (container.querySelector('[data-testid="editor-generate"]') as HTMLButtonElement).click();
        });

        expect(onGenerate).toHaveBeenCalledTimes(1);
        expect(onGenerate.mock.calls[0][9]).toMatchObject({
            task: 'hard_mask_edit',
            keepEditorOpen: true,
            previousInteractionId: 'inter_prev_42',
        });

        // Switch to layers and run svg_layering -> previousInteractionId must be omitted
        const { onGenerate: onSvgGen } = await renderEditor({
            mode: 'layers',
            initialNb3InteractionId: 'inter_prev_42',
        });
        act(() => {
            (container.querySelector('[data-testid="editor-nb3-action-svg"]') as HTMLButtonElement).click();
        });
        expect(onSvgGen).toHaveBeenCalledTimes(1);
        expect(onSvgGen.mock.calls[0][9].previousInteractionId).toBeUndefined();

        // Outpaint direct upscale with Stay in Studio enabled omits previousInteractionId
        const { onGenerate: onUpscaleGen } = await renderEditor({
            mode: 'outpaint',
            size: '4K',
            initialSize: '4K',
            initialNb3InteractionId: 'inter_prev_42',
        });
        act(() => {
            (container.querySelector('[data-testid="editor-nb3-upscale-toggle"]') as HTMLButtonElement).click();
        });
        act(() => {
            (container.querySelector('[data-testid="editor-generate"]') as HTMLButtonElement).click();
        });
        expect(onUpscaleGen).toHaveBeenCalledTimes(1);
        expect(onUpscaleGen.mock.calls[0][9]).toMatchObject({ task: 'upscale', keepEditorOpen: true });
        expect(onUpscaleGen.mock.calls[0][9].previousInteractionId).toBeUndefined();
    });
});
