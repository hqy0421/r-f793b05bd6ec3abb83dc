
const sectors = [
  {
    name: '北汊',
    code: 'N',
    terrain: '滩脊与潮沟',
    approach: '沿灰岩导标接近，过岸线折角后重新检查零点',
    hazard: '退潮后东侧浅坡露出，船上记录与岸侧界标分开',
    datum: '北汊外侧基点',
  },
  {
    name: '西湾',
    code: 'W',
    terrain: '避风港与沉积带',
    approach: '从旧桩群的外侧进入，以南侧白标作为回望方向',
    hazard: '湾口附近底质变化较快，剖面数据只供同日期横比',
    datum: '西湾潮位台',
  },
  {
    name: '沙梁',
    code: 'S',
    terrain: '沙洲与深槽',
    approach: '按沙洲外缘进行第二次过线，拐点处记录有效潮位',
    hazard: '低潮时输沙脊与槽边位置不重合，分开标记',
    datum: '沙梁中部标钉',
  },
  {
    name: '外港',
    code: 'E',
    terrain: '外航道与礁线',
    approach: '保持外航道回视方向，避开只有风平时才显现的白沫线',
    hazard: '外港深槽测点以先后两次测读的较深值校核',
    datum: '外港卸载平台',
  },
];

const sheetNames = [
  '进港导线', '两岸潮尺', '回水断面', '近岸浅槽',
  '坡脚测点', '密栅精测', '斜越等深', '外围合测',
];

export const editionIds = ['spring', 'autumn'];

export function volumeInfo(id) {
  if (id === 'spring') {
    return { id, edition: '春测一版', title: '北湾测绘卷', surveyDate: '2026-03-20' };
  }
  if (id === 'autumn') {
    return { id, edition: '秋测复核版', title: '北湾测绘卷', surveyDate: '2026-09-22' };
  }
  throw new RangeError('版次不存在');
}

function sheetDescriptor(sector, index) {
  const number = index + 1;
  return {
    id: sector.code + '-' + String(number).padStart(2, '0'),
    label: sector.code + String(number).padStart(2, '0'),
    title: sector.name + sheetNames[index],
    sector: sector.name,
    survey: sector,
    number,
    dense: index === 5,
  };
}

export function surveyOrder(id) {
  const records = sectors.flatMap((sector) => sheetNames.map((_, index) => sheetDescriptor(sector, index)));
  if (id === 'autumn') {
    const northSecond = records.splice(1, 1)[0];
    const foldout = {
      ...sheetDescriptor(sectors[0], 1),
      id: 'N-FX',
      label: 'N02',
      title: '北汊潮尺折页',
      number: 12,
    };
    records.splice(4, 0, northSecond, foldout);
  }
  return records;
}

function normalizedSeed(descriptor, editionIndex) {
  const letter = descriptor.id.charCodeAt(0);
  return letter * 41 + descriptor.number * 23 + editionIndex * 11;
}

function rasterDimensions(descriptor) {
  if (descriptor.dense) {
    return { width: 1312, height: 880 };
  }
  if (descriptor.number === 2) {
    return { width: 320, height: 220 };
  }
  return {
    width: 176 + 16 * ((descriptor.number + 1) % 4),
    height: 104 + 16 * (descriptor.number % 3),
  };
}

function makeStations(descriptor, dimensions, seed) {
  return Array.from({ length: 6 }, (_, index) => {
    const position = index + 1;
    const x = Math.floor((dimensions.width * position) / 8);
    const y = Math.floor(dimensions.height * (0.22 + (index % 3) * 0.23));
    const depth = Math.round((3 + seed % 9 + position * 0.37 + (index % 2) * 0.43) * 100) / 100;
    const note = index % 2 === 0 ? '按' + descriptor.survey.datum + '补测' : '记录返程测读';
    return { name: descriptor.label + ' · ' + position + '号', x, y, depth, note };
  });
}

function makeNotes(descriptor, dimensions, editionId, seed) {
  const { title, label, survey, number } = descriptor;
  const issued = volumeInfo(editionId);
  const lead = title + '记录了' + survey.terrain + '的局部地貌。'
    + '测量按照' + issued.edition + '的现场记录组织，保留本次测读的图幅和测点。';
  const crossCheck = '北端潮尺手记与' + survey.datum + '读数对照，记入图上编号 ' + label + '。'
    + '复测现场如需查询潮尺，先核查测读方向，再处理对应测点。';
  const entryNote = number === 2
    ? '潮尺横断两岸同时复测。潮尺西端使用新的标桩，东端沿用上次刻线。'
    : '各断面的水位改正随班记注。过潮沟后返回本页标明的起测岸。';
  const paragraphs = [lead, survey.approach + '。' + crossCheck, entryNote, survey.hazard + '。'];
  if (descriptor.dense) {
    paragraphs.push('精测栅格保留每一点相对深浅的独立记录。近岸狭长槽的高差不能从等深线平均值推断。');
  }
  return {
    summary: '本张以' + survey.datum + '校准' + survey.terrain + '，共登记六个复核测点。',
    waterLevel: '相对' + survey.datum + ' +' + (0.4 + (seed % 13) * 0.08).toFixed(2) + ' m',
    scale: descriptor.dense ? '1:750' : '1:2 500',
    paragraphs,
    stations: makeStations(descriptor, dimensions, seed),
  };
}

function clampByte(value) {
  return Math.max(0, Math.min(255, Math.round(value)));
}

function makeRaster(dimensions, seed) {
  const { width, height } = dimensions;
  const pixels = new Uint8Array(width * height);
  const phase = (seed % 67) / 31;
  const coast = new Float32Array(width);
  const lateral = new Float32Array(width);
  for (let x = 0; x < width; x += 1) {
    const normalized = x / width;
    coast[x] = 0.33 + 0.13 * Math.sin(normalized * 8 + phase);
    lateral[x] = 31 * Math.cos(normalized * 15 + phase);
  }
  for (let y = 0; y < height; y += 1) {
    const normalized = y / height;
    const cross = Math.sin(normalized * 11 + phase);
    for (let x = 0; x < width; x += 1) {
      const distance = normalized - coast[x];
      const contour = Math.abs(distance) < 0.025 ? 20 : 0;
      const grain = ((x * 11 + y * 17 + seed) % 13) - 6;
      pixels[y * width + x] = clampByte(95 + distance * 125 + lateral[x] * cross + contour + grain);
    }
  }
  return pixels;
}

export function makeSurveySheet(descriptor, editionId) {
  const dimensions = rasterDimensions(descriptor);
  const seed = normalizedSeed(descriptor, editionId === 'autumn' ? 1 : 0);
  return {
    ...dimensions,
    notes: makeNotes(descriptor, dimensions, editionId, seed),
    pixels: makeRaster(dimensions, seed),
  };
}
