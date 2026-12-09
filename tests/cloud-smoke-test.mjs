import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const apiKeyFile = path.join(projectRoot, 'api-key-test.txt');
const baseUrl = (process.env.KARAKEEP_BASE_URL || 'https://cloud.karakeep.app/api/v1').replace(/\/$/, '');

async function readApiKey() {
    const raw = await fs.readFile(apiKeyFile, 'utf8');
    const match = raw.match(/ak1_[A-Za-z0-9._-]+/);
    if (match) return match[0];
    const line = raw.split(/\r?\n/).map(value => value.trim()).find(Boolean);
    if (!line) throw new Error('API-Key-Datei ist leer: ' + apiKeyFile);
    return line.split(/\s+/).find(token => /^[A-Za-z0-9._-]+$/.test(token)) || line;
}

async function request(label, url, { method = 'GET', body, headers = {} } = {}) {
    const response = await fetch(url, {
        method,
        headers: { Authorization: `Bearer ${apiKey}`, ...headers },
        ...(body !== undefined ? { body } : {})
    });
    const text = await response.text();
    let data;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    console.log(`\n${label}: ${method} ${url}\nStatus: ${response.status}\nAntwort: ${JSON.stringify(data, null, 2) ?? 'null'}`);
    if (!response.ok) {
        const error = new Error(`${label} fehlgeschlagen (HTTP ${response.status})`);
        error.status = response.status;
        throw error;
    }
    return data;
}

let apiKey;
try {
    apiKey = await readApiKey();
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lZkAAAAASUVORK5CYII=', 'base64');
    const form = new FormData();
    form.append('file', new Blob([png], { type: 'image/png' }), 'cloud-smoke-test.png');

    let uploadUrl = `${baseUrl}/assets`;
    let upload;
    try {
        upload = await request('Asset upload', uploadUrl, { method: 'POST', body: form });
    } catch (error) {
        if (error.status !== 404) throw error;
        const origin = new URL(baseUrl).origin;
        uploadUrl = `${origin}/api/assets`;
        upload = await request('Asset upload fallback', uploadUrl, { method: 'POST', body: form });
    }
    const assetId = upload?.assetId ?? upload?.id ?? upload?.asset?.id;
    if (!assetId) throw new Error('Upload-Antwort enthält keine Asset-ID.');

    const imageBookmark = await request('Create image bookmark', `${baseUrl}/bookmarks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            title: 'Asset-Test',
            type: 'asset',
            assetType: 'image',
            assetId: String(assetId),
            note: 'Test',
            createdAt: '2024-01-15T12:00:00.000Z'
        })
    });
    const imageBookmarkId = imageBookmark?.id ?? imageBookmark?.bookmark?.id;
    if (imageBookmarkId) {
        await request('Delete image bookmark', `${baseUrl}/bookmarks/${encodeURIComponent(imageBookmarkId)}`, { method: 'DELETE' });
    } else {
        console.warn('Image bookmark response contained no ID; cleanup skipped.');
    }

    const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const bookmark = await request('Create bookmark', `${baseUrl}/bookmarks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            title: `Cloud smoke test ${stamp}`,
            type: 'text',
            text: 'Cloud smoke test content',
            note: 'Temporary API smoke test',
            createdAt: '2024-01-15T12:00:00.000Z'
        })
    });
    const bookmarkId = bookmark?.id ?? bookmark?.bookmark?.id;
    if (!bookmarkId) throw new Error('Bookmark-Antwort enthält keine ID.');

    await request('Attach asset', `${baseUrl}/bookmarks/${encodeURIComponent(bookmarkId)}/assets`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: String(assetId), assetType: 'assetScreenshot' })
    });

    const tag = await request('Create tag', `${baseUrl}/tags`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: `cloud-smoke-${stamp}` })
    });
    const tagId = tag?.id ?? tag?.tag?.id;
    if (!tagId) throw new Error('Tag-Antwort enthält keine ID.');

    const attachTagUrl = `${baseUrl}/bookmarks/${encodeURIComponent(bookmarkId)}/tags`;
    try {
        await request('Attach tag by ID', attachTagUrl, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ tags: [{ tagId: String(tagId) }] })
        });
    } catch (error) {
        if (error.status !== 400) throw error;
        await request('Attach tag by name', attachTagUrl, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ tags: [{ tagName: String(tag?.name ?? `cloud-smoke-${stamp}`) }] })
        });
    }

    await request('Read bookmark with attached data', `${baseUrl}/bookmarks/${encodeURIComponent(bookmarkId)}`);

    await request('Delete bookmark', `${baseUrl}/bookmarks/${encodeURIComponent(bookmarkId)}`, { method: 'DELETE' });
    await request('Delete tag', `${baseUrl}/tags/${encodeURIComponent(tagId)}`, { method: 'DELETE' });
} catch (error) {
    console.error(`\nCloud smoke test abgebrochen: ${error.message}`);
    process.exitCode = 1;
}
