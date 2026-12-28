'use strict';

const DIRECTIONS = {
  up: [0, -1], right: [1, 0], down: [0, 1], left: [-1, 0],
};

const LANDMARKS = {
  h: { name: 'Grave watcher', color: '#f2b965', symbol: '✦', portrait: 'The white-bearded grave watcher' },
  c: { name: 'Chocolate cave', color: '#ed9c7b', symbol: '▲', portrait: 'A partly unwrapped chocolate bar' },
  A: { name: 'Anya’s house', color: '#c3a6f4', symbol: '◆', portrait: 'Anya in her bonnet' },
  v: { name: 'Shoe merchant', color: '#e8d88c', symbol: '■', portrait: 'The shoe merchant at his workbench' },
  C: { name: 'Princess’s cave', color: '#94dcd3', symbol: '▼', portrait: 'The crowned princess holding her scepter' },
};

const MONSTER_HP = { f: 1, s: 2, b: 3, S: 4 };
const MAX_STAT = 480;
const EXP_PER_KILL = 24;

class ShackyWorld {
  constructor(rows, random = Math.random) {
    this.width = Math.max(...rows.map(row => row.length));
    this.height = rows.length;
    this.terrain = rows.map(row => row.padEnd(this.width, '0'));
    this.random = random;
    this.player = { x: Math.min(15, this.width - 1), y: Math.min(40, this.height - 1), facing: 'right' };
    this.hp = 400;
    this.exp = 0;
    this.chocolate = false;
    this.jewel = false;
    this.shoes = false;
    this.visitedGrave = false;
    this.lastLandmark = null;
    this.message = '';
    this.outcome = null;
    this.monsters = [];
    this.nextSpawn = 0;
    this.findStart();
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

  canWalk(tile) {
    return tile === '0' || Object.hasOwn(LANDMARKS, tile) || (tile === '3' && this.shoes);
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

  step(direction) {
    if (this.outcome) return { type: 'blocked' };
    const [dx, dy] = DIRECTIONS[direction];
    const [x, y] = this.wrap(this.player.x + dx, this.player.y + dy);
    this.player.facing = direction;

    const monster = this.monsterAt(x, y);
    if (monster) {
      monster.hp -= 1;
      const defeated = monster.hp === 0;
      if (defeated) {
        this.monsters.splice(this.monsters.indexOf(monster), 1);
        this.exp += EXP_PER_KILL;
        if (this.exp >= MAX_STAT) {
          this.exp = 0;
          this.hp = Math.min(MAX_STAT, this.hp + 50);
        }
      }
      return { type: 'hit', defeated, dx, dy };
    }

    const tile = this.tile(x, y);
    if (!this.canWalk(tile)) return { type: 'blocked' };
    this.player.x = x;
    this.player.y = y;
    if (Object.hasOwn(LANDMARKS, tile)) this.visit(tile);
    return { type: 'move', dx, dy };
  }

  visit(tile) {
    this.lastLandmark = tile;
    switch (tile) {
      case 'h':
        this.visitedGrave = true;
        this.message = '“Please save us from the fire-breathing dragon. Go to wizardess Anya for help. Before you go, you must…” The grave watcher falls asleep before finishing the clue.';
        break;
      case 'c':
        this.chocolate = true;
        this.message = 'You discover a piece of chocolate and put it in your pocket.';
        break;
      case 'A':
        if (this.chocolate) {
          this.jewel = true;
          this.message = '“Ah, good!” Anya gives you a jewel. “Buy magic shoes with this. You’ll need them to get into the cave.”';
        } else {
          this.message = '“I know you’ve come for help,” says Anya. “Bring me chocolate and we’ll talk.”';
        }
        break;
      case 'v':
        if (this.jewel) {
          this.shoes = true;
          this.message = 'The merchant gives you winged shoes. You can now cross water. “Beware of creatures in the cave.”';
        } else {
          this.message = '“You need Anya’s jewel,” says the shoe merchant. “Come back when you have it.”';
        }
        break;
      case 'C':
        this.message = '“Well, you’re here at last,” says the princess. “In the cave, find ULTIMARR and the way to DARR.”';
        this.outcome = 'victory';
        break;
    }
  }

  get objective() {
    if (this.outcome === 'victory') return 'Stage 1 complete';
    if (this.shoes) return 'Reach the princess’s cave';
    if (this.jewel) return 'Visit the shoe merchant';
    if (this.chocolate) return 'Bring the chocolate to Anya';
    if (this.visitedGrave) return 'Find chocolate for Anya';
    return 'Find the grave watcher';
  }

  freeGround(x, y) {
    return this.tile(x, y) === '0' && (x !== this.player.x || y !== this.player.y) && !this.monsterAt(x, y);
  }

  spawn(kind, x, y) {
    if (!this.freeGround(x, y)) return false;
    this.monsters.push({ kind, x, y, hp: MONSTER_HP[kind] });
    return true;
  }

  spawnWave() {
    const { x, y } = this.player;
    const north = y <= this.height * 0.38;
    const easternShore = x >= this.width * 0.58 && y >= 6 && y <= this.height * 0.72;
    const deepEast = x >= this.width * 0.62 && y >= this.height * 0.45;
    const kinds = [];
    if (x <= this.width * 0.4 || !north) kinds.push('f');
    if (north) kinds.push('s');
    if (easternShore) kinds.push('b');
    if (deepEast) kinds.push('S');

    for (const kind of kinds) {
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
      const [dx, dy] = this.delta(monster.x, monster.y);
      const sx = -Math.sign(dx);
      const sy = -Math.sign(dy);
      const sidestep = this.random() < 0.5 ? 1 : -1;
      const options = [[sx, sy], [sx, 0], [0, sy], [sidestep, 0], [0, -sidestep]];
      if (this.random() < 0.35) options.reverse();
      for (const [mx, my] of options) {
        const [x, y] = this.wrap(monster.x + mx, monster.y + my);
        if (!this.freeGround(x, y)) continue;
        monster.x = x;
        monster.y = y;
        break;
      }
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
