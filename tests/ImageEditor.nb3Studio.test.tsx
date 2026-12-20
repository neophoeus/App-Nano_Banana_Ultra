/** @vitest-environment jsdom */

import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ImageEditor from '../components/ImageEditor';
import type { EditorLayerItem } from '../types';

function createMockCtx(fillStyleLog?: string[], pixels?: Uint8ClampedArray) {
    const ctx: Record<string, unknown> = {
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 1,
        lineCap: 'butt',
        lineJoin: 'miter',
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
        moveTo: vi.fn(),
        lineTo: vi.fn(),
        stroke: vi.fn(),
        save: vi.fn(),
        restore: vi.fn(),
        translate: vi.fn(),
        rotate: vi.fn(),
        scale: vi.fn(),
        setLineDash: vi.fn(),
        getImageData: vi.fn((_x: number, _y: number, w: number, h: number) => ({
            data: pixels ?? new Uint8ClampedArray([255, 255, 255, 255]),
            width: w,
            height: h,
        })),
    };
    return ctx as unknown as CanvasRenderingContext2D;
}

function setInputValue(input: HTMLInputElement, value: string) {
    const proto = Object.getPrototypeOf(input);
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    setter?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
}

describe('ImageEditor NB3 Studio capabilities', () => {
    let container: HTMLDivElement;
    let root: Root;
    let originalImage: typeof Image;
    let getContextSpy: ReturnType<typeof vi.spyOn>;
    let toDataURLSpy: ReturnType<typeof vi.spyOn>;
    let rectSpy: ReturnType<typeof vi.spyOn>;
    let originalClientWidth: PropertyDescriptor | undefined;
    let originalClientHeight: PropertyDescriptor | undefined;
    let fillStyles: string[];
    let nextCanvasIdx: number;

    beforeEach(() => {
        (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
        container = document.createElement('div');
        document.body.appendChild(container);
        root = createRoot(container);

        fillStyles = [];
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
            return createMockCtx(fillStyles);
        });
        toDataURLSpy = vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(() => {
            return `data:image/png;base64,CANVAS_${nextCanvasIdx++}`;
        });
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
        const onCancel = vi.fn();

        await act(async () => {
            root.render(
                <ImageEditor
                    initialImageUrl="data:image/png;base64,SOURCE_IMG"
                    initialPreparedSource={{ width: 1024, height: 1024, wasResized: false }}
                    initialPrompt="Keep reflections"
                    initialObjectImages={[]}
                    initialCharacterImages={[]}
                    initialRatio="1:1"
                    initialSize="2K"
                    initialBatchSize={1}
                    prompt="Keep reflections"
                    onPromptChange={vi.fn()}
                    objectImages={[]}
                    onObjectImagesChange={vi.fn()}
                    characterImages={[]}
                    onCharacterImagesChange={vi.fn()}
                    mode="inpaint"
                    onModeChange={onModeChange}
                    ratio="1:1"
                    onRatioChange={vi.fn()}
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

        return { onGenerate, onModeChange, onCancel };
    };

    it('submits hard_mask_edit with rect selection, eraser, and localized text retouch on NB3', async () => {
        const { onGenerate } = await renderEditor();

        const rectBtn = container.querySelector('[data-testid="editor-tool-rect"]') as HTMLButtonElement;
        const eraserBtn = container.querySelector('[data-testid="editor-tool-eraser"]') as HTMLButtonElement;
        const textRetouchBtn = container.querySelector('[data-testid="editor-tool-text-retouch"]') as HTMLButtonElement;
        const surface = container.querySelector('[data-testid="editor-event-surface"]') as HTMLDivElement;

        expect(rectBtn).not.toBeNull();
        expect(eraserBtn).not.toBeNull();
        expect(textRetouchBtn).not.toBeNull();

        // Draw rectangle selection
        act(() => {
            rectBtn.click();
        });
        const PointerCtor = window.PointerEvent || MouseEvent;
        act(() => {
            surface.dispatchEvent(new PointerCtor('pointerdown', { bubbles: true, clientX: 100, clientY: 100, button: 0 }));
        });
        act(() => {
            surface.dispatchEvent(new PointerCtor('pointermove', { bubbles: true, clientX: 220, clientY: 180, button: 0 }));
        });
        act(() => {
            surface.dispatchEvent(new PointerCtor('pointerup', { bubbles: true }));
        });

        // Apply eraser stroke
        act(() => {
            eraserBtn.click();
        });
        act(() => {
            surface.dispatchEvent(new PointerCtor('pointerdown', { bubbles: true, clientX: 150, clientY: 130, button: 0 }));
            surface.dispatchEvent(new PointerCtor('pointermove', { bubbles: true, clientX: 165, clientY: 145, button: 0 }));
            surface.dispatchEvent(new PointerCtor('pointerup', { bubbles: true }));
        });

        // Open Text Retouch Inspector and fill target text + brand hex
        act(() => {
            textRetouchBtn.click();
        });
        const targetInput = container.querySelector('[data-testid="nb3-text-retouch-target"]') as HTMLInputElement;
        const originalInput = container.querySelector('[data-testid="nb3-text-retouch-original"]') as HTMLInputElement;
        const colorInput = container.querySelector('[data-testid="nb3-text-retouch-color"]') as HTMLInputElement;
        expect(targetInput).not.toBeNull();

        act(() => {
            setInputValue(originalInput, 'OLD');
            setInputValue(targetInput, 'NEW BRAND');
            setInputValue(colorInput, '#00ffaa');
        });

        // Submit
        const generateBtn = container.querySelector('[data-testid="editor-generate"]') as HTMLButtonElement;
        act(() => {
            generateBtn.click();
        });

        expect(onGenerate).toHaveBeenCalledTimes(1);
        const args = onGenerate.mock.calls[0];
        expect(args.length).toBe(10);
        expect(args[0]).toContain('Replace the existing text "OLD" with "NEW BRAND"');
        expect(args[0]).toContain('#00FFAA');
        expect(args[0]).not.toContain('R:0, G:255, B:0');
        expect(args[9]).toMatchObject({
            task: 'hard_mask_edit',
            textEdit: {
                originalText: 'OLD',
                targetText: 'NEW BRAND',
                brandHex: '#00ffaa',
                preserveSceneStyle: true,
            },
        });
        expect(args[9].baseImageInput).toContain('data:image/png;base64,');
        expect(args[9].maskImageInput).toContain('data:image/png;base64,');
    });

    it('falls back to legacy #00ff00 composite and exact 9 arguments on non-NB3 models', async () => {
        const { onGenerate } = await renderEditor({ imageModel: 'gemini-3.1-flash-image' });

        const rectBtn = container.querySelector('[data-testid="editor-tool-rect"]') as HTMLButtonElement;
        const surface = container.querySelector('[data-testid="editor-event-surface"]') as HTMLDivElement;
        const PointerCtor = window.PointerEvent || MouseEvent;

        act(() => {
            rectBtn.click();
        });
        act(() => {
            surface.dispatchEvent(new PointerCtor('pointerdown', { bubbles: true, clientX: 20, clientY: 20, button: 0 }));
        });
        act(() => {
            surface.dispatchEvent(new PointerCtor('pointermove', { bubbles: true, clientX: 120, clientY: 120, button: 0 }));
        });
        act(() => {
            surface.dispatchEvent(new PointerCtor('pointerup', { bubbles: true }));
        });

        const generateBtn = container.querySelector('[data-testid="editor-generate"]') as HTMLButtonElement;
        act(() => {
            generateBtn.click();
        });

        expect(onGenerate).toHaveBeenCalledTimes(1);
        expect(onGenerate.mock.calls[0].length).toBe(9);
        expect(onGenerate.mock.calls[0][0]).toContain('R:0, G:255, B:0');
        expect(fillStyles).toContain('#00ff00');
    });

    it('gates 8K Direct Upscale below 2048px and submits image-only upscale at 4K on NB3', async () => {
        const { onGenerate } = await renderEditor({
            mode: 'outpaint',
            size: '8K',
            initialSize: '8K',
            initialPreparedSource: { width: 1024, height: 1024, wasResized: false },
        });

        const toggle = container.querySelector('[data-testid="editor-nb3-upscale-toggle"]') as HTMLButtonElement;
        expect(toggle).not.toBeNull();

        act(() => {
            toggle.click();
        });

        const warning = container.querySelector('[data-testid="editor-nb3-upscale-8k-warning"]');
        const generateBtn = container.querySelector('[data-testid="editor-generate"]') as HTMLButtonElement;
        expect(warning).not.toBeNull();
        expect(generateBtn.disabled).toBe(true);

        // Re-render at 4K (direct upscale toggle remains enabled) -> allowed
        const res4k = await renderEditor({
            mode: 'outpaint',
            size: '4K',
            initialSize: '4K',
            initialPreparedSource: { width: 1024, height: 1024, wasResized: false },
        });
        const generate4k = container.querySelector('[data-testid="editor-generate"]') as HTMLButtonElement;
        expect(generate4k.disabled).toBe(false);
        act(() => {
            generate4k.click();
        });

        expect(onGenerate).not.toHaveBeenCalled();
        expect(res4k.onGenerate).toHaveBeenCalledTimes(1);
        expect(res4k.onGenerate.mock.calls[0][0]).toBe('');
        expect(res4k.onGenerate.mock.calls[0][4]).toBe('Direct Upscale');
        expect(res4k.onGenerate.mock.calls[0][7]).toBeUndefined();
        expect(res4k.onGenerate.mock.calls[0][9]).toMatchObject({ task: 'upscale' });
    });

    it('renders layers studio, toggles visibility/checkerboard, promotes layer to retouch, and triggers NB3 tasks', async () => {
        const layers: EditorLayerItem[] = [
            { id: 'l1', label: 'Layer 1', imageUrl: 'data:image/png;base64,L1', mimeType: 'image/png', visible: true },
            { id: 'l2', label: 'Layer 2', imageUrl: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=', mimeType: 'image/svg+xml', visible: true },
        ];

        const { onGenerate, onModeChange } = await renderEditor({
            mode: 'layers',
            initialLayers: layers,
        });

        expect(container.querySelector('[data-testid="editor-layers-panel"]')).not.toBeNull();
        expect(container.querySelector('[data-testid="editor-layer-canvas-img-l1"]')).not.toBeNull();

        // Toggle layer 1 visibility off
        const toggleL1 = container.querySelector('[data-testid="editor-layer-toggle-l1"]') as HTMLButtonElement;
        act(() => {
            toggleL1.click();
        });
        expect(container.querySelector('[data-testid="editor-layer-canvas-img-l1"]')).toBeNull();

        // Toggle checkerboard off
        const checkerToggle = container.querySelector('[data-testid="editor-layers-checkerboard-toggle"]') as HTMLInputElement;
        act(() => {
            checkerToggle.click();
        });
        const layersCanvas = container.querySelector('[data-testid="editor-layers-canvas"]') as HTMLDivElement;
        expect(layersCanvas.className).not.toContain('bg-checkerboard');

        // Trigger studio tasks
        act(() => {
            (container.querySelector('[data-testid="editor-nb3-action-decompose"]') as HTMLButtonElement).click();
            (container.querySelector('[data-testid="editor-nb3-action-cutout"]') as HTMLButtonElement).click();
            (container.querySelector('[data-testid="editor-nb3-action-svg"]') as HTMLButtonElement).click();
        });
        expect(onGenerate).toHaveBeenCalledTimes(3);
        expect(onGenerate.mock.calls[0][4]).toBe('Layer Decomposition');
        expect(onGenerate.mock.calls[0][9].task).toBe('layer_decomposition');
        expect(onGenerate.mock.calls[1][4]).toBe('Transparent Cutout');
        expect(onGenerate.mock.calls[1][9].task).toBe('transparent_cutout');
        expect(onGenerate.mock.calls[2][4]).toBe('SVG Layering');
        expect(onGenerate.mock.calls[2][9].task).toBe('svg_layering');

        // Edit selected layer in retouch
        act(() => {
            (container.querySelector('[data-testid="editor-layer-retouch-l1"]') as HTMLButtonElement).click();
        });
        expect(onModeChange).toHaveBeenCalledWith('inpaint');

        // Non-NB3 model shows notice and disables studio actions
        await renderEditor({
            mode: 'layers',
            imageModel: 'gemini-3.1-flash-image',
            initialLayers: layers,
        });
        expect(container.querySelector('[data-testid="editor-layers-model-notice"]')).not.toBeNull();
        expect((container.querySelector('[data-testid="editor-nb3-action-decompose"]') as HTMLButtonElement).disabled).toBe(true);
    });

    it('submits outpaint hard_mask_edit on NB3 when blank margins exist and shows notice on non-NB3 outpaint', async () => {
        const nb3 = await renderEditor({
            mode: 'outpaint',
            ratio: '16:9',
            initialRatio: '16:9',
            initialPreparedSource: { width: 1024, height: 1024, wasResized: false },
        });
        expect(container.querySelector('[data-testid="editor-nb3-upscale-model-notice"]')).toBeNull();

        act(() => {
            (container.querySelector('[data-testid="editor-fit-view"]') as HTMLButtonElement).click();
        });
        act(() => {
            (container.querySelector('[data-testid="editor-generate"]') as HTMLButtonElement).click();
        });

        expect(nb3.onGenerate).toHaveBeenCalledTimes(1);
        expect(nb3.onGenerate.mock.calls[0][9]).toMatchObject({ task: 'hard_mask_edit' });
        expect(nb3.onGenerate.mock.calls[0][9].baseImageInput).toContain('data:image/png;base64,');
        expect(nb3.onGenerate.mock.calls[0][9].maskImageInput).toContain('data:image/png;base64,');

        await renderEditor({
            mode: 'outpaint',
            imageModel: 'gemini-3.1-flash-image',
            ratio: '16:9',
        });
        expect(container.querySelector('[data-testid="editor-nb3-upscale-model-notice"]')).not.toBeNull();
    });

    it('omits hard_mask_edit and green-mask instructions when NB3 mask is empty, and uses legacy #00ff00 composite for queue batch', async () => {
        const onQueueBatch = vi.fn();
        const { onGenerate } = await renderEditor({
            prompt: 'Refine lighting across the scene',
            onQueueBatch,
        });

        // No mask drawn -> whole-image edit without hard_mask_edit or bright-green text
        act(() => {
            (container.querySelector('[data-testid="editor-generate"]') as HTMLButtonElement).click();
        });
        expect(onGenerate).toHaveBeenCalledTimes(1);
        expect(onGenerate.mock.calls[0].length).toBe(9);
        expect(onGenerate.mock.calls[0][0]).toBe('Refine lighting across the scene');
        expect(onGenerate.mock.calls[0][0]).not.toContain('R:0, G:255, B:0');

        // Draw rectangle selection then trigger Queue Batch -> legacy #00ff00 composite
        const rectBtn = container.querySelector('[data-testid="editor-tool-rect"]') as HTMLButtonElement;
        const surface = container.querySelector('[data-testid="editor-event-surface"]') as HTMLDivElement;
        const PointerCtor = window.PointerEvent || MouseEvent;
        act(() => {
            rectBtn.click();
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
        fillStyles.length = 0;
        act(() => {
            (container.querySelector('[data-testid="editor-queue-batch"]') as HTMLButtonElement).click();
        });
        expect(onQueueBatch).toHaveBeenCalledTimes(1);
        expect(onQueueBatch.mock.calls[0][0]).toContain('R:0, G:255, B:0');
        expect(onQueueBatch.mock.calls[0][0]).not.toContain('white masked');
        expect(fillStyles).toContain('#00ff00');
    });

    it('preserves user layer visibility toggles when initialLayers receives a new array reference with identical IDs/URLs', async () => {
        const layersA: EditorLayerItem[] = [
            { id: 'l1', label: 'Layer 1', imageUrl: 'data:image/png;base64,L1', mimeType: 'image/png', visible: true },
            { id: 'l2', label: 'Layer 2', imageUrl: 'data:image/png;base64,L2', mimeType: 'image/png', visible: true },
        ];
        await renderEditor({ mode: 'layers', initialLayers: layersA });

        act(() => {
            (container.querySelector('[data-testid="editor-layer-toggle-l1"]') as HTMLButtonElement).click();
        });
        expect(container.querySelector('[data-testid="editor-layer-canvas-img-l1"]')).toBeNull();

        // New array identity, same id:imageUrl
        const layersB: EditorLayerItem[] = [
            { id: 'l1', label: 'Layer 1', imageUrl: 'data:image/png;base64,L1', mimeType: 'image/png', visible: true },
            { id: 'l2', label: 'Layer 2', imageUrl: 'data:image/png;base64,L2', mimeType: 'image/png', visible: true },
        ];
        await renderEditor({ mode: 'layers', initialLayers: layersB, prompt: 'Updated prompt' });
        expect(container.querySelector('[data-testid="editor-layer-canvas-img-l1"]')).toBeNull();
    });

    it('discards draft rect selection on pointercancel without committing to maskHistory', async () => {
        const { onGenerate } = await renderEditor({ prompt: 'Whole image edit' });
        const rectBtn = container.querySelector('[data-testid="editor-tool-rect"]') as HTMLButtonElement;
        const surface = container.querySelector('[data-testid="editor-event-surface"]') as HTMLDivElement;
        const PointerCtor = window.PointerEvent || MouseEvent;

        act(() => {
            rectBtn.click();
        });
        act(() => {
            surface.dispatchEvent(new PointerCtor('pointerdown', { bubbles: true, clientX: 80, clientY: 80, button: 0 }));
        });
        act(() => {
            surface.dispatchEvent(new PointerCtor('pointermove', { bubbles: true, clientX: 240, clientY: 220, button: 0 }));
        });
        act(() => {
            surface.dispatchEvent(new PointerCtor('pointercancel', { bubbles: true }));
        });

        act(() => {
            (container.querySelector('[data-testid="editor-generate"]') as HTMLButtonElement).click();
        });
        expect(onGenerate).toHaveBeenCalledTimes(1);
        expect(onGenerate.mock.calls[0].length).toBe(9);
        expect(onGenerate.mock.calls[0][0]).toBe('Whole image edit');
    });

    it('renders non-anchor aria-disabled download control for unsafe javascript: layer URLs', async () => {
        const layers: EditorLayerItem[] = [
            { id: 'unsafe1', label: 'Unsafe Layer', imageUrl: 'javascript:alert(1)', mimeType: 'image/png', visible: true },
        ];
        await renderEditor({ mode: 'layers', initialLayers: layers });

        const downloadControl = container.querySelector('[data-testid="editor-layer-download-unsafe1"]') as HTMLElement;
        expect(downloadControl).not.toBeNull();
        expect(downloadControl.tagName.toLowerCase()).not.toBe('a');
        expect(downloadControl.getAttribute('aria-disabled')).toBe('true');
        expect(downloadControl.getAttribute('href')).toBeNull();
    });
});
