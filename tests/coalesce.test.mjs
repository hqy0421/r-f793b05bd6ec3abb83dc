
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createFolioServer, listenLocal } from '../origin/http.mjs';
import { HttpVolume } from '../delivery/http-reader.mjs';
import { PageStore } from '../delivery/page-store.mjs';
import { TraceBook } from '../delivery/timeline.mjs';
import { Directory } from '../folio/directory.mjs';
import { consecutiveRuns } from '../delivery/coalesce.mjs';
import { buildSurveyVolume } from '../folio/volume.mjs';
import { budgetFor } from '../bench/budget.mjs';

let site;
let server;
let directory;

before(async () => {
  directory = buildSurveyVolume('spring').directory;
  server = await createFolioServer();
  site = await listenLocal(server);
});

after(() => {
  server?.closeAllConnections();
  return new Promise((resolve) => (server ? server.close(resolve) : resolve()));
});

function httpHarness(line) {
  const trace = new TraceBook(() => {});
  const volume = new HttpVolume({
    directory,
    trace,
    address: site + '/binary/spring.rfv?line=' + line + '&run=' + trace.key,
    line,
  });
  const store = new PageStore(volume, () => {});
  return { trace, volume, store };
}

async function waitForStates(store, entries, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (entries.every((entry) => ['ready', 'error'].includes(store.state(entry.id).state))) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('page states did not settle: ' + entries.map((entry) => entry.id + '=' + store.state(entry.id).state).join(','));
}

test('a consecutive three-page window plans one span covering pages and their gaps', () => {
  const win = directory.window(1, 3);
  const runs = consecutiveRuns(win);
  assert.equal(runs.length, 1);
  const run = runs[0];
  assert.equal(run.range, 'bytes=49152-166753');
  assert.equal(run.start, win[0].start);
  assert.equal(run.end, win[2].end);
  assert.equal(run.spanBytes, 117602);
  assert.equal(run.pageBytes, win.reduce((sum, entry) => sum + entry.bytes, 0));
  assert.equal(run.gapBytes, 168);
  assert.equal(run.title, 'N01–N02–N03');
});

test('non-consecutive requested pages split into separate spans', () => {
  const runs = consecutiveRuns([directory.get('N-01'), directory.get('N-03')]);
  assert.equal(runs.length, 2);
  assert.equal(runs[0].range, directory.get('N-01').range);
  assert.equal(runs[1].range, directory.get('N-03').range);
});

test('the streaming group reader verifies each page while the merged request is still reading', async () => {
  const { trace, volume } = httpHarness('slow');
  const run = consecutiveRuns(directory.window(1, 3))[0];
  const events = [];
  await volume.readGroup(run, '测试窗', {
    onPage: (entry, bytes) => {
      const row = [...trace.rows.values()].find((candidate) => candidate.range === run.range);
      assert.ok(row);
      assert.equal(row.state, 'reading', entry.id + ' must be delivered before the response row completes');
      assert.equal(bytes.length, entry.bytes);
      events.push(entry.id);
    },
  });
  assert.deepEqual(events, ['N-01', 'N-02', 'N-03']);
  const rows = trace.snapshot().filter((row) => row.source === '卷 HTTP');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].state, 'complete');
  assert.equal(rows[0].status, 206);
  assert.equal(rows[0].range, run.range);
  assert.equal(rows[0].bytes, run.spanBytes);
  assert.equal(rows[0].useful, run.pageBytes);
});

test('PageStore opens a slow window as one group, settles pages separately and retries cut pages', async () => {
  const { trace, store } = httpHarness('short');
  const win = directory.window(1, 3);
  store.openGroup(win, '阅读窗');
  await waitForStates(store, win);

  assert.equal(store.state('N-01').state, 'ready');
  assert.equal(store.state('N-02').state, 'error');
  assert.match(store.state('N-02').error, /交付连接提前关闭/);
  assert.equal(store.state('N-03').state, 'error');

  let rows = trace.snapshot().filter((row) => row.source === '卷 HTTP');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].range, 'bytes=49152-166753');
  assert.equal(rows[0].state, 'error');

  for (const id of ['N-02', 'N-03']) {
    const page = await store.open(directory.get(id), '重读', { retry: true });
    assert.ok(page, id + ' retry should decode');
    assert.equal(store.state(id).state, 'ready');
  }

  rows = trace.snapshot().filter((row) => row.source === '卷 HTTP');
  assert.equal(rows.length, 3);
  assert.deepEqual(rows.map((row) => [row.item, row.state]), [
    ['N01–N02–N03', 'error'],
    ['N-02', 'complete'],
    ['N-03', 'complete'],
  ]);
  assert.deepEqual(store.loaded().map((page) => page.entry.ordinal), [1, 2, 3]);
});

test('the budget estimate reports one coalesced request for a cold or partially ready window', () => {
  const { store } = httpHarness('range');
  const desk = {
    window: { first: 1, length: 3, entries: () => directory.window(1, 3) },
    volume: { kind: 'http', line: 'range', directory },
    store,
    inspection: { entries: () => [] },
  };

  const cold = budgetFor(desk, 'window', false);
  assert.equal(cold.networkRequests, 1);
  assert.equal(cold.rangeBytes, 117602);

  store.set('N-01', 'ready', { entry: directory.get('N-01') });
  const partial = budgetFor(desk, 'window', false);
  assert.equal(partial.networkRequests, 1);
  assert.equal(partial.rangeBytes, directory.get('N-03').end - directory.get('N-02').start + 1);

  const comparisonDesk = {
    ...desk,
    inspection: { entries: () => directory.window(1, 3) },
  };
  const comparison = budgetFor(comparisonDesk, 'comparison', true);
  assert.equal(comparison.networkRequests, 3);
  assert.equal(comparison.rangeBytes, directory.window(1, 3).reduce((sum, entry) => sum + entry.bytes, 0));
});
