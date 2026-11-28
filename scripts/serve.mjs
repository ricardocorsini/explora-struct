// Executa o build incluído no ZIP usando apenas módulos nativos do Node.
import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { resolve, sep, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
const root = fileURLToPath(new URL('../dist/', import.meta.url));
const port = Number(process.env.VAO_PORT || 4173);
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary',
  '.ifc': 'model/step',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.txt': 'text/plain; charset=utf-8',
};
try {
  await stat(resolve(root, 'index.html'));
} catch {
  console.error('A pasta dist não contém o jogo. Na pasta do código, rode npm ci e npm run build.');
  process.exit(1);
}
const server = createServer(async (req, res) => {
  if (!['GET', 'HEAD'].includes(req.method)) {
    res.writeHead(405);
    res.end();
    return;
  }
  let name;
  try {
    name = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
  } catch {
    res.writeHead(400);
    res.end();
    return;
  }
  const path = resolve(root, '.' + (name === '/' ? '/index.html' : name));
  if (!path.startsWith(resolve(root) + sep)) {
    res.writeHead(404);
    res.end();
    return;
  }
  try {
    const f = await stat(path);
    if (!f.isFile()) throw Error();
    res.writeHead(200, {
      'Content-Type': mime[extname(path)] || 'application/octet-stream',
      'Content-Length': f.size,
      'Cache-Control': 'no-cache',
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    const stream = createReadStream(path);
    stream.on('error', () => res.destroy());
    res.on('close', () => stream.destroy());
    stream.pipe(res);
  } catch {
    res.writeHead(404);
    res.end('Arquivo não encontrado.');
  }
});
server.on('error', (err) => {
  if (err.code === 'EADDRINUSE' && !process.env.VAO_PORT) {
    server.listen(0, '127.0.0.1');
    return;
  }
  console.error('Erro ao iniciar o servidor local:', err.message);
  process.exit(1);
});
server.on('listening', () => {
  const url = 'http://127.0.0.1:' + server.address().port + '/';
  console.log(
    '\nExploraStruct · Estação Maré\nAbra ' + url + ' no navegador.\nCtrl+C encerra o jogo local.\n',
  );
  if (process.argv.includes('--open')) {
    const win = process.platform === 'win32';
    const app = win ? 'rundll32' : process.platform === 'darwin' ? 'open' : 'xdg-open';
    const child = spawn(app, win ? ['url.dll,FileProtocolHandler', url] : [url], {
      stdio: 'ignore',
      detached: true,
    });
    child.on('error', () => console.log('Abra o endereço acima no navegador.'));
    child.unref();
  }
});
server.listen(port, '127.0.0.1');
