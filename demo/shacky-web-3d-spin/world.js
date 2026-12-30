'use strict';

const DIRECTIONS = {
  up: [0, -1], right: [1, 0], down: [0, 1], left: [-1, 0],
};

const MAX_STAT = 480;
const EXP_PER_KILL = 24;
const EXPERIENCE_HEALING = [[MAX_STAT / 4, 25], [MAX_STAT / 2, 25], [MAX_STAT * 3 / 4, 25], [MAX_STAT, 50]];
const HEART_HEALING = 40;
const HEART_COUNT = 10;

function includesPosition({ minX = 0, maxX = Infinity, minY = 0, maxY = Infinity }, x, y) {
  return x >= minX && x <= maxX && y >= minY && y <= maxY;
}

class ShackyWorld {
  constructor(stage, { random = Math.random, hp = 400, exp = 0 } = {}) {
    this.stage = stage;
    const { map: rows, start, groundTile, initialMonster } = stage;
    this.width = Math.max(...rows.map(row => row.length));
    this.height = rows.length;
    this.terrain = rows.map(row => row.padEnd(this.width, groundTile));
    this.random = random;
    this.player = { ...start, x: Math.min(start.x, this.width - 1), y: Math.min(start.y, this.height - 1) };
    this.hp = hp;
    this.exp = exp;
    this.progress = new Set();
    this.lastLandmark = null;
    this.message = '';
    this.outcome = null;
    this.monsters = [];
    this.nextSpawn = 0;
    this.hearts = new Map();
    this.findStart();
    if (initialMonster) {
      const { x, y } = this.player;
      for (const [dx, dy] of initialMonster.offsets) {
        if (this.spawn(initialMonster.kind, ...this.wrap(x + dx, y + dy))) break;
      }
    }
    this.placeHearts();
  }

  wrap(x, y) {
    return [(x % this.width + this.width) % this.width, (y % this.height + this.height) % this.height];
  }

  delta(x, y) {
    const dx = Math.floor(this.width / 2);
    const dy = Math.floor(this.height / 2);
    const [wx, wy] = this.wrap(x - this.player.x + dx, y - this.player.y + dy);
    return [wx - dx, wy - dy];
  }

  tile(x, y) {
    const [wx, wy] = this.wrap(x, y);
    return this.terrain[wy][wx];
  }

  canWalk(tile, progress = this.progress) {
    const terrain = this.stage.terrain[tile];
    return Object.hasOwn(this.stage.landmarks, tile) ||
      Boolean(terrain?.walkable && (!terrain.requires || progress.has(terrain.requires)));
  }

  findStart() {
    const { x, y } = this.player;
    if (this.canWalk(this.tile(x, y))) return;
    for (let radius = 1; radius < Math.max(this.width, this.height); radius += 1) {
      for (let dy = -radius; dy <= radius; dy += 1) {
        for (let dx = -radius; dx <= radius; dx += 1) {
          if (!this.canWalk(this.tile(x + dx, y + dy))) continue;
          [this.player.x, this.player.y] = this.wrap(x + dx, y + dy);
          return;
        }
      }
    }
  }

  monsterAt(x, y) {
    return this.monsters.find(monster => monster.x === x && monster.y === y);
  }

  heal(amount) {
    const restored = Math.min(amount, MAX_STAT - this.hp);
    this.hp += restored;
    return restored;
  }

  gainExperience() {
    const previous = this.exp;
    const earned = previous + EXP_PER_KILL;
    const healing = EXPERIENCE_HEALING.reduce((total, [threshold, amount]) =>
      previous < threshold && earned >= threshold ? total + amount : total, 0);
    this.exp = earned % MAX_STAT;
    return this.heal(healing);
  }

  step(direction) {
    if (this.outcome) return { type: 'blocked' };
    const [dx, dy] = DIRECTIONS[direction];
    const [x, y] = this.wrap(this.player.x + dx, this.player.y + dy);
    this.player.facing = direction;

    const monster = this.monsterAt(x, y);
    if (monster) {
      monster.hp -= 1;
      const defeated = monster.hp === 0;
      let healed = 0;
      if (defeated) {
        this.monsters.splice(this.monsters.indexOf(monster), 1);
        healed = this.gainExperience();
      }
      return { type: 'hit', defeated, dx, dy, healed };
    }

    const tile = this.tile(x, y);
    if (!this.canWalk(tile)) return { type: 'blocked' };
    this.player.x = x;
    this.player.y = y;
    if (Object.hasOwn(this.stage.landmarks, tile)) this.visit(tile);
    const healed = this.hearts.delete(y * this.width + x) ? this.heal(HEART_HEALING) : 0;
    return { type: 'move', dx, dy, healed };
  }

  visit(tile) {
    const landmark = this.stage.landmarks[tile];
    this.lastLandmark = tile;
    if (landmark.requires && !this.progress.has(landmark.requires)) {
      this.message = landmark.blockedMessage;
      return;
    }
    if (landmark.grant) this.progress.add(landmark.grant);
    this.message = landmark.message;
    if (landmark.complete) this.outcome = 'victory';
  }

  get objective() {
    if (this.outcome === 'victory') return this.stage.completeTitle;
    return this.stage.objectives.find(({ requires }) => this.progress.has(requires))?.text ??
      this.stage.openingObjective;
  }

  get region() {
    const { x, y } = this.player;
    const tile = this.tile(x, y);
    return this.stage.landmarks[tile]?.name ?? this.stage.terrain[tile]?.region ??
      this.stage.regions.find(area => includesPosition(area, x, y))?.name ?? this.stage.defaultRegion;
  }

  placeHearts() {
    const { x, y } = this.player;
    // Include ground that opens after the player earns the stage's traversal gear.
    const stageGrants = new Set(Object.values(this.stage.landmarks).map(landmark => landmark.grant).filter(Boolean));
    const queue = [{ x, y }];
    const visited = new Set([y * this.width + x]);
    const candidates = [];
    for (const { x, y } of queue) {
      const tile = this.tile(x, y);
      if (this.stage.terrain[tile]?.monsterGround && this.isVacant(x, y)) {
        candidates.push({ x, y });
      }
      for (const [dx, dy] of Object.values(DIRECTIONS)) {
        const [nextX, nextY] = this.wrap(x + dx, y + dy);
        const key = nextY * this.width + nextX;
        if (visited.has(key) || !this.canWalk(this.tile(nextX, nextY), stageGrants)) continue;
        visited.add(key);
        queue.push({ x: nextX, y: nextY });
      }
    }
    const count = Math.min(HEART_COUNT, candidates.length);
    for (let i = 0; i < count; i += 1) {
      const [heart] = candidates.splice(Math.floor(this.random() * candidates.length), 1);
      this.hearts.set(heart.y * this.width + heart.x, heart);
    }
  }

  isVacant(x, y) {
    return (x !== this.player.x || y !== this.player.y) && !this.monsterAt(x, y);
  }

  spawn(kind, x, y) {
    const tile = this.tile(x, y);
    if (!this.stage.terrain[tile]?.monsterGround || !this.canWalk(tile) || !this.isVacant(x, y)) return false;
    if (this.hearts.has(y * this.width + x)) return false;
    const { hp, model } = this.stage.monsters[kind];
    this.monsters.push({ kind, model, x, y, hp, maxHP: hp });
    return true;
  }

  spawnWave() {
    const { x, y } = this.player;
    for (const { kind, areas } of this.stage.spawnRules) {
      if (!areas.some(area => includesPosition(area, x, y))) continue;
      if (this.random() > 0.55) continue;
      for (let attempt = 0; attempt < 10; attempt += 1) {
        const dx = Math.floor(this.random() * 13) - 6;
        const dy = Math.floor(this.random() * 13) - 6;
        if (Math.max(Math.abs(dx), Math.abs(dy)) < 4 || Math.abs(dx) + Math.abs(dy) > 8) continue;
        if (this.spawn(kind, ...this.wrap(x + dx, y + dy))) break;
      }
    }
  }

  cullMonsters() {
    this.monsters = this.monsters.filter(monster => {
      const [dx, dy] = this.delta(monster.x, monster.y);
      return Math.abs(dx) + Math.abs(dy) <= 12;
    });
  }

  tick(now) {
    if (this.outcome) return false;
    this.cullMonsters();
    if (now >= this.nextSpawn) {
      this.nextSpawn = now + 1200;
      if (this.monsters.length < 4 && this.random() < 0.45) this.spawnWave();
    }

    for (const monster of this.monsters) {
      const options = Object.values(DIRECTIONS).map(([dx, dy]) => {
        const [x, y] = this.wrap(monster.x + dx, monster.y + dy);
        const [offsetX, offsetY] = this.delta(x, y);
        return { x, y, distance: Math.abs(offsetX) + Math.abs(offsetY) };
      });
      if (this.random() < 0.5) options.reverse();
      options.sort((a, b) => a.distance - b.distance);
      const step = options.find(({ x, y }) => this.isVacant(x, y) && this.canWalk(this.tile(x, y)));
      if (!step) continue;
      monster.x = step.x;
      monster.y = step.y;
    }

    const hurt = this.monsters.some(monster => {
      const [dx, dy] = this.delta(monster.x, monster.y);
      return Math.abs(dx) <= 1 && Math.abs(dy) <= 1;
    });
    if (hurt) {
      this.hp -= 1;
      if (this.hp === 0) this.outcome = 'defeat';
    }
    return hurt;
  }
}
