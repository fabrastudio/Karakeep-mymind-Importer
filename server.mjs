import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const logDir = path.join(root, 'import logs');
const port = Number(process.env.PORT || 3001);
const contentTypes = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml' };

async function readBody(req) {
    let body = '';
    for await (const chunk of req) {
        body += chunk;
        if (body.length > 1024 * 1024) throw new Error('Request body too large');
    }
    return JSON.parse(body);
}

const server = http.createServer(async (req, res) => {
    try {
        const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
        if (req.method === 'POST' && url.pathname === '/api/local-log') {
            const { fileName, line, lines } = await readBody(req);
            if (typeof fileName !== 'string' || !/^karakeep-import-[\w.-]+\.log$/.test(fileName)) {
                res.writeHead(400).end('Invalid fileName');
                return;
            }
            const entries = Array.isArray(lines) ? lines : [line];
            if (!entries.length || entries.some(value => typeof value !== 'string' || value.includes('\0'))) {
                res.writeHead(400).end('Invalid log lines');
                return;
            }
            await fs.mkdir(logDir, { recursive: true });
            await fs.appendFile(path.join(logDir, fileName), entries.map(value => value.replace(/[\r\n]+/g, ' ')).join('\n') + '\n', 'utf8');
            res.writeHead(204).end();
            return;
        }
        if (req.method !== 'GET' && req.method !== 'HEAD') {
            res.writeHead(405).end('Method not allowed');
            return;
        }
        let pathname = decodeURIComponent(url.pathname);
        if (pathname === '/') pathname = '/index.html';
        const filePath = path.resolve(root, `.${pathname}`);
        if (!filePath.startsWith(root + path.sep)) {
            res.writeHead(403).end('Forbidden');
            return;
        }
        const stat = await fs.stat(filePath);
        if (!stat.isFile()) throw new Error('Not a file');
        res.writeHead(200, { 'Content-Type': contentTypes[path.extname(filePath)] || 'application/octet-stream' });
        if (req.method === 'HEAD') return res.end();
        res.end(await fs.readFile(filePath));
    } catch (error) {
        res.writeHead(error.code === 'ENOENT' ? 404 : 500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(error.code === 'ENOENT' ? 'Not found' : 'Request failed');
    }
});

server.listen(port, '127.0.0.1', () => console.log(`Importer available at http://localhost:${port}`));
