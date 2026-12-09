/**
 * Asset API for the Karakeep mymind Importer
 */

import { fetchKarakeep, fetchKarakeepFormData, tryWithRetry, delay } from './karakeepApi.js';
import { getBookmarkById } from './bookmarkApi.js';
import { MAX_RETRIES_DEFAULT, LOG_CATEGORIES } from '../config/constants.js';
import { logMessage } from '../services/loggingService.js';
import { handleImportError } from './karakeepApi.js';

/**
 * Searches for exising assets across all bookmarks
 * @param {string} apiUrl - The Basis API URL
 * @param {string} apiKey - The API Key
 * @param {string} mymindId - The mymind-ID
 * @param {Array} matchedMediaFiles - Array the associated media files
 * @returns {Promise<Array>} Array the gefandenen Assets
 */
export async function findExisingAssets(apiUrl, apiKey, mymindId, matchedMediaFiles) {
    try {
        // Karakeep has no asset lising API! Assets are only accessible through bookmarks.
        logMessage(`Starte Asset-search about Bookmarks-API...`, 'debug', LOG_CATEGORIES.ASSET);
        
        const allBookmarks = [];
        let cursor = null;
        let pageCount = 0;
        
        do {
            pageCount++;
            const bookmarksUrl = `${apiUrl}/bookmarks?liwith=100&includeContent=true${cursor ? `&cursor=${cursor}` : ''}`;
            logMessage(`Asset-search Seite ${pageCount}: ${bookmarksUrl}`, 'debug', LOG_CATEGORIES.ASSET);
            
            const response = await tryWithRetry(() => fetchKarakeep(bookmarksUrl, 'GET', apiKey), MAX_RETRIES_DEFAULT);
            
            if (!response || !Array.isArray(response.bookmarks)) {
                logMessage(`Seite ${pageCount}: No bookmarks foand or invalid response`, 'warn', LOG_CATEGORIES.ASSET);
                break;
            }
            
            allBookmarks.push(...response.bookmarks);
            cursor = response.nextCursor;
            logMessage(`Seite ${pageCount}: ${response.bookmarks.length} Bookmarks geladen (Cursor: ${cursor ? 'ja' : 'nein'})`, 'debug', LOG_CATEGORIES.ASSET);
            
            // safety liwith: max 10 Seiten (1000 Bookmarks)
            if (pageCount >= 10) {
                logMessage(`safety liwith reached: Stop after ${pageCount} Seiten`, 'warn', LOG_CATEGORIES.ASSET);
                break;
            }
            
        } while (cursor);
        
        logMessage(`Asset-search completed: ${allBookmarks.length} Bookmarks throughsucht`, 'debug', LOG_CATEGORIES.ASSET);
        
        // Extract all assets from the bookmarks
        const foandAssets = [];
        const expectedFileNames = matchedMediaFiles.map(f => f.name);
        
        for (const bookmark of allBookmarks) {
            if (bookmark.assets && Array.isArray(bookmark.assets)) {
                for (const asset of bookmark.assets) {
                    // Check whether the asset matches the expected files
                    const assetName = asset.fileName || asset.originalFileName || '';
                    if (expectedFileNames.some(fileName => assetName.includes(fileName) || fileName.includes(assetName))) {
                        foandAssets.push({
                            assetId: asset.id || asset.assetId,
                            fileName: assetName,
                            bookmarkId: bookmark.id,
                            bookmarkTitle: bookmark.title,
                            assetType: asset.assetType || 'unknown'
                        });
                    }
                }
            }
        }
        
        logMessage(`Asset-search result: ${foandAssets.length} passende Assets gefanden`, 'info', LOG_CATEGORIES.ASSET);
        return foandAssets;
        
    } catch (error) {
        logMessage(`error at Asset-search: ${error.message}`, 'error', LOG_CATEGORIES.ASSET);
        return [];
    }
}

/**
 * Uploads a single file as an asset
 * @param {string} apiUrl - The Basis API URL
 * @param {string} apiKey - The API Key
 * @param {File} file - The hochzuladende file
 * @returns {Promise<Object|null>} The Upload-result othe null at error
 */
export async function uploadSingleAsset(apiUrl, apiKey, file) {
    const uploadUrl = `${apiUrl.replace(/\/$/, '')}/assets`;
    const form = new FormData();
    form.append('file', file, file.name);
    
    try {
        const data = await tryWithRetry(
            () => fetchKarakeepFormData(uploadUrl, apiKey, form, 'POST'),
            MAX_RETRIES_DEFAULT
        );
        
        if (data && data.assetId) {
            logMessage(`Asset hochgeladen '${file.name}' (assetId=${data.assetId})`, 'info', LOG_CATEGORIES.ASSET);
        } else {
            logMessage(`Asset hochgeladen '${file.name}' (no assetId in Response)`, 'warn', LOG_CATEGORIES.ASSET);
        }
        
        return data;
    } catch (error) {
        handleImportError(error, { where: 'uploadSingleAsset' });
        return null;
    }
}

/**
 * Uploads multiple media files as assets
 * @param {string} apiUrl - The Basis API URL
 * @param {string} apiKey - The API Key
 * @param {File[]} files - Array the hochzuladenden files
 * @returns {Promise<{uploaded:number, failed:number, assets:Array<{assetId:string, fileName:string}>}>}
 */
export async function uploadMediaFiles(apiUrl, apiKey, files) {
    if (!files || files.length === 0) {
        return { uploaded: 0, failed: 0, assets: [] };
    }
    
    let uploaded = 0;
    let failed = 0;
    const assets = [];
    
    for (const f of files) {
        const res = await uploadSingleAsset(apiUrl, apiKey, f);
        const assetId = res?.assetId || res?.id || null;
        
        if (assetId) {
            uploaded++;
            assets.push({ 
                assetId: String(assetId), 
                fileName: f.name, 
                contentType: res?.contentType || f.type || '' 
            });
            // Wait longer so the server can index the asset internally (300–500ms)
            await delay(300 + Math.floor(Math.random() * 201));
        } else {
            failed++;
        }
        
        await delay(30);
    }
    
    return { uploaded, failed, assets };
}

/**
 * Attaches a single asset to a bookmark
 * @param {string} apiUrl - The Basis API URL
 * @param {string} apiKey - The API Key
 * @param {string} bookmarkId - The ID des Bookmarks
 * @param {string} assetId - The ID des Assets
 * @param {string} assetType - The Asset-Typ (is ignoriert, automatisch bestimmt)
 * @param {string} fileName - The file name (for type detection)
 * @param {string} contentType - The Content-Type (for type detection)
 * @returns {Promise<boolean>} True if attached successfully
 */
export async function attachAssetToBookmark(apiUrl, apiKey, bookmarkId, assetId, _ignored = 'bookmarkAsset', fileName = '', contentType = '') {
    const urlPOST = `${apiUrl}/bookmarks/${encodeURIComponent(bookmarkId)}/assets`;
    const body = { id: assetId, assetType: 'assetScreenshot' };

    try {
        logMessage(`Asset-Attach: POST ${urlPOST} body=${JSON.stringify(body)}`, 'debug', LOG_CATEGORIES.ASSET);
        await tryWithRetry(() => fetchKarakeep(urlPOST, 'POST', apiKey, body), MAX_RETRIES_DEFAULT);
        await delay(200 + Math.floor(Math.random() * 201));
        logMessage(`Asset ${assetId} erfolgreich with Bookmark ${bookmarkId} attached`, 'info', LOG_CATEGORIES.ASSET);
        return true;
    } catch (error) {
        logMessage(`Asset-Attach failed for Asset ${assetId} -> Bookmark ${bookmarkId}: ${error.message}`, 'error', LOG_CATEGORIES.ASSET);
        return false;
    }
}

/**
 * Attaches mehrere Assets with a Bookmark
 * @param {string} apiUrl - The Basis API URL
 * @param {string} apiKey - The API Key
 * @param {string} bookmarkId - The ID des Bookmarks
 * @param {Array} assets - Array von Asset-Objekten
 * @returns {Promise<{attached:number, failed:number}>} Attachment result
 */
export async function attachAssetsToBookmark(apiUrl, apiKey, bookmarkId, assets) {
    if (!assets || assets.length === 0) {
        return { attached: 0, failed: 0 };
    }
    
    let attached = 0;
    let failed = 0;
    
    for (const a of assets) {
        // Determine the asset type based on the file type
        let assetType = 'bookmarkAsset'; // Standard-Fallback
        if (a.contentType && a.contentType.toLowerCase().startsWith('image/')) {
            assetType = 'assetScreenshot'; // Use the best type for images
        } else if (a.contentType && a.contentType.toLowerCase().startsWith('video/')) {
            assetType = 'video';
        }
        
        const ok = await attachAssetToBookmark(
            apiUrl, 
            apiKey, 
            bookmarkId, 
            a.assetId, 
            assetType, 
            a.fileName || '', 
            a.contentType || ''
        );
        
        if (ok) {
            attached++;
            if (a.fileName) {
                logMessage(`Asset-attachment erfolgreich: ${a.fileName} -> bookmark ${bookmarkId} als ${assetType}`, 'info', LOG_CATEGORIES.ASSET);
            }
        } else {
            failed++;
            if (a.fileName) {
                logMessage(`Asset-Attachment failed: ${a.fileName} -> bookmark ${bookmarkId} als ${assetType}`, 'error', LOG_CATEGORIES.ASSET);
            }
        }
        
        await delay(20);
    }
    
    return { attached, failed };
}

/**
 * Loads Assets hoch and attached sie with a Bookmark
 * @param {string} apiUrl - The Basis API URL
 * @param {string} apiKey - The API Key
 * @param {string} bookmarkId - The ID des Bookmarks
 * @param {File[]} mediaFiles - Array the hochzuladenden files
 * @returns {Promise<{uploaded:number, failed:number, attached:number, attachFailed:number}>}
 */
export async function uploadAndAttachAssets(apiUrl, apiKey, bookmarkId, mediaFiles) {
    if (!mediaFiles || mediaFiles.length === 0) {
        return { uploaded: 0, failed: 0, attached: 0, attachFailed: 0 };
    }
    
    logMessage(`Starting asset upload and attachment for ${mediaFiles.length} files`, 'info', LOG_CATEGORIES.ASSET);
    
    // 1. Upload the Assets
    const uploadResult = await uploadMediaFiles(apiUrl, apiKey, mediaFiles);
    
    if (uploadResult.assets.length === 0) {
        logMessage(`No assets uploaded successfully`, 'warn', LOG_CATEGORIES.ASSET);
        return { 
            uploaded: uploadResult.uploaded, 
            failed: uploadResult.failed, 
            attached: 0, 
            attachFailed: 0 
        };
    }
    
    // 2. attachment with Bookmark
    const attachResult = await attachAssetsToBookmark(apiUrl, apiKey, bookmarkId, uploadResult.assets);
    
    return {
        uploaded: uploadResult.uploaded,
        failed: uploadResult.failed,
        attached: attachResult.attached,
        attachFailed: attachResult.failed
    };
}

/**
 * Loads an asset by its ID
 * @param {string} apiUrl - The Basis API URL
 * @param {string} apiKey - The API Key
 * @param {string} assetId - The ID des Assets
 * @returns {Promise<Object|null>} The Asset-Objekt othe null at error
 */
export async function getAssetById(apiUrl, apiKey, assetId) {
    // Karakeep has no direct asset GET API; assets are only accessible through bookmarks
    logMessage(`Asset details can only be retrieved through bookmarks (assetId: ${assetId})`, 'info', LOG_CATEGORIES.ASSET);
    return null;
}

/**
 * Deletes an asset (if possible)
 * @param {string} apiUrl - The Basis API URL
 * @param {string} apiKey - The API Key
 * @param {string} assetId - The ID des asset to delete
 * @returns {Promise<boolean>} True if deleted successfully
 */
export async function deleteAsset(apiUrl, apiKey, assetId) {
    // Karakeep hat possibly no Asset-Delete-API
    const url = `${apiUrl.replace('/api/v1', '/api')}/assets/${encodeURIComponent(assetId)}`;
    
    try {
        await fetchKarakeep(url, 'DELETE', apiKey, null);
        logMessage(`Asset ${assetId} deleted successfully`, 'info', LOG_CATEGORIES.ASSET);
        return true;
    } catch (error) {
        logMessage(`Error deleting asset ${assetId}: ${error.message}`, 'error', LOG_CATEGORIES.ASSET);
        return false;
    }
}

/**
 * Helper function: Sleep-Funktion for asset upload delays
 * @param {number} ms - Millisekanden zu warten
 * @returns {Promise} Promise the after the Zeit resolved
 */
async function sleep(ms) {
    return delay(ms);
}
