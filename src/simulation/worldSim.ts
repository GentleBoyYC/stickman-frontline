import { MAP_ZONES, WEAPON_SPECS, WORLD_WIDTH } from '../core/constants';
import { clamp, compactInPlace } from '../core/math';
import { perfProbe } from '../core/perfProbe';
import { SpatialGrid1D } from '../core/spatialGrid';
import {
  DEFAULT_SETTINGS,
  type GameMode,
  type GameSettings,
} from '../core/settings';
import {
  loadCampaignProgress,
  markCampaignCleared,
} from '../core/campaignProgress';
import {
  CHECKPOINT_MILESTONES,
  clearCheckpoint,
  saveCheckpoint,
  type CampaignCheckpoint,
} from '../core/checkpoint';
import {
  PREGENERATED_MEMORIAL_ROSTER,
  createShuffledRosterOrder,
  type MemorialEntry,
} from '../core/memorialRoster';
import {
  QINGYUAN_SQUAD_NAMES,
  RED_IRON_SOLDIER_NAMES,
  recordFallenOnWall,
} from '../core/memorialWall';
import {
  initDefenseBattlefield,
  plantDefenseMine,
  stepDefenseMode,
} from './defenseMode';
import type {
  ActiveCommandOrder,
  ActiveNote,
  ArtilleryStrike,
  BattlefieldMine,
  CampaignRoleMode,
  DefenseState,
  DemolitionCharge,
  Drone,
  Faction,
  FrontlineNode,
  Grenade,
  HitPopup,
  IlluminationFlare,
  LootPickup,
  MapTheme,
  MudFootprint,
  Particle,
  PlayerInputState,
  PlayerNation,
  Projectile,
  RagdollBody,
  Soldier,
  SoldierRole,
  SupplyCrate,
  Vehicle,
  WarEvent,
} from '../core/types';
import type { BattlefieldAudio } from '../audio/soundEngine';
import { BattlefieldTerrain } from '../world/terrain';
import { createDrone, stepDrones } from '../entities/drones';
import {
  startExitingVehicle,
  stepSoldierBoarding,
  updateBoardingSkeleton,
} from '../entities/boarding';
import { createSupplyCrate, stepGrenades, stepSupplyCrates } from '../entities/interactables';
import { stepRagdoll } from '../entities/ragdoll';
import { buildLoadoutForRole, createSoldier, completeFirstAid, stepSoldierSimulation } from '../entities/soldier';
import { updateSoldierSkeleton } from '../entities/skeleton';
import { createIFV, createTank, stepVehicle } from '../entities/vehicles';
import { applyDamageToSoldier } from '../entities/weapons';
import { computeSoldierAI, saySoldierLine, type AIDecision } from './ai';
import { WITNESS_LOSS_LINES } from './dialogueBank';
import { sharedDialogueRouter } from './dialogueRouter';
import { WarDirector } from './director';
import { evaluatePlayerInteractions as resolvePlayerInteractions } from './playerInteractions';
import {
  acceptSurrender as resolveAcceptSurrender,
  callSupportFlare as resolveCallSupportFlare,
  plantDemolitionCharge as resolvePlantDemolitionCharge,
  plantHqCharge as resolvePlantHqCharge,
  repairVehicleStep as resolveRepairVehicleStep,
  stepArtillery as resolveStepArtillery,
  stepDemolitionCharges as resolveStepDemolitionCharges,
  stepEnemyHqDemolition as resolveStepEnemyHqDemolition,
  stepMines as resolveStepMines,
  stepSpottersAndLullAmbience as resolveStepSpottersAndLullAmbience,
} from './tacticalSystems';
import {
  TUTORIAL_STEPS,
  buildTrainingRangeScene,
  buildTutorialScene,
  createDefaultTutorialFlags,
  evaluateTutorialStep,
  type RangeTargetSlot,
  type TutorialFlags,
  type TutorialStepDef,
} from './modeSetup';
import {
  spawnBloodParticles as emitBloodParticles,
  spawnBrassCasing as emitBrassCasing,
  spawnDirtParticles as emitDirtParticles,
  spawnMuzzleParticles as emitMuzzleParticles,
  spawnSparkParticles as emitSparkParticles,
  stepParticlesList,
} from './particleFx';
import {
  applySoldierActions as resolveSoldierActions,
  findCrosshairTargetedDeserter as resolveCrosshairDeserter,
  performMeleeStrike as resolveMeleeStrike,
  stepProjectiles as resolveStepProjectiles,
  triggerExplosion as resolveTriggerExplosion,
} from './combatResolver';
import { stepFrontlineNodes as resolveStepFrontlineNodes } from './frontlineNodes';

export { TUTORIAL_STEPS, type TutorialStepDef };
export interface ContextPrompt {
  key: string;
  label: string;
  worldX: number;
  worldY: number;
}


export class WorldSimulation {
  public terrain: BattlefieldTerrain;
  public soldiers: Soldier[] = [];
  public vehicles: Vehicle[] = [];
  public soldierById = new Map<number, Soldier>();
  public vehicleById = new Map<number, Vehicle>();
  private ragdollBodiesBuf: RagdollBody[] = [];
  private ragdollPartsBuf: RagdollBody[] = [];
  public soldierGrid = new SpatialGrid1D(WORLD_WIDTH + 2000, 256);
  private reusedAiDecision: AIDecision = {
    intent: { moveX: 0, sprint: false, jumpPressed: false, dropDown: false },
    firePressed: false,
    fireHeld: false,
    throwFrag: false,
    throwSmoke: false,
    digTrench: false,
    healSelf: false,
    healTargetId: null,
    boardVehicleId: null,
    exitVehicle: false,
    issuedOrder: undefined,
    executionTargetId: null,
    acceptedSurrenderId: null,
  };
  public drones: Drone[] = [];
  public flares: IlluminationFlare[] = [];
  public crates: SupplyCrate[] = [];
  public nodes: FrontlineNode[] = [];
  public projectiles: Projectile[] = [];
  public grenades: Grenade[] = [];
  public ragdolls: RagdollBody[] = [];
  public particles: Particle[] = [];
  public hitPopups: HitPopup[] = [];
  public artilleryStrikes: ArtilleryStrike[] = [];
  public events: WarEvent[] = [];
  public alliedOrder: ActiveCommandOrder | null = null;
  public enemyOrder: ActiveCommandOrder | null = null;
  public director: WarDirector;
  public audio: BattlefieldAudio;
  public mode: GameMode = 'campaign';
  public settings: GameSettings = { ...DEFAULT_SETTINGS };
  public rangeTargetVehKind: 'tank' | 'ifv' = 'tank';
  private rangeTargets: RangeTargetSlot[] = [];
  private rangeTargetVehRespawn = 0;
  private rangeTargetVehId: number | null = null;
  public tutorialStep = 0;
  public tutorialCompleted = false;
  public tutorialFlags: TutorialFlags = createDefaultTutorialFlags();
  private tutorialDummyId: number | null = null;
  private tutorialDummyRespawn = 0;

  public time = 0;
  public cameraX = 800;
  public cameraY = 380;
  public cameraZoom = 1;
  public targetZoom = 1;
  public zoomHintTimer = 0;
  public screenShake = 0;
  public flashAlpha = 0;
  public playerId: number;
  public playerDeathTimer = 0;
  public takeoverCamTimer = 0;
  public activeMemorial: MemorialEntry | null = null;
  public activeDeathReason = '';
  public memorialShown = false;
  private memorialDeck: number[] = [];
  private memorialCursor = 0;
  public victory = false;
  public victoryTimer = 0;
  public defeat = false;
  public defeatTimer = 0;
  public campaignRoleMode: CampaignRoleMode = 'offense';
  public mapTheme: MapTheme = 'rain';
  public defenseState: DefenseState | null = null;
  public elapsedTime = 0;
  public enemyHqDestroyed = false;
  public playerSacrificedAtVictory = false;
  public hqChargeActive = false;
  public hqChargeTimer = 0;
  public hqChargeBeepTimer = 0;
  public hqChainBlasts: Array<{ timer: number; x: number; y: number; radius: number }> = [];
  private hqAlerted60 = false;
  public hqSmallArmsHintCooldown = 0;
  private readonly seed: number;
  public warKillsAllies = 0;
  public warKillsEnemies = 0;
  public tasksCompleted = 0;
  public activePrompt: ContextPrompt | null = null;
  public ambientFlash = 0;
  private distantFlashTimer = 2.4;
  private flareTimer = 9.0;
  public nextMgProjId = 800000;
  public enemyVehiclesDestroyed = 0;
  public fallenPlayerNames: Array<{ name: string; birthDate: string; deathDate: string }> = [];
  public mudSplats: Array<{ xNorm: number; yNorm: number; r: number; life: number; maxLife: number }> = [];
  public shockwaves: Array<{ x: number; y: number; r: number; maxR: number; life: number; maxLife: number }> = [];
  public lightFlashes: Array<{ x: number; y: number; r: number; color: string; life: number; maxLife: number }> = [];
  public blastEffects: Array<{ x: number; y: number; radius: number; age: number; duration: number; seed: number; airburst: boolean; groundY: number }> = [];
  public reconPlane: { x: number; y: number; vx: number; dropDone: boolean; seed: number } | null = null;
  private reconPlaneTimer = 52;
  public scheduledSounds: Array<{ timer: number; kind: 'bolt' | 'bolt_heavy' | 'explosion'; x: number; radius?: number }> = [];
  public playerStamina = 1;
  private breathCooldown = 0;
  public mgHeat = new Map<number, number>();
  public mgCaptureTimer = new Map<number, number>();
  public mgBeltFired = new Map<number, number>();
  public mgReloadTimer = new Map<number, number>();
  public mines: BattlefieldMine[] = [];
  public pickups: LootPickup[] = [];
  public footprints: MudFootprint[] = [];
  public demolitionCharges: DemolitionCharge[] = [];
  public activeNote: ActiveNote | null = null;
  public lettersCollected = 0;
  public leafletsRead = 0;
  public squadTotalCount = 0;
  public playerNation: PlayerNation = 'qingyuan';
  public selectedPlayerRole: SoldierRole = 'assault';
  public roleMenuRequest = false;
  public justUnlockedRedIron = false;
  public radioBulletinTimer = 40;
  public harmonicaTimer = 64;
  public spotterSpawnTimer = 58;
  private nameCursorAllies = 0;
  private nameCursorEnemies = 0;
  public supportCooldown = 0;
  public aiSupportCooldown = 78;
  public supportBarrageQueue: Array<{ timer: number; x: number; faction: Faction }> = [];
  private villageGiftsGiven = new Set<number>();
  public nextMiscId = 1;
  public convoyDeparted = false;
  private convoyPrepElapsed = 0;
  private convoyAfterGearTimer = 0;
  private reachedCheckpoints = new Set<string>();
  private simFrameCount = 0;
  private aiDecisionCache = new Map<number, AIDecision>();

  constructor(audio: BattlefieldAudio, seed = 1944) {
    this.audio = audio;
    this.seed = seed;
    this.terrain = new BattlefieldTerrain(seed);
    this.director = new WarDirector();
    this.playerId = -1;
    this.initBattlefield();
  }

  public drawNextMemorial(): MemorialEntry {
    if (this.memorialDeck.length !== PREGENERATED_MEMORIAL_ROSTER.length || this.memorialCursor >= this.memorialDeck.length) {
      this.memorialDeck = createShuffledRosterOrder(PREGENERATED_MEMORIAL_ROSTER.length);
      this.memorialCursor = 0;
    }
    const idx = this.memorialDeck[this.memorialCursor++];
    return PREGENERATED_MEMORIAL_ROSTER[idx];
  }

  public getEnemyHq(): FrontlineNode | undefined {
    return this.nodes.find((n) => n.kind === 'enemy_hq');
  }

  public applySettings(settings: GameSettings): void {
    this.settings = { ...settings };
    this.audio.setVolume(settings.volume);
    this.audio.setMuted(settings.muted);
    this.audio.setMarchingMusicEnabled(settings.marchingMusic);
  }

  public startMode(
    mode: GameMode,
    nation: PlayerNation = 'qingyuan',
    roleMode: CampaignRoleMode = 'offense',
    mapTheme: MapTheme = 'rain'
  ): void {
    this.mode = mode;
    this.playerNation = mode === 'campaign' ? nation : 'qingyuan';
    this.campaignRoleMode = mode === 'campaign' ? roleMode : 'offense';
    this.mapTheme = mapTheme;
    this.audio.setMapTheme(this.mapTheme);
    this.resetBattlefield();
    this.onGameStarted();
  }

  public startFromCheckpoint(cp: CampaignCheckpoint): void {
    this.mode = 'campaign';
    this.playerNation = cp.playerNation === 'rediron' ? 'rediron' : 'qingyuan';
    this.mapTheme = cp.mapTheme === 'winter' ? 'winter' : 'rain';
    this.audio.setMapTheme(this.mapTheme);
    this.resetBattlefield();
    this.elapsedTime = cp.elapsedTime;
    this.warKillsAllies = cp.warKillsAllies;
    this.warKillsEnemies = cp.warKillsEnemies;
    this.enemyVehiclesDestroyed = cp.enemyVehiclesDestroyed;
    this.tasksCompleted = cp.tasksCompleted;
    this.fallenPlayerNames = [...cp.fallenPlayerNames];
    this.director.frontlineX = Math.max(cp.frontlineX, cp.playerX + 1200);
    this.convoyDeparted = true;
    for (const m of CHECKPOINT_MILESTONES) {
      if (m.x <= cp.playerX + 80) this.reachedCheckpoints.add(m.id);
    }

    const player = this.getPlayer();
    if (player) {
      player.x = cp.playerX;
      player.y = this.terrain.getTerrainY(cp.playerX);
      player.visualY = player.y;
      player.leftFootWorld = { x: player.x - 5, y: player.y };
      player.rightFootWorld = { x: player.x + 5, y: player.y };
      player.gearChecked = true;
      player.limbs.helmetOn = true;
      this.applyPlayerRoleLoadout(this.selectedPlayerRole, false);
      this.cameraX = player.x + 150;
      this.cameraY = player.y - 110;
    }

    const ifv = this.vehicles.find((v) => v.faction === 'allies' && v.kind === 'ifv' && !v.destroyed);
    if (ifv && cp.playerX > MAP_ZONES.baseEnd) {
      ifv.x = clamp(cp.playerX - 180, MAP_ZONES.baseEnd + 80, 38000);
      ifv.y = this.terrain.getTerrainY(ifv.x) - 14;
      ifv.fuel = ifv.maxFuel;
      ifv.turretAmmo = ifv.maxTurretAmmo;
    }

    // Bring squad 1 forward alongside player
    for (const ally of this.soldiers) {
      if (ally.faction === 'allies' && !ally.isPlayer && ally.squadId === 1) {
        ally.x = clamp(cp.playerX + (ally.id % 4 - 1.5) * 48, 800, 38000);
        ally.y = this.terrain.getTerrainY(ally.x);
        ally.visualY = ally.y;
        ally.leftFootWorld = { x: ally.x - 5, y: ally.y };
        ally.rightFootWorld = { x: ally.x + 5, y: ally.y };
      }
    }

    this.events.unshift({
      id: Date.now() % 100000,
      title: `已从检查点继续：${cp.sectorName}`,
      kind: 'supply_critical',
      x: cp.playerX,
      timer: 6.5,
      duration: 6.5,
    });
  }

  public refillRangePlayer(): void {
    const player = this.getPlayer();
    if (!player) return;
    this.refillSoldierAmmo(player);
    player.bandages = 5;
    player.fragGrenades = 5;
    player.smokeGrenades = 5;
    player.hp = player.maxHp;
    player.blood = 100;
    player.bleedRate = 0;
    player.limbs.leftArmInjured = false;
    player.limbs.rightArmInjured = false;
    player.limbs.leftLegInjured = false;
    player.limbs.rightLegInjured = false;
    for (const v of this.vehicles) {
      if (v.faction === 'allies' && !v.destroyed) {
        v.fuel = v.maxFuel;
        v.turretAmmo = v.maxTurretAmmo;
        v.hp = v.maxHp;
        v.immobilized = false;
      }
    }
    this.audio.playGearCheck(player.x);
  }

  public toggleRangeTargetVehicle(): void {
    this.rangeTargetVehKind = this.rangeTargetVehKind === 'tank' ? 'ifv' : 'tank';
    if (this.mode !== 'training_range') return;
    if (this.rangeTargetVehId !== null) {
      this.vehicles = this.vehicles.filter((v) => v.id !== this.rangeTargetVehId);
    }
    this.spawnRangeTargetVehicle();
  }

  public skipTutorial(): void {
    if (this.mode === 'tutorial') {
      this.tutorialCompleted = true;
      this.tutorialStep = TUTORIAL_STEPS.length;
    }
  }

  private stepTrainingRange(dt: number): void {
    // 1. Respawn fallen live human targets cleanly across all lanes
    for (const slot of this.rangeTargets) {
      const existing = slot.soldierId !== null ? this.soldiers.find((s) => s.id === slot.soldierId && s.alive) : undefined;
      if (!existing) {
        slot.respawnTimer += dt;
        if (slot.respawnTimer >= 3.2) {
          slot.respawnTimer = 0;
          const fresh = this.spawnSoldier('enemies', slot.role, slot.x, undefined, false, 199);
          fresh.stance = slot.stance;
          fresh.facing = -1;
          fresh.aimAngle = Math.PI;
          slot.soldierId = fresh.id;
        }
      } else {
        slot.respawnTimer = 0;
        existing.stance = existing.downed ? 'downed' : slot.stance;
        existing.facing = -1;
        existing.aimAngle = Math.PI;
      }
    }

    // 2. Respawn enemy armored target vehicle if destroyed
    const tVeh = this.rangeTargetVehId !== null ? this.vehicles.find((v) => v.id === this.rangeTargetVehId) : undefined;
    if (!tVeh || tVeh.destroyed) {
      this.rangeTargetVehRespawn += dt;
      if (this.rangeTargetVehRespawn >= 5.5) {
        if (tVeh) this.vehicles = this.vehicles.filter((v) => v.id !== tVeh.id);
        this.spawnRangeTargetVehicle();
      }
    } else {
      this.rangeTargetVehRespawn = 0;
    }

    // 3. Ensure player's allied test IFV & Tank respawn if blown up during weapon tests
    const hasIfv = this.vehicles.some((v) => v.faction === 'allies' && v.kind === 'ifv' && !v.destroyed);
    const hasTank = this.vehicles.some((v) => v.faction === 'allies' && v.kind === 'tank' && !v.destroyed);
    if (!hasIfv) {
      const v = createIFV('allies', 1280, this.terrain, '试验-IFV', 1280);
      v.fuel = 100;
      v.turretAmmo = v.maxTurretAmmo;
      this.vehicles.push(v);
    }
    if (!hasTank) {
      const v = createTank('allies', 1680, this.terrain, '试验-TANK', 1680);
      v.fuel = 100;
      v.turretAmmo = v.maxTurretAmmo;
      this.vehicles.push(v);
    }
  }

  private stepTutorial(player: Soldier | undefined, input: PlayerInputState, dt: number): void {
    const dummy = this.tutorialDummyId !== null ? this.soldiers.find((s) => s.id === this.tutorialDummyId && s.alive) : undefined;
    if (!dummy) {
      if (this.tutorialDummyId !== null) this.tutorialFlags.shotTarget = true;
      this.tutorialDummyRespawn += dt;
      if (this.tutorialDummyRespawn >= 2.8) {
        this.tutorialDummyRespawn = 0;
        const fresh = this.spawnSoldier('enemies', 'rifleman', 1120, undefined, false, 199);
        fresh.facing = -1;
        fresh.aimAngle = Math.PI;
        this.tutorialDummyId = fresh.id;
      }
    } else {
      this.tutorialDummyRespawn = 0;
    }

    const res = evaluateTutorialStep(
      this.soldiers,
      player,
      input,
      this.tutorialFlags,
      this.tutorialStep,
      this.tutorialCompleted,
      (_next, finished, px) => {
        this.audio.playActionConfirm(px);
        if (finished) this.audio.playVictoryChord();
      }
    );
    this.tutorialStep = res.nextStep;
    this.tutorialCompleted = res.finished;
  }
  private spawnRangeTargetVehicle(): void {
    const tx = 3760;
    const veh =
      this.rangeTargetVehKind === 'tank'
        ? createTank('enemies', tx, this.terrain, '靶车-T', tx)
        : createIFV('enemies', tx, this.terrain, '靶车-I', tx);
    veh.turretAmmo = 0;
    this.vehicles.push(veh);
    this.rangeTargetVehId = veh.id;
    this.rangeTargetVehRespawn = 0;
  }
  public resetBattlefield(): void {
    this.terrain = new BattlefieldTerrain(this.seed);
    this.director = new WarDirector();
    this.time = 0;
    this.elapsedTime = 0;
    this.cameraZoom = 1;
    this.targetZoom = 1;
    this.zoomHintTimer = 0;
    this.screenShake = 0;
    this.flashAlpha = 0;
    this.ambientFlash = 0;
    this.playerDeathTimer = 0;
    this.activeMemorial = null;
    this.activeDeathReason = '';
    this.memorialShown = false;
    this.victory = false;
    this.victoryTimer = 0;
    this.defeat = false;
    this.defeatTimer = 0;
    this.defenseState = null;
    this.enemyHqDestroyed = false;
    this.playerSacrificedAtVictory = false;
    this.hqChargeActive = false;
    this.hqChargeTimer = 0;
    this.hqChargeBeepTimer = 0;
    this.hqChainBlasts = [];
    this.hqAlerted60 = false;
    this.simFrameCount = 0;
    this.aiDecisionCache.clear();
    this.hqSmallArmsHintCooldown = 0;
    this.warKillsAllies = 0;
    this.warKillsEnemies = 0;
    this.tasksCompleted = 0;
    this.activePrompt = null;
    this.mgHeat.clear();
    this.mgCaptureTimer.clear();
    this.mgBeltFired.clear();
    this.mgReloadTimer.clear();
    this.mines = [];
    this.pickups = [];
    this.footprints = [];
    this.demolitionCharges = [];
    this.activeNote = null;
    this.lettersCollected = 0;
    this.leafletsRead = 0;
    this.squadTotalCount = 0;
    this.roleMenuRequest = false;
    this.justUnlockedRedIron = false;
    this.radioBulletinTimer = 40;
    this.harmonicaTimer = 64;
    this.spotterSpawnTimer = 58;
    this.nameCursorAllies = 0;
    this.nameCursorEnemies = 0;
    this.supportCooldown = 0;
    this.aiSupportCooldown = 78;
    this.supportBarrageQueue = [];
    this.villageGiftsGiven.clear();
    this.enemyVehiclesDestroyed = 0;
    this.fallenPlayerNames = [];
    this.mudSplats = [];
    this.shockwaves = [];
    this.lightFlashes = [];
    this.blastEffects = [];
    this.reconPlane = null;
    this.reconPlaneTimer = 48;
    this.scheduledSounds = [];
    this.playerStamina = 1;
    this.breathCooldown = 0;
    this.convoyDeparted = false;
    this.convoyPrepElapsed = 0;
    this.convoyAfterGearTimer = 0;
    this.reachedCheckpoints.clear();
    this.rangeTargets = [];
    this.rangeTargetVehId = null;
    this.rangeTargetVehRespawn = 0;
    this.tutorialStep = 0;
    this.tutorialCompleted = false;
    this.tutorialFlags = createDefaultTutorialFlags();
    this.tutorialDummyId = null;
    this.tutorialDummyRespawn = 0;
    this.initBattlefield();
  }

  public initBattlefield(): void {
    this.soldiers = [];
    this.vehicles = [];
    this.drones = [];
    this.flares = [];
    this.crates = [];
    this.projectiles = [];
    this.grenades = [];
    this.ragdolls = [];
    this.particles = [];
    this.hitPopups = [];
    this.artilleryStrikes = [];
    this.events = [];
    this.alliedOrder = null;
    this.enemyOrder = null;

    if (this.mode === 'training_range') {
      this.initTrainingRange();
      return;
    }
    if (this.mode === 'tutorial') {
      this.initTutorial();
      return;
    }
    if (this.mode === 'campaign' && this.campaignRoleMode === 'defense') {
      initDefenseBattlefield(this);
      return;
    }
    this.nodes = this.terrain.createDefaultFrontlineNodes();

    // 1. Spawn Rear Base IFV ("铁锤-04") + Vanguard Tank ("铁盾-01") & Enemy Heavy Tank ("黑铁-07")
    const mainIfv = createIFV('allies', MAP_ZONES.ifvSpawnX, this.terrain, '铁锤-04', 29200);
    mainIfv.turretAmmo = 112;
    const allyTank = createTank('allies', MAP_ZONES.tankSpawnX, this.terrain, '铁盾-01', 32400);
    allyTank.turretAmmo = 22;
    const enemyTank = createTank('enemies', 35800, this.terrain, '黑铁-07', 32000);
    this.vehicles.push(mainIfv, allyTank, enemyTank);

    // 2. Spawn Player unequipped right beside the Rear Base Armory Gear Rack (Squad 1: Convoy Platoon)
    const player = this.spawnSoldier('allies', 'assault', 995, undefined, true, 1);
    player.gearChecked = false;
    player.limbs.helmetOn = false;
    player.slots = [];
    player.activeSlot = 0;
    player.bandages = 0;
    player.fragGrenades = 0;
    player.smokeGrenades = 0;
    const initialMemorial = this.drawNextMemorial();
    player.memorial = initialMemorial;
    player.name = initialMemorial.name;
    this.playerId = player.id;
    this.cameraX = player.x + 150;
    this.cameraY = player.y - 160;

    // 3. Staging squad visibly busy preparing around base before convoy departs (Squad 1)
    this.spawnSoldier('allies', 'officer', 1960, '先去军械棚领装备，给铁锤和铁盾加满油！', false, 1);
    this.spawnSoldier('allies', 'rifleman', 1600, '炮弹箱搬过去了，装车前再点一遍。', false, 1);
    this.spawnSoldier('allies', 'mg_gunner', 1280, undefined, false, 1);
    this.spawnSoldier('allies', 'medic', 1790, undefined, false, 1);
    this.squadTotalCount = this.soldiers.filter((s) => s.faction === 'allies' && s.squadId === 1 && !s.isPlayer).length;

    // 4. Pre-battle prep crates (fuel cans, shell cases, ammo, medical) + forward supply drops
    this.spawnCrate('fuel', 1220);
    this.spawnCrate('fuel', 1300);
    this.spawnCrate('shell', 1540);
    this.spawnCrate('shell', 1620);
    this.spawnCrate('ammo', 1680);
    this.spawnCrate('medical', 1890);
    this.spawnCrate('ammo', 16180);
    this.spawnCrate('ammo', 30080);
    this.spawnCrate('medical', 28260);

    // 5. Living Frontline spread cleanly across forward sectors (Squad 2 at Forward Trenches)
    this.spawnSoldier('allies', 'officer', 28980, '全连守住战线，机枪组注意掩护！', false, 2);
    this.spawnSoldier('allies', 'mg_gunner', 29250, undefined, false, 2);
    this.spawnSoldier('allies', 'rifleman', 28220, undefined, false, 2);
    this.spawnSoldier('allies', 'assault', 29180, undefined, false, 2);
    this.spawnSoldier('allies', 'sniper', 29080, undefined, false, 2);
    this.spawnSoldier('allies', 'medic', 28280, undefined, false, 2);

    // Enemy patrols spread across Canal Ruins (100), No-Man's-Land (101), & Deep Trenches/HQ (102)
    const enemyPatrols: Array<[SoldierRole, number, number]> = [
      ['rifleman', 15450, 100],
      ['assault', 16200, 100],
      ['sniper', 17100, 100],
      ['assault', 21500, 101],
      ['mg_gunner', 23800, 101],
      ['rifleman', 25900, 101],
      ['assault', 29850, 102],
      ['rifleman', 30100, 102],
      ['officer', 34250, 102],
      ['mg_gunner', 34100, 102],
      ['rifleman', 34450, 102],
      ['sniper', 37350, 102],
      ['at_specialist', 38100, 102],
      ['medic', 39100, 102],
      ['rifleman', 40820, 102],
      ['mg_gunner', 40920, 102],
    ];
    for (const [role, ex, sq] of enemyPatrols) {
      this.spawnSoldier('enemies', role, ex, undefined, false, sq);
    }
    // Deploy an initial Red-Iron artillery spotter overlooking the forward trenches
    const spotter = this.spawnSoldier('enemies', 'sniper', 32680, undefined, false, 102);
    spotter.isSpotter = true;
    spotter.spotterTimer = 14;
    spotter.spotterGlint = 0;

    // 5b. Multi-level canal ruin defenders perched on 2nd-floor ruin platforms overlooking the crossing!
    const upperFloors = this.terrain.platforms.filter((p) => p.kind === 'ruin_floor');
    for (let i = 0; i < upperFloors.length; i++) {
      const fl = upperFloors[i];
      const rx = (fl.x1 + fl.x2) * 0.5;
      const defender = this.spawnSoldier('enemies', i % 2 === 0 ? 'sniper' : 'mg_gunner', rx, undefined, false, 100);
      defender.y = fl.y;
      defender.platformId = fl.id;
      defender.stance = 'crouch';
      defender.facing = -1;
      defender.aimAngle = Math.PI + 0.08;
    }

    // 5c. Sparse lethal landmines (AT mines kill tanks & people!) & tripwire AP mines across contested zones
    const mineSpecs: Array<[BattlefieldMine['kind'], Faction, number]> = [
      ['ap_tripwire', 'enemies', 19450],
      ['at_mine', 'enemies', 21080],
      ['ap_tripwire', 'enemies', 22960],
      ['at_mine', 'enemies', 24620],
      ['ap_tripwire', 'enemies', 26140],
      ['at_mine', 'enemies', 30920],
      ['ap_tripwire', 'enemies', 32240],
      ['at_mine', 'enemies', 33480],
      ['ap_tripwire', 'enemies', 35420],
      ['at_mine', 'enemies', 36680],
      ['ap_tripwire', 'enemies', 38560],
      ['at_mine', 'enemies', 39920],
      ['ap_tripwire', 'allies', 27720],
    ];
    for (const [kind, faction, mx] of mineSpecs) {
      this.mines.push({
        id: this.nextMiscId++,
        kind,
        faction,
        x: mx,
        y: this.terrain.getTerrainY(mx),
        armed: true,
        triggerTimer: 0,
        disarmProgress: 0,
      });
    }

    // 6. Calm opening preparation prompt
    this.events.push({
      id: 0,
      title: '战前整备：先前往军械棚 [E] 领取装备 · 协助加油装弹 · 随后登车或出发',
      kind: 'supply_critical',
      x: MAP_ZONES.gearRackX,
      timer: 11,
      duration: 11,
    });
  }

  public refreshEntityMaps(): void {
    this.soldierById.clear();
    for (let i = 0; i < this.soldiers.length; i++) {
      const s = this.soldiers[i];
      this.soldierById.set(s.id, s);
    }
    this.vehicleById.clear();
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      this.vehicleById.set(v.id, v);
    }
  }

  public getSoldierById(id: number): Soldier | undefined {
    const cached = this.soldierById.get(id);
    if (cached && cached.id === id) return cached;
    return this.soldiers.find((s) => s.id === id);
  }

  public getVehicleById(id: number): Vehicle | undefined {
    const cached = this.vehicleById.get(id);
    if (cached && cached.id === id) return cached;
    return this.vehicles.find((v) => v.id === id);
  }

  public getPlayer(): Soldier | undefined {
    return this.getSoldierById(this.playerId);
  }

  public spawnSoldier(
    faction: Faction,
    role: SoldierRole,
    x: number,
    speech?: string,
    isPlayer = false,
    squadId?: number
  ): Soldier {
    const gy = this.terrain.getTerrainY(x);
    const s = createSoldier({ faction, role, x, y: gy, isPlayer, squadId });
    if (!isPlayer) {
      const useRedIron = this.playerNation === 'rediron' ? faction === 'allies' : faction === 'enemies';
      if (!useRedIron) {
        s.name = QINGYUAN_SQUAD_NAMES[this.nameCursorAllies++ % QINGYUAN_SQUAD_NAMES.length];
      } else {
        s.name = RED_IRON_SOLDIER_NAMES[this.nameCursorEnemies++ % RED_IRON_SOLDIER_NAMES.length];
      }
    }
    if (speech) {
      s.speechText = speech;
      s.speechTimer = 4.2;
    }
    this.soldiers.push(s);
    this.soldierById.set(s.id, s);
    return s;
  }

  public spawnCrate(kind: SupplyCrate['kind'], x: number): SupplyCrate {
    const gy = this.terrain.getTerrainY(x);
    const crate = createSupplyCrate(kind, x, gy, 100);
    this.crates.push(crate);
    return crate;
  }
  public onGameStarted(): void {
    this.elapsedTime = 0;
    if (this.mode !== 'campaign' || this.campaignRoleMode === 'defense') return;
    const ifv = this.vehicles.find((v) => v.faction === 'allies' && v.kind === 'ifv' && !v.destroyed);
    const stagingOfficer = this.soldiers.find(
      (s) => s.alive && s.faction === 'allies' && s.role === 'officer' && s.x < MAP_ZONES.baseEnd
    );
    if (stagingOfficer) {
      if (stagingOfficer.inVehicleId !== null) {
        this.forceExitVehicle(stagingOfficer);
      }
      if (ifv) {
        stagingOfficer.x = ifv.x - 165;
        stagingOfficer.y = this.terrain.getTerrainY(stagingOfficer.x);
      }
      stagingOfficer.aiTimer = 4.0;
      saySoldierLine(stagingOfficer, '先去军械棚领装备，再给战车加油装弹！', 4.8, 4);
      this.audio.playOfficerWhistle(stagingOfficer.x, false);
    }
    this.events.unshift({
      id: Date.now() % 100000,
      title: '战前整备：军械棚 [E] 领取装备 · 油料站加油 · 炮弹库装弹 · 随后登车出发',
      kind: 'supply_critical',
      x: MAP_ZONES.gearRackX,
      timer: 9.0,
      duration: 9.0,
    });
  }

  public step(
    input: PlayerInputState,
    dt: number,
    viewWidth: number,
    viewHeight: number,
    skipCameraFollow = false
  ): void {
    this.refreshEntityMaps();
    const clampedDt = Math.min(dt, 0.04);
    this.time += clampedDt;
    if (!this.victory && !this.defeat) this.elapsedTime += clampedDt;
    else if (this.victory) this.victoryTimer += clampedDt;
    else this.defeatTimer += clampedDt;
    this.hqSmallArmsHintCooldown = Math.max(0, this.hqSmallArmsHintCooldown - clampedDt);
    this.screenShake = Math.max(0, this.screenShake - clampedDt * 24);
    this.flashAlpha = Math.max(0, Math.min(0.32, this.flashAlpha) - clampedDt * 2.8);
    this.ambientFlash = Math.max(0, this.ambientFlash - clampedDt * 3.5);

    // Distant horizon artillery flashes & authentic swaying parachute illumination flares over combat sectors
    this.distantFlashTimer -= clampedDt;
    if (this.distantFlashTimer <= 0) {
      this.distantFlashTimer = 2.6 + Math.random() * 3.8;
      this.ambientFlash = this.cameraX > 9000 ? 0.24 + Math.random() * 0.26 : 0.08 + Math.random() * 0.09;
    }

    this.flareTimer -= clampedDt;
    if (this.mode === 'campaign' && this.flareTimer <= 0) {
      this.flareTimer = 17 + Math.random() * 11;
      const fx = clamp(this.cameraX + (Math.random() - 0.5) * 1100, 13400, WORLD_WIDTH - 600);
      this.flares.push({
        x: fx,
        y: this.terrain.getTerrainY(fx) - 315,
        vx: -8 + (Math.random() - 0.5) * 16,
        vy: 11 + Math.random() * 4,
        life: 16,
        maxLife: 16,
        color: Math.random() > 0.25 ? '#fff2c2' : '#c6f8be',
        swayPhase: Math.random() * Math.PI * 2,
        swayAmp: 0.24 + Math.random() * 0.14,
        smokeTimer: 0,
      });
    }
    for (const fl of this.flares) {
      fl.life -= clampedDt;
      fl.swayPhase += clampedDt * 1.45;
      // Rising signal flares decelerate cleanly under gravity before popping canopy into slow descent
      if (fl.vy < 14) {
        fl.vy = Math.min(14, fl.vy + 110 * clampedDt);
        fl.vx *= Math.max(0, 1 - 1.4 * clampedDt);
      }
      const rising = fl.vy < 4;
      fl.x += fl.vx * clampedDt + (rising ? 0 : Math.sin(fl.swayPhase) * 9 * clampedDt);
      fl.y += fl.vy * clampedDt;
      fl.smokeTimer -= clampedDt;
      if (fl.smokeTimer <= 0) {
        fl.smokeTimer = rising ? 0.045 : 0.11;
        // Drifting illuminated magnesium smoke plume curling upward & downwind
        this.particles.push({
          x: fl.x + (rising ? 0 : Math.sin(fl.swayPhase) * 4),
          y: fl.y - 3,
          vx: fl.vx * (rising ? 0.12 : 0.65) - 12 + (Math.random() - 0.5) * 12,
          vy: (rising ? 8 : -20) - Math.random() * 14,
          size: (rising ? 4.2 : 5.5) + Math.random() * 4,
          life: rising ? 1.4 : 2.1,
          maxLife: rising ? 1.4 : 2.1,
          kind: 'smoke',
          color: fl.color === '#ff6454' ? '#d9b5ae' : '#e6e0d2',
          gravityScale: -0.025,
          rot: 0,
          vRot: 0.4,
          alpha: rising ? 0.36 : 0.28,
        });
        // Falling sizzling burning magnesium sparks
        if (Math.random() < 0.72) {
          this.particles.push({
            x: fl.x + (Math.random() - 0.5) * 3,
            y: fl.y + 2,
            vx: (Math.random() - 0.5) * 24,
            vy: 34 + Math.random() * 28,
            size: 1.7,
            life: 0.45 + Math.random() * 0.35,
            maxLife: 0.8,
            kind: 'spark',
            color: fl.color,
            gravityScale: 0.16,
            rot: 0,
            vRot: 0,
            alpha: 0.92,
          });
        }
      }
    }
    compactInPlace(this.flares, (f) => f.life > 0);

    const player = this.getPlayer();
    this.audio.setListenerX(this.cameraX, clampedDt);
    // Play procedural marching song softly along the peaceful country road & village march!
    const px = player?.x ?? this.cameraX;
    const nearbyEnemy = this.soldiers.some(
      (s) => s.alive && s.faction === 'enemies' && Math.abs(s.x - px) < 950
    );
    const onPeacefulMarch =
      this.mode === 'campaign' &&
      !this.victory &&
      Boolean(player?.alive) &&
      px >= 2800 &&
      px <= 13400 &&
      !nearbyEnemy;
    this.audio.updateMarchingSong(onPeacefulMarch, clampedDt);

    // Update active war events & officer command orders
    for (const ev of this.events) ev.timer -= clampedDt;
    compactInPlace(this.events, (e) => e.timer > 0);
    if (this.hitPopups.length > 0) {
      for (const pop of this.hitPopups) {
        pop.life -= clampedDt;
        pop.y += pop.vy * clampedDt;
      }
      compactInPlace(this.hitPopups, (pop) => pop.life > 0);
    }
    if (this.takeoverCamTimer > 0) {
      this.takeoverCamTimer = Math.max(0, this.takeoverCamTimer - clampedDt);
    }

    // Update continuous rain, armored engine rumble, and sealed cabin lowpass muffle!
    let nearestVehDist = 9999;
    let nearestVehSpeed = 0;
    let inSealedCabin = false;
    for (const v of this.vehicles) {
      if (v.destroyed) continue;
      const d = Math.abs(v.x - this.cameraX);
      if (d < nearestVehDist) {
        nearestVehDist = d;
        nearestVehSpeed = Math.abs(v.vx);
      }
      if (player && player.alive && player.inVehicleId === v.id && v.rampOpen < 0.25 && v.hatchOpen < 0.25) {
        inSealedCabin = true;
      }
    }
    const rainIntensity = this.mode === 'campaign' ? clamp(this.cameraX / 22000, 0.25, 0.95) : 0.35;
    const playerCover = player && player.alive && player.inVehicleId === null ? this.terrain.getCoverDepth(player.x) : 0;
    this.audio.updateAmbience(rainIntensity, nearestVehDist, nearestVehSpeed, inSealedCabin, clampedDt, playerCover);
    this.audio.updateVitalsAudio(
      player?.alive ? player.blood : 100,
      Boolean(player && player.alive && (player.bleedCollapseTimer ?? 0) > 0),
      clampedDt
    );

    // Subtle footsteps for walking player on mud vs wooden bridges/platforms
    if (player && player.alive && player.inVehicleId === null && !player.boarding && player.onGround && Math.abs(player.vx) > 22) {
      const surf = player.platformId !== null ? 'wood' : 'mud';
      if (Math.abs(Math.sin(player.gaitPhase)) > 0.94) {
        this.audio.playFootstep(player.x, surf);
      }
    }
    if (this.alliedOrder) {
      this.alliedOrder.timer -= clampedDt;
      if (this.alliedOrder.timer <= 0) this.alliedOrder = null;
    }
    if (this.enemyOrder) {
      this.enemyOrder.timer -= clampedDt;
      if (this.enemyOrder.timer <= 0) this.enemyOrder = null;
    }

    // War Director orchestration (campaign offense) or 4-Wave Defense mode
    if (this.mode === 'campaign' && this.campaignRoleMode === 'defense') {
      stepDefenseMode(this, clampedDt);
    } else if (this.mode === 'campaign') {
      this.director.update(
        this.soldiers,
        this.vehicles,
        this.drones,
        this.nodes,
        this.terrain,
        player,
        {
          spawnSoldier: (f, r, x, sp, sq) => this.spawnSoldier(f, r, x, sp, false, sq),
          spawnVehicle: (f, kind, x, tx, cs) => {
            const v = kind === 'tank'
              ? createTank(f, x, this.terrain, cs, tx)
              : createIFV(f, x, this.terrain, cs, tx);
            this.vehicles.push(v);
            return v;
          },
          spawnCrate: (k, x) => this.spawnCrate(k, x),
          spawnDrone: (f, k, x, tx) => {
            this.drones.push(createDrone(f, k, x, this.terrain, tx));
          },
          pushEvent: (ev) => this.events.unshift(ev),
          spawnArtilleryStrike: (st) => this.artilleryStrikes.push(st),
          playShellWhistle: (x) => this.audio.playShellWhistle(x),
        },
        clampedDt
      );
    } else if (this.mode === 'training_range') {
      this.stepTrainingRange(clampedDt);
    } else if (this.mode === 'tutorial') {
      this.stepTutorial(player, input, clampedDt);
    }

    // 1. Handle Player Input, BF1 Death Memorial, or Victory Sequence
    this.activePrompt = null;
    if (this.victory || this.defeat) {
      this.activeMemorial = null;
      this.activeDeathReason = '';
    } else if (player && player.alive) {
      this.playerDeathTimer = 0;
      if (this.campaignRoleMode === 'defense' && input.plantMinePressed) {
        plantDefenseMine(this, player);
      }
      this.handlePlayerControl(player, input, clampedDt);
    } else {
      this.playerDeathTimer += clampedDt;
      if (player && !this.memorialShown) {
        this.memorialShown = true;
        this.activeMemorial = player.memorial ?? this.drawNextMemorial();
        this.activeDeathReason =
          player.deathReason ?? (player.deathCause === 'bleed' ? '失血过多' : '阵亡于前线交火');
        if (!this.fallenPlayerNames.some((f) => f.name === this.activeMemorial!.name)) {
          this.fallenPlayerNames.push({
            name: this.activeMemorial.name,
            birthDate: this.activeMemorial.birthDate,
            deathDate: this.activeMemorial.deathDate,
          });
          recordFallenOnWall({
            name: this.activeMemorial.name,
            birthDate: this.activeMemorial.birthDate,
            deathDate: this.activeMemorial.deathDate,
            distanceMeters: Math.round((player.x ?? 0) / 18),
            faction: this.playerNation === 'rediron' ? 'enemies' : 'allies',
          });
        }
        this.audio.playMemorialToll();
      }
      if (this.playerDeathTimer > 1.8 && (input.jumpPressed || input.interactPressed || input.firePressed)) {
        this.takeoverNextSoldier();
      }
    }

    // 1a. Tick delayed bolt-action & speed-of-sound explosion sounds + screen-edge mud splat streaks
    if (this.scheduledSounds.length > 0) {
      let write = 0;
      for (let i = 0; i < this.scheduledSounds.length; i++) {
        const snd = this.scheduledSounds[i];
        snd.timer -= clampedDt;
        if (snd.timer <= 0) {
          if (snd.kind === 'explosion') {
            this.audio.playExplosion(snd.x, snd.radius ?? 90);
          } else {
            this.audio.playBoltCycle(snd.x, snd.kind === 'bolt_heavy');
          }
        } else {
          this.scheduledSounds[write++] = snd;
        }
      }
      this.scheduledSounds.length = write;
    }

    // 1a-2. Tick red signal-flare artillery support cooldowns & queued incoming shells
    if (this.supportCooldown > 0) this.supportCooldown = Math.max(0, this.supportCooldown - clampedDt);
    if (this.aiSupportCooldown > 0) this.aiSupportCooldown = Math.max(0, this.aiSupportCooldown - clampedDt);
    if (this.supportBarrageQueue.length > 0) {
      let write = 0;
      for (let i = 0; i < this.supportBarrageQueue.length; i++) {
        const q = this.supportBarrageQueue[i];
        q.timer -= clampedDt;
        if (q.timer <= 0) {
          this.artilleryStrikes.push({
            x: q.x,
            warningTimer: 2.15,
            totalWarning: 2.15,
            faction: q.faction,
            fired: false,
          });
          this.audio.playShellWhistle(q.x);
        } else {
          this.supportBarrageQueue[write++] = q;
        }
      }
      this.supportBarrageQueue.length = write;
    }

    // 1a-3. Village march micro-event: friendly civilians toss dry rations/bandages as troops pass!
    if (this.mode === 'campaign' && player && player.alive && player.x > 4600 && player.x < 10200) {
      for (const civX of [4990, 5592, 9478]) {
        if (!this.villageGiftsGiven.has(civX) && Math.abs(player.x - civX) < 130) {
          this.villageGiftsGiven.add(civX);
          this.maybeSpawnLootPickup(civX + 26, this.terrain.getTerrainY(civX + 26), 'bandage');
          saySoldierLine(player, '老乡扔了卷绷带和干粮，谢了！', 3.0, 2);
        }
      }
    }

    // 1a-4. Fade wet mud footprints & battlefield loot pickups gently over time
    if (this.footprints.length > 0) {
      for (let i = 0; i < this.footprints.length; i++) {
        this.footprints[i].alpha -= clampedDt * 0.085;
      }
      compactInPlace(this.footprints, (fp) => fp.alpha > 0.02);
    }
    if (this.pickups.length > 0) {
      for (let i = 0; i < this.pickups.length; i++) {
        this.pickups[i].life -= clampedDt;
      }
      compactInPlace(this.pickups, (pk) => pk.life > 0);
    }
    if (this.activeNote) {
      this.activeNote.timer -= clampedDt;
      if (this.activeNote.timer <= 0) this.activeNote = null;
    }
    this.stepDemolitionCharges(clampedDt);
    this.stepSpottersAndLullAmbience(player, clampedDt);
    if (this.mudSplats.length > 0) {
      for (const spl of this.mudSplats) {
        spl.life -= clampedDt;
        spl.yNorm += clampedDt * 0.018;
      }
      compactInPlace(this.mudSplats, (s) => s.life > 0);
    }
    if (this.shockwaves.length > 0) {
      for (const sw of this.shockwaves) {
        sw.life -= clampedDt;
        const t = clamp(1 - sw.life / Math.max(0.01, sw.maxLife), 0, 1);
        sw.r = Math.max(0.5, sw.maxR * (1 - Math.pow(Math.max(0, 1 - t), 2.6)));
      }
      compactInPlace(this.shockwaves, (sw) => sw.life > 0);
    }
    if (this.lightFlashes.length > 0) {
      for (const lf of this.lightFlashes) {
        lf.life -= clampedDt;
      }
      compactInPlace(this.lightFlashes, (lf) => lf.life > 0);
    }
    if (this.blastEffects.length > 0) {
      for (const be of this.blastEffects) {
        be.age += clampedDt;
      }
      compactInPlace(this.blastEffects, (be) => be.age < be.duration);
    }

    // Occasional distant high-altitude recon biplane crossing the stormy horizon & dropping a flare or leaflets
    if (this.mode === 'campaign') {
      if (!this.reconPlane) {
        this.reconPlaneTimer -= clampedDt;
        if (this.reconPlaneTimer <= 0 && this.cameraX > 3600) {
          this.reconPlaneTimer = 68 + Math.random() * 44;
          const dir = Math.random() < 0.5 ? 1 : -1;
          const startX = this.cameraX - dir * 1350;
          this.reconPlane = {
            x: startX,
            y: 120 + Math.random() * 65,
            vx: dir * (115 + Math.random() * 35),
            dropDone: false,
            seed: Math.random() * 100,
          };
        }
      } else {
        const rp = this.reconPlane;
        rp.x += rp.vx * clampedDt;
        if (!rp.dropDone && Math.abs(rp.x - this.cameraX) < 160) {
          rp.dropDone = true;
          if (this.cameraX > 14000 && Math.random() < 0.65) {
            this.flares.push({
              x: rp.x,
              y: rp.y + 42,
              vx: rp.vx * 0.12,
              vy: 28,
              swayPhase: Math.random() * Math.PI * 2,
              swayAmp: 0.16,
              color: '#ffe8a8',
              life: 16,
              maxLife: 16,
              smokeTimer: 0,
            });
          } else {
            // Drifting propaganda paper leaflets tumbling gently in the rain + readable leaflet pickup on the mud!
            for (let l = 0; l < 8; l++) {
              this.particles.push({
                x: rp.x + (Math.random() - 0.5) * 44,
                y: rp.y + 20,
                vx: rp.vx * 0.2 + (Math.random() - 0.5) * 32,
                vy: 14 + Math.random() * 18,
                size: 2.8,
                life: 4.5 + Math.random() * 1.5,
                maxLife: 6.0,
                kind: 'casing',
                color: '#d8d2c0',
                gravityScale: 0.04,
                rot: Math.random() * 6,
                vRot: (Math.random() - 0.5) * 5,
                alpha: 0.78,
              });
            }
            const dropX = clamp(rp.x + (Math.random() - 0.5) * 80, 1400, WORLD_WIDTH - 400);
            const lf = sharedDialogueRouter.drawLeaflet(this.playerNation === 'rediron' ? 'allies' : 'enemies');
            this.spawnSpecialPickup(
              'leaflet',
              dropX,
              this.playerNation === 'rediron' ? 'allies' : lf.faction,
              lf.title,
              lf.body.join('\n\n'),
              undefined,
              {
                entryId: lf.id,
                summary: lf.summary,
                body: lf.body,
                dateLabel: this.mapTheme === 'winter' ? '寒冬空投传单' : '冷雨夜空投传单',
              }
            );
          }
        }
        if (Math.abs(rp.x - this.cameraX) > 1900) {
          this.reconPlane = null;
        }
      }
    }

    // 1b. Enemy HQ demolition charge fuse & chain cook-off explosions
    this.stepEnemyHqDemolition(clampedDt);

    // 1c. Staged Convoy Departure: base armor rolls out automatically with a whistle after prep (offense only)
    if (this.mode === 'campaign' && !this.defenseState && !this.convoyDeparted && !this.victory) {
      this.convoyPrepElapsed += clampedDt;
      if (player?.gearChecked) {
        this.convoyAfterGearTimer += clampedDt;
      }
      const playerTriggered = Boolean(
        player && (player.inVehicleId !== null || player.x >= MAP_ZONES.gateX - 80)
      );
      if (playerTriggered || this.convoyAfterGearTimer >= 16 || this.convoyPrepElapsed >= 45) {
        this.convoyDeparted = true;
        const baseOfficer = this.soldiers.find(
          (s) => s.alive && s.faction === 'allies' && s.role === 'officer' && s.x < MAP_ZONES.baseEnd + 200
        );
        if (baseOfficer) {
          saySoldierLine(baseOfficer, '整备完毕！车队出发，没上车的路边按 [V] 招手拦车！', 4.6, 5);
          this.audio.playOfficerWhistle(baseOfficer.x, true);
        } else {
          this.audio.playOfficerWhistle(MAP_ZONES.gateX, true);
        }
        this.events.unshift({
          id: Date.now() % 100000,
          title: '车队集结鸣笛出发 · 沿途可按 [V] 或 [E] 招手搭乘友军步战车',
          kind: 'supply_critical',
          x: MAP_ZONES.ifvSpawnX,
          timer: 7.5,
          duration: 7.5,
        });
      }
    }

    // 2. Step Vehicles (IFVs & Tanks — player can drive manually via 'driver' seat in ANY mode!)
    const prof = perfProbe.enabled;
    const tVeh = prof ? perfProbe.now() : 0;
    for (const v of this.vehicles) {
      const playerInside = Boolean(player && player.alive && player.inVehicleId === v.id);
      const gunnerIsPlayer = Boolean(playerInside && player?.vehicleSeat === 'gunner');
      const allowManualDrive =
        playerInside && (player?.vehicleSeat === 'driver' || this.mode !== 'campaign');
      const driveDir = allowManualDrive ? (input.right ? 1 : 0) - (input.left ? 1 : 0) : 0;
      const autoFire = this.mode === 'campaign';
      const vOut = stepVehicle(
        v,
        this.terrain,
        this.soldiers,
        gunnerIsPlayer && input.fireHeld,
        gunnerIsPlayer && input.altFireHeld,
        input.mouseWorldX,
        input.mouseWorldY,
        clampedDt,
        driveDir,
        autoFire,
        this.vehicles,
        this.nodes,
        this.convoyDeparted,
        this.soldierById
      );
      if (vOut.firedProjectile && vOut.turretMuzzlePos) {
        if (gunnerIsPlayer && this.mode === 'tutorial') this.tutorialFlags.firedTurret = true;
        this.projectiles.push(vOut.firedProjectile);
        if (vOut.firedKind === 'tank_cannon') {
          this.audio.playTankCannon(vOut.turretMuzzlePos.x);
          this.spawnMuzzleParticles(vOut.turretMuzzlePos.x, vOut.turretMuzzlePos.y, v.turretAngle, true);
          this.pushLightFlash(vOut.turretMuzzlePos.x, vOut.turretMuzzlePos.y, 195, 'rgba(255, 188, 92, 0.85)', 0.22);
          this.spawnDirtParticles(v.x, v.y + 8, 8);
          if (Math.abs(v.x - this.cameraX) < 900) {
            this.screenShake = Math.max(this.screenShake, gunnerIsPlayer ? 11 : 5.5);
          }
        } else {
          this.audio.playGunshot(vOut.turretMuzzlePos.x, 0.56, true);
          this.spawnMuzzleParticles(vOut.turretMuzzlePos.x, vOut.turretMuzzlePos.y, v.turretAngle, true);
          this.pushLightFlash(vOut.turretMuzzlePos.x, vOut.turretMuzzlePos.y, 92, 'rgba(255, 196, 108, 0.68)', 0.09);
          if (gunnerIsPlayer) {
            this.screenShake = Math.max(this.screenShake, 4.2);
          }
        }
      }
      if (vOut.coaxProjectile) {
        this.projectiles.push(vOut.coaxProjectile);
        this.audio.playGunshot(vOut.coaxProjectile.x, 1.05, false);
      }

      if (v.immobilized || v.destroyed) {
        v.engineSmokeTimer -= clampedDt;
        if (v.engineSmokeTimer <= 0) {
          v.engineSmokeTimer = 0.26;
          this.particles.push({
            x: v.x + 35,
            y: v.y - 42,
            vx: -14 + (Math.random() - 0.5) * 16,
            vy: -34 - Math.random() * 20,
            size: 8 + Math.random() * 7,
            life: 1.35,
            maxLife: 1.35,
            kind: v.destroyed ? 'fire' : 'smoke',
            color: v.destroyed ? '#ff6a22' : '#2a2a2c',
            gravityScale: -0.05,
            rot: Math.random() * 6,
            vRot: (Math.random() - 0.5) * 2,
            alpha: 0.45,
          });
        }
      } else if (Math.abs(v.vx) > 8 && Math.abs(v.x - this.cameraX) < 880) {
        // Subtle diesel exhaust puff & rolling mud spray from moving armor
        const isSmooth = this.settings.quality === 'smooth';
        const dirSign = v.faction === 'enemies' ? -1 : 1;
        if (Math.random() < clampedDt * (isSmooth ? 4 : 9)) {
          this.particles.push({
            x: v.x - dirSign * (v.kind === 'tank' ? 118 : 96),
            y: v.y - (v.kind === 'tank' ? 30 : 24),
            vx: -v.vx * 0.18 + (Math.random() - 0.5) * 18,
            vy: -18 - Math.random() * 14,
            size: 5 + Math.random() * 4.5,
            life: 0.72,
            maxLife: 0.72,
            kind: 'smoke',
            color: '#2e302e',
            gravityScale: -0.04,
            rot: Math.random() * 6,
            vRot: (Math.random() - 0.5) * 1.4,
            alpha: 0.3,
          });
        }
        if (Math.abs(v.vx) > 22 && Math.random() < clampedDt * (isSmooth ? 5 : 11)) {
          const backWheelX = v.x - Math.sign(v.vx) * (v.kind === 'tank' ? 88 : 74);
          this.particles.push({
            x: backWheelX,
            y: v.y - 2,
            vx: -v.vx * 0.35 + (Math.random() - 0.5) * 28,
            vy: -36 - Math.random() * 42,
            size: 1.8 + Math.random() * 1.6,
            life: 0.3 + Math.random() * 0.16,
            maxLife: 0.46,
            kind: 'dirt',
            color: Math.random() < 0.35 ? '#7c9098' : '#3a2f24',
            gravityScale: 0.9,
            rot: 0,
            vRot: 0,
            alpha: 0.66,
          });
        }
      }
    }

    // 3. Step All Soldiers (Player + AI identically simulated!)
    if (prof) perfProbe.add('sim_vehicles', perfProbe.now() - tVeh);
    const tSol = prof ? perfProbe.now() : 0;
    this.soldierGrid.rebuildSoldiers(this.soldiers);
    for (const s of this.soldiers) {
      if (!s.alive) continue;

      if (s.boarding) {
        const bEv = stepSoldierBoarding(s, this.vehicles, this.terrain, clampedDt);
        if (bEv.vehicle && bEv.audioEvent) {
          if (bEv.audioEvent === 'ramp_open') this.audio.playRampHydraulics(bEv.vehicle.x - 100, true);
          else if (bEv.audioEvent === 'ramp_close') this.audio.playRampHydraulics(bEv.vehicle.x - 100, false);
          else if (bEv.audioEvent === 'hatch_open') this.audio.playHatchClank(bEv.vehicle.x, true);
          else if (bEv.audioEvent === 'hatch_close') this.audio.playHatchClank(bEv.vehicle.x, false);
        }
        if (s.boarding && bEv.vehicle) {
          updateBoardingSkeleton(s, bEv.vehicle, clampedDt);
        }
        continue;
      }

      if (!s.isPlayer) {
        if (this.mode !== 'campaign') {
          // Keep live targets & tutorial buddies calm & stationary (never shoot back!)
          stepSoldierSimulation(
            s,
            { moveX: 0, sprint: false, jumpPressed: false, dropDown: false },
            this.terrain,
            clampedDt,
            (bx, by, vx, vy) => this.spawnBloodParticles(bx, by, vx, vy, 2)
          );
          if (s.alive && s.healMode === 'ally') {
            this.stepAllyFirstAid(s, clampedDt);
          }
          if (!s.alive) {
            this.onSoldierDied(s, 0, -40, 'torso');
          }
          continue;
        }
        const order = s.faction === 'allies' ? this.alliedOrder : this.enemyOrder;
        const cached = this.aiDecisionCache.get(s.id);
        const distCam = Math.abs(s.x - this.cameraX);
        const staggerInterval = distCam < 1100 ? 2 : distCam < 2200 ? 3 : 5;
        const mustRefresh =
          !cached ||
          this.simFrameCount === 0 ||
          s.downed ||
          s.desertionState !== 'normal' ||
          s.isSpotter ||
          s.hitStunTimer > 0 ||
          s.suppression > 0.35 ||
          s.healMode !== 'none' ||
          (cached.fireHeld && s.fireCooldown <= 0) ||
          (this.simFrameCount + s.id) % staggerInterval === 0;
        let ai: AIDecision;
        if (mustRefresh) {
          const tAi = prof ? perfProbe.now() : 0;
          ai = computeSoldierAI(
            s,
            this.soldiers,
            this.vehicles,
            this.drones,
            this.grenades,
            this.artilleryStrikes,
            this.nodes,
            this.terrain,
            this.director.frontlineX,
            order,
            clampedDt,
            this.director.battlePhase,
            this.ragdolls,
            this.mines,
            this.mgReloadTimer,
            this.mapTheme,
            this.campaignRoleMode === 'defense'
          );
          if (prof) perfProbe.add('sim_ai', perfProbe.now() - tAi);
          this.aiDecisionCache.set(s.id, ai);
        } else {
          // Zero-allocation reuse of continuous state; strictly zero every one-shot pulse field!
          const reuse = this.reusedAiDecision;
          reuse.intent.moveX = cached.intent.moveX;
          reuse.intent.sprint = cached.intent.sprint;
          reuse.intent.dropDown = cached.intent.dropDown;
          reuse.intent.jumpPressed = false;
          reuse.firePressed = false;
          reuse.fireHeld = cached.fireHeld;
          reuse.throwFrag = false;
          reuse.throwSmoke = false;
          reuse.digTrench = cached.digTrench;
          reuse.healSelf = cached.healSelf;
          reuse.healTargetId = cached.healTargetId;
          reuse.boardVehicleId = cached.boardVehicleId;
          reuse.exitVehicle = false;
          reuse.issuedOrder = undefined;
          reuse.executionTargetId = null;
          reuse.acceptedSurrenderId = null;
          ai = reuse;
        }
        if (ai.issuedOrder) {
          if (s.faction === 'allies') {
            this.alliedOrder = ai.issuedOrder;
          } else {
            this.enemyOrder = ai.issuedOrder;
          }
          this.audio.playOfficerWhistle(s.x, ai.issuedOrder.order === 'charge' || ai.issuedOrder.order === 'retreat');
        }
        if (ai.acceptedSurrenderId !== undefined && ai.acceptedSurrenderId !== null) {
          const captive = this.getSoldierById(ai.acceptedSurrenderId);
          if (captive && captive.alive) {
            this.acceptSurrender(s, captive);
          }
        }
        this.applySoldierActions(s, ai.firePressed, ai.fireHeld, ai.throwFrag, ai.throwSmoke, ai.digTrench, ai.healSelf, ai.healTargetId, ai.boardVehicleId, ai.exitVehicle, ai.executionTargetId ?? null);
        stepSoldierSimulation(s, ai.intent, this.terrain, clampedDt, (bx, by, vx, vy) =>
          this.spawnBloodParticles(bx, by, vx, vy, 2)
        );
      }

      // Advance ally-treatment first-aid progress & lock hands onto patient
      if (s.alive && s.healMode === 'ally') {
        this.stepAllyFirstAid(s, clampedDt);
      }

      // Emit realistic wispy cigarette smoke puffs during calm smoking idle animation!
      if (s.alive && s.inVehicleId === null && s.idleGesture === 'smoke_ember' && s.pose.smokeEmberPos) {
        const gt = clamp(s.idleGestureTimer / Math.max(0.1, s.idleGestureDuration), 0, 1);
        const exhaling = gt > 0.56 && gt < 0.92;
        if (Math.random() < clampedDt * (exhaling ? 9.5 : 4.2)) {
          const sx = exhaling ? s.pose.head.x + s.facing * 4.5 : s.pose.smokeEmberPos.x;
          const sy = exhaling ? s.pose.head.y + 1.5 : s.pose.smokeEmberPos.y - 1;
          this.particles.push({
            x: sx,
            y: sy,
            vx: (exhaling ? s.facing * 18 : -4) + (Math.random() - 0.5) * 6,
            vy: -16 - Math.random() * 10,
            size: exhaling ? 3.2 + Math.random() * 2.2 : 1.7 + Math.random() * 1.2,
            life: exhaling ? 1.35 : 0.85,
            maxLife: exhaling ? 1.35 : 0.85,
            kind: 'smoke',
            color: '#d8ddd8',
            gravityScale: -0.025,
            rot: 0,
            vRot: 0.3,
            alpha: exhaling ? 0.36 : 0.28,
          });
        }
      }

      // Emit realistic mud/water heel splash droplets & transient boot footprints on wet ground
      if (
        s.alive &&
        s.inVehicleId === null &&
        s.onGround &&
        s.platformId === null &&
        Math.abs(s.vx) > 55 &&
        Math.abs(s.x - this.cameraX) < 780 &&
        Math.random() < clampedDt * (this.settings.quality === 'smooth' ? 4 : 9.5)
      ) {
        const isWet = this.mode !== 'campaign' || s.x > 13500 || this.terrain.getCoverDepth(s.x) >= 10;
        const dirBack = s.vx >= 0 ? -1 : 1;
        this.particles.push({
          x: s.x + dirBack * 4,
          y: s.y - 1.5,
          vx: dirBack * (22 + Math.random() * 38),
          vy: -32 - Math.random() * 44,
          size: isWet ? 1.6 + Math.random() * 1.4 : 1.5 + Math.random() * 1.2,
          life: 0.24 + Math.random() * 0.16,
          maxLife: 0.4,
          kind: 'dirt',
          color: isWet ? (Math.random() < 0.45 ? '#8ca0a8' : '#3a2f24') : '#4d3e30',
          gravityScale: 0.85,
          rot: 0,
          vRot: 0,
          alpha: isWet ? 0.68 : 0.58,
        });
        if (isWet && this.settings.quality !== 'smooth' && Math.abs(Math.sin(s.gaitPhase)) > 0.82) {
          if (this.footprints.length >= 54) this.footprints.shift();
          this.footprints.push({
            x: s.x + dirBack * 3,
            y: this.terrain.getTerrainY(s.x + dirBack * 3),
            alpha: 0.42,
            slope: Math.atan(this.terrain.getTerrainSlope(s.x, 10)),
          });
        }
      }

      // Dynamic combat dragging mode when carrying a wounded buddy under enemy fire!
      if (s.alive && s.carryingSoldierId !== null) {
        const nearThreat = this.soldierGrid.hasMatchInRange(
          this.soldiers,
          s.x,
          460,
          (e) => e.faction !== s.faction && !e.downed
        );
        s.draggingWounded = nearThreat || s.suppression > 0.2;
      } else if (s.draggingWounded) {
        s.draggingWounded = false;
      }

      // Occasional AI opportunistic battlefield loot pickup when hurt or low on ammo
      if (s.alive && !s.isPlayer && !s.downed && s.inVehicleId === null && s.desertionState === 'normal' && this.pickups.length > 0 && s.suppression < 0.45) {
        for (let pi = 0; pi < this.pickups.length; pi++) {
          const pk = this.pickups[pi];
          if (Math.abs(pk.x - s.x) > 36) continue;
          if (pk.kind === 'bandage' && s.bandages < 2) {
            s.bandages += 1;
            this.pickups.splice(pi, 1);
            break;
          } else if (pk.kind === 'ammo_mag') {
            const cur = s.slots[s.activeSlot];
            if (cur && cur.weaponId !== 'shovel' && cur.reserveAmmo < WEAPON_SPECS[cur.weaponId].magSize * 2) {
              cur.reserveAmmo += WEAPON_SPECS[cur.weaponId].magSize;
              this.pickups.splice(pi, 1);
              break;
            }
          }
        }
      }

      // Autonomous AI officer occasionally launches a red signal flare during intense stalled clash!
      if (
        this.mode === 'campaign' &&
        !this.victory &&
        s.alive &&
        !s.isPlayer &&
        s.faction === 'allies' &&
        s.role === 'officer' &&
        s.inVehicleId === null &&
        s.x > 22000 &&
        this.aiSupportCooldown <= 0 &&
        this.director.battlePhase === 'clash'
      ) {
        const clusteredEnemies = this.soldierGrid.countInSpan(
          this.soldiers,
          s.x + 220,
          s.x + 760,
          (e) => e.faction === 'enemies'
        );
        if (clusteredEnemies >= 2) {
          this.aiSupportCooldown = 115;
          this.callSupportFlare(s, 460);
        }
      }

      // Check if soldier died from blood loss inside stepSoldierSimulation
      if (!s.alive) {
        if (s.deathCause === 'bleed') {
          this.onSoldierDied(s, 0, 22, 'torso');
        } else {
          this.onSoldierDied(s, 0, -40, 'torso');
        }
      } else if (
        (s.desertionState === 'fleeing' || s.desertionState === 'captured') &&
        ((s.x <= 280) || (s.x >= WORLD_WIDTH - 280))
      ) {
        // Deserter or escorted POW exited safely off the battlefield edge
        s.alive = false;
      }
    }

    // 4. Step Supply Crates & Grenades
    if (prof) perfProbe.add('sim_soldiers', perfProbe.now() - tSol);
    stepSupplyCrates(this.crates, this.soldiers, this.terrain, clampedDt);
    const detonated = stepGrenades(this.grenades, this.terrain, clampedDt);
    for (const g of detonated) {
      if (g.kind === 'frag') {
        this.triggerExplosion(g.x, g.y, 118, 170, 0.9, true, g.faction, '死于手雷破片');
      } else {
        this.audio.playExplosion(g.x, 38);
      }
    }
    // Emit smoke clouds from active smoke grenades
    for (const g of this.grenades) {
      if (g.detonated && g.kind === 'smoke' && g.smokeDuration > 0 && Math.random() < clampedDt * 18) {
        this.particles.push({
          x: g.x + (Math.random() - 0.5) * 28,
          y: g.y - 6,
          vx: (Math.random() - 0.5) * 32,
          vy: -24 - Math.random() * 26,
          size: 26 + Math.random() * 26,
          life: 2.2,
          maxLife: 2.2,
          kind: 'smoke_screen',
          color: '#c9d0d6',
          gravityScale: -0.02,
          rot: Math.random() * 6,
          vRot: (Math.random() - 0.5) * 0.8,
          alpha: 0.48,
        });
      }
    }
    compactInPlace(this.grenades, (g) => !g.detonated || g.smokeDuration > 0);

    // 4b. Step Landmines & Tripwires (both AT mines and tripwires can kill infantry; AT mines track tanks!)
    this.stepMines(clampedDt);

    // 5. Step Incoming Artillery Strikes
    this.stepArtillery(clampedDt);

    // 6. Step Drones, Projectiles & Ballistic Hits
    const droneOut = stepDrones(this.drones, this.terrain, this.soldiers, this.vehicles, clampedDt);
    for (const bz of droneOut.buzzEvents) {
      this.audio.playDroneBuzz(bz.x, bz.diving);
    }
    for (const sr of droneOut.spotRequests) {
      this.artilleryStrikes.push({
        x: sr.x + (Math.random() - 0.5) * 48,
        warningTimer: 1.75,
        totalWarning: 1.75,
        faction: sr.faction,
        fired: false,
      });
      this.audio.playShellWhistle(sr.x);
    }
    for (const det of droneOut.detonatedDrones) {
      this.triggerExplosion(det.x, det.y, det.radius, det.damage, 0.85, true, undefined, '死于自杀无人机袭击');
    }
    for (const dr of this.drones) {
      if (dr.alive && dr.state === 'crashing' && Math.random() < clampedDt * 24) {
        this.particles.push({
          x: dr.x,
          y: dr.y,
          vx: (Math.random() - 0.5) * 40,
          vy: -30,
          size: 5,
          life: 0.4,
          maxLife: 0.4,
          kind: 'smoke',
          color: '#2d2d2f',
          gravityScale: -0.04,
          rot: 0,
          vRot: 0,
          alpha: 0.6,
        });
      }
    }
    compactInPlace(this.drones, (d) => d.alive);

    const tProj = prof ? perfProbe.now() : 0;
    this.stepProjectiles(clampedDt);
    if (prof) perfProbe.add('sim_proj', perfProbe.now() - tProj);

    if (this.mode === 'campaign' && this.campaignRoleMode === 'offense' && !this.victory && player?.alive) {
      for (const m of CHECKPOINT_MILESTONES) {
        if (!this.reachedCheckpoints.has(m.id) && player.x >= m.x) {
          this.reachedCheckpoints.add(m.id);
          saveCheckpoint({
            sectorId: m.id,
            sectorName: m.name,
            playerNation: this.playerNation,
            mapTheme: this.mapTheme,
            playerX: m.x,
            frontlineX: this.director.frontlineX,
            elapsedTime: this.elapsedTime,
            warKillsAllies: this.warKillsAllies,
            warKillsEnemies: this.warKillsEnemies,
            enemyVehiclesDestroyed: this.enemyVehiclesDestroyed,
            tasksCompleted: this.tasksCompleted,
            fallenPlayerNames: [...this.fallenPlayerNames],
            savedAt: Date.now(),
          });
          this.events.unshift({
            id: Date.now() % 100000,
            title: `抵达检查点 · ${m.name}（进度已保存）`,
            kind: 'supply_critical',
            x: player.x,
            timer: 5.5,
            duration: 5.5,
          });
        }
      }
    }

    // 7. Step Ragdolls & Particles (separate body & severed-part pools; persistent bodies sleep for 60fps!)
    const tRag = prof ? perfProbe.now() : 0;
    for (const r of this.ragdolls) {
      stepRagdoll(r, this.terrain, clampedDt, (bx, by, vx, vy) =>
        this.spawnBloodParticles(bx, by, vx, vy, 2)
      );
    }
    const isSmoothRag = this.settings.quality === 'smooth';
    const maxBodies = isSmoothRag ? 35 : 80;
    const maxParts = isSmoothRag ? 16 : 40;
    const refX = player?.alive ? player.x : this.cameraX;
    this.ragdollBodiesBuf.length = 0;
    this.ragdollPartsBuf.length = 0;
    for (let i = 0; i < this.ragdolls.length; i++) {
      const r = this.ragdolls[i];
      if (!r.isSeveredPart) this.ragdollBodiesBuf.push(r);
      else if (r.life > 0) this.ragdollPartsBuf.push(r);
    }
    const trimToCap = (list: RagdollBody[], cap: number): void => {
      if (list.length <= cap) return;
      list.sort(
        (a, b) =>
          (b.age ?? 0) + Math.abs((b.nodes[0]?.x ?? refX) - refX) * 0.08 -
          ((a.age ?? 0) + Math.abs((a.nodes[0]?.x ?? refX) - refX) * 0.08)
      );
      list.splice(0, list.length - cap);
    };
    const needTrim = this.ragdollBodiesBuf.length > maxBodies || this.ragdollPartsBuf.length > maxParts;
    if (needTrim || this.ragdollBodiesBuf.length + this.ragdollPartsBuf.length !== this.ragdolls.length) {
      trimToCap(this.ragdollBodiesBuf, maxBodies);
      trimToCap(this.ragdollPartsBuf, maxParts);
      this.ragdolls.length = 0;
      for (let i = 0; i < this.ragdollBodiesBuf.length; i++) this.ragdolls.push(this.ragdollBodiesBuf[i]);
      for (let i = 0; i < this.ragdollPartsBuf.length; i++) this.ragdolls.push(this.ragdollPartsBuf[i]);
    }

    if (prof) perfProbe.add('sim_ragdolls', perfProbe.now() - tRag);
    const tPart = prof ? perfProbe.now() : 0;
    this.stepParticles(clampedDt);
    if (prof) perfProbe.add('sim_particles', perfProbe.now() - tPart);
    if (this.settings.quality === 'smooth' && this.particles.length > 420) {
      this.particles.splice(0, this.particles.length - 420);
    }
    this.terrain.fadeBloodDecals(clampedDt);

    // Prune dead soldiers after their ragdoll has spawned, and keep destroyed vehicle wrecks bounded
    this.simFrameCount++;
    compactInPlace(this.soldiers, (s) => {
      if (s.alive || s.isPlayer) return true;
      this.aiDecisionCache.delete(s.id);
      return false;
    });
    const wrecks = this.vehicles.filter((v) => v.destroyed);
    if (wrecks.length > 3) {
      const dropIds = new Set(wrecks.slice(0, wrecks.length - 3).map((w) => w.id));
      this.vehicles = this.vehicles.filter((v) => !dropIds.has(v.id));
    }

    // 9. Update Frontline Nodes (MG nest real AI gunnery, heat, capture/flip, AI logistics resupply & repairs!)
    const tNodes = prof ? perfProbe.now() : 0;
    this.stepFrontlineNodes(clampedDt);
    if (prof) perfProbe.add('sim_nodes', perfProbe.now() - tNodes);
    for (const n of this.nodes) {
      if (n.kind === 'enemy_hq' && n.hp < n.maxHp * 0.68) {
        const isDestroyed = n.hp <= 0;
        const rate = isDestroyed ? 9 : n.hp < n.maxHp * 0.35 ? 12 : 5;
        if (Math.random() < clampedDt * rate) {
          const isFire = !isDestroyed && n.hp < n.maxHp * 0.38 && Math.random() < 0.4;
          this.particles.push({
            x: n.x + (Math.random() - 0.5) * 180,
            y: n.y - (isDestroyed ? 24 : 58 + Math.random() * 44),
            vx: -18 + (Math.random() - 0.5) * 28,
            vy: isFire ? -60 - Math.random() * 40 : -34 - Math.random() * 24,
            size: isDestroyed ? 18 + Math.random() * 14 : 11 + Math.random() * 10,
            life: isFire ? 0.55 : 2.1,
            maxLife: isFire ? 0.55 : 2.1,
            kind: isFire ? 'fire' : 'smoke',
            color: isFire ? '#ff7d26' : '#29292b',
            gravityScale: -0.05,
            rot: Math.random() * 6,
            vRot: (Math.random() - 0.5) * 1.4,
            alpha: isFire ? 0.72 : 0.46,
          });
        }
      }
      if (n.kind === 'aid_station') {
        for (const s of this.soldiers) {
          if (s.alive && s.faction === n.faction && Math.abs(s.x - n.x) < 95 && (s.hp < s.maxHp || s.bleedRate > 0 || s.downed)) {
            s.bleedRate = 0;
            s.downed = false;
            if (s.stance === 'downed') s.stance = 'crouch';
            s.hp = Math.min(s.maxHp, s.hp + 16 * clampedDt);
            s.blood = Math.min(100, s.blood + 20 * clampedDt);
            s.limbs.leftLegInjured = false;
            s.limbs.rightLegInjured = false;
            s.limbs.leftArmInjured = false;
            s.limbs.rightArmInjured = false;
          }
        }
      }
    }

    // 10. Smooth Camera Tracking with Slight Aim Lead (skipped on title menu pan so cameras never tug-of-war!)
    if (!skipCameraFollow) {
      const camTarget = this.getCameraTarget(input, viewWidth, viewHeight);
      const followRate = this.takeoverCamTimer > 0 ? 2.8 : 7;
      this.cameraX += (camTarget.x - this.cameraX) * (1 - Math.exp(-followRate * clampedDt));
      this.cameraY += (camTarget.y - this.cameraY) * (1 - Math.exp(-(followRate * 0.85) * clampedDt));
      this.cameraX = clamp(this.cameraX, viewWidth * 0.5, WORLD_WIDTH - viewWidth * 0.5);
      this.cameraY = clamp(this.cameraY, 80, 960);
    }
  }

  private getCameraTarget(input: PlayerInputState, viewWidth: number, viewHeight: number): { x: number; y: number } {
    if (this.victory) {
      const hq = this.getEnemyHq();
      if (hq) {
        return { x: hq.x - 40, y: hq.y - 108 };
      }
    }
    const player = this.getPlayer();
    if (!player) return { x: this.cameraX, y: this.cameraY };
    if (!player.alive) {
      const driftUp = Math.min(this.playerDeathTimer * 18, 48);
      return { x: player.x, y: player.y - 96 - driftUp };
    }
    const leadX = clamp((input.mouseScreenX - viewWidth * 0.5) * 0.28, -220, 220);
    const leadY = clamp((input.mouseScreenY - viewHeight * 0.5) * 0.14, -80, 80);
    const baseY = player.y - 68;
    return {
      x: player.x + leadX,
      y: baseY + leadY,
    };
  }

  private handlePlayerControl(player: Soldier, input: PlayerInputState, dt: number): void {
    if (player.aiVisualCarry !== 'none') {
      player.aiVisualCarry = 'none';
    }
    // Fatal bleed-out collapse: relinquish control cleanly while slumped into the mud
    if ((player.bleedCollapseTimer ?? 0) > 0) {
      stepSoldierSimulation(
        player,
        { moveX: 0, sprint: false, jumpPressed: false, dropDown: false },
        this.terrain,
        dt,
        (bx, by, vx, vy) => this.spawnBloodParticles(bx, by, vx, vy, 2)
      );
      return;
    }
    // Wait cleanly while boarding or exiting animation plays out
    if (player.boarding) {
      return;
    }

    // Handle Vehicle Occupancy Mode
    if (player.inVehicleId !== null) {
      const v = this.getVehicleById(player.inVehicleId);
      if (!v || v.destroyed) {
        this.forceExitVehicle(player);
      } else {
        // Cycle seats inside IFV/Tank with [F]: 乘员 -> 炮手 -> 驾驶 -> 乘员
        if (input.bandagePressed) {
          if (player.vehicleSeat === 'passenger' && (!v.gunnerId || v.gunnerId === player.id)) {
            player.vehicleSeat = 'gunner';
            v.gunnerId = player.id;
          } else if (player.vehicleSeat === 'gunner') {
            player.vehicleSeat = 'driver';
            if (v.gunnerId === player.id) v.gunnerId = null;
          } else {
            player.vehicleSeat = 'passenger';
            if (v.gunnerId === player.id) v.gunnerId = null;
          }
        } else if (input.slotPressed === 1) {
          player.vehicleSeat = 'passenger';
          if (v.gunnerId === player.id) v.gunnerId = null;
        } else if (input.slotPressed === 2 && (!v.gunnerId || v.gunnerId === player.id)) {
          player.vehicleSeat = 'gunner';
          v.gunnerId = player.id;
        } else if (input.slotPressed === 3) {
          player.vehicleSeat = 'driver';
          if (v.gunnerId === player.id) v.gunnerId = null;
        }
        // Exit vehicle smoothly via door/hatch animation with [E]
        if (input.interactPressed) {
          startExitingVehicle(player, v);
          return;
        }
        const seatLabel =
          player.vehicleSeat === 'gunner'
            ? '下车 · [F] 切驾驶 (左键开炮)'
            : player.vehicleSeat === 'driver'
            ? '下车 · A/D 驾驶 · [F] 回乘员舱'
            : `下车 · [F] 切${v.kind === 'tank' ? '120mm炮手' : '炮手/驾驶'}`;
        this.activePrompt = {
          key: 'E',
          label: seatLabel,
          worldX: v.x,
          worldY: v.y - 78,
        };
        return;
      }
    }

    // Handle Operated Heavy MG Nest Mode
    if (player.operatingNodeId !== null) {
      const node = this.nodes.find((n) => n.id === player.operatingNodeId && n.kind === 'mg_nest' && n.hp > 0);
      if (!node || player.downed) {
        if (node && node.operatorId === player.id) node.operatorId = null;
        player.operatingNodeId = null;
      } else {
        const dir: 1 | -1 = node.faction === 'allies' ? 1 : -1;
        player.x = node.x - dir * 20;
        player.y = this.terrain.getTerrainY(player.x);
        player.vx = 0;
        player.stance = 'crouch';
        player.facing = dir;
        const rawAng = Math.atan2(input.mouseWorldY - (node.y - 26), input.mouseWorldX - node.x);
        if (dir === 1) {
          player.aimAngle = clamp(rawAng, -0.68, 0.68);
        } else {
          const rel = Math.atan2(Math.sin(rawAng - Math.PI), Math.cos(rawAng - Math.PI));
          player.aimAngle = Math.PI + clamp(rel, -0.68, 0.68);
        }
        player.pose.weaponAngle = player.aimAngle;

        this.activePrompt = {
          key: 'E',
          label: `离开重机枪阵地 (${node.ammo}/${node.maxAmmo})`,
          worldX: node.x,
          worldY: node.y - 68,
        };
        if (input.interactPressed) {
          node.operatorId = null;
          player.operatingNodeId = null;
          return;
        }
        if (input.fireHeld && player.fireCooldown <= 0) {
          const curHeat = this.mgHeat.get(node.id) ?? 0;
          const relLeft = this.mgReloadTimer.get(node.id) ?? 0;
          if (relLeft > 0 || curHeat >= 0.97) {
            // Belt swap or brief overheat pause while steam vents off barrel
            if (input.firePressed) this.audio.playEmptyClick(node.x);
          } else if (node.ammo > 0) {
            node.ammo -= 1;
            player.fireCooldown = 0.095;
            node.cooldown = 0.14;
            const beltCount = (this.mgBeltFired.get(node.id) ?? 0) + 1;
            if (beltCount >= 45 && node.ammo > 0) {
              this.mgBeltFired.set(node.id, 0);
              this.mgReloadTimer.set(node.id, 3.0);
              this.audio.playHatchClank(node.x, true);
              saySoldierLine(player, '弹链打空了，换弹链！', 2.4, 2);
            } else {
              this.mgBeltFired.set(node.id, beltCount);
            }
            const spread = (Math.random() - 0.5) * 0.038;
            const shotAng = player.aimAngle + spread;
            const mx = node.x + Math.cos(shotAng) * 29;
            const my = node.y - 26 + Math.sin(shotAng) * 29;
            const deserterId = this.findCrosshairTargetedDeserter(
              input.mouseWorldX,
              input.mouseWorldY,
              player.faction
            );
            this.projectiles.push({
              id: this.nextMgProjId++,
              ownerId: player.id,
              faction: player.faction,
              weaponId: 'lmg',
              x: mx,
              y: my,
              prevX: mx,
              prevY: my,
              vx: Math.cos(shotAng) * 1720,
              vy: Math.sin(shotAng) * 1720,
              damage: 46,
              knockback: 185,
              dismemberFactor: 0.25,
              penetrationLeft: 1,
              blastRadius: 0,
              isTracer: true,
              targetedDeserterId: deserterId,
              life: 1.6,
              hitIds: [],
            });
            this.audio.playGunshot(mx, 0.78, true);
            this.spawnMuzzleParticles(mx, my, shotAng, true);
            this.spawnBrassCasing(node.x - dir * 2, node.y - 22, -dir);
            this.mgHeat.set(node.id, clamp((this.mgHeat.get(node.id) ?? 0) + 0.055, 0, 1));
            this.screenShake = Math.max(this.screenShake, 2.5);
            for (const other of this.soldiers) {
              if (other.alive && other.faction !== player.faction && Math.abs(other.x - node.x) < 780) {
                other.suppression = clamp(other.suppression + 0.2, 0, 1);
              }
            }
          } else if (input.firePressed) {
            this.audio.playEmptyClick(node.x);
          }
        }
        stepSoldierSimulation(
          player,
          { moveX: 0, sprint: false, jumpPressed: false, dropDown: false },
          this.terrain,
          dt,
          (bx, by, vx, vy) => this.spawnBloodParticles(bx, by, vx, vy, 2)
        );
        return;
      }
    }

    // Slot switching [1-4]
    if (input.slotPressed !== null) {
      const idx = input.slotPressed - 1;
      if (idx >= 0 && idx < player.slots.length) {
        player.activeSlot = idx;
        player.reloading = false;
      }
    }

    // Stance toggles
    if (input.crouchToggle && !player.downed) {
      player.stance = player.stance === 'crouch' ? 'stand' : 'crouch';
    }
    if (input.proneToggle && !player.downed) {
      player.stance = player.stance === 'prone' ? 'stand' : 'prone';
    }

    // Aim angle toward mouse cursor (deadzone prevents 1px vertical flips from mirroring soldier!)
    const aimOriginX = player.pose.chest.x;
    const aimOriginY = player.pose.chest.y;
    player.aimAngle = Math.atan2(input.mouseWorldY - aimOriginY, input.mouseWorldX - aimOriginX);
    const aimCos = Math.cos(player.aimAngle);
    if (Math.abs(aimCos) > 0.08) {
      player.facing = aimCos >= 0 ? 1 : -1;
    }

    // Manual reload [R]
    const slot = player.slots[player.activeSlot];
    if (input.reloadPressed && slot && !player.reloading) {
      const spec = WEAPON_SPECS[slot.weaponId];
      if (spec.category !== 'tool' && slot.magAmmo < spec.magSize && slot.reserveAmmo > 0) {
        player.reloading = true;
        player.reloadTimer = spec.reloadTime;
      }
    }

    // Player quick voice call [V]: hail nearby passing IFV, call medic if hurt, or rally shout
    if (input.callHelpPressed) {
      const passingIfv = this.vehicles.find(
        (v) =>
          v.faction === 'allies' &&
          v.kind === 'ifv' &&
          !v.destroyed &&
          !v.immobilized &&
          Math.abs(v.x - player.x) < 340
      );
      if (passingIfv && player.inVehicleId === null) {
        passingIfv.waitForPlayerTimer = 5.5;
        saySoldierLine(player, `停一下！${passingIfv.callsign} 捎我一段！`, 2.6, 3);
        this.audio.playOfficerWhistle(player.x, false);
      } else if (player.bleedRate > 0 || player.downed || player.hp < 50) {
        saySoldierLine(player, '医护兵！拉我一把！', 2.4, 3);
        this.audio.playActionConfirm(player.x);
      } else {
        saySoldierLine(player, '兄弟们，掩护我往前压！', 2.0, 2);
        this.audio.playActionConfirm(player.x);
      }
    }

    // Contextual Interact Prompt & [E] / [F] Handling
    const interactResult = this.evaluatePlayerInteractions(player, input);

    // Feature 1: Trench / Sandbag Peek-Over-Cover when crouching behind cover & holding RMB or firing
    const nearSandbag = this.terrain.obstacles.some(
      (o) => o.kind === 'sandbag' && o.hp > 0 && Math.abs(o.x - player.x) < 56
    );
    const inCover = this.terrain.getCoverDepth(player.x) >= 12 || nearSandbag;
    player.peeking =
      player.stance === 'crouch' &&
      inCover &&
      player.healMode === 'none' &&
      (input.altFireHeld || input.fireHeld || input.firePressed);

    // Shovel digging or melee when tool equipped and holding LMB
    const isShovel = slot?.weaponId === 'shovel';
    const hasWeapons = player.slots.length > 0 && Boolean(slot);
    const closeMeleeTarget = this.soldiers.some(
      (e) => e.alive && e.faction !== player.faction && Math.abs(e.x - player.x) < 50 && Math.abs(e.y - player.y) < 42
    );
    const digPressed = isShovel && input.fireHeld && !closeMeleeTarget;
    const meleeTriggered = hasWeapons && (input.meleePressed || (isShovel && input.firePressed && closeMeleeTarget));

    if (meleeTriggered && player.meleeCooldown <= 0 && player.healMode === 'none') {
      this.performMeleeStrike(player, isShovel);
    }

    // Check if player deliberately placed their crosshair directly on a friendly deserter!
    const crosshairDeserterId = this.findCrosshairTargetedDeserter(
      input.mouseWorldX,
      input.mouseWorldY,
      player.faction
    );

    // Combat actions
    this.applySoldierActions(
      player,
      hasWeapons && !isShovel && input.firePressed,
      hasWeapons && !isShovel && input.fireHeld,
      input.fragPressed,
      input.smokePressed,
      digPressed,
      interactResult.healSelf,
      interactResult.healTargetId,
      interactResult.boardVehicleId,
      false,
      crosshairDeserterId,
      input.fragReleasePower ?? 0.65,
      input.smokeReleasePower ?? 0.65
    );

    // RMB steady-aim focus reduces recoil bloom slightly when holding rifle/sniper
    if (input.altFireHeld && !input.fireHeld && player.onGround) {
      player.recoilBloom = Math.max(0, player.recoilBloom - 0.045 * dt);
    }

    const moveX = (input.right ? 1 : 0) - (input.left ? 1 : 0);

    // Moving far, firing, or sprinting interrupts active first-aid cleanly
    if (player.healMode !== 'none') {
      if (input.firePressed || input.sprint || (player.healMode === 'self' && Math.abs(moveX) > 0 && input.jumpPressed)) {
        player.healMode = 'none';
        player.healProgress = 0;
        player.bandageTimer = 0;
        player.healingTargetId = null;
      }
    }

    const effectiveMoveX =
      player.healMode === 'ally' ? moveX * 0.45 : player.healMode === 'self' ? moveX * 0.3 : moveX;
    const tryingSprint =
      input.sprint &&
      Math.abs(effectiveMoveX) > 0.2 &&
      !input.fireHeld &&
      player.healMode === 'none' &&
      player.stance === 'stand';
    if (tryingSprint) {
      this.playerStamina = Math.max(0, this.playerStamina - dt * 0.14);
    } else {
      this.playerStamina = Math.min(1, this.playerStamina + dt * (player.stance === 'crouch' || player.stance === 'prone' ? 0.32 : 0.18));
    }
    const allowSprint = tryingSprint && this.playerStamina > 0.08;
    if (this.playerStamina < 0.38) {
      player.recoilBloom = Math.min(0.24, player.recoilBloom + dt * (0.38 - this.playerStamina) * 0.09);
      this.breathCooldown -= dt;
      if (this.breathCooldown <= 0) {
        this.breathCooldown = clamp(1.0 + this.playerStamina * 1.4, 0.9, 1.8);
        this.audio.playHeavyBreath(1 - this.playerStamina / 0.38);
      }
    }
    const wasReloading = player.reloading;
    stepSoldierSimulation(
      player,
      {
        moveX: effectiveMoveX,
        sprint: allowSprint,
        jumpPressed: input.jumpPressed && player.healMode === 'none',
        dropDown: input.down && player.platformId !== null,
      },
      this.terrain,
      dt,
      (bx, by, vx, vy) => this.spawnBloodParticles(bx, by, vx, vy, 2)
    );
    if (wasReloading && !player.reloading) {
      this.audio.playMagClick(player.x);
    }
  }

  private stepAllyFirstAid(healer: Soldier, dt: number): void {
    const patientCandidate = healer.healingTargetId ? this.getSoldierById(healer.healingTargetId) : undefined;
    const patient = patientCandidate && patientCandidate.alive ? patientCandidate : undefined;

    if (!patient || Math.abs(patient.x - healer.x) > 74 || healer.bandages <= 0 || healer.hitStunTimer > 0.25) {
      healer.healMode = 'none';
      healer.healProgress = 0;
      healer.bandageTimer = 0;
      healer.healingTargetId = null;
      return;
    }

    healer.facing = patient.x >= healer.x ? 1 : -1;
    healer.stance = 'crouch';
    const prevStage = Math.floor(healer.healProgress * 5);
    healer.healProgress += dt / healer.healDuration;
    healer.bandageTimer = Math.max(0.01, healer.healDuration * (1 - healer.healProgress));
    const nextStage = Math.floor(healer.healProgress * 5);
    if (nextStage > prevStage && nextStage >= 1 && nextStage <= 4) {
      this.audio.playBandageWrap(healer.x);
    }

    // Recompute healer skeleton with arms reaching directly onto patient!
    updateSoldierSkeleton(healer, this.terrain, dt, patient);

    if (healer.healProgress >= 1) {
      completeFirstAid(healer, patient);
      patient.speechText = '多谢……撑住了！';
      patient.speechTimer = 2.6;
      if (healer.isPlayer) this.tasksCompleted++;
      if (healer.faction === 'allies') this.director.addMomentum(16);
      this.audio.playActionConfirm(healer.x);
    }
  }

  private evaluatePlayerInteractions(
    player: Soldier,
    input: PlayerInputState
  ): { healSelf: boolean; healTargetId: number | null; boardVehicleId: number | null } {
    return resolvePlayerInteractions(this, player, input);
  }

  public refillSoldierAmmo(s: Soldier): void {
    for (const slot of s.slots) {
      const spec = WEAPON_SPECS[slot.weaponId];
      if (spec.category !== 'tool') {
        slot.reserveAmmo = Math.max(slot.reserveAmmo, spec.magSize * 6);
      }
    }
    s.bandages = Math.max(s.bandages, 3);
    s.fragGrenades = Math.max(s.fragGrenades, 2);
    s.smokeGrenades = Math.max(s.smokeGrenades, 2);
  }
  public forceExitVehicle(s: Soldier): void {
    const v = s.inVehicleId !== null ? this.getVehicleById(s.inVehicleId) : undefined;
    if (v) {
      v.passengerIds = v.passengerIds.filter((pid) => pid !== s.id);
      if (v.gunnerId === s.id) v.gunnerId = null;
      s.x = v.x - (v.kind === 'tank' ? 140 : 148);
      s.y = this.terrain.getTerrainY(s.x);
    }
    s.inVehicleId = null;
    s.vehicleSeat = null;
    s.boarding = null;
  }

  private stepArtillery(dt: number): void {
    resolveStepArtillery(this, dt);
  }

  public plantHqCharge(): boolean {
    return resolvePlantHqCharge(this);
  }

  private stepEnemyHqDemolition(dt: number): void {
    resolveStepEnemyHqDemolition(this, dt);
  }

  public spawnDrone(faction: Faction, kind: Drone['kind'], x: number, targetX: number): Drone {
    const d = createDrone(faction, kind, x, this.terrain, targetX);
    this.drones.push(d);
    return d;
  }

  public damageEnemyHq(amount: number, _impactX: number): void {
    const hq = this.getEnemyHq();
    if (!hq || hq.hp <= 0 || this.victory || this.defeat) return;
    hq.hp = Math.max(0, hq.hp - amount);

    if (!this.hqAlerted60 && hq.hp > 0 && hq.hp <= hq.maxHp * 0.6) {
      this.hqAlerted60 = true;
      const defenderFaction = hq.faction;
      for (const s of this.soldiers) {
        if (s.alive && s.faction === defenderFaction && Math.abs(s.x - hq.x) < 1200) {
          saySoldierLine(s, '指挥部结构受损！死守大门！', 3.4, 4);
          break;
        }
      }
    }

    if (hq.hp <= 0) {
      if (this.campaignRoleMode === 'defense') {
        this.triggerDefeat();
      } else {
        this.triggerVictory();
      }
    }
  }

  public triggerDefeat(): void {
    if (this.defeat || this.victory) return;
    const hq = this.getEnemyHq();
    if (hq) hq.hp = 0;
    this.defeat = true;
    this.defeatTimer = 0;
    this.activeMemorial = null;
    this.director.ceasefire = true;
    this.artilleryStrikes = [];
    if (this.defenseState) this.defenseState.phase = 'lost';
    this.screenShake = Math.max(this.screenShake, 22);
    this.flashAlpha = Math.max(this.flashAlpha, 0.45);
    this.events.unshift({
      id: Date.now() % 100000,
      title: '赤铁总指挥部已失守 · 东岸防线彻底崩溃',
      kind: 'counterattack',
      x: hq ? hq.x : 39800,
      timer: 10,
      duration: 10,
    });
    this.audio.playMemorialToll();
  }

  public triggerDefenseVictory(): void {
    if (this.victory || this.defeat) return;
    const player = this.getPlayer();
    this.playerSacrificedAtVictory = Boolean(player && !player.alive);
    this.victory = true;
    this.victoryTimer = 0;
    this.activeMemorial = null;
    this.director.ceasefire = true;
    this.artilleryStrikes = [];
    this.tasksCompleted++;
    if (this.defenseState) this.defenseState.phase = 'won';
    this.events.unshift({
      id: Date.now() % 100000,
      title: '东岸防线守住 · 青原四波攻势全面崩溃',
      kind: 'victory',
      x: this.defenseState?.hqX ?? 39800,
      timer: 10,
      duration: 10,
    });
    this.audio.playOfficerWhistle(this.defenseState?.hqX ?? 39800, true);
    this.audio.playVictoryChord();
  }

  private triggerVictory(): void {
    if (this.victory) return;
    const hq = this.getEnemyHq();
    const hqX = hq ? hq.x : MAP_ZONES.enemyHqX;
    const hqY = hq ? hq.y : this.terrain.getTerrainY(hqX);
    if (hq) hq.hp = 0;

    const player = this.getPlayer();
    this.playerSacrificedAtVictory = Boolean(player && !player.alive);
    this.victory = true;
    this.victoryTimer = 0;
    this.enemyHqDestroyed = true;
    this.hqChargeActive = false;
    this.hqChargeTimer = 0;
    this.activeMemorial = null;
    this.director.ceasefire = true;
    clearCheckpoint();
    this.artilleryStrikes = [];
    this.tasksCompleted++;

    // Staggered secondary ammo-cookoff explosions across the enemy HQ
    this.hqChainBlasts = [
      { timer: 0.35, x: hqX + 46, y: hqY - 38, radius: 175 },
      { timer: 0.78, x: hqX - 18, y: hqY - 56, radius: 210 },
    ];
    this.screenShake = Math.max(this.screenShake, 22);
    this.flashAlpha = Math.max(this.flashAlpha, 0.55);

    // Celebratory swaying parachute flares above the burning stronghold
    this.flares.push(
      { x: hqX - 80, y: hqY - 260, vx: -10, vy: 12, life: 16, maxLife: 16, color: '#9cf5a4', swayPhase: 0, swayAmp: 0.25, smokeTimer: 0 },
      { x: hqX + 60, y: hqY - 290, vx: 8, vy: 11, life: 16, maxLife: 16, color: '#ffe594', swayPhase: 1.5, swayAmp: 0.25, smokeTimer: 0 }
    );

    // Surviving enemies surrender/break; allies cheer
    for (const s of this.soldiers) {
      if (!s.alive) continue;
      if (s.faction === 'enemies') {
        s.morale = 0;
        s.desertionState = Math.random() < 0.55 ? 'surrendered' : 'fleeing';
      } else if (!s.isPlayer && Math.abs(s.x - hqX) < 1500) {
        saySoldierLine(s, sharedDialogueRouter.drawVictoryCheer(this.mapTheme), 4.5, 5);
      }
    }

    const prevProg = loadCampaignProgress();
    markCampaignCleared(this.playerNation);
    if (this.playerNation === 'qingyuan' && !prevProg.qingyuanCleared) {
      this.justUnlockedRedIron = true;
    }

    this.events.unshift({
      id: Date.now() % 100000,
      title:
        this.playerNation === 'rediron'
          ? '青原河谷指挥部已陷落 · 北桥通道已打通'
          : '敌军总指挥部已摧毁 · 前线防线全面崩溃',
      kind: 'victory',
      x: hqX,
      timer: 10,
      duration: 10,
    });
    this.audio.playOfficerWhistle(hqX, true);
    this.audio.playVictoryChord();
  }

  public continueFromMemorial(): boolean {
    if (this.victory) return false;
    const player = this.getPlayer();
    if (!player || player.alive || this.playerDeathTimer <= 1.8) return false;
    this.takeoverNextSoldier();
    return true;
  }

  public maybeSpawnLootPickup(x: number, _y: number, forcedKind?: LootPickup['kind']): void {
    if (!forcedKind && Math.random() > 0.38) return;
    if (this.pickups.length >= 32) this.pickups.shift();
    const kind: LootPickup['kind'] = forcedKind ?? (Math.random() < 0.45 ? 'bandage' : 'ammo_mag');
    this.pickups.push({
      id: this.nextMiscId++,
      kind,
      x,
      y: this.terrain.getTerrainY(x),
      life: 95,
    });
  }

  public callSupportFlare(caller: Soldier, targetOffset = 460): boolean {
    return resolveCallSupportFlare(this, caller, targetOffset);
  }

  private stepMines(dt: number): void {
    resolveStepMines(this, dt);
  }

  public handleSoldierFatality(s: Soldier): void {
    if (s.operatingNodeId !== null) {
      const n = this.nodes.find((nd) => nd.id === s.operatingNodeId);
      if (n && n.operatorId === s.id) n.operatorId = null;
      s.operatingNodeId = null;
    }
    if (s.isSpotter) {
      s.isSpotter = false;
      this.tasksCompleted++;
      this.director.addMomentum(14);
      this.events.unshift({
        id: Date.now() % 100000,
        title: '敌方炮兵观察员已被击毙 · 即将落下的炮击标定已取消',
        kind: 'supply_critical',
        x: s.x,
        timer: 5.5,
        duration: 5.5,
      });
    }
    if (s.faction === 'allies' && !s.isPlayer && Math.random() < 0.35) {
      const letterFaction: Faction = this.playerNation === 'rediron' ? 'enemies' : 'allies';
      const letter = sharedDialogueRouter.drawLetter(letterFaction);
      this.spawnSpecialPickup(
        'letter',
        s.x + 8,
        letterFaction,
        letter.title,
        letter.body.join('\n\n'),
        s.name,
        {
          entryId: letter.id,
          summary: letter.summary,
          body: letter.body,
          recipient: letter.recipient,
          dateLabel: letter.dateLabel,
        }
      );
    }
  }

  private onSoldierDied(s: Soldier, ix: number, iy: number, zone: 'torso'): void {
    this.handleSoldierFatality(s);
    if (s.deathCause === 'bleed') {
      this.terrain.addBloodDecal(s.x, 11);
    }
    this.recordKill(s.faction);
    this.maybeSpawnLootPickup(s.x, s.y);
    this.triggerWitnessReactions(s);
    const out = applyDamageToSoldier(s, zone, 1, ix, iy, 0, s.pose.pelvis, this.terrain);
    for (const r of out.spawnedRagdolls) this.ragdolls.push(r);
  }

  public spawnSpecialPickup(
    kind: 'leaflet' | 'letter',
    x: number,
    faction: Faction,
    title: string,
    text: string,
    senderName?: string,
    meta?: {
      entryId?: string;
      summary?: string;
      body?: string[];
      recipient?: string;
      dateLabel?: string;
    }
  ): LootPickup {
    if (this.pickups.length >= 36) this.pickups.shift();
    const pk: LootPickup = {
      id: this.nextMiscId++,
      kind,
      x,
      y: this.terrain.getTerrainY(x),
      life: 160,
      faction,
      entryId: meta?.entryId,
      title,
      text,
      summary: meta?.summary,
      body: meta?.body,
      senderName,
      recipient: meta?.recipient,
      dateLabel: meta?.dateLabel,
    };
    this.pickups.push(pk);
    return pk;
  }

  public applyPlayerRoleLoadout(role: SoldierRole, withEffects = true): void {
    const allowed: SoldierRole[] = ['assault', 'mg_gunner', 'medic', 'at_specialist', 'sapper'];
    const targetRole = allowed.includes(role) ? role : 'assault';
    this.selectedPlayerRole = targetRole;
    const player = this.getPlayer();
    if (!player || !player.alive) return;

    const firstCheck = !player.gearChecked;
    player.role = targetRole;
    player.slots = buildLoadoutForRole(targetRole, true);
    player.activeSlot = 0;
    player.limbs.helmetOn = true;
    player.gearChecked = true;
    if (targetRole === 'medic') {
      player.bandages = 6;
      player.fragGrenades = 1;
      player.smokeGrenades = 3;
    } else if (targetRole === 'at_specialist') {
      player.bandages = 2;
      player.fragGrenades = 3;
      player.smokeGrenades = 1;
    } else if (targetRole === 'sapper') {
      player.bandages = 3;
      player.fragGrenades = 3;
      player.smokeGrenades = 2;
    } else if (targetRole === 'mg_gunner') {
      player.bandages = 2;
      player.fragGrenades = 1;
      player.smokeGrenades = 2;
    } else {
      player.bandages = 3;
      player.fragGrenades = 2;
      player.smokeGrenades = 2;
    }

    if (withEffects) {
      player.idleGesture = 'check_rifle';
      player.idleGestureTimer = 0;
      player.idleGestureDuration = 1.9;
      if (firstCheck) {
        this.tasksCompleted++;
        this.director.addMomentum(8);
      }
      this.audio.playGearCheck(player.x);
      const roleTalk: Record<string, string> = {
        assault: '突击兵装备齐了，钢盔、步枪、弹匣都在。',
        mg_gunner: '重机枪和备用弹链备好，随时压制！',
        medic: '医疗包里装了六个绷带和烟雾弹，救人交给我。',
        at_specialist: '反坦克筒和五发火箭弹齐了，专打敌军铁罐子。',
        sapper: '工兵铲、扳手和爆破筒备齐，雷场和铁丝网包在我身上！',
      };
      saySoldierLine(player, roleTalk[targetRole] ?? roleTalk.assault, 2.8, 2);
    }
  }

  public repairVehicleStep(v: Vehicle, mechanic: Soldier): boolean {
    return resolveRepairVehicleStep(this, v, mechanic);
  }

  public plantDemolitionCharge(obstacleId: number, x: number, y: number, planterRole?: SoldierRole): DemolitionCharge {
    return resolvePlantDemolitionCharge(this, obstacleId, x, y, planterRole);
  }

  private stepDemolitionCharges(dt: number): void {
    resolveStepDemolitionCharges(this, dt);
  }

  private stepSpottersAndLullAmbience(player: Soldier | undefined, dt: number): void {
    resolveStepSpottersAndLullAmbience(this, player, dt);
  }

  public getSquadSurvivorCount(): number {
    return this.soldiers.filter((s) => s.alive && s.faction === 'allies' && s.squadId === 1 && !s.isPlayer).length;
  }

  public triggerWitnessReactions(victim: Soldier): void {
    if (victim.role === 'officer') {
      if (victim.faction === 'allies') this.alliedOrder = null;
      else this.enemyOrder = null;
    }

    let reacted = false;
    for (const ally of this.soldiers) {
      if (!ally.alive || ally.isPlayer || ally.id === victim.id || ally.faction !== victim.faction) continue;
      if (Math.abs(ally.x - victim.x) > 290) continue;

      // Severe local casualties drain morale and can trigger desertion/surrender
      const sameSquad = ally.squadId === victim.squadId;
      const moraleLoss = victim.role === 'officer' ? 28 : sameSquad ? 22 : 16;
      ally.morale = Math.max(0, ally.morale - moraleLoss);
      ally.recentLosses += 1;
      ally.lastCombatTimer = 10.5;

      if (victim.role === 'officer') {
        saySoldierLine(ally, `${victim.name}阵亡了！大家稳住！`, 3.0, 4);
      } else if (!reacted && ally.desertionState === 'normal' && Math.random() < 0.52) {
        reacted = true;
        const tpl = WITNESS_LOSS_LINES[(ally.id + victim.id) % WITNESS_LOSS_LINES.length];
        saySoldierLine(ally, tpl.replace('{name}', victim.name), 2.8, 3);
      }
    }
  }
  public recordKill(victimFaction: Faction): void {
    if (victimFaction === 'allies') this.warKillsAllies++;
    else this.warKillsEnemies++;
  }

  private takeoverNextSoldier(): void {
    const allLive = this.soldiers.filter((s) => s.alive && s.faction === 'allies' && !s.downed);
    const combatZone = allLive.filter((s) => s.x > 13000);
    const pool = combatZone.length > 0 ? combatZone : allLive;
    let successor: Soldier | undefined;
    if (pool.length > 0) {
      // Prioritize living ally closest to active frontline clash rather than pulling player back to rear base!
      const focusX = this.cameraX > 13000 ? this.cameraX : this.director.frontlineX - 240;
      pool.sort((a, b) => Math.abs(a.x - focusX) - Math.abs(b.x - focusX));
      successor = pool[0];
    } else {
      successor = this.spawnSoldier('allies', 'assault', clamp(this.director.frontlineX - 900, 1200, 32000), undefined, true);
    }

    if (successor) {
      const oldPlayer = this.getPlayer();
      if (oldPlayer) oldPlayer.isPlayer = false;
      const identity = this.drawNextMemorial();
      successor.isPlayer = true;
      successor.operatingNodeId = null;
      successor.aiVisualCarry = 'none';
      successor.gearChecked = true;
      successor.memorial = identity;
      successor.name = identity.name;
      if (!successor.slots.some((sl) => sl.weaponId === 'shovel')) {
        successor.slots.push({ weaponId: 'shovel', magAmmo: 0, reserveAmmo: 0 });
      }
      this.playerId = successor.id;
      this.playerDeathTimer = 0;
      this.activeMemorial = null;
      this.memorialShown = false;
      // BF1-style sweeping aerial drop onto the next surviving soldier!
      this.takeoverCamTimer = 1.35;
      this.cameraX = successor.x - 160;
      this.cameraY = successor.y - 290;
    }
  }

  private initTrainingRange(): void {
    const out = buildTrainingRangeScene(
      this.terrain,
      this.vehicles,
      this.events,
      {
        spawnSoldier: (f, r, x, sp, isP, sq) => this.spawnSoldier(f, r, x, sp, isP, sq),
        spawnCrate: (k, x) => this.spawnCrate(k, x),
        drawNextMemorial: () => this.drawNextMemorial(),
      },
      () => this.spawnRangeTargetVehicle()
    );
    this.nodes = out.nodes;
    this.playerId = out.player.id;
    this.rangeTargets = out.rangeTargets;
    this.cameraX = out.cameraX;
    this.cameraY = out.cameraY;
  }

  private initTutorial(): void {
    const out = buildTutorialScene(this.terrain, this.vehicles, {
      spawnSoldier: (f, r, x, sp, isP, sq) => this.spawnSoldier(f, r, x, sp, isP, sq),
      spawnCrate: (k, x) => this.spawnCrate(k, x),
      drawNextMemorial: () => this.drawNextMemorial(),
    });
    this.nodes = out.nodes;
    this.playerId = out.player.id;
    this.tutorialDummyId = out.tutorialDummyId;
    this.cameraX = out.cameraX;
    this.cameraY = out.cameraY;
  }

  public acceptSurrender(captor: Soldier, captive: Soldier): void {
    resolveAcceptSurrender(this, captor, captive);
  }

  public findCrosshairTargetedDeserter(mouseWorldX: number, mouseWorldY: number, shooterFaction: Faction): number | null {
    return resolveCrosshairDeserter(this, mouseWorldX, mouseWorldY, shooterFaction);
  }

  private performMeleeStrike(attacker: Soldier, withShovel: boolean): void {
    resolveMeleeStrike(this, attacker, withShovel);
  }

  private applySoldierActions(
    s: Soldier,
    firePressed: boolean,
    fireHeld: boolean,
    throwFrag: boolean,
    throwSmoke: boolean,
    digTrench: boolean,
    healSelf: boolean,
    healTargetId: number | null,
    boardVehicleId: number | null,
    exitVehicle: boolean,
    targetedDeserterId: number | null = null,
    fragPower = 0.65,
    smokePower = 0.65
  ): void {
    resolveSoldierActions(
      this,
      s,
      firePressed,
      fireHeld,
      throwFrag,
      throwSmoke,
      digTrench,
      healSelf,
      healTargetId,
      boardVehicleId,
      exitVehicle,
      targetedDeserterId,
      fragPower,
      smokePower
    );
  }

  private stepProjectiles(dt: number): void {
    resolveStepProjectiles(this, dt);
  }

  public triggerExplosion(
    x: number,
    y: number,
    radius: number,
    maxDamage: number,
    dismemberFactor: number,
    carveTerrain: boolean,
    blastFaction?: Faction,
    causeLabel?: string
  ): void {
    resolveTriggerExplosion(this, x, y, radius, maxDamage, dismemberFactor, carveTerrain, blastFaction, undefined, causeLabel);
  }

  private stepFrontlineNodes(dt: number): void {
    resolveStepFrontlineNodes(this, dt);
  }

  public spawnMuzzleParticles(x: number, y: number, angle: number, heavy: boolean): void {
    emitMuzzleParticles(this.particles, x, y, angle, heavy);
  }

  public spawnBrassCasing(x: number, y: number, ejectDir: number): void {
    emitBrassCasing(this.particles, x, y, ejectDir);
  }

  public spawnBloodParticles(x: number, y: number, dirVx: number, dirVy: number, count: number): void {
    emitBloodParticles(this.particles, this.settings.goreEnabled, x, y, dirVx, dirVy, count);
  }

  public spawnDirtParticles(x: number, y: number, count: number): void {
    emitDirtParticles(this.particles, x, y, count, this.mapTheme === 'winter');
  }

  public spawnSparkParticles(x: number, y: number, vx: number, vy: number, count: number): void {
    emitSparkParticles(this.particles, x, y, vx, vy, count);
  }

  public pushShockwave(x: number, y: number, maxR: number, duration: number): void {
    if (this.shockwaves.length >= 12) this.shockwaves.shift();
    this.shockwaves.push({ x, y, r: 8, maxR, life: duration, maxLife: duration });
  }

  public pushLightFlash(x: number, y: number, r: number, color: string, duration: number): void {
    if (this.lightFlashes.length >= 16) this.lightFlashes.shift();
    this.lightFlashes.push({ x, y, r, color, life: duration, maxLife: duration });
  }

  public pushBlastEffect(x: number, y: number, radius: number, airburst = false, groundY = y): void {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(radius) || radius <= 0) return;
    if (this.blastEffects.length >= 14) this.blastEffects.shift();
    this.blastEffects.push({
      x,
      y,
      radius,
      age: 0,
      duration: clamp(1.35 + radius * 0.0095, 1.35, 2.95),
      seed: Math.random() * 100,
      airburst,
      groundY: Number.isFinite(groundY) ? groundY : y,
    });
  }

  private stepParticles(dt: number): void {
    this.particles = stepParticlesList(this.particles, this.terrain, dt);
  }
}