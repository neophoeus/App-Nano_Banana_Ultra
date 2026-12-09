import React from 'react';
import { IMAGE_SIZES } from '../constants';
import { ImageSize } from '../types';

import { Language, getTranslation } from '../utils/translations';

interface SizeSelectorProps {
    selectedSize: ImageSize;
    onSelect: (size: ImageSize) => void;
    label?: string;
    disabled?: boolean;
    supportedSizes?: ImageSize[];
    nativeSizes?: ImageSize[];
    currentLanguage?: Language;
}

const SizeSelector: React.FC<SizeSelectorProps> = ({
    selectedSize,
    onSelect,
    label,
    disabled,
    supportedSizes,
    nativeSizes,
    currentLanguage = 'en' as Language,
}) => {
    const t = (key: string) => getTranslation(currentLanguage, key);
    const hasNative2k = Boolean(nativeSizes?.includes('2K') && (!supportedSizes || supportedSizes.includes('2K')));
    const show8kAdvisory = selectedSize === '8K' && (!supportedSizes || supportedSizes.includes('8K'));

    return (
        <div className="flex flex-col gap-2 h-full">
            <label className="text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wider flex items-center gap-1.5">
                {label || t('resolution')}
            </label>
            <div
                className={`flex bg-gray-100 dark:bg-gray-900/50 p-1 rounded-xl border border-gray-200 dark:border-gray-800 gap-1 mt-auto transition-opacity ${disabled ? 'opacity-50 pointer-events-none grayscale' : ''}`}
            >
                {IMAGE_SIZES.map((size) => {
                    const isSupported = !supportedSizes || supportedSizes.includes(size);
                    const isDisabled = disabled || !isSupported;
                    const isNative = Boolean(isSupported && nativeSizes?.includes(size));

                    return (
                        <button
                            key={size}
                            onClick={() => onSelect(size)}
                            disabled={isDisabled}
                            className={`
                flex-1 py-1.5 text-xs font-bold rounded-lg transition-all flex items-center justify-center gap-1 relative overflow-hidden group
                ${
                    selectedSize === size
                        ? 'bg-white dark:bg-gray-800 text-amber-600 dark:text-amber-400 shadow-md dark:shadow-lg border border-gray-200 dark:border-amber-500/50 shadow-black/5 dark:shadow-amber-500/10'
                        : 'text-gray-500 hover:text-gray-800 dark:hover:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-800/50'
                }
                ${!isSupported ? 'opacity-30 grayscale cursor-not-allowed' : ''}
              `}
                            title={!isSupported ? t('unsupportedModel') : isNative ? `${size} · ${t('sizeNativeTooltip')}` : size}
                        >
                            {size === '8K' && (
                                <svg
                                    className={`w-3.5 h-3.5 transition-colors ${selectedSize === size ? 'text-amber-500' : 'text-gray-400 dark:text-gray-500 group-hover:text-gray-600 dark:group-hover:text-gray-400'}`}
                                    viewBox="0 0 24 24"
                                    fill="currentColor"
                                >
                                    <path d="M12 2l2.09 6.26L20.5 10l-6.41 1.74L12 18l-2.09-6.26L3.5 10l6.41-1.74L12 2zm6.5 13l1.05 2.45L22 18.5l-2.45 1.05L18.5 22l-1.05-2.45L15 18.5l2.45-1.05L18.5 15z" />
                                </svg>
                            )}
                            {size === '4K' && (
                                <svg
                                    className={`w-3 h-3 transition-colors ${selectedSize === size ? 'text-amber-500' : 'text-gray-400 dark:text-gray-600 group-hover:text-gray-600 dark:group-hover:text-gray-400'}`}
                                    viewBox="0 0 20 20"
                                    fill="currentColor"
                                >
                                    <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" />
                                </svg>
                            )}
                            {size === '2K' && (
                                <div
                                    className={`w-2 h-2 rounded-sm transition-colors ${selectedSize === size ? 'bg-amber-500' : 'bg-gray-400 dark:bg-gray-600 group-hover:bg-gray-500'}`}
                                ></div>
                            )}
                            {size === '1K' && (
                                <div
                                    className={`w-1.5 h-1.5 rounded-full transition-colors ${selectedSize === size ? 'bg-amber-500' : 'bg-gray-400 dark:bg-gray-600 group-hover:bg-gray-500'}`}
                                ></div>
                            )}

                            <span>{size}</span>

                            {size === '2K' && isNative && (
                                <span
                                    data-testid="size-selector-native-badge-2k"
                                    className="rounded bg-amber-100 px-1 py-0.5 text-[9px] font-extrabold leading-none text-amber-700 dark:bg-amber-500/20 dark:text-amber-300"
                                >
                                    {t('sizeNativeBadge')}
                                </span>
                            )}

                            {/* Pattern for active state */}
                            {selectedSize === size && (
                                <div className="absolute top-0 right-0 p-0.5">
                                    <div className="w-1 h-1 bg-amber-500 rounded-full animate-pulse shadow-[0_0_5px_rgba(245,158,11,1)]"></div>
                                </div>
                            )}
                        </button>
                    );
                })}
            </div>
            {hasNative2k && (
                <p
                    data-testid="size-selector-native-2k-hint"
                    className="text-[11px] leading-relaxed text-amber-700/90 dark:text-amber-300/90"
                >
                    {t('sizeNative2kHint')}
                </p>
            )}
            {show8kAdvisory && (
                <div
                    data-testid="size-selector-8k-advisory"
                    role="note"
                    className="rounded-xl border border-amber-200/80 bg-amber-50/80 px-3 py-2 text-[11px] leading-relaxed text-amber-800 dark:border-amber-500/30 dark:bg-amber-950/30 dark:text-amber-200"
                >
                    {t('size8kAdvisory')}
                </div>
            )}
        </div>
    );
};

export default SizeSelector;
