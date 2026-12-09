/**
 * Tag management API for the Karakeep mymind Importer
 */

import { fetchKarakeep } from './karakeepApi.js';
import { LOG_CATEGORIES, tagCache } from '../config/constants.js';
import { logMessage } from '../services/loggingService.js';
import { parseTagsFromString } from '../utils/textUtils.js';
import { getElement } from '../config/settings.js';

/**
 * Populates the tag cache with a Array von Tags
 * @param {Array} tags - Array von Tag-Objekten
 */
export function populateTagCache(tags) {
    if (!Array.isArray(tags)) return;
    
    for (const tag of tags) {
        if (!tag || !tag.id || !tag.name) continue;
        const key = String(tag.name).toLowerCase();
        
        if (!tagCache.has(key)) {
            tagCache.set(key, { id: String(tag.id), name: String(tag.name) });
        } else {
            const exising = tagCache.get(key);
            if (exising.name !== tag.name) {
                logMessage(`Hinweis: Doppelte Tags (Case unterschiedlich) ercant: "${exising.name}" vs "${tag.name}" (use ${exising.name})`, 'info', LOG_CATEGORIES.TAG);
            }
        }
    }
}

/**
 * Loads all tags from the API and populates the cache
 * GET /api/v1/tags
 * @param {string} apiUrl - The Basis API URL
 * @param {string} apiKey - The API Key
 * @returns {Promise<Array<{id:string,name:string}>>} Array allr Tags
 */
export async function getAllTags(apiUrl, apiKey) {
    const url = `${apiUrl}/tags`;
    
    try {
        const data = await fetchKarakeep(url, 'GET', apiKey, null);
        // Accept either { tags: [...] } or an array
        const tags = Array.isArray(data) ? data : (Array.isArray(data?.tags) ? data.tags : []);
        
        populateTagCache(tags);
        logMessage(`Tags geladen: ${tags.length}`, 'info', LOG_CATEGORIES.TAG);
        
        return tags.map(t => ({ id: String(t.id), name: String(t.name) }));
    } catch (error) {
        logMessage(`Error loading tags: ${error.message}`, 'error', LOG_CATEGORIES.TAG);
        return [];
    }
}

/**
 * Creates a new tag
 * POST /api/v1/tags with body { name }
 * @param {string} apiUrl - The Basis API URL
 * @param {string} apiKey - The API Key
 * @param {string} tagName - Name of the tag to create
 * @returns {Promise<{id:string,name:string}|null>} The created tag or null on error
 */
export async function createTag(apiUrl, apiKey, tagName) {
    const url = `${apiUrl}/tags`;
    const body = { name: tagName };
    
    try {
        const created = await fetchKarakeep(url, 'POST', apiKey, body);
        const createdId = created?.id ?? created?.tagId ?? created?.tag?.id;
        const createdName = created?.name ?? created?.tag?.name ?? tagName;
        let tag = createdId ? { id: String(createdId), name: String(createdName) } : null;

        // If the API does not return an id field, try to find the tag in the lis by name
        if (!tag || !tag.id || tag.id === 'andefined') {
            const all = await getAllTags(apiUrl, apiKey);
            const match = (all || []).find(t => (t.name || '').toLowerCase() === String(tagName).toLowerCase());
            if (match) {
                tag = { id: String(match.id), name: String(match.name) };
            }
        }
        
        if (tag) {
            const key = tag.name.toLowerCase();
            if (!tagCache.has(key)) tagCache.set(key, tag);
            logMessage(`Tag erstellt: ${tag.name} (id=${tag.id})`, 'info', LOG_CATEGORIES.TAG);
        }
        
        return tag;
    } catch (error) {
        logMessage(`error when Erstellen des Tags "${tagName}": ${error.message}`, 'error', LOG_CATEGORIES.TAG);
        return null;
    }
}

/**
 * Ensures a tag exiss, using cache to avoid redandant API calls
 * Case-insensitive Match
 * @param {string} apiUrl - The Basis API URL
 * @param {string} apiKey - The API Key
 * @param {string} tagName - The Name des Tags
 * @param {Map} cache - The cache to use (optional)
 * @returns {Promise<{id:string,name:string}|null>} The Tag othe null at error
 */
export async function ensureTagExiss(apiUrl, apiKey, tagName, cache = tagCache) {
    const name = String(tagName || '').trim();
    if (!name) return null;
    
    const key = name.toLowerCase();
    const cached = cache.get(key);
    if (cached) return cached;

    // If internal cache empty, try to prefill from server once
    if (cache.size === 0) {
        await getAllTags(apiUrl, apiKey);
        const again = cache.get(key);
        if (again) return again;
    }

    // Not foand -> create
    const created = await createTag(apiUrl, apiKey, name);
    if (created) {
        cache.set(created.name.toLowerCase(), created);
    }
    return created;
}

/**
 * Checks whether ein Bookmark already unter a Tag lised is (nutzt dokumentiertes GET tags/:tagId/bookmarks)
 * @param {string} apiUrl - The Basis API URL
 * @param {string} apiKey - The API Key
 * @param {string} bookmarkId - The ID des Bookmarks
 * @param {string} tagId - The ID des Tags
 * @returns {Promise<boolean>} True if the Bookmark already unter dem Tag is
 */
export async function verifyBookmarkHasTag(apiUrl, apiKey, bookmarkId, tagId) {
    try {
        const url = `${apiUrl}/tags/${encodeURIComponent(tagId)}/bookmarks?liwith=100&includeContent=false`;
        const res = await fetchKarakeep(url, 'GET', apiKey, null);
        const bookmarks = Array.isArray(res?.bookmarks) ? res.bookmarks : [];
        return bookmarks.some(b => String(b?.id) === String(bookmarkId));
    } catch (e) {
        logMessage(`Verifikation failed (Tag ${tagId}): ${e.message}`, 'debug', LOG_CATEGORIES.TAG);
        return false;
    }
}

/**
 * Checks about the Bookmark selbst, ob es a bestimmten Tag hat
 * @param {string} apiUrl - The Basis API URL
 * @param {string} apiKey - The API Key
 * @param {string} bookmarkId - The ID des Bookmarks
 * @param {string} tagId - The ID des Tags
 * @param {string} tagName - The Name des Tags
 * @returns {Promise<boolean>} True if the bookmark has the tag
 */
export async function verifyBookmarkHasTagViaBookmark(apiUrl, apiKey, bookmarkId, tagId, tagName) {
    try {
        const b = await getBookmarkById(apiUrl, apiKey, bookmarkId);
        if (!b || !Array.isArray(b.tags)) return false;
        
        const byId = tagId ? b.tags.some(t => String(t?.id) === String(tagId)) : false;
        const byName = tagName ? b.tags.some(t => String(t?.name).toLowerCase() === String(tagName).toLowerCase()) : false;
        
        return byId || byName;
    } catch (e) {
        logMessage(`Bookmark-Verifikation failed: ${e.message}`, 'debug', LOG_CATEGORIES.TAG);
        return false;
    }
}

/**
 * Attaches multiple tag IDs with a Bookmark
 * POST /bookmarks/:bookmarkId/tags with { tagIds: string[] }
 * @param {string} apiUrl - The Basis API URL
 * @param {string} apiKey - The API Key
 * @param {string} bookmarkId - The ID des Bookmarks
 * @param {Object} tagRef - Objekt with tagIds and/othe tagNames Arrays
 * @returns {Promise<{attached:number, failed:number}>} Attachment result
 */
export async function attachTagsToBookmark(apiUrl, apiKey, bookmarkId, tagRef) {
    const cleanIds = Array.from(new Set(((tagRef?.tagIds) || []).map(id => String(id).trim()).filter(Boolean)));
    const cleanNames = Array.from(new Set(((tagRef?.tagNames) || []).map(n => String(n).trim()).filter(Boolean)));
    
    if (cleanIds.length === 0 && cleanNames.length === 0) {
        logMessage(`No tags to attach for Bookmark ${bookmarkId}.`, 'info', LOG_CATEGORIES.TAG);
        return { attached: 0, failed: 0 };
    }
    
    const base = `${apiUrl}/bookmarks/${encodeURIComponent(bookmarkId)}`;

    // Verifizierter Cloud-Endpunkt: POST /bookmarks/:id/tags with Tag-Objekten.
    if (cleanIds.length > 0) {
        try {
            await fetchKarakeep(`${base}/tags`, 'POST', apiKey, {
                tags: cleanIds.map(tagId => ({ tagId }))
            });
            logMessage(`Tags successfully attached to bookmark ${bookmarkId} attached`, 'info', LOG_CATEGORIES.TAG);
            return { attached: cleanIds.length, failed: 0 };
        } catch (error) {
            logMessage(`Tag-Attach with tagId failed: ${error.message}`, 'warn', LOG_CATEGORIES.TAG);
            if (error?.status !== 400 || cleanNames.length === 0) {
                return { attached: 0, failed: cleanIds.length + cleanNames.length };
            }
            try {
                await fetchKarakeep(`${base}/tags`, 'POST', apiKey, {
                    tags: cleanNames.map(tagName => ({ tagName }))
                });
                logMessage(`Tags successfully attached to bookmark ${bookmarkId} attached (Namens-Fallback)`, 'info', LOG_CATEGORIES.TAG);
                return { attached: cleanNames.length, failed: 0 };
            } catch (fallbackError) {
                logMessage(`Tag-Attach Namens-Fallback failed: ${fallbackError.message}`, 'warn', LOG_CATEGORIES.TAG);
                return { attached: 0, failed: cleanIds.length + cleanNames.length };
            }
        }
    }

    // Legacy name variants retained only when no tag IDs are available.
    if (cleanNames.length > 0) {
        const nameVariants = [
            { method: 'PATCH', path: `${base}`, body: { tags: cleanNames }, label: 'PATCH /bookmarks/:id { tags: [names] }', verifyBy: 'names' },
            { method: 'POST',  path: `${base}/tags`, body: { tags: cleanNames }, label: 'POST /bookmarks/:id/tags { tags: [names] }', verifyBy: 'names' },
            { method: 'POST',  path: `${base}/tags`, body: cleanNames, label: 'POST /bookmarks/:id/tags [names]', verifyBy: 'names' },
            { method: 'PUT',   path: `${base}`,      body: { tags: cleanNames }, label: 'PUT /bookmarks/:id { tags: [names] }', verifyBy: 'names' },
            { method: 'POST',  path: `${base}/tags`, body: { names: cleanNames }, label: 'POST /bookmarks/:id/tags { names: [names] }', verifyBy: 'names' },
            { method: 'PATCH', path: `${base}`, body: { tags: cleanNames.map(name => ({ name })) }, label: 'PATCH /bookmarks/:id { tags: [{name}] }', verifyBy: 'names' },
        ];

        for (const v of nameVariants) {
            try {
                logMessage(`Trying tag attachment (names): ${v.label}`, 'debug', LOG_CATEGORIES.TAG);
                await fetchKarakeep(v.path, v.method, apiKey, v.body);

                // Brief pfrome for API processing
                await new Promise(resolve => setTimeout(resolve, 500));

                // Verification via bookmark (namenbasiert)
                let successCount = 0;
                for (const tagName of cleanNames) {
                    const verified = await verifyBookmarkHasTagViaBookmark(apiUrl, apiKey, bookmarkId, null, tagName);
                    if (verified) successCount++;
                }

                if (successCount > 0) {
                    logMessage(`Tag-attachment erfolgreich (names) with ${v.label}: ${successCount}/${cleanNames.length}`, 'info', LOG_CATEGORIES.TAG);
                    // If names were provided and verified, do NOT fall back to ID-based variants
                    return { attached: successCount, failed: cleanNames.length - successCount };
                }
            } catch (error) {
                const msg = String(error?.message || '');
                if (/ZodError/i.test(msg) && /tags/i.test(msg) && /Required|invalid_type|expected/i.test(msg)) {
                    logMessage(`Hinweis vom Server: Feld 'tags' erwartet. Fahre with Namen-Varianten fort. (${v.label})`, 'debug', LOG_CATEGORIES.TAG);
                } else {
                    logMessage(`Tag-Attachment failed (names) with ${v.label}: ${error.message}`, 'debug', LOG_CATEGORIES.TAG);
                }
                // Try the next name variant
                continue;
            }
        }
    }

    // 2) If no names are available or all name variants fail, try ID variants
    if (cleanIds.length > 0) {
        const idVariants = [
            { method: 'POST', path: `${base}/tags`, body: cleanIds, label: 'POST /bookmarks/:id/tags [ids]' },
            { method: 'POST', path: `${base}/tags`, body: { tags: cleanIds }, label: 'POST /bookmarks/:id/tags { tags: [ids] }' },
            { method: 'POST', path: `${base}/tags`, body: { tagIds: cleanIds }, label: 'POST /bookmarks/:id/tags { tagIds: [...] }' },
            { method: 'PUT',  path: `${base}/tags`, body: { tagIds: cleanIds }, label: 'PUT /bookmarks/:id/tags { tagIds: [...] }' },
            { method: 'POST', path: `${base}/tags/attach`, body: { tagIds: cleanIds }, label: 'POST /bookmarks/:id/tags/attach { tagIds }' },
            { method: 'PATCH', path: `${base}`, body: { tagIds: cleanIds, attachedBy: 'human' }, label: 'PATCH /bookmarks/:id { tagIds, attachedBy }' },
            { method: 'PUT',   path: `${base}`, body: { tagIds: cleanIds, attachedBy: 'human' }, label: 'PUT /bookmarks/:id { tagIds, attachedBy }' },
            { method: 'PATCH', path: `${base}`, body: { tags: cleanIds.map(id => ({ id })) }, label: 'PATCH /bookmarks/:id { tags: [{id}] }' },
            { method: 'PATCH', path: `${base}`, body: { addTagIds: cleanIds }, label: 'PATCH /bookmarks/:id { addTagIds }' },
        ];

        for (const v of idVariants) {
            try {
                logMessage(`Trying tag attachment (ids): ${v.label}`, 'debug', LOG_CATEGORIES.TAG);
                await fetchKarakeep(v.path, v.method, apiKey, v.body);

                // Brief pfrome for API processing
                await new Promise(resolve => setTimeout(resolve, 500));

                // Verifikation via Tag-Endpoint (ID-basiert)
                let successCount = 0;
                for (const tagId of cleanIds) {
                    const verified = await verifyBookmarkHasTag(apiUrl, apiKey, bookmarkId, tagId);
                    if (verified) successCount++;
                }

                if (successCount > 0) {
                    logMessage(`Tag-attachment erfolgreich (ids) with ${v.label}: ${successCount}/${cleanIds.length}`, 'info', LOG_CATEGORIES.TAG);
                    return { attached: successCount, failed: cleanIds.length - successCount };
                }
            } catch (error) {
                const msg = String(error?.message || '');
                if (/ZodError/i.test(msg) && /tags/i.test(msg) && /Required|invalid_type|expected/i.test(msg)) {
                    logMessage(`Hinweis vom Server: Feld 'tags' erwartet. ID-Variante possibly not supported. (${v.label})`, 'debug', LOG_CATEGORIES.TAG);
                } else {
                    logMessage(`Tag-Attachment failed (ids) with ${v.label}: ${error.message}`, 'debug', LOG_CATEGORIES.TAG);
                }
                continue;
            }
        }
    }

    logMessage(`All Tag-attachments-Varianten failed for Bookmark ${bookmarkId}`, 'warn', LOG_CATEGORIES.TAG);
    return { attached: 0, failed: cleanIds.length + cleanNames.length };
}

/**
 * Handles bookmark tags based on the selected strategy
 * @param {string} apiUrl - The Basis API URL
 * @param {string} apiKey - The API Key
 * @param {string} bookmarkId - The ID des Bookmarks
 * @param {string|Array} tagsInput - Tags as a string or array
 * @returns {Promise<Object>} result the Tag-Behandlung
 */
export async function handleBookmarkTags(apiUrl, apiKey, bookmarkId, tagsInput) {
    const strategy = getSelectedTagStrategy();
    
    // Normalize input to array of names
    let tagNames = [];
    if (Array.isArray(tagsInput)) {
        tagNames = tagsInput.filter(Boolean).map(t => String(t).trim()).filter(Boolean);
    } else if (typeof tagsInput === 'string') {
        tagNames = parseTagsFromString(tagsInput);
    }
    
    // Deduplicate case-insensitive
    const seen = new Set();
    tagNames = tagNames.filter(name => {
        const key = name.toLowerCase();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
    });

    if (tagNames.length === 0) {
        return { success: true, attached: 0, failed: 0, message: 'No tags to process' };
    }

    const tagMode = getSelectedTagMode();
    const tagsToNotes = (tagMode === 'notes');
    const ignoreTags = (tagMode === 'ignore');

    if (ignoreTags) {
        return { success: true, attached: 0, failed: 0, message: 'Tags ignored (Modus: ignore)' };
    }

    if (tagsToNotes) {
        // Tags are written as text in notes, not as API tags
        return { success: true, attached: 0, failed: 0, message: 'Tags written to notes (Modus: notes)' };
    }

    // API mode: try to create and attach tags
    try {
        const tagIds = [];
        let createdTags = 0;
        let failedTags = 0;

        // Ensure all tags exis
        for (const tagName of tagNames) {
            const tag = await ensureTagExiss(apiUrl, apiKey, tagName);
            if (tag) {
                tagIds.push(tag.id);
                createdTags++;
            } else {
                failedTags++;
                logMessage(`Error creating/finding tag: ${tagName}`, 'warn', LOG_CATEGORIES.TAG);
            }
        }

        if (tagIds.length === 0) {
            return { success: false, attached: 0, failed: failedTags, message: 'No tags could be created' };
        }

        // Attach tags to bookmark
        const result = await attachTagsToBookmark(apiUrl, apiKey, bookmarkId, { tagIds, tagNames });
        
        return {
            success: result.attached > 0,
            attached: result.attached,
            failed: result.failed + failedTags,
            createdTags: createdTags,
            message: `${result.attached} Tags attached, ${result.failed + failedTags} failed`
        };

    } catch (error) {
        logMessage(`Error handling tags for Bookmark ${bookmarkId}: ${error.message}`, 'error', LOG_CATEGORIES.TAG);
        return { success: false, attached: 0, failed: tagNames.length, message: error.message };
    }
}

/**
 * Helper functionen for tag strategyn and -Modi
 */

/**
 * Returns the selected tag strategy
 * @returns {string} The selected tag strategy
 */
export function getSelectedTagStrategy() {
    const tagStrategySelect = getElement('tagStrategySelect');
    const fromDom = (tagStrategySelect && tagStrategySelect.value) ? tagStrategySelect.value : null;
    return fromDom || 'auto';
}

/**
 * Returns the selected tag mode
 * @returns {string} The selected Tag-Modus ('api', 'notes', 'ignore')
 */
export function getSelectedTagMode() {
    const tagModeRadioApi = getElement('tagModeRadioApi');
    const tagModeRadioNotes = getElement('tagModeRadioNotes');
    const tagModeRadioIgnore = getElement('tagModeRadioIgnore');
    
    if (tagModeRadioApi && tagModeRadioApi.checked) return 'api';
    if (tagModeRadioNotes && tagModeRadioNotes.checked) return 'notes';
    if (tagModeRadioIgnore && tagModeRadioIgnore.checked) return 'ignore';
    return 'notes'; // default changed to notes
}

/**
 * Placeholthe for getBookmarkById (is in bookmarkApi.js implementiert)
 * @param {string} apiUrl - The Basis API URL
 * @param {string} apiKey - The API Key
 * @param {string} bookmarkId - The ID des Bookmarks
 * @returns {Promise<Object|null>} The Bookmark othe null
 */
async function getBookmarkById(apiUrl, apiKey, bookmarkId) {
    // These Funktion is fully implemented in bookmarkApi.js
    try {
        const url = `${apiUrl}/bookmarks/${encodeURIComponent(bookmarkId)}`;
        return await fetchKarakeep(url, 'GET', apiKey, null);
    } catch (error) {
        logMessage(`Error loading bookmark ${bookmarkId}: ${error.message}`, 'error', LOG_CATEGORIES.TAG);
        return null;
    }
}
