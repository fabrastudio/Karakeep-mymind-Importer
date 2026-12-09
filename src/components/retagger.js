/**
 * External retagger component for the Karakeep mymind Importer
 * Enables delayed retagging of bookmarks
 */

import { LOG_CATEGORIES } from '../config/constants.js';
import { logMessage } from '../services/loggingService.js';
import { attachTagsToBookmark } from '../api/tagApi.js';
import { delay } from '../api/karakeepApi.js';
import { getElement } from '../config/settings.js';

// --- External Retagger Queue ---
const externalRetagQueue = [];

/**
 * Adds an entry to the retagger queue
 * @param {Object} entry - The Retagger-Eintrag
 * @param {string} entry.bookmarkId - The ID des Bookmarks
 * @param {string[]} entry.tagIds - Array the Tag-IDs
 * @param {string[]} entry.tagNames - Array the Tag-Namen
 * @param {string} entry.cardTitle - Card title (optional, for logging)
 */
export function queueForExternalRetag(entry) {
    const queueEntry = { 
        ...entry, 
        queuedAt: Date.now() 
    };
    
    externalRetagQueue.push(queueEntry);
    
    logMessage(
        `Bookmark queued for later tagging: ${entry.cardTitle || entry.bookmarkId} (${(entry.tagIds || []).length + (entry.tagNames || []).length} Tags)`, 
        'info', 
        LOG_CATEGORIES.TAG
    );
}

/**
 * Runs the external retagger and processes all entries in the queue
 * @returns {Promise<{processed: number, successful: number, failed: number, remaining: number}>}
 */
export async function runExternalRetaggerNow() {
    const karakeepUrlInput = getElement('karakeepUrlInput');
    const karakeepApiKeyInput = getElement('karakeepApiKeyInput');
    
    const apiUrl = karakeepUrlInput?.value?.trim();
    const apiKey = karakeepApiKeyInput?.value?.trim();
    
    if (!apiUrl || !apiKey) {
        logMessage('Retagger: API-URL/Key fehlen.', 'error', LOG_CATEGORIES.TAG);
        return { processed: 0, successful: 0, failed: 0, remaining: externalRetagQueue.length };
    }
    
    if (externalRetagQueue.length === 0) {
        logMessage('Retagger: queue is empty.', 'info', LOG_CATEGORIES.TAG);
        return { processed: 0, successful: 0, failed: 0, remaining: 0 };
    }
    
    logMessage(`Retagger started: ${externalRetagQueue.length} entries`, 'info', LOG_CATEGORIES.TAG);
    
    const remaining = [];
    let processed = 0;
    let successful = 0;
    let failed = 0;
    
    for (const item of externalRetagQueue) {
        processed++;
        
        try {
            // Brief delay to account for eventual consisency
            await delay(300);
            
            const tagRef = { 
                tagIds: item.tagIds || [], 
                tagNames: item.tagNames || [] 
            };
            
            const res = await attachTagsToBookmark(apiUrl, apiKey, item.bookmarkId, tagRef);
            
            if (res.attached > 0) {
                successful++;
                logMessage(
                    `Retagger: ${res.attached} Tag(s) an Bookmark ${item.bookmarkId} attached${item.cardTitle ? ` (${item.cardTitle})` : ''}`, 
                    'info', 
                    LOG_CATEGORIES.TAG
                );
            } else {
                failed++;
                logMessage(
                    `Retagger: No Tags attached for ${item.bookmarkId}${item.cardTitle ? ` (${item.cardTitle})` : ''} – remains in queue.`, 
                    'warn', 
                    LOG_CATEGORIES.TAG
                );
                remaining.push(item);
            }
        } catch (e) {
            failed++;
            logMessage(
                `Retagger error for ${item.bookmarkId}${item.cardTitle ? ` (${item.cardTitle})` : ''}: ${e.message}`, 
                'warn', 
                LOG_CATEGORIES.TAG
            );
            remaining.push(item);
        }
    }
    
    // Queue aktualisieren
    externalRetagQueue.length = 0;
    externalRetagQueue.push(...remaining);
    
    const result = {
        processed: processed,
        successful: successful,
        failed: failed,
        remaining: externalRetagQueue.length
    };
    
    logMessage(
        `Retagger finished. Processed: ${processed}, Successful: ${successful}, Failed: ${failed}, Remaining in queue: ${result.remaining}`, 
        'info', 
        LOG_CATEGORIES.TAG
    );
    
    return result;
}

/**
 * Returns the current size of the retagger queue
 * @returns {number} Anzahl the entries in the Queue
 */
export function getRetaggerQueueSize() {
    return externalRetagQueue.length;
}

/**
 * Returns all entries in the retagger queue (display only)
 * @returns {Array} Kopie the Queue-entries
 */
export function getRetaggerQueueEntries() {
    return [...externalRetagQueue];
}

/**
 * Leert the Retagger-Queue
 */
export function clearRetaggerQueue() {
    const oldSize = externalRetagQueue.length;
    externalRetagQueue.length = 0;
    
    if (oldSize > 0) {
        logMessage(`Retagger-Queue geleert: ${oldSize} entries removed`, 'info', LOG_CATEGORIES.TAG);
    }
}

/**
 * Removes a specific entry from the queue
 * @param {string} bookmarkId - The ID des Bookmarks
 * @returns {boolean} True if ein Eintrag removed wurde
 */
export function removeFromRetaggerQueue(bookmarkId) {
    const initialLength = externalRetagQueue.length;
    
    for (let i = externalRetagQueue.length - 1; i >= 0; i--) {
        if (externalRetagQueue[i].bookmarkId === bookmarkId) {
            externalRetagQueue.splice(i, 1);
        }
    }
    
    const removed = initialLength - externalRetagQueue.length;
    if (removed > 0) {
        logMessage(`${removed} entries for Bookmark ${bookmarkId} removed from retagger queue`, 'info', LOG_CATEGORIES.TAG);
        return true;
    }
    
    return false;
}

/**
 * Runs the retagger automatically after a delay
 * @param {number} delayMs - Delay in milliseconds (default: 30000ms = 30s)
 * @returns {Promise} Promise the after dem Retagger resolved
 */
export async function scheduleRetagger(delayMs = 30000) {
    if (externalRetagQueue.length === 0) {
        logMessage('No automatic retagger scheduled: queue is empty', 'debug', LOG_CATEGORIES.TAG);
        return;
    }
    
    logMessage(`Automatic retagger scheduled in ${Math.round(delayMs/1000)}s for ${externalRetagQueue.length} entries`, 'info', LOG_CATEGORIES.TAG);
    
    await delay(delayMs);
    
    if (externalRetagQueue.length > 0) {
        await runExternalRetaggerNow();
    } else {
        logMessage('Automatic retagger skipped: queue was cleared in the meantime', 'info', LOG_CATEGORIES.TAG);
    }
}

/**
 * Exportiert Retagger-Queue-Statisiken
 * @returns {Object} Queue statisics
 */
export function getRetaggerStats() {
    const now = Date.now();
    const entries = externalRetagQueue.map(entry => ({
        bookmarkId: entry.bookmarkId,
        cardTitle: entry.cardTitle || 'Unknown',
        tagCount: (entry.tagIds || []).length + (entry.tagNames || []).length,
        queuedAt: entry.queuedAt,
        queuedForMs: now - entry.queuedAt
    }));
    
    const oldestEntry = entries.length > 0 ? Math.min(...entries.map(e => e.queuedAt)) : null;
    const newestEntry = entries.length > 0 ? Math.max(...entries.map(e => e.queuedAt)) : null;
    
    return {
        totalEntries: entries.length,
        totalTags: entries.reduce((sum, e) => sum + e.tagCount, 0),
        oldestEntryAge: oldestEntry ? now - oldestEntry : null,
        newestEntryAge: newestEntry ? now - newestEntry : null,
        entries: entries
    };
}

/**
 * Helper function for sleep (alias for delay)
 * @param {number} ms - Millisekanden zu warten
 * @returns {Promise} Promise the after the Zeit resolved
 */
async function sleep(ms) {
    return delay(ms);
}
