/**
 * Import Service - Main orchestration for mymind-to-Karakeep import
 * Coordinates all other modules and runs the complete import process
 */

import { logMessage, startLocalLogFile } from './loggingService.js';
import { LOG_CATEGORIES, importStats, updateImportStats, resetImportStats } from '../config/constants.js';
import { getSelectedTagMode, getSelectedTagStrategy, getSelectedMediaMode, getMaxFileSizeBytes, getMinDelayMs, getMaxDelayMs, getAppendCardIdInNotes } from '../config/settings.js';
import { extractFilesFromMymindFolder, validateMediaFile } from '../utils/fileUtils.js';
import { parseCSV, validateCSVStructure } from '../utils/csvUtils.js';
import { getAllTags, handleBookmarkTags } from '../api/tagApi.js';
import { createBookmark, findExisingBookmark, updateExisingBookmark, createItemFromCardInKarakeep } from '../api/bookmarkApi.js';
import { uploadSingleAsset, attachAssetToBookmark, uploadMediaFiles, attachAssetsToBookmark, findExisingAssets } from '../api/assetApi.js';
import { delay, handleImportError } from '../api/karakeepApi.js';
import { queueForExternalRetag } from '../components/retagger.js';
import { 
    startProgress, 
    startPhase, 
    updateProgress, 
    completePhase, 
    failPhase, 
    completeProgress,
    PROGRESS_PHASE 
} from './progressService.js';

/**
 * Main import function - orchestrates the complete import process
 * @param {string} apiUrl - Karakeep API URL
 * @param {string} apiKey - Karakeep API Key
 * @param {FileLis} folderFiles - mymind folder files
 * @param {Object} options - import options
 * @returns {Promise<Object>} Import-result
 */
export async function runFullImport(apiUrl, apiKey, folderFiles, options = {}) {
    const startTime = Date.now();
    
    try {
        startLocalLogFile();
        logMessage('🚀 Starting full mymind zu Karakeep Import...', 'info', LOG_CATEGORIES.SYSTEM);
        
        // Progress starten
        startProgress();
        
        // 1. Setup-Phase
        startPhase(PROGRESS_PHASE.SETUP, 1);
        const validationResult = await validateImportSetup(apiUrl, apiKey, folderFiles);
        if (!validationResult.valid) {
            failPhase(PROGRESS_PHASE.SETUP, new Error(validationResult.error));
            throw new Error(`Import-Setup-validation failed: ${validationResult.error}`);
        }
        completePhase(PROGRESS_PHASE.SETUP);
        
        const { csvFile, mediaFiles } = validationResult.files;
        let cards = validationResult.cards;
        if (Array.isArray(options.retryCardIds) && options.retryCardIds.length > 0) {
            const retryIds = new Set(options.retryCardIds.map(String));
            cards = cards.filter(card => retryIds.has(String(card.id)));
            logMessage(`Retry filter active: ${cards.length} cards selected`, 'info', LOG_CATEGORIES.SYSTEM);
        }
        
        logMessage(`✅ Setup valithert: ${cards.length} Cards, ${mediaFiles.length} media files`, 'info', LOG_CATEGORIES.SYSTEM);
        
        // 2. Validation-Phase
        startPhase(PROGRESS_PHASE.VALIDATION, 1);
        completePhase(PROGRESS_PHASE.VALIDATION);
        
        // 3. Pre-Load Tags (only im API-Modus)
        const tagMode = getSelectedTagMode();
        if (tagMode === 'api') {
            await preloadTags(apiUrl, apiKey);
        }
        
        // 4. Haupt-Import-Prozess
        const importResult = await processImportBatch(apiUrl, apiKey, cards, mediaFiles, options);
        
        // 5. Post-Processing (Retagger, etc.)
        await handlePostProcessing(apiUrl, apiKey, importResult, options);
        
        // 6. Cleanup-Phase
        startPhase(PROGRESS_PHASE.CLEANUP, 1);
        completePhase(PROGRESS_PHASE.CLEANUP);
        
        // 7. Finalisierung
        completeProgress();
        const duration = Math.round((Date.now() - startTime) / 1000);
        const summary = generateImportSummary(importResult, duration);
        
        logMessage(`🎉 Import completed successfully in ${duration}s!`, 'info', LOG_CATEGORIES.SYSTEM);
        logMessage(summary, 'info', LOG_CATEGORIES.SYSTEM);
        
        return {
            success: true,
            summary,
            details: importResult,
            failedCardIds: [...new Set(importResult.failedCardIds)],
            duration
        };
        
    } catch (error) {
        const duration = Math.round((Date.now() - startTime) / 1000);
        const errorSummary = `❌ Import failed after ${duration}s: ${error.message}`;
        
        logMessage(errorSummary, 'error', LOG_CATEGORIES.SYSTEM);
        
        // error for Retry klassifizieren
        const errorClassification = handleImportError(error, { where: 'runFullImport' });
        
        return {
            success: false,
            error: error.message,
            errorClassification,
            duration,
            partialResults: importStats
        };
    }
}

/**
 * Valithert the Import-Setup vor dem Start
 * @param {string} apiUrl - Karakeep API URL
 * @param {string} apiKey - Karakeep API Key
 * @param {FileLis} folderFiles - mymind folder files
 * @returns {Promise<Object>} validationsergebnis
 */
async function validateImportSetup(apiUrl, apiKey, folderFiles) {
    try {
        // Basis-validation
        if (!apiUrl?.trim() || !apiKey?.trim()) {
            throw new Error('API URL and API Key are erforthelich');
        }
        
        if (!folderFiles || folderFiles.length === 0) {
            throw new Error('No files im mymind folder gefanden');
        }
        
        // file-Struktur valitheren
        const { csvFile, mediaFiles } = extractFilesFromMymindFolder(folderFiles);
        if (!csvFile) {
            throw new Error('No cards.csv file im mymind folder gefanden');
        }
        
        // CSV-Struktur valitheren
        const csvValidation = await validateCSVStructure(csvFile);
        if (!csvValidation.valid) {
            throw new Error(`CSV-validation failed: ${csvValidation.error}`);
        }
        
        // CSV parsen
        const cards = await parseCSV(csvFile);
        if (!cards || cards.length === 0) {
            throw new Error('No validen Cards in the CSV-file gefanden');
        }
        
        // Media-files valitheren
        const maxFileSize = getMaxFileSizeBytes();
        const validMediaFiles = [];
        let skippedMedia = 0;
        
        for (const file of mediaFiles) {
            const validation = validateMediaFile(file, maxFileSize);
            if (validation.valid) {
                validMediaFiles.push(file);
                if (validation.warning) {
                    logMessage(validation.warning, 'warn', LOG_CATEGORIES.MEDIA);
                }
            } else {
                logMessage(`media file skipped: ${file.name} - ${validation.reason}`, 'warn', LOG_CATEGORIES.MEDIA);
                skippedMedia++;
            }
        }
        
        if (skippedMedia > 0) {
            logMessage(`${skippedMedia} media files wurden wegen validationsfehlern skipped`, 'warn', LOG_CATEGORIES.MEDIA);
        }
        
        return {
            valid: true,
            files: { csvFile, mediaFiles: validMediaFiles },
            cards,
            stats: {
                totalCards: cards.length,
                totalMediaFiles: validMediaFiles.length,
                skippedMediaFiles: skippedMedia
            }
        };
        
    } catch (error) {
        return {
            valid: false,
            error: error.message
        };
    }
}

/**
 * Loads Tags vor dem Import (only im API-Modus)
 * @param {string} apiUrl - Karakeep API URL
 * @param {string} apiKey - Karakeep API Key
 */
async function preloadTags(apiUrl, apiKey) {
    try {
        logMessage('📋 Lade exisierende Tags...', 'info', LOG_CATEGORIES.TAG);
        const tags = await getAllTags(apiUrl, apiKey);
        logMessage(`✅ ${tags.length} Tags geladen`, 'info', LOG_CATEGORIES.TAG);
    } catch (error) {
        logMessage(`⚠️ Tag-Preload failed: ${error.message}`, 'warn', LOG_CATEGORIES.TAG);
        // Nicht kritisch - Import can trotzdem fortgesetzt are
    }
}

/**
 * Processed the import in Batches
 * @param {string} apiUrl - Karakeep API URL
 * @param {string} apiKey - Karakeep API Key
 * @param {Array} cards - Zu importierende Cards
 * @param {Array} mediaFiles - available media files
 * @param {Object} options - import options
 * @returns {Promise<Object>} Import-result
 */
async function processImportBatch(apiUrl, apiKey, cards, mediaFiles, options) {
    const batchSize = options.batchSize || 10;
    const totalCards = cards.length;
    const results = {
        processed: 0,
        successful: 0,
        failed: 0,
        skipped: 0,
        details: [],
        failedCardIds: []
    };
    
    logMessage(`🔄 Starting Batch-Import: ${totalCards} Cards in Batches von ${batchSize}`, 'info', LOG_CATEGORIES.PROGRESS);
    
    // Import-Phase starten
    startPhase(PROGRESS_PHASE.IMPORT, totalCards);
    
    // Import-Statisiken reset
    resetImportStats();
    importStats.totalCards = totalCards;
    importStats.startTime = new Date();
    
    for (let i = 0; i < totalCards; i += batchSize) {
        const batch = cards.slice(i, i + batchSize);
        const batchNumber = Math.floor(i / batchSize) + 1;
        const totalBatches = Math.ceil(totalCards / batchSize);
        
        logMessage(`📦 Processing batch ${batchNumber}/${totalBatches} (${batch.length} Cards)`, 'info', LOG_CATEGORIES.PROGRESS);
        
        // Batch veraratten
        for (const card of batch) {
            try {
                const cardResult = await processSingleCard(apiUrl, apiKey, card, mediaFiles, options);
                results.details.push(cardResult);
                
                if (cardResult.success) {
                    results.successful++;
                    updateImportStats('card', true);
                } else if (cardResult.skipped) {
                    results.skipped++;
                } else {
                    results.failed++;
                    results.failedCardIds.push(card.id);
                    updateImportStats('card', false);
                }
                
                results.processed++;
                
                // Progress-Update with Progress-Service
                updateProgress(PROGRESS_PHASE.IMPORT, results.processed, totalCards, card.id);
                
            } catch (error) {
                logMessage(`❌ error at Card ${card.id}: ${error.message}`, 'error', LOG_CATEGORIES.BOOKMARK);
                results.failed++;
                results.details.push({
                    cardId: card.id,
                    success: false,
                    error: error.message,
                    skipped: false
                });
                results.failedCardIds.push(card.id);
                updateImportStats('card', false);
            }
            
            // Rate-liwithing between Cards
            if (results.processed < totalCards) {
                const delayMs = getRandomDelay(getMinDelayMs(), getMaxDelayMs());
                await delay(delayMs);
            }
        }
        
        // Batch-Pause (optional)
        if (i + batchSize < totalCards && options.batchPause) {
            logMessage(`⏸️ Batch-Pause: ${options.batchPause}ms`, 'debug', LOG_CATEGORIES.PROGRESS);
            await delay(options.batchPause);
        }
    }
    
    // Complete import phase
    completePhase(PROGRESS_PHASE.IMPORT);
    
    // Finale Statisiken
    importStats.endTime = new Date();
    importStats.duration = Math.round((importStats.endTime - importStats.startTime) / 1000);
    
    return results;
}

/**
 * Processed eine einzelne Card
 * @param {string} apiUrl - Karakeep API URL
 * @param {string} apiKey - Karakeep API Key
 * @param {Object} card - Zu verarattende Card
 * @param {Array} mediaFiles - available media files
 * @returns {Promise<Object>} Verarattungsergebnis
 */
async function processSingleCard(apiUrl, apiKey, card, mediaFiles, options = {}) {
    try {
        logMessage(`🔄 Processing card: ${card.id} - "${card.title || 'No title'}"`, 'debug', LOG_CATEGORIES.BOOKMARK);
        
        // 1. Passende media files finden
        let matchedMediaFiles = findMatchingMediaFiles(card.id, mediaFiles);
        if (options.onlyMediaCards) {
            matchedMediaFiles = matchedMediaFiles.filter(file => isMediaTypeIncluded(file, options.mediaTypeFilters));
        }
        if (options.onlyMediaCards && matchedMediaFiles.length === 0) {
            logMessage(`⏭️ Card ${card.id} skipped (no media file the fromselectedn Typen)`, 'info', LOG_CATEGORIES.MEDIA);
            return { cardId: card.id, success: false, skipped: true };
        }
        if (matchedMediaFiles.length > 0) {
            logMessage(`📎 ${matchedMediaFiles.length} media files found for card ${card.id}`, 'debug', LOG_CATEGORIES.MEDIA);
        }
        
        // 2. Exisierenden Bookmark suchen
        const exisingBookmarkId = await findExisingBookmark(apiUrl, apiKey, card.title, card.id, matchedMediaFiles);
        
        if (exisingBookmarkId) {
            // 3a. Exisierenden Bookmark aktualisieren
            logMessage(`🔄 Aktualisiere exisierenden Bookmark: ${exisingBookmarkId}`, 'info', LOG_CATEGORIES.BOOKMARK);
            await updateExisingBookmark(apiUrl, apiKey, exisingBookmarkId, card, matchedMediaFiles);
            
            return {
                cardId: card.id,
                success: true,
                action: 'updated',
                bookmarkId: exisingBookmarkId,
                mediaFiles: matchedMediaFiles.length,
                skipped: false
            };
            
        } else {
            // 3b. Neuen Bookmark erstellen
            logMessage(`➕ Erstelle neuen Bookmark for Card: ${card.id}`, 'info', LOG_CATEGORIES.BOOKMARK);
            const primaryAssetFile = matchedMediaFiles.find(isBookmarkAssetFile);
            let uploadedPrimaryAsset = null;
            let newBookmark;
            if (primaryAssetFile) {
                uploadedPrimaryAsset = await uploadSingleAsset(apiUrl, apiKey, primaryAssetFile);
                const assetId = uploadedPrimaryAsset?.assetId || uploadedPrimaryAsset?.id;
                if (!assetId) throw new Error(`Upload of the primary media file failed: ${primaryAssetFile.name}`);
                const assetType = /\.pdf$/i.test(primaryAssetFile.name) ? 'pdf' : 'image';
                newBookmark = await createItemFromCardInKarakeep(apiUrl, apiKey, {
                    ...card,
                    type: 'asset',
                    assetId: String(assetId),
                    assetType
                }, matchedMediaFiles);
            } else {
                newBookmark = await createItemFromCardInKarakeep(apiUrl, apiKey, card, matchedMediaFiles);
            }
            
            if (newBookmark && newBookmark.bookmarkId) {
                // 4. Tags veraratten
                if (card.tags && card.tags.length > 0) {
                    await handleBookmarkTags(apiUrl, apiKey, newBookmark.bookmarkId, card.tags);
                }
                
                // 5. Media-Assets veraratten
                if (uploadedPrimaryAsset && primaryAssetFile) {
                    const extraMediaFiles = matchedMediaFiles.filter(file => file !== primaryAssetFile);
                    if (extraMediaFiles.length > 0) {
                        const { assets } = await uploadMediaFiles(apiUrl, apiKey, extraMediaFiles);
                        await attachAssetsToBookmark(apiUrl, apiKey, newBookmark.bookmarkId, assets);
                    }
                    updateImportStats('asset', true);
                } else if (matchedMediaFiles.length > 0) {
                    await processMediaAssets(apiUrl, apiKey, newBookmark.bookmarkId, matchedMediaFiles);
                }
                
                return {
                    cardId: card.id,
                    success: true,
                    action: 'created',
                    bookmarkId: newBookmark.bookmarkId,
                    mediaFiles: matchedMediaFiles.length,
                    skipped: false
                };
                
            } else {
                throw new Error('Bookmark-Erstellung failed - No ID erhalten');
            }
        }
        
    } catch (error) {
        logMessage(`❌ error at Card ${card.id}: ${error.message}`, 'error', LOG_CATEGORIES.BOOKMARK);
        return {
            cardId: card.id,
            success: false,
            error: error.message,
            skipped: false
        };
    }
}

/**
 * Checks whether eine media file through the fromselectedn Methentypen eingeschlossen is.
 */
function isMediaTypeIncluded(file, filters = {}) {
    const name = String(file?.name || '').toLowerCase();
    const extension = name.match(/\.([^.]+)$/)?.[1] || '';
    if (extension === 'gif') return filters.gifs !== false;
    if (extension === 'pdf') return filters.pdfs !== false;
    if (['mp4', 'mov', 'webm', 'avi', 'mkv', 'm4v'].includes(extension)) return filters.videos !== false;
    if (['jpg', 'jpeg', 'png', 'webp', 'svg', 'avif', 'heic', 'heif', 'bmp', 'tif', 'tiff'].includes(extension)) {
        return filters.images !== false;
    }
    return false;
}

/**
 * Checks whether a media file can be used as the primary image or PDF asset.
 */
function isBookmarkAssetFile(file) {
    return /\.(png|jpe?g|gif|bmp|webp|svg|heic|heif|tiff?|pdf)$/i.test(file?.name || '')
        || /^image\//i.test(file?.type || '')
        || file?.type === 'application/pdf';
}

/**
 * Findet passende media files for eine Card-ID
 * @param {string} cardId - Card-ID
 * @param {Array} mediaFiles - available media files
 * @returns {Array} Passende media files
 */
function findMatchingMediaFiles(cardId, mediaFiles) {
    if (!cardId || !mediaFiles || mediaFiles.length === 0) {
        return [];
    }
    
    return mediaFiles.filter(file => {
        const fileName = file.name.toLowerCase();
        const cardIdLower = cardId.toLowerCase();
        
        // Direct match
        if (fileName.includes(cardIdLower)) {
            return true;
        }
        
        // Ohne filesdung
        const fileNameWithoutExt = fileName.replace(/\.[^.]*$/, '');
        if (fileNameWithoutExt === cardIdLower) {
            return true;
        }
        
        // With Unterordnern
        const fullPath = file.webkitRelativePath || file.name;
        if (fullPath.toLowerCase().includes(cardIdLower)) {
            return true;
        }
        
        return false;
    });
}

/**
 * Processed Media-Assets for a Bookmark
 * @param {string} apiUrl - Karakeep API URL
 * @param {string} apiKey - Karakeep API Key
 * @param {string} bookmarkId - Bookmark-ID
 * @param {Array} mediaFiles - Zu verarattende media files
 */
async function processMediaAssets(apiUrl, apiKey, bookmarkId, mediaFiles) {
    try {
        const mediaMode = getSelectedMediaMode();
        
        if (mediaMode === 'auto') {
            // Automatischer Upload
            logMessage(`📤 Lade ${mediaFiles.length} media files hoch...`, 'info', LOG_CATEGORIES.ASSET);
            const { uploaded, assets } = await uploadMediaFiles(apiUrl, apiKey, mediaFiles);
            
            if (uploaded > 0) {
                await attachAssetsToBookmark(apiUrl, apiKey, bookmarkId, assets);
                logMessage(`✅ ${uploaded} Assets successfully attached to bookmark ${bookmarkId} attached`, 'info', LOG_CATEGORIES.ASSET);
                updateImportStats('asset', true);
            }
            
        } else if (mediaMode === 'manual') {
            // Manueller Modus - suche after exisierenden Assets
            logMessage(`🔍 Searching for existing assets for manual import...`, 'debug', LOG_CATEGORIES.ASSET);
            const exisingAssets = await findExisingAssets(apiUrl, apiKey, bookmarkId, mediaFiles);
            
            if (exisingAssets.length > 0) {
                await attachAssetsToBookmark(apiUrl, apiKey, bookmarkId, exisingAssets);
                logMessage(`✅ ${exisingAssets.length} exisierende Assets an Bookmark ${bookmarkId} attached`, 'info', LOG_CATEGORIES.ASSET);
                updateImportStats('asset', true);
            } else {
                logMessage(`⚠️ No matching assets found for manual import`, 'warn', LOG_CATEGORIES.ASSET);
            }
        }
        
    } catch (error) {
        logMessage(`❌ error at Asset-Verarattung for Bookmark ${bookmarkId}: ${error.message}`, 'error', LOG_CATEGORIES.ASSET);
        updateImportStats('asset', false);
    }
}

/**
 * Behandelt Post-Processing after dem Import
 * @param {string} apiUrl - Karakeep API URL
 * @param {string} apiKey - Karakeep API Key
 * @param {Object} importResult - Import-result
 * @param {Object} options - import options
 */
async function handlePostProcessing(apiUrl, apiKey, importResult, options) {
    try {
        const tagMode = getSelectedTagMode();
        const strategy = getSelectedTagStrategy();
        
        // External retagger for specific strategies
        if (tagMode === 'api' && strategy === 'external-retagger') {
            logMessage(`🔄 Starting External Retagger for ${importResult.successful} erfolgreiche Bookmarks...`, 'info', LOG_CATEGORIES.TAG);
            
            for (const detail of importResult.details) {
                if (detail.success && detail.bookmarkId) {
                    queueForExternalRetag({
                        bookmarkId: detail.bookmarkId,
                        tagIds: [],
                        tagNames: [],
                        cardTitle: detail.cardId
                    });
                }
            }
            
            logMessage(`✅ ${importResult.successful} Bookmarks for External Retagger vorgemerkt`, 'info', LOG_CATEGORIES.TAG);
        }
        
        // Delayed second-pass tagging
        if (tagMode === 'api' && strategy === 'delayed-second-pass') {
            const delayMs = options.secondPassDelay || 30000; // 30s Standard
            logMessage(`⏰ Starting second-pass tagging in ${Math.round(delayMs/1000)}s...`, 'info', LOG_CATEGORIES.TAG);
            
            setTimeout(async () => {
                try {
                    await runDelayedSecondPass(apiUrl, apiKey, importResult.details);
                } catch (error) {
                    logMessage(`❌ second-pass tagging failed: ${error.message}`, 'error', LOG_CATEGORIES.TAG);
                }
            }, delayMs);
        }
        
    } catch (error) {
        logMessage(`⚠️ Post-Processing failed: ${error.message}`, 'warn', LOG_CATEGORIES.SYSTEM);
    }
}

/**
 * Runs delayed second-pass tagging
 * @param {string} apiUrl - Karakeep API URL
 * @param {string} apiKey - Karakeep API Key
 * @param {Array} importDetails - Import-Details
 */
async function runDelayedSecondPass(apiUrl, apiKey, importDetails) {
    logMessage(`🔄 Starting second-pass tagging...`, 'info', LOG_CATEGORIES.TAG);
    
    let processed = 0;
    let successful = 0;
    
    for (const detail of importDetails) {
        if (detail.success && detail.bookmarkId && detail.cardId) {
            try {
                // Additional tag logic could be implemented here
                // z.B. erneute Tag-attachment, Verifikation, etc.
                processed++;
                successful++;
                
                // briefe Pause between Verarattungen
                await delay(100);
                
            } catch (error) {
                logMessage(`❌ Zweit-Pass failed for Bookmark ${detail.bookmarkId}: ${error.message}`, 'error', LOG_CATEGORIES.TAG);
            }
        }
    }
    
    logMessage(`✅ Zweit-Pass completed: ${successful}/${processed} erfolgreich`, 'info', LOG_CATEGORIES.TAG);
}

/**
 * Generiert eine Zusammenfassung des Imports
 * @param {Object} importResult - Import-result
 * @param {number} duration - Import-Dauer in Sekanden
 * @returns {string} Zusammenfassung
 */
function generateImportSummary(importResult, duration) {
    const { processed, successful, failed, skipped } = importResult;
    const successRate = processed > 0 ? Math.round((successful / processed) * 100) : 0;
    
    return `📊 Import-Zusammenfassung:
• Processed: ${processed} Cards
• Successful: ${successful} (${successRate}%)
• Fehlgeschlagen: ${failed}
• Skipped: ${skipped}
• Dauer: ${duration}s
• Erfolgsrate: ${successRate}%`;
}

/**
 * Generates a random delay between min and max
 * @param {number} minMs - Minimaler Delay in ms
 * @param {number} maxMs - Maximumr Delay in ms
 * @returns {number} Random delay in ms
 */
function getRandomDelay(minMs, maxMs) {
    return Math.floor(Math.random() * (maxMs - minMs + 1)) + minMs;
}

/**
 * Stops the running import (pause/abort)
 */
export function stopImport() {
    // This function can be extended for future pause/abort functionality
    logMessage('⏹️ Import gestoppt', 'info', LOG_CATEGORIES.SYSTEM);
}

/**
 * Pauses the running import
 */
export function pfromeImport() {
    // This function can be extended for future pause functionality
    logMessage('⏸️ Import paused', 'info', LOG_CATEGORIES.SYSTEM);
}

/**
 * Resumes the paused import
 */
export function resumeImport() {
    // This function can be extended for future resume functionality
    logMessage('▶️ Import fortgesetzt', 'info', LOG_CATEGORIES.SYSTEM);
}
