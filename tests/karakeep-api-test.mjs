// Minimalistische Test-Harness ohne externes Framework
// Läuft mit: npm run test:api oder node tests/karakeep-api-test.mjs

import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');
const API_KEY_FILE = path.join(PROJECT_ROOT, 'api-key-test.txt');
const REPORT_FILE = path.join(PROJECT_ROOT, 'karakeep-api-test-results.md');

// Basis-URL ermitteln: ENV KARAKEEP_BASE_URL > index.html default
async function getBaseUrl() {
    const fromEnv = process.env.KARAKEEP_BASE_URL;
    if (fromEnv && fromEnv.trim()) return fromEnv.trim();
    try {
        const indexHtml = await fs.readFile(path.join(PROJECT_ROOT, 'index.html'), 'utf8');
        const m = indexHtml.match(/id="karakeepUrl"[^>]*value="([^"]+)"/i);
        if (m && m[1]) return m[1];
    } catch (_) {}
    return 'http://localhost:3000/api/v1';
}

async function readApiKey() {
    const raw = await fs.readFile(API_KEY_FILE, 'utf8');
    // Versuche Muster ak1_... zu extrahieren
    const match = raw.match(/ak1_[A-Za-z0-9._-]+/);
    if (match && match[0]) return match[0];
    // Fallback: erste nicht-leere Zeile
    const line = raw.split(/\r?\n/).map(s => s.trim()).find(Boolean);
    if (!line) throw new Error('API-Key-Datei ist leer');
    // Entferne mögliche Präfixe/Beschreibungen
    const token = line.split(/\s+/).find(t => /^[A-Za-z0-9._-]+$/.test(t)) || line;
    return token.trim();
}

function nowIso() {
    return new Date().toISOString();
}

function jsonPretty(v) {
    try { return '```json\n' + JSON.stringify(v, null, 2) + '\n```'; } catch { return '```\n' + String(v) + '\n```'; }
}

async function http(method, url, apiKey, body, extraHeaders = {}, timeoutMs = 15000) {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), timeoutMs);
    const headers = {
        'Accept': 'application/json',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(apiKey ? { 'Authorization': `Bearer ${apiKey}` } : {}),
        ...extraHeaders
    };
    const startedAt = Date.now();
    try {
        const res = await fetch(url, {
            method,
            headers,
            body: body === undefined ? undefined : JSON.stringify(body),
            signal: controller.signal
        });
        const elapsedMs = Date.now() - startedAt;
        let data = null;
        let text = null;
        try {
            const ct = res.headers.get('content-type') || '';
            if (ct.includes('application/json')) data = await res.json();
            else text = await res.text();
        } catch (_) {}
        clearTimeout(t);
        return { status: res.status, ok: res.ok, headers: Object.fromEntries(res.headers.entries()), data, text, elapsedMs };
    } catch (e) {
        clearTimeout(t);
        return { status: 0, ok: false, error: e.message, data: null, text: null, elapsedMs: Date.now() - startedAt };
    }
}

function assert(condition, message) {
    if (!condition) throw new Error(message || 'Assertion failed');
}

function section(title) {
    return `\n\n## ${title}\n`;
}

function req(name, method, url, body) {
    const bodyStr = body === undefined ? '' : ('\nBody:' + '\n' + jsonPretty(body));
    return `**Request (${name})**\n\n- Method: ${method}\n- URL: \`${url}\`${bodyStr}\n`;
}

function res(obj) {
    const parts = [
        `**Response**`,
        `- Status: ${obj.status}${obj.ok ? ' (ok)' : ''}`,
        `- Dauer: ${obj.elapsedMs} ms`,
        `- Headers: ${jsonPretty(obj.headers)}`,
        (obj.data !== null ? `- Body: ${jsonPretty(obj.data)}` : (obj.text ? `- Text: \n\n\`\`\`\n${obj.text.substring(0, 1000)}\n\`\`\`` : '')),
        (obj.error ? `- Error: ${obj.error}` : '')
    ].filter(Boolean);
    return parts.join('\n') + '\n';
}

async function main() {
    const baseUrl = await getBaseUrl();
    const validKey = await readApiKey();
    const invalidKey = 'invalid_' + Math.random().toString(36).slice(2);

    const lines = [];
    lines.push(`# Karakeep API Testreport`);
    lines.push(`- Testdatum: ${nowIso()}`);
    lines.push(`- API Base URL: ${baseUrl}`);
    lines.push('');

    const statuses = [];

    // 1) Authentifizierung
    lines.push(section('1. Authentifizierung'));
    const pingUrl = `${baseUrl}/bookmarks?limit=1`; // nutzt geschützten Endpoint
    lines.push(req('Valid Key', 'GET', pingUrl));
    const authOk = await http('GET', pingUrl, validKey);
    lines.push(res(authOk));
    statuses.push({ name: 'Auth (valid)', ok: authOk.ok });

    lines.push(req('Invalid Key', 'GET', pingUrl));
    const authBad = await http('GET', pingUrl, invalidKey);
    lines.push(res(authBad));
    statuses.push({ name: 'Auth (invalid)', ok: authBad.status === 401 || authBad.status === 403 });

    // Helper to validate bookmark shape
    const isBookmark = (b) => b && typeof b === 'object' && ('id' in b) && ('title' in b);

    // 2) GET /bookmarks
    lines.push(section('2. GET /bookmarks'));
    const listUrl = `${baseUrl}/bookmarks?limit=10&includeContent=true`;
    lines.push(req('List', 'GET', listUrl));
    const listRes = await http('GET', listUrl, validKey);
    lines.push(res(listRes));
    let sampleBookmark = null;
    try {
        assert(listRes.ok, 'GET /bookmarks fehlgeschlagen');
        const arr = Array.isArray(listRes.data?.bookmarks) ? listRes.data.bookmarks : (Array.isArray(listRes.data) ? listRes.data : []);
        if (arr.length > 0) {
            assert(isBookmark(arr[0]), 'Bookmark-Struktur unerwartet');
            sampleBookmark = arr[0];
        }
        statuses.push({ name: 'GET /bookmarks', ok: true });
    } catch (e) {
        statuses.push({ name: 'GET /bookmarks', ok: false, err: e.message });
    }

    // 3) POST /bookmarks
    lines.push(section('3. POST /bookmarks'));
    const createUrl = `${baseUrl}/bookmarks`;
    const payloadValid = { title: `Test ${nowIso()}`, type: 'text', text: 'Hello from automated test', note: 'test-note' };
    lines.push(req('Create valid', 'POST', createUrl, payloadValid));
    const createOk = await http('POST', createUrl, validKey, payloadValid);
    lines.push(res(createOk));
    let createdId = createOk?.data?.id || createOk?.data?.bookmark?.id || null;
    statuses.push({ name: 'POST /bookmarks (valid)', ok: createOk.ok && !!createdId });

    // Invalid payloads
    const tooLargeText = 'x'.repeat(256 * 1024); // 256KB
    const invalidPayloads = [
        { name: 'missing title', body: { type: 'text', text: 'no title' } },
        { name: 'wrong type field', body: { title: 'X', type: 123 } },
        { name: 'too large payload', body: { title: 'X', type: 'text', text: tooLargeText } },
    ];
    for (const tc of invalidPayloads) {
        lines.push(req(`Create invalid (${tc.name})`, 'POST', createUrl, tc.body));
        const r = await http('POST', createUrl, validKey, tc.body);
        lines.push(res(r));
        statuses.push({ name: `POST /bookmarks (${tc.name})`, ok: !r.ok && (r.status === 400 || r.status === 422 || r.status === 413 || r.status === 500) });
    }

    // 4) PATCH /bookmarks/:id (partielles Update)
    lines.push(section('4. PATCH /bookmarks/:id'));
    if (createdId) {
        const patchUrl = `${baseUrl}/bookmarks/${encodeURIComponent(createdId)}`;
        const patchBody = { note: 'updated-by-test', tags: ['apitest'] };
        lines.push(req('Patch bookmark', 'PATCH', patchUrl, patchBody));
        const patchRes = await http('PATCH', patchUrl, validKey, patchBody);
        lines.push(res(patchRes));
        statuses.push({ name: 'PATCH /bookmarks/:id', ok: patchRes.ok });

        // PUT (vollständiges Update - versucht vorhandene Felder zu überschreiben)
        const putBody = { title: `Updated ${nowIso()}`, type: 'text', text: 'put-overwrite', note: 'put-note' };
        lines.push(req('Put bookmark', 'PUT', patchUrl, putBody));
        const putRes = await http('PUT', patchUrl, validKey, putBody);
        lines.push(res(putRes));
        statuses.push({ name: 'PUT /bookmarks/:id', ok: putRes.ok || putRes.status === 405 });
    } else {
        lines.push('Kein Bookmark erstellt — PATCH übersprungen.');
        statuses.push({ name: 'PATCH /bookmarks/:id', ok: false, err: 'create failed' });
        statuses.push({ name: 'PUT /bookmarks/:id', ok: false, err: 'create failed' });
    }

    // 5) GET /bookmarks/:id
    lines.push(section('5. GET /bookmarks/:id'));
    if (createdId) {
        const getUrl = `${baseUrl}/bookmarks/${encodeURIComponent(createdId)}`;
        lines.push(req('Get by id', 'GET', getUrl));
        const getRes = await http('GET', getUrl, validKey);
        lines.push(res(getRes));
        statuses.push({ name: 'GET /bookmarks/:id', ok: getRes.ok && isBookmark(getRes.data) });
    } else {
        lines.push('Kein Bookmark erstellt — GET by id übersprungen.');
        statuses.push({ name: 'GET /bookmarks/:id', ok: false, err: 'create failed' });
    }

    // 6) Tag Endpoints
    lines.push(section('6. Tags'));
    const tagsListUrl = `${baseUrl}/tags`;
    lines.push(req('GET /tags', 'GET', tagsListUrl));
    const tagsRes = await http('GET', tagsListUrl, validKey);
    lines.push(res(tagsRes));
    statuses.push({ name: 'GET /tags', ok: tagsRes.ok });

    const newTagName = `apitest-${Math.random().toString(36).slice(2, 8)}`;
    lines.push(req('POST /tags', 'POST', tagsListUrl, { name: newTagName }));
    const tagCreateRes = await http('POST', tagsListUrl, validKey, { name: newTagName });
    lines.push(res(tagCreateRes));
    const createdTagId = tagCreateRes?.data?.id || tagCreateRes?.data?.tag?.id || null;
    statuses.push({ name: 'POST /tags', ok: tagCreateRes.ok });

    if (createdId && createdTagId) {
        const attachUrl = `${baseUrl}/bookmarks/${encodeURIComponent(createdId)}/tags`;
        const attachBody = { tagIds: [String(createdTagId)] };
        lines.push(req('Attach tag to bookmark', 'POST', attachUrl, attachBody));
        const attachRes = await http('POST', attachUrl, validKey, attachBody);
        lines.push(res(attachRes));
        statuses.push({ name: 'POST /bookmarks/:id/tags', ok: attachRes.ok || attachRes.status === 204 });
    } else {
        lines.push('Kein Bookmark oder Tag — Tag-Attach übersprungen.');
        statuses.push({ name: 'POST /bookmarks/:id/tags', ok: false, err: 'prereq failed' });
    }

    // 7) Assets
    lines.push(section('7. Assets'));
    if (createdId) {
        // Upload-Endpoint liegt unter /api/assets (ohne v1)
        const assetsBase = baseUrl.replace('/api/v1', '/api');
        const uploadUrl = `${assetsBase}/assets`;
        // Create a small fake file via data URL? The API expects multipart/form-data with file.
        // Hier können wir nur den Fehlerfall dokumentieren, wenn kein echter File-Upload aus Node möglich ist.
        lines.push(req('POST /assets (multipart)', 'POST', uploadUrl, { file: '<binary omitted>' }));
        const upRes = await http('POST', uploadUrl, validKey, undefined, { 'Content-Type': 'multipart/form-data; boundary=skip' });
        lines.push(res(upRes));
        statuses.push({ name: 'POST /assets', ok: upRes.status === 400 || upRes.status === 415 || upRes.ok });

        // Attach Asset (synthetisch, dokumentiert erwartete Fehler)
        const attachAssetUrl = `${baseUrl}/bookmarks/${encodeURIComponent(createdId)}/assets`;
        const attachAssetBody = { id: 'nonexistent', assetType: 'assetScreenshot' };
        lines.push(req('POST /bookmarks/:id/assets', 'POST', attachAssetUrl, attachAssetBody));
        const atRes = await http('POST', attachAssetUrl, validKey, attachAssetBody);
        lines.push(res(atRes));
        statuses.push({ name: 'POST /bookmarks/:id/assets', ok: atRes.ok || atRes.status === 404 || atRes.status === 400 });
    } else {
        lines.push('Kein Bookmark — Assets-Tests übersprungen.');
        statuses.push({ name: 'POST /assets', ok: false, err: 'prereq failed' });
        statuses.push({ name: 'POST /bookmarks/:id/assets', ok: false, err: 'prereq failed' });
    }

    // 8) Rate limit probe (schnelle GETs)
    lines.push(section('8. Rate Limit Probe'));
    const rateReqs = [];
    for (let i = 0; i < 5; i++) rateReqs.push(http('GET', listUrl, validKey));
    const rateResults = await Promise.all(rateReqs);
    rateResults.forEach((r, idx) => {
        lines.push(`Anfrage ${idx + 1}:`);
        lines.push(res(r));
    });
    const any429 = rateResults.some(r => r.status === 429);
    statuses.push({ name: 'Rate limit', ok: any429 || rateResults.every(r => r.ok) });

    // 9) DELETE /bookmarks/:id
    lines.push(section('9. DELETE /bookmarks/:id'));
    if (createdId) {
        const delUrl = `${baseUrl}/bookmarks/${encodeURIComponent(createdId)}`;
        lines.push(req('Delete', 'DELETE', delUrl));
        const delRes = await http('DELETE', delUrl, validKey);
        lines.push(res(delRes));
        statuses.push({ name: 'DELETE /bookmarks/:id', ok: delRes.ok || delRes.status === 204 });

        // Nach-GET sollte 404 oder nicht mehr auffindbar sein
        lines.push(req('Verify deletion', 'GET', delUrl));
        const verifyDel = await http('GET', delUrl, validKey);
        lines.push(res(verifyDel));
        statuses.push({ name: 'Verify deletion', ok: verifyDel.status === 404 || !verifyDel.ok });
    } else {
        lines.push('Kein Bookmark — DELETE übersprungen.');
        statuses.push({ name: 'DELETE /bookmarks/:id', ok: false, err: 'prereq failed' });
    }

    // Zusammenfassung
    lines.push(section('Zusammenfassung'));
    const okCount = statuses.filter(s => s.ok).length;
    const failCount = statuses.length - okCount;
    lines.push(`- Erfolgreiche Endpunkte: ${okCount}`);
    lines.push(`- Fehlgeschlagene Endpunkte: ${failCount}`);
    if (failCount > 0) {
        lines.push(`- Auffälligkeiten:`);
        for (const s of statuses.filter(s => !s.ok)) {
            lines.push(`  - ${s.name}${s.err ? `: ${s.err}` : ''}`);
        }
    }

    const content = lines.join('\n');
    await fs.writeFile(REPORT_FILE, content, 'utf8');
    // Kurze Konsolenübersicht
    console.log(`Report geschrieben: ${REPORT_FILE}`);
    console.log(`OK: ${okCount} / Gesamt: ${statuses.length}`);
    if (failCount > 0) process.exitCode = 1;
}

main().catch(err => {
    console.error('Testlauf fehlgeschlagen:', err);
    process.exitCode = 1;
});


