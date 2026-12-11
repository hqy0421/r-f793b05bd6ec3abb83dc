
import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { Directory, directoryFromBytes } from '../folio/directory.mjs';
import { FILE_HEADER_BYTES, parseContentRange, parseRangeHeader } from '../folio/format.mjs';
import { decodeSheet } from '../folio/sheet.mjs';
import { buildSurveyVolume } from '../folio/volume.mjs';
import { makeHandoff, sheetMarkdown } from '../handoff/documents.mjs';
import { checkHandoff } from '../handoff/check.mjs';
import { collectStations, parseDepthFilter, plotStation, profileExtent } from '../bench/profile.mjs';
import { readTraceCsv } from '../handoff/report.mjs';

let spring;
let autumn;
before(() => {
  spring = buildSurveyVolume('spring');
  autumn = buildSurveyVolume('autumn');
});

function getSheet(volume, ordinal) {
  const entry = volume.directory.at(ordinal);
  return decodeSheet(volume.bytes.subarray(entry.start, entry.end + 1), entry);
}

test('the binary catalog has exact byte addresses and separate autumn print variants', () => {
  const directory = directoryFromBytes(autumn.bytes);
  assert.deepEqual(directory.serialize(), autumn.directory.serialize());
  assert.equal(directory.pages.length, 33);
  assert.equal(directory.labels('N02').length, 2);
  assert.equal(spring.directory.get('N-02').ordinal, 2);
  assert.equal(directory.get('N-02').ordinal, 5);
  for (const entry of directory.pages) {
    const bytes = autumn.bytes.subarray(entry.start, entry.end + 1);
    directory.verify(entry, bytes);
    assert.equal(decodeSheet(bytes, entry).notes.stations.length, 6);
  }
});

test('broken volume catalog and overlapping records are rejected', () => {
  const changed = spring.bytes.slice();
  changed[FILE_HEADER_BYTES + 3] ^= 1;
  assert.throws(() => directoryFromBytes(changed), /目录指纹/);
  const serialized = spring.directory.serialize();
  const pages = [...serialized.pages];
  pages[1] = { ...pages[1], start: pages[0].start };
  assert.throws(() => new Directory({ ...serialized, pages }), /地址重叠/);
});

test('ranges preserve inclusive ends and validate stated body positions', () => {
  assert.deepEqual(parseRangeHeader('bytes=4-8', 10), { start: 4, end: 8 });
  assert.deepEqual(parseRangeHeader('bytes=-3', 10), { start: 7, end: 9 });
  assert.deepEqual(parseRangeHeader('bytes=9-20', 10), { start: 9, end: 9 });
  assert.equal(parseRangeHeader('bytes=10-20', 10), false);
  assert.deepEqual(parseContentRange('bytes 12-15/20'), { start: 12, end: 15, size: 20 });
  assert.equal(parseContentRange('bytes 12-20/20'), null);
});

test('handoff gives separately readable page notes and explicit omissions', () => {
  const page = getSheet(spring, 2);
  const packet = makeHandoff(spring.directory, spring.directory.window(2, 2), [page], 'window');
  assert.deepEqual(packet.count, { requested: 2, included: 1, missing: 1 });
  assert.deepEqual(packet.missing.map((record) => record.id), ['N-03']);
  assert.match(sheetMarkdown(spring.directory, page), /春测一版/);
  assert.match(sheetMarkdown(spring.directory, page), /潮尺横断两岸同时复测/);
  const check = checkHandoff(packet, spring.directory);
  assert.equal(check.accepted, 1);
  assert.deepEqual(check.rows.map((row) => row.code), ['checked', 'missing']);
  assert.equal(checkHandoff(packet, autumn.directory).rows[0].code, 'unverified');
});

test('station profile filters the selected decoded plates and keeps source coordinates', () => {
  const pages = [getSheet(spring, 2), getSheet(spring, 6)];
  const result = collectStations(pages, 'depth', 'N02', null, null);
  assert.equal(result.total, 6);
  assert.equal(result.points[0].page, 2);
  assert.ok(result.points[0].x > 0);
  const extent = profileExtent(result.points);
  assert.equal(extent.stats.sheets, 1);
  assert.equal(plotStation(extent.stats.highest, extent).width, 100);
  assert.throws(() => parseDepthFilter('10', '5'), /最低水深/);
});

test('request detail preserves exact byte counts and CSV quotes', () => {
  const csv = readTraceCsv([{ id: 1, item: '页,签', owner: '阅读窗', bytes: 8000, useful: 7000 }]);
  assert.match(csv, /实际到脚本字节,取用页字节/);
  assert.match(csv, /"页,签"/);
  assert.match(csv, /8000,7000/);
});
