export const TRANSPARENT_ALPHA_DIRECTIVE =
    'Render with a true 4-channel RGBA transparent alpha background cutout and clean silhouette edges, with no solid backdrop fill.';

export const LAYER_DECOMPOSITION_DIRECTIVE =
    'Decompose the composition into clean, aligned full-canvas layers separating background, foreground subjects, and typography.';

const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const appendDirectiveLine = (prompt: string, directive: string): string => {
    const trimmed = prompt.trim();
    if (!trimmed) {
        return directive;
    }

    return `${trimmed}\n${directive}`;
};

const removeDirectiveLine = (prompt: string, directive: string): string => {
    const linePattern = new RegExp(escapeRegExp(directive), 'gi');
    return prompt
        .split('\n')
        .map((line) => line.replace(linePattern, '').trimEnd())
        .filter((line, index, lines) => line.trim().length > 0 || (index > 0 && index < lines.length - 1))
        .join('\n')
        .trim();
};

export function hasTransparentBackgroundDirective(prompt: string): boolean {
    if (typeof prompt !== 'string' || !prompt.trim()) {
        return false;
    }

    return prompt.toLowerCase().includes(TRANSPARENT_ALPHA_DIRECTIVE.toLowerCase());
}

export function toggleTransparentBackgroundDirective(prompt: string): string {
    if (hasTransparentBackgroundDirective(prompt)) {
        return removeDirectiveLine(prompt, TRANSPARENT_ALPHA_DIRECTIVE);
    }

    return appendDirectiveLine(prompt, TRANSPARENT_ALPHA_DIRECTIVE);
}

export function hasLayerDecompositionDirective(prompt: string): boolean {
    if (typeof prompt !== 'string' || !prompt.trim()) {
        return false;
    }

    return prompt.toLowerCase().includes(LAYER_DECOMPOSITION_DIRECTIVE.toLowerCase());
}

export function toggleLayerDecompositionDirective(prompt: string): string {
    if (hasLayerDecompositionDirective(prompt)) {
        return removeDirectiveLine(prompt, LAYER_DECOMPOSITION_DIRECTIVE);
    }

    return appendDirectiveLine(prompt, LAYER_DECOMPOSITION_DIRECTIVE);
}

export function normalizeHexColorCode(input: string): string | null {
    if (typeof input !== 'string') {
        return null;
    }

    const stripped = input.trim().replace(/^#/, '');
    if (/^[0-9a-fA-F]{3}$/.test(stripped)) {
        const expanded = stripped
            .split('')
            .map((char) => char + char)
            .join('')
            .toUpperCase();
        return `#${expanded}`;
    }

    if (/^[0-9a-fA-F]{6}$/.test(stripped)) {
        return `#${stripped.toUpperCase()}`;
    }

    return null;
}

export function insertBrandHexDirective(prompt: string, rawHex: string): string {
    const normalizedHex = normalizeHexColorCode(rawHex);
    if (!normalizedHex) {
        return prompt;
    }

    const directive = `Use exact brand color ${normalizedHex}.`;
    if (prompt.toUpperCase().includes(directive.toUpperCase())) {
        return prompt;
    }

    return appendDirectiveLine(prompt, directive);
}

export function sanitizeTypographyFontName(input: string): string | null {
    if (typeof input !== 'string') {
        return null;
    }

    const cleaned = input
        .replace(/["'`<>[\]{}\x00-\x1F\x7F]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 64)
        .trim();

    return cleaned.length > 0 ? cleaned : null;
}

export function insertTypographyFontDirective(prompt: string, rawFontName: string): string {
    const fontName = sanitizeTypographyFontName(rawFontName);
    if (!fontName) {
        return prompt;
    }

    const directive = `Render typography using ${fontName} font.`;
    if (prompt.toLowerCase().includes(directive.toLowerCase())) {
        return prompt;
    }

    return appendDirectiveLine(prompt, directive);
}
