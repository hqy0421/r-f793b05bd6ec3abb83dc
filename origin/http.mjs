
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Library } from './library.mjs';
import { paceFor, planByteDelivery, runFrom } from './range.mjs';
import { sendByteDelivery, sendJson, WireLog } from './wire.mjs';

const sourceRoot = fileURLToPath(new URL('../', import.meta.url));
const assets = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.mjs', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
]);
const publicAsset = /^\/(?:view|folio|delivery|bench|handoff)\/[a-z0-9-]+\.(?:mjs|css)$/u;

function textResponse(req, res, status, text) {
  const body = Buffer.from(text);
  res.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': String(body.length),
  });
  res.end(req.method === 'HEAD' ? undefined : body);
}

class AssetServer {
  constructor(root) {
    this.root = root;
    this.cache = new Map();
  }

  async serve(req, res, pathname) {
    if (pathname !== '/' && !publicAsset.test(pathname)) {
      return false;
    }
    const name = pathname === '/' ? 'index.html' : pathname.slice(1);
    let body = this.cache.get(name);
    if (!body) {
      try {
        body = await readFile(join(this.root, name));
      } catch (error) {
        if (error.code === 'ENOENT') {
          return false;
        }
        throw error;
      }
      this.cache.set(name, body);
    }
    res.writeHead(200, {
      'Content-Type': assets.get(extname(name)),
      'Content-Length': String(body.length),
      'Cache-Control': 'no-store',
    });
    res.end(req.method === 'HEAD' ? undefined : body);
    return true;
  }
}

function routeCatalog(library, req, res, pathname) {
  const catalogRoute = /^\/api\/catalog\/([a-z]+)$/u.exec(pathname);
  if (!catalogRoute) {
    return false;
  }
  const volume = library.get(catalogRoute[1]);
  if (!volume) {
    textResponse(req, res, 404, '目录没有该版次');
    return true;
  }
  sendJson(req, res, volume.metadata);
  return true;
}

function routeBytes(library, wire, req, res, url) {
  const match = /^\/(binary|download)\/([a-z]+)\.rfv$/u.exec(url.pathname);
  if (!match) {
    return false;
  }
  const [, area, edition] = match;
  const download = area === 'download';
  const volume = library.get(edition);
  const preset = library.preset(download ? 'range' : url.searchParams.get('line'));
  if (!volume || !preset) {
    textResponse(req, res, 404, '该卷或线路不存在');
    return true;
  }
  const rangeHeader = req.headers.range;
  const run = runFrom(url.searchParams);
  const plan = planByteDelivery({
    volume,
    preset,
    download,
    rangeHeader,
    ifRange: req.headers['if-range'],
  });
  const cut = req.method === 'GET' && preset.id === 'short' && library.markCut(volume, plan.range, run);
  const pace = paceFor(preset, cut, plan.range, volume);
  const row = wire.begin({
    run,
    edition,
    preset: preset.id,
    rangeHeader,
    method: req.method,
    path: url.pathname,
    plan,
  });
  sendByteDelivery(req, res, plan, pace, wire, row);
  return true;
}

export async function createFolioServer({ siteRoot = sourceRoot, dataRoot } = {}) {
  const staticAssets = new AssetServer(siteRoot);
  const library = await Library.open(dataRoot);
  const wire = new WireLog();
  return createServer(async (req, res) => {
    try {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.setHeader('Allow', 'GET, HEAD');
        textResponse(req, res, 405, '仅提供查卷与读卷');
        return;
      }
      const url = new URL(req.url, 'http://127.0.0.1');
      if (url.pathname === '/api/library') {
        sendJson(req, res, library.publicListing());
        return;
      }
      if (url.pathname === '/api/wire') {
        sendJson(req, res, wire.list(runFrom(url.searchParams)));
        return;
      }
      if (routeCatalog(library, req, res, url.pathname) || routeBytes(library, wire, req, res, url)) {
        return;
      }
      if (!await staticAssets.serve(req, res, url.pathname)) {
        textResponse(req, res, 404, '找不到该资料');
      }
    } catch (error) {
      console.error(error);
      if (!res.headersSent) {
        textResponse(req, res, 500, '无法读取测绘资料');
      } else {
        res.destroy();
      }
    }
  });
}

export async function listenLocal(server, port = 0) {
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });
  return 'http://127.0.0.1:' + server.address().port;
}
