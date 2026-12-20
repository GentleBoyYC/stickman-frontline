import { BASE_GROUND_Y, MAP_ZONES, TERRAIN_STEP, WORLD_WIDTH } from '../core/constants';
import { clamp, lerp, seededRandom } from '../core/math';
import type { BloodDecal, FrontlineNode, Platform, PropObstacle, WorldLandmark } from '../core/types';

export interface RuinBuilding {
  x: number;
  width: number;
  floors: number;
  floorHeight: number;
  baseY: number;
  damagedSide: 'left' | 'right' | 'both';
  hasRoofHole: boolean;
}

export class BattlefieldTerrain {
  public readonly sampleCount: number;
  public readonly heights: Float32Array;
  public readonly scorch: Float32Array; // 0..1 blackened earth from blasts
  public readonly mudDepth: Float32Array; // 0..1 muddiness
  public readonly coverDepthCache: Float32Array; // precomputed crater/trench cover depth
  public readonly slopeCache: Float32Array; // precomputed 12px-span terrain slope
  public platforms: Platform[] = [];
  public obstacles: PropObstacle[] = [];
  public buildings: RuinBuilding[] = [];
  public landmarks: WorldLandmark[] = [];
  public bloodDecals: BloodDecal[] = [];
  private nextId = 1;

  constructor(seed = 1944) {
    this.sampleCount = Math.floor(WORLD_WIDTH / TERRAIN_STEP) + 1;
    this.heights = new Float32Array(this.sampleCount);
    this.scorch = new Float32Array(this.sampleCount);
    this.mudDepth = new Float32Array(this.sampleCount);
    this.coverDepthCache = new Float32Array(this.sampleCount);
    this.slopeCache = new Float32Array(this.sampleCount);
    this.generate(seed);
  }

  public generate(seed: number): void {
    const rand = seededRandom(seed);
    this.platforms = [];
    this.obstacles = [];
    this.buildings = [];
    this.landmarks = [];
    this.bloodDecals = [];

    // 1. Base macro elevation profile across the 30,000px expanded warzone
    for (let i = 0; i < this.sampleCount; i++) {
      const x = i * TERRAIN_STEP;
      let y = BASE_GROUND_Y;

      // Broad natural rolling hills
      y += Math.sin(x * 0.00042) * 24 + Math.sin(x * 0.0014 + 1.2) * 10;

      // Sector 1: Rear staging base flat plateau (0..3300)
      if (x < 3300) {
        const flatBlend = clamp((3300 - x) / 600, 0, 1);
        y = lerp(y, BASE_GROUND_Y + 6, flatBlend);
      }

      // Sector 2: Gentle countryside road with two spacious village terraces
      if (x >= 4400 && x <= 6200) {
        const b = clamp(1 - Math.abs(x - 5300) / 900, 0, 1);
        y = lerp(y, BASE_GROUND_Y - 6, b * 0.8);
      }
      if (x >= 9000 && x <= 10800) {
        const b = clamp(1 - Math.abs(x - 9900) / 900, 0, 1);
        y = lerp(y, BASE_GROUND_Y - 12, b * 0.8);
      }

      // Sector 3: Canal / bombed river gorge
      if (x >= MAP_ZONES.canalCenter - 325 && x <= MAP_ZONES.canalCenter + 325) {
        const d = Math.abs(x - MAP_ZONES.canalCenter);
        if (d < 290) {
          const t = 1 - d / 290;
          y += Math.pow(t, 1.35) * 95;
        }
      }

      // Sector 6: Enemy fortified ridge rising toward right end
      if (x > 35600) {
        const t = clamp((x - 35600) / 6000, 0, 1);
        y -= Math.pow(t, 1.15) * 102;
      }

      this.heights[i] = y;
      this.scorch[i] = x > 18400 ? clamp((x - 18400) / 9500, 0, 0.5) : x > 13400 ? 0.12 : 0.02;
      this.mudDepth[i] = x > 13200 && x < 34200 ? 0.35 + 0.45 * Math.abs(Math.sin(x * 0.0018)) : 0.12;
    }

    // 2. Canal bridge across gorge
    const bridgeY = BASE_GROUND_Y + 2;
    this.platforms.push({
      id: this.nextId++,
      x1: MAP_ZONES.bridgeStart,
      x2: MAP_ZONES.bridgeEnd,
      y: bridgeY,
      thickness: 14,
      kind: 'bridge',
      oneWay: false,
      destructible: false,
      hp: 9999,
    });

    // 3. Ruined village buildings (Sector 3: x=11060..12200)
    const buildingSpecs = [
      { x: MAP_ZONES.ruinsStart, width: 230, floors: 2, floorHeight: 62 },
      { x: MAP_ZONES.ruinsStart + 430, width: 260, floors: 2, floorHeight: 64 },
      { x: MAP_ZONES.ruinsStart + 910, width: 210, floors: 2, floorHeight: 60 },
    ];
    for (const b of buildingSpecs) {
      const groundAtCenter = this.getTerrainY(b.x + b.width * 0.5);
      this.flattenRange(b.x - 10, b.x + b.width + 10, groundAtCenter);
      this.buildings.push({
        x: b.x,
        width: b.width,
        floors: b.floors,
        floorHeight: b.floorHeight,
        baseY: groundAtCenter,
        damagedSide: rand() > 0.5 ? 'right' : 'left',
        hasRoofHole: true,
      });
      this.platforms.push({
        id: this.nextId++,
        x1: b.x + 12,
        x2: b.x + b.width - 12,
        y: groundAtCenter - b.floorHeight,
        thickness: 9,
        kind: 'ruin_floor',
        oneWay: true,
        destructible: false,
        hp: 800,
      });
      this.platforms.push({
        id: this.nextId++,
        x1: b.x + 16,
        x2: b.x + 86,
        y: groundAtCenter - b.floorHeight * 0.5,
        thickness: 7,
        kind: 'ruin_floor',
        oneWay: true,
        destructible: false,
        hp: 500,
      });
    }

    // 4. Pre-war craters along supply road & heavy craters in No-Man's-Land
    const roadCraters = [13450, 13880, 14190, 15580, 16120, 16890, 17950];
    for (const cx of roadCraters) {
      this.carveCrater(cx, 38 + rand() * 24, 18 + rand() * 14, false);
    }

    // Heavy craters in expanded No-Man's-Land (19000..27200)
    for (let cx = 19000; cx < 27200; cx += 150 + rand() * 185) {
      const radius = 52 + rand() * 68;
      const depth = 30 + rand() * 38;
      this.carveCrater(cx, radius, depth, true);
    }

    // Forward contested craters (27800..35600)
    for (let cx = 27800; cx < 35600; cx += 245 + rand() * 220) {
      this.carveCrater(cx, 44 + rand() * 44, 24 + rand() * 28, true);
    }

    // 5. Allied & Enemy Pre-Built Trenches + Bunkers (keep trenches clear of elevated MG nests!)
    const alliedTrenches = [28200, 29060, 30200];
    for (const tx of alliedTrenches) {
      this.carveTrenchStructure(tx, 1, 132, 52, true);
    }

    const contestedSaps = [31600, 32900];
    for (const tx of contestedSaps) {
      this.carveTrenchStructure(tx, 1, 102, 44, false);
    }

    const enemyTrenches = [34320, 36100, 38100, 39450];
    for (const tx of enemyTrenches) {
      this.carveTrenchStructure(tx, -1, 136, 54, true);
    }

    // 5b. Build clean elevated ground-level firing decks for Allied & Enemy Heavy MG Nests
    // so they overlook the battlefield with an unobstructed field of fire instead of sitting inside pits!
    const buildMgPad = (cx: number) => {
      const refL = this.getTerrainY(cx - 125);
      const refR = this.getTerrainY(cx + 125);
      const deckY = Math.min(refL, refR) - 10;
      const iMin = clamp(Math.floor((cx - 115) / TERRAIN_STEP), 1, this.sampleCount - 2);
      const iMax = clamp(Math.ceil((cx + 115) / TERRAIN_STEP), 1, this.sampleCount - 2);
      for (let i = iMin; i <= iMax; i++) {
        const dx = Math.abs(i * TERRAIN_STEP - cx);
        if (dx <= 62) {
          this.heights[i] = deckY;
        } else {
          const blend = clamp(1 - (dx - 62) / 53, 0, 1);
          const smooth = blend * blend * (3 - 2 * blend);
          this.heights[i] = lerp(this.heights[i], deckY, smooth);
        }
      }
    };
    buildMgPad(MAP_ZONES.forwardMgX);
    buildMgPad(MAP_ZONES.enemyFortX);

    // Flatten high ridge plateau for the fortified Enemy HQ bunker (x=41100)
    const hqBaseY = this.getTerrainY(MAP_ZONES.enemyHqX);
    this.flattenRange(MAP_ZONES.enemyHqX - 200, MAP_ZONES.enemyHqX + 200, hqBaseY);

    // 6. Props: Tank traps, barbed wire, wrecks, tree stumps
    const propXs = [
      13580, 14120, 17450, 19200, 20250, 21400, 22650, 23900, 25150, 26400,
      28600, 29680, 31100, 32300, 33600, 35100, 36900, 38800,
    ];
    for (const px of propXs) {
      const r = rand();
      const gy = this.getTerrainY(px);
      if (r < 0.25) {
        this.obstacles.push({
          id: this.nextId++,
          kind: 'wire',
          x: px,
          y: gy,
          width: 48,
          height: 20,
          hp: 110,
        });
      } else if (r < 0.48) {
        this.obstacles.push({
          id: this.nextId++,
          kind: 'tank_trap',
          x: px,
          y: gy,
          width: 34,
          height: 30,
          hp: 260,
        });
      } else if (r < 0.72) {
        this.obstacles.push({
          id: this.nextId++,
          kind: 'wreck',
          x: px,
          y: gy,
          width: 112,
          height: 44,
          hp: 9999,
        });
      } else {
        this.obstacles.push({
          id: this.nextId++,
          kind: 'tree_stump',
          x: px,
          y: gy,
          width: 24,
          height: 52,
          hp: 400,
        });
      }
    }

    // Strategic sandbags near base gate, trenches & enemy HQ approach (clear of MG nest muzzles!)
    for (const sx of [2950, 28320, 29000, 30280, 34410, 36000, 38000, 40880]) {
      this.obstacles.push({
        id: this.nextId++,
        kind: 'sandbag',
        x: sx,
        y: this.getTerrainY(sx),
        width: 40,
        height: 22,
        hp: 340,
      });
    }

    // 7. Cohesive World Landmarks: Detailed Rear Base HQ, Quiet Rural Villages & Road Props
    this.populateLandmarks(rand);
    this.updateDerivedRange(0, this.sampleCount - 1);
  }

  private updateDerivedRange(rawMin: number, rawMax: number): void {
    const pad = 8; // 8 * 6px = 48px >= 42px coverDepth sampling span
    const iMin = clamp(rawMin - pad, 0, this.sampleCount - 1);
    const iMax = clamp(rawMax + pad, 0, this.sampleCount - 1);
    const coverOff = 7; // 7 * 6px = 42px
    const slopeOff = 2; // 2 * 6px = 12px
    for (let i = iMin; i <= iMax; i++) {
      const h = this.heights[i];
      const lIdx = i > coverOff ? i - coverOff : 0;
      const rIdx = i + coverOff < this.sampleCount ? i + coverOff : this.sampleCount - 1;
      const rim = Math.min(this.heights[lIdx], this.heights[rIdx]);
      this.coverDepthCache[i] = h > rim ? h - rim : 0;

      const sL = i > slopeOff ? i - slopeOff : 0;
      const sR = i + slopeOff < this.sampleCount ? i + slopeOff : this.sampleCount - 1;
      this.slopeCache[i] = (this.heights[sR] - this.heights[sL]) / (slopeOff * 2 * TERRAIN_STEP);
    }
  }

  private populateLandmarks(rand: () => number): void {
    const add = (
      kind: WorldLandmark['kind'],
      x: number,
      width: number,
      height: number,
      extra?: Partial<WorldLandmark>
    ) => {
      this.landmarks.push({ kind, x, y: this.getTerrainY(x), width, height, ...extra });
    };

    // --- Rear Main Base (0..2950) ---
    add('barracks', MAP_ZONES.barracksX, 230, 86, { lit: true });
    add('pennant', 505, 18, 128, { label: '第一营' });
    add('watchtower', MAP_ZONES.watchtowerX, 58, 148, { lit: true });
    add('truck_prop', 765, 118, 52);
    add('camo_net', MAP_ZONES.gearRackX, 136, 62, { label: '军械整备' });
    add('fuel_tanks', MAP_ZONES.fuelDepotX, 128, 60, { label: '油料库' });
    add('camo_net', MAP_ZONES.ammoBunkerX, 144, 68, { label: '炮弹库' });
    add('gate', MAP_ZONES.gateX, 82, 74, { label: '前线公路' });
    add('pennant', 2890, 18, 112);
    for (const lx of [560, 860, 1140, 1420, 1680, 1920, 2320, 2720]) {
      add('lamp_post', lx, 10, 74, { lit: true });
    }
    add('fence', 180, 110, 24);
    add('fence', 2650, 110, 24);

    // --- Peaceful Country Road & Village 1: 榆树村 (4600..6050) ---
    for (const tx of [3480, 3920, 4340, 6280, 6920, 7640, 8350, 11100, 11950, 12720]) {
      add('tree', tx, 40, 82 + Math.floor(rand() * 34), { variant: Math.floor(rand() * 3) });
    }
    add('signpost', 4320, 32, 48, { label: '榆树村 150m' });
    add('fence', 4680, 120, 22);
    add('cottage', 4920, 146, 86, { lit: true, variant: 0 });
    add('well', 5140, 36, 38);
    add('haystack', 5280, 58, 36);
    add('cottage', 5500, 168, 96, { lit: true, variant: 1 });
    add('tree', 5720, 48, 108, { variant: 1 });
    add('cottage', 5910, 134, 80, { lit: false, variant: 2 });
    add('fence', 6100, 110, 22);
    add('lamp_post', 5060, 10, 68, { lit: true });
    add('lamp_post', 5660, 10, 68, { lit: true });

    // --- Village 2: 灰石镇小教堂 (9200..10600) ---
    add('signpost', 8820, 32, 48, { label: '灰石镇 · 前线 →' });
    add('fence', 9180, 100, 22);
    add('cottage', 9410, 154, 90, { lit: true, variant: 2 });
    add('chapel', 9860, 126, 142, { lit: true });
    add('haystack', 10080, 54, 34);
    add('cottage', 10320, 142, 84, { lit: true, variant: 0 });
    add('well', 10540, 36, 38);
    add('lamp_post', 9680, 10, 68, { lit: true });
    add('signpost', 13050, 34, 52, { label: '注意炮火 ⚠' });
    add('signpost', 18650, 34, 52, { label: '前方无人区' });
  }

  public createDefaultFrontlineNodes(): FrontlineNode[] {
    let nid = 1;
    return [
      {
        id: nid++,
        name: '军械整备棚',
        kind: 'gear_rack',
        faction: 'allies',
        x: MAP_ZONES.gearRackX,
        y: this.getTerrainY(MAP_ZONES.gearRackX),
        ammo: 999,
        maxAmmo: 999,
        supplies: 999,
        maxSupplies: 999,
        hp: 1000,
        maxHp: 1000,
        operatorId: null,
        cooldown: 0,
      },
      {
        id: nid++,
        name: '基地油料站',
        kind: 'fuel_depot',
        faction: 'allies',
        x: MAP_ZONES.fuelDepotX,
        y: this.getTerrainY(MAP_ZONES.fuelDepotX),
        ammo: 0,
        maxAmmo: 0,
        supplies: 999,
        maxSupplies: 999,
        hp: 1000,
        maxHp: 1000,
        operatorId: null,
        cooldown: 0,
      },
      {
        id: nid++,
        name: '野战炮弹库',
        kind: 'ammo_dump',
        faction: 'allies',
        x: MAP_ZONES.ammoBunkerX,
        y: this.getTerrainY(MAP_ZONES.ammoBunkerX),
        ammo: 999,
        maxAmmo: 999,
        supplies: 999,
        maxSupplies: 999,
        hp: 1000,
        maxHp: 1000,
        operatorId: null,
        cooldown: 0,
      },
      {
        id: nid++,
        name: '基地救护站',
        kind: 'aid_station',
        faction: 'allies',
        x: MAP_ZONES.baseAidX,
        y: this.getTerrainY(MAP_ZONES.baseAidX),
        ammo: 0,
        maxAmmo: 0,
        supplies: 999,
        maxSupplies: 999,
        hp: 900,
        maxHp: 900,
        operatorId: null,
        cooldown: 0,
      },
      {
        id: nid++,
        name: '废墟中继补给点',
        kind: 'ammo_dump',
        faction: 'allies',
        x: 16120,
        y: this.getTerrainY(16120),
        ammo: 180,
        maxAmmo: 300,
        supplies: 120,
        maxSupplies: 200,
        hp: 650,
        maxHp: 650,
        operatorId: null,
        cooldown: 0,
      },
      {
        id: nid++,
        name: '前线野战救护所',
        kind: 'aid_station',
        faction: 'allies',
        x: MAP_ZONES.forwardAidX,
        y: this.getTerrainY(MAP_ZONES.forwardAidX),
        ammo: 0,
        maxAmmo: 0,
        supplies: 85,
        maxSupplies: 150,
        hp: 550,
        maxHp: 550,
        operatorId: null,
        cooldown: 0,
      },
      {
        id: nid++,
        name: '前沿机枪掩体',
        kind: 'mg_nest',
        faction: 'allies',
        x: MAP_ZONES.forwardMgX,
        y: this.getTerrainY(MAP_ZONES.forwardMgX),
        ammo: 105,
        maxAmmo: 220,
        supplies: 60,
        maxSupplies: 150,
        hp: 520,
        maxHp: 520,
        operatorId: null,
        cooldown: 0,
      },
      {
        id: nid++,
        name: '突击弹药补给点',
        kind: 'ammo_dump',
        faction: 'allies',
        x: MAP_ZONES.forwardAmmoX,
        y: this.getTerrainY(MAP_ZONES.forwardAmmoX),
        ammo: 75,
        maxAmmo: 240,
        supplies: 45,
        maxSupplies: 160,
        hp: 500,
        maxHp: 500,
        operatorId: null,
        cooldown: 0,
      },
      {
        id: nid++,
        name: '敌军前沿碉堡',
        kind: 'mg_nest',
        faction: 'enemies',
        x: MAP_ZONES.enemyFortX,
        y: this.getTerrainY(MAP_ZONES.enemyFortX),
        ammo: 240,
        maxAmmo: 240,
        supplies: 120,
        maxSupplies: 120,
        hp: 520,
        maxHp: 520,
        operatorId: null,
        cooldown: 0,
      },
      {
        id: nid++,
        name: '敌军迫击炮阵地',
        kind: 'mortar_pit',
        faction: 'enemies',
        x: MAP_ZONES.enemyMortarX,
        y: this.getTerrainY(MAP_ZONES.enemyMortarX),
        ammo: 220,
        maxAmmo: 220,
        supplies: 100,
        maxSupplies: 100,
        hp: 460,
        maxHp: 460,
        operatorId: null,
        cooldown: 0,
      },
      {
        id: nid++,
        name: '敌军军火枢纽',
        kind: 'ammo_dump',
        faction: 'enemies',
        x: MAP_ZONES.enemyAmmoX,
        y: this.getTerrainY(MAP_ZONES.enemyAmmoX),
        ammo: 400,
        maxAmmo: 400,
        supplies: 200,
        maxSupplies: 200,
        hp: 650,
        maxHp: 650,
        operatorId: null,
        cooldown: 0,
      },
      {
        id: nid++,
        name: '敌军总指挥部',
        kind: 'enemy_hq',
        faction: 'enemies',
        x: MAP_ZONES.enemyHqX,
        y: this.getTerrainY(MAP_ZONES.enemyHqX),
        ammo: 0,
        maxAmmo: 0,
        supplies: 0,
        maxSupplies: 0,
        hp: 1600,
        maxHp: 1600,
        operatorId: null,
        cooldown: 0,
      },
    ];
  }

  public flattenRange(x1: number, x2: number, targetY: number): void {
    const i1 = clamp(Math.floor(x1 / TERRAIN_STEP), 0, this.sampleCount - 1);
    const i2 = clamp(Math.ceil(x2 / TERRAIN_STEP), 0, this.sampleCount - 1);
    for (let i = i1; i <= i2; i++) {
      this.heights[i] = lerp(this.heights[i], targetY, 0.85);
    }
  }

  /**
   * Carves a shell crater into the terrain and throws up a raised earthen rim.
   * Positive depth increases Y (pushes earth down).
   */
  public carveCrater(centerX: number, radius: number, depth: number, scorchEarth = true): void {
    if (!Number.isFinite(centerX) || !Number.isFinite(radius) || !Number.isFinite(depth) || radius <= 0) return;
    const outerRadius = radius * 1.38;
    const iMin = clamp(Math.floor((centerX - outerRadius) / TERRAIN_STEP), 1, this.sampleCount - 2);
    const iMax = clamp(Math.ceil((centerX + outerRadius) / TERRAIN_STEP), 1, this.sampleCount - 2);

    for (let i = iMin; i <= iMax; i++) {
      const x = i * TERRAIN_STEP;
      const dx = Math.abs(x - centerX);
      if (dx < radius) {
        const u = dx / radius;
        // Parabolic bowl with crisp upper lip
        const bowl = (1 - u * u) * depth;
        this.heights[i] += bowl;
        if (scorchEarth) {
          this.scorch[i] = Math.min(1, this.scorch[i] + (1 - u) * 0.72);
        }
      } else if (dx < outerRadius) {
        const u = (dx - radius) / (outerRadius - radius);
        const rim = Math.sin(u * Math.PI) * depth * 0.24;
        this.heights[i] -= rim;
        if (scorchEarth) {
          this.scorch[i] = Math.min(1, this.scorch[i] + 0.18 * (1 - u));
        }
      }
      this.heights[i] = clamp(this.heights[i], 230, BASE_GROUND_Y + 185);
    }
    this.updateDerivedRange(iMin, iMax);
    this.settlePropsInRange(centerX - outerRadius - 24, centerX + outerRadius + 24);
  }

  /**
   * Keeps sandbags, wrecks, barbed wire, tank traps, and landmarks grounded whenever soil beneath is blasted/dug away.
   */
  public settlePropsInRange(x1: number, x2: number): void {
    for (const obs of this.obstacles) {
      if (obs.x >= x1 && obs.x <= x2) {
        obs.y = this.getTerrainY(obs.x);
      }
    }
    for (const lm of this.landmarks) {
      if (lm.x >= x1 && lm.x <= x2) {
        lm.y = this.getTerrainY(lm.x);
      }
    }
  }

  /**
   * Excavates a steep-walled trench and builds a protective firing berm on the facing side.
   */
  public carveTrenchStructure(
    centerX: number,
    dirFacing: 1 | -1,
    width: number,
    depth: number,
    addBunkerRoof: boolean
  ): void {
    if (!Number.isFinite(centerX) || !Number.isFinite(width) || !Number.isFinite(depth) || width <= 0) return;
    const halfW = width * 0.5;
    const bermCenter = centerX + dirFacing * (halfW + 24);
    const iMin = clamp(Math.floor((centerX - halfW - 44) / TERRAIN_STEP), 1, this.sampleCount - 2);
    const iMax = clamp(Math.ceil((centerX + halfW + 44) / TERRAIN_STEP), 1, this.sampleCount - 2);

    const baseLevel = this.getTerrainY(centerX);
    for (let i = iMin; i <= iMax; i++) {
      const x = i * TERRAIN_STEP;
      const dx = Math.abs(x - centerX);
      if (dx <= halfW) {
        const edge = clamp((halfW - dx) / 14, 0, 1);
        this.heights[i] = Math.max(this.heights[i], baseLevel + edge * depth);
      }
      const bd = Math.abs(x - bermCenter);
      if (bd < 28) {
        const t = 1 - bd / 28;
        this.heights[i] -= Math.sin(t * Math.PI * 0.5) * 16;
      }
      this.heights[i] = clamp(this.heights[i], 230, BASE_GROUND_Y + 185);
    }
    this.updateDerivedRange(iMin, iMax);

    if (addBunkerRoof) {
      this.platforms.push({
        id: this.nextId++,
        x1: centerX - halfW * 0.55,
        x2: centerX + halfW * 0.15,
        y: baseLevel - 6,
        thickness: 10,
        kind: 'bunker_roof',
        oneWay: true,
        destructible: true,
        hp: 450,
      });
    }
  }

  /**
   * Player/AI active shovel digging: lowers soil at digX and builds a protective berm toward facing.
   */
  public digTrench(digX: number, facing: 1 | -1, radius = 32, depthDelta = 11): boolean {
    if (!Number.isFinite(digX) || !Number.isFinite(radius) || !Number.isFinite(depthDelta) || radius <= 0) return false;
    const iMin = clamp(Math.floor((digX - radius) / TERRAIN_STEP), 2, this.sampleCount - 3);
    const iMax = clamp(Math.ceil((digX + radius) / TERRAIN_STEP), 2, this.sampleCount - 3);
    const currentY = this.getTerrainY(digX);
    if (currentY > BASE_GROUND_Y + 128) return false;

    let excavated = 0;
    for (let i = iMin; i <= iMax; i++) {
      const x = i * TERRAIN_STEP;
      const u = Math.abs(x - digX) / radius;
      if (u < 1) {
        const amt = (1 - u * u) * depthDelta;
        this.heights[i] = clamp(this.heights[i] + amt, 230, BASE_GROUND_Y + 145);
        this.mudDepth[i] = Math.min(1, this.mudDepth[i] + 0.15);
        excavated += amt;
      }
    }

    // Pile excavated dirt onto enemy-facing side to form parapet/berm
    if (excavated > 0) {
      const bermX = digX + facing * (radius + 16);
      const bMin = clamp(Math.floor((bermX - 20) / TERRAIN_STEP), 2, this.sampleCount - 3);
      const bMax = clamp(Math.ceil((bermX + 20) / TERRAIN_STEP), 2, this.sampleCount - 3);
      for (let i = bMin; i <= bMax; i++) {
        const x = i * TERRAIN_STEP;
        const u = Math.abs(x - bermX) / 20;
        if (u < 1) {
          this.heights[i] = clamp(this.heights[i] - (1 - u * u) * (depthDelta * 0.48), 230, BASE_GROUND_Y + 145);
        }
      }
      this.updateDerivedRange(Math.min(iMin, bMin), Math.max(iMax, bMax));
      this.settlePropsInRange(digX - radius - 20, digX + radius + 54);
    }

    return excavated > 0;
  }

  public getTerrainY(x: number): number {
    const cx = clamp(x, 0, WORLD_WIDTH);
    const fx = cx / TERRAIN_STEP;
    const i0 = Math.floor(fx);
    const i1 = Math.min(i0 + 1, this.sampleCount - 1);
    const t = fx - i0;
    return lerp(this.heights[i0], this.heights[i1], t);
  }

  public getTerrainSlope(x: number, span = 12): number {
    const yL = this.getTerrainY(x - span);
    const yR = this.getTerrainY(x + span);
    return (yR - yL) / (span * 2);
  }

  public getTerrainNormal(x: number): { x: number; y: number } {
    const slope = this.getTerrainSlope(x, 10);
    const len = Math.hypot(slope, 1);
    return { x: -slope / len, y: -1 / len };
  }

  /**
   * Returns highest walkable surface Y at x that is at or below footY (within snap tolerance),
   * considering both terrain ground and platforms (bridges, floors, bunker roofs).
   */
  public findSupportSurface(
    x: number,
    footY: number,
    dropThrough: boolean,
    snapUpTolerance = 14
  ): { y: number; platformId: number | null } {
    const groundY = this.getTerrainY(x);
    let bestY = groundY;
    let bestPlat: number | null = null;

    for (const p of this.platforms) {
      if (x < p.x1 || x > p.x2) continue;
      if (p.oneWay && dropThrough) continue;
      // Can stand on platform if feet are above or slightly inside snap tolerance
      if (footY <= p.y + snapUpTolerance && p.y < bestY) {
        bestY = p.y;
        bestPlat = p.id;
      }
    }
    return { y: bestY, platformId: bestPlat };
  }

  /**
   * Returns road/ground support Y strictly for heavy ground vehicles (IFVs & Tanks).
   * Explicitly ignores building floors (`ruin_floor`) and bunker roofs (`bunker_roof`)
   * so vehicles drive cleanly across terrain and bridges without climbing buildings!
   */
  public findVehicleSupportY(x: number, refY: number): number {
    const groundY = this.getTerrainY(x);
    let bestY = groundY;
    for (const p of this.platforms) {
      if (p.kind !== 'bridge') continue;
      if (x < p.x1 || x > p.x2) continue;
      if (refY <= p.y + 48 && p.y < bestY) {
        bestY = p.y;
      }
    }
    return bestY;
  }

  /**
   * Checks whether position x sits inside a depressed crater or trench compared to surroundings.
   */
  public getCoverDepth(x: number): number {
    const idx = clamp(Math.round(x / TERRAIN_STEP), 0, this.sampleCount - 1);
    return this.coverDepthCache[idx];
  }

  public getCoverDepthAtIndex(i: number): number {
    return this.coverDepthCache[clamp(i, 0, this.sampleCount - 1)];
  }

  public getSlopeAtIndex(i: number): number {
    return this.slopeCache[clamp(i, 0, this.sampleCount - 1)];
  }

  public addBloodDecal(x: number, radius: number): void {
    const cappedRadius = clamp(radius, 2.5, 11);
    for (let i = Math.max(0, this.bloodDecals.length - 16); i < this.bloodDecals.length; i++) {
      const d = this.bloodDecals[i];
      if (Math.abs(d.x - x) < 24) {
        d.radius = Math.min(13, Math.max(d.radius, cappedRadius) + 0.6);
        d.alpha = Math.min(0.45, d.alpha + 0.08);
        return;
      }
    }
    this.bloodDecals.push({
      x,
      y: this.getTerrainY(x),
      radius: cappedRadius,
      alpha: 0.36,
    });
    if (this.bloodDecals.length > 110) {
      this.bloodDecals.shift();
    }
  }

  public fadeBloodDecals(dt: number): void {
    for (const d of this.bloodDecals) {
      d.alpha -= dt * 0.011;
    }
    if (this.bloodDecals.length > 0 && this.bloodDecals[0].alpha <= 0.04) {
      this.bloodDecals = this.bloodDecals.filter((d) => d.alpha > 0.04);
    }
  }

  /**
   * Raycast segment against terrain ground. Returns hit point & t in [0,1] if underground.
   */
  public raycastTerrain(x1: number, y1: number, x2: number, y2: number): { x: number; y: number; t: number } | null {
    const distPx = Math.hypot(x2 - x1, y2 - y1);
    const steps = Math.max(2, Math.ceil(distPx / 6));
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const sx = lerp(x1, x2, t);
      const sy = lerp(y1, y2, t);
      const gy = this.getTerrainY(sx);
      if (sy >= gy) {
        // Refine slightly
        const prevT = (s - 1) / steps;
        const px = lerp(x1, x2, prevT);
        const py = lerp(y1, y2, prevT);
        const pgy = this.getTerrainY(px);
        const denom = (sy - gy) - (py - pgy);
        const frac = Math.abs(denom) > 1e-4 ? clamp((pgy - py) / denom, 0, 1) : 0.5;
        const finalT = lerp(prevT, t, frac);
        const hx = lerp(x1, x2, finalT);
        return { x: hx, y: this.getTerrainY(hx), t: finalT };
      }
    }
    return null;
  }
}
