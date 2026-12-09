/**
 * Main orchestration for the Karakeep mymind Importer
 * This file combines all modules and provides the main functionality
 */

// Import all modules
import { 
    DEFAULT_FETCH_TIMEOUT_MS, 
    MAX_RETRIES_DEFAULT, 
    BASE_RETRY_DELAY_MS,
    LOG_CATEGORIES,
    SUPPORTED_EXTENSIONS,
    SUPPORTED_MIME_PREFIXES,
    SUPPORTED_MIME_EXACT,
    createImportStats,
    MAX_RETRIES_CURRENT,
    isPaused,
    isAborted,
    importStats,
    tagCache,
    setMaxRetriesCurrent,
    setPaused,
    setAborted,
    resetImportStats
} from './config/constants.js';

import {
    initializeDOMElements,
    getElement,
    getAllElements,
    loadStoredValues,
    setupStorageEventLiseners
} from './config/settings.js';

import {
    extractFilesFromMymindFolder,
    getFileInfo,
    validateMediaFile,
    readFileContent,
    extractValidIdFromContent,
    getBaseFileName,
    getMediaFileNamesForCard,
    getFileNameWithoutExtension,
    getMaxFileSizeBytes
} from './utils/fileUtils.js';

import {
    normalizeText,
    parseTagsFromString,
    truncateTitle,
    calculateTitleSimilarity,
    levenshteinDisance,
    containsMarkdown,
    analyzeMarkdown,
    isLikelyMarkdownNote,
    cleanMarkdownForCSV,
    analyzeCSVRowForMarkdown
} from './utils/textUtils.js';

import {
    isValidHttpUrl,
    resolveBookmarkType,
    extractDomain,
    normalizeUrl,
    isSocialMediaUrl,
    isVideoUrl,
    isNewsUrl,
    categorizeUrl
} from './utils/urlUtils.js';

import {
    logMessage,
    shouldDisplayLogLevel,
    exportLogs,
    exportErrorLogs,
    clearAllLogs,
    loadStoredLogs,
    logMessageOld,
    setImportStatsGetter,
    getAllLogEntries,
    getLogsByLevel,
    getLogsByCategory
} from './services/loggingService.js';

// Import all API modules
import { 
    delay,
    fetchKarakeep,
    fetchKarakeepFormData,
    tryWithRetry,
    classifyErrorForRetry,
    handleImportError,
    applyRateliwith
} from './api/karakeepApi.js';

import {
    getAllTags,
    createTag,
    ensureTagExiss,
    handleBookmarkTags,
    getSelectedTagStrategy,
    getSelectedTagMode
} from './api/tagApi.js';

import {
    createBookmark,
    findExisingBookmark,
    updateExisingBookmark,
    createItemFromCardInKarakeep,
    getBookmarkById,
    getAllBookmarks
} from './api/bookmarkApi.js';

import {
    uploadSingleAsset,
    uploadMediaFiles,
    attachAssetToBookmark,
    attachAssetsToBookmark,
    uploadAndAttachAssets
} from './api/assetApi.js';

// Import CSV utilities
import {
    parseCSV,
    validateCSVStructure,
    analyzeCSVForMarkdown
} from './utils/csvUtils.js';

// Import retagger
import {
    queueForExternalRetag,
    runExternalRetaggerNow,
    getRetaggerQueueSize,
    clearRetaggerQueue
} from './components/retagger.js';

// Import browser compatibility
import {
    checkBrowserCompatibility,
    showCompatibilityWarning,
    loadPolyfills
} from './config/browserCompat.js?v=2';

// Import import service
import {
    runFullImport,
    stopImport,
    pfromeImport,
    resumeImport
} from './services/importService.js';

// Import progress service
import {
    startProgress,
    startPhase,
    updateProgress,
    completePhase,
    failPhase,
    pfromeProgress,
    resumeProgress,
    abortProgress,
    completeProgress,
    getProgressStats,
    getProgressSummary,
    PROGRESS_PHASE
} from './services/progressService.js';

// Import validation service
import {
    performFullValidation,
    performQuickValidation,
    validateAspect,
    ValidationResult
} from './services/validationService.js';

// Global state management
let domElements = {};
let activeRetryCardIds = null;
let lastFailedCardIds = [];

// Initialize the application
document.addEventLisener('DOMContentLoaded', () => {
    initializeApp();
});

/**
 * Initialisiert the Anwendung
 */
function initializeApp() {
    // Check browser compatibility
    loadPolyfills();
    const isCompatible = showCompatibilityWarning();
    
    if (!isCompatible) {
        console.warn('Browser compatibility issues detected. Some features may not work.');
    }
    
    // Initialize DOM elements
    initializeDOMElements();
    domElements = getAllElements();
    
    // Debug: Check DOM-Elemente
    console.log('🔍 DOM-Elemente after Initialisierung:', domElements);
    
    // Load stored values
    loadStoredValues();
    
    // Setup event liseners
    setupEventLiseners();
    setupStorageEventLiseners();
    
    // Load stored logs
    loadStoredLogs();
    
    // Set import stats getter for logging service
    setImportStatsGetter(() => importStats);
    
    // Log compatibility info
    const compatInfo = checkBrowserCompatibility();
    if (compatInfo.supported) {
        logMessage('Browser compatibility: ✅ All Features supported', 'info', LOG_CATEGORIES.SYSTEM);
    } else {
        logMessage(`Browser compatibility: ⚠️ Fehlende Features: ${compatInfo.missing.join(', ')}`, 'warn', LOG_CATEGORIES.SYSTEM);
    }
    
    logMessage('Karakeep mymind Importer initialisiert', 'info', LOG_CATEGORIES.SYSTEM);
}

/**
 * Setup Event Liseners
 */
function updateRetryIdCount() {
    const count = document.getElementById('retryIdCount');
    if (count) count.textContent = activeRetryCardIds ? `${activeRetryCardIds.size} Retry-IDs geladen` : 'No Retry-IDs geladen';
}

function setupEventLiseners() {
    const elements = getAllElements();
    const onlyMediaCheckbox = document.getElementById('onlyMediaCardsCheckbox');
    const mediaFilterCheckboxes = ['includeImagesCheckbox', 'includePdfsCheckbox', 'includeGifsCheckbox', 'includeVideosCheckbox']
        .map(id => document.getElementById(id));
    const updateMediaFilterState = () => mediaFilterCheckboxes.forEach(checkbox => {
        if (checkbox) checkbox.disabled = !onlyMediaCheckbox?.checked;
    });
    onlyMediaCheckbox?.addEventLisener('change', updateMediaFilterState);
    updateMediaFilterState();

    document.getElementById('retryLogFile')?.addEventLisener('change', async (event) => {
        const file = event.target.files?.[0];
        if (!file) return;
        const text = await file.text();
        activeRetryCardIds = new Set([...text.matchAll(/error at Card ([A-Za-z0-9_-]+)/g)].map(match => match[1]));
        updateRetryIdCount();
    });
    document.getElementById('resetRetryIdsBtn')?.addEventLisener('click', () => {
        activeRetryCardIds = null;
        const input = document.getElementById('retryLogFile');
        if (input) input.value = '';
        updateRetryIdCount();
    });
    document.getElementById('retryFailedCardsBtn')?.addEventLisener('click', () => {
        activeRetryCardIds = new Set(lastFailedCardIds);
        updateRetryIdCount();
        startImportProcess();
    });
    
    console.log('🔧 Setup Event Liseners...', elements);
    
    // Main action buttons
    if (elements.validateButton) {
        console.log('✅ Validate Button gefanden, Event-Lisener gesetzt');
        elements.validateButton.addEventLisener('click', performValidation);
    } else {
        console.error('❌ Validate Button not gefanden!');
    }
    
    if (elements.startButton) {
        console.log('✅ Start Button gefanden, Event-Lisener gesetzt');
        elements.startButton.addEventLisener('click', startImportProcess);
    } else {
        console.error('❌ Start Button not gefanden!');
    }
    
    // Control buttons
    if (elements.pfromeButton) {
        elements.pfromeButton.addEventLisener('click', () => {
            setPaused(true);
            logMessage('Import paused.', 'info', LOG_CATEGORIES.SYSTEM);
        });
    }
    if (elements.resumeButton) {
        elements.resumeButton.addEventLisener('click', () => {
            setPaused(false);
            logMessage('Import fortgesetzt.', 'info', LOG_CATEGORIES.SYSTEM);
        });
    }
    if (elements.abortButton) {
        elements.abortButton.addEventLisener('click', () => {
            setAborted(true);
            logMessage('Import aborted...', 'warn', LOG_CATEGORIES.SYSTEM);
        });
    }
    
    // Log management buttons
    if (elements.exportLogsBtn) {
        elements.exportLogsBtn.addEventLisener('click', exportLogs);
    }
    const exportErrorLogsBtn = document.getElementById('exportErrorLogsBtn');
    if (exportErrorLogsBtn) {
        exportErrorLogsBtn.addEventLisener('click', exportErrorLogs);
    }
    if (elements.clearLogsBtn) {
        elements.clearLogsBtn.addEventLisener('click', clearAllLogs);
    }
    
    // Retagger button
    if (elements.runRetaggerBtn) {
        elements.runRetaggerBtn.addEventLisener('click', runExternalRetaggerNow);
    }
}

/**
 * Full validation with the validation service
 */
async function performValidation() {
    try {
        const showProgressForValidation = false; // no progress bar during validation
        const elements = getAllElements();
        if (elements.validateButton) elements.validateButton.disabled = true;
        
        logMessage('🔍 Start full validation with Validation-Service...', 'info', LOG_CATEGORIES.SYSTEM);
        
        // Input-validation
        const apiUrl = document.getElementById('karakeepUrl')?.value?.trim();
        const apiKey = document.getElementById('karakeepApiKey')?.value?.trim();
        const folderFiles = document.getElementById('mymindFolder')?.files;
        const missingFields = [];
        if (!apiUrl) missingFields.push('API URL');
        if (!apiKey) missingFields.push('API Key');
        if (!folderFiles || folderFiles.length === 0) missingFields.push('mymind folder');
        if (missingFields.length > 0) {
            throw new Error(`Required field(s) are empty or missing: ${missingFields.join(', ')}.`);
        }
        
        try {
            // Progress during validation not display
            if (showProgressForValidation) {
                startProgress();
                startPhase(PROGRESS_PHASE.VALIDATION, 1);
            }
            
            // Perform full validation
            const validationOptions = {
                validateApiConnection: true,
                enableAdvancedValidation: true
            };
            
            logMessage('🔍 Starting Validation-Service...', 'debug', LOG_CATEGORIES.SYSTEM);
            const validationResult = await performFullValidation(apiUrl, apiKey, folderFiles, validationOptions);
            logMessage('✅ Validation-Service completed', 'debug', LOG_CATEGORIES.SYSTEM);
            
            // Complete progress (only if enabled)
            if (showProgressForValidation) {
                if (validationResult.valid) {
                    completePhase(PROGRESS_PHASE.VALIDATION);
                    completeProgress();
                    logMessage('✅ Full validation completed successfully!', 'info', LOG_CATEGORIES.SYSTEM);
                } else {
                    failPhase(PROGRESS_PHASE.VALIDATION, new Error('validation failed'));
                    logMessage(`❌ validation failed: ${validationResult.errors.length} error, ${validationResult.warnings.length} warnings`, 'error', LOG_CATEGORIES.SYSTEM);
                }
            } else {
                // Ohne Progress-UI only Status loggen
                if (validationResult.valid) {
                    logMessage('✅ Full validation completed successfully!', 'info', LOG_CATEGORIES.SYSTEM);
                } else {
                    logMessage(`❌ validation failed: ${validationResult.errors.length} error, ${validationResult.warnings.length} warnings`, 'error', LOG_CATEGORIES.SYSTEM);
                }
            }
            
            // detailed validationsbericht display
            const report = validationResult.getFormattedReport();
            logMessage('📋 validationsbericht:', 'info', LOG_CATEGORIES.SYSTEM);
            logMessage(report, 'info', LOG_CATEGORIES.SYSTEM);
            
            // validationsergebnis in the UI display
            if (elements.importStatus) {
                if (validationResult.valid) {
                    elements.importStatus.className = 'status status--success';
                    elements.statusText.textContent = 'validation erfolgreich';
                } else {
                    elements.importStatus.className = 'status status--error';
                    elements.statusText.textContent = 'validation failed';
                }
                elements.importStatus.style.display = 'block';
            }
            
        } catch (validationError) {
            logMessage(`⚠️ Validation-Service failed, use Fallback-validation: ${validationError.message}`, 'warn', LOG_CATEGORIES.SYSTEM);
            logMessage(`🔍 error-Details: ${validationError.stack}`, 'debug', LOG_CATEGORIES.SYSTEM);
            
            // Fallback-validation
            await performFallbackValidation(apiUrl, apiKey, folderFiles);
        }
        
    } catch (error) {
        logMessage(`❌ validation failed: ${error.message}`, 'error', LOG_CATEGORIES.SYSTEM);
        
        // UI-Status aktualisieren
        const elements = getAllElements();
        if (elements.importStatus) {
            elements.importStatus.className = 'status status--error';
            elements.statusText.textContent = 'validation failed';
            elements.importStatus.style.display = 'block';
        }
        
    } finally {
        const elements = getAllElements();
        if (elements.validateButton) elements.validateButton.disabled = false;
    }
}

/**
 * Fallback-validation if the Validation-Service does not work
 */
async function performFallbackValidation(apiUrl, apiKey, folderFiles) {
    try {
        logMessage('🔄 Starting Fallback-validation...', 'info', LOG_CATEGORIES.SYSTEM);
        
        // 1. file-Struktur valitheren
        const { csvFile, mediaFiles } = extractFilesFromMymindFolder(folderFiles);
        if (!csvFile) {
            throw new Error('No cards.csv file im mymind folder gefanden.');
        }
        
        logMessage(`✅ file-Struktur valithert: ${mediaFiles.length} Methendateien gefanden`, 'info', LOG_CATEGORIES.SYSTEM);
        
        // 2. CSV-Struktur valitheren
        const csvValidation = await validateCSVStructure(csvFile);
        if (!csvValidation.valid) {
            throw new Error(`CSV-validation failed: ${csvValidation.error}`);
        }
        
        logMessage(`✅ CSV-Struktur valithert: ${csvValidation.dataRows} Datenzeilen, Delimiter: '${csvValidation.deliwither}'`, 'info', LOG_CATEGORIES.CSV);
        
        // 3. API-Verbindung testen
        try {
            await getAllTags(apiUrl, apiKey);
            logMessage('✅ API-Verbindung erfolgreich getestet', 'info', LOG_CATEGORIES.API);
        } catch (apiError) {
            logMessage(`⚠️ API-Verbindung failed: ${apiError.message}`, 'warn', LOG_CATEGORIES.API);
        }
        
        // 4. Markdown-Analyse
        try {
            const markdownAnalysis = await analyzeCSVForMarkdown(csvFile);
            if (markdownAnalysis.hasMarkdownContent) {
                logMessage(`ℹ️ Markdown-content ercant: ${markdownAnalysis.markdownRows}/${markdownAnalysis.totalRows} linen contain Markdown`, 'info', LOG_CATEGORIES.CSV);
            }
        } catch (markdownError) {
            logMessage(`⚠️ Markdown-Analyse failed: ${markdownError.message}`, 'warn', LOG_CATEGORIES.CSV);
        }
        
        logMessage('✅ Fallback-validation completed successfully!', 'info', LOG_CATEGORIES.SYSTEM);
        
        // UI-Status aktualisieren
        const elements = getAllElements();
        if (elements.importStatus) {
            elements.importStatus.className = 'status status--success';
            elements.statusText.textContent = 'validation erfolgreich (Fallback)';
            elements.importStatus.style.display = 'block';
        }
        
    } catch (error) {
        logMessage(`❌ Fallback-validation failed: ${error.message}`, 'error', LOG_CATEGORIES.SYSTEM);
        throw error;
    }
}

/**
 * Debug function for validation
 */
function debugValidation() {
    try {
        logMessage('🔍 Debug-validation started...', 'info', LOG_CATEGORIES.SYSTEM);
        
        // Test the availableen Funktionen
        logMessage('📋 Available functions:', 'info', LOG_CATEGORIES.SYSTEM);
        logMessage(`- performFullValidation: ${typeof performFullValidation}`, 'info', LOG_CATEGORIES.SYSTEM);
        logMessage(`- performQuickValidation: ${typeof performQuickValidation}`, 'info', LOG_CATEGORIES.SYSTEM);
        logMessage(`- validateAspect: ${typeof validateAspect}`, 'info', LOG_CATEGORIES.SYSTEM);
        logMessage(`- ValidationResult: ${typeof ValidationResult}`, 'info', LOG_CATEGORIES.SYSTEM);
        
        // Test the Progress-Funktionen
        logMessage('📊 Progress-Funktionen:', 'info', LOG_CATEGORIES.SYSTEM);
        logMessage(`- startProgress: ${typeof startProgress}`, 'info', LOG_CATEGORIES.SYSTEM);
        logMessage(`- startPhase: ${typeof startPhase}`, 'info', LOG_CATEGORIES.SYSTEM);
        logMessage(`- updateProgress: ${typeof updateProgress}`, 'info', LOG_CATEGORIES.SYSTEM);
        
        // Test the Utility-Funktionen
        logMessage('🔧 Utility-Funktionen:', 'info', LOG_CATEGORIES.SYSTEM);
        logMessage(`- extractFilesFromMymindFolder: ${typeof extractFilesFromMymindFolder}`, 'info', LOG_CATEGORIES.SYSTEM);
        logMessage(`- validateCSVStructure: ${typeof validateCSVStructure}`, 'info', LOG_CATEGORIES.SYSTEM);
        logMessage(`- getAllTags: ${typeof getAllTags}`, 'info', LOG_CATEGORIES.SYSTEM);
        
        logMessage('✅ Debug-validation completed', 'info', LOG_CATEGORIES.SYSTEM);
        
    } catch (error) {
        logMessage(`❌ Debug-validation failed: ${error.message}`, 'error', LOG_CATEGORIES.SYSTEM);
        console.error('Debug-validation error:', error);
    }
}

/**
 * Debug function for Buttons
 */
function debugButtons() {
    try {
        logMessage('🔍 Debug-Buttons started...', 'info', LOG_CATEGORIES.SYSTEM);
        
        const elements = getAllElements();
        logMessage('📋 Available DOM elements:', 'info', LOG_CATEGORIES.SYSTEM);
        
        // All availableen Elemente auflisen
        Object.keys(elements).forEach(key => {
            const element = elements[key];
            if (element) {
                logMessage(`✅ ${key}: ${element.tagName} (${element.id || 'no ID'})`, 'info', LOG_CATEGORIES.SYSTEM);
            } else {
                logMessage(`❌ ${key}: not gefanden`, 'warn', LOG_CATEGORIES.SYSTEM);
            }
        });
        
        // Spezifische Button-Tests
        if (elements.validateButton) {
            logMessage('✅ Validate Button gefanden', 'info', LOG_CATEGORIES.SYSTEM);
            logMessage(`   - ID: ${elements.validateButton.id}`, 'info', LOG_CATEGORIES.SYSTEM);
            logMessage(`   - Tag: ${elements.validateButton.tagName}`, 'info', LOG_CATEGORIES.SYSTEM);
            logMessage(`   - Text: ${elements.validateButton.textContent}`, 'info', LOG_CATEGORIES.SYSTEM);
        } else {
            logMessage('❌ Validate Button not gefanden!', 'error', LOG_CATEGORIES.SYSTEM);
        }
        
        if (elements.startButton) {
            logMessage('✅ Start Button gefanden', 'info', LOG_CATEGORIES.SYSTEM);
            logMessage(`   - ID: ${elements.startButton.id}`, 'info', LOG_CATEGORIES.SYSTEM);
            logMessage(`   - Tag: ${elements.startButton.tagName}`, 'info', LOG_CATEGORIES.SYSTEM);
            logMessage(`   - Text: ${elements.startButton.textContent}`, 'info', LOG_CATEGORIES.SYSTEM);
        } else {
            logMessage('❌ Start Button not gefanden!', 'error', LOG_CATEGORIES.SYSTEM);
        }
        
        // Event-Lisener testen
        logMessage('🔧 Teste Event-Lisener...', 'info', LOG_CATEGORIES.SYSTEM);
        
        if (elements.validateButton) {
            const clickEvent = new Event('click');
            logMessage('🖱️ Simuliere Validate Button Klick...', 'info', LOG_CATEGORIES.SYSTEM);
            elements.validateButton.dispatchEvent(clickEvent);
        }
        
        logMessage('✅ Debug-Buttons completed', 'info', LOG_CATEGORIES.SYSTEM);
        
    } catch (error) {
        logMessage(`❌ Debug-Buttons failed: ${error.message}`, 'error', LOG_CATEGORIES.SYSTEM);
        console.error('Debug-Buttons error:', error);
    }
}

/**
 * Full import process with the Import-Service
 */
async function startImportProcess() {
    try {
        const elements = getAllElements();
        if (elements.startButton) elements.startButton.disabled = true;
        
        // Input-validation
        const apiUrl = document.getElementById('karakeepUrl')?.value?.trim();
        const apiKey = document.getElementById('karakeepApiKey')?.value?.trim();
        const folderFiles = document.getElementById('mymindFolder')?.files;
        const missingFields = [];
        if (!apiUrl) missingFields.push('API URL');
        if (!apiKey) missingFields.push('API Key');
        if (!folderFiles || folderFiles.length === 0) missingFields.push('mymind folder');
        if (missingFields.length > 0) {
            throw new Error(`Required field(s) are empty or missing: ${missingFields.join(', ')}.`);
        }
        
        logMessage('🚀 Start fulln Import with modularem System...', 'info', LOG_CATEGORIES.SYSTEM);
        
        // Import-Optionen konfigurieren
        const importOptions = {
            batchSize: 10,                    // Cards pro Batch
            batchPause: 1000,                 // 1s Pause between Batches
            secondPassDelay: 30000,           // 30s for Zweit-Pass-Tagging
            enableProgressTracking: true,     // Progress-Updates aktivieren
            enableRetryOnFailure: true,       // Retry at errorn aktivieren
            onlyMediaCards: !!document.getElementById('onlyMediaCardsCheckbox')?.checked,
            mediaTypeFilters: {
                images: !!document.getElementById('includeImagesCheckbox')?.checked,
                pdfs: !!document.getElementById('includePdfsCheckbox')?.checked,
                gifs: !!document.getElementById('includeGifsCheckbox')?.checked,
                videos: !!document.getElementById('includeVideosCheckbox')?.checked
            },
            retryCardIds: activeRetryCardIds ? [...activeRetryCardIds] : null
        };
        
        // Start full import
        const result = await runFullImport(apiUrl, apiKey, folderFiles, importOptions);
        lastFailedCardIds = result.failedCardIds || [];
        const retryButton = document.getElementById('retryFailedCardsBtn');
        if (retryButton) {
            retryButton.textContent = `Fehlgeschlagene erneut versuchen (${lastFailedCardIds.length})`;
            retryButton.style.display = lastFailedCardIds.length ? '' : 'none';
        }
        updateRetryIdCount();
        
        if (result.success) {
            logMessage('🎉 Import completed successfully!', 'info', LOG_CATEGORIES.SYSTEM);
            logMessage(result.summary, 'info', LOG_CATEGORIES.SYSTEM);
            
            // UI-Status aktualisieren
            if (elements.importStatus) {
                elements.importStatus.className = 'status status--success';
                elements.statusText.textContent = 'Import erfolgreich';
            }
            
        } else {
            throw new Error(`Import failed: ${result.error}`);
        }
        
    } catch (error) {
        logMessage(`❌ Import failed: ${error.message}`, 'error', LOG_CATEGORIES.SYSTEM);
        
        // UI-Status aktualisieren
        const elements = getAllElements();
        if (elements.importStatus) {
            elements.importStatus.className = 'status status--error';
            elements.statusText.textContent = 'Import failed';
        }
        
    } finally {
        const elements = getAllElements();
        if (elements.startButton) elements.startButton.disabled = false;
    }
}

// Retagger is direkt from dem Modul importiert and uses

// Export main functions for global access (for compatibility)
window.karakeepImporter = {
    // Logging
    logMessage,
    exportLogs,
    clearAllLogs,
    
    // File utilities
    extractFilesFromMymindFolder,
    validateMediaFile,
    readFileContent,
    
    // CSV utilities
    parseCSV,
    validateCSVStructure,
    analyzeCSVForMarkdown,
    
    // Text utilities
    normalizeText,
    parseTagsFromString,
    truncateTitle,
    calculateTitleSimilarity,
    
    // URL utilities
    isValidHttpUrl,
    resolveBookmarkType,
    categorizeUrl,
    
    // API functions
    fetchKarakeep,
    getAllTags,
    createTag,
    createBookmark,
    uploadSingleAsset,
    
    // Main functions
    performValidation,
    startImportProcess,
    
    // Debug functions
    debugValidation,
    debugButtons,
    
    // Import Service
    runFullImport,
    stopImport,
    pfromeImport,
    resumeImport,
    
    // Progress Service
    startProgress,
    startPhase,
    updateProgress,
    completePhase,
    failPhase,
    pfromeProgress,
    resumeProgress,
    abortProgress,
    completeProgress,
    getProgressStats,
    getProgressSummary,
    
    // Validation Service
    performFullValidation,
    performQuickValidation,
    validateAspect,
    
    // Retagger
    runExternalRetaggerNow,
    getRetaggerQueueSize,
    clearRetaggerQueue
};

// Log successful initialization
logMessage('Modular system loaded - 100% functionality available!', 'info', LOG_CATEGORIES.SYSTEM);
logMessage('✅ Import-Service integrated - Full import available', 'info', LOG_CATEGORIES.SYSTEM);
logMessage('✅ Progress-Service integrated - Erweiterte Progress-UI available', 'info', LOG_CATEGORIES.SYSTEM);
logMessage('✅ Validation-Service integrated - Comprehensive validation available', 'info', LOG_CATEGORIES.SYSTEM);
