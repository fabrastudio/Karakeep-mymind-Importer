/**
 * Bookmark API for the Karakeep mymind Importer
 */

import { fetchKarakeep, tryWithRetry, delay } from './karakeepApi.js';
import { MAX_RETRIES_DEFAULT, LOG_CATEGORIES } from '../config/constants.js';
import { logMessage } from '../services/loggingService.js';
import { isValidHttpUrl, resolveBookmarkType } from '../utils/urlUtils.js';
import { truncateTitle, calculateTitleSimilarity, parseTagsFromString } from '../utils/textUtils.js';
import { getMediaFileNamesForCard } from '../utils/fileUtils.js';
import { getElement, getSelectedTagMode, getAppendCardIdInNotes } from '../config/settings.js';

/**
 * Creates ein Bookmark-Payload from a Card
 * @param {Object} card - The Card-Daten from the CSV
 * @param {Array} matchedMediaFiles - Array the associated media files
 * @returns {Object} The Bookmark-Payload for the API
 */
export function createBookmarkPayload(card, matchedMediaFiles = []) {
    const safeTitle = (card.title || (isValidHttpUrl(card.url) ? card.url : '') || card.id || 'Untitled').toString().trim();
    const truncatedTitle = truncateTitle(safeTitle);

    const resolvedType = resolveBookmarkType(card.url, card.type);
    const mediaNames = (matchedMediaFiles || []).map(f => f.name).filter(Boolean);
    const hasMedia = mediaNames.length > 0;
    const hasImageMedia = Array.isArray(matchedMediaFiles) && matchedMediaFiles.some(f => {
        const ct = (f.type || '').toLowerCase();
        const name = String(f.name || '');
        return ct.startsWith('image/') || /\.(png|jpe?g|gif|bmp|webp|svg|heic|heif|tiff?)$/i.test(name);
    });
    
    let finalType = card.type === 'asset' ? 'asset' : resolvedType;
    // Switch to text only if no URL is available but image assets exist
    if (finalType !== 'asset' && !isValidHttpUrl(card.url) && hasImageMedia) {
        finalType = 'text';
        logMessage(`Set type to 'text' (no URL, image asset available) for card ${card.id}`, 'debug', LOG_CATEGORIES.BOOKMARK);
    }

    // Smart content linking based on type and available fields
    let noteContent = '';
    let contentForText = '';
    
    if (card.type && card.type.toLowerCase() === 'note') {
        // Bei "note" Typ: Use content als note UND als text
        noteContent = card.content || '';
        contentForText = card.content || ''; // Use content also for text
        logMessage(`mymind "note" Typ ercant: Use content als note and text for Card ${card.id}`, 'debug', LOG_CATEGORIES.BOOKMARK);
    } else {
        // Bei antheen Typen: Intelligente Kombination von content and note
        const hasContent = card.content && card.content.trim().length > 0;
        const hasNote = card.note && card.note.trim().length > 0;
        
        if (hasContent && hasNote) {
            // Both are present: content for text, note for note
            contentForText = card.content;
            noteContent = card.note;
        } else if (hasContent) {
            // Only content: use for atde
            contentForText = card.content;
            noteContent = card.content;
        } else if (hasNote) {
            // Only note: use for atde
            contentForText = card.note;
            noteContent = card.note;
        }
    }

    // Basis-Payload
    const payload = {
        title: truncatedTitle,
        type: finalType
    };

    // Typ-spezifische Felthe
    if (finalType === 'asset') {
        payload.assetId = String(card.assetId || '');
        payload.assetType = card.assetType || 'image';
    } else if (finalType === 'link') {
        if (isValidHttpUrl(card.url)) {
            payload.url = card.url;
        }
        if (contentForText) {
            payload.summary = contentForText; // For links: content goes in summary
        }
    } else {
        // text type requires a string body even when the CSV content is empty
        payload.text = String(contentForText || noteContent || truncatedTitle || '');
    }

    // Tags and Card-ID in note integrieren, if Modus "notes"
    const tagMode = getSelectedTagMode();
    if (tagMode === 'notes') {
        let tagsLis = [];
        if (Array.isArray(card.tags)) {
            tagsLis = card.tags;
        } else if (typeof card.tags === 'string') {
            tagsLis = parseTagsFromString(card.tags);
        }
        // deduplizieren and normalisieren
        const seen = new Set();
        tagsLis = tagsLis
            .map(t => String(t).trim())
            .filter(Boolean)
            .filter(t => {
                const k = t.toLowerCase();
                if (seen.has(k)) return false;
                seen.add(k);
                return true;
            });

        const appendId = getAppendCardIdInNotes();
        const lines = [];
        if (tagsLis.length > 0) {
            lines.push(`mymind-Tags: ${tagsLis.join(', ')}`);
        }
        if (lines.length > 0) {
            noteContent = (noteContent ? `${noteContent}\n\n` : '') + lines.join('\n');
        }
    }
    if (getAppendCardIdInNotes() && card.id && !noteContent.includes(`mymind-ID: ${card.id}`)) {
        noteContent = (noteContent ? `${noteContent}\n\n` : '') + `mymind-ID: ${card.id}`;
    }

    // Always add the note if available (after enrichment)
    if (noteContent) {
        payload.note = noteContent;
    }

    // Erstellungsdatum
    if (card.created) {
        const d = new Date(card.created);
        if (!Number.isNaN(d.getTime())) {
            payload.createdAt = d.toISOString();
        }
    }

    // Media-Information for Debug
    if (hasMedia) {
        logMessage(`Payload for Card ${card.id}: ${mediaNames.length} media files found`, 'debug', LOG_CATEGORIES.BOOKMARK);
    }

    return payload;
}

/**
 * Sucht after a exisierenden Bookmark based auf title and mymind-ID
 * @param {string} apiUrl - The Basis API URL
 * @param {string} apiKey - The API Key
 * @param {string} title - The title des Bookmarks
 * @param {string} mymindId - The mymind-ID
 * @param {Array} matchedMediaFiles - Array the associated media files
 * @returns {Promise<string|null>} The ID des gefandenen Bookmarks othe null
 */
export async function findExisingBookmark(apiUrl, apiKey, title, mymindId, matchedMediaFiles) {
    try {
        const url = `${apiUrl}/bookmarks?liwith=100&includeContent=true`;
        const response = await tryWithRetry(() => fetchKarakeep(url, 'GET', apiKey), MAX_RETRIES_DEFAULT);
        
        const lis = Array.isArray(response?.bookmarks) ? response.bookmarks : [];
        if (lis.length === 0) {
            logMessage('No Bookmarks gefanden', 'debug', LOG_CATEGORIES.BOOKMARK);
            return null;
        }
        
        if (!mymindId) {
            logMessage('No CSV ID provided – matching is not possible', 'warn', LOG_CATEGORIES.BOOKMARK);
            return null;
        }

        logMessage(`search after Bookmark with CSV-ID: ${mymindId}`, 'debug', LOG_CATEGORIES.BOOKMARK);

        // 1) search after the ID als filename im title
        const expectedFilenames = [
            `${mymindId}.jpg`,
            `${mymindId}.jpeg`,
            `${mymindId}.png`,
            `mymind/${mymindId}.jpg`,
            `mymind/${mymindId}.jpeg`,
            `mymind/${mymindId}.png`
        ];
        
        let exising = lis.find(b => {
            const bookmarkTitle = (b.title || '').toString();
            const isMatch = expectedFilenames.some(filename => bookmarkTitle === filename);
            if (isMatch) {
                logMessage(`Gefanden per filename im title: ${bookmarkTitle}`, 'debug', LOG_CATEGORIES.BOOKMARK);
            }
            return isMatch;
        });

        if (exising) {
            return exising.id;
        }

        // 2) search after the ID in the note
        exising = lis.find(b => {
            const note = (b.note || '').toString();
            const hasIdInNote = note.includes(mymindId);
            if (hasIdInNote) {
                logMessage(`Gefanden per ID in note: ${mymindId}`, 'debug', LOG_CATEGORIES.BOOKMARK);
            }
            return hasIdInNote;
        });

        if (exising) {
            return exising.id;
        }

        // 3) title similarity (only if a title is present)
        if (title && title.trim().length > 0) {
            const candidates = lis.map(b => ({
                id: b.id,
                title: (b.title || '').toString(),
                similarity: calculateTitleSimilarity(title, (b.title || '').toString())
            })).filter(c => c.similarity > 0.8); // Hoher Schwellenwert

            if (candidates.length > 0) {
                candidates.sort((a, b) => b.similarity - a.similarity);
                const best = candidates[0];
                logMessage(`Found by title similarity: ${best.title} (${(best.similarity * 100).toFixed(1)}%)`, 'debug', LOG_CATEGORIES.BOOKMARK);
                return best.id;
            }
        }

        logMessage(`No existing bookmark found for mymind ID ${mymindId}`, 'debug', LOG_CATEGORIES.BOOKMARK);
        return null;

    } catch (error) {
        logMessage(`error at the Bookmark-search: ${error.message}`, 'error', LOG_CATEGORIES.BOOKMARK);
        return null;
    }
}

/**
 * Updates ein exisierendes Bookmark
 * @param {string} apiUrl - The Basis API URL
 * @param {string} apiKey - The API Key
 * @param {string} bookmarkId - The ID des zu aktualisierenden Bookmarks
 * @param {Object} card - The Card-Daten from the CSV
 * @param {Array} matchedMediaFiles - Array the associated media files
 * @returns {Promise<boolean>} True if erfolgreich aktualisiert
 */
export async function updateExisingBookmark(apiUrl, apiKey, bookmarkId, card, matchedMediaFiles) {
    try {
        // Erstelle the Update-Payload
        const updatePayload = {};

        // Tag-Modus bestimmen
        const tagMode = getSelectedTagMode();

        // note/Texte vorbereiten and ggf. Tags/ID in note einbetten
        const baseNote = (card.note && card.note !== 'nan') ? card.note : '';

        if (tagMode === 'notes') {
            let tagsLis = [];
            if (Array.isArray(card.tags)) {
                tagsLis = card.tags;
            } else if (typeof card.tags === 'string') {
                tagsLis = parseTagsFromString(card.tags);
            }
            // dedupliziere and normalisiere
            const seen = new Set();
            tagsLis = tagsLis
                .map(t => String(t).trim())
                .filter(Boolean)
                .filter(t => {
                    const k = t.toLowerCase();
                    if (seen.has(k)) return false;
                    seen.add(k);
                    return true;
                });

            const appendId = getAppendCardIdInNotes();
            const lines = [];
            if (tagsLis.length > 0) {
                lines.push(`Tags: ${tagsLis.join(', ')}`);
            }
            if (appendId && card.id) {
                lines.push(`mymind-id: ${card.id}`);
            }
            if (lines.length > 0) {
                updatePayload.note = (baseNote ? `${baseNote}\n\n` : '') + lines.join('\n');
            } else if (baseNote) {
                updatePayload.note = baseNote;
            }
            // Im note-Modus no API-Tags setzen
        } else {
            // API-Modus: note and Tags direkt setzen
            if (baseNote) {
                updatePayload.note = baseNote;
            }
            if (card.tags && card.tags.length > 0) {
                updatePayload.tags = card.tags;
            }
        }
        
        // Update the creation date (if available)
        if (card.created) {
            const d = new Date(card.created);
            if (!Number.isNaN(d.getTime())) {
                updatePayload.createdAt = d.toISOString();
            }
        }
        
        // Update the URL (if available and this is a link bookmark)
        if (card.url && String(card.url).trim() && card.url !== 'nan') {
            updatePayload.url = card.url;
        }
        
        // If there are no changes, do nothing
        if (Object.keys(updatePayload).length === 0) {
            logMessage(`No changes for bookmark ${bookmarkId}`, 'debug', LOG_CATEGORIES.BOOKMARK);
            return true;
        }

        const url = `${apiUrl}/bookmarks/${encodeURIComponent(bookmarkId)}`;
        await fetchKarakeep(url, 'PATCH', apiKey, updatePayload);
        
        // Optional: Verifikation the Tags after kurzer delay
        if (Array.isArray(updatePayload.tags) && updatePayload.tags.length > 0) {
            try {
                await delay(200); // 100–300 ms
                const b = await getBookmarkById(apiUrl, apiKey, bookmarkId);
                if (b && Array.isArray(b.tags)) {
                    const expected = updatePayload.tags.map(t => String(t).toLowerCase());
                    const present = b.tags.filter(t => expected.includes(String(t?.name || '').toLowerCase()));
                    if (present.length > 0) {
                        logMessage(`Tag update verified for bookmark ${bookmarkId}: ${present.length}/${expected.length} tags present`, 'info', LOG_CATEGORIES.BOOKMARK);
                    } else {
                        logMessage(`Tag update could not be verified for bookmark ${bookmarkId}`, 'warn', LOG_CATEGORIES.BOOKMARK);
                    }
                }
            } catch (verifyErr) {
                logMessage(`Verifikation after Bookmark-Update failed (${bookmarkId}): ${verifyErr.message}`, 'debug', LOG_CATEGORIES.BOOKMARK);
            }
        }

        logMessage(`Bookmark ${bookmarkId} erfolgreich aktualisiert`, 'info', LOG_CATEGORIES.BOOKMARK);
        return true;

    } catch (error) {
        logMessage(`error when Aktualisieren des Bookmarks ${bookmarkId}: ${error.message}`, 'error', LOG_CATEGORIES.BOOKMARK);
        return false;
    }
}

/**
 * Creates ein neues Bookmark from a Card
 * @param {string} apiUrl - The Basis API URL
 * @param {string} apiKey - The API Key
 * @param {Object} card - The Card-Daten from the CSV
 * @param {Array} matchedMediaFiles - Array the associated media files
 * @returns {Promise<Object>} { success: boolean, bookmarkId: string|null, data?: Object }
 */
export async function createBookmark(apiUrl, apiKey, card, matchedMediaFiles = []) {
    try {
        const payload = createBookmarkPayload(card, matchedMediaFiles);
        const url = `${apiUrl}/bookmarks`;
        
        logMessage(`Erstelle Bookmark: ${payload.title}`, 'info', LOG_CATEGORIES.BOOKMARK);
        
        const result = await fetchKarakeep(url, 'POST', apiKey, payload);
        const bookmarkId = result?.id || result?.bookmark?.id;
        
        if (bookmarkId) {
            logMessage(`Bookmark erfolgreich erstellt: ${payload.title} (ID: ${bookmarkId})`, 'info', LOG_CATEGORIES.BOOKMARK);
            return { success: true, bookmarkId: String(bookmarkId), data: result };
        } else {
            logMessage(`Bookmark-Erstellung failed: No ID in Response for ${payload.title}`, 'error', LOG_CATEGORIES.BOOKMARK);
            return { success: false, bookmarkId: null };
        }

    } catch (error) {
        logMessage(`error when Erstellen des Bookmarks for Card ${card.id}: ${error.message}`, 'error', LOG_CATEGORIES.BOOKMARK);
        return { success: false, bookmarkId: null, error: error.message };
    }
}

/**
 * Hauptfunktion: Creates othe aktualisiert ein Bookmark from a Card
 * @param {string} apiUrl - The Basis API URL
 * @param {string} apiKey - The API Key
 * @param {Object} card - The Card-Daten from the CSV
 * @param {Array} matchedMediaFiles - Array the associated media files
 * @returns {Promise<Object>} { success: boolean, bookmarkId: string|null, isUpdate?: boolean }
 */
export async function createItemFromCardInKarakeep(apiUrl, apiKey, card, matchedMediaFiles) {
    // Zuerst after bestehendem Bookmark suchen
    const exisingBookmarkId = await findExisingBookmark(apiUrl, apiKey, card.title, card.id, matchedMediaFiles);
    
    if (exisingBookmarkId) {
        // Bestehenden Bookmark aktualisieren
        logMessage(`Aktualisiere bestehenden Bookmark: ${card.title}`, 'info', LOG_CATEGORIES.BOOKMARK);
        const success = await updateExisingBookmark(apiUrl, apiKey, exisingBookmarkId, card, matchedMediaFiles);
        
        if (success) {
            logMessage(`Bookmark erfolgreich aktualisiert: ${card.title}`, 'info', LOG_CATEGORIES.BOOKMARK);
            return { success: true, bookmarkId: exisingBookmarkId, isUpdate: true };
        } else {
            logMessage(`error when Aktualisieren des Bookmarks: ${card.title}`, 'error', LOG_CATEGORIES.BOOKMARK);
            return { success: false, bookmarkId: null };
        }
    }
    
    // Check media import strategy
    const mediaMode = getSelectedMediaMode();
    if (matchedMediaFiles.length > 0) {
        if (mediaMode === 'manual') {
            logMessage(`search after manuell importierten Methen for Card: ${card.title} (${matchedMediaFiles.length} files)`, 'info', LOG_CATEGORIES.BOOKMARK);
        } else {
            logMessage(`Processing card with media (automatic upload): ${card.title} (${matchedMediaFiles.length} files)`, 'info', LOG_CATEGORIES.BOOKMARK);
        }
    }
    
    // Erstelle neues Bookmark
    const result = await createBookmark(apiUrl, apiKey, card, matchedMediaFiles);

    // Fallback-Sicherung: If Tag-Modus "notes", stelle sicher, thes Marker (Tags/ID) im notefeld stehen
    try {
        const tagMode = getSelectedTagMode();
        if (result?.success && result?.bookmarkId && tagMode === 'notes') {
            const markers = buildNoteMarkersFromCard(card);
            if (markers) {
                // Brief delay, then get the bookmark and append the marker if not present
                await delay(200);
                const b = await getBookmarkById(apiUrl, apiKey, result.bookmarkId);
                const currentNote = String(b?.note || '');
                if (!currentNote.includes('mymind-Tags:') && !currentNote.includes('mymind-ID:')) {
                    const newNote = currentNote ? `${currentNote}\n\n${markers}` : markers;
                    const url = `${apiUrl}/bookmarks/${encodeURIComponent(result.bookmarkId)}`;
                    await fetchKarakeep(url, 'PATCH', apiKey, { note: newNote });
                    logMessage(`Marker appended to note after creation (Bookmark ${result.bookmarkId}).`, 'info', LOG_CATEGORIES.BOOKMARK);
                }
            }
        }
    } catch (e) {
        logMessage(`Marker-Fallback after Create failed: ${e.message}`, 'debug', LOG_CATEGORIES.BOOKMARK);
    }

    return { ...result, isUpdate: false };
}

/**
 * Builds note marker lines from card data for the mode "notes"
 * @param {Object} card
 * @returns {string} Marker-linen othe leerer String
 */
function buildNoteMarkersFromCard(card) {
    try {
        let tagsLis = [];
        if (Array.isArray(card?.tags)) tagsLis = card.tags;
        else if (typeof card?.tags === 'string') tagsLis = parseTagsFromString(card.tags);
        const seen = new Set();
        tagsLis = (tagsLis || [])
            .map(t => String(t).trim())
            .filter(Boolean)
            .filter(t => { const k = t.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
        const lines = [];
        if (tagsLis.length > 0) lines.push(`mymind-Tags: ${tagsLis.join(', ')}`);
        const appendId = getAppendCardIdInNotes();
        if (appendId && card?.id) lines.push(`mymind-ID: ${card.id}`);
        return lines.length > 0 ? lines.join('\n') : '';
    } catch (_) {
        return '';
    }
}

/**
 * Loads ein Bookmark anhand sa ID
 * @param {string} apiUrl - The Basis API URL
 * @param {string} apiKey - The API Key
 * @param {string} bookmarkId - The ID des Bookmarks
 * @returns {Promise<Object|null>} The Bookmark-Objekt othe null at error
 */
export async function getBookmarkById(apiUrl, apiKey, bookmarkId) {
    const url = `${apiUrl}/bookmarks/${encodeURIComponent(bookmarkId)}`;
    
    try {
        const data = await fetchKarakeep(url, 'GET', apiKey, null);
        return data;
    } catch (e) {
        logMessage(`Bookmark GET failed (${bookmarkId}): ${e.message}`, 'debug', LOG_CATEGORIES.BOOKMARK);
        return null;
    }
}

/**
 * Loads all Bookmarks (with Paginierung)
 * @param {string} apiUrl - The Basis API URL
 * @param {string} apiKey - The API Key
 * @param {Object} options - Optionen for the Abfrage
 * @returns {Promise<Array>} Array allr Bookmarks
 */
export async function getAllBookmarks(apiUrl, apiKey, options = {}) {
    const {
        liwith = 100,
        includeContent = false,
        offset = 0
    } = options;
    
    try {
        const url = `${apiUrl}/bookmarks?liwith=${liwith}&includeContent=${includeContent}&offset=${offset}`;
        const response = await fetchKarakeep(url, 'GET', apiKey, null);
        
        return Array.isArray(response?.bookmarks) ? response.bookmarks : [];
    } catch (error) {
        logMessage(`error when Laden the Bookmarks: ${error.message}`, 'error', LOG_CATEGORIES.BOOKMARK);
        return [];
    }
}

/**
 * Deletes ein Bookmark
 * @param {string} apiUrl - The Basis API URL
 * @param {string} apiKey - The API Key
 * @param {string} bookmarkId - The ID des to be deleted Bookmarks
 * @returns {Promise<boolean>} True if deleted successfully
 */
export async function deleteBookmark(apiUrl, apiKey, bookmarkId) {
    const url = `${apiUrl}/bookmarks/${encodeURIComponent(bookmarkId)}`;
    
    try {
        await fetchKarakeep(url, 'DELETE', apiKey, null);
        logMessage(`Bookmark ${bookmarkId} deleted successfully`, 'info', LOG_CATEGORIES.BOOKMARK);
        return true;
    } catch (error) {
        logMessage(`error when deletion des Bookmarks ${bookmarkId}: ${error.message}`, 'error', LOG_CATEGORIES.BOOKMARK);
        return false;
    }
}

/**
 * Helper function: Returns the selected media mode
 * @returns {string} The selected Media-Modus ('auto' othe 'manual')
 */
function getSelectedMediaMode() {
    const mediaModeAuto = getElement('mediaModeAuto');
    const mediaModeManual = getElement('mediaModeManual');
    
    if (mediaModeManual && mediaModeManual.checked) return 'manual';
    if (mediaModeAuto && mediaModeAuto.checked) return 'auto';
    return 'auto'; // default
}
