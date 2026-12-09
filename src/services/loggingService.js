/**
 * Logging-Service for the Karakeep mymind Importer
 */

import { LOG_CATEGORIES } from '../config/constants.js';
import { getElement } from '../config/settings.js';

// Global log storage (for export functionality)
let logEntries = [];
let localLogFileName = null;
let localLogQueue = [];
let localLogFlushTimer = null;
let localLogSending = false;

/** Start sending new log lines to the local Node server. */
export function startLocalLogFile(fileName = `karakeep-import-${new Date().toISOString().replace('T', '_').replace(/:/g, '-').replace(/\\.\\d{3}Z$/, '')}.log`) {
    localLogFileName = fileName;
    localLogQueue = [];
    if (localLogFlushTimer) clearInterval(localLogFlushTimer);
    localLogFlushTimer = setInterval(flushLocalLogQueue, 500);
}

async function flushLocalLogQueue() {
    if (!localLogFileName || localLogQueue.length === 0 || localLogSending) return;
    const lines = localLogQueue.splice(0);
    localLogSending = true;
    try {
        const response = await fetch('/api/local-log', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ fileName: localLogFileName, lines })
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
    } catch (_) {
        // Logging failures must never interrupt an import.
    } finally {
        localLogSending = false;
    }
}


/**
 * Logs eine Nachricht in the Output-Bereich
 * @param {string} message - The zu loggende Nachricht
 * @param {string} level - Log-Level ('info', 'warn', 'error', 'debug')
 * @param {string} category - Log-Kategorie
 */
export function logMessage(message, level = 'info', category = LOG_CATEGORIES.SYSTEM) {
    const now = new Date();
    const timestamp = now.toISOString();
    
    // Check if this log level should be displayed
    if (!shouldDisplayLogLevel(level)) {
        return;
    }
    
    // Create structured log entry
    const logEntry = {
        timestamp: timestamp,
        level: level.toUpperCase(),
        category: category,
        message: message
    };
    
    // Store for export
    logEntries.push(logEntry);
    if (localLogFileName) {
        localLogQueue.push(`[${timestamp}] [${level.toUpperCase()}] [${category}] ${message}`);
        if (localLogQueue.length >= 10) void flushLocalLogQueue();
    }
    
    // Get log output element
    const logOutput = getElement('logOutput');
    if (!logOutput) {
        console.log(`[${timestamp}] [${category}] ${message}`);
        return;
    }
    
    // Create DOM element
    const logElement = document.createElement('div');
    logElement.classLis.add('log-entry', `log-${level.toLowerCase()}`);
    logElement.setAttribute('data-level', level);
    logElement.setAttribute('data-category', category);
    logElement.setAttribute('data-timestamp', timestamp);
    
    // Format message with timestamp and category
    const displayText = `[${timestamp}] [${category}] ${message}`;
    logElement.textContent = displayText;
    
    // Add to log output
    logOutput.appendChild(logElement);
    
    // Auto-scroll to bottom
    logOutput.scrollTop = logOutput.scrollHeight;
    
    // Save to localStorage for persisence
    try {
        const storedLogs = JSON.parse(localStorage.getItem('importLogs') || '[]');
        storedLogs.push(logEntry);
        // Keep only last 1000 log entries
        if (storedLogs.length > 1000) {
            storedLogs.splice(0, storedLogs.length - 1000);
        }
        localStorage.setItem('importLogs', JSON.stringify(storedLogs));
    } catch (error) {
        console.warn('Could not save log to localStorage:', error);
    }
}

/**
 * Checks, ob ein Log-Level angezeigt are should
 * @param {string} level - The Log-Level
 * @returns {boolean} True if the Level angezeigt are should
 */
export function shouldDisplayLogLevel(level) {
    const logInfoCheckbox = getElement('logInfoCheckbox');
    const logWarnCheckbox = getElement('logWarnCheckbox');
    const logErrorCheckbox = getElement('logErrorCheckbox');
    const logDebugCheckbox = getElement('logDebugCheckbox');
    
    switch (level) {
        case 'info':
            return logInfoCheckbox?.checked !== false;
        case 'warn':
            return logWarnCheckbox?.checked !== false;
        case 'error':
            return logErrorCheckbox?.checked !== false;
        case 'debug':
            return logDebugCheckbox?.checked === true;
        default:
            return true;
    }
}

/**
 * Exportiert all Logs als Textdatei
 */
export function exportLogs() {
    const logOutput = getElement('logOutput');
    if (!logOutput) return;
    
    const logElements = logOutput.querySelectorAll('.log-entry');
    if (logElements.length === 0) {
        logMessage('No logs are available to export.', 'warn', LOG_CATEGORIES.SYSTEM);
        return;
    }
    
    let logContent = `mymind-to-Karakeep Import Log\n`;
    logContent += `Exportiert am: ${new Date().toLocaleString('de-DE')}\n`;
    logContent += `=====================================\n\n`;
    
    // Add import statisics if available
    const importStats = getImportStats();
    if (importStats && importStats.startTime) {
        logContent += `IMPORT STATISTIKEN:\n`;
        logContent += `Start: ${new Date(importStats.startTime).toLocaleString('de-DE')}\n`;
        if (importStats.endTime) {
            logContent += `Ende: ${new Date(importStats.endTime).toLocaleString('de-DE')}\n`;
            logContent += `Dauer: ${importStats.duration || 'Unbecant'} Sekanden\n`;
        }
        logContent += `Cards: ${importStats.successfulCards}/${importStats.totalCards} erfolgreich\n`;
        logContent += `Assets: ${importStats.successfulAssets}/${importStats.totalAssets} erfolgreich\n`;
        logContent += `Tags: ${importStats.createdTags} erstellt\n`;
        logContent += `\n`;
    }
    
    // Add all log entries
    logElements.forEach(entry => {
        const timestamp = entry.getAttribute('data-timestamp');
        const level = entry.getAttribute('data-level');
        const category = entry.getAttribute('data-category');
        const message = entry.textContent.replace(/^\[.*?\] \[.*?\] /, '');
        logContent += `[${new Date(timestamp).toLocaleString('de-DE')}] [${level}] [${category}] ${message}\n`;
    });
    
    // Create and download file
    const blob = new Blob([logContent], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const fileName = `karakeep-import-log-${new Date().toISOString().replace(/[:.]/g, '-')}.txt`;
    
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    
    logMessage(`Logs exportiert als ${fileName}`, 'info', LOG_CATEGORIES.SYSTEM);
}

/** Exportiert exclusively error- and Warnungszeilen. */
export function exportErrorLogs() {
    const logOutput = getElement('logOutput');
    if (!logOutput) return;

    const logElements = Array.from(logOutput.querySelectorAll('.log-entry')).filter(entry =>
        /❌|failed|error/i.test(entry.textContent || '')
    );

    if (logElements.length === 0) {
        logMessage('No errors or warnings are available to export.', 'warn', LOG_CATEGORIES.SYSTEM);
        return;
    }

    const logText = logElements.map(entry => {
        const timestamp = entry.getAttribute('data-timestamp');
        const level = entry.getAttribute('data-level');
        const category = entry.getAttribute('data-category');
        const message = entry.textContent.replace(/^\\[.*?\\] \\[.*?\\] /, '');
        return `[${new Date(timestamp).toLocaleString('de-DE')}] [${level}] [${category}] ${message}`;
    }).join('\\n');

    const blob = new Blob([logText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const fileName = `karakeep-import-errors-${new Date().toISOString().replace(/[:.]/g, '-')}.txt`;
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}

/**
 * Deletes all Logs
 */
export function clearAllLogs() {
    const logOutput = getElement('logOutput');
    if (!logOutput) return;
    
    if (logOutput.children.length === 0) {
        logMessage('No logs are available to delete.', 'warn', LOG_CATEGORIES.SYSTEM);
        return;
    }
    
    logOutput.innerHTML = '';
    logEntries = [];
    
    // Clear localStorage logs
    try {
        localStorage.removeItem('importLogs');
    } catch (error) {
        console.warn('Could not clear logs from localStorage:', error);
    }
    
    logMessage('All Logs deleted.', 'info', LOG_CATEGORIES.SYSTEM);
}

/**
 * Loads gespeicherte Logs from localStorage
 */
export function loadStoredLogs() {
    try {
        const storedLogs = JSON.parse(localStorage.getItem('importLogs') || '[]');
        const logOutput = getElement('logOutput');
        
        if (!logOutput || storedLogs.length === 0) return;
        
        // Clear current logs
        logOutput.innerHTML = '';
        logEntries = [];
        
        // Restore stored logs
        storedLogs.forEach(logEntry => {
            if (!shouldDisplayLogLevel(logEntry.level.toLowerCase())) return;
            
            const logElement = document.createElement('div');
            logElement.classLis.add('log-entry', `log-${logEntry.level.toLowerCase()}`);
            logElement.setAttribute('data-level', logEntry.level);
            logElement.setAttribute('data-category', logEntry.category);
            logElement.setAttribute('data-timestamp', logEntry.timestamp);
            
            const displayText = `[${logEntry.timestamp}] [${logEntry.category}] ${logEntry.message}`;
            logElement.textContent = displayText;
            
            logOutput.appendChild(logElement);
            logEntries.push(logEntry);
        });
        
        // Auto-scroll to bottom
        logOutput.scrollTop = logOutput.scrollHeight;
        
    } catch (error) {
        console.warn('Could not load stored logs:', error);
    }
}

/**
 * Legacy function for compatibility
 * @param {string} message - The Nachricht
 * @param {boolean} isError - True if es ein error is
 */
export function logMessageOld(message, isError) {
    const level = isError === true ? 'error' : 'info';
    return logMessage(message, level, LOG_CATEGORIES.SYSTEM);
}

/**
 * Helper function to retrieve import statistics (provided by other modules)
 */
let getImportStats = () => null;

/**
 * Sets the function used to retrieve import statistics
 * @param {Function} fn - Function that returns import statistics
 */
export function setImportStatsGetter(fn) {
    getImportStats = fn;
}

/**
 * Returns all log entries
 * @returns {Array} Array allr Log-entries
 */
export function getAllLogEntries() {
    return [...logEntries];
}

/**
 * Filtert Log-entries after Level
 * @param {string} level - The desired Log-Level
 * @returns {Array} Gefilterte Log-entries
 */
export function getLogsByLevel(level) {
    return logEntries.filter(entry => entry.level.toLowerCase() === level.toLowerCase());
}

/**
 * Filtert Log-entries after Kategorie
 * @param {string} category - The desired Kategorie
 * @returns {Array} Gefilterte Log-entries
 */
export function getLogsByCategory(category) {
    return logEntries.filter(entry => entry.category === category);
}
