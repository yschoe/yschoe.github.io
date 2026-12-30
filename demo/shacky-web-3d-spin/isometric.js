'use strict';

const WOODLAND_SHORES = ['#74744b', '#93865a'];

function isWater(ground) {
  return ground === 'water' || ground === 'deep-water';
}

function tileNoise(x, y) {
  let seed = Math.imul(x + 1, 374761393) + Math.imul(y + 1, 668265263);
  seed = Math.imul(seed ^ (seed >>> 13), 1274126177);
  return ((seed ^ (seed >>> 16)) >>> 0) / 4294967296;
}

function fitCanvas(canvas, width, height) {
  const scale = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext('2d');
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  return ctx;
}

class IsometricView {
  constructor(canvas) {
    this.canvas = canvas;
    this.resize();
    new ResizeObserver(() => this.resize()).observe(canvas);
  }

  resize() {
    this.width = this.canvas.clientWidth;
    this.height = this.canvas.clientHeight;
    this.ctx = fitCanvas(this.canvas, this.width, this.height);
    this.unit = Math.max(58, Math.min(94, this.width / 10.1));
    this.rise = this.unit / Math.sqrt(3);
  }

  project(x, y, z = 0) {
    return [(x - y) * this.unit / 2 + this.width / 2, (x + y) * this.rise / 2 - z * this.rise + this.height * 0.53];
  }

  face(color, points, line = color) {
    const ctx = this.ctx;
    ctx.beginPath();
    ctx.moveTo(...this.project(...points[0]));
    for (let index = 1; index < points.length; index += 1) ctx.lineTo(...this.project(...points[index]));
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = line;
    ctx.lineWidth = 0.75;
    ctx.stroke();
  }

  line(color, width, points) {
    const ctx = this.ctx;
    ctx.beginPath();
    ctx.moveTo(...this.project(...points[0]));
    for (let index = 1; index < points.length; index += 1) ctx.lineTo(...this.project(...points[index]));
    ctx.lineCap = 'round';
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  }

  ellipse(color, x, y, z, rx, ry = rx * 0.46) {
    const ctx = this.ctx;
    const [px, py] = this.project(x, y, z);
    ctx.beginPath();
    ctx.ellipse(px, py, rx * this.unit, ry * this.unit, 0, 0, 2 * Math.PI);
    ctx.fillStyle = color;
    ctx.fill();
  }

  box(x, y, z, w, d, h, [top, left, right]) {
    const x2 = x + w;
    const y2 = y + d;
    const z2 = z + h;
    this.face(left, [[x, y2, z], [x2, y2, z], [x2, y2, z2], [x, y2, z2]]);
    this.face(right, [[x2, y, z], [x2, y2, z], [x2, y2, z2], [x2, y, z2]]);
    this.face(top, [[x, y, z2], [x2, y, z2], [x2, y2, z2], [x, y2, z2]]);
  }

  peak(x, y, z, radius, h, [left, right, shade], tilt = 0) {
    const tip = [x + tilt, y - tilt / 2, z + h];
    const west = [x - radius, y - radius, z];
    const east = [x + radius, y - radius, z];
    const front = [x + radius, y + radius, z];
    const back = [x - radius, y + radius, z];
    this.face(shade, [west, east, tip]);
    this.face(left, [back, front, tip]);
    this.face(right, [east, front, tip]);
  }

  ground(cell, time, { groundColors, shoreColors = WOODLAND_SHORES }) {
    const { x, y, ground, noise } = cell;
    const colors = groundColors[ground];
    const color = colors[Math.floor(noise * colors.length)];
    const left = x - 0.5;
    const right = x + 0.5;
    const back = y - 0.5;
    const front = y + 0.5;
    const water = isWater(ground);
    const z = water ? -0.14 : 0;

    if (!water && cell.waterX) this.face(shoreColors[0], [[right, back, -0.15], [right, front, -0.15], [right, front, 0], [right, back, 0]]);
    if (!water && cell.waterY) this.face(shoreColors[1], [[left, front, -0.15], [right, front, -0.15], [right, front, 0], [left, front, 0]]);
    this.face(color, [[left, back, z], [right, back, z], [right, front, z], [left, front, z]]);
    this.line(water ? '#83bcc11b' : '#d5dc941d', 0.7, [[left, front, z], [left, back, z], [right, back, z]]);

    if (water) {
      const ripple = Math.sin(time / 720 + noise * 25) * 0.05;
      this.line(noise > 0.5 ? '#9fe1d282' : '#9fe1d242', 1, [[x - 0.23 + ripple, y + 0.2, z], [x + 0.05 + ripple, y - 0.08, z]]);
      if (noise > 0.31) this.line('#a8ded84d', 1, [[x + 0.1, y + 0.29, z], [x + 0.3, y + 0.09, z]]);
      return;
    }

    if (ground === 'lava' || ground === 'crust') {
      const shimmer = Math.sin(time / 550 + noise * 15);
      const drift = shimmer * 0.045;
      const vein = ground === 'lava' ? '#ffd068a6' : '#ed784eaa';
      this.line(vein, 1.5, [[left + 0.06, y + 0.22, 0.01], [x - 0.17, y + drift, 0.01], [x + 0.18, y + 0.09, 0.01], [right - 0.04, y - 0.25, 0.01]]);
      if (ground === 'lava' && shimmer > 0.15) this.ellipse('#ffe488ad', x + 0.16, y - 0.22, 0.015, 0.025 + drift);
    } else if (ground === 'boardwalk') {
      for (const offset of [-0.24, 0.05, 0.32]) {
        this.line('#675e584e', 1, [[left, y + offset, 0.01], [right, y + offset, 0.01]]);
      }
    } else if (ground === 'ice') {
      this.line('#d5edf0a0', 1, [[x - 0.3, y + 0.22, 0.01], [x - 0.1, y - 0.03, 0.01], [x + 0.28, y - 0.1, 0.01]]);
      if (noise > 0.4) this.line('#4c82945e', 1.4, [[x - 0.1, y - 0.03, 0.01], [x + 0.12, y + 0.26, 0.01]]);
    } else if (ground === 'slope') {
      for (const offset of [-0.23, 0.03, 0.28]) {
        this.line('#d8e7ed95', 1.4, [[x - 0.33, y + offset, 0.02], [x - 0.03, y + offset - 0.12, 0.02], [x + 0.31, y + offset - 0.18, 0.02]]);
      }
    }

    if ((ground === 'grass' && !cell.landmark) || ground === 'forest') {
      const greens = ['#e1ce7d7a', '#b7c579a0', '#3b56368c'];
      for (let i = 0; i < 4; i += 1) {
        const offset = (noise * (i + 2.43)) % 1;
        const gx = x + (offset - 0.5) * 0.78;
        const gy = y + ((((noise + 0.73) * (i + 1.92)) % 1) - 0.5) * 0.8;
        this.line(greens[i % greens.length], 1.05, [[gx - 0.025, gy, 0], [gx + 0.01, gy, 0.035]]);
        if (i === 1 && noise > 0.76) this.ellipse('#e8ba78ac', gx + 0.045, gy + 0.04, 0.02, 0.014, 0.011);
      }
    }
  }

  tree(x, y, noise) {
    const height = 0.87 + noise * 0.37;
    const b = 0.24 + noise * 0.11;
    this.ellipse('#263e2691', x + 0.13, y + 0.1, 0, b * 1.07);
    this.box(x - 0.065, y - 0.06, 0, 0.13, 0.12, 0.41, ['#876c4c', '#694f35', '#4e412d']);
    this.peak(x, y, height * 0.26, b, height * 0.64, ['#4f7040', '#344f35', '#3c5836'], -0.06);
    this.peak(x - 0.015, y, height * 0.47, b * 0.81, height * 0.6, ['#63864c', '#456641', '#526f41'], 0.025);
    this.peak(x, y - 0.02, height * 0.67, b * 0.59, height * 0.46, ['#789857', '#56794c', '#607e47'], -0.025);
    if (noise < 0.32) this.peak(x - 0.28, y + 0.19, 0.08, 0.13, 0.36, ['#7c9250', '#4c6e45', '#506e3e']);
  }

  rock(x, y, noise) {
    const h = 0.47 + noise * 0.66;
    this.ellipse('#383f2d80', x + 0.09, y + 0.11, 0, 0.37);
    this.peak(x + 0.11, y + 0.19, 0.025, 0.23, h * 0.53, ['#b2a48a', '#7c786d', '#8a8675'], -0.06);
    this.peak(x - 0.04, y - 0.06, 0.025, 0.39, h, ['#b3aa92', '#77796f', '#908e7a'], -0.09);
    if (h > 0.84) this.peak(x - 0.09, y - 0.025, h * 0.55, 0.18, h * 0.47, ['#e3d9bc', '#a8aa9c', '#b8b6a3'], -0.04);
  }

  snowPine(x, y, noise) {
    const height = 0.79 + noise * 0.50;
    this.ellipse('#4256676b', x + 0.04, y + 0.06, 0, 0.29);
    this.box(x - 0.05, y - 0.055, 0, 0.10, 0.11, 0.34, ['#7f7470', '#677170', '#55616b']);
    this.peak(x, y, height * 0.23, 0.27, height * 0.57, ['#557780', '#345762', '#44646c'], -0.025);
    this.peak(x, y, height * 0.40, 0.22, height * 0.55, ['#90adb5', '#5d7e89', '#6e919b'], -0.035);
    this.peak(x, y - 0.018, height * 0.60, 0.155, height * 0.46, ['#e3edf0', '#9eb8c3', '#b3cad1'], -0.045);
  }

  alpinePeak(x, y, noise) {
    const height = 0.88 + noise * 0.87;
    this.ellipse('#4256676b', x + 0.04, y + 0.06, 0, 0.39);
    this.peak(x + 0.12, y + 0.14, 0.03, 0.28, height * 0.54, ['#8597a7', '#586a7c', '#4a5e72'], 0.10);
    this.peak(x - 0.055, y - 0.04, 0.02, 0.40, height, ['#8090a2', '#596b80', '#495e74'], -0.11);
    this.peak(x - 0.11, y - 0.04, height * 0.55, 0.18, height * 0.47, ['#f1f5ec', '#a9c1cd', '#c0d2d8'], -0.06);
  }

  basaltSpire(x, y, noise) {
    const height = 0.51 + noise * 0.85;
    this.ellipse('#32192399', x, y, 0, 0.38);
    this.peak(x - 0.07, y - 0.08, 0.02, 0.34, height, ['#653a40', '#42272e', '#542e31'], -0.07);
    this.peak(x + 0.15, y + 0.14, 0.02, 0.22, height * 0.61, ['#83504a', '#553238', '#663b3e'], 0.06);
    this.line('#d87f5688', 1, [[x - 0.23, y + 0.06, height * 0.23], [x - 0.03, y + 0.01, height * 0.54]]);
  }

  cinderVent(x, y, noise, time) {
    this.ellipse('#402127ab', x, y, 0.01, 0.29);
    this.peak(x, y, 0.025, 0.25, 0.30, ['#865050', '#522e37', '#6b373a']);
    this.ellipse('#ff8b40cc', x, y, 0.31, 0.085, 0.061);
    const phase = (time / 1000 + noise) % 1;
    this.ellipse(`rgba(255, 172, 102, ${(1 - phase) * 0.54})`, x - phase * 0.14, y, 0.32 + phase * 0.72, 0.055 + phase * 0.07);
  }

  palm(x, y, noise) {
    const height = 0.71 + noise * 0.46;
    this.ellipse('#405c6377', x + 0.085, y + 0.08, 0, 0.27);
    this.box(x - 0.05, y - 0.06, 0, 0.10, 0.12, height * 0.52, ['#b7a58e', '#837d71', '#6a645e']);
    this.box(x - 0.078, y - 0.06, height * 0.49, 0.084, 0.108, height * 0.48, ['#cab29a', '#947d6b', '#75665f']);
    for (const [dx, dy, color] of [[-0.32, 0.03, '#547e63'], [0.34, 0.02, '#649478'], [0.04, -0.32, '#79a385'], [0.04, 0.33, '#417c68']]) {
      this.face(color, [[x - 0.034, y, height], [x + dx * 0.58 - dy * 0.23, y + dy * 0.58 + dx * 0.23, height + 0.09], [x + dx, y + dy, height - 0.17], [x + dx * 0.54 + dy * 0.19, y + dy * 0.54 - dx * 0.19, height - 0.035]]);
    }
  }

  reefRock(x, y, noise) {
    this.ellipse('#48748475', x, y, 0, 0.29);
    this.peak(x - 0.08, y, 0.02, 0.28, 0.44 + noise * 0.22, ['#b0c1ca', '#6f90a3', '#829ca9'], -0.07);
    this.peak(x + 0.16, y + 0.07, 0.02, 0.15, 0.32, ['#e4a6a9', '#ad7f93', '#ca909d'], 0.04);
  }

  lantern(x, y, z, color) {
    this.box(x - 0.025, y - 0.026, z, 0.05, 0.05, 0.43, ['#a48b58', '#6f593e', '#4a4431']);
    this.ellipse(`${color}33`, x, y, z + 0.48, 0.19, 0.19);
    this.ellipse(`${color}44`, x, y, z + 0.48, 0.12, 0.12);
    this.box(x - 0.05, y - 0.05, z + 0.41, 0.1, 0.1, 0.12, ['#fff0aa', color, '#ee9e68']);
    this.peak(x, y, z + 0.535, 0.063, 0.08, ['#918060', '#5e5948', '#756850']);
  }

  landmark(x, y, landmark, time) {
    const { color: tone, model, stoneColor, roofColors } = landmark;
    this.ellipse('#2d402973', x - 0.015, y - 0.02, 0, 0.32);
    if (model === 'grave') {
      this.box(x - 0.31, y - 0.32, 0, 0.45, 0.29, 0.10, ['#afa78b', '#77796b', '#665e52']);
      this.box(x - 0.25, y - 0.32, 0.10, 0.33, 0.13, 0.41, ['#c9bba0', '#aaa48d', '#706e61']);
      this.peak(x - 0.084, y - 0.25, 0.51, 0.087, 0.12, ['#d0c1a5', '#939385', '#a9a68d']);
      this.line('#736852', 1.2, [[x - 0.17, y - 0.18, 0.29], [x, y - 0.18, 0.29]]);
      this.line('#736852', 1.2, [[x - 0.085, y - 0.18, 0.24], [x - 0.085, y - 0.18, 0.41]]);
    } else if (model === 'cave') {
      this.peak(x - 0.14, y - 0.19, 0.02, 0.29, 0.79, [stoneColor, '#74796b', '#8e8d76'], -0.05);
      this.peak(x + 0.18, y - 0.12, 0.02, 0.22, 0.53, [stoneColor, '#626a5d', '#777d6f'], -0.02);
      this.face('#293633', [[x - 0.23, y + 0.105, 0.02], [x + 0.12, y + 0.105, 0.02], [x + 0.085, y + 0.105, 0.28], [x - 0.045, y + 0.105, 0.39], [x - 0.19, y + 0.105, 0.26]]);
    } else if (model === 'house') {
      this.box(x - 0.36, y - 0.36, 0, 0.58, 0.48, 0.36, ['#e4c69b', '#ceb288', '#947759']);
      this.peak(x - 0.073, y - 0.12, 0.36, 0.35, 0.39, roofColors);
      this.face('#4e433b', [[x - 0.21, y + 0.122, 0], [x - 0.04, y + 0.122, 0], [x - 0.04, y + 0.122, 0.22], [x - 0.21, y + 0.122, 0.22]]);
      this.face(tone, [[x + 0.06, y + 0.122, 0.15], [x + 0.145, y + 0.122, 0.15], [x + 0.145, y + 0.122, 0.255], [x + 0.06, y + 0.122, 0.255]]);
    } else if (model === 'signal-tower') {
      this.box(x - 0.24, y - 0.26, 0, 0.44, 0.42, 0.71, ['#c9d7d9', '#8c9da5', '#657985']);
      this.box(x - 0.29, y - 0.29, 0.69, 0.54, 0.50, 0.19, ['#f0f2de', '#aebfc2', '#8198a5']);
      this.box(x - 0.08, y - 0.10, 0.86, 0.18, 0.17, 0.12, ['#fff3b6', tone, '#df8d58']);
      this.peak(x, y, 0.97, 0.22, 0.30, ['#d99b6c', '#94624e', '#ad7557'], -0.04);
    } else if (model === 'wind-shrine') {
      this.box(x - 0.26, y - 0.23, 0, 0.52, 0.50, 0.12, ['#dbe7e9', '#879dac', '#617b90']);
      for (const [dx, dy] of [[-0.13, 0.07], [0.07, -0.14], [0.15, 0.11]]) {
        this.peak(x + dx, y + dy, 0.12, 0.12, 0.61, ['#e9f4ed', '#8eacbc', '#acc3d0'], dx * -0.35);
      }
      this.ellipse('#9ef6ff90', x, y, 0.32, 0.14, 0.10);
      this.peak(x, y, 0.26, 0.07, 0.20, ['#dbffff', tone, '#57b2cb']);
    } else if (model === 'bell') {
      for (const dx of [-0.22, 0.16]) {
        this.box(x + dx, y - 0.14, 0, 0.105, 0.12, 0.69, ['#bf7f62', '#835144', '#603742']);
      }
      this.box(x - 0.26, y - 0.18, 0.66, 0.57, 0.21, 0.13, ['#df9763', '#955840', '#753d3c']);
      this.peak(x, y, 0.31, 0.16, 0.34, ['#f7c074', '#a96f45', '#bf8349']);
      this.ellipse('#d99b54', x, y, 0.31, 0.16, 0.09);
      this.ellipse('#754633', x, y + 0.025, 0.29, 0.044, 0.036);
    } else if (model === 'forge') {
      this.box(x - 0.28, y - 0.30, 0, 0.57, 0.53, 0.40, ['#bd8069', '#784e51', '#58353f']);
      this.peak(x, y - 0.085, 0.40, 0.32, 0.28, ['#dd8a57', '#885141', '#a9664e']);
      this.box(x + 0.10, y - 0.27, 0.57, 0.15, 0.16, 0.24, ['#925a50', '#663b40', '#59353d']);
      this.face('#e75028', [[x - 0.16, y + 0.236, 0.04], [x + 0.09, y + 0.236, 0.04], [x + 0.07, y + 0.236, 0.20], [x - 0.035, y + 0.236, 0.28], [x - 0.15, y + 0.236, 0.19]]);
      this.ellipse('#ffd46bac', x - 0.038, y + 0.246, 0.14, 0.076, 0.04);
    } else if (model === 'dock') {
      this.box(x - 0.34, y - 0.31, 0.09, 0.68, 0.55, 0.13, ['#c99977', '#946b58', '#655056']);
      for (const [dx, dy] of [[-0.29, -0.27], [0.23, -0.27], [-0.29, 0.15], [0.23, 0.15]]) {
        this.box(x + dx, y + dy, 0, 0.092, 0.09, 0.37, ['#d6bb96', '#96775f', '#735e55']);
      }
      this.line(tone, 2, [[x - 0.24, y - 0.23, 0.32], [x, y - 0.23, 0.24], [x + 0.28, y - 0.23, 0.32]]);
    } else if (model === 'drift-cache') {
      this.box(x - 0.21, y - 0.12, 0.015, 0.32, 0.27, 0.20, ['#c6ab82', '#927963', '#796c62']);
      this.line('#746e64', 2.6, [[x - 0.19, y + 0.16, 0.14], [x + 0.16, y + 0.16, 0.14]]);
      this.line('#a58d70', 5.5, [[x - 0.32, y + 0.18, 0.045], [x + 0.30, y + 0.05, 0.10]]);
      this.ellipse(tone, x - 0.02, y + 0.01, 0.22, 0.063, 0.048);
    } else if (model === 'sea-beacon') {
      this.box(x - 0.25, y - 0.22, 0, 0.48, 0.43, 0.12, ['#c8dce0', '#8eafbe', '#7092a6']);
      this.box(x - 0.16, y - 0.17, 0.11, 0.32, 0.32, 0.58, ['#e4e8e0', '#a9bbc4', '#8aa6b8']);
      this.box(x - 0.18, y - 0.18, 0.66, 0.36, 0.34, 0.20, ['#e3fffa', tone, '#5db1c5']);
      this.peak(x, y, 0.86, 0.24, 0.22, ['#88c4cd', '#4a7895', '#5a99ae'], -0.025);
    } else if (model === 'keep') {
      this.box(x - 0.33, y - 0.33, 0, 0.65, 0.54, 0.61, ['#d2dce4', '#7d92a8', '#586980']);
      for (const dx of [-0.29, 0.17]) {
        this.box(x + dx, y - 0.31, 0, 0.16, 0.52, 0.91, ['#e5ebed', '#9eb0c2', '#7185a0']);
        this.peak(x + dx + 0.08, y - 0.05, 0.89, 0.16, 0.29, ['#9ca7c8', '#657196', '#7886a8']);
      }
      this.face('#414060', [[x - 0.12, y + 0.212, 0], [x + 0.12, y + 0.212, 0], [x + 0.12, y + 0.212, 0.32], [x, y + 0.212, 0.43], [x - 0.12, y + 0.212, 0.32]], tone);
    }
    this.lantern(x + 0.32, y + 0.15, 0, tone);
    const z = 0.82 + Math.sin(time / 450) * 0.05;
    const [px, py] = this.project(x + 0.32, y + 0.15, z);
    const ctx = this.ctx;
    ctx.beginPath();
    ctx.moveTo(px, py - 6);
    ctx.lineTo(px + 4, py);
    ctx.lineTo(px, py + 6);
    ctx.lineTo(px - 4, py);
    ctx.closePath();
    ctx.fillStyle = tone;
    ctx.fill();
  }

  damageHalo(x, y, z, intensity) {
    const ctx = this.ctx;
    const [px, py] = this.project(x, y, z);
    const radius = this.unit * (0.49 + (1 - intensity) * 0.13);
    ctx.save();
    ctx.translate(px, py);
    ctx.scale(1, 0.83);
    ctx.globalAlpha = intensity;
    const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, radius);
    glow.addColorStop(0, '#ff392b00');
    glow.addColorStop(0.42, '#ff392b35');
    glow.addColorStop(0.66, '#ff5535df');
    glow.addColorStop(0.80, '#e9222580');
    glow.addColorStop(1, '#e9222500');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  hero(x, y, time, world, motion) {
    const { terrain, hero } = world.stage;
    const water = terrain[world.tile(world.player.x, world.player.y)]?.ground === 'water';
    const aboardSkiff = water && world.progress.has(hero.skiff);
    const height = water ? 0.075 + Math.sin(time / 150) * 0.035 : 0;
    this.ellipse('#13251c87', x + 0.05, y + 0.06, water ? -0.14 : 0, 0.23);
    if (aboardSkiff) {
      this.ellipse('#28445e', x, y, height - 0.04, 0.37, 0.135);
      this.ellipse('#e8bb80', x, y, height + 0.015, 0.35, 0.11);
      this.ellipse('#846150', x, y, height + 0.019, 0.30, 0.084);
    } else {
      this.ellipse('#f6d181c8', x, y, height + 0.013, 0.22, 0.097);
      this.ellipse(water ? '#397b80' : '#5c6d47', x, y, height + 0.018, 0.186, 0.075);
    }

    const [dx, dy] = DIRECTIONS[world.player.facing];
    if (motion.hit) {
      const lunge = Math.sin(Math.PI * motion.hit.progress) * 0.22;
      x += motion.hit.dx * lunge;
      y += motion.hit.dy * lunge;
    }
    if (motion.hurt) this.damageHalo(x, y, height + 0.33, motion.hurt);
    const boots = world.progress.has(hero.bootUpgrade) ? ['#ecd38b', '#b79154', '#987744'] : ['#826747', '#60462f', '#48392d'];
    const stride = motion.walk ? Math.sin(motion.walk * Math.PI) * 0.075 : 0;
    this.box(x - 0.13 + dx * stride, y - 0.10 + dy * stride, height, 0.12, 0.17, 0.18, boots);
    this.box(x + 0.015 - dx * stride, y - 0.10 - dy * stride, height, 0.12, 0.17, 0.18, boots);
    const cape = world.progress.has(hero.capeUpgrade) ? ['#fc995d', '#d5533e', '#9a3543'] : ['#ad6555', '#984943', '#65293a'];
    this.box(x - 0.16, y - 0.115, height + 0.13, 0.32, 0.24, 0.31, cape);
    this.box(x - 0.12, y - 0.13, height + 0.18, 0.24, 0.23, 0.31, ['#7fb4a6', '#427e77', '#2e5c59']);
    this.box(x - 0.125, y - 0.125, height + 0.215, 0.25, 0.25, 0.045, ['#a7804b', '#92703c', '#624d35']);
    const headX = x - 0.104 + dx * 0.024;
    const headY = y - 0.102 + dy * 0.024;
    this.box(headX, headY, height + 0.43, 0.21, 0.21, 0.23, ['#ffd6a0', '#e8a472', '#bc7955']);
    this.box(headX - 0.027, headY - 0.025, height + 0.59, 0.26, 0.25, 0.085, ['#e8b85f', '#b98843', '#8c633a']);
    this.peak(headX + 0.104, headY + 0.1, height + 0.67, 0.12, 0.16, ['#efc77a', '#af8447', '#c7a25b'], -0.04);
    if (dx > 0 || dy < 0) this.ellipse('#312c29', headX + 0.214, headY + 0.08, height + 0.547, 0.016, 0.016);
    else this.ellipse('#312c29', headX + 0.083, headY + 0.214, height + 0.547, 0.016, 0.016);

    const hand = [x + 0.18, y + 0.14, height + 0.31];
    const blade = world.progress.has(hero.bladeUpgrade) ? '#fff2bd' : '#d7e9e2';
    if (motion.hit) {
      const swing = motion.hit.progress * 1.7 - 0.8;
      const hx = x + motion.hit.dx * 0.18;
      const hy = y + motion.hit.dy * 0.18;
      this.line(blade, 3, [[hx, hy, height + 0.37], [hx + motion.hit.dx * 0.44 - motion.hit.dy * swing * 0.32, hy + motion.hit.dy * 0.44 + motion.hit.dx * swing * 0.32, height + 0.58]]);
    } else {
      this.line('#493e30', 3.8, [[hand[0], hand[1], hand[2] - 0.067], hand]);
      this.line(blade, 2.5, [hand, [hand[0] + 0.13, hand[1] - 0.15, hand[2] + 0.22]]);
      this.line('#f1ba6b', 2.5, [[hand[0] - 0.045, hand[1], hand[2] + 0.075], [hand[0] + 0.055, hand[1] + 0.045, hand[2] + 0.01]]);
    }
  }

  monster(x, y, monster, time, flashing) {
    const { model, hp, maxHP } = monster;
    const bob = Math.sin(time / 95 + monster.x) * 0.05;
    this.ellipse('#26322496', x + 0.05, y + 0.06, 0, 0.23);
    let height;
    if (model === 'fox') {
      const coat = ['#e9a36a', '#c8794d', '#9f503c'];
      this.box(x - 0.27, y - 0.23, 0.07, 0.16, 0.29, 0.16, coat);
      this.box(x - 0.3, y - 0.28, 0.12, 0.15, 0.13, 0.13, ['#eee0c3', '#d7be9f', '#b79c7a']);
      this.box(x - 0.13, y - 0.12, 0.08, 0.36, 0.27, 0.23, coat);
      this.box(x - 0.135, y + 0.025, 0.22, 0.28, 0.25, 0.24, coat);
      this.peak(x - 0.064, y + 0.09, 0.44, 0.068, 0.18, ['#efb080', '#b05a49', '#c97656']);
      this.peak(x + 0.105, y + 0.1, 0.44, 0.068, 0.18, ['#efb080', '#b05a49', '#c97656']);
      this.box(x - 0.09, y + 0.22, 0.24, 0.16, 0.13, 0.13, ['#f5ddba', '#e3c6a0', '#c79479']);
      this.ellipse('#442d2e', x - 0.018, y + 0.315, 0.355, 0.02, 0.015);
      height = 0.65;
    } else if (model === 'skeleton') {
      const bones = ['#eee0b9', '#ded3b4', '#a5987c'];
      this.box(x - 0.1, y - 0.075, 0.002, 0.08, 0.13, 0.27, bones);
      this.box(x + 0.038, y - 0.075, 0.002, 0.08, 0.13, 0.27, bones);
      this.box(x - 0.075, y - 0.09, 0.24, 0.19, 0.17, 0.23, ['#b6b39b', '#9b997f', '#6f6e61']);
      for (let i = 0; i < 3; i += 1) this.line('#e2d7b3', 2, [[x - 0.09, y + 0.084, 0.29 + i * 0.061], [x + 0.135, y + 0.084, 0.29 + i * 0.061]]);
      this.box(x - 0.16, y - 0.09, 0.19, 0.056, 0.07, 0.24, bones);
      this.box(x + 0.14, y - 0.073, 0.205, 0.06, 0.07, 0.22, bones);
      this.box(x - 0.105, y - 0.11, 0.44, 0.23, 0.23, 0.23, bones);
      this.ellipse('#423a38', x - 0.043, y + 0.12, 0.58, 0.021, 0.025);
      this.ellipse('#423a38', x + 0.062, y + 0.12, 0.575, 0.021, 0.025);
      height = 0.72;
    } else if (model === 'bat') {
      const h = 0.64 + bob;
      this.face('#644962', [[x, y, h], [x - 0.47, y + 0.09, h + 0.11 - bob * 3], [x - 0.29, y + 0.06, h - 0.21], [x - 0.08, y + 0.1, h - 0.12]]);
      this.face('#805b76', [[x, y, h], [x + 0.44, y - 0.12, h + 0.12 - bob * 3], [x + 0.28, y - 0.05, h - 0.23], [x + 0.07, y + 0.09, h - 0.12]]);
      this.box(x - 0.11, y - 0.09, h - 0.13, 0.22, 0.19, 0.23, ['#b1859e', '#826581', '#583f59']);
      this.peak(x - 0.067, y + 0.025, h + 0.08, 0.048, 0.15, ['#bb8ca5', '#87647f', '#644965']);
      this.peak(x + 0.066, y + 0.025, h + 0.08, 0.048, 0.15, ['#bb8ca5', '#87647f', '#644965']);
      this.ellipse('#ffd483', x - 0.049, y + 0.1, h + 0.01, 0.013, 0.012);
      this.ellipse('#ffd483', x + 0.06, y + 0.1, h + 0.01, 0.013, 0.012);
      height = 0.92;
    } else if (model === 'snow-hare') {
      const coat = ['#f2f5ea', '#d0dce0', '#99b0bf'];
      this.box(x - 0.18, y - 0.16, 0.05, 0.29, 0.31, 0.21, coat);
      this.box(x - 0.10, y + 0.085, 0.19, 0.18, 0.17, 0.17, coat);
      this.peak(x - 0.054, y + 0.12, 0.33, 0.042, 0.23 + bob, ['#f1e8e1', '#a6bac3', '#c99799'], -0.025);
      this.peak(x + 0.037, y + 0.106, 0.33, 0.042, 0.25 + bob, ['#f1e8e1', '#a6bac3', '#c99799'], 0.02);
      this.ellipse('#3d4658', x - 0.061, y + 0.26, 0.28, 0.017, 0.019);
      height = 0.60;
    } else if (model === 'frost-wisp' || model === 'emberling') {
      const ember = model === 'emberling';
      const glowZ = 0.35 + bob;
      const sparks = ember ? ['#ffd094', '#ef763c', '#a63f36'] : ['#c8f6f7', '#79aeca', '#598ead'];
      this.ellipse(ember ? '#ff905d86' : '#75d9ec68', x, y, glowZ, 0.27, 0.19);
      this.peak(x, y, glowZ - 0.13, 0.18, 0.38, ember ? ['#ffe3a9', '#ff964d', '#cc4e36'] : ['#d5fafd', '#79cedd', '#4294b3'], -0.04);
      this.peak(x - 0.20, y + 0.07, glowZ + 0.07, 0.055, 0.17, sparks);
      this.peak(x + 0.17, y - 0.12, glowZ + 0.03, 0.048, 0.16, sparks);
      this.ellipse(ember ? '#fff0c2' : '#f6ffff', x - 0.024, y + 0.13, glowZ + 0.05, 0.037, 0.033);
      height = 0.65;
    } else if (model === 'basalt-sentinel') {
      const stone = ['#a36c64', '#693f4b', '#4e2c3a'];
      for (const offset of [-0.18, 0.06]) {
        this.box(x + offset, y - 0.12, 0, 0.14, 0.24, 0.22, stone);
      }
      this.box(x - 0.23, y - 0.19, 0.19, 0.46, 0.35, 0.33, stone);
      this.box(x - 0.15, y - 0.12, 0.48, 0.30, 0.24, 0.21, stone);
      this.line('#ffad65', 2.5, [[x - 0.13, y + 0.14, 0.58], [x + 0.10, y + 0.14, 0.55]]);
      this.line('#df7549', 1.8, [[x - 0.10, y + 0.17, 0.46], [x + 0.02, y + 0.17, 0.35], [x - 0.03, y + 0.17, 0.24]]);
      height = 0.73;
    } else if (model === 'reef-crab') {
      const shell = ['#d99289', '#a25b6a', '#724757'];
      for (const offset of [-0.14, 0.02, 0.17]) {
        this.line('#935767', 2.5, [[x - 0.10, y + offset, 0.16], [x - 0.29, y + offset, 0.035]]);
        this.line('#935767', 2.5, [[x + 0.13, y + offset, 0.16], [x + 0.29, y + offset, 0.035]]);
      }
      this.box(x - 0.17, y - 0.13, 0.08, 0.34, 0.29, 0.20, shell);
      this.box(x - 0.26, y + 0.14, 0.11, 0.16, 0.16, 0.15, shell);
      this.box(x + 0.10, y + 0.14, 0.11, 0.16, 0.16, 0.15, shell);
      for (const offset of [-0.057, 0.068]) this.ellipse('#3d455c', x + offset, y + 0.16, 0.27, 0.027);
      height = 0.34;
    } else if (model === 'tide-jelly') {
      const float = 0.37 + bob;
      this.ellipse('#67c6e884', x, y, float, 0.26, 0.13);
      this.peak(x, y, float, 0.22, 0.23, ['#a4f1ef', '#58aace', '#7194c4'], -0.025);
      for (const offset of [-0.10, 0, 0.10]) {
        this.line('#94dfee', 2, [[x + offset, y + 0.09, float + 0.02], [x + offset + bob, y + 0.14, float - 0.095], [x + offset - 0.03, y + 0.18, float - 0.23]]);
      }
      height = 0.64;
    } else {
      this.box(x - 0.27, y - 0.22, 0.015, 0.54, 0.44, 0.16, ['#95c762', '#679c4a', '#43733e']);
      this.box(x - 0.19, y - 0.17, 0.16, 0.38, 0.34, 0.18 + bob, ['#b8d777', '#84b658', '#588c49']);
      this.ellipse('#304e3b', x - 0.08, y + 0.175, 0.265 + bob, 0.024, 0.023);
      this.ellipse('#304e3b', x + 0.08, y + 0.175, 0.265 + bob, 0.024, 0.023);
      this.line('#d9e49b', 1.6, [[x - 0.12, y, 0.35 + bob], [x - 0.12, y - 0.11, 0.35 + bob], [x + 0.03, y - 0.11, 0.35 + bob]]);
      height = 0.48;
    }

    if (hp < maxHP || flashing) {
      const [px, py] = this.project(x, y, height + 0.08);
      for (let i = 0; i < maxHP; i += 1) {
        const dot = px + (i - (maxHP - 1) / 2) * 7;
        this.ctx.fillStyle = i < hp ? '#ffae81' : '#3e3732';
        this.ctx.fillRect(dot - 2.5, py - 2, 5, 4);
      }
    }
  }

  heart(x, y, time) {
    this.ellipse('#8d526a64', x, y, 0.02, 0.17);
    const ctx = this.ctx;
    const [px, py] = this.project(x, y, 0.28 + Math.sin(time / 190) * 0.045);
    ctx.save();
    ctx.translate(px, py);
    ctx.scale(this.unit / 80, this.unit / 80);
    ctx.beginPath();
    ctx.moveTo(0, 9);
    ctx.bezierCurveTo(-6, 5, -12, 0, -12, -5);
    ctx.bezierCurveTo(-12, -12, -4, -13, 0, -7);
    ctx.bezierCurveTo(4, -13, 12, -12, 12, -5);
    ctx.bezierCurveTo(12, 0, 6, 5, 0, 9);
    ctx.closePath();
    ctx.fillStyle = '#e95670';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#ffe6da';
    ctx.stroke();
    ctx.restore();
  }

  healingText(x, y, { amount, progress }) {
    const ctx = this.ctx;
    const [px, py] = this.project(x - 0.18, y, 1.02 + 0.34 * progress);
    const text = `+${amount} HP`;
    ctx.save();
    ctx.globalAlpha = 1 - progress;
    ctx.font = 'bold 14px system-ui';
    ctx.textAlign = 'center';
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#173f32';
    ctx.fillStyle = '#caffb1';
    ctx.strokeText(text, px, py);
    ctx.fillText(text, px, py);
    ctx.restore();
  }

  sparks(x, y, hit) {
    const ctx = this.ctx;
    const [px, py] = this.project(x + hit.dx * 0.72, y + hit.dy * 0.72, 0.46);
    const progress = hit.progress;
    ctx.save();
    ctx.globalAlpha = 1 - progress;
    for (let i = 0; i < 7; i += 1) {
      const angle = i * Math.PI * 2 / 7 + 0.23;
      const near = 4 + progress * 18;
      const far = near + 10 - progress * 4;
      ctx.beginPath();
      ctx.moveTo(px + Math.cos(angle) * near, py + Math.sin(angle) * near);
      ctx.lineTo(px + Math.cos(angle) * far, py + Math.sin(angle) * far);
      ctx.strokeStyle = i % 2 ? '#fff6cd' : '#ffc275';
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }
    if (hit.defeated) {
      ctx.font = 'bold 12px system-ui';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#fff4bf';
      ctx.fillText(`+${EXP_PER_KILL} XP`, px, py - 18 - progress * 15);
    }
    ctx.restore();
  }

  draw(world, time, camera, motion) {
    const ctx = this.ctx;
    const { terrain, landmarks, groundTile, theme } = world.stage;
    ctx.fillStyle = theme.background;
    ctx.fillRect(0, 0, this.width, this.height);
    const reach = Math.ceil(this.width / (2 * this.unit) + this.height / (2 * this.rise)) + 4;
    const cells = [];
    for (let x = Math.floor(camera.x) - reach; x <= camera.x + reach; x += 1) {
      for (let y = Math.floor(camera.y) - reach; y <= camera.y + reach; y += 1) {
        const rx = x - camera.x;
        const ry = y - camera.y;
        const [px, py] = this.project(rx, ry);
        if (px < -this.unit || px > this.width + this.unit || py < -this.rise || py > this.height + this.rise * 2) continue;
        const [wx, wy] = world.wrap(x, y);
        const tile = world.terrain[wy][wx];
        const { ground, model } = terrain[tile] ?? terrain[groundTile];
        cells.push({
          x: rx, y: ry, ground, model, landmark: landmarks[tile], noise: tileNoise(wx, wy),
          waterX: isWater(terrain[world.tile(wx + 1, wy)]?.ground),
          waterY: isWater(terrain[world.tile(wx, wy + 1)]?.ground),
        });
      }
    }
    cells.sort((a, b) => a.x + a.y - b.x - b.y);
    for (const cell of cells) this.ground(cell, time, theme);

    const objects = cells.filter(cell => cell.model || cell.landmark);
    const playerX = camera.playerX - camera.x;
    const playerY = camera.playerY - camera.y;
    const [heroPx, heroPy] = this.project(playerX, playerY);
    objects.push({ x: playerX, y: playerY, kind: 'hero' });
    for (const monster of world.monsters) {
      const [dx, dy] = world.delta(monster.x, monster.y);
      objects.push({ x: camera.targetX + dx - camera.x, y: camera.targetY + dy - camera.y, kind: 'monster', monster, dx, dy });
    }
    for (const { x, y } of world.hearts.values()) {
      const [dx, dy] = world.delta(x, y);
      objects.push({ x: camera.targetX + dx - camera.x, y: camera.targetY + dy - camera.y, kind: 'heart' });
    }
    objects.sort((a, b) => (a.x + a.y) - (b.x + b.y));
    for (const object of objects) {
      const { x, y, kind, model, landmark, noise } = object;
      const [px, py] = this.project(x, y);
      const occludesHero = (model || landmark) && py > heroPy + 1 &&
        py < heroPy + this.rise * 1.25 && Math.abs(px - heroPx) < this.unit * 0.34;
      if (occludesHero) ctx.globalAlpha = 0.37;
      if (model === 'tree') this.tree(x, y, noise);
      else if (model === 'snow-pine') this.snowPine(x, y, noise);
      else if (model === 'rock') this.rock(x, y, noise);
      else if (model === 'alpine-peak') this.alpinePeak(x, y, noise);
      else if (model === 'basalt-spire') this.basaltSpire(x, y, noise);
      else if (model === 'cinder-vent') this.cinderVent(x, y, noise, time);
      else if (model === 'palm') this.palm(x, y, noise);
      else if (model === 'reef-rock') this.reefRock(x, y, noise);
      else if (model === 'wall') this.box(x - 0.43, y - 0.4, 0, 0.86, 0.8, 0.57, ['#a4a28a', '#777d6d', '#626855']);
      else if (kind === 'hero') this.hero(x, y, time, world, motion);
      else if (kind === 'monster') this.monster(x, y, object.monster, time, motion.hit && motion.hit.dx === object.dx && motion.hit.dy === object.dy);
      else if (kind === 'heart') this.heart(x, y, time);
      else if (landmark) this.landmark(x, y, landmark, time);
      if (occludesHero) ctx.globalAlpha = 1;
    }
    if (motion.hit) this.sparks(playerX, playerY, motion.hit);
    if (motion.healing) this.healingText(playerX, playerY, motion.healing);
  }
}
