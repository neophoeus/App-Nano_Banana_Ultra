import type { AspectRatio, EditorLayerItem, Nb3TextEditSpec } from '../types';
import { ASPECT_RATIOS } from '../constants';
import { findClosestAspectRatio, type WorkspacePoint } from './canvasWorkspace';
import { normalizeHexColorCode, sanitizeTypographyFontName } from './creativeDirectives';
import { renderGaussianSplatsToCanvas, type GaussianPointCloud, type RevolveCameraParams } from './gaussianSplatting';

export type MaskToolKind = 'brush' | 'rect' | 'lasso' | 'eraser';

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

export interface MaskLassoShape {
    kind: 'lasso';
    points: WorkspacePoint[];
    color: string;
}

export interface MaskEraserShape {
    kind: 'eraser';
    points: WorkspacePoint[];
    brushSize: number;
    color: string;
}

export type MaskShape = MaskBrushShape | MaskRectShape | MaskLassoShape | MaskEraserShape;

export interface SelectionRect {
    x: number;
    y: number;
    width: number;
    height: number;
}

export type OutpaintHandleDir = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

export const MIN_SELECTION_RECT_SIZE = 4;
const MAX_MASK_DILATION_PX = 12;

function clampDilationPx(value: number | undefined): number {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
        return 0;
    }
    return Math.max(0, Math.min(MAX_MASK_DILATION_PX, Math.round(value)));
}

/**
 * Separable O(W*H) binary mask dilation using a sliding running window sum on horizontal then vertical passes.
 * Operates on an RGBA Uint8ClampedArray in-place, thresholding > 127 on the red channel and setting RGB=255/0, A=255.
 */
export function dilateBinaryMaskRgba(
    rgba: Uint8ClampedArray,
    width: number,
    height: number,
    radiusPx: number,
): Uint8ClampedArray {
    const r = clampDilationPx(radiusPx);
    const w = Math.max(0, Math.round(width));
    const h = Math.max(0, Math.round(height));
    if (r <= 0 || w <= 0 || h <= 0 || rgba.length < w * h * 4) {
        return rgba;
    }

    const total = w * h;
    const src = new Uint8Array(total);
    for (let i = 0; i < total; i += 1) {
        src[i] = rgba[i * 4] > 127 ? 1 : 0;
    }

    // Horizontal pass using running count of white pixels inside [x - r, x + r]
    const horiz = new Uint8Array(total);
    for (let y = 0; y < h; y += 1) {
        const rowOffset = y * w;
        let windowSum = 0;
        for (let x = 0; x <= Math.min(w - 1, r); x += 1) {
            windowSum += src[rowOffset + x];
        }
        for (let x = 0; x < w; x += 1) {
            if (x > 0) {
                const addX = x + r;
                if (addX < w) {
                    windowSum += src[rowOffset + addX];
                }
                const remX = x - r - 1;
                if (remX >= 0) {
                    windowSum -= src[rowOffset + remX];
                }
            }
            horiz[rowOffset + x] = windowSum > 0 ? 1 : 0;
        }
    }

    // Vertical pass using running count of white pixels inside [y - r, y + r]
    for (let x = 0; x < w; x += 1) {
        let windowSum = 0;
        for (let y = 0; y <= Math.min(h - 1, r); y += 1) {
            windowSum += horiz[y * w + x];
        }
        for (let y = 0; y < h; y += 1) {
            if (y > 0) {
                const addY = y + r;
                if (addY < h) {
                    windowSum += horiz[addY * w + x];
                }
                const remY = y - r - 1;
                if (remY >= 0) {
                    windowSum -= horiz[remY * w + x];
                }
            }
            const outVal = windowSum > 0 ? 255 : 0;
            const outIdx = (y * w + x) * 4;
            rgba[outIdx] = outVal;
            rgba[outIdx + 1] = outVal;
            rgba[outIdx + 2] = outVal;
            rgba[outIdx + 3] = 255;
        }
    }

    return rgba;
}

function applyInvertAndDilationToBinaryCanvas(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    options?: { invertMask?: boolean; dilationPx?: number },
): boolean | null {
    if (typeof ctx.getImageData !== 'function') {
        return null;
    }
    const safeW = Math.round(width);
    const safeH = Math.round(height);
    const dilation = clampDilationPx(options?.dilationPx);
    const invert = Boolean(options?.invertMask);

    try {
        const imageData = ctx.getImageData(0, 0, safeW, safeH);
        const data = imageData.data;

        if (invert) {
            for (let i = 0; i < data.length; i += 4) {
                const isSelected = data[i] > 127;
                const val = isSelected ? 0 : 255;
                data[i] = val;
                data[i + 1] = val;
                data[i + 2] = val;
                data[i + 3] = 255;
            }
        }

        if (dilation > 0 && data.length >= safeW * safeH * 4) {
            dilateBinaryMaskRgba(data, safeW, safeH, dilation);
        }

        if ((invert || dilation > 0) && typeof ctx.putImageData === 'function') {
            ctx.putImageData(imageData, 0, 0);
        }

        for (let i = 0; i < data.length; i += 4) {
            if (data[i] > 127) {
                return true;
            }
        }
        return false;
    } catch {
        return null;
    }
}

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
        if (shape.kind === 'lasso') {
            return shape.points.length >= 3;
        }
        return shape.points.length > 0;
    });
}

function drawClosedPolygon(ctx: CanvasRenderingContext2D, points: WorkspacePoint[]): void {
    if (points.length < 3) {
        return;
    }
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let index = 1; index < points.length; index += 1) {
        ctx.lineTo(points[index].x, points[index].y);
    }
    if (typeof ctx.closePath === 'function') {
        ctx.closePath();
    }
    if (typeof ctx.fill === 'function') {
        ctx.fill();
    }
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
        } else if (shape.kind === 'lasso') {
            if (shape.points.length < 3) {
                continue;
            }
            ctx.globalCompositeOperation = 'source-over';
            ctx.fillStyle = fillColor;
            drawClosedPolygon(ctx, shape.points);
        } else {
            ctx.globalCompositeOperation = 'source-over';
            ctx.strokeStyle = fillColor;
            drawSingleStroke(ctx, shape.points, shape.brushSize);
        }
    }
    ctx.restore();
}

function parseMaskColorRgb(maskColor: string): [number, number, number] {
    const trimmed = maskColor.trim();
    const hex6 = trimmed.match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
    if (hex6) {
        return [parseInt(hex6[1], 16), parseInt(hex6[2], 16), parseInt(hex6[3], 16)];
    }
    const hex3 = trimmed.match(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/i);
    if (hex3) {
        return [parseInt(hex3[1] + hex3[1], 16), parseInt(hex3[2] + hex3[2], 16), parseInt(hex3[3] + hex3[3], 16)];
    }
    return [255, 50, 50];
}

function renderDilatedTintedMaskOntoCanvas(
    targetCtx: CanvasRenderingContext2D,
    width: number,
    height: number,
    shapes: MaskShape[],
    maskColor: string,
    options?: { invertMask?: boolean; dilationPx?: number },
): boolean {
    if (typeof document === 'undefined' || width <= 0 || height <= 0) {
        return false;
    }
    const binCanvas = document.createElement('canvas');
    binCanvas.width = width;
    binCanvas.height = height;
    const binCtx = binCanvas.getContext('2d');
    if (!binCtx || typeof binCtx.getImageData !== 'function' || typeof binCtx.putImageData !== 'function') {
        return false;
    }

    binCtx.fillStyle = '#000000';
    binCtx.fillRect(0, 0, width, height);
    renderShapesWithCompositeOps(binCtx, shapes, '#FFFFFF');
    applyInvertAndDilationToBinaryCanvas(binCtx, width, height, {
        invertMask: options?.invertMask,
        dilationPx: options?.dilationPx,
    });

    try {
        const imageData = binCtx.getImageData(0, 0, width, height);
        const data = imageData.data;
        const [r, g, b] = parseMaskColorRgb(maskColor);
        for (let i = 0; i < data.length; i += 4) {
            if (data[i] > 127) {
                data[i] = r;
                data[i + 1] = g;
                data[i + 2] = b;
                data[i + 3] = 255;
            } else {
                data[i] = 0;
                data[i + 1] = 0;
                data[i + 2] = 0;
                data[i + 3] = 0;
            }
        }
        binCtx.putImageData(imageData, 0, 0);
        targetCtx.save();
        targetCtx.globalCompositeOperation = 'source-over';
        targetCtx.drawImage(binCanvas, 0, 0, width, height);
        targetCtx.restore();
        return true;
    } catch {
        return false;
    }
}

export function renderMaskShapesToOverlayCanvas(
    ctx: CanvasRenderingContext2D | null | undefined,
    shapes: MaskShape[],
    options?: {
        strokeStyle?: string;
        draftRect?: SelectionRect | null;
        draftLassoPoints?: WorkspacePoint[] | null;
        invertMask?: boolean;
        dilationPx?: number;
        width?: number;
        height?: number;
    },
): void {
    if (!ctx) {
        return;
    }

    const maskColor = options?.strokeStyle || '#ff3232';
    const overlayWidth = options?.width ?? ctx.canvas?.width ?? 0;
    const overlayHeight = options?.height ?? ctx.canvas?.height ?? 0;
    const dilation = clampDilationPx(options?.dilationPx);
    let renderedDilated = false;

    if (dilation > 0 && overlayWidth > 0 && overlayHeight > 0 && hasActiveMaskShapes(shapes)) {
        renderedDilated = renderDilatedTintedMaskOntoCanvas(ctx, overlayWidth, overlayHeight, shapes, maskColor, {
            invertMask: options?.invertMask,
            dilationPx: dilation,
        });
    }

    if (renderedDilated) {
        // Dilated & optionally inverted mask already rendered onto ctx.
    } else if (options?.invertMask && overlayWidth > 0 && overlayHeight > 0 && hasActiveMaskShapes(shapes)) {
        const tempCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
        if (tempCanvas) {
            tempCanvas.width = overlayWidth;
            tempCanvas.height = overlayHeight;
            const tempCtx = tempCanvas.getContext('2d');
            if (tempCtx) {
                renderShapesWithCompositeOps(tempCtx, shapes, maskColor);
                ctx.save();
                ctx.globalCompositeOperation = 'source-over';
                ctx.fillStyle = maskColor;
                ctx.fillRect(0, 0, overlayWidth, overlayHeight);
                ctx.globalCompositeOperation = 'destination-out';
                ctx.drawImage(tempCanvas, 0, 0, overlayWidth, overlayHeight);
                ctx.restore();
            } else {
                renderShapesWithCompositeOps(ctx, shapes, maskColor);
            }
        } else {
            renderShapesWithCompositeOps(ctx, shapes, maskColor);
        }
    } else {
        renderShapesWithCompositeOps(ctx, shapes, maskColor);
    }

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

    const draftLassoPoints = options?.draftLassoPoints;
    if (draftLassoPoints && draftLassoPoints.length >= 2) {
        ctx.save();
        ctx.globalCompositeOperation = 'source-over';
        ctx.beginPath();
        ctx.moveTo(draftLassoPoints[0].x, draftLassoPoints[0].y);
        for (let i = 1; i < draftLassoPoints.length; i += 1) {
            ctx.lineTo(draftLassoPoints[i].x, draftLassoPoints[i].y);
        }
        if (draftLassoPoints.length >= 3) {
            if (typeof ctx.closePath === 'function') {
                ctx.closePath();
            }
            ctx.fillStyle = 'rgba(255, 50, 50, 0.25)';
            if (typeof ctx.fill === 'function') {
                ctx.fill();
            }
        }
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        if (typeof ctx.setLineDash === 'function') {
            ctx.setLineDash([6, 4]);
        }
        ctx.stroke();
        ctx.restore();
    }
}

export function renderMaskShapesToCompositeCanvas(
    ctx: CanvasRenderingContext2D | null | undefined,
    img: CanvasImageSource,
    width: number,
    height: number,
    shapes: MaskShape[],
    options?: { maskColor?: string; invertMask?: boolean; dilationPx?: number },
): void {
    if (!ctx || width <= 0 || height <= 0) {
        return;
    }

    const maskColor = options?.maskColor || '#00ff00';
    ctx.drawImage(img, 0, 0, width, height);

    if (!hasActiveMaskShapes(shapes)) {
        return;
    }

    const dilation = clampDilationPx(options?.dilationPx);
    if (
        dilation > 0 &&
        renderDilatedTintedMaskOntoCanvas(ctx, width, height, shapes, maskColor, {
            invertMask: options?.invertMask,
            dilationPx: dilation,
        })
    ) {
        return;
    }

    const maskCanvas = document.createElement('canvas');
    maskCanvas.width = width;
    maskCanvas.height = height;
    const maskCtx = maskCanvas.getContext('2d');

    if (maskCtx) {
        if (options?.invertMask) {
            const cutoutCanvas = document.createElement('canvas');
            cutoutCanvas.width = width;
            cutoutCanvas.height = height;
            const cutoutCtx = cutoutCanvas.getContext('2d');
            if (cutoutCtx) {
                renderShapesWithCompositeOps(cutoutCtx, shapes, maskColor);
                maskCtx.fillStyle = maskColor;
                maskCtx.fillRect(0, 0, width, height);
                maskCtx.globalCompositeOperation = 'destination-out';
                maskCtx.drawImage(cutoutCanvas, 0, 0, width, height);
                maskCtx.globalCompositeOperation = 'source-over';
            } else {
                renderShapesWithCompositeOps(maskCtx, shapes, maskColor);
            }
        } else {
            renderShapesWithCompositeOps(maskCtx, shapes, maskColor);
        }
        ctx.save();
        ctx.globalCompositeOperation = 'source-over';
        ctx.drawImage(maskCanvas, 0, 0, width, height);
        ctx.restore();
        return;
    }

    // Fallback when offscreen 2D context is unavailable (e.g., limited JSDOM mocks)
    renderShapesWithCompositeOps(ctx, shapes, maskColor);
}

export function exportBinaryMaskDataUrl(
    width: number,
    height: number,
    shapes: MaskShape[],
    options?: { invertMask?: boolean; dilationPx?: number },
): string | null {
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

    const hasWhitePixel = applyInvertAndDilationToBinaryCanvas(outputCtx, safeWidth, safeHeight, {
        invertMask: options?.invertMask,
        dilationPx: options?.dilationPx,
    });
    if (hasWhitePixel === false) {
        return null;
    }

    return outputCanvas.toDataURL('image/png');
}

export function exportOutpaintHardMaskPair({
    img,
    frameDims,
    originalDims,
    imgTransform,
    dilationPx,
}: {
    img: CanvasImageSource;
    frameDims: { w: number; h: number };
    originalDims: { w: number; h: number };
    imgTransform: { x: number; y: number; scale: number; rotation: number };
    dilationPx?: number;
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

    if (clampDilationPx(dilationPx) > 0) {
        applyInvertAndDilationToBinaryCanvas(maskCtx, frameW, frameH, { dilationPx });
    }

    return {
        baseImageInput: baseCanvas.toDataURL('image/png'),
        maskImageInput: maskCanvas.toDataURL('image/png'),
    };
}

export function exportMovedSelectionHardMaskPair({
    img,
    width,
    height,
    shapes,
    dx,
    dy,
    scale = 1,
    dilationPx = 3,
}: {
    img: CanvasImageSource;
    width: number;
    height: number;
    shapes: MaskShape[];
    dx: number;
    dy: number;
    scale?: number;
    dilationPx?: number;
}): { baseImageInput: string; maskImageInput: string } | null {
    const safeW = Math.round(width);
    const safeH = Math.round(height);
    if (safeW <= 0 || safeH <= 0 || !hasActiveMaskShapes(shapes)) {
        return null;
    }

    const srcMaskCanvas = document.createElement('canvas');
    srcMaskCanvas.width = safeW;
    srcMaskCanvas.height = safeH;
    const srcMaskCtx = srcMaskCanvas.getContext('2d');
    if (!srcMaskCtx) {
        return null;
    }
    renderShapesWithCompositeOps(srcMaskCtx, shapes, '#FFFFFF');

    // Compute approximate cutout center for scaling pivot
    let minX = safeW;
    let minY = safeH;
    let maxX = 0;
    let maxY = 0;
    for (const shape of shapes) {
        if (shape.kind === 'eraser') continue;
        if (shape.kind === 'rect') {
            minX = Math.min(minX, shape.x);
            minY = Math.min(minY, shape.y);
            maxX = Math.max(maxX, shape.x + shape.width);
            maxY = Math.max(maxY, shape.y + shape.height);
        } else {
            for (const pt of shape.points) {
                minX = Math.min(minX, pt.x);
                minY = Math.min(minY, pt.y);
                maxX = Math.max(maxX, pt.x);
                maxY = Math.max(maxY, pt.y);
            }
        }
    }
    if (minX > maxX || minY > maxY) {
        minX = 0;
        minY = 0;
        maxX = safeW;
        maxY = safeH;
    }
    const centerX = (minX + maxX) / 2;
    const centerY = (minY + maxY) / 2;
    const safeScale = Number.isFinite(scale) && scale > 0.05 ? scale : 1;

    // Cutout canvas (source pixels inside mask)
    const cutoutCanvas = document.createElement('canvas');
    cutoutCanvas.width = safeW;
    cutoutCanvas.height = safeH;
    const cutoutCtx = cutoutCanvas.getContext('2d');
    if (!cutoutCtx) {
        return null;
    }
    cutoutCtx.drawImage(img, 0, 0, safeW, safeH);
    cutoutCtx.globalCompositeOperation = 'destination-in';
    cutoutCtx.drawImage(srcMaskCanvas, 0, 0, safeW, safeH);
    cutoutCtx.globalCompositeOperation = 'source-over';

    // Base composite: original image with moved cutout pasted at (dx, dy, scale)
    const baseCanvas = document.createElement('canvas');
    baseCanvas.width = safeW;
    baseCanvas.height = safeH;
    const baseCtx = baseCanvas.getContext('2d');
    if (!baseCtx) {
        return null;
    }
    baseCtx.drawImage(img, 0, 0, safeW, safeH);
    baseCtx.save();
    baseCtx.translate(centerX + dx, centerY + dy);
    baseCtx.scale(safeScale, safeScale);
    baseCtx.translate(-centerX, -centerY);
    baseCtx.drawImage(cutoutCanvas, 0, 0, safeW, safeH);
    baseCtx.restore();

    // Destination silhouette canvas
    const dstMaskCanvas = document.createElement('canvas');
    dstMaskCanvas.width = safeW;
    dstMaskCanvas.height = safeH;
    const dstMaskCtx = dstMaskCanvas.getContext('2d');
    if (!dstMaskCtx) {
        return null;
    }
    dstMaskCtx.save();
    dstMaskCtx.translate(centerX + dx, centerY + dy);
    dstMaskCtx.scale(safeScale, safeScale);
    dstMaskCtx.translate(-centerX, -centerY);
    dstMaskCtx.drawImage(srcMaskCanvas, 0, 0, safeW, safeH);
    dstMaskCtx.restore();

    // Union mask = dilated source hole + 6px border ring around destination silhouette
    const outMaskCanvas = document.createElement('canvas');
    outMaskCanvas.width = safeW;
    outMaskCanvas.height = safeH;
    const outMaskCtx = outMaskCanvas.getContext('2d');
    if (!outMaskCtx) {
        return null;
    }
    outMaskCtx.fillStyle = '#000000';
    outMaskCtx.fillRect(0, 0, safeW, safeH);
    outMaskCtx.drawImage(srcMaskCanvas, 0, 0, safeW, safeH);

    const holeDilation = Math.max(3, clampDilationPx(dilationPx));
    if (
        typeof outMaskCtx.getImageData === 'function' &&
        typeof dstMaskCtx.getImageData === 'function' &&
        typeof outMaskCtx.putImageData === 'function'
    ) {
        try {
            const holeImageData = outMaskCtx.getImageData(0, 0, safeW, safeH);
            const dstImageData = dstMaskCtx.getImageData(0, 0, safeW, safeH);
            const totalPixels = safeW * safeH;
            if (holeImageData.data.length >= totalPixels * 4 && dstImageData.data.length >= totalPixels * 4) {
                dilateBinaryMaskRgba(holeImageData.data, safeW, safeH, holeDilation);

                const dstExpanded = new Uint8ClampedArray(dstImageData.data);
                dilateBinaryMaskRgba(dstExpanded, safeW, safeH, 6);

                for (let i = 0; i < totalPixels * 4; i += 4) {
                    const isHole = holeImageData.data[i] > 127;
                    const isDstInside = dstImageData.data[i] > 127;
                    const isDstBorderRing = !isDstInside && dstExpanded[i] > 127;
                    const val = isHole || isDstBorderRing ? 255 : 0;
                    holeImageData.data[i] = val;
                    holeImageData.data[i + 1] = val;
                    holeImageData.data[i + 2] = val;
                    holeImageData.data[i + 3] = 255;
                }
                outMaskCtx.putImageData(holeImageData, 0, 0);
            }
        } catch {
            // Keep drawn source hole fallback on restricted canvas mocks
        }
    }

    return {
        baseImageInput: baseCanvas.toDataURL('image/png'),
        maskImageInput: outMaskCanvas.toDataURL('image/png'),
    };
}

export function exportFlattenedLayersDataUrl({
    layers,
    imagesById,
    width,
    height,
}: {
    layers: EditorLayerItem[];
    imagesById: Record<string, CanvasImageSource | undefined>;
    width: number;
    height: number;
}): string | null {
    const safeW = Math.max(1, Math.round(width));
    const safeH = Math.max(1, Math.round(height));
    const canvas = document.createElement('canvas');
    canvas.width = safeW;
    canvas.height = safeH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
        return null;
    }

    ctx.clearRect(0, 0, safeW, safeH);
    for (const layer of layers) {
        if (!layer.visible) continue;
        const img = imagesById[layer.id];
        if (!img) continue;

        const opacity = typeof layer.opacity === 'number' && Number.isFinite(layer.opacity)
            ? Math.max(0, Math.min(1, layer.opacity))
            : 1;
        const x = typeof layer.x === 'number' && Number.isFinite(layer.x) ? layer.x : 0;
        const y = typeof layer.y === 'number' && Number.isFinite(layer.y) ? layer.y : 0;
        const scale = typeof layer.scale === 'number' && Number.isFinite(layer.scale) && layer.scale > 0 ? layer.scale : 1;
        const rotation = typeof layer.rotation === 'number' && Number.isFinite(layer.rotation) ? layer.rotation : 0;

        ctx.save();
        ctx.globalAlpha = opacity;
        ctx.translate(safeW / 2 + x, safeH / 2 + y);
        ctx.rotate((rotation * Math.PI) / 180);
        ctx.scale(scale, scale);
        ctx.drawImage(img, -safeW / 2, -safeH / 2, safeW, safeH);
        ctx.restore();
    }

    return canvas.toDataURL('image/png');
}

export function exportRevolveHardMaskPair({
    cloud,
    camera,
    width,
    height,
    dilationPx = 0,
}: {
    cloud: GaussianPointCloud;
    camera: RevolveCameraParams;
    width: number;
    height: number;
    dilationPx?: number;
}): { baseImageInput: string; maskImageInput: string } | null {
    const safeW = Math.round(width);
    const safeH = Math.round(height);
    if (safeW <= 0 || safeH <= 0 || !cloud || cloud.splats.length === 0) {
        return null;
    }

    // 1. Render dark-background preview as baseImageInput
    const baseCanvas = document.createElement('canvas');
    baseCanvas.width = safeW;
    baseCanvas.height = safeH;
    const baseCtx = baseCanvas.getContext('2d');
    if (!baseCtx) {
        return null;
    }
    renderGaussianSplatsToCanvas(baseCtx, cloud, camera, safeW, safeH, {
        clearColor: '#0b0f17',
        splatScaleMultiplier: 1.35,
        renderMode: 'gaussian',
        preferWebGL: false,
    });

    // 2. Render coverage pass onto transparent-cleared canvas using magenta-free solid alpha
    const coverageCanvas = document.createElement('canvas');
    coverageCanvas.width = safeW;
    coverageCanvas.height = safeH;
    const coverageCtx = coverageCanvas.getContext('2d');
    if (!coverageCtx) {
        return null;
    }
    coverageCtx.clearRect(0, 0, safeW, safeH);
    renderGaussianSplatsToCanvas(coverageCtx, cloud, camera, safeW, safeH, {
        clearColor: 'rgba(0,0,0,0)',
        splatScaleMultiplier: 1.35,
        renderMode: 'gaussian',
        preferWebGL: false,
    });

    const maskCanvas = document.createElement('canvas');
    maskCanvas.width = safeW;
    maskCanvas.height = safeH;
    const maskCtx = maskCanvas.getContext('2d');
    if (!maskCtx) {
        return null;
    }

    if (typeof coverageCtx.getImageData !== 'function' || typeof maskCtx.putImageData !== 'function') {
        return null;
    }

    try {
        const covData = coverageCtx.getImageData(0, 0, safeW, safeH);
        const maskImageData = maskCtx.createImageData
            ? maskCtx.createImageData(safeW, safeH)
            : { data: new Uint8ClampedArray(covData.data.length), width: safeW, height: safeH };
        const src = covData.data;
        const dst = maskImageData.data;
        let hasUncovered = false;

        for (let i = 0; i < src.length; i += 4) {
            const isCovered = src[i + 3] > 32;
            const val = isCovered ? 0 : 255;
            if (!isCovered) {
                hasUncovered = true;
            }
            dst[i] = val;
            dst[i + 1] = val;
            dst[i + 2] = val;
            dst[i + 3] = 255;
        }

        if (!hasUncovered) {
            return null;
        }

        if (clampDilationPx(dilationPx) > 0 && dst.length >= safeW * safeH * 4) {
            dilateBinaryMaskRgba(dst, safeW, safeH, dilationPx);
        }

        maskCtx.putImageData(maskImageData as ImageData, 0, 0);
    } catch {
        return null;
    }

    return {
        baseImageInput: baseCanvas.toDataURL('image/png'),
        maskImageInput: maskCanvas.toDataURL('image/png'),
    };
}

export function applyAsymmetricOutpaintHandleDrag({
    handle,
    dxContent,
    dyContent,
    frameDims,
    imgTransform,
}: {
    handle: OutpaintHandleDir;
    dxContent: number;
    dyContent: number;
    frameDims: { w: number; h: number };
    imgTransform: { x: number; y: number; scale: number; rotation: number };
}): {
    frameDims: { w: number; h: number };
    imgTransform: { x: number; y: number; scale: number; rotation: number };
    closestRatio: AspectRatio;
} {
    const MIN_FRAME_DIM = 64;
    const MAX_FRAME_DIM = 8192;
    let nextW = frameDims.w;
    let nextH = frameDims.h;
    let nextX = imgTransform.x;
    let nextY = imgTransform.y;

    if (handle.includes('e')) {
        const clampedW = Math.min(MAX_FRAME_DIM, Math.max(MIN_FRAME_DIM, Math.round(frameDims.w + dxContent)));
        const appliedDelta = clampedW - frameDims.w;
        nextW = clampedW;
        nextX -= appliedDelta / 2;
    }
    if (handle.includes('w')) {
        const clampedW = Math.min(MAX_FRAME_DIM, Math.max(MIN_FRAME_DIM, Math.round(frameDims.w - dxContent)));
        const appliedDelta = clampedW - frameDims.w;
        nextW = clampedW;
        nextX += appliedDelta / 2;
    }
    if (handle.includes('s')) {
        const clampedH = Math.min(MAX_FRAME_DIM, Math.max(MIN_FRAME_DIM, Math.round(frameDims.h + dyContent)));
        const appliedDelta = clampedH - frameDims.h;
        nextH = clampedH;
        nextY -= appliedDelta / 2;
    }
    if (handle.includes('n')) {
        const clampedH = Math.min(MAX_FRAME_DIM, Math.max(MIN_FRAME_DIM, Math.round(frameDims.h - dyContent)));
        const appliedDelta = clampedH - frameDims.h;
        nextH = clampedH;
        nextY += appliedDelta / 2;
    }

    const closestRatio = findClosestAspectRatio(nextW, nextH, ASPECT_RATIOS);

    return {
        frameDims: { w: nextW, h: nextH },
        imgTransform: { ...imgTransform, x: nextX, y: nextY },
        closestRatio,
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
