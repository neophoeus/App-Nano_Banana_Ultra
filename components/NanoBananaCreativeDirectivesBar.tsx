import React, { useState } from 'react';
import {
    hasLayerDecompositionDirective,
    hasTransparentBackgroundDirective,
    insertBrandHexDirective,
    insertTypographyFontDirective,
    normalizeHexColorCode,
    sanitizeTypographyFontName,
    toggleLayerDecompositionDirective,
    toggleTransparentBackgroundDirective,
} from '../utils/creativeDirectives';
import { getTranslation, Language } from '../utils/translations';

export interface NanoBananaCreativeDirectivesBarProps {
    prompt: string;
    onPromptChange: (nextPrompt: string) => void;
    currentLanguage: Language;
    disabled?: boolean;
}

const FONT_PRESETS = ['Inter', 'Playfair Display', 'Noto Sans TC', 'Space Grotesk', 'Roboto Mono'];

export default function NanoBananaCreativeDirectivesBar({
    prompt,
    onPromptChange,
    currentLanguage,
    disabled = false,
}: NanoBananaCreativeDirectivesBarProps) {
    const t = (key: string) => getTranslation(currentLanguage, key);
    const [activePopover, setActivePopover] = useState<'hex' | 'font' | null>(null);
    const [hexInput, setHexInput] = useState('#FF5500');
    const [hexError, setHexError] = useState(false);
    const [fontInput, setFontInput] = useState('');

    const isTransparentActive = hasTransparentBackgroundDirective(prompt);
    const isLayersActive = hasLayerDecompositionDirective(prompt);

    const pillBaseClassName =
        'inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-amber-300 disabled:cursor-not-allowed disabled:opacity-50';
    const inactivePillClassName =
        'border-slate-200/90 bg-white/90 text-slate-700 hover:border-amber-300 hover:text-amber-700 dark:border-slate-700/80 dark:bg-slate-900/90 dark:text-slate-200 dark:hover:border-amber-400/50 dark:hover:text-amber-200';
    const activePillClassName =
        'border-amber-500 bg-amber-100 text-amber-900 dark:border-amber-400 dark:bg-amber-500/25 dark:text-amber-100';

    const handleHexApply = () => {
        const normalized = normalizeHexColorCode(hexInput);
        if (!normalized) {
            setHexError(true);
            return;
        }
        setHexError(false);
        setHexInput(normalized);
        onPromptChange(insertBrandHexDirective(prompt, normalized));
        setActivePopover(null);
    };

    const handleFontApply = (candidateFont: string) => {
        const sanitized = sanitizeTypographyFontName(candidateFont);
        if (!sanitized) {
            return;
        }
        onPromptChange(insertTypographyFontDirective(prompt, sanitized));
        setFontInput('');
        setActivePopover(null);
    };

    return (
        <div
            data-testid="nb3-creative-directives-bar"
            className="rounded-2xl border border-amber-200/70 bg-amber-50/50 px-2.5 py-2 dark:border-amber-500/20 dark:bg-amber-950/15"
        >
            <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 text-[10px] font-black uppercase tracking-[0.14em] text-amber-700 dark:text-amber-300">
                    {t('nb3DirectivesBarLabel')}
                </span>
                <button
                    type="button"
                    data-testid="nb3-directive-transparent"
                    aria-pressed={isTransparentActive}
                    disabled={disabled}
                    onClick={() => onPromptChange(toggleTransparentBackgroundDirective(prompt))}
                    className={`${pillBaseClassName} ${isTransparentActive ? activePillClassName : inactivePillClassName}`}
                >
                    <span>{t('nb3DirectiveTransparent')}</span>
                </button>
                <button
                    type="button"
                    data-testid="nb3-directive-layers"
                    aria-pressed={isLayersActive}
                    disabled={disabled}
                    onClick={() => onPromptChange(toggleLayerDecompositionDirective(prompt))}
                    className={`${pillBaseClassName} ${isLayersActive ? activePillClassName : inactivePillClassName}`}
                >
                    <span>{t('nb3DirectiveLayers')}</span>
                </button>
                <button
                    type="button"
                    data-testid="nb3-directive-hex-trigger"
                    aria-expanded={activePopover === 'hex'}
                    disabled={disabled}
                    onClick={() => {
                        setHexError(false);
                        setActivePopover((prev) => (prev === 'hex' ? null : 'hex'));
                    }}
                    className={`${pillBaseClassName} ${activePopover === 'hex' ? activePillClassName : inactivePillClassName}`}
                >
                    <span>{t('nb3DirectiveBrandHex')}</span>
                </button>
                <button
                    type="button"
                    data-testid="nb3-directive-font-trigger"
                    aria-expanded={activePopover === 'font'}
                    disabled={disabled}
                    onClick={() => setActivePopover((prev) => (prev === 'font' ? null : 'font'))}
                    className={`${pillBaseClassName} ${activePopover === 'font' ? activePillClassName : inactivePillClassName}`}
                >
                    <span>{t('nb3DirectiveTypography')}</span>
                </button>
            </div>

            {activePopover === 'hex' && (
                <div
                    data-testid="nb3-directive-hex-popover"
                    className="mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-slate-200/80 bg-white/95 p-2 dark:border-slate-700/80 dark:bg-slate-900/95"
                >
                    <input
                        type="color"
                        data-testid="nb3-directive-hex-picker"
                        aria-label={t('nb3DirectiveBrandHex')}
                        value={normalizeHexColorCode(hexInput) || '#FF5500'}
                        disabled={disabled}
                        onChange={(e) => {
                            setHexError(false);
                            setHexInput(e.target.value.toUpperCase());
                        }}
                        className="h-7 w-9 cursor-pointer rounded border border-slate-200 bg-transparent p-0.5 dark:border-slate-700"
                    />
                    <input
                        type="text"
                        data-testid="nb3-directive-hex-input"
                        value={hexInput}
                        disabled={disabled}
                        placeholder="#FF5500"
                        onChange={(e) => {
                            setHexError(false);
                            setHexInput(e.target.value);
                        }}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                                e.preventDefault();
                                handleHexApply();
                            }
                        }}
                        className="w-28 rounded-lg border border-slate-200 bg-white px-2 py-1 font-mono text-xs text-slate-800 outline-none focus:border-amber-400 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                    <button
                        type="button"
                        data-testid="nb3-directive-hex-apply"
                        disabled={disabled}
                        onClick={handleHexApply}
                        className="rounded-lg bg-amber-500 px-2.5 py-1 text-xs font-semibold text-slate-950 transition-colors hover:bg-amber-400 disabled:opacity-50"
                    >
                        {t('nb3DirectiveInsert')}
                    </button>
                    {hexError && (
                        <span data-testid="nb3-directive-hex-error" className="text-[11px] font-medium text-red-600 dark:text-red-400">
                            {t('nb3DirectiveHexInvalid')}
                        </span>
                    )}
                </div>
            )}

            {activePopover === 'font' && (
                <div
                    data-testid="nb3-directive-font-popover"
                    className="mt-2 space-y-2 rounded-xl border border-slate-200/80 bg-white/95 p-2 dark:border-slate-700/80 dark:bg-slate-900/95"
                >
                    <div className="flex flex-wrap gap-1.5">
                        {FONT_PRESETS.map((preset) => (
                            <button
                                key={preset}
                                type="button"
                                disabled={disabled}
                                onClick={() => handleFontApply(preset)}
                                className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700 transition-colors hover:border-amber-300 hover:bg-amber-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-amber-400/40"
                            >
                                {preset}
                            </button>
                        ))}
                    </div>
                    <div className="flex items-center gap-2">
                        <input
                            type="text"
                            data-testid="nb3-directive-font-input"
                            value={fontInput}
                            disabled={disabled}
                            placeholder={t('nb3DirectiveFontPlaceholder')}
                            onChange={(e) => setFontInput(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                    e.preventDefault();
                                    handleFontApply(fontInput);
                                }
                            }}
                            className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-800 outline-none focus:border-amber-400 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                        <button
                            type="button"
                            data-testid="nb3-directive-font-apply"
                            disabled={disabled || !sanitizeTypographyFontName(fontInput)}
                            onClick={() => handleFontApply(fontInput)}
                            className="rounded-lg bg-amber-500 px-2.5 py-1 text-xs font-semibold text-slate-950 transition-colors hover:bg-amber-400 disabled:opacity-50"
                        >
                            {t('nb3DirectiveInsert')}
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
}
