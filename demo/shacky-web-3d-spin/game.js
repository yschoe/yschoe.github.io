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
const HURT_DURATION = 155;
const HEAL_DURATION = 820;

function id(name) {
  return document.getElementById(name);
}

function setText(element, value) {
  if (element.textContent !== value) element.textContent = value;
}

function setPortrait(element, stage, tile) {
  const portrait = stage.landmarks[tile]?.portrait;
  const key = portrait ? `${stage.id}/${tile}` : undefined;
  if (element.dataset.portrait === key) return;
  if (portrait) {
    element.dataset.portrait = key;
    element.style.backgroundImage = `url("${stage.portraitSheet.path}")`;
    element.style.backgroundSize = stage.portraitSheet.size;
    element.style.backgroundPosition = portrait.position;
    element.setAttribute('aria-label', portrait.label);
    element.hidden = false;
  } else {
    element.hidden = true;
    delete element.dataset.portrait;
    element.removeAttribute('aria-label');
  }
}

class ShackyGame {
  constructor(stages, initialStageIndex = 0) {
    this.stages = stages;
    this.initialStageIndex = initialStageIndex;
    this.scene = new IsometricView(id('scene'));
    this.mapDialog = id('map-dialog');
    this.endDialog = id('end-dialog');
    this.stageSelect = id('stage-select');
    stages.forEach((stage, index) => {
      const number = index + 1;
      this.stageSelect.add(new Option(`Stage ${number} · ${stage.name}`, String(number)));
    });
    this.sound = new ShackyAudio(id('sound-toggle'), stages[0].audio);
    this.moves = [...document.querySelectorAll('[data-move]')];
    this.ui = Object.fromEntries([
      'region', 'coordinates', 'health', 'health-value', 'experience', 'experience-value',
      'objective', 'journal', 'journal-portrait',
      'end-title', 'end-message', 'end-portrait', 'restart',
    ].map(name => [name, id(name)]));
    this.bindControls();
    this.startStage(this.initialStageIndex);
    requestAnimationFrame(time => this.frame(time));
  }

  startStage(index, stats) {
    this.stageIndex = index;
    this.stage = this.stages[index];
    this.stageSelect.selectedIndex = index;
    this.entryStats = stats;
    this.world = new ShackyWorld(this.stage, stats);
    const { x, y } = this.world.player;
    this.buildMapLegend();
    this.buildInventory();
    this.camera = { x, y, playerX: x, playerY: y, targetX: x, targetY: y };
    this.clearInput();
    this.started = false;
    this.nextMove = 0;
    this.nextTick = 0;
    this.walk = null;
    this.hit = null;
    this.healing = null;
    this.hurtAt = -Infinity;
    this.sound.setThemeActive(true);
    this.updateStatus();
  }

  bindControls() {
    this.stageSelect.addEventListener('focus', () => this.clearInput());
    this.stageSelect.addEventListener('change', () => {
      const url = new URL(window.location.href);
      url.searchParams.set('stage', this.stageSelect.value);
      window.location.assign(url.href);
    });
    window.addEventListener('keydown', event => {
      if (event.target === this.stageSelect || event.altKey || event.ctrlKey || event.metaKey) return;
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
    this.ui.restart.addEventListener('click', () => {
      const { outcome, hp, exp } = this.world;
      this.endDialog.close();
      if (outcome === 'victory' && this.nextStage) {
        this.startStage(this.stageIndex + 1, { hp, exp });
      } else if (outcome === 'defeat' && this.stageIndex > 0) {
        this.startStage(this.stageIndex, this.entryStats);
      } else {
        this.startStage(this.initialStageIndex);
      }
    });
  }

  get nextStage() {
    return this.stages[this.stageIndex + 1];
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
    const legend = id('map-legend');
    legend.replaceChildren();
    const entries = [{ name: 'You', color: '#fff3c2', symbol: '●' }, ...Object.values(this.stage.landmarks)];
    for (const entry of entries) {
      const item = document.createElement('li');
      const symbol = document.createElement('span');
      symbol.setAttribute('aria-hidden', 'true');
      symbol.style.color = entry.color;
      symbol.textContent = entry.symbol;
      item.append(symbol, entry.name);
      legend.append(item);
    }
  }

  buildInventory() {
    const list = id('inventory');
    list.replaceChildren();
    this.inventory = this.stage.inventory.map(entry => {
      const item = document.createElement('li');
      const mark = document.createElement('span');
      mark.className = 'item-mark';
      mark.setAttribute('aria-hidden', 'true');
      mark.style.color = entry.color;
      mark.textContent = entry.symbol;
      item.append(mark, entry.name);
      list.append(item);
      return { item, requires: entry.requires, unless: entry.unless };
    });
  }

  drawMap() {
    const canvas = id('world-map');
    const { width, height, terrain, player } = this.world;
    const { landmarks, terrain: tiles, groundTile } = this.stage;
    const size = 8;
    canvas.width = width * size;
    canvas.height = height * size;
    const ctx = canvas.getContext('2d');
    const marks = [];
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const tile = terrain[y][x];
        ctx.fillStyle = (tiles[tile] ?? tiles[groundTile]).mapColor;
        ctx.fillRect(x * size, y * size, size, size);
        if (Object.hasOwn(landmarks, tile)) marks.push({ x, y, ...landmarks[tile] });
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
    setText(this.ui.region, world.region);
    setText(this.ui.coordinates, `${x + 1} E  /  ${y + 1} S`);
    this.ui.health.value = world.hp;
    this.ui.experience.value = world.exp;
    setText(this.ui['health-value'], `${world.hp} / ${MAX_STAT}`);
    setText(this.ui['experience-value'], `${world.exp} / ${MAX_STAT}`);
    setText(this.ui.objective, world.objective);
    setText(this.ui.journal, world.message || this.stage.openingJournal);
    setPortrait(this.ui['journal-portrait'], this.stage, world.lastLandmark);
    for (const { item, requires, unless } of this.inventory) {
      item.hidden = (requires !== undefined && !world.progress.has(requires)) || world.progress.has(unless);
    }
  }

  end() {
    this.clearInput();
    this.sound.setThemeActive(false);
    const outcome = this.world.outcome;
    const title = { victory: this.stage.completeTitle, defeat: 'Shacky has fallen', quit: 'Adventure ended' };
    const stageCleared = outcome === 'victory';
    const canContinue = stageCleared && this.nextStage;
    setText(this.ui['end-title'], title[outcome]);
    setPortrait(this.ui['end-portrait'], this.stage, stageCleared ? this.world.lastLandmark : null);
    setText(this.ui['end-message'], stageCleared ? `${this.world.message} ${this.stage.ending}` : this.stage.restartMessage);
    setText(this.ui.restart, canContinue ? `Continue to ${this.nextStage.name}` :
      outcome === 'defeat' && this.stageIndex > 0 ? 'Retry stage' : 'Play again');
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
      this.sound.play(event.healed || this.world.message !== previousMessage ? 'discover' : 'step');
      this.hit = null;
      this.walk = { x: this.camera.targetX, y: this.camera.targetY, at: time };
      this.camera.targetX += event.dx;
      this.camera.targetY += event.dy;
    } else if (event.type === 'hit') {
      this.sound.play('hit');
      this.hit = { ...event, at: time };
    }
    if (event.healed) this.healing = { amount: event.healed, at: time };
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
    if (this.healing) {
      const progress = (time - this.healing.at) / HEAL_DURATION;
      if (progress < 1) motion.healing = { ...this.healing, progress };
      else this.healing = null;
    }
    motion.hurt = Math.max(0, 1 - (time - this.hurtAt) / HURT_DURATION);
    this.scene.draw(this.world, time, camera, motion);
    requestAnimationFrame(next => this.frame(next));
  }
}

const stages = [WOODLAND_STAGE, FROSTSPINE_STAGE, ASH_VALLEY_STAGE, MOONWAKE_STAGE];
const requestedStage = new URLSearchParams(window.location.search).get('stage');
const initialStageIndex = stages.findIndex((_, index) => String(index + 1) === requestedStage);
new ShackyGame(stages, Math.max(0, initialStageIndex));
