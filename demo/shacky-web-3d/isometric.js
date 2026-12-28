'use strict';

const GRASS = ['#657947', '#697e49', '#617643', '#6e804c', '#5b713f', '#71844d'];
const FOREST = ['#506a3e', '#547042', '#587244'];
const STONE = ['#848174', '#8f8977', '#79796b'];
const WATER = ['#2e6971', '#326f76', '#34757a', '#2d666d'];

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

  ground(cell, time) {
    const { x, y, kind, noise } = cell;
    const colors = kind === '3' ? WATER : kind === '1' ? FOREST : kind === '2' || kind === 'w' ? STONE : GRASS;
    const color = colors[Math.floor(noise * colors.length)];
    const left = x - 0.5;
    const right = x + 0.5;
    const back = y - 0.5;
    const front = y + 0.5;
    const z = kind === '3' ? -0.14 : 0;

    if (kind !== '3' && cell.waterX) this.face('#74744b', [[right, back, -0.15], [right, front, -0.15], [right, front, 0], [right, back, 0]]);
    if (kind !== '3' && cell.waterY) this.face('#93865a', [[left, front, -0.15], [right, front, -0.15], [right, front, 0], [left, front, 0]]);
    this.face(color, [[left, back, z], [right, back, z], [right, front, z], [left, front, z]]);
    this.line(kind === '3' ? '#83bcc11b' : '#d5dc941d', 0.7, [[left, front, z], [left, back, z], [right, back, z]]);

    if (kind === '3') {
      const ripple = Math.sin(time / 720 + noise * 25) * 0.05;
      this.line(noise > 0.5 ? '#9fe1d282' : '#9fe1d242', 1, [[x - 0.23 + ripple, y + 0.2, z], [x + 0.05 + ripple, y - 0.08, z]]);
      if (noise > 0.31) this.line('#a8ded84d', 1, [[x + 0.1, y + 0.29, z], [x + 0.3, y + 0.09, z]]);
      return;
    }

    if (kind === '0' || kind === '1') {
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

  lantern(x, y, z, color) {
    this.box(x - 0.025, y - 0.026, z, 0.05, 0.05, 0.43, ['#a48b58', '#6f593e', '#4a4431']);
    this.ellipse(`${color}33`, x, y, z + 0.48, 0.19, 0.19);
    this.ellipse(`${color}44`, x, y, z + 0.48, 0.12, 0.12);
    this.box(x - 0.05, y - 0.05, z + 0.41, 0.1, 0.1, 0.12, ['#fff0aa', color, '#ee9e68']);
    this.peak(x, y, z + 0.535, 0.063, 0.08, ['#918060', '#5e5948', '#756850']);
  }

  landmark(x, y, kind, time) {
    const tone = LANDMARKS[kind].color;
    this.ellipse('#2d402973', x - 0.015, y - 0.02, 0, 0.32);
    if (kind === 'h') {
      this.box(x - 0.31, y - 0.32, 0, 0.45, 0.29, 0.10, ['#afa78b', '#77796b', '#665e52']);
      this.box(x - 0.25, y - 0.32, 0.10, 0.33, 0.13, 0.41, ['#c9bba0', '#aaa48d', '#706e61']);
      this.peak(x - 0.084, y - 0.25, 0.51, 0.087, 0.12, ['#d0c1a5', '#939385', '#a9a68d']);
      this.line('#736852', 1.2, [[x - 0.17, y - 0.18, 0.29], [x, y - 0.18, 0.29]]);
      this.line('#736852', 1.2, [[x - 0.085, y - 0.18, 0.24], [x - 0.085, y - 0.18, 0.41]]);
    } else if (kind === 'c' || kind === 'C') {
      const bright = kind === 'C' ? '#a1b7ae' : '#ae967c';
      this.peak(x - 0.14, y - 0.19, 0.02, 0.29, 0.79, [bright, '#74796b', '#8e8d76'], -0.05);
      this.peak(x + 0.18, y - 0.12, 0.02, 0.22, 0.53, [bright, '#626a5d', '#777d6f'], -0.02);
      this.face('#293633', [[x - 0.23, y + 0.105, 0.02], [x + 0.12, y + 0.105, 0.02], [x + 0.085, y + 0.105, 0.28], [x - 0.045, y + 0.105, 0.39], [x - 0.19, y + 0.105, 0.26]]);
    } else {
      this.box(x - 0.36, y - 0.36, 0, 0.58, 0.48, 0.36, ['#e4c69b', '#ceb288', '#947759']);
      const roof = kind === 'A' ? ['#a58cbc', '#6e598e', '#7c679b'] : ['#ce875a', '#995a45', '#ac6b4d'];
      this.peak(x - 0.073, y - 0.12, 0.36, 0.35, 0.39, roof);
      this.face('#4e433b', [[x - 0.21, y + 0.122, 0], [x - 0.04, y + 0.122, 0], [x - 0.04, y + 0.122, 0.22], [x - 0.21, y + 0.122, 0.22]]);
      this.face(tone, [[x + 0.06, y + 0.122, 0.15], [x + 0.145, y + 0.122, 0.15], [x + 0.145, y + 0.122, 0.255], [x + 0.06, y + 0.122, 0.255]]);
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

  hero(x, y, time, world, motion) {
    const water = world.tile(world.player.x, world.player.y) === '3';
    const height = water ? 0.075 + Math.sin(time / 150) * 0.035 : 0;
    this.ellipse('#13251c87', x + 0.05, y + 0.06, water ? -0.14 : 0, 0.23);
    this.ellipse('#f6d181c8', x, y, height + 0.013, 0.22, 0.097);
    this.ellipse(water ? '#397b80' : '#5c6d47', x, y, height + 0.018, 0.186, 0.075);

    const [dx, dy] = DIRECTIONS[world.player.facing];
    if (motion.hit) {
      const lunge = Math.sin(Math.PI * motion.hit.progress) * 0.22;
      x += motion.hit.dx * lunge;
      y += motion.hit.dy * lunge;
    }
    const boots = world.shoes ? ['#ecd38b', '#b79154', '#987744'] : ['#826747', '#60462f', '#48392d'];
    const stride = motion.walk ? Math.sin(motion.walk * Math.PI) * 0.075 : 0;
    this.box(x - 0.13 + dx * stride, y - 0.10 + dy * stride, height, 0.12, 0.17, 0.18, boots);
    this.box(x + 0.015 - dx * stride, y - 0.10 - dy * stride, height, 0.12, 0.17, 0.18, boots);
    this.box(x - 0.16, y - 0.115, height + 0.13, 0.32, 0.24, 0.31, ['#ad6555', '#984943', '#65293a']);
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
    const blade = world.jewel ? '#fff2bd' : '#d7e9e2';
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
    const { kind, hp } = monster;
    const bob = Math.sin(time / 95 + monster.x) * 0.05;
    this.ellipse('#26322496', x + 0.05, y + 0.06, 0, 0.23);
    let height;
    if (kind === 'f') {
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
    } else if (kind === 's') {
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
    } else if (kind === 'b') {
      const h = 0.64 + bob;
      this.face('#644962', [[x, y, h], [x - 0.47, y + 0.09, h + 0.11 - bob * 3], [x - 0.29, y + 0.06, h - 0.21], [x - 0.08, y + 0.1, h - 0.12]]);
      this.face('#805b76', [[x, y, h], [x + 0.44, y - 0.12, h + 0.12 - bob * 3], [x + 0.28, y - 0.05, h - 0.23], [x + 0.07, y + 0.09, h - 0.12]]);
      this.box(x - 0.11, y - 0.09, h - 0.13, 0.22, 0.19, 0.23, ['#b1859e', '#826581', '#583f59']);
      this.peak(x - 0.067, y + 0.025, h + 0.08, 0.048, 0.15, ['#bb8ca5', '#87647f', '#644965']);
      this.peak(x + 0.066, y + 0.025, h + 0.08, 0.048, 0.15, ['#bb8ca5', '#87647f', '#644965']);
      this.ellipse('#ffd483', x - 0.049, y + 0.1, h + 0.01, 0.013, 0.012);
      this.ellipse('#ffd483', x + 0.06, y + 0.1, h + 0.01, 0.013, 0.012);
      height = 0.92;
    } else {
      this.box(x - 0.27, y - 0.22, 0.015, 0.54, 0.44, 0.16, ['#95c762', '#679c4a', '#43733e']);
      this.box(x - 0.19, y - 0.17, 0.16, 0.38, 0.34, 0.18 + bob, ['#b8d777', '#84b658', '#588c49']);
      this.ellipse('#304e3b', x - 0.08, y + 0.175, 0.265 + bob, 0.024, 0.023);
      this.ellipse('#304e3b', x + 0.08, y + 0.175, 0.265 + bob, 0.024, 0.023);
      this.line('#d9e49b', 1.6, [[x - 0.12, y, 0.35 + bob], [x - 0.12, y - 0.11, 0.35 + bob], [x + 0.03, y - 0.11, 0.35 + bob]]);
      height = 0.48;
    }

    if (hp < MONSTER_HP[kind] || flashing) {
      const [px, py] = this.project(x, y, height + 0.08);
      for (let i = 0; i < MONSTER_HP[kind]; i += 1) {
        const dot = px + (i - (MONSTER_HP[kind] - 1) / 2) * 7;
        this.ctx.fillStyle = i < hp ? '#ffae81' : '#3e3732';
        this.ctx.fillRect(dot - 2.5, py - 2, 5, 4);
      }
    }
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
      ctx.fillText('+24 XP', px, py - 18 - progress * 15);
    }
    ctx.restore();
  }

  draw(world, time, camera, motion) {
    const ctx = this.ctx;
    ctx.fillStyle = '#344c32';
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
        cells.push({
          x: rx, y: ry, kind: world.terrain[wy][wx], noise: tileNoise(wx, wy),
          waterX: world.tile(wx + 1, wy) === '3', waterY: world.tile(wx, wy + 1) === '3',
        });
      }
    }
    cells.sort((a, b) => a.x + a.y - b.x - b.y);
    for (const cell of cells) this.ground(cell, time);

    const objects = cells.filter(cell => cell.kind !== '0' && cell.kind !== '3');
    const playerX = camera.playerX - camera.x;
    const playerY = camera.playerY - camera.y;
    const [heroPx, heroPy] = this.project(playerX, playerY);
    objects.push({ x: playerX, y: playerY, kind: 'hero' });
    for (const monster of world.monsters) {
      const [dx, dy] = world.delta(monster.x, monster.y);
      objects.push({ x: camera.targetX + dx - camera.x, y: camera.targetY + dy - camera.y, kind: 'monster', monster, dx, dy });
    }
    objects.sort((a, b) => (a.x + a.y) - (b.x + b.y));
    for (const object of objects) {
      const { x, y, kind, noise } = object;
      const [px, py] = this.project(x, y);
      const occludesHero = kind !== 'hero' && kind !== 'monster' && py > heroPy + 1 &&
        py < heroPy + this.rise * 1.25 && Math.abs(px - heroPx) < this.unit * 0.34;
      if (occludesHero) ctx.globalAlpha = 0.37;
      if (kind === '1') this.tree(x, y, noise);
      else if (kind === '2') this.rock(x, y, noise);
      else if (kind === 'w') this.box(x - 0.43, y - 0.4, 0, 0.86, 0.8, 0.57, ['#a4a28a', '#777d6d', '#626855']);
      else if (kind === 'hero') this.hero(x, y, time, world, motion);
      else if (kind === 'monster') this.monster(x, y, object.monster, time, motion.hit && motion.hit.dx === object.dx && motion.hit.dy === object.dy);
      else if (Object.hasOwn(LANDMARKS, kind)) this.landmark(x, y, kind, time);
      if (occludesHero) ctx.globalAlpha = 1;
    }
    if (motion.hit) this.sparks(playerX, playerY, motion.hit);
    if (motion.hurt) {
      ctx.fillStyle = `rgba(185, 61, 39, ${motion.hurt * 0.13})`;
      ctx.fillRect(0, 0, this.width, this.height);
    }
  }
}
