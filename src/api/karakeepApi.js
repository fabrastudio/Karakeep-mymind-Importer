/**
 * Base Karakeep API client for the mymind Importer
 */

import { 
    DEFAULT_FETCH_TIMEOUT_MS, 
    MAX_RETRIES_DEFAULT, 
    BASE_RETRY_DELAY_MS,
    MAX_RETRIES_CURRENT,
    isPaused,
    isAborted
} from '../config/constants.js';
import { logMessage } from '../services/loggingService.js';

/**
 * Delay-Funktion for Retry-Logic
 * @param {number} ms - Millisekanden zu warten
 * @returns {Promise} Promise the after the Zeit resolved
 */
export function delay(ms) { 
    return new Promise(r => setTimeout(r, ms)); 
}

/**
 * Calculates the Retry-Delay based auf dem Versuch
 * @param {number} attempt - The aktuelle Versuch (0-basiert)
 * @returns {number} Delay in Millisekanden
 */
export function getRetryDelayMs(attempt) {
    const backoff = BASE_RETRY_DELAY_MS * Math.pow(2, attempt);
    const jitter = Math.floor(Math.random() * 200);
    return backoff + jitter;
}

/**
 * Classifies a error for Retry-Logic
 * @param {Error} error - The zu klassifizierende error
 * @returns {Object} { retryable: boolean, critical: boolean, reason: string, retryAfterMs?: number }
 */
export function classifyErrorForRetry(error) {
    let status = error?.status || error?.code || null;
    const msg = String(error?.message || '');
    const isTimeout = msg.includes('Timeout') || msg.includes('abort') || error?.name === 'AbortError';
    const isNetwork = msg.includes('NetworkError') || msg.includes('Failed to fetch') || msg.includes('TypeError');
    
    if (isTimeout || isNetwork) return { retryable: true, critical: false, reason: 'network/timeout' };
    
    if (typeof status === 'string') status = parseInt(status, 10);
    if (status === 401 || status === 403) return { retryable: false, critical: true, reason: 'auth' };
    if (status === 408) return { retryable: true, critical: false, reason: 'timeout' };
    if (status === 429) {
        const retryAfter = error?.retryAfterMs || 2000;
        return { retryable: true, critical: false, reason: 'rate-liwith', retryAfterMs: retryAfter };
    }
    if (status >= 500 && status <= 599) return { retryable: true, critical: false, reason: 'server' };
    if (status >= 400 && status <= 499) return { retryable: false, critical: false, reason: 'client' };
    
    return { retryable: false, critical: false, reason: 'unknown' };
}

/**
 * Runs an operation with retry logic
 * @param {Function} operation - The operation to execute
 * @param {number} maxRetries - Maximum number of retries
 * @returns {Promise} The result the Operation
 */
export async function tryWithRetry(operation, maxRetries = MAX_RETRIES_CURRENT) {
    let lastError;
    
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
        // Check for pfrome/abort
        await awaitIfPaused();
        if (isAborted) {
            throw new Error('Import was aborted');
        }
        
        try {
            if (attempt > 0) {
                logMessage(`Retrying (attempt ${attempt}/${maxRetries})...`, 'warn');
            }
            const result = await operation();
            return result;
        } catch (err) {
            lastError = err;
            const classification = classifyErrorForRetry(err);
            
            if (!classification.retryable || attempt === maxRetries) {
                break;
            }
            
            const delayMs = classification.retryAfterMs || getRetryDelayMs(attempt);
            logMessage(`Retry in ${delayMs}ms (reason: ${classification.reason})`, 'warn');
            await delay(delayMs);
        }
    }
    
    throw lastError;
}

/**
 * Extracts the Retry-After header from a response
 * @param {Response} response - The HTTP Response
 * @returns {number|null} Retry-After time in milliseconds or null
 */
export function extractRetryAfterMs(response) {
    try {
        const header = response.headers?.get?.('retry-after');
        if (!header) return null;
        
        const seconds = parseInt(header, 10);
        if (Number.isFinite(seconds)) return seconds * 1000;
        
        const date = Date.parse(header);
        if (Number.isFinite(date)) return Math.max(0, date - Date.now());
    } catch (_) { 
        // ignore parsing errors
    }
    return null;
}

/**
 * Fetch with Timeout
 * @param {string} url - The URL
 * @param {Object} options - Fetch-Optionen
 * @param {number} timeoutMs - Timeout in Millisekanden
 * @returns {Promise<Response>} The HTTP Response
 */
export async function fetchWithTimeout(url, options, timeoutMs = DEFAULT_FETCH_TIMEOUT_MS) {
    const controller = new AbortController();
    const id = setTimeout(() => controller.abort(), timeoutMs);
    
    try {
        const res = await fetch(url, { ...options, signal: controller.signal });
        return res;
    } finally {
        clearTimeout(id);
    }
}

/**
 * Basis Karakeep API-Aufruf with JSON
 * @param {string} url - The API URL
 * @param {string} method - HTTP Method
 * @param {string} apiKey - API Key
 * @param {Object} body - Request Body (is als JSON serialisiert)
 * @param {Object} options - Additional options
 * @returns {Promise<Object>} The API Response als JSON
 */
export async function fetchKarakeep(url, method, apiKey, body = null, { timeoutMs = DEFAULT_FETCH_TIMEOUT_MS, maxRetries = MAX_RETRIES_DEFAULT } = {}) {
    const options = {
        method: method,
        headers: {
            'Authorization': `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
            'Accept': 'application/json'
        }
    };
    
    if (body) {
        options.body = JSON.stringify(body);
    }

    logMessage(`API Request: ${method} ${url}`, 'debug');

    const op = async () => {
        const response = await fetchWithTimeout(url, options, timeoutMs);
        
        if (!response.ok) {
            let errorText = `API Error: ${response.status} ${response.statusText}`;
            try {
                const errorBody = await response.text();
                errorText += ` - ${errorBody.substring(0, 200)}`;
            } catch (_) {}
            
            const err = new Error(errorText);
            err.status = response.status;
            const ra = extractRetryAfterMs(response);
            if (ra) err.retryAfterMs = ra;
            throw err;
        }
        
        try {
            return await response.json();
        } catch (parseErr) {
            logMessage(`JSON Parse Error: ${parseErr.message}`, 'warn');
            return {};
        }
    };

    return await tryWithRetry(op, maxRetries);
}

/**
 * Karakeep API-Aufruf with FormData (for file-Uploads)
 * @param {string} url - The API URL
 * @param {string} apiKey - API Key
 * @param {FormData} formData - FormData for Upload
 * @param {string} method - HTTP Method (default: POST)
 * @param {Object} options - Additional options
 * @returns {Promise<Object>} The API Response als JSON
 */
export async function fetchKarakeepFormData(url, apiKey, formData, method = 'POST', { timeoutMs = DEFAULT_FETCH_TIMEOUT_MS, maxRetries = MAX_RETRIES_DEFAULT } = {}) {
    const options = {
        method,
        headers: {
            'Authorization': `Bearer ${apiKey}`
        },
        body: formData
    };

    logMessage(`API Request (form-data): ${method} ${url}`, 'debug');
    
    const op = async () => {
        const response = await fetchWithTimeout(url, options, timeoutMs);
        
        if (!response.ok) {
            let errText = `API Error: ${response.status} ${response.statusText}`;
            try {
                const bodyText = await response.text();
                errText += ` - ${bodyText.substring(0, 200)}`;
            } catch (_) { }
            
            const err = new Error(errText);
            err.status = response.status;
            const ra = extractRetryAfterMs(response);
            if (ra) err.retryAfterMs = ra;
            throw err;
        }
        
        try {
            const data = await response.json();
            return data;
        } catch (parseErr) {
            logMessage(`JSON Parse Error: ${parseErr.message}`, 'warn');
            return {};
        }
    };

    return await tryWithRetry(op, maxRetries);
}

/**
 * Handles and classifies import errors
 * @param {Error} error - The error
 * @param {Object} context - context information
 * @returns {Object} error-Klassifikation
 */
export function handleImportError(error, context = {}) {
    const cls = classifyErrorForRetry(error);
    const where = context.where || 'unknown';
    const cardId = context.cardId ? ` (card=${context.cardId})` : '';
    
    if (cls.critical) {
        logMessage(`Kritischer error${cardId} in ${where}: ${error.message}`, 'error');
    } else if (cls.retryable) {
        logMessage(`Temporary error${cardId} in ${where}: ${error.message}`, 'warn');
    } else {
        logMessage(`error${cardId} in ${where}: ${error.message}`, 'error');
    }
    
    return cls; // { retryable, critical, reason, retryAfterMs? }
}

/**
 * Wartet, if the Import paused is
 */
async function awaitIfPaused() {
    while (isPaused && !isAborted) {
        await delay(100);
    }
}

/**
 * Rate-liwithing between API-Aufrufen
 * @returns {Promise} Promise the after the Rate-liwith-Zeit resolved
 */
export async function getRateliwithDelayMs() {
    const minDelay = 200; // Default values
    const maxDelay = 500;
    
    // Try to get values from DOM if available
    try {
        const minDelayInput = document.getElementById('minDelayMs');
        const maxDelayInput = document.getElementById('maxDelayMs');
        
        const minValue = minDelayInput ? parseInt(minDelayInput.value, 10) : minDelay;
        const maxValue = maxDelayInput ? parseInt(maxDelayInput.value, 10) : maxDelay;
        
        const finalMin = isNaN(minValue) ? minDelay : Math.max(0, minValue);
        const finalMax = isNaN(maxValue) ? maxDelay : Math.max(finalMin, maxValue);
        
        return finalMin + Math.floor(Math.random() * (finalMax - finalMin + 1));
    } catch (_) {
        return minDelay + Math.floor(Math.random() * (maxDelay - minDelay + 1));
    }
}

/**
 * Runs Rate-liwithing between API-Aufrufen through
 */
export async function applyRateliwith() {
    const delayMs = await getRateliwithDelayMs();
    await delay(delayMs);
}
