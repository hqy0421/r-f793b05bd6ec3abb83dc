
const colorStops = [
  [10, 40, 49],
  [22, 81, 93],
  [66, 124, 119],
  [143, 169, 110],
  [228, 192, 126],
  [248, 224, 179],
];

function palette() {
  const output = new Uint8Array(256 * 3);
  const span = 255 / (colorStops.length - 1);
  for (let value = 0; value < 256; value += 1) {
    const index = Math.min(colorStops.length - 2, Math.floor(value / span));
    const mix = (value - index * span) / span;
    for (let component = 0; component < 3; component += 1) {
      const start = colorStops[index][component];
      const end = colorStops[index + 1][component];
      output[value * 3 + component] = Math.round(start + (end - start) * mix);
    }
  }
  return output;
}

const colors = palette();

function texture(context, page) {
  const image = context.createImageData(page.width, page.height);
  for (const [index, value] of page.pixels.entries()) {
    const to = index * 4;
    const from = value * 3;
    image.data[to] = colors[from];
    image.data[to + 1] = colors[from + 1];
    image.data[to + 2] = colors[from + 2];
    image.data[to + 3] = 255;
  }
  context.putImageData(image, 0, 0);
}

function drawReference(context, width, height) {
  context.strokeStyle = '#eef5e98c';
  context.lineWidth = Math.max(1, width / 550);
  context.beginPath();
  for (let k = 1; k < 5; k += 1) {
    const x = (width / 5) * k;
    const y = (height / 5) * k;
    context.moveTo(x, 0);
    context.lineTo(x, height);
    context.moveTo(0, y);
    context.lineTo(width, y);
  }
  context.stroke();

  const scale = Math.min(width * 0.18, 140);
  const edge = Math.min(width * 0.07, 42);
  const y = height - Math.max(7, height * 0.08);
  context.strokeStyle = '#fff4d7';
  context.beginPath();
  context.moveTo(edge, y - 5);
  context.lineTo(edge, y);
  context.lineTo(edge + scale, y);
  context.lineTo(edge + scale, y - 5);
  context.stroke();
}

function drawStations(context, page) {
  const radius = Math.max(2.4, page.width / 190);
  context.fillStyle = '#fff5d7';
  context.strokeStyle = '#183d40';
  context.lineWidth = Math.max(1, radius / 3);
  for (const station of page.notes.stations) {
    context.beginPath();
    context.arc(station.x, station.y, radius, 0, Math.PI * 2);
    context.fill();
    context.stroke();
  }
}

export function drawMap(canvas, page) {
  canvas.width = page.width;
  canvas.height = page.height;
  const context = canvas.getContext('2d', { alpha: false });
  const started = performance.now();
  texture(context, page);
  drawReference(context, page.width, page.height);
  drawStations(context, page);
  performance.measure('制图绘制 ' + page.entry.id, { start: started, end: performance.now() });
}
