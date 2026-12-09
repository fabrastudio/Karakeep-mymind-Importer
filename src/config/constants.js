/**
 * Constants and configuration for the Karakeep mymind Importer
 */

// --- API Configuration ---
export const DEFAULT_FETCH_TIMEOUT_MS = 15000;
export const MAX_RETRIES_DEFAULT = 3;
export const BASE_RETRY_DELAY_MS = 500;

// --- Application Constants ---
export const MAX_KARAKEEP_TITLE_LENGTH = 255; // Keep for title truncation if needed

// --- Log Categories ---
export const LOG_CATEGORIES = {
    CSV: 'CSV',
    MEDIA: 'MEDIA',
    API: 'API',
    BOOKMARK: 'BOOKMARK',
    ASSET: 'ASSET',
    TAG: 'TAG',
    PROGRESS: 'PROGRESS',
    SYSTEM: 'SYSTEM'
};

// --- Supported File Extensions ---
export const SUPPORTED_EXTENSIONS = new Set([
    'jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'tiff', 'heic',
    'mp4', 'mov', 'avi', 'mkv', 'webm',
    'mp3', 'wav', 'flac', 'm4a', 'aac',
    'pdf', 'txt'
]);

export const SUPPORTED_MIME_PREFIXES = ['image/', 'video/', 'audio/'];
export const SUPPORTED_MIME_EXACT = new Set(['application/pdf', 'text/plain']);

// --- Global State Management ---
export const createImportStats = () => ({
    totalCards: 0,
    successfulCards: 0,
    failedCards: 0,
    totalAssets: 0,
    successfulAssets: 0,
    failedAssets: 0,
    totalTags: 0,
    createdTags: 0,
    startTime: null,
    endTime: null,
    duration: null
});

// --- Global State Variables ---
export let MAX_RETRIES_CURRENT = MAX_RETRIES_DEFAULT;
export let isPaused = false;
export let isAborted = false;
export let importStats = createImportStats();
export const tagCache = new Map();

// --- State Setters ---
export const setMaxRetriesCurrent = (value) => { MAX_RETRIES_CURRENT = value; };
export const setPaused = (value) => { isPaused = value; };
export const setAborted = (value) => { isAborted = value; };
export const resetImportStats = () => { importStats = createImportStats(); };

/**
 * Updates import statisics for Cards, Assets and Tags
 * @param {('card'|'asset'|'tag')} type - Typ the Statisik
 * @param {boolean} success - Ob the Operation erfolgreich war
 */
export function updateImportStats(type, success) {
    if (!importStats) return;
    switch (type) {
        case 'card':
            importStats.totalCards = (importStats.totalCards || 0) + 1;
            if (success) importStats.successfulCards = (importStats.successfulCards || 0) + 1;
            else importStats.failedCards = (importStats.failedCards || 0) + 1;
            break;
        case 'asset':
            importStats.totalAssets = (importStats.totalAssets || 0) + 1;
            if (success) importStats.successfulAssets = (importStats.successfulAssets || 0) + 1;
            else importStats.failedAssets = (importStats.failedAssets || 0) + 1;
            break;
        case 'tag':
            importStats.totalTags = (importStats.totalTags || 0) + 1;
            if (success) importStats.createdTags = (importStats.createdTags || 0) + 1;
            break;
        default:
            break;
    }
}
