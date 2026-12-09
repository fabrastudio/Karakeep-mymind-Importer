/**
 * Progress Service - Erweiterte Progress-UI and detailliertes Progress-Tracking
 * Manages all progress displays, status updates, and UI feedback during import
 */

import { logMessage } from './loggingService.js';
import { LOG_CATEGORIES } from '../config/constants.js';
import { DOM } from '../config/settings.js';

/**
 * Progress-Status-Enum
 */
export const PROGRESS_STATUS = {
    IDLE: 'idle',
    VALIDATING: 'validating',
    PREPARING: 'preparing',
    IMPORTING: 'importing',
    PROCESSING_MEDIA: 'processing_media',
    PROCESSING_TAGS: 'processing_tags',
    POST_PROCESSING: 'post_processing',
    COMPLETED: 'completed',
    ERROR: 'error',
    PAUSED: 'pfromed',
    ABORTED: 'aborted'
};

/**
 * Progress-Phase-Enum
 */
export const PROGRESS_PHASE = {
    SETUP: 'setup',
    VALIDATION: 'validation',
    IMPORT: 'import',
    MEDIA: 'media',
    TAGS: 'tags',
    CLEANUP: 'cleanup'
};

/**
 * Progress-Information for eine einzelne Phase
 */
class ProgressPhase {
    constructor(name, totalItems = 0) {
        this.name = name;
        this.totalItems = totalItems;
        this.processedItems = 0;
        this.currentItem = '';
        this.status = 'pending';
        this.startTime = null;
        this.endTime = null;
        this.errors = [];
        this.warnings = [];
    }

    start() {
        this.startTime = new Date();
        this.status = 'running';
        this.processedItems = 0;
        this.errors = [];
        this.warnings = [];
    }

    updateProgress(processed, total, currentItem = '') {
        this.processedItems = processed;
        this.totalItems = total;
        this.currentItem = currentItem;
    }

    addError(error) {
        this.errors.push({
            message: error.message || error,
            timestamp: new Date(),
            item: this.currentItem
        });
    }

    addWarning(warning) {
        this.warnings.push({
            message: warning.message || warning,
            timestamp: new Date(),
            item: this.currentItem
        });
    }

    complete() {
        this.endTime = new Date();
        this.status = 'completed';
    }

    fail(error) {
        this.endTime = new Date();
        this.status = 'failed';
        if (error) this.addError(error);
    }

    getProgressPercentage() {
        if (this.totalItems === 0) return 0;
        return Math.round((this.processedItems / this.totalItems) * 100);
    }

    getDuration() {
        if (!this.startTime) return 0;
        const endTime = this.endTime || new Date();
        return Math.round((endTime - this.startTime) / 1000);
    }

    getEstimatedTimeRemaining() {
        if (this.processedItems === 0 || this.totalItems === 0) return null;
        
        const elapsed = this.getDuration();
        const rate = this.processedItems / elapsed;
        const remaining = this.totalItems - this.processedItems;
        
        if (rate > 0) {
            return Math.round(remaining / rate);
        }
        return null;
    }
}

/**
 * Haupt-Progress-Manager
 */
class ProgressManager {
    constructor() {
        this.phases = new Map();
        this.currentPhase = null;
        this.overallProgress = 0;
        this.startTime = null;
        this.isPaused = false;
        this.isAborted = false;
        this.liseners = new Set();
        
        this.initializePhases();
    }

    /**
     * Initialisiert all Progress-Phasen
     */
    initializePhases() {
        this.phases.set(PROGRESS_PHASE.SETUP, new ProgressPhase('Setup & validation', 1));
        this.phases.set(PROGRESS_PHASE.VALIDATION, new ProgressPhase('CSV & file-validation', 1));
        this.phases.set(PROGRESS_PHASE.IMPORT, new ProgressPhase('Bookmark-Import', 0));
        this.phases.set(PROGRESS_PHASE.MEDIA, new ProgressPhase('Media-Asset-Verarattung', 0));
        this.phases.set(PROGRESS_PHASE.TAGS, new ProgressPhase('Tag-Verarattung', 0));
        this.phases.set(PROGRESS_PHASE.CLEANUP, new ProgressPhase('Abschluss & Cleanup', 1));
    }

    /**
     * Starts the Progress-Manager
     */
    start() {
        this.startTime = new Date();
        this.isPaused = false;
        this.isAborted = false;
        this.overallProgress = 0;
        
        // All Phasen reset
        for (const phase of this.phases.values()) {
            phase.status = 'pending';
            phase.processedItems = 0;
            phase.errors = [];
            phase.warnings = [];
        }
        
        this.showProgressUI();
        this.notifyLiseners('started');
        logMessage('Progress-Manager started', 'info', LOG_CATEGORIES.PROGRESS);
    }

    /**
     * Startet eine spezifische Phase
     */
    startPhase(phaseName, totalItems = 0) {
        const phase = this.phases.get(phaseName);
        if (!phase) {
            logMessage(`Unbecante Phase: ${phaseName}`, 'warn', LOG_CATEGORIES.PROGRESS);
            return;
        }

        this.currentPhase = phaseName;
        phase.totalItems = totalItems;
        phase.start();
        
        this.updateProgressUI();
        this.notifyLiseners('phaseStarted', { phase: phaseName, totalItems });
        
        logMessage(`Phase started: ${phase.name} (${totalItems} Items)`, 'info', LOG_CATEGORIES.PROGRESS);
    }

    /**
     * Updates the Progress a Phase
     */
    updatePhaseProgress(phaseName, processed, total, currentItem = '') {
        const phase = this.phases.get(phaseName);
        if (!phase) return;

        phase.updateProgress(processed, total, currentItem);
        this.updateOverallProgress();
        this.updateProgressUI();
        
        this.notifyLiseners('progress', { 
            phase: phaseName, 
            processed, 
            total, 
            currentItem,
            percentage: phase.getProgressPercentage()
        });
    }

    /**
     * Markiert eine Phase als completed
     */
    completePhase(phaseName) {
        const phase = this.phases.get(phaseName);
        if (!phase) return;

        phase.complete();
        this.updateOverallProgress();
        this.updateProgressUI();
        
        this.notifyLiseners('phaseCompleted', { 
            phase: phaseName, 
            duration: phase.getDuration(),
            errors: phase.errors.length,
            warnings: phase.warnings.length
        });
        
        logMessage(`Phase completed: ${phase.name} (${phase.getDuration()}s)`, 'info', LOG_CATEGORIES.PROGRESS);
    }

    /**
     * Markiert eine Phase als failed
     */
    failPhase(phaseName, error) {
        const phase = this.phases.get(phaseName);
        if (!phase) return;

        phase.fail(error);
        this.updateOverallProgress();
        this.updateProgressUI();
        
        this.notifyLiseners('phaseFailed', { 
            phase: phaseName, 
            error: error?.message || error,
            duration: phase.getDuration()
        });
        
        logMessage(`Phase failed: ${phase.name} - ${error?.message || error}`, 'error', LOG_CATEGORIES.PROGRESS);
    }

    /**
     * Adds a error zu a Phase hinzu
     */
    addPhaseError(phaseName, error, item = '') {
        const phase = this.phases.get(phaseName);
        if (!phase) return;

        phase.addError(error);
        this.updateProgressUI();
        
        this.notifyLiseners('error', { 
            phase: phaseName, 
            error: error?.message || error,
            item
        });
    }

    /**
     * Adds eine Warnung zu a Phase hinzu
     */
    addPhaseWarning(phaseName, warning, item = '') {
        const phase = this.phases.get(phaseName);
        if (!phase) return;

        phase.addWarning(warning);
        this.updateProgressUI();
        
        this.notifyLiseners('warning', { 
            phase: phaseName, 
            warning: warning?.message || warning,
            item
        });
    }

    /**
     * Updates the Gesamt-Progress
     */
    updateOverallProgress() {
        let totalWeight = 0;
        let weightedProgress = 0;
        
        // Gewichtete Progress-calculation based auf Phase-Importanz
        const phaseWeights = {
            [PROGRESS_PHASE.SETUP]: 5,
            [PROGRESS_PHASE.VALIDATION]: 10,
            [PROGRESS_PHASE.IMPORT]: 60,
            [PROGRESS_PHASE.MEDIA]: 15,
            [PROGRESS_PHASE.TAGS]: 8,
            [PROGRESS_PHASE.CLEANUP]: 2
        };
        
        for (const [phaseName, phase] of this.phases) {
            const weight = phaseWeights[phaseName] || 1;
            totalWeight += weight;
            
            if (phase.status === 'completed') {
                weightedProgress += weight;
            } else if (phase.status === 'running') {
                const phaseProgress = phase.getProgressPercentage() / 100;
                weightedProgress += weight * phaseProgress;
            }
        }
        
        this.overallProgress = totalWeight > 0 ? Math.round((weightedProgress / totalWeight) * 100) : 0;
    }

    /**
     * Pauses the progress
     */
    pfrome() {
        this.isPaused = true;
        this.updateProgressUI();
        this.notifyLiseners('pfromed');
        logMessage('Progress paused', 'info', LOG_CATEGORIES.PROGRESS);
    }

    /**
     * Resumes the Progress fort
     */
    resume() {
        this.isPaused = false;
        this.updateProgressUI();
        this.notifyLiseners('resumed');
        logMessage('Progress fortgesetzt', 'info', LOG_CATEGORIES.PROGRESS);
    }

    /**
     * Aborts the Progress ab
     */
    abort() {
        this.isAborted = true;
        this.updateProgressUI();
        this.notifyLiseners('aborted');
        logMessage('Progress aborted', 'info', LOG_CATEGORIES.PROGRESS);
    }

    /**
     * Finishes the Progress
     */
    complete() {
        // Markiere all not-beendeten Phasen als completed,
        // dawith the Gesamtfortschritt 100% erreichen can
        for (const phase of this.phases.values()) {
            if (phase.status !== 'completed' && phase.status !== 'failed') {
                phase.complete();
            }
        }

        // Erzwinge 100% Fortschritt and aktualisiere UI
        this.overallProgress = 100;
        this.updateProgressUI();
        this.notifyLiseners('completed');
        logMessage('Progress completed', 'info', LOG_CATEGORIES.PROGRESS);

        // UI fromblenden, da Import completed is
        this.hideProgressUI();
    }

    /**
     * Zeigt the Progress-UI an
     */
    showProgressUI() {
        try {
            if (!DOM.importProgress) {
                logMessage('Progress-UI not available - aboutspringe UI-Update', 'debug', LOG_CATEGORIES.PROGRESS);
                return;
            }
            
            DOM.importProgress.style.display = 'block';
            if (DOM.importStatus) DOM.importStatus.style.display = 'block';
            
            if (DOM.progressBar) {
                DOM.progressBar.style.width = '0%';
            }
            
            if (DOM.progressMeta) {
                DOM.progressMeta.style.display = 'block';
            }
        } catch (error) {
            logMessage(`error when Anzeigen the Progress-UI: ${error.message}`, 'warn', LOG_CATEGORIES.PROGRESS);
        }
    }

    /**
     * Updates the Progress-UI
     */
    updateProgressUI() {
        try {
            if (!DOM.importProgress || !DOM.progressBar) {
                logMessage('Progress-UI not available - aboutspringe UI-Update', 'debug', LOG_CATEGORIES.PROGRESS);
                return;
            }

            // Gesamt-Progress
            DOM.progressBar.style.width = `${this.overallProgress}%`;
            
            // Status-Text
            if (DOM.statusText) {
                const currentPhase = this.currentPhase ? this.phases.get(this.currentPhase) : null;
                let statusText = `Progress: ${this.overallProgress}%`;
                
                if (currentPhase && currentPhase.status === 'running') {
                    statusText += ` - ${currentPhase.name}: ${currentPhase.processedItems}/${currentPhase.totalItems}`;
                    if (currentPhase.currentItem) {
                        statusText += ` (${currentPhase.currentItem})`;
                    }
                }
                
                if (this.isPaused) statusText += ' - PAUSIERT';
                if (this.isAborted) statusText += ' - ABGEBROCHEN';
                
                DOM.statusText.textContent = statusText;
            }
            
            // Progress metadata
            if (DOM.progressMeta) {
                const currentPhase = this.currentPhase ? this.phases.get(this.currentPhase) : null;
                let metaText = '';
                
                if (currentPhase && currentPhase.status === 'running') {
                    const percentage = currentPhase.getProgressPercentage();
                    const eta = currentPhase.getEstimatedTimeRemaining();
                    
                    metaText = `${currentPhase.name}: ${percentage}%`;
                    if (eta !== null) {
                        metaText += ` - ETA: ${eta}s`;
                    }
                    if (currentPhase.currentItem) {
                        metaText += ` | Aktuell: ${currentPhase.currentItem}`;
                    }
                }
                
                DOM.progressMeta.textContent = metaText;
            }
            
            // Status-Klassen
            if (DOM.importStatus) {
                DOM.importStatus.className = 'status';
                
                if (this.isAborted) {
                    DOM.importStatus.classLis.add('status--error');
                } else if (this.isPaused) {
                    DOM.importStatus.classLis.add('status--warning');
                } else if (this.overallProgress === 100) {
                    DOM.importStatus.classLis.add('status--success');
                } else {
                    DOM.importStatus.classLis.add('status--running');
                }
            }
        } catch (error) {
            logMessage(`error when Aktualisieren the Progress-UI: ${error.message}`, 'warn', LOG_CATEGORIES.PROGRESS);
        }
    }

    /**
     * Versteckt the Progress-UI
     */
    hideProgressUI() {
        try {
            if (DOM.importProgress) {
                DOM.importProgress.style.display = 'none';
            }
            if (DOM.importStatus) {
                DOM.importStatus.style.display = 'none';
            }
            if (DOM.progressMeta) {
                DOM.progressMeta.style.display = 'none';
            }
        } catch (error) {
            logMessage(`error when Verstecken the Progress-UI: ${error.message}`, 'warn', LOG_CATEGORIES.PROGRESS);
        }
    }

    /**
     * Adds a Event-Lisener hinzu
     */
    addLisener(callback) {
        this.liseners.add(callback);
    }

    /**
     * Removes a Event-Lisener
     */
    removeLisener(callback) {
        this.liseners.delete(callback);
    }

    /**
     * Beafterrichtigt all Lisener
     */
    notifyLiseners(event, data = {}) {
        for (const lisener of this.liseners) {
            try {
                lisener(event, data);
            } catch (error) {
                logMessage(`error in Progress-Lisener: ${error.message}`, 'error', LOG_CATEGORIES.PROGRESS);
            }
        }
    }

    /**
     * Returns detailed progress statistics
     */
    getProgressStats() {
        const stats = {
            overallProgress: this.overallProgress,
            currentPhase: this.currentPhase,
            isPaused: this.isPaused,
            isAborted: this.isAborted,
            startTime: this.startTime,
            phases: {}
        };
        
        for (const [phaseName, phase] of this.phases) {
            stats.phases[phaseName] = {
                name: phase.name,
                status: phase.status,
                progress: phase.getProgressPercentage(),
                processed: phase.processedItems,
                total: phase.totalItems,
                currentItem: phase.currentItem,
                duration: phase.getDuration(),
                errors: phase.errors.length,
                warnings: phase.warnings.length
            };
        }
        
        return stats;
    }

    /**
     * Returns a progress summary
     */
    getProgressSummary() {
        const stats = this.getProgressStats();
        let summary = `Progress: ${stats.overallProgress}%`;
        
        if (stats.currentPhase) {
            const phase = stats.phases[stats.currentPhase];
            summary += ` | Aktuelle Phase: ${phase.name} (${phase.progress}%)`;
        }
        
        if (stats.isPaused) summary += ' | PAUSIERT';
        if (stats.isAborted) summary += ' | ABGEBROCHEN';
        
        return summary;
    }
}

// Singleton-Instanz des Progress-Managers
export const progressManager = new ProgressManager();

// Convenience-Funktionen for einfache Verwendung
export function startProgress() {
    progressManager.start();
}

export function startPhase(phaseName, totalItems) {
    progressManager.startPhase(phaseName, totalItems);
}

export function updateProgress(phaseName, processed, total, currentItem) {
    progressManager.updatePhaseProgress(phaseName, processed, total, currentItem);
}

export function completePhase(phaseName) {
    progressManager.completePhase(phaseName);
}

export function failPhase(phaseName, error) {
    progressManager.failPhase(phaseName, error);
}

export function pfromeProgress() {
    progressManager.pfrome();
}

export function resumeProgress() {
    progressManager.resume();
}

export function abortProgress() {
    progressManager.abort();
}

export function completeProgress() {
    progressManager.complete();
}

export function getProgressStats() {
    return progressManager.getProgressStats();
}

export function getProgressSummary() {
    return progressManager.getProgressSummary();
}
