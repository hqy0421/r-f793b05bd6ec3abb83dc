
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createFolioServer, listenLocal } from '../origin/http.mjs';
import { browserExecutable } from './browser-env.mjs';

const built = (relative) => fileURLToPath(new URL('../dist/' + relative, import.meta.url));
let browser;
let server;
let site;
let catalog;

before(async () => {
  server = await createFolioServer({ siteRoot: built('site/'), dataRoot: built('data/') });
  site = await listenLocal(server);
  catalog = await (await fetch(site + '/api/catalog/spring')).json();
  browser = await chromium.launch({ executablePath: browserExecutable(), headless: true });
  console.log('Chromium ' + browser.version());
});

after(async () => {
  await browser?.close();
  server?.closeAllConnections();
  if (server) await new Promise((resolve) => server.close(resolve));
});

async function workbench(scenario, hash = '') {
  const context = await browser.newContext({ acceptDownloads: true });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    await page.goto(site + '/' + hash);
    await page.locator('.sheet[data-state="ready"]').first().waitFor();
    await scenario(page);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
}

const windowRange = (firstOrdinal = 1, count = 3) => {
  const entries = catalog.pages.slice(firstOrdinal - 1, firstOrdinal - 1 + count);
  return 'bytes=' + entries[0].start + '-' + entries.at(-1).end;
};

test('real Chromium coalesces the three window pages into one indexed range and reopens its handoff', async () => {
  await workbench(async (page) => {
    await page.locator('.sheet[data-sheet="N-02"][data-state="ready"] figure canvas').waitFor();
    const body = await page.locator('.sheet[data-sheet="N-02"] .sheet-details').textContent();
    assert.match(body, /潮尺横断两岸同时复测/);

    const trace = page.locator('#trace-rows tr[data-source="卷 HTTP"]');
    await page.locator('#trace-rows tr[data-source="卷 HTTP"][data-state="complete"]').first().waitFor();
    assert.equal(await trace.count(), 1);
    const rowText = await trace.first().textContent();
    assert.ok(rowText.includes('206'));
    assert.ok(rowText.includes(windowRange(1, 3)), rowText);
    assert.match(await page.locator('#available').textContent(), /N01–N03/);

    const download = page.waitForEvent('download');
    await page.locator('#handoff-window').click();
    const file = await download;
    const path = await file.path();
    const packet = JSON.parse(await readFile(path, 'utf8'));
    assert.equal(packet.count.included, 3);
    await page.locator('#check-file').setInputFiles({ name: file.suggestedFilename(), mimeType: 'application/json', buffer: await readFile(path) });
    await page.locator('#handoff-check [data-check="checked"]').first().waitFor();
    assert.equal(await page.locator('#handoff-check [data-check="checked"]').count(), 3);
  });
});

test('real Chromium opens a native local volume and renders a changed edition’s alias choices', async () => {
  await workbench(async (page) => {
    const file = page.waitForEvent('download');
    await page.locator('#download-volume').click();
    const artifact = await file;
    await page.locator('#volume-file').setInputFiles({
      name: artifact.suggestedFilename(), mimeType: 'application/octet-stream', buffer: await readFile(await artifact.path()),
    });
    await page.locator('#trace-rows tr[data-source="本地文件"]').waitFor();
    assert.match(await page.locator('#edition-summary').textContent(), /range-folio-spring.rfv/);

    await page.locator('#edition').selectOption('autumn');
    await page.getByText(/北湾测绘卷 · 秋测复核版/).first().waitFor();
    await page.locator('#label-input').fill('N02');
    await page.locator('#label-form button').click();
    await page.locator('#label-matches button').first().waitFor();
    assert.equal(await page.locator('#label-matches button').count(), 2);
  });
});

test('slow range line merges the window and makes each verified page readable before the response ends', async () => {
  await workbench(async (page) => {
    await page.locator('#line').selectOption('slow');

    // The first page's span (26 KiB) finishes long before the merged span
    // (117 KiB) is paced out; catch that exact overlap in the live DOM.
    const handle = await page.waitForFunction((expectedRange) => {
      const n1 = document.querySelector('.sheet[data-sheet="N-01"]');
      const n2 = document.querySelector('.sheet[data-sheet="N-02"]');
      const n3 = document.querySelector('.sheet[data-sheet="N-03"]');
      const row = document.querySelector('#trace-rows tr[data-source="卷 HTTP"]');
      if (!n1 || !n2 || !n3 || !row) return false;
      const snapshot = {
        n1: n1.dataset.state,
        n2: n2.dataset.state,
        n3: n3.dataset.state,
        rowState: row.dataset.state,
        range: row.querySelector('td:nth-child(3)')?.textContent ?? '',
      };
      if (snapshot.n1 === 'ready' && snapshot.rowState === 'reading'
        && snapshot.n2 === 'reading' && snapshot.n3 === 'reading'
        && snapshot.range === expectedRange) {
        return snapshot;
      }
      return false;
    }, windowRange(1, 3), { timeout: 20_000 });
    const mid = await handle.jsonValue();
    assert.deepEqual(mid, {
      n1: 'ready', n2: 'reading', n3: 'reading', rowState: 'reading', range: windowRange(1, 3),
    });

    await page.locator('.sheet[data-sheet="N-03"][data-state="ready"]').waitFor({ timeout: 20_000 });
    await page.locator('#trace-rows tr[data-source="卷 HTTP"][data-state="complete"]').first().waitFor();
    const rows = page.locator('#trace-rows tr[data-source="卷 HTTP"]');
    assert.equal(await rows.count(), 1);
    assert.match(await page.locator('#progress').textContent(), /3 可读 · 0 读取中 · 0 未交付/);
    assert.match(await page.locator('#available').textContent(), /N01–N03/);

    // The server wire log for this delivery run records exactly one request
    // carrying the merged page-and-gap range.
    const run = await page.getAttribute('#viewport', 'data-run');
    const wire = await (await fetch(site + '/api/wire?run=' + run)).json();
    const byteRequests = wire.filter((event) => event.path.startsWith('/binary/'));
    assert.equal(byteRequests.length, 1);
    assert.equal(byteRequests[0].preset, 'slow');
    assert.equal(byteRequests[0].requested, windowRange(1, 3));
    assert.equal(byteRequests[0].status, 206);
    assert.equal(byteRequests[0].state, 'finished');
    assert.equal(byteRequests[0].sent, catalog.pages[2].end - catalog.pages[0].start + 1);
  });
});

test('real Chromium observes a cut coalesced response and recovers every page through its own retry', async () => {
  await workbench(async (page) => {
    await page.locator('#line').selectOption('short');

    // The first page is fully inside the cut merged span, so it is already
    // independently readable when the connection is destroyed mid-N-02.
    await page.locator('.sheet[data-sheet="N-01"][data-state="ready"]').waitFor({ timeout: 15_000 });
    const failureTwo = page.locator('.sheet[data-sheet="N-02"][data-state="error"]');
    await failureTwo.waitFor();
    assert.match(await failureTwo.textContent(), /交付连接提前关闭/);

    const httpRows = page.locator('#trace-rows tr[data-source="卷 HTTP"]');
    await httpRows.first().waitFor();
    assert.equal(await httpRows.count(), 1);
    assert.ok((await httpRows.first().textContent()).includes(windowRange(1, 3)));

    await failureTwo.getByRole('button', { name: '重读该页' }).click();
    await page.locator('.sheet[data-sheet="N-02"][data-state="ready"]').waitFor();

    const failureThree = page.locator('.sheet[data-sheet="N-03"][data-state="error"]');
    await failureThree.waitFor();
    await failureThree.getByRole('button', { name: '重读该页' }).click();
    await page.locator('.sheet[data-sheet="N-03"][data-state="ready"]').waitFor();

    assert.match(await page.locator('#available').textContent(), /N01–N03/);
    assert.equal(await httpRows.count(), 3);
  });
});
