import type { Vec2 } from './math';
import type { MemorialEntry } from './memorialRoster';

export type Faction = 'allies' | 'enemies';

export type PlayerNation = 'qingyuan' | 'rediron';

export type CampaignRoleMode = 'offense' | 'defense';

export type MapTheme = 'rain' | 'winter';

export interface DefenseSpawnEntry {
  kind: 'soldier' | 'ifv' | 'tank' | 'drone';
  role?: SoldierRole;
  isSpotter?: boolean;
  delay: number;
}

export interface DefenseState {
  wave: number; // 0 = prep, 1..4 = active waves
  totalWaves: number;
  phase: 'prep' | 'wave' | 'lull' | 'won' | 'lost';
  timer: number;
  activeLine: 1 | 2 | 3;
  spawnQueue: DefenseSpawnEntry[];
  spawnTimer: number;
  minesLeft: number;
  waveElapsed: number;
  hqX: number;
}

export type WeaponId =
  | 'rifle'
  | 'assault'
  | 'smg'
  | 'lmg'
  | 'sniper'
  | 'at_launcher'
  | 'pistol'
  | 'shovel';

export type WeaponCategory = 'firearm' | 'launcher' | 'tool';

export interface WeaponSpec {
  id: WeaponId;
  name: string;
  category: WeaponCategory;
  damage: number;
  speed: number;
  fireInterval: number;
  automatic: boolean;
  magSize: number;
  reloadTime: number;
  baseSpread: number;
  recoilKick: number;
  recoilBloom: number;
  recoilRecovery: number;
  knockback: number;
  dismemberFactor: number;
  penetration: number;
  pellets: number;
  blastRadius: number;
  muzzleLength: number;
  heavyWeapon: boolean;
  soundPitch: number;
}

export type Stance = 'stand' | 'crouch' | 'prone' | 'climbing' | 'downed';

export type DesertionState = 'normal' | 'fleeing' | 'surrendered' | 'captured';

export type SoldierPersonality = 'rookie' | 'steady' | 'veteran' | 'nervous';

export type IdleGesture =
  | 'none'
  | 'adjust_helmet'
  | 'wipe_rain'
  | 'warm_hands'
  | 'check_rifle'
  | 'smoke_ember'
  | 'look_around'
  | 'binoculars'
  | 'load_ammo'
  | 'shake_helmet'
  | 'write_letter'
  | 'sharpen_shovel';

export type BodyZone = 'head' | 'torso' | 'leftArm' | 'rightArm' | 'leftLeg' | 'rightLeg';

export type SoldierRole =
  | 'rifleman'
  | 'assault'
  | 'mg_gunner'
  | 'medic'
  | 'at_specialist'
  | 'sapper'
  | 'sniper'
  | 'officer'
  | 'crew';

export type CommandOrderType = 'charge' | 'hold' | 'retreat' | 'regroup';

export interface ActiveCommandOrder {
  faction: Faction;
  issuerId: number;
  order: CommandOrderType;
  originX: number;
  targetX: number;
  timer: number;
}

export interface LimbStatus {
  headHp: number;
  torsoHp: number;
  leftArmIntact: boolean;
  rightArmIntact: boolean;
  leftLegIntact: boolean;
  rightLegIntact: boolean;
  leftLegInjured: boolean;
  rightLegInjured: boolean;
  leftArmInjured: boolean;
  rightArmInjured: boolean;
  helmetOn: boolean;
}

export interface SkeletonPose {
  pelvis: Vec2;
  chest: Vec2;
  neck: Vec2;
  head: Vec2;
  leftShoulder: Vec2;
  rightShoulder: Vec2;
  leftElbow: Vec2;
  rightElbow: Vec2;
  leftHand: Vec2;
  rightHand: Vec2;
  leftKnee: Vec2;
  rightKnee: Vec2;
  leftFoot: Vec2;
  rightFoot: Vec2;
  muzzlePos: Vec2;
  weaponAngle: number;
  smokeEmberPos?: Vec2;
}

export interface ClimbState {
  active: boolean;
  progress: number;
  duration: number;
  startX: number;
  startY: number;
  targetX: number;
  targetY: number;
  dir: 1 | -1;
  rimPoint: Vec2;
  stepKind: 'step_up' | 'scramble' | 'vault';
}

export interface WeaponSlotState {
  weaponId: WeaponId;
  magAmmo: number;
  reserveAmmo: number;
}

export type BoardingPhase = 'approach' | 'climb_hull' | 'open_door' | 'traverse' | 'enter_hatch' | 'close_door';

export interface VehicleBoardingState {
  vehicleId: number;
  kind: 'ifv' | 'tank';
  mode: 'enter' | 'exit';
  phase: BoardingPhase;
  progress: number; // 0..1 within current phase
  duration: number; // seconds for current phase
  startX: number;
  startY: number;
  localX: number; // current hull-local anchor X (for rendering & clipping)
  localY: number; // current hull-local anchor Y
  doorSoundPlayed: boolean;
  closeSoundPlayed: boolean;
  clipMode: 'none' | 'ifv_door' | 'tank_hatch';
  clipAlpha: number; // 0..1 visibility fade inside doorway
}

export interface Soldier {
  id: number;
  name: string;
  faction: Faction;
  role: SoldierRole;
  isPlayer: boolean;
  x: number;
  y: number; // Foot baseline Y (smaller is higher)
  visualY?: number; // Damped visual foot baseline Y to eliminate micro-jitter on steep/jagged slopes
  vx: number;
  vy: number;
  facing: 1 | -1;
  aimAngle: number; // World angle from shoulder to target
  stance: Stance;
  onGround: boolean;
  coyoteTimer: number;
  platformId: number | null;
  dropThroughTimer: number;

  hp: number;
  maxHp: number;
  blood: number; // 0..100
  bleedRate: number; // blood lost per second
  shock: number; // 0..1 impacts accuracy and movement
  painFlash: number;
  hitStunTimer: number;
  alive: boolean;
  downed: boolean;
  downedTimer: number;
  limbs: LimbStatus;

  // Inventory & active weapon
  slots: WeaponSlotState[];
  activeSlot: number;
  fireCooldown: number;
  reloadTimer: number;
  reloading: boolean;
  recoilAngle: number; // Current barrel climb offset
  recoilBloom: number; // Dynamic accuracy bloom
  recoilKickVisual: number; // Shoulder kick-back visual
  shotCounter: number;
  peeking: boolean;
  peekBlend: number; // 0..1 smooth rise over trench/sandbag berm
  meleeCooldown: number;
  meleeAnimTimer: number;
  triggerHeldLastFrame: boolean;
  fragGrenades: number;
  smokeGrenades: number;
  bandages: number;

  // Bandaging / digging / interactions
  bandageTimer: number;
  healProgress: number;
  healDuration: number;
  healMode: 'none' | 'self' | 'ally';
  healingTargetId: number | null;
  woundZones: Partial<Record<BodyZone, number>>;
  dressedZones: Partial<Record<BodyZone, boolean>>;
  digCooldown: number;
  carryingCrateId: number | null;
  carryingSoldierId: number | null;
  carriedBySoldierId: number | null;
  draggingWounded?: boolean;
  inVehicleId: number | null;
  vehicleSeat: 'passenger' | 'gunner' | 'driver' | null;
  boarding: VehicleBoardingState | null;
  operatingNodeId: number | null;
  aiVisualCarry: 'none' | 'fuel' | 'shell' | 'medical';

  // Procedural animation state
  gaitPhase: number;
  gaitWeight: number;
  leftFootWorld: Vec2;
  rightFootWorld: Vec2;
  leftFootPlant: Vec2;
  rightFootPlant: Vec2;
  leftFootLift: number;
  rightFootLift: number;
  activeSwingFoot: 'left' | 'right';
  torsoLean: number;
  climb: ClimbState;
  climbCooldown?: number;
  pose: SkeletonPose;

  // AI & Squad organization fields
  squadId: number;
  squadRoleOffset: number;
  personality: SoldierPersonality;
  idleGesture: IdleGesture;
  idleGestureTimer: number;
  idleGestureDuration: number;
  idleCooldown: number;
  startleTimer: number;
  pendingReplyText: string;
  pendingReplyTimer: number;
  pendingReplyPriority: number;
  chatPartnerId?: number | null;
  lastCombatTimer?: number;
  mourningTimer?: number;
  surrenderTimer?: number;
  morale: number; // 0..100
  recentLosses: number;
  desertionState: DesertionState;
  executionTargetId: number | null;
  isSpotter?: boolean;
  spotterTimer?: number;
  spotterGlint?: number;
  executionWarningTimer?: number;
  capturedByFaction?: Faction;
  escortById?: number | null;
  aiState: 'advance' | 'hold_cover' | 'suppress' | 'flank' | 'rescue' | 'resupply' | 'ride_ifv' | 'retreat';
  aiTimer: number;
  aiTargetId: number | null;
  aiAnchorX: number;
  aiBarkTimer: number;
  commandCompliance: number; // 0.65..0.95 likelihood to follow officer order
  suppressSpotX: number | null;
  speechText: string;
  speechTimer: number;
  speechPriority: number;
  suppression: number; // 0..1
  mudLevel: number; // 0..1 visual grime
  kills: number;
  gearChecked: boolean;
  bleedCollapseTimer?: number;
  deathCause?: 'bleed' | 'combat';
  deathReason?: string;
  memorial?: MemorialEntry;
}

export interface RagdollNode {
  x: number;
  y: number;
  oldX: number;
  oldY: number;
  radius: number;
  pinned?: boolean;
}

export interface RagdollLink {
  a: number;
  b: number;
  len: number;
  visible: boolean;
}

export interface RagdollBody {
  id: number;
  faction: Faction;
  nodes: RagdollNode[];
  links: RagdollLink[];
  // Standard indices: 0=pelvis,1=chest,2=head,3=lElbow,4=lHand,5=rElbow,6=rHand,7=lKnee,8=lFoot,9=rKnee,10=rFoot
  helmetOn: boolean;
  mudLevel: number;
  bloodPool: number;
  life: number;
  age?: number;
  sleeping?: boolean;
  isSeveredPart: boolean;
  partLabel?: string;
  bleedEmitTimer: number;
}

export interface Projectile {
  id: number;
  ownerId: number;
  faction: Faction;
  weaponId: WeaponId;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  damage: number;
  knockback: number;
  dismemberFactor: number;
  penetrationLeft: number;
  blastRadius: number;
  isArtillery?: boolean;
  isAutocannon?: boolean;
  isTankShell?: boolean;
  isTracer?: boolean;
  isShrapnel?: boolean;
  whizzedPlayer?: boolean;
  targetedDeserterId?: number | null;
  life: number;
  hitIds: number[];
}

export interface Grenade {
  id: number;
  ownerId: number;
  faction: Faction;
  kind: 'frag' | 'smoke';
  x: number;
  y: number;
  vx: number;
  vy: number;
  fuse: number;
  smokeDuration: number;
  detonated: boolean;
}

export interface Vehicle {
  id: number;
  faction: Faction;
  kind: 'ifv' | 'tank';
  callsign: string;
  x: number;
  y: number;
  vx: number;
  angle: number;
  width: number;
  height: number;
  hp: number;
  maxHp: number;
  destroyed: boolean;
  immobilized: boolean;
  repairProgress: number;
  turretAngle: number;
  turretCooldown: number;
  coaxCooldown: number;
  cannonRecoil: number;
  turretAmmo: number;
  maxTurretAmmo: number;
  turretHeat: number;
  fuel: number;
  maxFuel: number;
  rampOpen: number; // 0..1 IFV rear armored ramp door
  hatchOpen: number; // 0..1 Tank turret cupola hatch lid
  targetX: number;
  wheelOffsets: number[];
  wheelYs: number[];
  passengerIds: number[];
  gunnerId: number | null;
  engineSmokeTimer: number;
  waitForPlayerTimer?: number;
}

export interface Drone {
  id: number;
  faction: Faction;
  kind: 'recon' | 'fpv';
  x: number;
  y: number;
  vx: number;
  vy: number;
  hp: number;
  maxHp: number;
  targetX: number;
  targetY: number;
  state: 'patrol' | 'spot' | 'dive' | 'crashing';
  timer: number;
  rotorPhase: number;
  buzzTimer: number;
  alive: boolean;
}

export interface IlluminationFlare {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
  swayPhase: number;
  swayAmp: number;
  smokeTimer: number;
}

export interface WorldLandmark {
  kind:
    | 'barracks'
    | 'watchtower'
    | 'camo_net'
    | 'fuel_tanks'
    | 'gate'
    | 'lamp_post'
    | 'pennant'
    | 'truck_prop'
    | 'cottage'
    | 'chapel'
    | 'well'
    | 'haystack'
    | 'fence'
    | 'tree'
    | 'signpost';
  x: number;
  y: number;
  width: number;
  height: number;
  label?: string;
  lit?: boolean;
  variant?: number;
}

export interface SupplyCrate {
  id: number;
  kind: 'ammo' | 'medical' | 'fortify' | 'fuel' | 'shell';
  x: number;
  y: number;
  vx: number;
  vy: number;
  amount: number;
  maxAmount: number;
  carriedById: number | null;
}

export interface FrontlineNode {
  id: number;
  name: string;
  kind: 'ammo_dump' | 'aid_station' | 'mg_nest' | 'mortar_pit' | 'enemy_hq' | 'fuel_depot' | 'gear_rack';
  faction: Faction;
  x: number;
  y: number;
  ammo: number;
  maxAmmo: number;
  supplies: number;
  maxSupplies: number;
  hp: number;
  maxHp: number;
  operatorId: number | null;
  cooldown: number;
}

export interface Platform {
  id: number;
  x1: number;
  x2: number;
  y: number;
  thickness: number;
  kind: 'bridge' | 'ruin_floor' | 'bunker_roof' | 'sandbag_step';
  oneWay: boolean;
  destructible: boolean;
  hp: number;
}

export interface PropObstacle {
  id: number;
  kind: 'sandbag' | 'wire' | 'tank_trap' | 'wreck' | 'tree_stump' | 'mine';
  x: number;
  y: number;
  width: number;
  height: number;
  hp: number;
  faction?: Faction;
}

export interface BloodDecal {
  x: number;
  y: number;
  radius: number;
  alpha: number;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  life: number;
  maxLife: number;
  kind: 'blood' | 'dirt' | 'spark' | 'smoke' | 'casing' | 'fire' | 'smoke_screen' | 'debris' | 'rain' | 'shrapnel';
  color: string;
  gravityScale: number;
  rot: number;
  vRot: number;
  alpha: number;
}

export interface WarEvent {
  id: number;
  title: string;
  kind: 'artillery' | 'ambush' | 'counterattack' | 'rescue_call' | 'supply_critical' | 'ifv_damaged' | 'victory';
  x: number;
  timer: number;
  duration: number;
}

export interface HitPopup {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
}

export interface ArtilleryStrike {
  x: number;
  warningTimer: number;
  totalWarning: number;
  faction: Faction;
  fired: boolean;
}

export interface BattlefieldMine {
  id: number;
  kind: 'ap_tripwire' | 'at_mine';
  faction: Faction;
  x: number;
  y: number;
  armed: boolean;
  triggerTimer: number; // brief audible click before detonation!
  disarmProgress: number; // 0..1 when AI cautiously disarms
}

export interface LootPickup {
  id: number;
  kind: 'bandage' | 'ammo_mag' | 'leaflet' | 'letter';
  x: number;
  y: number;
  life: number;
  faction?: Faction;
  entryId?: string;
  title?: string;
  text?: string;
  summary?: string;
  body?: string[];
  senderName?: string;
  recipient?: string;
  dateLabel?: string;
}

export interface ActiveNote {
  entryId?: string;
  kind?: 'letter' | 'leaflet';
  title: string;
  text: string;
  summary?: string;
  body?: string[];
  sender?: string;
  recipient?: string;
  dateLabel?: string;
  faction?: Faction;
  timer: number;
  maxTimer: number;
}

export interface DemolitionCharge {
  id: number;
  obstacleId: number;
  x: number;
  y: number;
  timer: number;
  maxTimer: number;
}

export interface MudFootprint {
  x: number;
  y: number;
  alpha: number;
  slope: number;
}

export interface SectorDef {
  id: string;
  name: string;
  startX: number;
  endX: number;
}

export interface PlayerInputState {
  left: boolean;
  right: boolean;
  up: boolean;
  down: boolean;
  sprint: boolean;
  jumpPressed: boolean;
  crouchToggle: boolean;
  proneToggle: boolean;
  fireHeld: boolean;
  firePressed: boolean;
  altFireHeld: boolean;
  reloadPressed: boolean;
  interactPressed: boolean;
  bandagePressed: boolean;
  fragPressed: boolean;
  smokePressed: boolean;
  fragCharging: boolean;
  smokeCharging: boolean;
  grenadeChargePower: number; // 0..1 while charging
  fragReleasePower: number | null; // non-null on release
  smokeReleasePower: number | null;
  meleePressed: boolean;
  callHelpPressed: boolean;
  slotPressed: number | null;
  plantMinePressed?: boolean;
  mouseWorldX: number;
  mouseWorldY: number;
  mouseScreenX: number;
  mouseScreenY: number;
}
