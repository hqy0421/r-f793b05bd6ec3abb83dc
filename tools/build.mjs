
import { cp, mkdir, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { buildSurveyVolume } from '../folio/volume.mjs';
import { editionIds } from '../folio/survey.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const site = join(root, 'dist', 'site');
const data = join(root, 'dist', 'data');
await mkdir(site, { recursive: true });
await mkdir(data, { recursive: true });
const inventory = [];
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');

for (const id of editionIds) {
  const volume = buildSurveyVolume(id);
  const volumeFilename = id + '.rfv';
  const metadataFilename = id + '.json';
  await writeFile(join(data, volumeFilename), volume.bytes);
  await writeFile(join(data, metadataFilename), volume.catalogBytes);
  inventory.push({
    file: 'data/' + volumeFilename,
    bytes: volume.bytes.length,
    catalogBytes: volume.catalogBytes.length,
    pages: volume.directory.pages.length,
    sha256: digest(volume.bytes),
  });
}

const appDirectories = ['bench', 'delivery', 'folio', 'handoff', 'view'];
await cp(join(root, 'index.html'), join(site, 'index.html'));
for (const folder of appDirectories) {
  await mkdir(join(site, folder), { recursive: true });
  for (const entry of await readdir(join(root, folder), { withFileTypes: true })) {
    if (entry.isFile() && /[.](?:mjs|css)$/u.test(entry.name)) {
      await cp(join(root, folder, entry.name), join(site, folder, entry.name));
    }
  }
}

await writeFile(join(root, 'dist', 'inventory.json'), JSON.stringify(inventory, null, 2));
for (const item of inventory) {
  console.log(item.file + ' ' + item.pages + ' 页 ' + item.bytes + ' 字节 ' + item.sha256);
}
