
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { buildSurveyVolume } from '../folio/volume.mjs';
import { editionIds } from '../folio/survey.mjs';
import { directoryFromBytes } from '../folio/directory.mjs';
import { encodeJson, fnv32, hex32 } from '../folio/format.mjs';

export const presets = Object.freeze([
  { id: 'range', label: '标准范围线', description: '按浏览器指定的字节范围立即交付。' },
  { id: 'slow', label: '慢速范围线', description: '本地分批交付，方便观察先后次序和快跳。' },
  { id: 'whole', label: '仅整卷兼容线', description: '对照只支持整卷交付的旧资料柜。' },
  { id: 'short', label: '一次短读线', description: '第二格首次交付中断，重读时正常交付。' },
]);

function describeVolume({ bytes, directory }) {
  const etag = '"' + directory.id + '-' + hex32(fnv32(bytes)) + '"';
  const expectedShortRead = directory.at(2);
  return {
    bytes,
    directory,
    etag,
    expectedShortRead,
    brief: directory.brief(),
    metadata: encodeJson(directory.serialize()),
  };
}

export class Library {
  static async open(dataRoot) {
    const volumes = new Map();
    for (const id of editionIds) {
      let volume;
      if (dataRoot) {
        const bytes = await readFile(join(dataRoot, id + '.rfv'));
        volume = { bytes, directory: directoryFromBytes(bytes) };
      } else {
        volume = buildSurveyVolume(id);
      }
      volumes.set(id, describeVolume(volume));
    }
    return new Library(volumes);
  }

  constructor(volumes) {
    this.volumes = volumes;
    this.presetById = new Map(presets.map((preset) => [preset.id, preset]));
    this.cutRuns = new Map();
  }

  publicListing() {
    return {
      volumes: [...this.volumes.values()].map((volume) => volume.brief),
      presets,
    };
  }

  get(id) {
    return this.volumes.get(id);
  }

  preset(id) {
    return this.presetById.get(id ?? 'range');
  }

  markCut(volume, range, run) {
    const target = volume.expectedShortRead;
    if (!range || range.start > target.start || range.end < target.start + 8192) {
      return false;
    }
    if (range.end < target.end && range.start < target.start) {
      return false;
    }
    const key = run + ':' + volume.directory.id;
    if (this.cutRuns.has(key)) {
      return false;
    }
    this.cutRuns.set(key, true);
    if (this.cutRuns.size > 240) {
      const [oldest] = this.cutRuns.keys();
      this.cutRuns.delete(oldest);
    }
    return true;
  }
}
