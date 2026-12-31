import { resizeCanvas } from './renderer.js';

const mono = 'ui-monospace, SFMono-Regular, Consolas, monospace';
const accent = '#d6ef97';

function layerDistance(w, low, high) {
  return Math.max(low - w, w - high, 0);
}

function rectangleFits(rectangle, bounds, occupied) {
  const { x, y, width, height } = rectangle;
  return x >= 5 && y >= 5 && x + width <= bounds[0] - 5 && y + height <= bounds[1] - 5 && occupied.every(other => {
    return x + width < other.x || other.x + other.width < x || y + height < other.y || other.y + other.height < y;
  });
}

export function createMinimap(canvas, { roads, landmarks }) {
  const context = canvas.getContext('2d');

  return player => {
    const [pixelWidth, pixelHeight] = resizeCanvas(canvas);
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    context.setTransform(pixelWidth / width, 0, 0, pixelHeight / height, 0, 0);

    const [x, , z, w] = player.position;
    const midX = width / 2;
    const midY = height / 2;
    const mapScale = Math.min(width, height) / 82;
    const mapX = worldX => midX + (worldX - x) * mapScale;
    const mapY = worldZ => midY - (worldZ - z) * mapScale;

    context.fillStyle = '#243431';
    context.fillRect(0, 0, width, height);
    context.strokeStyle = '#344642';
    context.lineWidth = 1;
    context.beginPath();
    const halfWidth = width / (2 * mapScale);
    const halfHeight = height / (2 * mapScale);
    for (let worldX = Math.ceil((x - halfWidth) / 10) * 10; worldX <= x + halfWidth; worldX += 10) {
      context.moveTo(mapX(worldX), 0);
      context.lineTo(mapX(worldX), height);
    }
    for (let worldZ = Math.ceil((z - halfHeight) / 10) * 10; worldZ <= z + halfHeight; worldZ += 10) {
      context.moveTo(0, mapY(worldZ));
      context.lineTo(width, mapY(worldZ));
    }
    context.stroke();

    const roadSections = roads.map(road => ({ ...road, distance: layerDistance(w, road.w0, road.w1) }));
    for (const current of [false, true]) {
      context.beginPath();
      for (const { x0, x1, z0, z1, distance } of roadSections) {
        if ((distance === 0) !== current || distance > 19) continue;
        context.rect(mapX(x0), mapY(z1), (x1 - x0) * mapScale, (z1 - z0) * mapScale);
      }
      context.lineWidth = current ? 3 : 1;
      context.strokeStyle = current ? '#778482' : '#49605b';
      context.fillStyle = current ? '#535f64' : '#2d4140';
      context.stroke();
      context.fill();
    }

    const markers = [];
    for (const landmark of landmarks) {
      const distance = layerDistance(w, landmark.w - landmark.extent, landmark.w + landmark.extent);
      const px = mapX(landmark.x);
      const py = mapY(landmark.z);
      if (distance > 19 || px < 6 || py < 6 || px > width - 6 || py > height - 6) continue;
      markers.push({ ...landmark, px, py, distance });
      context.beginPath();
      if (distance === 0) {
        context.arc(px, py, 4, 0, 2 * Math.PI);
        context.fillStyle = landmark.color;
        context.fill();
        context.strokeStyle = '#152323';
      } else {
        context.moveTo(px, py - 4);
        context.lineTo(px + 4, py);
        context.lineTo(px, py + 4);
        context.lineTo(px - 4, py);
        context.closePath();
        context.fillStyle = '#263936';
        context.fill();
        context.strokeStyle = landmark.color;
      }
      context.lineWidth = 1.15;
      context.stroke();
    }

    const occupied = [
      { x: width - 34, y: 7, width: 27, height: 36 },
      { x: midX - 12, y: midY - 12, width: 24, height: 24 },
      ...markers.map(({ px, py }) => ({ x: px - 5, y: py - 5, width: 10, height: 10 })),
    ];
    context.textAlign = 'left';
    context.textBaseline = 'middle';
    context.font = `10px ${mono}`;
    context.lineJoin = 'round';
    context.lineWidth = 3;
    context.strokeStyle = '#243431';
    for (const marker of markers.sort((a, b) => a.distance - b.distance)) {
      const { name, w: markerW, distance, px, py } = marker;
      const label = distance > 0 ? `${name} ${markerW > w ? '+' : '−'}W` : name;
      const labelWidth = context.measureText(label).width + 2;
      const options = [[px + 7, py - 6], [px - labelWidth - 7, py - 6], [px - labelWidth / 2, py - 18], [px - labelWidth / 2, py + 7]];
      for (const [labelX, labelY] of options) {
        const bounds = { x: labelX, y: labelY, width: labelWidth, height: 12 };
        if (!rectangleFits(bounds, [width, height], occupied)) continue;
        occupied.push(bounds);
        context.fillStyle = distance > 0 ? '#a7bab0' : '#e3eae3';
        context.strokeText(label, labelX, labelY + 6);
        context.fillText(label, labelX, labelY + 6);
        break;
      }
    }

    context.fillStyle = '#becbc1';
    context.textAlign = 'center';
    context.fillText('+Z', width - 19, 15);
    context.beginPath();
    context.moveTo(width - 24, 30);
    context.lineTo(width - 19, 23);
    context.lineTo(width - 14, 30);
    context.moveTo(width - 19, 23);
    context.lineTo(width - 19, 36);
    context.strokeStyle = '#91a59b';
    context.lineWidth = 1;
    context.stroke();

    const [forwardX, , forwardZ] = player.basis[2];
    context.save();
    context.translate(midX, midY);
    context.fillStyle = accent;
    context.strokeStyle = '#172321';
    context.lineWidth = 2;
    context.beginPath();
    if (Math.hypot(forwardX, forwardZ) < .08) {
      context.arc(0, 0, 5, 0, 2 * Math.PI);
    } else {
      context.rotate(Math.atan2(forwardX, forwardZ));
      context.moveTo(0, -10);
      context.lineTo(7, 7);
      context.lineTo(0, 4);
      context.lineTo(-7, 7);
      context.closePath();
    }
    context.fill();
    context.stroke();
    context.restore();
  };
}
