import type { Nb3TextEditSpec } from '../types';
import type { WorkspacePoint } from './canvasWorkspace';
import { normalizeHexColorCode, sanitizeTypographyFontName } from './creativeDirectives';

export type MaskToolKind = 'brush' | 'rect' | 'eraser';

export interface MaskBrushShape {
    kind: 'brush';
    points: WorkspacePoint[];
    brushSize: number;
    color: string;
}

export interface MaskRectShape {
    kind: 'rect';
    x: number;
    y: number;
    width: number;
    height: number;
    color: string;
}

export interface MaskEraserShape {
    kind: 'eraser';
    points: WorkspacePoint[];
    brushSize: number;
    color: string;
}

export type MaskShape = MaskBrushShape | MaskRectShape | MaskEraserShape;

export interface SelectionRect {
    x: number;
    y: number;
    width: number;
    height: number;
}

export const MIN_SELECTION_RECT_SIZE = 4;

export function normalizeSelectionRect(
    start: WorkspacePoint,
    end: WorkspacePoint,
    bounds?: { w: number; h: number },
): SelectionRect | null {
    let minX = Math.min(start.x, end.x);
    let maxX = Math.max(start.x, end.x);
    let minY = Math.min(start.y, end.y);
    let maxY = Math.max(start.y, end.y);

    if (bounds && bounds.w > 0 && bounds.h > 0) {
        minX = Math.max(0, Math.min(bounds.w, minX));
        maxX = Math.max(0, Math.min(bounds.w, maxX));
        minY = Math.max(0, Math.min(bounds.h, minY));
        maxY = Math.max(0, Math.min(bounds.h, maxY));
    }

    const width = maxX - minX;
    const height = maxY - minY;

    if (width < MIN_SELECTION_RECT_SIZE || height < MIN_SELECTION_RECT_SIZE) {
        return null;
    }

    return {
        x: Math.round(minX),
        y: Math.round(minY),
        width: Math.round(width),
        height: Math.round(height),
    };
}

export function hasActiveMaskShapes(shapes: MaskShape[]): boolean {
    return shapes.some((shape) => {
        if (shape.kind === 'eraser') {
            return false;
        }
        if (shape.kind === 'rect') {
            return shape.width >= MIN_SELECTION_RECT_SIZE && shape.height >= MIN_SELECTION_RECT_SIZE;
        }
        return shape.points.length > 0;
    });
}

function drawSingleStroke(ctx: CanvasRenderingContext2D, points: WorkspacePoint[], brushSize: number): void {
    if (points.length === 0) {
        return;
    }

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = brushSize;
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    if (points.length === 1) {
        ctx.lineTo(points[0].x + 0.01, points[0].y);
    } else {
        for (let index = 1; index < points.length; index += 1) {
            ctx.lineTo(points[index].x, points[index].y);
        }
    }
    ctx.stroke();
}

function renderShapesWithCompositeOps(
    ctx: CanvasRenderingContext2D,
    shapes: MaskShape[],
    fillColor: string,
): void {
    ctx.save();
    for (const shape of shapes) {
        if (shape.kind === 'eraser') {
            ctx.globalCompositeOperation = 'destination-out';
            ctx.strokeStyle = '#000000';
            ctx.fillStyle = '#000000';
            drawSingleStroke(ctx, shape.points, shape.brushSize);
        } else if (shape.kind === 'rect') {
            if (shape.width < MIN_SELECTION_RECT_SIZE || shape.height < MIN_SELECTION_RECT_SIZE) {
                continue;
            }
            ctx.globalCompositeOperation = 'source-over';
            ctx.fillStyle = fillColor;
            ctx.fillRect(shape.x, shape.y, shape.width, shape.height);
        } else {
            ctx.globalCompositeOperation = 'source-over';
            ctx.strokeStyle = fillColor;
            drawSingleStroke(ctx, shape.points, shape.brushSize);
        }
    }
    ctx.restore();
}

export function renderMaskShapesToOverlayCanvas(
    ctx: CanvasRenderingContext2D | null | undefined,
    shapes: MaskShape[],
    options?: {
        strokeStyle?: string;
        draftRect?: SelectionRect | null;
    },
): void {
    if (!ctx) {
        return;
    }

    const maskColor = options?.strokeStyle || '#ff3232';
    renderShapesWithCompositeOps(ctx, shapes, maskColor);

    const draftRect = options?.draftRect;
    if (draftRect && draftRect.width >= MIN_SELECTION_RECT_SIZE && draftRect.height >= MIN_SELECTION_RECT_SIZE) {
        ctx.save();
        ctx.globalCompositeOperation = 'source-over';
        ctx.fillStyle = 'rgba(255, 50, 50, 0.35)';
        ctx.fillRect(draftRect.x, draftRect.y, draftRect.width, draftRect.height);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        if (typeof ctx.setLineDash === 'function') {
            ctx.setLineDash([6, 4]);
        }
        ctx.strokeRect(draftRect.x, draftRect.y, draftRect.width, draftRect.height);
        ctx.restore();
    }
}

export function renderMaskShapesToCompositeCanvas(
    ctx: CanvasRenderingContext2D | null | undefined,
    img: CanvasImageSource,
    width: number,
    height: number,
    shapes: MaskShape[],
    options?: { maskColor?: string },
): void {
    if (!ctx || width <= 0 || height <= 0) {
        return;
    }

    const maskColor = options?.maskColor || '#00ff00';
    ctx.drawImage(img, 0, 0, width, height);

    if (!hasActiveMaskShapes(shapes)) {
        return;
    }

    const maskCanvas = document.createElement('canvas');
    maskCanvas.width = width;
    maskCanvas.height = height;
    const maskCtx = maskCanvas.getContext('2d');

    if (maskCtx) {
        renderShapesWithCompositeOps(maskCtx, shapes, maskColor);
        ctx.save();
        ctx.globalCompositeOperation = 'source-over';
        ctx.drawImage(maskCanvas, 0, 0, width, height);
        ctx.restore();
        return;
    }

    // Fallback when offscreen 2D context is unavailable (e.g., limited JSDOM mocks)
    renderShapesWithCompositeOps(ctx, shapes, maskColor);
}

export function exportBinaryMaskDataUrl(width: number, height: number, shapes: MaskShape[]): string | null {
    const safeWidth = Math.round(width);
    const safeHeight = Math.round(height);
    if (safeWidth <= 0 || safeHeight <= 0 || !hasActiveMaskShapes(shapes)) {
        return null;
    }

    const outputCanvas = document.createElement('canvas');
    outputCanvas.width = safeWidth;
    outputCanvas.height = safeHeight;
    const outputCtx = outputCanvas.getContext('2d');
    if (!outputCtx) {
        return null;
    }

    const maskCanvas = document.createElement('canvas');
    maskCanvas.width = safeWidth;
    maskCanvas.height = safeHeight;
    const maskCtx = maskCanvas.getContext('2d');

    outputCtx.fillStyle = '#000000';
    outputCtx.fillRect(0, 0, safeWidth, safeHeight);

    if (maskCtx) {
        renderShapesWithCompositeOps(maskCtx, shapes, '#FFFFFF');
        outputCtx.drawImage(maskCanvas, 0, 0, safeWidth, safeHeight);
    } else {
        renderShapesWithCompositeOps(outputCtx, shapes, '#FFFFFF');
    }

    if (typeof outputCtx.getImageData === 'function') {
        try {
            const imageData = outputCtx.getImageData(0, 0, safeWidth, safeHeight);
            let hasWhitePixel = false;
            for (let index = 0; index < imageData.data.length; index += 4) {
                if (imageData.data[index] > 127) {
                    hasWhitePixel = true;
                    break;
                }
            }
            if (!hasWhitePixel) {
                return null;
            }
        } catch {
            // Ignore getImageData errors on restricted canvas implementations and proceed to export.
        }
    }

    return outputCanvas.toDataURL('image/png');
}

export function exportOutpaintHardMaskPair({
    img,
    frameDims,
    originalDims,
    imgTransform,
}: {
    img: CanvasImageSource;
    frameDims: { w: number; h: number };
    originalDims: { w: number; h: number };
    imgTransform: { x: number; y: number; scale: number; rotation: number };
}): { baseImageInput: string; maskImageInput: string } | null {
    const frameW = Math.round(frameDims.w);
    const frameH = Math.round(frameDims.h);
    if (frameW <= 0 || frameH <= 0 || originalDims.w <= 0 || originalDims.h <= 0) {
        return null;
    }

    const baseCanvas = document.createElement('canvas');
    baseCanvas.width = frameW;
    baseCanvas.height = frameH;
    const baseCtx = baseCanvas.getContext('2d');
    if (!baseCtx) {
        return null;
    }

    baseCtx.imageSmoothingEnabled = true;
    baseCtx.imageSmoothingQuality = 'high';
    baseCtx.clearRect(0, 0, frameW, frameH);
    baseCtx.save();
    baseCtx.translate(frameW / 2, frameH / 2);
    baseCtx.translate(imgTransform.x, imgTransform.y);
    baseCtx.rotate((imgTransform.rotation * Math.PI) / 180);
    baseCtx.scale(imgTransform.scale, imgTransform.scale);
    baseCtx.drawImage(img, -originalDims.w / 2, -originalDims.h / 2, originalDims.w, originalDims.h);
    baseCtx.restore();

    const maskCanvas = document.createElement('canvas');
    maskCanvas.width = frameW;
    maskCanvas.height = frameH;
    const maskCtx = maskCanvas.getContext('2d');
    if (!maskCtx) {
        return null;
    }

    maskCtx.fillStyle = '#FFFFFF';
    maskCtx.fillRect(0, 0, frameW, frameH);
    maskCtx.save();
    maskCtx.translate(frameW / 2, frameH / 2);
    maskCtx.translate(imgTransform.x, imgTransform.y);
    maskCtx.rotate((imgTransform.rotation * Math.PI) / 180);
    maskCtx.scale(imgTransform.scale, imgTransform.scale);
    maskCtx.fillStyle = '#000000';
    maskCtx.fillRect(-originalDims.w / 2, -originalDims.h / 2, originalDims.w, originalDims.h);
    maskCtx.restore();

    return {
        baseImageInput: baseCanvas.toDataURL('image/png'),
        maskImageInput: maskCanvas.toDataURL('image/png'),
    };
}

export function canDirectUpscaleTo8K(width: number, height: number): boolean {
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
        return false;
    }
    return Math.max(width, height) >= 2048;
}

const MAX_PROMPT_QUOTED_TEXT_LENGTH = 240;

function sanitizePromptQuotedText(raw: string): string {
    return raw
        .replace(/[\x00-\x1F\x7F]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, MAX_PROMPT_QUOTED_TEXT_LENGTH)
        .trim()
        .replace(/\\/g, '\\\\')
        .replace(/"/g, '\\"');
}

export function buildLocalizedTextEditPrompt(basePrompt: string, spec: Nb3TextEditSpec | null | undefined): string {
    const trimmedBase = typeof basePrompt === 'string' ? basePrompt.trim() : '';
    const targetText = typeof spec?.targetText === 'string' ? sanitizePromptQuotedText(spec.targetText) : '';

    if (!spec || !targetText) {
        return trimmedBase;
    }

    const originalText = typeof spec.originalText === 'string' ? sanitizePromptQuotedText(spec.originalText) : '';
    const safeFont = spec.fontFamily ? sanitizeTypographyFontName(spec.fontFamily) : null;
    const normalizedHex = spec.brandHex ? normalizeHexColorCode(spec.brandHex) : null;
    const preserveSceneStyle = spec.preserveSceneStyle !== false;

    const instructions: string[] = [];
    if (originalText) {
        instructions.push(`Replace the existing text "${originalText}" with "${targetText}" inside the selected region.`);
    } else {
        instructions.push(`Render the exact text "${targetText}" inside the selected region.`);
    }

    if (safeFont) {
        instructions.push(`Use ${safeFont} typography.`);
    }

    if (normalizedHex) {
        instructions.push(`Use exact brand color ${normalizedHex} for the lettering.`);
    }

    if (preserveSceneStyle) {
        instructions.push(
            'Match the surrounding scene lighting, perspective, surface texture, depth of field, and realistic shadows so the edited text blends seamlessly.',
        );
    }

    return [trimmedBase, ...instructions].filter(Boolean).join(' ');
}
