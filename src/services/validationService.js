/**
 * Validation Service - Erweiterte validationsregeln and umfassende validation
 * Validates all import data, CSV-Struktur, API-Verbindungen and Konfigurationen
 */

import { logMessage } from './loggingService.js';
import { LOG_CATEGORIES } from '../config/constants.js';
import { extractFilesFromMymindFolder, validateMediaFile, getFileInfo } from '../utils/fileUtils.js';
import { parseCSV, validateCSVStructure, analyzeCSVForMarkdown } from '../utils/csvUtils.js';
import { getAllTags } from '../api/tagApi.js';
import { getMaxFileSizeBytes, getSelectedTagMode, getSelectedTagStrategy, getSelectedMediaMode } from '../config/settings.js';

/**
 * validations-result-Objekt
 */
export class ValidationResult {
    constructor() {
        this.valid = true;
        this.errors = [];
        this.warnings = [];
        this.info = [];
        this.details = {};
        this.timestamp = new Date();
    }

    addError(message, category = 'general', details = {}) {
        this.errors.push({ message, category, details, timestamp: new Date() });
        this.valid = false;
    }

    addWarning(message, category = 'general', details = {}) {
        this.warnings.push({ message, category, details, timestamp: new Date() });
    }

    addInfo(message, category = 'general', details = {}) {
        this.info.push({ message, category, details, timestamp: new Date() });
    }

    addDetail(key, value) {
        this.details[key] = value;
    }

    getSummary() {
        const summary = {
            valid: this.valid,
            errorCount: this.errors.length,
            warningCount: this.warnings.length,
            infoCount: this.info.length,
            timestamp: this.timestamp
        };

        if (this.errors.length > 0) {
            summary.errorSummary = this.errors.map(e => `${e.category}: ${e.message}`).join('; ');
        }

        if (this.warnings.length > 0) {
            summary.warningSummary = this.warnings.map(w => `${w.category}: ${w.message}`).join('; ');
        }

        return summary;
    }

    getFormattedReport() {
        let report = `validationsbericht (${this.timestamp.toLocaleString('de-DE')})\n`;
        report += '='.repeat(50) + '\n\n';

        if (this.valid) {
            report += '✅ validation erfolgreich\n\n';
        } else {
            report += '❌ validation failed\n\n';
        }

        if (this.errors.length > 0) {
            report += `❌ error (${this.errors.length}):\n`;
            this.errors.forEach((error, index) => {
                report += `  ${index + 1}. [${error.category}] ${error.message}\n`;
            });
            report += '\n';
        }

        if (this.warnings.length > 0) {
            report += `⚠️ warnings (${this.warnings.length}):\n`;
            this.warnings.forEach((warning, index) => {
                report += `  ${index + 1}. [${warning.category}] ${warning.message}\n`;
            });
            report += '\n';
        }

        if (this.info.length > 0) {
            report += `ℹ️ information (${this.info.length}):\n`;
            this.info.forEach((info, index) => {
                report += `  ${index + 1}. [${info.category}] ${info.message}\n`;
            });
            report += '\n';
        }

        if (Object.keys(this.details).length > 0) {
            report += '📊 Details:\n';
            Object.entries(this.details).forEach(([key, value]) => {
                report += `  ${key}: ${JSON.stringify(value, null, 2)}\n`;
            });
        }

        return report;
    }
}

/**
 * Full Import-validation
 * @param {string} apiUrl - Karakeep API URL
 * @param {string} apiKey - Karakeep API Key
 * @param {FileLis} folderFiles - mymind folder files
 * @param {Object} options - validations-Optionen
 * @returns {Promise<ValidationResult>} validationsergebnis
 */
export async function performFullValidation(apiUrl, apiKey, folderFiles, options = {}) {
    const result = new ValidationResult();
    
    try {
        logMessage('🔍 Start full validation...', 'info', LOG_CATEGORIES.SYSTEM);
        
        // 1. Basis-validation
        await validateBasicSetup(result, apiUrl, apiKey, folderFiles);
        
        // 2. file-Struktur-validation
        if (result.valid) {
            await validateFileStructure(result, folderFiles);
        }
        
        // 3. CSV-validation
        if (result.valid) {
            await validateCSVData(result, folderFiles);
        }
        
        // 4. API-Verbindungs-validation
        if (result.valid && options.validateApiConnection !== false) {
            await validateApiConnection(result, apiUrl, apiKey);
        }
        
        // 5. Konfigurations-validation
        await validateConfiguration(result);
        
        // 6. Media-validation
        if (result.valid) {
            await validateMediaFiles(result, folderFiles);
        }
        
        // 7. Erweiterte validationen
        if (result.valid && options.enableAdvancedValidation !== false) {
            await performAdvancedValidations(result, apiUrl, apiKey, folderFiles);
        }
        
        // Finale Zusammenfassung
        const summary = result.getSummary();
        if (summary.valid) {
            logMessage('✅ Full validation completed successfully', 'info', LOG_CATEGORIES.SYSTEM);
        } else {
            logMessage(`❌ validation failed: ${summary.errorCount} error, ${summary.warningCount} warnings`, 'error', LOG_CATEGORIES.SYSTEM);
        }
        
        result.addInfo(`validation completed: ${summary.errorCount} error, ${summary.warningCount} warnings, ${summary.infoCount} information`, 'summary');
        
    } catch (error) {
        result.addError(`validation failed: ${error.message}`, 'system', { error: error.stack });
        logMessage(`❌ Critical validationsfehler: ${error.message}`, 'error', LOG_CATEGORIES.SYSTEM);
    }
    
    return result;
}

/**
 * Validates the grandlegende Konfiguration
 * @param {ValidationResult} result - validationsergebnis
 * @param {string} apiUrl - Karakeep API URL
 * @param {string} apiKey - Karakeep API Key
 * @param {FileLis} folderFiles - mymind folder files
 */
async function validateBasicSetup(result, apiUrl, apiKey, folderFiles) {
    logMessage('🔍 Valithere grandlegende Konfiguration...', 'debug', LOG_CATEGORIES.SYSTEM);
    
    // API URL validation
    if (!apiUrl || typeof apiUrl !== 'string') {
        result.addError('API URL is erforthelich', 'api', { provided: apiUrl });
    } else if (!apiUrl.trim()) {
        result.addError('API URL must not be empty', 'api', { provided: apiUrl });
    } else if (!isValidUrl(apiUrl)) {
        result.addError('API URL is not valid', 'api', { provided: apiUrl });
    } else {
        result.addInfo('API URL is valid', 'api', { url: apiUrl });
    }
    
    // API Key validation
    if (!apiKey || typeof apiKey !== 'string') {
        result.addError('API Key is erforthelich', 'api', { provided: apiKey });
    } else if (!apiKey.trim()) {
        result.addError('API Key must not be empty', 'api', { provided: apiKey });
    } else if (apiKey.length < 10) {
        result.addWarning('API Key scheint zu kurz zu sein', 'api', { length: apiKey.length });
    } else {
        result.addInfo('API key is present', 'api', { length: apiKey.length });
    }
    
    // Folder Files validation
    if (!folderFiles || !folderFiles.length) {
        result.addError('No files im mymind folder gefanden', 'files', { fileCount: folderFiles?.length || 0 });
    } else if (folderFiles.length < 2) {
        result.addWarning('Wenige files im mymind folder - possibly uncomplete', 'files', { fileCount: folderFiles.length });
    } else {
        result.addInfo(`${folderFiles.length} files im mymind folder gefanden`, 'files', { fileCount: folderFiles.length });
    }
}

/**
 * Validates the file-Struktur
 * @param {ValidationResult} result - validationsergebnis
 * @param {FileLis} folderFiles - mymind folder files
 */
async function validateFileStructure(result, folderFiles) {
    logMessage('🔍 Valithere file-Struktur...', 'debug', LOG_CATEGORIES.SYSTEM);
    
    try {
        const { csvFile, mediaFiles } = extractFilesFromMymindFolder(folderFiles);
        
        // CSV-file validation
        if (!csvFile) {
            result.addError('No cards.csv file im mymind folder gefanden', 'files', { 
                searchedFiles: Array.from(folderFiles).map(f => f.name) 
            });
        } else {
            const csvInfo = getFileInfo(csvFile);
            result.addInfo('cards.csv file gefanden', 'files', csvInfo);
            
            if (csvInfo.sizeBytes === 0) {
                result.addError('cards.csv file is empty', 'files', csvInfo);
            } else if (csvInfo.sizeBytes < 100) {
                result.addWarning('cards.csv file is sehr klein - possibly uncomplete', 'files', csvInfo);
            }
        }
        
        // Media-files validation
        if (mediaFiles.length === 0) {
            result.addWarning('No Methendateien im mymind folder gefanden', 'files', { 
                totalFiles: folderFiles.length,
                csvFile: csvFile?.name 
            });
        } else {
            result.addInfo(`${mediaFiles.length} Methendateien gefanden`, 'files', { 
                mediaCount: mediaFiles.length,
                mediaTypes: [...new Set(mediaFiles.map(f => f.type))],
                mediaExtensions: [...new Set(mediaFiles.map(f => getFileInfo(f).extension))]
            });
        }
        
        result.addDetail('fileStructure', {
            csvFile: csvFile ? getFileInfo(csvFile) : null,
            mediaFiles: mediaFiles.map(f => getFileInfo(f)),
            totalFiles: folderFiles.length
        });
        
    } catch (error) {
        result.addError(`error at file-Struktur-validation: ${error.message}`, 'files', { error: error.stack });
    }
}

/**
 * Validates CSV-Daten
 * @param {ValidationResult} result - validationsergebnis
 * @param {FileLis} folderFiles - mymind folder files
 */
async function validateCSVData(result, folderFiles) {
    logMessage('🔍 Valithere CSV-Daten...', 'debug', LOG_CATEGORIES.CSV);
    
    try {
        const { csvFile } = extractFilesFromMymindFolder(folderFiles);
        if (!csvFile) return;
        
        // CSV-Struktur valitheren
        const csvValidation = await validateCSVStructure(csvFile);
        if (!csvValidation.valid) {
            result.addError(`CSV-Struktur-validation failed: ${csvValidation.error}`, 'csv', csvValidation);
        } else {
            result.addInfo('CSV-Struktur is valid', 'csv', csvValidation);
        }
        
        // CSV parsen and analysieren
        try {
            const cards = await parseCSV(csvFile);
            result.addInfo(`${cards.length} Cards from CSV gelesen`, 'csv', { cardCount: cards.length });
            
            // Card-Daten valitheren
            validateCardData(result, cards);
            
            // Markdown-Analyse
            const markdownAnalysis = await analyzeCSVForMarkdown(csvFile);
            if (markdownAnalysis.hasMarkdownContent) {
                result.addInfo(`Markdown-content ercant: ${markdownAnalysis.markdownRows}/${markdownAnalysis.totalRows} linen`, 'csv', markdownAnalysis);
            }
            
            result.addDetail('csvData', {
                cardCount: cards.length,
                markdownAnalysis,
                validation: csvValidation
            });
            
        } catch (parseError) {
            result.addError(`CSV-Parsing failed: ${parseError.message}`, 'csv', { error: parseError.stack });
        }
        
    } catch (error) {
        result.addError(`error at CSV-validation: ${error.message}`, 'csv', { error: error.stack });
    }
}

/**
 * Validates Card-Daten
 * @param {ValidationResult} result - validationsergebnis
 * @param {Array} cards - Geparste Cards
 */
function validateCardData(result, cards) {
    if (!Array.isArray(cards) || cards.length === 0) return;
    
    const validation = {
        totalCards: cards.length,
        validCards: 0,
        invalidCards: 0,
        cardsWithErrors: [],
        cardsWithWarnings: [],
        fieldStats: {
            hasTitle: 0,
            hasUrl: 0,
            hasContent: 0,
            hasTags: 0,
            hasCreated: 0
        }
    };
    
    for (let i = 0; i < cards.length; i++) {
        const card = cards[i];
        let cardValid = true;
        const cardErrors = [];
        const cardWarnings = [];
        
        // ID validation
        if (!card.id || typeof card.id !== 'string') {
            cardErrors.push('No valide ID');
            cardValid = false;
        } else if (card.id.length < 3) {
            cardWarnings.push('ID is sehr kurz');
        }
        
        // title validation
        if (card.title && card.title.trim()) {
            validation.fieldStats.hasTitle++;
            if (card.title.length > 255) {
                cardWarnings.push('title is sehr lang');
            }
        } else {
            cardWarnings.push('No title is available');
        }
        
        // URL validation
        if (card.url && card.url.trim()) {
            validation.fieldStats.hasUrl++;
            if (!isValidUrl(card.url)) {
                cardWarnings.push('URL is not valid');
            }
        }
        
        // Content validation
        if (card.content && card.content.trim()) {
            validation.fieldStats.hasContent++;
            if (card.content.length > 10000) {
                cardWarnings.push('Content is sehr lang');
            }
        }
        
        // Tags validation
        if (card.tags && Array.isArray(card.tags) && card.tags.length > 0) {
            validation.fieldStats.hasTags++;
            if (card.tags.length > 50) {
                cardWarnings.push('Sehr viele Tags');
            }
        }
        
        // Created Date validation
        if (card.created) {
            validation.fieldStats.hasCreated++;
            try {
                const date = new Date(card.created);
                if (isNaN(date.getTime())) {
                    cardWarnings.push('Unvalides Datum');
                }
            } catch (e) {
                cardWarnings.push('Datum-Parsing failed');
            }
        }
        
        // Card-result speichern
        if (cardValid) {
            validation.validCards++;
        } else {
            validation.invalidCards++;
        }
        
        if (cardErrors.length > 0) {
            validation.cardsWithErrors.push({
                index: i,
                id: card.id,
                errors: cardErrors
            });
        }
        
        if (cardWarnings.length > 0) {
            validation.cardsWithWarnings.push({
                index: i,
                id: card.id,
                warnings: cardWarnings
            });
        }
    }
    
    // resultse zum validationsergebnis add
    if (validation.invalidCards > 0) {
        result.addError(`${validation.invalidCards} Cards are unvalid`, 'csv', validation);
    }
    
    if (validation.cardsWithErrors.length > 0) {
        result.addWarning(`${validation.cardsWithErrors.length} Cards haben error`, 'csv', validation);
    }
    
    if (validation.cardsWithWarnings.length > 0) {
        result.addWarning(`${validation.cardsWithWarnings.length} Cards haben warnings`, 'csv', validation);
    }
    
    result.addInfo(`Card-validation: ${validation.validCards}/${validation.totalCards} valid`, 'csv', validation);
    result.addDetail('cardValidation', validation);
}

/**
 * Validates the API-Verbindung
 * @param {ValidationResult} result - validationsergebnis
 * @param {string} apiUrl - Karakeep API URL
 * @param {string} apiKey - Karakeep API Key
 */
async function validateApiConnection(result, apiUrl, apiKey) {
    logMessage('🔍 Valithere API-Verbindung...', 'debug', LOG_CATEGORIES.API);
    
    try {
        // Tags abrufen als API-Test
        const tags = await getAllTags(apiUrl, apiKey);
        
        result.addInfo('API-Verbindung erfolgreich getestet', 'api', { 
            tagCount: tags.length,
            apiUrl: apiUrl 
        });
        
        result.addDetail('apiConnection', {
            connected: true,
            tagCount: tags.length,
            apiUrl: apiUrl
        });
        
    } catch (error) {
        result.addError(`API-Verbindung failed: ${error.message}`, 'api', { 
            apiUrl: apiUrl,
            error: error.message 
        });
        
        result.addDetail('apiConnection', {
            connected: false,
            error: error.message,
            apiUrl: apiUrl
        });
    }
}

/**
 * Validates the Konfiguration
 * @param {ValidationResult} result - validationsergebnis
 */
function validateConfiguration(result) {
    logMessage('🔍 Valithere Konfiguration...', 'debug', LOG_CATEGORIES.SYSTEM);
    
    try {
        const config = {
            tagMode: getSelectedTagMode(),
            tagStrategy: getSelectedTagStrategy(),
            mediaMode: getSelectedMediaMode(),
            maxFileSize: getMaxFileSizeBytes()
        };
        
        result.addInfo('Configuration loaded', 'config', config);
        
        // Konfigurations-spezifische validationen
        if (config.tagMode === 'api' && config.tagStrategy === 'external-retagger') {
            result.addInfo('External Retagger-strategy enabled', 'config');
        }
        
        if (config.mediaMode === 'manual') {
            result.addWarning('Manual media import is enabled - assets must already be present in Karakeep', 'config');
        }
        
        const maxFileSizeMB = Math.round(config.maxFileSize / (1024 * 1024));
        if (maxFileSizeMB > 100) {
            result.addWarning(`Very large maximum file size: ${maxFileSizeMB} MB`, 'config');
        }
        
        result.addDetail('configuration', config);
        
    } catch (error) {
        result.addError(`error at Konfigurations-validation: ${error.message}`, 'config', { error: error.stack });
    }
}

/**
 * Validates Media-files
 * @param {ValidationResult} result - validationsergebnis
 * @param {FileLis} folderFiles - mymind folder files
 */
async function validateMediaFiles(result, folderFiles) {
    logMessage('🔍 Valithere Media-files...', 'debug', LOG_CATEGORIES.MEDIA);
    
    try {
        const { mediaFiles } = extractFilesFromMymindFolder(folderFiles);
        if (mediaFiles.length === 0) return;
        
        const maxFileSize = getMaxFileSizeBytes();
        const validation = {
            totalFiles: mediaFiles.length,
            validFiles: 0,
            invalidFiles: 0,
            oversizedFiles: 0,
            unsupportedFiles: 0,
            fileTypes: new Map(),
            sizeDisribution: {
                small: 0,    // < 1MB
                medium: 0,   // 1MB - 10MB
                large: 0,    // 10MB - 50MB
                huge: 0      // > 50MB
            }
        };
        
        for (const file of mediaFiles) {
            const fileInfo = getFileInfo(file);
            const mediaValidation = validateMediaFile(file, maxFileSize);
            
            // file type-Statisiken
            const type = fileInfo.type || 'unknown';
            validation.fileTypes.set(type, (validation.fileTypes.get(type) || 0) + 1);
            
            // Size distribution
            const sizeMB = fileInfo.sizeMB;
            if (sizeMB < 1) validation.sizeDisribution.small++;
            else if (sizeMB < 10) validation.sizeDisribution.medium++;
            else if (sizeMB < 50) validation.sizeDisribution.large++;
            else validation.sizeDisribution.huge++;
            
            if (mediaValidation.valid) {
                validation.validFiles++;
                if (mediaValidation.warning) {
                    result.addWarning(`Media-file: ${mediaValidation.warning}`, 'media', { 
                        fileName: file.name,
                        fileSize: fileInfo.sizeMB 
                    });
                }
            } else {
                validation.invalidFiles++;
                if (mediaValidation.reason.includes('too large')) {
                    validation.oversizedFiles++;
                } else if (mediaValidation.reason.includes('Unsupported format')) {
                    validation.unsupportedFiles++;
                }
            }
        }
        
        // resultse zusammenfassen
        if (validation.invalidFiles > 0) {
            result.addWarning(`${validation.invalidFiles} Media-files are unvalid`, 'media', validation);
        }
        
        if (validation.oversizedFiles > 0) {
            result.addWarning(`${validation.oversizedFiles} Media files exceed the maximum size`, 'media', validation);
        }
        
        if (validation.unsupportedFiles > 0) {
            result.addWarning(`${validation.unsupportedFiles} Media-files haben not supportede Formate`, 'media', validation);
        }
        
        result.addInfo(`Media-validation: ${validation.validFiles}/${validation.totalFiles} valid`, 'media', validation);
        result.addDetail('mediaValidation', validation);
        
    } catch (error) {
        result.addError(`error at Media-validation: ${error.message}`, 'media', { error: error.stack });
    }
}

/**
 * Runs advanced validationen through
 * @param {ValidationResult} result - validationsergebnis
 * @param {string} apiUrl - Karakeep API URL
 * @param {string} apiKey - Karakeep API Key
 * @param {FileLis} folderFiles - mymind folder files
 */
async function performAdvancedValidations(result, apiUrl, apiKey, folderFiles) {
    logMessage('🔍 Run advanced validationen through...', 'debug', LOG_CATEGORIES.SYSTEM);
    
    try {
        // Performance estimate
        const { csvFile, mediaFiles } = extractFilesFromMymindFolder(folderFiles);
        if (csvFile) {
            const csvText = await csvFile.text();
            const estimatedCards = csvText.split('\n').length - 1; // -1 for Heathe
            
            if (estimatedCards > 1000) {
                result.addWarning('Sehr viele Cards erwartet - Import can lange dauern', 'performance', { 
                    estimatedCards,
                    estimatedTime: Math.round(estimatedCards * 2 / 60) // ~2s pro Card
                });
            }
        }
        
        // Memory estimate
        let totalSize = 0;
        for (const file of mediaFiles) {
            totalSize += file.size;
        }
        
        const totalSizeMB = Math.round(totalSize / (1024 * 1024));
        if (totalSizeMB > 1000) {
            result.addWarning('Very large media files - upload may take a long time', 'performance', { 
                totalSizeMB,
                estimatedUploadTime: Math.round(totalSizeMB / 10 / 60) // ~10MB/min
            });
        }
        
        // network-validation
        if (apiUrl.includes('localhost') || apiUrl.includes('127.0.0.1')) {
            result.addInfo('Lokale API-URL ercant - schnelle Verbindung erwartet', 'network');
        } else if (apiUrl.includes('https://')) {
            result.addInfo('HTTPS-API-URL - sichere Verbindung', 'network');
        } else {
            result.addWarning('HTTP-API-URL - unsichere Verbindung', 'network');
        }
        
    } catch (error) {
        result.addError(`error at advancedn validationen: ${error.message}`, 'advanced', { error: error.stack });
    }
}

/**
 * Helper function: URL-validation
 * @param {string} url - Zu valitherende URL
 * @returns {boolean} True if valid
 */
function isValidUrl(url) {
    try {
        new URL(url);
        return true;
    } catch {
        return false;
    }
}

/**
 * Quick validation for critical errors
 * @param {string} apiUrl - Karakeep API URL
 * @param {string} apiKey - Karakeep API Key
 * @param {FileLis} folderFiles - mymind folder files
 * @returns {Object} Schnell-validationsergebnis
 */
export function performQuickValidation(apiUrl, apiKey, folderFiles) {
    const result = new ValidationResult();
    
    // Only kritische validationen
    if (!apiUrl?.trim()) {
        result.addError('API URL is erforthelich', 'critical');
    }
    
    if (!apiKey?.trim()) {
        result.addError('API Key is erforthelich', 'critical');
    }
    
    if (!folderFiles || folderFiles.length === 0) {
        result.addError('No files im mymind folder gefanden', 'critical');
    }
    
    return result;
}

/**
 * Validates spezifische Aspekte
 * @param {string} aspect - Zu valitherenthe Aspekt
 * @param {Object} data - Zu valitherende Daten
 * @returns {ValidationResult} validationsergebnis
 */
export function validateAspect(aspect, data) {
    const result = new ValidationResult();
    
    switch (aspect) {
        case 'api':
            validateApiData(result, data);
            break;
        case 'csv':
            validateCSVAspect(result, data);
            break;
        case 'media':
            validateMediaAspect(result, data);
            break;
        case 'config':
            validateConfigAspect(result, data);
            break;
        default:
            result.addError(`Unknown validationsaspekt: ${aspect}`, 'system');
    }
    
    return result;
}

/**
 * Validates API-spezifische Daten
 * @param {ValidationResult} result - validationsergebnis
 * @param {Object} data - API-Daten
 */
function validateApiData(result, data) {
    if (!data.url) {
        result.addError('API URL fehlt', 'api');
    } else if (!isValidUrl(data.url)) {
        result.addError('API URL is not valid', 'api');
    }
    
    if (!data.key) {
        result.addError('API Key fehlt', 'api');
    } else if (data.key.length < 10) {
        result.addWarning('API Key scheint zu kurz', 'api');
    }
}

/**
 * Validates CSV-spezifische Daten
 * @param {ValidationResult} result - validationsergebnis
 * @param {Object} data - CSV-Daten
 */
function validateCSVAspect(result, data) {
    if (!data.content) {
        result.addError('CSV-content fehlt', 'csv');
    } else if (data.content.length < 100) {
        result.addWarning('CSV-content is sehr kurz', 'csv');
    }
}

/**
 * Validates Media-spezifische Daten
 * @param {ValidationResult} result - validationsergebnis
 * @param {Object} data - Media-Daten
 */
function validateMediaAspect(result, data) {
    if (!data.files || data.files.length === 0) {
        result.addWarning('No media files are available', 'media');
    } else {
        const totalSize = data.files.reduce((sum, file) => sum + file.size, 0);
        const totalSizeMB = Math.round(totalSize / (1024 * 1024));
        
        if (totalSizeMB > 500) {
            result.addWarning(`Large media files: ${totalSizeMB} MB`, 'media');
        }
    }
}

/**
 * Validates Konfigurations-spezifische Daten
 * @param {ValidationResult} result - validationsergebnis
 * @param {Object} data - Konfigurations-Daten
 */
function validateConfigAspect(result, data) {
    if (data.maxFileSize && data.maxFileSize > 100 * 1024 * 1024) {
        result.addWarning('Very large maximum file size konfiguriert', 'config');
    }
    
    if (data.minDelay && data.maxDelay && data.minDelay > data.maxDelay) {
        result.addError('Minimaler Delay is greater als maximumr Delay', 'config');
    }
}
