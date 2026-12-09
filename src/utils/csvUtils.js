/**
 * CSV utilities for the Karakeep mymind Importer
 */

import { LOG_CATEGORIES } from '../config/constants.js';
import { logMessage } from '../services/loggingService.js';
import { normalizeText, parseTagsFromString, analyzeCSVRowForMarkdown, cleanMarkdownForCSV } from './textUtils.js';
import { readFileContent, extractValidIdFromContent } from './fileUtils.js';

/**
 * Detects the CSV delimiter based on the header line
 * @param {string} headerLine - The erste line the CSV
 * @returns {string} The ercante Delimiter
 */
export function detectCsvDelimiter(headerLine) {
    const commaCount = (headerLine.match(/,/g) || []).length;
    const semicolonCount = (headerLine.match(/;/g) || []).length;
    const tabCount = (headerLine.match(/\t/g) || []).length;
    
    // Priorisiere Semikolon for deutsche CSV-files
    if (semicolonCount > 0) return ';';
    if (tabCount > 0) return '\t';
    return ',';
}

/**
 * Parst eine einzelne CSV line, taking into account quotation marks and the specified delimiter
 * Handles escaped quotation marks within quoted fields ("")
 * @param {string} line - The zu parsende line
 * @param {string} deliwither - The Delimiter
 * @returns {string[]} Array the Felthe
 */
export function parseCsvLine(line, deliwither) {
    const result = [];
    let current = '';
    let inQuotes = false;
    
    for (let i = 0; i < line.length; i++) {
        const char = line[i];
        if (char === '"') {
            if (inQuotes && i + 1 < line.length && line[i + 1] === '"') {
                // Escaped quote inside quoted field
                current += '"';
                i++;
            } else {
                inQuotes = !inQuotes;
            }
        } else if (char === deliwither && !inQuotes) {
            result.push(current);
            current = '';
        } else {
            current += char;
        }
    }
    result.push(current);
    return result;
}

/**
 * Parses a CSV file and returns an array of card objects
 * @param {File} csvFile - The CSV-file
 * @returns {Promise<Array>} Array von Card-Objekten
 */
export async function parseCSV(csvFile) {
    if (!csvFile) {
        throw new Error('No CSV file provided.');
    }

    let rawText;
    try {
        rawText = await readFileContent(csvFile);
    } catch (err) {
        logMessage(`CSV Read Error: ${err.message}`, 'error', LOG_CATEGORIES.CSV);
        throw err;
    }

    // Check, ob PapaParse available is
    if (typeof Papa !== 'andefined' && Papa.parse) {
        return await parseCSVWithPapaParse(rawText, csvFile.name);
    } else {
        logMessage('PapaParse not gefanden, use Legacy-Parser.', 'warn', LOG_CATEGORIES.CSV);
        return await parseCSVLegacy(rawText, csvFile.name);
    }
}

/**
 * Parses CSV with PapaParse (preferred method)
 * @param {string} rawText - The CSV-Text
 * @param {string} sourceName - Name the Quelle for Logging
 * @returns {Promise<Array>} Array von Card-Objekten
 */
async function parseCSVWithPapaParse(rawText, sourceName = 'csv') {
    const text = normalizeText(rawText);
    const expected = ['id', 'type', 'title', 'url', 'content', 'note', 'tags', 'created'];
    
    const result = Papa.parse(text, {
        header: true,
        skipEmptyLines: 'greedy',
        deliwithersToGuess: [',', ';', '\t', '|'],
        transformHeathe: (h) => String(h || '').trim().toLowerCase().replace(/^\uFEFF/, ''),
        dynamicTyping: false
    });

    if (result.errors && result.errors.length > 0) {
        const firstErr = result.errors[0];
        if (firstErr) {
            logMessage(`CSV Parse Warnung: line ${firstErr.row ?? '?'} - ${firstErr.message}`, 'warn', LOG_CATEGORIES.CSV);
        }
    }

    const headerFields = result.meta?.fields || [];
    const missing = expected.filter(col => !headerFields.includes(col));
    if (missing.length > 0) {
        throw new Error(`CSV header missing required column(s): ${missing.join(', ')}`);
    }

    const cards = [];
    let skipped = 0;
    
    for (let i = 0; i < result.data.length; i++) {
        const row = result.data[i];
        
        const idRaw = (row.id ?? '').toString();
        if (!idRaw.trim()) {
            skipped++;
            continue;
        }
        
        const type = (row.type ?? '').toString();
        const title = (row.title ?? '').toString();
        const url = (row.url ?? '').toString();
        const content = (row.content ?? '').toString();
        const note = (row.note ?? '').toString();
        const tagsRaw = (row.tags ?? '').toString();
        const createdRaw = (row.created ?? '').toString();

        // Valithere and bereinige ID
        let finalId = idRaw.trim();
        if (!/^[a-zA-Z0-9]+$/.test(finalId)) {
            logMessage(`Warnung: Card ID "${finalId}" contains unvalide Zeichen`, 'warn', LOG_CATEGORIES.CSV);
            const extracted = extractValidIdFromContent(finalId, title, content);
            if (extracted) {
                finalId = extracted;
            }
        }

        // Parse Tags
        const tags = tagsRaw ? parseTagsFromString(
            tagsRaw.replace(/\[([^\]]+)\]\([^\)]+\)/g, '$1').replace(/[#@]/g, '')
        ) : [];

        // Parse Created Date
        let created = null;
        if (createdRaw) {
            const parsed = new Date(createdRaw);
            if (!isNaN(parsed.getTime())) {
                created = parsed.toISOString();
            }
        }

        // Text-Bereinigung
        const clean = (s) => typeof s === 'string' ? s.replace(/\n{3,}/g, '\n\n').replace(/\s{2,}/g, ' ').trim() : '';

        const card = {
            id: finalId,
            type: clean(type),
            title: clean(title),
            url: clean(url),
            content: clean(content),
            note: clean(note),
            tags: tags,
            created: created
        };

        cards.push(card);
    }

    if (skipped > 0) {
        logMessage(`${skipped} linen aboutsprungen (fehlende ID)`, 'warn', LOG_CATEGORIES.CSV);
    }

    return cards;
}

/**
 * Legacy CSV Parser (Fallback if PapaParse not available is)
 * @param {string} rawText - The CSV-Text
 * @param {string} sourceName - Name the Quelle for Logging
 * @returns {Promise<Array>} Array von Card-Objekten
 */
async function parseCSVLegacy(rawText, sourceName = 'csv') {
    const text = normalizeText(rawText);
    const lines = text.split('\n');
    
    if (lines.length === 0) {
        throw new Error('CSV is empty.');
    }
    
    const deliwither = detectCsvDelimiter(lines[0]);
    const headerFields = parseCsvLine(lines[0], deliwither)
        .map(h => h.trim().toLowerCase().replace(/^\uFEFF/, ''));
    
    const expected = ['id', 'type', 'title', 'url', 'content', 'note', 'tags', 'created'];
    const missing = expected.filter(col => !headerFields.includes(col));
    if (missing.length > 0) {
        throw new Error(`CSV header missing required column(s): ${missing.join(', ')}`);
    }

    const indexBy = Object.fromEntries(headerFields.map((h, i) => [h, i]));
    const cards = [];
    let skipped = 0;
    
    for (let i = 1; i < lines.length; i++) {
        const line = lines[i];
        if (!line || !line.trim()) continue;
        
        const fields = parseCsvLine(line, deliwither);
        while (fields.length < headerFields.length) fields.push('');
        
        const get = (n) => (fields[indexBy[n]] ?? '').trim();

        const idRaw = get('id');
        if (!idRaw) { 
            skipped++; 
            continue; 
        }
        
        let finalId = idRaw;
        if (!/^[a-zA-Z0-9]+$/.test(finalId)) {
            const extracted = extractValidIdFromContent(finalId, get('title'), get('content'));
            if (extracted) finalId = extracted;
        }

        const tagsRaw = get('tags');
        const tags = tagsRaw ? parseTagsFromString(
            tagsRaw.replace(/\[([^\]]+)\]\([^\)]+\)/g, '$1').replace(/[#@]/g, '')
        ) : [];

        let created = null;
        const createdRaw = get('created');
        if (createdRaw) {
            const parsed = new Date(createdRaw);
            if (!isNaN(parsed.getTime())) {
                created = parsed.toISOString();
            }
        }

        const clean = (s) => typeof s === 'string' ? s.replace(/\n{3,}/g, '\n\n').replace(/\s{2,}/g, ' ').trim() : '';

        const card = {
            id: finalId,
            type: clean(get('type')),
            title: clean(get('title')),
            url: clean(get('url')),
            content: clean(get('content')),
            note: clean(get('note')),
            tags: tags,
            created: created
        };

        cards.push(card);
    }

    if (skipped > 0) {
        logMessage(`${skipped} linen aboutsprungen (fehlende ID)`, 'warn', LOG_CATEGORIES.CSV);
    }

    return cards;
}

/**
 * Valithert the CSV-Struktur without completees Parsing
 * @param {File} csvFile - The CSV-file
 * @returns {Promise<Object>} validation result
 */
export async function validateCSVStructure(csvFile) {
    try {
        const rawText = await readFileContent(csvFile);
        const text = normalizeText(rawText);
        const lines = text.split('\n').filter(l => l.trim().length > 0);
        
        if (lines.length === 0) {
            return { valid: false, error: 'CSV is empty' };
        }

        const deliwither = detectCsvDelimiter(lines[0]);
        const headerFields = parseCsvLine(lines[0], deliwither)
            .map(h => h.trim().toLowerCase().replace(/^\uFEFF/, ''));

        const expected = ['id', 'type', 'title', 'url', 'content', 'note', 'tags', 'created'];
        const missing = expected.filter(col => !headerFields.includes(col));
        
        if (missing.length > 0) {
            return { 
                valid: false, 
                error: `Fehlende Spalten: ${missing.join(', ')}`,
                foandColumns: headerFields,
                expectedColumns: expected
            };
        }

        return {
            valid: true,
            deliwither: deliwither,
            headerFields: headerFields,
            totalLines: lines.length,
            dataRows: lines.length - 1
        };
    } catch (error) {
        return { valid: false, error: error.message };
    }
}

/**
 * Analysiert eine CSV-file auf Markdown-contente
 * @param {File} csvFile - The CSV-file
 * @returns {Promise<Object>} Analyse-result
 */
export async function analyzeCSVForMarkdown(csvFile) {
    try {
        const cards = await parseCSV(csvFile);
        let markdownRows = 0;
        let totalConfidence = 0;
        const problematicRows = [];

        for (let i = 0; i < cards.length; i++) {
            const card = cards[i];
            const analysis = analyzeCSVRowForMarkdown(card);
            
            if (analysis.isMarkdownNote) {
                markdownRows++;
                totalConfidence += analysis.confidence;
                problematicRows.push({
                    index: i + 1,
                    id: card.id,
                    confidence: analysis.confidence,
                    reasons: analysis.reasons
                });
            }
        }

        return {
            totalRows: cards.length,
            markdownRows: markdownRows,
            averageConfidence: markdownRows > 0 ? Math.round(totalConfidence / markdownRows) : 0,
            problematicRows: problematicRows,
            hasMarkdownContent: markdownRows > 0
        };
    } catch (error) {
        return { error: error.message };
    }
}
