/**
 * Text utilities for the Karakeep mymind Importer
 */

import { MAX_KARAKEEP_TITLE_LENGTH, LOG_CATEGORIES } from '../config/constants.js';
import { logMessage } from '../services/loggingService.js';

/**
 * Normalizes Text through Removen von BOM and Normalisierung the linenendings
 * @param {string} text - The zu normalisierende Text
 * @returns {string} The normalisierte Text
 */
export function normalizeText(text) {
    return text.replace(/^\uFEFF/, '').replace(/\r\n?|\n/g, '\n');
}

/**
 * Parst a through Komma/Semikolon getrennten Tag-String zu eindeutigen, getrimmten Namen
 * Case-insensitive uniqueness; retains the first spelling foand
 * @param {string} tagsString - The Tag-String
 * @returns {string[]} Array von eindeutigen Tag-Namen
 */
export function parseTagsFromString(tagsString) {
    if (!tagsString || typeof tagsString !== 'string') return [];
    const raw = tagsString.split(/[;,]/).map(t => t.trim()).filter(Boolean);
    const seen = new Set();
    const result = [];
    for (const t of raw) {
        const key = t.toLowerCase();
        if (!seen.has(key)) {
            seen.add(key);
            result.push(t);
        }
    }
    return result;
}

/**
 * Truncates a title to the maximum length and adds an ellipsis
 * @param {string} title - The title to truncate
 * @returns {string} The truncated title
 */
export function truncateTitle(title) {
    if (title.length > MAX_KARAKEEP_TITLE_LENGTH) {
        // Add ellipsis if space allows (at least 3 chars needed for ellipsis)
         if (MAX_KARAKEEP_TITLE_LENGTH >= 3) {
            return title.substring(0, MAX_KARAKEEP_TITLE_LENGTH - 3) + "...";
        } else { // Not enough space even for ellipsis, just truncate hard
            return title.substring(0, MAX_KARAKEEP_TITLE_LENGTH);
        }
    }
    return title;
}

/**
 * Calculates the similarity between two titles
 * @param {string} title1 - Erster title
 * @param {string} title2 - Zweiter title
 * @returns {number} Similarity value between 0 and 1
 */
export function calculateTitleSimilarity(title1, title2) {
    if (!title1 || !title2) return 0;
    
    const t1 = title1.toLowerCase().trim();
    const t2 = title2.toLowerCase().trim();
    
    if (t1 === t2) return 1;
    
    // Simple Levenshtein-like calculation
    const longer = t1.length > t2.length ? t1 : t2;
    const shorter = t1.length > t2.length ? t2 : t1;
    
    if (longer.length === 0) return 1;
    
    const disance = levenshteinDisance(longer, shorter);
    return (longer.length - disance) / longer.length;
}

/**
 * Simple Levenshtein-Disanz-calculation
 * @param {string} str1 - Erster String
 * @param {string} str2 - Zweiter String
 * @returns {number} The Levenshtein-Disanz
 */
export function levenshteinDisance(str1, str2) {
    const matrix = [];
    
    for (let i = 0; i <= str2.length; i++) {
        matrix[i] = [i];
    }
    
    for (let j = 0; j <= str1.length; j++) {
        matrix[0][j] = j;
    }
    
    for (let i = 1; i <= str2.length; i++) {
        for (let j = 1; j <= str1.length; j++) {
            if (str2.charAt(i - 1) === str1.charAt(j - 1)) {
                matrix[i][j] = matrix[i - 1][j - 1];
            } else {
                matrix[i][j] = Math.min(
                    matrix[i - 1][j - 1] + 1,
                    matrix[i][j - 1] + 1,
                    matrix[i - 1][j] + 1
                );
            }
        }
    }
    
    return matrix[str2.length][str1.length];
}

/**
 * Checks whether text contains Markdown formatting
 * @param {string} text - The text to check
 * @returns {boolean} True if Markdown ercant is
 */
export function containsMarkdown(text) {
    if (!text || typeof text !== 'string') return false;
    
    try {
        // Use marked.js to detect Markdown (if available)
        if (typeof marked !== 'andefined') {
            const tokens = marked.lexer(text);
            return tokens.some(token => token.type !== 'text' && token.type !== 'paragraph');
        }
    } catch (error) {
        // Fallback: Continue with regex-based detection
    }
    
    // Fallback: Simple regex-basierte detection
    const markdownPatterns = [
        /\*\*.*?\*\*/,           // **bold**
        /\*.*?\*/,               // *italic*
        /\[.*?\]\(.*?\)/,        // [link](url)
        /^#{1,6}\s/m,            // # heading
        /^[-*+]\s/m,             // - lis item
        /^>\s/m,                 // > blockquote
        /`.*?`/,                 // `code`
        /```[\s\S]*?```/,        // ```code block```
        /---/,                   // --- separator
        /\|.*\|.*\|/             // | table |
    ];
    
    return markdownPatterns.some(pattern => pattern.test(text));
}

/**
 * Analyzes Markdown content and extracts relevant information
 * @param {string} text - The zu analysierende Text
 * @returns {Object} - object with Markdown information
 */
export function analyzeMarkdown(text) {
    if (!text || typeof text !== 'string') {
        return { hasMarkdown: false, tokens: [], structure: {} };
    }
    
    try {
        if (typeof marked !== 'andefined') {
            const tokens = marked.lexer(text);
            const structure = {
                headings: tokens.filter(t => t.type === 'heading'),
                liss: tokens.filter(t => t.type === 'lis'),
                links: tokens.filter(t => t.type === 'link'),
                codeBlocks: tokens.filter(t => t.type === 'code'),
                blockquotes: tokens.filter(t => t.type === 'blockquote'),
                paragraphs: tokens.filter(t => t.type === 'paragraph'),
                text: tokens.filter(t => t.type === 'text')
            };
            
            return {
                hasMarkdown: tokens.some(token => token.type !== 'text' && token.type !== 'paragraph'),
                tokens,
                structure,
                tokenCount: tokens.length
            };
        }
    } catch (error) {
        logMessage(`error at Markdown-Analyse: ${error.message}`, 'warn', LOG_CATEGORIES.CSV);
        return { hasMarkdown: false, tokens: [], structure: {}, error: error.message };
    }
    
    // Fallback without marked.js
    return {
        hasMarkdown: containsMarkdown(text),
        tokens: [],
        structure: {},
        tokenCount: 0
    };
}

/**
 * Checks whether text is likely a Markdown note
 * @param {string} text - The text to check
 * @returns {boolean} True if es wahrscheinlich eine Markdown-note is
 */
export function isLikelyMarkdownNote(text) {
    if (!text || typeof text !== 'string') return false;
    
    const analysis = analyzeMarkdown(text);
    
    // If Markdown ercant wurde
    if (analysis.hasMarkdown) {
        // Check specific Markdown patterns that indicate notes
        const notePatterns = [
            /^\*\*.*?\*\*/m,         // **Heading**
            /^[-*+]\s\*\*.*?\*\*/m,  // - **Lisenelement**
            /^>\s/m,                 // > Blockquote
            /^#{1,6}\s/m,            // # Heading
            /```[\s\S]*?```/,        // Code-Block
            /---/,                   // Trennlinie
            /\|.*\|.*\|/             // Tabelle
        ];
        
        return notePatterns.some(pattern => pattern.test(text));
    }
    
    // Additional checks for Markdown-like content
    const markdownLikePatterns = [
        /^\d+\)/m,                   // 1) Nummerierte Lise
        /^[-*+]\s/m,                 // - Unnummerierte Lise
        /^\*\*.*\*\*/m,             // **Bold Text**
        /\[.*?\]\(.*?\)/,            // [Link](URL)
        /^---/m,                     // Trennlinie
        /^#\s/m,                     // # Heading
        /`.*?`/,                     // `Code`
    ];
    
    return markdownLikePatterns.some(pattern => pattern.test(text));
}

/**
 * Bereinigt Markdown for CSV-Export
 * @param {string} text - The zu bereinigende Text
 * @returns {string} The bereinigte Text
 */
export function cleanMarkdownForCSV(text) {
    if (!text || typeof text !== 'string') return text;
    
    // Remove problematic characters that could interfere with CSV parsing
    return text
        .replace(/\r\n/g, '\n')           // Normalize line breaks
        .replace(/\n{3,}/g, '\n\n')      // Mehr als 2 Leerzeilen zu 2
        .replace(/\s{2,}/g, ' ')         // Mehrere Leerzeichen zu a
        .trim();
}

/**
 * Checks whether a CSV row is likely a Markdown note
 * @param {Object} fields - The geparsten CSV-Felthe
 * @returns {Object} - Objekt with detectionsinformationen
 */
export function analyzeCSVRowForMarkdown(fields) {
    const result = {
        isMarkdownNote: false,
        confidence: 0,
        reasons: [],
        shouldSkip: false
    };
    
    const { id, title, url, content, note } = fields;
    
    // Check verschiedene Indikatoren for Markdown-noteen
    let confidence = 0;
    const reasons = [];
    
    // 1. ID contains Markdown formatting
    if (id && containsMarkdown(id)) {
        confidence += 20;
        reasons.push('ID contains Markdown formatting');
    }
    
    // 2. ID contains problematic characters
    if (id && (id.includes('**') || id.includes('[') || id.includes(']') || id.includes(';') || id.includes('---'))) {
        confidence += 15;
        reasons.push('ID contains problematic characters');
    }
    
    // 3. ID is sehr lang (wahrscheinlich content statt ID)
    if (id && id.length > 150) {
        confidence += 15;
        reasons.push('ID is sehr lang');
    }
    
    // 4. Fehlende wichtige Felthe (weniger Gewicht)
    if (!title || title.trim().length === 0) {
        confidence += 10;
        reasons.push('No title is available');
    }
    
    if (!url || url.trim().length === 0) {
        confidence += 10;
        reasons.push('No URL is available');
    }
    
    // 5. content is Markdown (weniger Gewicht)
    if (content && containsMarkdown(content)) {
        confidence += 5;
        reasons.push('Content contains Markdown');
    }
    
    // 6. note is Markdown (weniger Gewicht)
    if (note && containsMarkdown(note)) {
        confidence += 5;
        reasons.push('Note contains Markdown');
    }
    
    // Bestimme the result based auf the Konfidenz
    result.confidence = confidence;
    result.reasons = reasons;
    result.isMarkdownNote = confidence >= 30; // Schwellenwert for Markdown-noteen
    result.shouldSkip = confidence >= 50; // Higher threshold for skipping
    
    return result;
}
