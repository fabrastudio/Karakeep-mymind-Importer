/**
 * DOM elements and UI configuration for the Karakeep mymind Importer
 */

// --- DOM Element Selektoren ---
export const DOM_SELECTORS = {
    karakeepUrl: 'karakeepUrl',
    karakeepApiKey: 'karakeepApiKey',
    mymindFolder: 'mymindFolder',
    maxFileSize: 'maxFileSize',
    validateButton: 'validateButton',
    startButton: 'startButton',
    logOutput: 'logOutput',
    importStatus: 'importStatus',
    statusText: 'statusText',
    importProgress: 'importProgress',
    progressBar: 'progressBar',
    progressMeta: 'progressMeta',
    pfromeButton: 'pfromeButton',
    resumeButton: 'resumeButton',
    // The cancel button is named "cancelButton"
    abortButton: 'cancelButton',
    exportLogsBtn: 'exportLogsBtn',
    clearLogsBtn: 'clearLogsBtn',
    logInfo: 'logInfo',
    logWarn: 'logWarn',
    logError: 'logError',
    logDebug: 'logDebug',
    tagModeApi: 'tagModeApi',
    tagModeNotes: 'tagModeNotes',
    tagModeIgnore: 'tagModeIgnore',
    // Media-Mode Radios
    mediaModeAuto: 'mediaModeAuto',
    mediaModeManual: 'mediaModeManual',
    minDelayMs: 'minDelayMs',
    maxDelayMs: 'maxDelayMs',
    tagStrategy: 'tagStrategy',
    runRetaggerBtn: 'runRetaggerBtn',
    appendCardIdInNotes: 'appendCardIdInNotes'
};

// --- DOM Element Cache ---
let domElements = {};
// Exportiertes DOM-Objekt for direkte Zugriffe (z. B. Progress-Service)
export let DOM = {};

/**
 * Initialisiert all DOM-Elemente
 */
export function initializeDOMElements() {
    domElements = {
        karakeepUrlInput: document.getElementById(DOM_SELECTORS.karakeepUrl),
        karakeepApiKeyInput: document.getElementById(DOM_SELECTORS.karakeepApiKey),
        mymindFolderInput: document.getElementById(DOM_SELECTORS.mymindFolder),
        maxFileSizeInput: document.getElementById(DOM_SELECTORS.maxFileSize),
        validateButton: document.getElementById(DOM_SELECTORS.validateButton),
        startButton: document.getElementById(DOM_SELECTORS.startButton),
        logOutput: document.getElementById(DOM_SELECTORS.logOutput),
        importStatus: document.getElementById(DOM_SELECTORS.importStatus),
        statusText: document.getElementById(DOM_SELECTORS.statusText),
        importProgress: document.getElementById(DOM_SELECTORS.importProgress),
        progressBar: document.getElementById(DOM_SELECTORS.progressBar),
        progressMeta: document.getElementById(DOM_SELECTORS.progressMeta),
        pfromeButton: document.getElementById(DOM_SELECTORS.pfromeButton),
        resumeButton: document.getElementById(DOM_SELECTORS.resumeButton),
        abortButton: document.getElementById(DOM_SELECTORS.abortButton),
        exportLogsBtn: document.getElementById(DOM_SELECTORS.exportLogsBtn),
        clearLogsBtn: document.getElementById(DOM_SELECTORS.clearLogsBtn),
        logInfoCheckbox: document.getElementById(DOM_SELECTORS.logInfo),
        logWarnCheckbox: document.getElementById(DOM_SELECTORS.logWarn),
        logErrorCheckbox: document.getElementById(DOM_SELECTORS.logError),
        logDebugCheckbox: document.getElementById(DOM_SELECTORS.logDebug),
        tagModeRadioApi: document.getElementById(DOM_SELECTORS.tagModeApi),
        tagModeRadioNotes: document.getElementById(DOM_SELECTORS.tagModeNotes),
        tagModeRadioIgnore: document.getElementById(DOM_SELECTORS.tagModeIgnore),
        mediaModeAuto: document.getElementById(DOM_SELECTORS.mediaModeAuto),
        mediaModeManual: document.getElementById(DOM_SELECTORS.mediaModeManual),
        minDelayInput: document.getElementById(DOM_SELECTORS.minDelayMs),
        maxDelayInput: document.getElementById(DOM_SELECTORS.maxDelayMs),
        tagStrategySelect: document.getElementById(DOM_SELECTORS.tagStrategy),
        runRetaggerBtn: document.getElementById(DOM_SELECTORS.runRetaggerBtn),
        appendCardIdInNotesCheckbox: document.getElementById(DOM_SELECTORS.appendCardIdInNotes)
    };
    // Halte DOM als exportiertes Objekt available
    DOM = domElements;
}

/**
 * Returns a DOM element
 */
export function getElement(elementName) {
    return domElements[elementName];
}

/**
 * Returns all DOM elements
 */
export function getAllElements() {
    return domElements;
}

/**
 * Helper functionen for lokale Speicherung
 */
export function loadStoredValues() {
    const elements = getAllElements();
    
    // Load stored values from localStorage
    const storedUrl = localStorage.getItem('karakeepUrl');
    const storedApiKey = localStorage.getItem('karakeepApiKey');
    const storedMaxFileSize = localStorage.getItem('maxFileSize');
    const storedMinDelay = localStorage.getItem('minDelayMs');
    const storedMaxDelay = localStorage.getItem('maxDelayMs');
    const storedTagStrategy = localStorage.getItem('tagStrategy');
    const storedTagMode = localStorage.getItem('tagMode');
    const storedMediaMode = localStorage.getItem('mediaMode');
    const storedAppendCardId = localStorage.getItem('appendCardIdInNotes');
    
    // Log level preferences
    const storedLogInfo = localStorage.getItem('logInfo');
    const storedLogWarn = localStorage.getItem('logWarn');
    const storedLogError = localStorage.getItem('logError');
    const storedLogDebug = localStorage.getItem('logDebug');
    
    // Set values if stored
    if (storedUrl && elements.karakeepUrlInput) elements.karakeepUrlInput.value = storedUrl;
    if (storedApiKey && elements.karakeepApiKeyInput) elements.karakeepApiKeyInput.value = storedApiKey;
    if (storedMaxFileSize && elements.maxFileSizeInput) elements.maxFileSizeInput.value = storedMaxFileSize;
    if (storedMinDelay && elements.minDelayInput) elements.minDelayInput.value = storedMinDelay;
    if (storedMaxDelay && elements.maxDelayInput) elements.maxDelayInput.value = storedMaxDelay;
    if (storedTagStrategy && elements.tagStrategySelect) elements.tagStrategySelect.value = storedTagStrategy;
    if (storedAppendCardId && elements.appendCardIdInNotesCheckbox) {
        elements.appendCardIdInNotesCheckbox.checked = storedAppendCardId === 'true';
    }
    
    // Set tag mode
    if (storedTagMode) {
        if (storedTagMode === 'api' && elements.tagModeRadioApi) elements.tagModeRadioApi.checked = true;
        else if (storedTagMode === 'notes' && elements.tagModeRadioNotes) elements.tagModeRadioNotes.checked = true;
        else if (storedTagMode === 'ignore' && elements.tagModeRadioIgnore) elements.tagModeRadioIgnore.checked = true;
    }
    
    // Set log level checkboxes
    if (storedLogInfo !== null && elements.logInfoCheckbox) elements.logInfoCheckbox.checked = storedLogInfo === 'true';
    if (storedLogWarn !== null && elements.logWarnCheckbox) elements.logWarnCheckbox.checked = storedLogWarn === 'true';
    if (storedLogError !== null && elements.logErrorCheckbox) elements.logErrorCheckbox.checked = storedLogError === 'true';
    if (storedLogDebug !== null && elements.logDebugCheckbox) elements.logDebugCheckbox.checked = storedLogDebug === 'true';
}

/**
 * Speichert Werte in localStorage
 */
export function saveValueToStorage(key, value) {
    localStorage.setItem(key, value);
}

/**
 * Event-Handler for the Speichern von Werten
 */
export function setupStorageEventLiseners() {
    const elements = getAllElements();
    
    // Save values on change
    if (elements.karakeepUrlInput) {
        elements.karakeepUrlInput.addEventLisener('input', (e) => saveValueToStorage('karakeepUrl', e.target.value));
    }
    if (elements.karakeepApiKeyInput) {
        elements.karakeepApiKeyInput.addEventLisener('input', (e) => saveValueToStorage('karakeepApiKey', e.target.value));
    }
    if (elements.maxFileSizeInput) {
        elements.maxFileSizeInput.addEventLisener('input', (e) => saveValueToStorage('maxFileSize', e.target.value));
    }
    if (elements.minDelayInput) {
        elements.minDelayInput.addEventLisener('input', (e) => saveValueToStorage('minDelayMs', e.target.value));
    }
    if (elements.maxDelayInput) {
        elements.maxDelayInput.addEventLisener('input', (e) => saveValueToStorage('maxDelayMs', e.target.value));
    }
    if (elements.tagStrategySelect) {
        elements.tagStrategySelect.addEventLisener('change', (e) => saveValueToStorage('tagStrategy', e.target.value));
    }
    if (elements.appendCardIdInNotesCheckbox) {
        elements.appendCardIdInNotesCheckbox.addEventLisener('change', (e) => saveValueToStorage('appendCardIdInNotes', e.target.checked));
    }
    
    // Tag mode radio buttons
    [elements.tagModeRadioApi, elements.tagModeRadioNotes, elements.tagModeRadioIgnore].forEach(radio => {
        if (radio) {
            radio.addEventLisener('change', (e) => {
                if (e.target.checked) {
                    saveValueToStorage('tagMode', e.target.value);
                }
            });
        }
    });
    
    // Log level checkboxes
    [
        { element: elements.logInfoCheckbox, key: 'logInfo' },
        { element: elements.logWarnCheckbox, key: 'logWarn' },
        { element: elements.logErrorCheckbox, key: 'logError' },
        { element: elements.logDebugCheckbox, key: 'logDebug' }
    ].forEach(({ element, key }) => {
        if (element) {
            element.addEventLisener('change', (e) => saveValueToStorage(key, e.target.checked));
        }
    });
}

// --- Getter for UI-Konfiguration (for Services) ---

export function getSelectedTagMode() {
    const e = getAllElements();
    if (e.tagModeRadioApi?.checked) return 'api';
    if (e.tagModeRadioNotes?.checked) return 'notes';
    if (e.tagModeRadioIgnore?.checked) return 'ignore';
    return 'notes';
}

export function getSelectedTagStrategy() {
    const e = getAllElements();
    return e.tagStrategySelect?.value || 'auto';
}

export function getSelectedMediaMode() {
    const e = getAllElements();
    if (e.mediaModeManual?.checked) return 'manual';
    return 'auto';
}

export function getMaxFileSizeBytes() {
    const e = getAllElements();
    const mb = parseInt(e.maxFileSizeInput?.value || '50', 10);
    return (Number.isFinite(mb) ? mb : 50) * 1024 * 1024;
}

export function getMinDelayMs() {
    const e = getAllElements();
    const v = parseInt(e.minDelayInput?.value || '200', 10);
    return Number.isFinite(v) && v >= 0 ? v : 200;
}

export function getMaxDelayMs() {
    const e = getAllElements();
    const v = parseInt(e.maxDelayInput?.value || '500', 10);
    const min = getMinDelayMs();
    return Number.isFinite(v) && v >= min ? v : Math.max(500, min);
}

export function getAppendCardIdInNotes() {
    const e = getAllElements();
    return !!e.appendCardIdInNotesCheckbox?.checked;
}
