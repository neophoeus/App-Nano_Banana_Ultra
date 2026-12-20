import { normalizeHexColorCode, sanitizeTypographyFontName } from './creativeDirectives';

export const MAX_SVG_PAYLOAD_BYTES = 4 * 1024 * 1024;
export const MAX_SVG_RASTER_DIMENSION = 4096;
const MIN_SVG_FONT_SIZE = 4;
const MAX_SVG_FONT_SIZE = 512;

export interface EditableSvgTextNode {
    index: number;
    text: string;
    fill: string;
    fontFamily: string;
    fontSize: number;
}

export interface EditableSvgGroupNode {
    index: number;
    label: string;
    fill: string;
}

export interface ParsedSvgInspectorData {
    sanitizedSvg: string;
    sanitizedDataUrl: string;
    width: number;
    height: number;
    textNodes: EditableSvgTextNode[];
    groupNodes: EditableSvgGroupNode[];
}

export interface SvgTextNodeEdit {
    index: number;
    text?: string;
    fill?: string;
    fontFamily?: string;
    fontSize?: number;
}

export interface SvgGroupNodeEdit {
    index: number;
    fill?: string;
}

export interface SvgInspectorEdits {
    textEdits?: SvgTextNodeEdit[];
    groupEdits?: SvgGroupNodeEdit[];
}

const UNSAFE_SVG_TAGS = new Set([
    'script',
    'foreignobject',
    'iframe',
    'object',
    'embed',
    'style',
    'animate',
    'set',
    'animatetransform',
    'animatemotion',
    'animatecolor',
]);
const URL_ATTR_LOCAL_NAMES = new Set(['href', 'src']);
const VECTOR_SHAPE_TAGS = new Set(['path', 'rect', 'circle', 'ellipse', 'polygon', 'polyline', 'line']);

function getUtf8ByteLength(text: string): number {
    if (typeof TextEncoder !== 'undefined') {
        return new TextEncoder().encode(text).length;
    }
    return text.length;
}

function encodeUtf8ToBase64(text: string): string {
    if (typeof TextEncoder !== 'undefined' && typeof btoa === 'function') {
        const bytes = new TextEncoder().encode(text);
        let binary = '';
        for (let i = 0; i < bytes.length; i += 1) {
            binary += String.fromCharCode(bytes[i]);
        }
        return btoa(binary);
    }
    if (typeof Buffer !== 'undefined') {
        return Buffer.from(text, 'utf8').toString('base64');
    }
    return '';
}

function decodeBase64ToUtf8(base64: string): string | null {
    try {
        const cleaned = base64.replace(/\s+/g, '');
        if (typeof atob === 'function' && typeof TextDecoder !== 'undefined') {
            const binary = atob(cleaned);
            const bytes = new Uint8Array(binary.length);
            for (let i = 0; i < binary.length; i += 1) {
                bytes[i] = binary.charCodeAt(i);
            }
            return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
        }
        if (typeof Buffer !== 'undefined') {
            return Buffer.from(cleaned, 'base64').toString('utf8');
        }
        return null;
    } catch {
        return null;
    }
}

export function decodeSvgDataUrl(svgDataUrl: string): string | null {
    if (typeof svgDataUrl !== 'string') {
        return null;
    }
    const trimmed = svgDataUrl.trim();
    if (!trimmed) {
        return null;
    }
    if (getUtf8ByteLength(trimmed) > MAX_SVG_PAYLOAD_BYTES * 2) {
        return null;
    }

    const base64Match = trimmed.match(/^data:image\/svg\+xml(?:;[^,]*)?;base64,(.+)$/is);
    if (base64Match?.[1]) {
        const decoded = decodeBase64ToUtf8(base64Match[1]);
        if (!decoded || getUtf8ByteLength(decoded) > MAX_SVG_PAYLOAD_BYTES) {
            return null;
        }
        return decoded;
    }

    const plainMatch = trimmed.match(/^data:image\/svg\+xml(?:;[^,]*)?,(.+)$/is);
    if (plainMatch?.[1]) {
        try {
            const decoded = decodeURIComponent(plainMatch[1]);
            if (getUtf8ByteLength(decoded) > MAX_SVG_PAYLOAD_BYTES) {
                return null;
            }
            return decoded;
        } catch {
            return null;
        }
    }

    if (trimmed.startsWith('<')) {
        if (getUtf8ByteLength(trimmed) > MAX_SVG_PAYLOAD_BYTES) {
            return null;
        }
        return trimmed;
    }

    return null;
}

export function encodeSvgToDataUrl(svgMarkup: string): string {
    return `data:image/svg+xml;base64,${encodeUtf8ToBase64(svgMarkup)}`;
}

function stripCssComments(raw: string): string {
    return raw.replace(/\/\*[\s\S]*?\*\//g, '');
}

function isUnsafeUrlValue(rawValue: string): boolean {
    const normalized = stripCssComments(rawValue).replace(/[\x00-\x20]+/g, '');
    if (!normalized) {
        return false;
    }
    if (normalized.startsWith('#')) {
        return false;
    }
    // Strict allowlist: only internal #fragment refs and base64 raster data URLs
    if (/^data:image\/(?:png|jpeg|webp|gif);base64,[a-z0-9+/=]+$/i.test(normalized)) {
        return false;
    }
    return true;
}

function isUnsafeStyleValue(rawValue: string): boolean {
    const stripped = stripCssComments(rawValue);
    const lower = stripped.replace(/[\x00-\x20]+/g, ' ').toLowerCase();
    if (
        lower.includes('javascript:') ||
        lower.includes('vbscript:') ||
        /@import\b/i.test(stripped) ||
        /expression\s*\(/i.test(stripped)
    ) {
        return true;
    }
    const urlMatches = stripped.match(/url\s*\(([^)]*)\)/gi);
    if (urlMatches) {
        for (const match of urlMatches) {
            const inner = match
                .replace(/^url\s*\(\s*/i, '')
                .replace(/\s*\)$/, '')
                .replace(/^['"]|['"]$/g, '')
                .trim();
            if (isUnsafeUrlValue(inner)) {
                return true;
            }
        }
    }
    return false;
}

function sanitizeSvgStyleString(rawStyle: string): string {
    const declarations = rawStyle.split(';');
    const kept: string[] = [];
    for (const declaration of declarations) {
        const trimmed = declaration.trim();
        if (!trimmed) continue;
        if (!isUnsafeStyleValue(trimmed)) {
            kept.push(trimmed);
        }
    }
    return kept.join('; ');
}

function sanitizeSvgElementTree(root: Element): void {
    const allElements = Array.from(root.querySelectorAll('*'));
    for (const el of allElements) {
        const tag = el.localName?.toLowerCase() || el.tagName.toLowerCase();
        if (UNSAFE_SVG_TAGS.has(tag)) {
            el.parentNode?.removeChild(el);
            continue;
        }
        sanitizeElementAttributes(el);
    }
    sanitizeElementAttributes(root);
}

function sanitizeElementAttributes(el: Element): void {
    const attrs = Array.from(el.attributes);
    for (const attr of attrs) {
        const nameLower = attr.name.toLowerCase();
        const localLower = (attr.localName || nameLower.split(':').pop() || nameLower).toLowerCase();
        const value = attr.value || '';

        if (nameLower.startsWith('on') || localLower.startsWith('on')) {
            el.removeAttribute(attr.name);
            continue;
        }

        if (
            (URL_ATTR_LOCAL_NAMES.has(localLower) || nameLower === 'xlink:href' || nameLower === 'href' || nameLower === 'src') &&
            isUnsafeUrlValue(value)
        ) {
            el.removeAttribute(attr.name);
            continue;
        }

        if (localLower === 'style') {
            if (isUnsafeStyleValue(value)) {
                const cleaned = sanitizeSvgStyleString(value);
                if (cleaned) {
                    el.setAttribute('style', cleaned);
                } else {
                    el.removeAttribute(attr.name);
                }
            }
            continue;
        }

        // Also strip any attribute referencing @import, javascript:, vbscript:, or unsafe url(...)
        const strippedValue = stripCssComments(value);
        if (
            /(?:javascript:|vbscript:|@import\b|expression\s*\()/i.test(strippedValue) ||
            Array.from(strippedValue.matchAll(/url\s*\(([^)]*)\)/gi)).some((m) =>
                isUnsafeUrlValue(m[1].replace(/^['"]|['"]$/g, '').trim()),
            )
        ) {
            el.removeAttribute(attr.name);
        }
    }
}

function parseSvgDocument(svgInput: string): { doc: Document; root: Element } | null {
    if (typeof DOMParser === 'undefined') {
        return null;
    }

    const svgText = decodeSvgDataUrl(svgInput);
    if (!svgText || getUtf8ByteLength(svgText) > MAX_SVG_PAYLOAD_BYTES) {
        return null;
    }
    if (/<!(?:doctype|entity)\b/i.test(svgText)) {
        return null;
    }

    const parser = new DOMParser();
    const doc = parser.parseFromString(svgText, 'image/svg+xml');
    if (doc.querySelector('parsererror')) {
        return null;
    }

    const root = doc.documentElement;
    if (!root || (root.localName?.toLowerCase() || root.tagName.toLowerCase()) !== 'svg') {
        return null;
    }

    sanitizeSvgElementTree(root);
    return { doc, root };
}

function parseSvgDimensions(root: Element): { width: number; height: number } {
    const parseLength = (value: string | null): number => {
        if (!value) return 0;
        const num = Number.parseFloat(value);
        return Number.isFinite(num) && num > 0 ? num : 0;
    };

    let width = parseLength(root.getAttribute('width'));
    let height = parseLength(root.getAttribute('height'));

    const viewBox = root.getAttribute('viewBox');
    if (viewBox) {
        const parts = viewBox
            .trim()
            .split(/[\s,]+/)
            .map(Number);
        if (parts.length === 4 && parts.every(Number.isFinite) && parts[2] > 0 && parts[3] > 0) {
            if (width <= 0) width = parts[2];
            if (height <= 0) height = parts[3];
        }
    }

    return {
        width: width > 0 ? Math.max(1, Math.min(MAX_SVG_RASTER_DIMENSION, Math.round(width))) : 512,
        height: height > 0 ? Math.max(1, Math.min(MAX_SVG_RASTER_DIMENSION, Math.round(height))) : 512,
    };
}

function getInlineStyleProp(el: Element, propName: string): string {
    const styleAttr = el.getAttribute('style') || '';
    if (!styleAttr) return '';
    const pattern = new RegExp(`(?:^|;)\\s*${propName}\\s*:\\s*([^;]+)`, 'i');
    const match = styleAttr.match(pattern);
    return match?.[1]?.trim() || '';
}

function setInlineStyleProp(el: Element, propName: string, value: string): void {
    const styleAttr = el.getAttribute('style') || '';
    const parts = styleAttr
        .split(';')
        .map((p) => p.trim())
        .filter((p) => p.length > 0 && !new RegExp(`^${propName}\\s*:`, 'i').test(p));
    parts.push(`${propName}: ${value}`);
    el.setAttribute('style', parts.join('; '));
}

function extractColorValue(el: Element): string {
    const attrFill = (el.getAttribute('fill') || '').trim();
    const styleFill = getInlineStyleProp(el, 'fill');
    const raw = attrFill || styleFill;
    if (!raw || raw.toLowerCase() === 'none' || raw.toLowerCase() === 'transparent') {
        return '';
    }
    return raw;
}

function extractFontSize(el: Element): number {
    const attrSize = el.getAttribute('font-size') || getInlineStyleProp(el, 'font-size');
    if (attrSize) {
        const parsed = Number.parseFloat(attrSize);
        if (Number.isFinite(parsed) && parsed > 0) {
            return Math.max(MIN_SVG_FONT_SIZE, Math.min(MAX_SVG_FONT_SIZE, parsed));
        }
    }
    return 24;
}

function collectGroupTargetElements(root: Element): Element[] {
    const groups = Array.from(root.querySelectorAll('g'));
    if (groups.length > 0) {
        return groups;
    }
    // Fallback to top-level styled vector shapes with explicit non-none fill
    return Array.from(root.children).filter((child) => {
        const tag = child.localName?.toLowerCase() || child.tagName.toLowerCase();
        if (!VECTOR_SHAPE_TAGS.has(tag)) {
            return false;
        }
        return extractColorValue(child).length > 0;
    });
}

function serializeSvgRoot(root: Element): string {
    if (typeof XMLSerializer !== 'undefined') {
        return new XMLSerializer().serializeToString(root);
    }
    return root.outerHTML || '';
}

export function sanitizeSvgDataUrl(svgDataUrl: string): string | null {
    const parsed = parseSvgDocument(svgDataUrl);
    if (!parsed) {
        return null;
    }
    const serialized = serializeSvgRoot(parsed.root);
    if (!serialized || getUtf8ByteLength(serialized) > MAX_SVG_PAYLOAD_BYTES) {
        return null;
    }
    return encodeSvgToDataUrl(serialized);
}

export function inspectSvgDataUrl(svgDataUrl: string): ParsedSvgInspectorData | null {
    const parsed = parseSvgDocument(svgDataUrl);
    if (!parsed) {
        return null;
    }

    const { root } = parsed;
    const { width, height } = parseSvgDimensions(root);

    const textElements = Array.from(root.querySelectorAll('text'));
    const textNodes: EditableSvgTextNode[] = textElements.map((el, index) => ({
        index,
        text: el.textContent ?? '',
        fill: extractColorValue(el) || '#000000',
        fontFamily: (el.getAttribute('font-family') || getInlineStyleProp(el, 'font-family') || '').trim(),
        fontSize: extractFontSize(el),
    }));

    const groupElements = collectGroupTargetElements(root);
    const groupNodes: EditableSvgGroupNode[] = groupElements.map((el, index) => {
        const label =
            el.getAttribute('id')?.trim() ||
            el.getAttribute('aria-label')?.trim() ||
            `Layer ${index + 1}`;
        return {
            index,
            label,
            fill: extractColorValue(el),
        };
    });

    const sanitizedSvg = serializeSvgRoot(root);
    if (!sanitizedSvg || getUtf8ByteLength(sanitizedSvg) > MAX_SVG_PAYLOAD_BYTES) {
        return null;
    }

    return {
        sanitizedSvg,
        sanitizedDataUrl: encodeSvgToDataUrl(sanitizedSvg),
        width,
        height,
        textNodes,
        groupNodes,
    };
}

export function applySvgInspectorEdits(svgDataUrl: string, edits: SvgInspectorEdits): string | null {
    const parsed = parseSvgDocument(svgDataUrl);
    if (!parsed) {
        return null;
    }

    const { root } = parsed;
    const textElements = Array.from(root.querySelectorAll('text'));
    if (Array.isArray(edits.textEdits)) {
        for (const edit of edits.textEdits) {
            const el = textElements[edit.index];
            if (!el) continue;

            if (typeof edit.text === 'string') {
                el.textContent = edit.text;
            }
            if (typeof edit.fill === 'string') {
                const normalizedHex = normalizeHexColorCode(edit.fill);
                if (normalizedHex) {
                    el.setAttribute('fill', normalizedHex);
                    if (getInlineStyleProp(el, 'fill')) {
                        setInlineStyleProp(el, 'fill', normalizedHex);
                    }
                }
            }
            if (typeof edit.fontFamily === 'string') {
                const safeFont = sanitizeTypographyFontName(edit.fontFamily);
                if (safeFont) {
                    el.setAttribute('font-family', safeFont);
                    if (getInlineStyleProp(el, 'font-family')) {
                        setInlineStyleProp(el, 'font-family', safeFont);
                    }
                } else {
                    el.removeAttribute('font-family');
                }
            }
            if (typeof edit.fontSize === 'number' && Number.isFinite(edit.fontSize)) {
                const clamped = Math.max(MIN_SVG_FONT_SIZE, Math.min(MAX_SVG_FONT_SIZE, edit.fontSize));
                el.setAttribute('font-size', String(clamped));
                if (getInlineStyleProp(el, 'font-size')) {
                    setInlineStyleProp(el, 'font-size', `${clamped}px`);
                }
            }
        }
    }

    const groupElements = collectGroupTargetElements(root);
    if (Array.isArray(edits.groupEdits)) {
        for (const edit of edits.groupEdits) {
            const el = groupElements[edit.index];
            if (!el || typeof edit.fill !== 'string') continue;
            const normalizedHex = normalizeHexColorCode(edit.fill);
            if (!normalizedHex) continue;
            el.setAttribute('fill', normalizedHex);
            if (getInlineStyleProp(el, 'fill')) {
                setInlineStyleProp(el, 'fill', normalizedHex);
            }
        }
    }

    // Re-sanitize before serializing
    sanitizeSvgElementTree(root);
    const serialized = serializeSvgRoot(root);
    if (!serialized || getUtf8ByteLength(serialized) > MAX_SVG_PAYLOAD_BYTES) {
        return null;
    }

    return encodeSvgToDataUrl(serialized);
}

export async function rasterizeSvgDataUrlToPng(
    svgDataUrl: string,
    width?: number,
    height?: number,
): Promise<string> {
    const inspected = inspectSvgDataUrl(svgDataUrl);
    if (!inspected) {
        throw new Error('Invalid or unsafe SVG payload.');
    }

    const targetW = Math.max(1, Math.min(MAX_SVG_RASTER_DIMENSION, Math.round(width && width > 0 ? width : inspected.width)));
    const targetH = Math.max(1, Math.min(MAX_SVG_RASTER_DIMENSION, Math.round(height && height > 0 ? height : inspected.height)));

    return new Promise<string>((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => {
            try {
                const canvas = document.createElement('canvas');
                canvas.width = targetW;
                canvas.height = targetH;
                const ctx = canvas.getContext('2d');
                if (!ctx) {
                    reject(new Error('Canvas 2D context unavailable.'));
                    return;
                }
                ctx.clearRect(0, 0, targetW, targetH);
                ctx.drawImage(img, 0, 0, targetW, targetH);
                resolve(canvas.toDataURL('image/png'));
            } catch (err) {
                reject(err);
            }
        };
        img.onerror = () => {
            reject(new Error('Failed to load SVG into image element for PNG rasterization.'));
        };
        img.src = inspected.sanitizedDataUrl;
    });
}
