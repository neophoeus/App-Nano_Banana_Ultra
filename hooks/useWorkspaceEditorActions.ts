import { ChangeEvent, Dispatch, MutableRefObject, SetStateAction, useCallback, useRef } from 'react';
import type { PickerSheet } from '../components/WorkspacePickerSheet';
import { ASPECT_RATIOS, MODEL_CAPABILITIES } from '../constants';
import {
    EDITOR_IMAGE_MAX_DIMENSION,
    constrainImageDimensions,
    loadImageDimensions,
    prepareImageAssetFromFile,
    prepareImageAssetFromSource,
    type PreparedImageAsset,
} from '../utils/imageSaveUtils';
import { resolveCurrentStageSelectionFirstSourceOverride } from '../utils/generationSourceOverride';
import { findClosestAspectRatio } from '../utils/canvasWorkspace';
import { resolveFallbackModelSize } from '../utils/modelCapabilities';
import {
    AspectRatio,
    ContinuationLineageAction,
    EditorMode,
    GeneratedImage,
    ImageModel,
    ImageSize,
    ImageStyle,
    Nb3StudioRequestPayload,
    OutputFormat,
    ResultImagePart,
    StageAsset,
    StageErrorState,
    ThinkingLevel,
} from '../types';

export type EditorContextSnapshot = {
    prompt: string;
    objectImages: string[];
    characterImages: string[];
    ratio: AspectRatio;
    size: ImageSize;
    batchSize: number;
    model: ImageModel;
    style: ImageStyle;
    outputFormat: OutputFormat;
    temperature: number;
    thinkingLevel: ThinkingLevel;
    includeThoughts: boolean;
    googleSearch: boolean;
    imageSearch: boolean;
    editorInitialRatio?: AspectRatio;
    editorInitialSize?: ImageSize;
    editorPreparedSource?: Pick<PreparedImageAsset, 'width' | 'height' | 'wasResized'>;
    sourceHistoryId?: string | null;
    sourceLineageAction?: ContinuationLineageAction | null;
    nb3InteractionId?: string | null;
};

type GenerationSourceOverride = {
    sourceHistoryId: string | null;
    sourceLineageAction?: ContinuationLineageAction | null;
};

type UseWorkspaceEditorActionsArgs = {
    history: GeneratedImage[];
    branchOriginIdByTurnId: Record<string, string>;
    workspaceSessionSourceHistoryId: string | null;
    workspaceSessionSourceLineageAction?: ContinuationLineageAction | null;
    objectImages: string[];
    characterImages: string[];
    aspectRatio: AspectRatio;
    imageSize: ImageSize;
    batchSize: number;
    imageModel: ImageModel;
    imageStyle: ImageStyle;
    outputFormat: OutputFormat;
    temperature: number;
    thinkingLevel: ThinkingLevel;
    includeThoughts: boolean;
    googleSearch: boolean;
    imageSearch: boolean;
    capability: {
        maxObjects: number;
        maxCharacters: number;
    };
    currentStageAsset: StageAsset | null | undefined;
    editorContextSnapshot: EditorContextSnapshot | null;
    hasSketch: boolean;
    uploadInputRef: MutableRefObject<HTMLInputElement | null>;
    setObjectImages: Dispatch<SetStateAction<string[]>>;
    setCharacterImages: Dispatch<SetStateAction<string[]>>;
    setIsEditing: Dispatch<SetStateAction<boolean>>;
    setEditingImageSource: Dispatch<SetStateAction<string | null>>;
    setEditorContextSnapshot: Dispatch<SetStateAction<EditorContextSnapshot | null>>;
    setEditorPrompt: Dispatch<SetStateAction<string>>;
    setAspectRatio: Dispatch<SetStateAction<AspectRatio>>;
    setImageSize: Dispatch<SetStateAction<ImageSize>>;
    setActivePickerSheet: Dispatch<SetStateAction<PickerSheet>>;
    setError: Dispatch<SetStateAction<StageErrorState | null>>;
    setIsSketchPadOpen: Dispatch<SetStateAction<boolean>>;
    setShowSketchReplaceConfirm: Dispatch<SetStateAction<boolean>>;
    setEditorMode: Dispatch<SetStateAction<EditorMode>>;
    setEditorRetouchLockedRatio: Dispatch<SetStateAction<AspectRatio | null>>;
    restoreEditorComposerState: (snapshot: EditorContextSnapshot) => void;
    getActiveImageUrl: () => string;
    addWorkspaceAsset: (args: {
        role: 'object' | 'character' | 'stage-source';
        origin: 'upload' | 'sketch' | 'generated' | 'history' | 'editor';
        url: string;
        maxAssets?: number;
        isSketch?: boolean;
        preferFront?: boolean;
        aspectRatio?: AspectRatio;
        sourceHistoryId?: string;
        lineageAction?: 'root' | 'continue' | 'branch' | 'editor-follow-up' | 'reopen';
    }) => void;
    removeAssetAtRoleIndex: (role: 'object' | 'character', index: number) => void;
    showNotification: (message: string, type?: 'info' | 'error') => void;
    addLog: (message: string) => void;
    t: (key: string) => string;
    primePendingProvenanceContinuation: (
        sourceHistoryId: string | null,
        options?: { useExplicitSource?: boolean },
    ) => void;
    performGeneration: (
        prompt: string,
        aspectRatio: AspectRatio | undefined,
        imageSize: ImageSize,
        style: ImageStyle,
        model: ImageModel,
        editingInput?: string,
        batchSizeOverride?: number,
        customSize?: ImageSize,
        mode?: string,
        objectImageInputs?: string[],
        characterImageInputs?: string[],
        sourceOverride?: GenerationSourceOverride | null,
        sourceImageInput?: string,
        extraStyleImages?: string[],
        extraVideoInput?: string,
        extraVideoMimeType?: string,
        nb3StudioRequest?: Nb3StudioRequestPayload,
    ) => Promise<GeneratedImage[] | void> | GeneratedImage[] | void;
    queueBatchJobFromEditor: (submission: {
        prompt: string;
        editingInput: string;
        sourceImageInput?: string;
        batchSize: number;
        imageSize: ImageSize;
        aspectRatio: AspectRatio;
        objectImageInputs?: string[];
        characterImageInputs?: string[];
        generationMode?: string;
        sourceOverride?: GenerationSourceOverride | null;
    }) => Promise<void>;
};

export function useWorkspaceEditorActions({
    history,
    branchOriginIdByTurnId,
    workspaceSessionSourceHistoryId,
    workspaceSessionSourceLineageAction,
    objectImages,
    characterImages,
    aspectRatio,
    imageSize,
    batchSize,
    imageModel,
    imageStyle,
    outputFormat,
    temperature,
    thinkingLevel,
    includeThoughts,
    googleSearch,
    imageSearch,
    capability,
    currentStageAsset,
    editorContextSnapshot,
    hasSketch,
    uploadInputRef,
    setObjectImages,
    setCharacterImages,
    setIsEditing,
    setEditingImageSource,
    setEditorContextSnapshot,
    setEditorPrompt,
    setAspectRatio,
    setImageSize,
    setActivePickerSheet,
    setError,
    setIsSketchPadOpen,
    setShowSketchReplaceConfirm,
    setEditorMode,
    setEditorRetouchLockedRatio,
    restoreEditorComposerState,
    getActiveImageUrl,
    addWorkspaceAsset,
    removeAssetAtRoleIndex,
    showNotification,
    addLog,
    t,
    primePendingProvenanceContinuation,
    performGeneration,
    queueBatchJobFromEditor,
}: UseWorkspaceEditorActionsArgs) {
    const editorSessionTokenRef = useRef(0);
    const resolveEditorSourceOverride = useCallback(
        (entrySource: 'stage' | 'upload'): GenerationSourceOverride => {
            if (entrySource === 'upload') {
                return {
                    sourceHistoryId: null,
                    sourceLineageAction: null,
                };
            }

            return resolveCurrentStageSelectionFirstSourceOverride({
                sourceHistoryId: currentStageAsset?.sourceHistoryId ?? null,
                currentStageLineageAction: currentStageAsset?.lineageAction,
                history,
                branchOriginIdByTurnId,
                workspaceSessionSourceHistoryId,
                workspaceSessionSourceLineageAction,
            });
        },
        [
            branchOriginIdByTurnId,
            currentStageAsset?.lineageAction,
            currentStageAsset?.sourceHistoryId,
            history,
            workspaceSessionSourceHistoryId,
            workspaceSessionSourceLineageAction,
        ],
    );

    const closeEditor = useCallback(
        (options?: { discardSharedContext?: boolean }) => {
            editorSessionTokenRef.current += 1;
            const shouldRestoreSharedContext = options?.discardSharedContext ?? true;

            if (shouldRestoreSharedContext && editorContextSnapshot) {
                restoreEditorComposerState(editorContextSnapshot);
                setObjectImages(editorContextSnapshot.objectImages);
                setCharacterImages(editorContextSnapshot.characterImages);
            }

            setIsEditing(false);
            setEditingImageSource(null);
        },
        [
            editorContextSnapshot,
            restoreEditorComposerState,
            setCharacterImages,
            setEditingImageSource,
            setIsEditing,
            setObjectImages,
        ],
    );

    const openEditorWithSource = useCallback(
        async (
            nextImageSource: string,
            options?: {
                preparedAsset?: PreparedImageAsset;
                entrySource?: 'stage' | 'upload';
            },
        ) => {
            editorSessionTokenRef.current += 1;
            let editorInitialRatio = aspectRatio;
            let editorInitialSize = imageSize;
            const entrySource = options?.entrySource ?? 'stage';
            let resolvedImageSource = nextImageSource;
            let preparedSource: Pick<PreparedImageAsset, 'width' | 'height' | 'wasResized'> | undefined;

            setActivePickerSheet(null);
            setError(null);
            setIsEditing(true);
            setEditingImageSource(null);

            try {
                const effectiveImageSource = nextImageSource;
                resolvedImageSource = effectiveImageSource;
                const providedPreparedAsset = options?.preparedAsset;
                if (providedPreparedAsset) {
                    resolvedImageSource = providedPreparedAsset.dataUrl;
                    preparedSource = {
                        width: providedPreparedAsset.width,
                        height: providedPreparedAsset.height,
                        wasResized: providedPreparedAsset.wasResized,
                    };
                } else {
                    const measuredDimensions = await loadImageDimensions(effectiveImageSource);
                    const constrainedDimensions = constrainImageDimensions(
                        measuredDimensions.width,
                        measuredDimensions.height,
                        EDITOR_IMAGE_MAX_DIMENSION,
                    );
                    preparedSource = {
                        width: constrainedDimensions.width,
                        height: constrainedDimensions.height,
                        wasResized: constrainedDimensions.wasResized,
                    };

                    if (constrainedDimensions.wasResized) {
                        const preparedAsset = await prepareImageAssetFromSource(
                            effectiveImageSource,
                            EDITOR_IMAGE_MAX_DIMENSION,
                        );
                        resolvedImageSource = preparedAsset.dataUrl;
                        preparedSource = {
                            width: preparedAsset.width,
                            height: preparedAsset.height,
                            wasResized: preparedAsset.wasResized,
                        };
                    }
                }

                if (preparedSource.width > 0 && preparedSource.height > 0) {
                    editorInitialRatio = findClosestAspectRatio(
                        preparedSource.width,
                        preparedSource.height,
                        ASPECT_RATIOS,
                    );
                }

                // Preserve user-selected imageSize from homepage if supported by the model
                const modelCap = MODEL_CAPABILITIES[imageModel];
                const isSizeSupported =
                    !modelCap || modelCap.supportedSizes.length === 0 || modelCap.supportedSizes.includes(imageSize);

                editorInitialSize = isSizeSupported ? imageSize : resolveFallbackModelSize(modelCap, imageSize);
            } catch (error) {
                console.error('Failed to resolve editor entry settings.', error);
            }

            if (preparedSource?.wasResized) {
                addLog(t('msgImageResized'));
                showNotification(t('msgImageResized'), 'info');
            } else if (entrySource === 'upload') {
                addLog(t('logImageUploaded'));
            }

            const sourceOverride = resolveEditorSourceOverride(entrySource);

            setEditorContextSnapshot({
                prompt: '',
                objectImages: [...objectImages],
                characterImages: [...characterImages],
                ratio: aspectRatio,
                size: imageSize,
                batchSize,
                model: imageModel,
                style: imageStyle,
                outputFormat,
                temperature,
                thinkingLevel,
                includeThoughts,
                googleSearch,
                imageSearch,
                editorInitialRatio,
                editorInitialSize,
                editorPreparedSource: preparedSource,
                sourceHistoryId: sourceOverride.sourceHistoryId,
                sourceLineageAction: sourceOverride.sourceLineageAction,
                nb3InteractionId: null,
            });
            setEditorMode('inpaint');
            setEditorRetouchLockedRatio(editorInitialRatio);
            setAspectRatio(editorInitialRatio);
            setImageSize(editorInitialSize);
            setEditorPrompt('');
            setEditingImageSource(resolvedImageSource);
        },
        [
            addLog,
            aspectRatio,
            batchSize,
            characterImages,
            googleSearch,
            imageModel,
            imageSize,
            imageSearch,
            imageStyle,
            includeThoughts,
            outputFormat,
            objectImages,
            resolveEditorSourceOverride,
            setAspectRatio,
            setActivePickerSheet,
            setEditorMode,
            setEditorPrompt,
            setEditingImageSource,
            setEditorContextSnapshot,
            setError,
            setIsEditing,
            setEditorRetouchLockedRatio,
            setImageSize,
            temperature,
            thinkingLevel,
            showNotification,
            t,
        ],
    );

    const handleAddToCharacterReference = useCallback(() => {
        const activeUrl = getActiveImageUrl();
        if (!activeUrl) {
            return;
        }

        if (characterImages.length >= capability.maxCharacters) {
            showNotification(t('errorMaxRefs').replace('{0}', capability.maxCharacters.toString()), 'error');
            return;
        }

        addWorkspaceAsset({
            role: 'character',
            origin: 'generated',
            url: activeUrl,
            maxAssets: capability.maxCharacters,
        });
        showNotification(t('notificationAddedToRef'), 'info');
    }, [addWorkspaceAsset, capability.maxCharacters, characterImages.length, getActiveImageUrl, showNotification, t]);

    const handleAddToObjectReference = useCallback(() => {
        const activeUrl = getActiveImageUrl();
        if (!activeUrl) {
            return;
        }

        if (objectImages.length >= capability.maxObjects) {
            showNotification(t('errorMaxRefs').replace('{0}', capability.maxObjects.toString()), 'error');
            return;
        }

        addWorkspaceAsset({
            role: 'object',
            origin: 'generated',
            url: activeUrl,
            maxAssets: capability.maxObjects,
        });
        showNotification(t('notificationAddedToRef'), 'info');
    }, [addWorkspaceAsset, capability.maxObjects, getActiveImageUrl, objectImages.length, showNotification, t]);

    const handleOpenSketchPad = useCallback(() => {
        if (hasSketch && objectImages.length > 0) {
            setShowSketchReplaceConfirm(true);
            return;
        }

        setActivePickerSheet(null);
        setIsSketchPadOpen(true);
    }, [hasSketch, objectImages.length, setActivePickerSheet, setIsSketchPadOpen, setShowSketchReplaceConfirm]);

    const handleSketchPadSave = useCallback(
        (base64: string, sketchAspectRatio: AspectRatio) => {
            addWorkspaceAsset({
                role: 'object',
                origin: 'sketch',
                url: base64,
                isSketch: true,
                aspectRatio: sketchAspectRatio,
                maxAssets: capability.maxObjects,
                preferFront: true,
            });
            setIsSketchPadOpen(false);
            showNotification(t('notificationAddedToRef'), 'info');
        },
        [addWorkspaceAsset, capability.maxObjects, setIsSketchPadOpen, showNotification, t],
    );

    const handleRemoveObjectReference = useCallback(
        (indexToRemove: number) => {
            removeAssetAtRoleIndex('object', indexToRemove);
        },
        [removeAssetAtRoleIndex],
    );

    const handleRemoveCharacterReference = useCallback(
        (indexToRemove: number) => {
            removeAssetAtRoleIndex('character', indexToRemove);
        },
        [removeAssetAtRoleIndex],
    );

    const handleUploadForEdit = useCallback(
        (event: ChangeEvent<HTMLInputElement>) => {
            const file = event.target.files?.[0];
            if (!file) {
                return;
            }

            if (!file.type.startsWith('image/')) {
                showNotification(t('errInvalidImage'), 'error');
                return;
            }

            prepareImageAssetFromFile(file)
                .then((prepared) => {
                    void openEditorWithSource(prepared.dataUrl, {
                        preparedAsset: prepared,
                        entrySource: 'upload',
                    });
                })
                .catch(() => {
                    showNotification(t('errInvalidImage'), 'error');
                });

            if (uploadInputRef.current) {
                uploadInputRef.current.value = '';
            }
        },
        [openEditorWithSource, showNotification, t, uploadInputRef],
    );

    const handleOpenEditor = useCallback(() => {
        const activeUrl = getActiveImageUrl();
        if (activeUrl) {
            void openEditorWithSource(activeUrl, { entrySource: 'stage' });
            return;
        }

        uploadInputRef.current?.click();
    }, [getActiveImageUrl, openEditorWithSource, uploadInputRef]);

    const returnToWorkspaceFromEditor = useCallback(() => {
        editorSessionTokenRef.current += 1;
        setActivePickerSheet(null);
        setIsEditing(false);
        setEditingImageSource(null);
    }, [setActivePickerSheet, setEditingImageSource, setIsEditing]);

    const handleEditorGenerate = useCallback(
        (
            editPrompt: string,
            imageBase64: string,
            editBatchSize: number,
            editSize: ImageSize,
            mode: string,
            extraObjectImages?: string[],
            extraCharacterImages?: string[],
            targetRatio?: AspectRatio,
            sourceImageInput?: string,
            nb3StudioRequest?: Nb3StudioRequestPayload,
        ) => {
            const sourceOverride = editorContextSnapshot
                ? {
                      sourceHistoryId: editorContextSnapshot.sourceHistoryId ?? null,
                      sourceLineageAction: editorContextSnapshot.sourceLineageAction ?? null,
                  }
                : undefined;
            const provenanceSourceHistoryId = sourceOverride
                ? (sourceOverride.sourceHistoryId ?? null)
                : (currentStageAsset?.sourceHistoryId ?? null);

            primePendingProvenanceContinuation(provenanceSourceHistoryId, {
                useExplicitSource: Boolean(sourceOverride),
            });
            const keepEditorOpen = nb3StudioRequest?.keepEditorOpen === true;
            if (keepEditorOpen && nb3StudioRequest !== undefined) {
                const sessionToken = editorSessionTokenRef.current;
                void (async () => {
                    try {
                        const committedItems = await Promise.resolve(
                            performGeneration(
                                editPrompt,
                                targetRatio,
                                editSize,
                                'None',
                                imageModel,
                                imageBase64,
                                editBatchSize,
                                undefined,
                                mode,
                                extraObjectImages,
                                extraCharacterImages,
                                sourceOverride,
                                sourceImageInput,
                                undefined,
                                undefined,
                                undefined,
                                nb3StudioRequest,
                            ),
                        );
                        if (editorSessionTokenRef.current !== sessionToken) {
                            return;
                        }
                        const committed = Array.isArray(committedItems)
                            ? committedItems.find((item) => item && item.status === 'success')
                            : undefined;
                        if (committed) {
                            const primaryImagePart = committed.resultParts?.find(
                                (part): part is ResultImagePart =>
                                    part.kind === 'output-image' && Boolean(part.imageUrl),
                            );
                            const nextSourceUrl = primaryImagePart?.imageUrl || committed.url;
                            const nextInteractionId =
                                typeof committed.sessionHints?.nb3InteractionId === 'string' &&
                                committed.sessionHints.nb3InteractionId.trim()
                                    ? committed.sessionHints.nb3InteractionId.trim()
                                    : null;
                            const rawActualOutput = committed.metadata?.actualOutput;
                            const actualOutput =
                                rawActualOutput && typeof rawActualOutput === 'object'
                                    ? (rawActualOutput as { width?: unknown; height?: unknown })
                                    : null;
                            const nextPreparedSource =
                                actualOutput &&
                                typeof actualOutput.width === 'number' &&
                                actualOutput.width > 0 &&
                                typeof actualOutput.height === 'number' &&
                                actualOutput.height > 0
                                    ? {
                                          width: actualOutput.width,
                                          height: actualOutput.height,
                                          wasResized: false,
                                      }
                                    : undefined;

                            if (nextSourceUrl) {
                                setEditingImageSource(nextSourceUrl);
                            }
                            setEditorContextSnapshot((prev) =>
                                prev
                                    ? {
                                          ...prev,
                                          sourceHistoryId: committed.id,
                                          nb3InteractionId: nextInteractionId,
                                          ...(nextPreparedSource ? { editorPreparedSource: nextPreparedSource } : {}),
                                      }
                                    : prev,
                            );
                        }
                    } catch (err) {
                        console.error('Failed to continue studio edit session:', err);
                    }
                })();
                return;
            }

            returnToWorkspaceFromEditor();
            if (nb3StudioRequest !== undefined) {
                performGeneration(
                    editPrompt,
                    targetRatio,
                    editSize,
                    'None',
                    imageModel,
                    imageBase64,
                    editBatchSize,
                    undefined,
                    mode,
                    extraObjectImages,
                    extraCharacterImages,
                    sourceOverride,
                    sourceImageInput,
                    undefined,
                    undefined,
                    undefined,
                    nb3StudioRequest,
                );
            } else {
                performGeneration(
                    editPrompt,
                    targetRatio,
                    editSize,
                    'None',
                    imageModel,
                    imageBase64,
                    editBatchSize,
                    undefined,
                    mode,
                    extraObjectImages,
                    extraCharacterImages,
                    sourceOverride,
                    sourceImageInput,
                );
            }
        },
        [
            editorContextSnapshot,
            currentStageAsset?.sourceHistoryId,
            imageModel,
            performGeneration,
            primePendingProvenanceContinuation,
            returnToWorkspaceFromEditor,
            setEditingImageSource,
            setEditorContextSnapshot,
        ],
    );

    const handleEditorQueueBatch = useCallback(
        async (
            editPrompt: string,
            imageBase64: string,
            editBatchSize: number,
            editSize: ImageSize,
            mode: string,
            extraObjectImages?: string[],
            extraCharacterImages?: string[],
            targetRatio?: AspectRatio,
            sourceImageInput?: string,
        ) => {
            const sourceOverride = editorContextSnapshot
                ? {
                      sourceHistoryId: editorContextSnapshot.sourceHistoryId ?? null,
                      sourceLineageAction: editorContextSnapshot.sourceLineageAction ?? null,
                  }
                : undefined;

            returnToWorkspaceFromEditor();
            await queueBatchJobFromEditor({
                prompt: editPrompt,
                editingInput: imageBase64,
                sourceImageInput,
                batchSize: editBatchSize,
                imageSize: editSize,
                aspectRatio: targetRatio || aspectRatio,
                objectImageInputs: extraObjectImages,
                characterImageInputs: extraCharacterImages,
                generationMode: 'Editor Edit',
                sourceOverride,
            });
        },
        [aspectRatio, editorContextSnapshot, queueBatchJobFromEditor, returnToWorkspaceFromEditor],
    );

    const handleSketchReplaceCancel = useCallback(() => {
        setShowSketchReplaceConfirm(false);
    }, [setShowSketchReplaceConfirm]);

    const handleSketchReplaceConfirm = useCallback(() => {
        setShowSketchReplaceConfirm(false);
        setIsSketchPadOpen(true);
    }, [setIsSketchPadOpen, setShowSketchReplaceConfirm]);

    const handleCloseSketchPad = useCallback(() => {
        setIsSketchPadOpen(false);
    }, [setIsSketchPadOpen]);

    return {
        closeEditor,
        handleAddToCharacterReference,
        handleAddToObjectReference,
        handleOpenSketchPad,
        handleSketchPadSave,
        handleRemoveObjectReference,
        handleRemoveCharacterReference,
        handleUploadForEdit,
        handleOpenEditor,
        handleEditorGenerate,
        handleEditorQueueBatch,
        handleSketchReplaceCancel,
        handleSketchReplaceConfirm,
        handleCloseSketchPad,
    };
}
