import { boxFacetVertices, neighborSliceOffsets } from '../geometry.js';
import { cellHighlightColor, resizeCanvas } from '../renderer.js';

const epsilon = 1e-8;
const highlightColor = `rgb(${cellHighlightColor.map(channel => Math.round(channel * 255)).join(',')})`;

function hullHalf(points) {
  const hull = [];
  for (const point of points) {
    while (hull.length >= 2) {
      const [a, b] = hull.slice(-2);
      const turn = (b[0] - a[0]) * (point[1] - a[1]) - (b[1] - a[1]) * (point[0] - a[0]);
      if (turn > epsilon) break;
      hull.pop();
    }
    hull.push(point);
  }
  return hull;
}

function projectHull(vertices) {
  const sorted = vertices.map(([, , z, w]) => [z, w]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const points = sorted.filter((point, index) => !index
    || Math.abs(point[0] - sorted[index - 1][0]) > epsilon
    || Math.abs(point[1] - sorted[index - 1][1]) > epsilon);
  if (points.length < 3) return points;
  const lower = hullHalf(points);
  const upper = hullHalf(points.reverse());
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

function cutSpan(hull, w) {
  const zValues = [];
  for (const [index, [z0, w0]] of hull.entries()) {
    const [z1, w1] = hull[(index + 1) % hull.length];
    if (Math.abs(w - w0) < epsilon) zValues.push(z0);
    if ((w0 < w && w < w1) || (w1 < w && w < w0)) zValues.push(z0 + (w - w0) * (z1 - z0) / (w1 - w0));
  }
  return zValues.length ? [Math.min(...zValues), Math.max(...zValues)] : null;
}

export function createZWDiagram(panel, onScrub, onChange) {
  const canvas = panel.querySelector('canvas');
  const slider = panel.querySelector('#zw-scrub');
  const readout = panel.querySelector('#zw-position');
  const cell = panel.querySelector('#zw-cell');
  const context = canvas.getContext('2d');
  let plot;
  let drag;

  function scrub(event) {
    const y = event.clientY - canvas.getBoundingClientRect().top - canvas.clientTop;
    const fraction = Math.max(0, Math.min(1, (y - drag.top) / drag.size));
    onScrub(Math.round(drag.extent * (1 - 2 * fraction) * 100) / 100);
  }

  canvas.addEventListener('pointerdown', event => {
    if (!plot || drag || event.button !== 0) return;
    drag = { ...plot, id: event.pointerId };
    canvas.setPointerCapture(event.pointerId);
    scrub(event);
  });
  canvas.addEventListener('pointermove', event => {
    if (drag?.id === event.pointerId) scrub(event);
  });
  canvas.addEventListener('lostpointercapture', event => {
    if (drag?.id !== event.pointerId) return;
    drag = undefined;
    onChange();
  });
  slider.addEventListener('input', () => onScrub(slider.valueAsNumber));
  cell.addEventListener('change', onChange);

  function draw(shape, referenceW, { range, layersPerSide, opacity, selectedFacet }) {
    const extent = drag?.extent ?? Math.max(10, range, Math.ceil(Math.abs(referenceW) / 5) * 5);
    slider.min = -extent;
    slider.max = extent;
    slider.value = referenceW;
    readout.textContent = `W ${referenceW.toFixed(2).replace('-', '−')}`;
    if (!context || !canvas.clientWidth || !canvas.clientHeight) return;

    const [pixelWidth, pixelHeight] = resizeCanvas(canvas);
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const size = Math.max(1, Math.min(width - 45, height - 34));
    const left = (width - size) / 2 + 5;
    const top = (height - size) / 2 - 3;
    const right = left + size;
    const bottom = top + size;
    const x = z => left + (z + extent) * size / (2 * extent);
    const y = w => top + (extent - w) * size / (2 * extent);
    plot = { top, size, extent };

    function line(x0, y0, x1, y1) {
      context.beginPath();
      context.moveTo(x0, y0);
      context.lineTo(x1, y1);
      context.stroke();
    }

    function drawHull(hull, outline, fill) {
      context.beginPath();
      for (const [index, [z, w]] of hull.entries()) {
        if (index) context.lineTo(x(z), y(w));
        else context.moveTo(x(z), y(w));
      }
      context.closePath();
      context.strokeStyle = outline;
      context.fillStyle = fill;
      context.lineWidth = 1.5;
      context.fill();
      context.stroke();
    }

    context.setTransform(pixelWidth / width, 0, 0, pixelHeight / height, 0, 0);
    context.clearRect(0, 0, width, height);
    context.lineWidth = 1;
    for (const tick of [-extent, -extent / 2, 0, extent / 2, extent]) {
      context.strokeStyle = tick === 0 ? '#526582' : '#2a364a';
      line(x(tick), top, x(tick), bottom);
      line(left, y(tick), right, y(tick));
    }

    const outline = projectHull(shape.vertices);
    drawHull(outline, '#86a8e0', '#83adff22');
    if (selectedFacet !== undefined) {
      drawHull(projectHull(boxFacetVertices(shape, selectedFacet)), highlightColor, '#ffc26126');
    }

    context.lineWidth = 1;
    context.strokeStyle = '#b9ceff';
    context.setLineDash([4, 4]);
    for (const offset of neighborSliceOffsets(range, layersPerSide, opacity)) {
      context.globalAlpha = .12 + opacity * (.95 - .55 * offset / range);
      for (const w of [referenceW - offset, referenceW + offset]) {
        if (Math.abs(w) <= extent) line(left, y(w), right, y(w));
      }
    }
    context.setLineDash([]);
    context.globalAlpha = 1;

    const referenceY = y(referenceW);
    context.strokeStyle = '#b9ceff';
    context.lineWidth = 1.5;
    line(left, referenceY, right, referenceY);
    const span = cutSpan(outline, referenceW);
    if (span) {
      context.strokeStyle = '#f0f5ff';
      context.lineWidth = 3;
      line(x(span[0]), referenceY, x(span[1]), referenceY);
    }

    context.fillStyle = '#acb8cd';
    context.font = '11px ui-monospace, monospace';
    context.textBaseline = 'middle';
    context.textAlign = 'right';
    context.fillText('W', left - 8, top);
    context.fillText(extent, left - 6, top + 13);
    context.fillText(`−${extent}`, left - 6, bottom - 3);
    context.textAlign = 'center';
    context.fillText(`−${extent}`, left, bottom + 13);
    context.fillText(extent, right, bottom + 13);
    context.fillText('Z', x(0), bottom + 13);
  }

  return {
    canvas,
    draw,
    get selectedFacet() { return cell.value === '' ? undefined : Number(cell.value); },
  };
}
