
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createFolioServer, listenLocal } from '../origin/http.mjs';

let site;
let server;
let catalog;

before(async () => {
  server = await createFolioServer();
  site = await listenLocal(server);
  const response = await fetch(site + '/api/catalog/spring');
  catalog = await response.json();
});

after(() => {
  server?.closeAllConnections();
  return new Promise((resolve) => server ? server.close(resolve) : resolve());
});

test('real HTTP serves the exact page bytes and a conforming 416', async () => {
  const entry = catalog.pages[0];
  const response = await fetch(site + '/binary/spring.rfv', { headers: { Range: entry.range } });
  assert.equal(response.status, 206);
  assert.equal(response.headers.get('content-range'), 'bytes ' + entry.start + '-' + entry.end + '/' + catalog.size);
  const bytes = new Uint8Array(await response.arrayBuffer());
  assert.equal(bytes.length, entry.bytes);
  assert.equal(new TextDecoder().decode(bytes.subarray(0, 4)), 'SHT1');

  const unavailable = await fetch(site + '/binary/spring.rfv', {
    headers: { Range: 'bytes=' + catalog.size + '-' },
  });
  assert.equal(unavailable.status, 416);
  assert.equal(unavailable.headers.get('content-range'), 'bytes */' + catalog.size);
});

test('compatibility line ignores Range while the downloadable artifact opens', async () => {
  const response = await fetch(site + '/binary/spring.rfv?line=whole', {
    headers: { Range: catalog.pages[0].range },
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('accept-ranges'), 'none');
  assert.equal((await response.arrayBuffer()).byteLength, catalog.size);
  const artifact = await fetch(site + '/download/autumn.rfv', { method: 'HEAD' });
  assert.equal(artifact.status, 200);
  assert.match(artifact.headers.get('content-disposition'), /range-folio-autumn.rfv/);
});

test('the normal app and public module are served', async () => {
  const app = await fetch(site);
  assert.equal(app.status, 200);
  assert.match(await app.text(), /阅读窗/);
  const module = await fetch(site + '/view/app.mjs');
  assert.equal(module.status, 200);
  assert.match(module.headers.get('content-type'), /javascript/);
  await module.arrayBuffer();
});
