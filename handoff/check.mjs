
const handoffLimit = 4 * 1024 * 1024;
const pageLimit = 320;

function report(code, label, detail) {
  return { code, label, detail };
}

function editionMatches(reference, brief) {
  return reference.id === brief?.id
    && reference.edition === brief.edition
    && reference.surveyDate === brief.surveyDate
    && reference.size === brief.size
    && reference.pages.length === brief.pageCount;
}

function compareDescriptor(sheet, reference) {
  const descriptor = reference.get(sheet.id);
  if (!descriptor) {
    return report('unmapped', sheet.label, '本版目录没有这张图');
  }
  if (descriptor.label !== sheet.label || descriptor.ordinal !== sheet.position) {
    return report('unmapped', sheet.label, '图号或卷内位置和目录不符');
  }

  const address = sheet.sheetAddress;
  if (!address || descriptor.start !== address.start || descriptor.end !== address.end) {
    return report('address', sheet.label, '页地址和目录不符');
  }
  if (descriptor.checksum !== address.checksum) {
    return report('fingerprint', sheet.label, '页体指纹和目录不符');
  }
  return report('checked', sheet.label, '所列页地址和指纹与目录相符');
}

function hasEntryData(entry) {
  return typeof entry?.id === 'string'
    && typeof entry.label === 'string'
    && Number.isInteger(entry.position)
    && entry.position > 0;
}

function textIsUsable(text) {
  return typeof text?.summary === 'string'
    && text.summary.trim().length > 0
    && typeof text.scale === 'string'
    && typeof text.waterLevel === 'string'
    && Array.isArray(text.paragraphs)
    && text.paragraphs.length > 0
    && text.paragraphs.every((paragraph) => typeof paragraph === 'string')
    && Array.isArray(text.stations)
    && text.stations.every((station) => typeof station?.name === 'string'
      && Number.isFinite(station.depth)
      && Number.isInteger(station.x)
      && Number.isInteger(station.y));
}

function packetLists(packet) {
  if (packet?.format !== 'range-folio-handoff-1'
      || !Array.isArray(packet.sheets)
      || !Array.isArray(packet.missing)
      || typeof packet.volume?.title !== 'string') {
    throw new Error('该文件不是 RangeFolio 交接单');
  }
  if (packet.sheets.length + packet.missing.length > pageLimit) {
    throw new Error('交接页数超过支持范围');
  }
  return { included: packet.sheets, missing: packet.missing };
}

function hasValidCount(count, included, missing) {
  return count?.requested === included.length + missing.length
    && count.included === included.length
    && count.missing === missing.length;
}

export function checkHandoff(packet, current) {
  const { included, missing } = packetLists(packet);
  const sameEdition = current ? editionMatches(current, packet.volume) : false;
  const overview = [];
  if (!sameEdition) {
    overview.push('交接单声明的卷和当前目录不同，当前目录不能校验其页地址。');
  }
  if (!hasValidCount(packet.count, included, missing)) {
    overview.push('交接单所列数量与随件图页不一致。');
  }
  if (!included.length) {
    overview.push('交接单没有可阅读的正文。');
  }

  const seen = new Set();
  const rows = [];
  for (const entry of [...included, ...missing]) {
    const label = entry?.label ?? '图号未填写';
    if (!hasEntryData(entry)) {
      rows.push(report('record', label, '图号、页标识或卷内位置未填写完整'));
      continue;
    }
    if (seen.has(entry.id)) {
      rows.push(report('duplicate', label, '该图在交接单中重复出现'));
      continue;
    }
    seen.add(entry.id);
    if (missing.includes(entry)) {
      rows.push(report('missing', label, '原交接单列为缺页'));
    } else if (!textIsUsable(entry.text)) {
      rows.push(report('record', label, '正文或测点资料不完整'));
    } else if (sameEdition) {
      rows.push(compareDescriptor(entry, current));
    } else {
      rows.push(report('unverified', label, '正文可读，等待同版目录核对页地址'));
    }
  }

  const accepted = rows.filter((row) => row.code === 'checked').length;
  return {
    heading: packet.volume.title + ' · ' + (packet.volume.edition ?? '版次未填'),
    overview,
    accepted,
    included: included.length,
    missing: missing.length,
    rows,
  };
}

export async function openHandoff(file) {
  if (file.size > handoffLimit) throw new Error('交接单过大');
  try {
    return JSON.parse(await file.text());
  } catch {
    throw new Error('交接单不是可读取的 JSON');
  }
}
