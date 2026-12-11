
import { PageStore } from '../delivery/page-store.mjs';
import { TraceBook } from '../delivery/timeline.mjs';
import { libraryOptions, openHttp } from '../delivery/http-reader.mjs';
import { openFile } from '../delivery/file-reader.mjs';
import { Inspection, queryReadText } from './inspection.mjs';
import { ordinalFromHash, ReadingWindow, readSavedPosition, saveReadingPosition } from './navigation.mjs';

export class Desk {
  constructor(repaint) {
    this.repaint = repaint;
    this.options = { volumes: [], presets: [] };
    this.volume = null;
    this.trace = null;
    this.window = null;
    this.store = null;
    this.inspection = new Inspection();
    this.filter = 'all';
    this.searchTerm = '';
    this.queryHits = [];
    this.notice = '正在连接卷库…';
    this.opening = false;
    this.lifecycle = 0;
    this.generation = 0;
    this.length = 3;
    this.mode = 'map';
    this.edition = '';
    this.line = 'range';
    this.labelMatches = [];
  }

  show(message) {
    this.notice = message;
    this.repaint();
  }

  async boot() {
    try {
      this.options = await libraryOptions();
      const initialEdition = new URLSearchParams(location.hash.slice(1)).get('edition');
      this.edition = this.options.volumes.find((volume) => volume.id === initialEdition)?.id
        ?? this.options.volumes[0]?.id;
      if (this.edition) {
        await this.openServer(this.edition, this.line, true);
      }
    } catch (error) {
      this.show(error.message);
    }
  }

  openServer(edition, line, useHash = false) {
    this.edition = edition;
    this.line = line;
    return this.openVolume((trace) => openHttp({ edition, line, trace }), useHash);
  }

  openLocal(file) {
    return this.openVolume((trace) => openFile(file, trace), false);
  }

  async openVolume(create, useHash) {
    const version = ++this.generation;
    const trace = new TraceBook(() => this.repaint());
    this.opening = true;
    this.show('正在打开目录…');
    try {
      const volume = await create(trace);
      if (version !== this.generation) return;
      this.store?.clear();
      this.trace = trace;
      this.volume = volume;
      this.window = new ReadingWindow(volume.directory, this.length);
      this.window.mode = this.mode;
      this.store = new PageStore(volume, () => this.repaint());
      this.inspection = new Inspection();
      this.labelMatches = [];
      this.queryHits = [];
      this.searchTerm = '';
      if (useHash) {
        const ordinal = ordinalFromHash(location.hash, volume.directory.pages.length);
        if (ordinal !== null) this.window.setAnchor(ordinal);
      }
      this.show('打开' + volume.directory.edition);
      this.openWindow();
    } catch (error) {
      if (version === this.generation) this.show(error.message);
    } finally {
      if (version === this.generation) {
        this.opening = false;
        this.repaint();
      }
    }
  }

  navigate(ordinal) {
    if (!this.window?.setAnchor(ordinal)) {
      this.show('请输入卷内有效位置');
      return;
    }
    this.openWindow();
  }

  step(direction) {
    if (this.window) {
      this.navigate(this.window.step(direction));
    }
  }

  openWindow() {
    this.lifecycle += 1;
    saveReadingPosition(this.volume.directory, this.window.first);
    this.notice = '阅读窗 ' + this.window.describe().title;
    for (const entry of this.window.entries()) {
      this.store.open(entry, '阅读窗');
    }
    this.repaint();
  }

  setLength(length) {
    if (this.window) {
      this.window.setLength(length);
      this.length = this.window.length;
      this.openWindow();
    }
  }

  setMode(mode) {
    this.mode = mode === 'text' ? 'text' : 'map';
    if (this.window) {
      this.window.mode = this.mode;
    }
    this.repaint();
  }

  resume() {
    if (!this.window) return;
    const ordinal = readSavedPosition(this.volume.directory);
    if (ordinal === null) {
      this.show('本卷尚未存下阅读位置');
    } else {
      this.navigate(ordinal);
    }
  }

  findLabel(label) {
    if (!this.window) return;
    this.labelMatches = this.window.exact(label);
    if (this.labelMatches.length === 1) {
      this.navigate(this.labelMatches[0].ordinal);
    } else {
      const message = this.labelMatches.length ? '找到同图号，请按图名核对' : '目录没有该印刷图号';
      this.show(message);
    }
  }

  async retry(id) {
    if (!this.store) return;
    const entry = this.volume.directory.get(id);
    if (entry) await this.store.open(entry, '重读', { retry: true });
  }

  toggleInspection(id) {
    if (!this.volume?.directory.get(id)) return;
    const ok = this.inspection.toggle(id);
    this.show(ok ? '已更新对照页' : '最多勾选三张对照页');
  }

  async fetchInspection() {
    if (!this.volume) return;
    const { directory } = this.volume;
    const entries = this.inspection.entries(directory);
    if (!entries.length) {
      this.show('请先勾选对照页');
      return;
    }
    this.show('正在打开所选对照页');
    const store = this.store;
    const results = await Promise.all(entries.map((entry) => store.open(entry, '对照', { retry: true })));
    if (store === this.store) {
      const loaded = results.filter(Boolean).length;
      this.show('对照已读到 ' + loaded + ' / ' + entries.length + ' 页');
    }
  }

  search(term) {
    if (!this.store) return;
    this.searchTerm = term.trim();
    this.queryHits = queryReadText(this.store.loaded(), term);
    this.show('已读页中命中 ' + this.queryHits.length + ' 处');
  }

  windowReady() {
    return this.window?.entries().map((entry) => this.store.ready(entry.id)).filter(Boolean) ?? [];
  }
}
