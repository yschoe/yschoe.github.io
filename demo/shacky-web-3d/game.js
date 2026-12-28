'use strict';

const MOVE_KEYS = {
  ArrowUp: 'up', ArrowRight: 'right', ArrowDown: 'down', ArrowLeft: 'left',
  '8': 'up', '6': 'right', '2': 'down', '4': 'left',
};
const MOVE_INTERVAL = 130;
const REPEAT_DELAY = 220;
const WORLD_INTERVAL = 240;
const WALK_DURATION = 120;
const HIT_DURATION = 165;
const WORLD_MAP_COLORS = { '0': '#687850', '1': '#405c45', '2': '#9c9580', '3': '#386e76', w: '#6f706a' };

function id(name) {
  return document.getElementById(name);
}

function setText(element, value) {
  if (element.textContent !== value) element.textContent = value;
}

function setPortrait(element, tile) {
  if (element.dataset.landmark === (tile ?? undefined)) return;
  if (tile) {
    element.dataset.landmark = tile;
    element.setAttribute('aria-label', LANDMARKS[tile].portrait);
    element.hidden = false;
  } else {
    element.hidden = true;
    delete element.dataset.landmark;
    element.removeAttribute('aria-label');
  }
}

class ShackyGame {
  constructor() {
    this.scene = new IsometricView(id('scene'));
    this.mapDialog = id('map-dialog');
    this.endDialog = id('end-dialog');
    this.sound = new ShackyAudio(id('sound-toggle'));
    this.moves = [...document.querySelectorAll('[data-move]')];
    this.ui = Object.fromEntries([
      'region', 'coordinates', 'health', 'health-value', 'experience', 'experience-value',
      'objective', 'journal', 'journal-portrait', 'weapon', 'chocolate', 'jewel', 'shoes',
      'end-title', 'end-message', 'end-portrait',
    ].map(name => [name, id(name)]));
    this.buildMapLegend();
    this.bindControls();
    this.reset();
    requestAnimationFrame(time => this.frame(time));
  }

  reset() {
    this.world = new ShackyWorld(SHACKY_MAP);
    const { x, y } = this.world.player;
    for (const [dx, dy] of [[-2, 0], [0, 2], [2, 0], [0, -2], [2, -1]]) {
      if (this.world.spawn('f', ...this.world.wrap(x + dx, y + dy))) break;
    }
    this.camera = { x, y, playerX: x, playerY: y, targetX: x, targetY: y };
    this.clearInput();
    this.started = false;
    this.nextMove = 0;
    this.nextTick = 0;
    this.walk = null;
    this.hit = null;
    this.hurtAt = -Infinity;
    this.sound.setThemeActive(true);
    this.updateStatus();
  }

  bindControls() {
    window.addEventListener('keydown', event => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key.toLowerCase() === 'm' && !this.endDialog.open) {
        event.preventDefault();
        if (!event.repeat) this.toggleMap();
        return;
      }
      if (this.endDialog.open) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        if (event.repeat) return;
        if (this.mapDialog.open) this.mapDialog.close();
        else {
          this.world.outcome = 'quit';
          this.end();
        }
        return;
      }
      if (this.mapDialog.open) return;
      const direction = MOVE_KEYS[event.key];
      if (!direction) return;
      event.preventDefault();
      if (!event.repeat) {
        this.sound.unlock();
        this.press(direction, event.code);
      }
    });
    window.addEventListener('keyup', event => this.release(event.code));
    window.addEventListener('blur', () => this.clearInput());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.clearInput();
      this.nextTick = performance.now() + WORLD_INTERVAL;
    });

    for (const button of this.moves) {
      const { move } = button.dataset;
      button.addEventListener('pointerdown', event => {
        if (event.button !== 0) return;
        this.sound.unlock();
        button.setPointerCapture(event.pointerId);
        this.press(move, event.pointerId);
      });
      for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
        button.addEventListener(type, event => this.release(event.pointerId));
      }
      button.addEventListener('click', event => {
        this.sound.unlock();
        if (event.detail === 0) this.pendingMove = move;
      });
    }

    id('map-toggle').addEventListener('click', () => this.toggleMap());
    this.mapDialog.addEventListener('close', () => {
      this.nextTick = performance.now() + WORLD_INTERVAL;
    });
    this.endDialog.addEventListener('cancel', event => event.preventDefault());
    id('restart').addEventListener('click', () => {
      this.endDialog.close();
      this.reset();
    });
  }

  press(direction, source) {
    this.pendingMove = direction;
    this.held = { direction, source, repeatAt: performance.now() + REPEAT_DELAY };
    this.showHeld(direction);
  }

  release(source) {
    if (this.held?.source !== source) return;
    this.held = null;
    this.showHeld();
  }

  showHeld(direction) {
    for (const button of this.moves) button.classList.toggle('is-held', button.dataset.move === direction);
  }

  clearInput() {
    this.pendingMove = null;
    this.held = null;
    this.showHeld();
  }

  toggleMap() {
    if (this.mapDialog.open) {
      this.mapDialog.close();
    } else {
      this.clearInput();
      this.drawMap();
      this.mapDialog.showModal();
    }
  }

  buildMapLegend() {
    const entries = [{ name: 'You', color: '#fff3c2', symbol: '●' }, ...Object.values(LANDMARKS)];
    for (const entry of entries) {
      const item = document.createElement('li');
      const symbol = document.createElement('span');
      symbol.setAttribute('aria-hidden', 'true');
      symbol.style.color = entry.color;
      symbol.textContent = entry.symbol;
      item.append(symbol, entry.name);
      id('map-legend').append(item);
    }
  }

  drawMap() {
    const canvas = id('world-map');
    const { width, height, terrain, player } = this.world;
    const size = 8;
    canvas.width = width * size;
    canvas.height = height * size;
    const ctx = canvas.getContext('2d');
    const marks = [];
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const tile = terrain[y][x];
        ctx.fillStyle = WORLD_MAP_COLORS[tile] || WORLD_MAP_COLORS['0'];
        ctx.fillRect(x * size, y * size, size, size);
        if (Object.hasOwn(LANDMARKS, tile)) marks.push({ x, y, ...LANDMARKS[tile] });
      }
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '22px system-ui';
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#233024';
    for (const { x, y, color, symbol } of marks) {
      ctx.fillStyle = color;
      ctx.strokeText(symbol, (x + 0.5) * size, (y + 0.5) * size);
      ctx.fillText(symbol, (x + 0.5) * size, (y + 0.5) * size);
    }
    ctx.beginPath();
    ctx.arc((player.x + 0.5) * size, (player.y + 0.5) * size, 5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#fff3c2';
    ctx.fill();
  }

  updateStatus() {
    const world = this.world;
    const { x, y } = world.player;
    const tile = world.tile(x, y);
    let region = 'The Woodland';
    if (tile === '3') region = 'Open Water';
    else if (y < world.height * 0.30) region = 'Northern Hills';
    else if (x > world.width * 0.60) region = 'Eastern Shore';
    setText(this.ui.region, LANDMARKS[tile]?.name || region);
    setText(this.ui.coordinates, `${x + 1} E  /  ${y + 1} S`);
    this.ui.health.value = world.hp;
    this.ui.experience.value = world.exp;
    setText(this.ui['health-value'], `${world.hp} / ${MAX_STAT}`);
    setText(this.ui['experience-value'], `${world.exp} / ${MAX_STAT}`);
    setText(this.ui.objective, world.objective);
    setText(this.ui.journal, world.message || 'Follow the lantern to the grave. Step onto a landmark to see what’s there.');
    setPortrait(this.ui['journal-portrait'], world.lastLandmark);
    setText(this.ui.weapon, world.jewel ? 'Long sword' : 'Short sword');
    this.ui.chocolate.hidden = !world.chocolate;
    this.ui.jewel.hidden = !world.jewel;
    this.ui.shoes.hidden = !world.shoes;
  }

  end() {
    this.clearInput();
    this.sound.setThemeActive(false);
    const outcome = this.world.outcome;
    const title = { victory: 'Stage 1 complete', defeat: 'Shacky has fallen', quit: 'Adventure ended' };
    setText(this.ui['end-title'], title[outcome]);
    setPortrait(this.ui['end-portrait'], outcome === 'victory' ? this.world.lastLandmark : null);
    setText(this.ui['end-message'], outcome === 'victory' ? this.world.message : 'Return to the woodland to begin again.');
    this.endDialog.showModal();
  }

  step(direction, time) {
    if (!this.started) {
      this.started = true;
      this.nextTick = time + WORLD_INTERVAL;
      this.world.nextSpawn = time + 1200;
    }
    const previousMessage = this.world.message;
    const event = this.world.step(direction);
    if (event.type === 'move') {
      this.sound.play(this.world.message !== previousMessage ? 'discover' : 'step');
      this.hit = null;
      this.walk = { x: this.camera.targetX, y: this.camera.targetY, at: time };
      this.camera.targetX += event.dx;
      this.camera.targetY += event.dy;
    } else if (event.type === 'hit') {
      this.sound.play('hit');
      this.hit = { ...event, at: time };
    }
    this.updateStatus();
    this.nextMove = time + MOVE_INTERVAL;
    if (this.world.outcome) this.end();
  }

  update(time) {
    if (this.mapDialog.open || this.endDialog.open || document.hidden) return;
    if (this.held && time >= this.held.repeatAt && time >= this.nextMove) {
      this.pendingMove = this.held.direction;
      this.held.repeatAt = time + MOVE_INTERVAL;
    }
    if (this.pendingMove && time >= this.nextMove) {
      const direction = this.pendingMove;
      this.pendingMove = null;
      this.step(direction, time);
    }
    if (this.started && !this.world.outcome && time >= this.nextTick) {
      if (this.world.tick(time)) {
        this.hurtAt = time;
        this.updateStatus();
        if (this.world.outcome) this.end();
      }
      this.nextTick = time + WORLD_INTERVAL;
    }
  }

  frame(time) {
    this.update(time);
    const motion = {};
    const camera = this.camera;
    if (this.walk) {
      const t = Math.min(1, (time - this.walk.at) / WALK_DURATION);
      motion.walk = t;
      camera.playerX = this.walk.x + (camera.targetX - this.walk.x) * t;
      camera.playerY = this.walk.y + (camera.targetY - this.walk.y) * t;
      if (t === 1) this.walk = null;
    }
    camera.x += (camera.playerX - camera.x) * 0.25;
    camera.y += (camera.playerY - camera.y) * 0.25;
    if (this.hit) {
      const progress = (time - this.hit.at) / HIT_DURATION;
      if (progress < 1) motion.hit = { ...this.hit, progress };
      else this.hit = null;
    }
    motion.hurt = Math.max(0, 1 - (time - this.hurtAt) / 155);
    this.scene.draw(this.world, time, camera, motion);
    requestAnimationFrame(next => this.frame(next));
  }
}

new ShackyGame();
