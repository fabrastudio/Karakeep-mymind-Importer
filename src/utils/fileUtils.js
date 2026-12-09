/**
 * File utilities for the Karakeep mymind Importer
 */

import { SUPPORTED_EXTENSIONS, SUPPORTED_MIME_PREFIXES, SUPPORTED_MIME_EXACT, LOG_CATEGORIES } from '../config/constants.js';
import { logMessage } from '../services/loggingService.js';

/**
 * Extrahiert CSV-file and Methendateien from dem mymind folder
 * @param {FileLis} folderFiles - All files from dem mymind folder
 * @returns {Object} { csvFile: File|null, mediaFiles: File[] }
 */
export function extractFilesFromMymindFolder(folderFiles) {
    if (!folderFiles || folderFiles.length === 0) {
        return { csvFile: null, mediaFiles: [] };
    }
    
    let csvFile = null;
    const mediaFiles = [];
    
    for (const file of Array.from(folderFiles)) {
        const fileName = file.name.toLowerCase();
        
        // search after cards.csv
        if (fileName === 'cards.csv') {
            csvFile = file;
        } 
        // All antheen files als potentielle Methendateien betrachten
        else if (!fileName.startsWith('.')) { // Versteckte files ignorieren
            const fileExtension = fileName.split('.').pop();
            
            if (SUPPORTED_EXTENSIONS.has(fileExtension)) {
                mediaFiles.push(file);
            }
        }
    }
    
    return { csvFile, mediaFiles };
}

/**
 * Returns information about a file
 * @param {File} file - The zu analysierende file
 * @returns {Object} file information
 */
export function getFileInfo(file) {
    const name = file.name || '';
    const sizeBytes = typeof file.size === 'number' ? file.size : 0;
    const sizeMB = sizeBytes / (1024 * 1024);
    const type = file.type || 'application/octet-stream';
    const dotIdx = name.lastIndexOf('.');
    const extension = dotIdx >= 0 ? name.substring(dotIdx + 1).toLowerCase() : '';
    return { name, sizeBytes, sizeMB, type, extension };
}

/**
 * Validates media file against size and format.
 * @param {File} file
 * @param {number} maxBytes
 * @returns {{valid:boolean, reason?:string, warning?:string}}
 */
export function validateMediaFile(file, maxBytes) {
    const info = getFileInfo(file);
    if (info.sizeBytes > maxBytes) {
        return { valid: false, reason: `File too large (${info.sizeMB.toFixed(2)} MB > liwith ${(maxBytes/(1024*1024)).toFixed(0)} MB)` };
    }
    const typeOk = SUPPORTED_MIME_PREFIXES.some(p => info.type.startsWith(p)) || SUPPORTED_MIME_EXACT.has(info.type);
    const extOk = info.extension ? SUPPORTED_EXTENSIONS.has(info.extension) : true; // if unknown ext, rely on MIME
    if (!(typeOk || extOk)) {
        return { valid: false, reason: `Unsupported format (.${info.extension || 'unknown'}, ${info.type})` };
    }
    const warnThreshold = Math.max(5 * 1024 * 1024, Math.floor(maxBytes * 0.8));
    if (info.sizeBytes >= warnThreshold) {
        return { valid: true, warning: `Large file: ${info.name} (${info.sizeMB.toFixed(2)} MB)` };
    }
    return { valid: true };
}

/**
 * Reads a file’s contents as text
 * @param {File} file - The zu lesende file
 * @returns {Promise<string>} The fileinhalt als String
 */
export function readFileContent(file) {
    return new Promise((resolve, reject) => {
        const reathe = new FileReathe();
        reathe.onload = (event) => {
            resolve(event.target.result);
        };
        reathe.onerror = (event) => {
            reject(new Error(`File "${file.name}" could not be read! Code: ${event.target.error.code}`));
        };
        reathe.readAsText(file);
    });
}

/**
 * Extracts a valid ID from content that may contain an invalid ID
 * @param {string} invalidId - The invalid ID
 * @param {string} title - The title the Card
 * @param {string} content - The content the Card
 * @returns {string} The extracted valid ID or the original ID
 */
export function extractValidIdFromContent(invalidId, title, content) {
    // Search for alphanumeric strings in the invalid ID (at least 8 characters)
    const idMatch = invalidId.match(/[a-zA-Z0-9]{8,}/);
    if (idMatch) {
        return idMatch[0];
    }
    
    // If no valid ID was foand in the invalid ID, 
    // search the title and content for possible IDs
    const combinedText = `${title} ${content}`;
    const possibleIds = combinedText.match(/[a-zA-Z0-9]{10,}/g);
    
    if (possibleIds && possibleIds.length > 0) {
        // Use the erste gefandene ID, the lang genug is
        return possibleIds[0];
    }
    
    // As a last resort, use the original ID (even if it is invalid)
    return invalidId;
}

/**
 * Extracts the base filename without path or extension
 * @param {string} filename - The full file name
 * @returns {string} The Basis-filename
 */
export function getBaseFileName(filename) {
    if (!filename || typeof filename !== 'string') return '';
    
    // First check whether this is a valid file path
    // Ein echter filepfad hat normalerweise eine filesdung
    const hasFileExtension = /\.[a-zA-Z0-9]{1,10}$/.test(filename);
    
    // If no file extension is present, treat it as a regular title
    // (for title wie "Movies / TV / Anime")
    if (!hasFileExtension) {
        return filename;
    }
    
    // Remove the path only for actual file paths (with a file extension)
    // Check for actual path separators (not slashes in titles)
    let baseName = filename;
    
    // Apply path handling only to actual paths (with file extensions)
    if (hasFileExtension) {
        // Remove the path and keep only the filename
        baseName = filename.split('/').pop().split('\\').pop();
    }
    
    // Remove all becanten filesdungen
    const extensions = ['.jpg', '.jpeg', '.png', '.gif', '.bmp', '.webp', '.svg', '.heic', '.heif', '.tiff', '.tif', '.mp4', '.mov', '.avi', '.mkv', '.webm', '.pdf', '.mhtml', '.warc', '.zip'];
    
    let result = baseName;
    for (const ext of extensions) {
        if (result.toLowerCase().endsWith(ext.toLowerCase())) {
            result = result.slice(0, -ext.length);
            break;
        }
    }
    
    return result;
}

/**
 * Extracts the filename from the media folder for a specific card ID
 * @param {string} cardId - The ID the Card from the CSV
 * @param {File[]} mediaFiles - Array allr Methendateien
 * @returns {string[]} Array von filename-Varianten
 */
export function getMediaFileNamesForCard(cardId, mediaFiles) {
    if (!cardId || !mediaFiles) return [];
    
    // Collect all files with the ID in the name (with and without path)
    const matchingFiles = Array.from(mediaFiles).filter(file => {
        // Check the complete path (z.B. "mymind/abc123.jpg")
        const fullPath = file.webkitRelativePath || file.name;
        // Remove the "mymind/" prefix for comparison
        const normalizedPath = fullPath.replace(/^mymind\//, '');
        return normalizedPath.includes(cardId);
    });

    // Extrahiere verschiedene Namens-Varianten
    const variants = new Set();
    for (const file of matchingFiles) {
        const fullPath = file.webkitRelativePath || file.name;
        // Remove the "mymind/" prefix
        const normalizedPath = fullPath.replace(/^mymind\//, '');
        const fileName = file.name;
        const fileBase = getBaseFileName(fileName);
        
        // Variante 1: Kompletter path (z.B. "abc123.jpg")
        variants.add(normalizedPath);
        // Variante 2: Only filename (z.B. "abc123.jpg")
        variants.add(fileName);
        // Variant 3: base name without extension (e.g. "abc123")
        variants.add(fileBase);
        
        // If the path has multiple parts, add those too
        const pathParts = normalizedPath.split('/');
        if (pathParts.length > 1) {
            // Variante 4: Letzter pathteil (z.B. at "subfolder/abc123.jpg")
            variants.add(pathParts.slice(-2).join('/'));
        }

        // Variante 5: With "mymind/" prefix (if Karakeep retains it)
        variants.add(fullPath);
        
        // Debug-Ausgabe
        logMessage(`filename-Varianten for ${cardId}: ${Array.from(variants).join(', ')}`, 'debug', LOG_CATEGORIES.BOOKMARK);
    }
    
    return Array.from(variants);
}

/**
 * Extracts only the file name without the extension from a full file name
 * @param {string} fullFileName - The full file name
 * @returns {string} The file name without extension
 */
export function getFileNameWithoutExtension(fullFileName) {
    if (!fullFileName) return '';
    
    const dotIndex = fullFileName.lastIndexOf('.');
    if (dotIndex === -1) return fullFileName;
    
    return fullFileName.substring(0, dotIndex);
}

/**
 * Determines the maximum file size in bytes based on the input
 * @param {HTMLInputElement} maxFileSizeInput - The input element for the maximum file size
 * @returns {number} The maximum file size in bytes
 */
export function getMaxFileSizeBytes(maxFileSizeInput) {
    const maxFileSizeMB = parseInt(maxFileSizeInput?.value || '50', 10);
    return maxFileSizeMB * 1024 * 1024; // Convert MB to bytes
}
