// 올리기 전에 내 PC에서만 화면을 확인하는 작은 서버.
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml',
};

export function serve(site, port) {
  const server = createServer(async (request, response) => {
    try {
      const name = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
      const file = path.join(site, name.endsWith('/') ? `${name}index.html` : name);
      if (!file.startsWith(site + path.sep)) throw new Error();
      const body = await readFile(file);
      response.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
      response.end(body);
    } catch {
      response.writeHead(404).end();
    }
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const site = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../site');
  serve(site, 4173).then(
    () => console.log('http://localhost:4173 을 Chrome이나 Edge에서 열어 주세요. 끝내려면 Ctrl+C를 누르세요.'),
    (error) => {
      console.error(error.code === 'EADDRINUSE' ? '4173번 포트를 이미 쓰고 있습니다. 이미 열어 둔 확인용 서버가 있는지 봐 주세요.' : error.message);
      process.exitCode = 1;
    },
  );
}
