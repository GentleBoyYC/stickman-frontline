import { describe, expect, it } from 'vitest';
import { BattlefieldAudio } from '../src/audio/soundEngine';
import { createGrenade } from '../src/entities/interactables';
import { buildLoadoutForRole, createSoldier } from '../src/entities/soldier';
import { updateSoldierSkeleton } from '../src/entities/skeleton';
import { createTank } from '../src/entities/vehicles';
import { computeSoldierAI } from '../src/simulation/ai';
import { WorldSimulation } from '../src/simulation/worldSim';
import { BattlefieldTerrain } from '../src/world/terrain';

describe('Role Differentiation, Emergency Instincts, Officer Orders, Desertion & Execution Rules', () => {
  it('makes MG gunners go prone for suppressing fire, yet sprint away if a grenade lands at their feet', () => {
    const terrain = new BattlefieldTerrain(1944);
    const mg = createSoldier({
      faction: 'allies',
      role: 'mg_gunner',
      x: 2000,
      y: terrain.getTerrainY(2000),
    });
    const enemy = createSoldier({
      faction: 'enemies',
      role: 'rifleman',
      x: 2320,
      y: terrain.getTerrainY(2320),
    });

    // Normal open-ground engagement: MG gunner drops prone to deploy bipod and suppress!
    const normalDecision = computeSoldierAI(
      mg,
      [mg, enemy],
      [],
      [],
      [],
      [],
      [],
      terrain,
      2200,
      null,
      0.05
    );
    expect(mg.stance).toBe('prone');
    expect(normalDecision.intent.moveX).toBe(0);

    // Emergency override: live frag grenade drops 35px right next to the prone MG gunner!
    const liveFrag = createGrenade(enemy.id, 'enemies', 'frag', 2035, mg.y - 4, 0, 0);
    const panicDecision = computeSoldierAI(
      mg,
      [mg, enemy],
      [],
      [],
      [liveFrag],
      [],
      [],
      terrain,
      2200,
      null,
      0.05
    );
    expect(mg.stance).toBe('stand');
    expect(panicDecision.intent.sprint).toBe(true);
    expect(panicDecision.intent.moveX).toBe(-1); // Scrambles away from grenade!
    expect(mg.speechText).toContain('手雷');
  });

  it('has officers issue retreat/charge orders based on battlefield odds and soldiers obey them', () => {
    const terrain = new BattlefieldTerrain(1944);
    const officer = createSoldier({
      faction: 'allies',
      role: 'officer',
      x: 8000,
      y: terrain.getTerrainY(8000),
    });
    officer.aiTimer = 0;

    const rifleman = createSoldier({
      faction: 'allies',
      role: 'rifleman',
      x: 8090,
      y: terrain.getTerrainY(8090),
    });
    rifleman.commandCompliance = 0.95;

    // Outnumbered by an enemy tank + enemy squad with zero friendly AT!
    const enemyTank = createTank('enemies', 8420, terrain, '黑铁-07', 8000);
    const e1 = createSoldier({ faction: 'enemies', role: 'assault', x: 8350, y: terrain.getTerrainY(8350) });
    const e2 = createSoldier({ faction: 'enemies', role: 'rifleman', x: 8400, y: terrain.getTerrainY(8400) });
    const e3 = createSoldier({ faction: 'enemies', role: 'mg_gunner', x: 8460, y: terrain.getTerrainY(8460) });

    const officerDecision = computeSoldierAI(
      officer,
      [officer, rifleman, e1, e2, e3],
      [enemyTank],
      [],
      [],
      [],
      [],
      terrain,
      8200,
      null,
      0.05
    );

    expect(officerDecision.issuedOrder).toBeDefined();
    expect(officerDecision.issuedOrder?.order).toBe('retreat');

    const riflemanDecision = computeSoldierAI(
      rifleman,
      [officer, rifleman, e1, e2, e3],
      [enemyTank],
      [],
      [],
      [],
      [],
      terrain,
      8200,
      officerDecision.issuedOrder!,
      0.05
    );
    expect(riflemanDecision.intent.moveX).toBe(-1); // Falls back in obedience to officer!
    expect(riflemanDecision.intent.sprint).toBe(true);
  });

  it('produces emotional dying pleas when soldiers are downed', () => {
    const terrain = new BattlefieldTerrain(1944);
    const downed = createSoldier({
      faction: 'allies',
      role: 'rifleman',
      x: 9000,
      y: terrain.getTerrainY(9000),
    });
    downed.downed = true;
    downed.aiBarkTimer = 0;

    computeSoldierAI(downed, [downed], [], [], [], [], [], terrain, 9000, null, 0.05);
    expect(downed.speechText.length).toBeGreaterThan(2);
    expect(downed.speechPriority).toBeGreaterThanOrEqual(3);
  });

  it('causes morale break (fleeing or surrendering) after severe casualties and lets officers execute deserters', () => {
    const terrain = new BattlefieldTerrain(1944);
    // Pick a soldier whose id satisfies (id * 17) % 10 < 3 so deterministic break roll triggers
    let panicker = createSoldier({ faction: 'allies', role: 'rifleman', x: 8500, y: terrain.getTerrainY(8500) });
    while ((panicker.id * 17) % 10 >= 3) {
      panicker = createSoldier({ faction: 'allies', role: 'rifleman', x: 8500, y: terrain.getTerrainY(8500) });
    }
    panicker.morale = 12;
    panicker.recentLosses = 3;

    const officer = createSoldier({ faction: 'allies', role: 'officer', x: 8640, y: terrain.getTerrainY(8640) });

    // Deserter breaks and flees toward rear
    const fleeDecision = computeSoldierAI(
      panicker,
      [panicker, officer],
      [],
      [],
      [],
      [],
      [],
      terrain,
      8600,
      null,
      0.05
    );
    expect(panicker.desertionState).toBe('fleeing');
    expect(fleeDecision.intent.moveX).toBe(-1);
    expect(fleeDecision.intent.sprint).toBe(true);

    // Officer spots the deserter: first issues verbal warning + 1.65s aim telegraph, THEN executes!
    const warnDecision = computeSoldierAI(
      officer,
      [panicker, officer],
      [],
      [],
      [],
      [],
      [],
      terrain,
      8600,
      null,
      0.05
    );
    expect(warnDecision.executionTargetId).toBe(panicker.id);
    expect(warnDecision.firePressed).toBe(false);
    expect(panicker.executionWarningTimer).toBeGreaterThan(0);

    // Exhaust the 1.65s warning telegraph -> officer executes deserter
    panicker.executionWarningTimer = 0;
    const execDecision = computeSoldierAI(
      officer,
      [panicker, officer],
      [],
      [],
      [],
      [],
      [],
      terrain,
      8600,
      null,
      0.05
    );
    expect(execDecision.executionTargetId).toBe(panicker.id);
    expect(execDecision.firePressed).toBe(true);
  });

  it('enforces exact friendly-fire rules: loyal allies cannot be hit, stray shots miss deserters, and crosshair-targeted deserters get hit', () => {
    const audio = new BattlefieldAudio();
    const sim = new WorldSimulation(audio, 1944);
    const player = sim.getPlayer()!;
    // Equip player since campaign starts unarmed until visiting the Armory Gear Rack
    player.slots = buildLoadoutForRole('assault', true);
    player.gearChecked = true;
    player.limbs.helmetOn = true;
    player.fragGrenades = 2;
    player.smokeGrenades = 2;
    player.bandages = 3;
    expect(player).toBeDefined();

    // Isolate test actors cleanly at flat staging ground
    const loyalAlly = sim.spawnSoldier('allies', 'rifleman', player.x + 120, undefined, false, 1);
    loyalAlly.desertionState = 'normal';
    const deserter = sim.spawnSoldier('allies', 'rifleman', player.x + 210, undefined, false, 1);
    deserter.desertionState = 'surrendered';

    const makeInput = (mouseX: number, mouseY: number, fire: boolean) => ({
      left: false,
      right: false,
      up: false,
      down: false,
      sprint: false,
      jumpPressed: false,
      crouchToggle: false,
      proneToggle: false,
      fireHeld: fire,
      firePressed: fire,
      altFireHeld: false,
      reloadPressed: false,
      interactPressed: false,
      bandagePressed: false,
      fragPressed: false,
      smokePressed: false,
      fragCharging: false,
      smokeCharging: false,
      grenadeChargePower: 0,
      fragReleasePower: null,
      smokeReleasePower: null,
      meleePressed: false,
      callHelpPressed: false,
      slotPressed: null,
      mouseWorldX: mouseX,
      mouseWorldY: mouseY,
      mouseScreenX: 640,
      mouseScreenY: 360,
    });

    const loyalInitialHp = loyalAlly.hp;
    const deserterInitialHp = deserter.hp;

    // 1. Place crosshair DIRECTLY on loyal teammate and shoot -> loyal teammate must stay 100% unharmed!
    player.fireCooldown = 0;
    sim.step(makeInput(loyalAlly.pose.chest.x, loyalAlly.pose.chest.y, true), 0.016, 1280, 720);
    for (let i = 0; i < 12; i++) {
      sim.step(makeInput(loyalAlly.pose.chest.x, loyalAlly.pose.chest.y, false), 0.016, 1280, 720);
    }
    expect(loyalAlly.hp).toBe(loyalInitialHp);

    // 2. Shoot past deserter with crosshair placed FAR to the right (aiming at an enemy) -> stray bullet MUST NOT hit deserter!
    player.fireCooldown = 0;
    player.recoilAngle = 0;
    player.recoilBloom = 0;
    sim.step(makeInput(deserter.x + 380, deserter.pose.chest.y, true), 0.016, 1280, 720);
    for (let i = 0; i < 16; i++) {
      sim.step(makeInput(deserter.x + 380, deserter.pose.chest.y, false), 0.016, 1280, 720);
    }
    expect(deserter.hp).toBe(deserterInitialHp);

    // 3. Place crosshair DIRECTLY onto deserter's body and shoot -> deserter IS hit!
    player.fireCooldown = 0;
    player.recoilAngle = 0;
    player.recoilBloom = 0;
    sim.step(makeInput(deserter.pose.chest.x, deserter.pose.chest.y, true), 0.016, 1280, 720);
    for (let i = 0; i < 15; i++) {
      sim.step(makeInput(deserter.pose.chest.x, deserter.pose.chest.y, false), 0.016, 1280, 720);
    }
    expect(deserter.hp).toBeLessThan(deserterInitialHp);
  });

  it('prevents MG gunners from shooting blindly into a sandbag or berm in front of their muzzle and peeks up instead', () => {
    const terrain = new BattlefieldTerrain(1944);
    const mg = createSoldier({
      faction: 'allies',
      role: 'mg_gunner',
      x: 2000,
      y: terrain.getTerrainY(2000),
    });
    mg.stance = 'prone';
    // Lower muzzle as if prone behind a sandbag right in front of MG (x=2045)
    mg.pose.muzzlePos = { x: 2028, y: mg.y - 8 };
    const sandbagY = terrain.getTerrainY(2045);
    terrain.obstacles.push({
      id: 9999,
      kind: 'sandbag',
      x: 2045,
      y: sandbagY,
      width: 40,
      height: 22,
      hp: 340,
    });

    const enemy = createSoldier({
      faction: 'enemies',
      role: 'rifleman',
      x: 2320,
      y: terrain.getTerrainY(2320),
    });

    const decision = computeSoldierAI(
      mg,
      [mg, enemy],
      [],
      [],
      [],
      [],
      [],
      terrain,
      2200,
      null,
      0.05
    );
    // Must NOT shoot into the sandbag right in front of its barrel; rises to crouch to peek over!
    expect(decision.firePressed).toBe(false);
    expect(decision.fireHeld).toBe(false);
    expect(mg.stance).toBe('crouch');
  });

  it('supports player trench peeking, close-quarters melee shove, variable grenade throw power, and bullet whiz suppression', () => {
    const audio = new BattlefieldAudio();
    const sim = new WorldSimulation(audio, 1944);
    const player = sim.getPlayer()!;
    // Equip player since campaign starts unarmed until visiting the Armory Gear Rack
    player.slots = buildLoadoutForRole('assault', true);
    player.gearChecked = true;
    player.limbs.helmetOn = true;
    player.fragGrenades = 2;
    player.smokeGrenades = 2;
    player.bandages = 3;
    player.stance = 'crouch';

    // Carve trench right under player so player is in cover
    sim.terrain.carveTrenchStructure(player.x, 1, 90, 48, false);
    player.y = sim.terrain.getTerrainY(player.x);

    const makeInput = (overrides: Record<string, unknown> = {}) => ({
      left: false,
      right: false,
      up: false,
      down: false,
      sprint: false,
      jumpPressed: false,
      crouchToggle: false,
      proneToggle: false,
      fireHeld: false,
      firePressed: false,
      altFireHeld: false,
      reloadPressed: false,
      interactPressed: false,
      bandagePressed: false,
      fragPressed: false,
      smokePressed: false,
      fragCharging: false,
      smokeCharging: false,
      grenadeChargePower: 0,
      fragReleasePower: null,
      smokeReleasePower: null,
      meleePressed: false,
      callHelpPressed: false,
      slotPressed: null,
      mouseWorldX: player.x + 240,
      mouseWorldY: player.y - 35,
      mouseScreenX: 780,
      mouseScreenY: 330,
      ...overrides,
    });

    // 1. Ducking vs Peeking over cover with RMB
    for (let i = 0; i < 15; i++) sim.step(makeInput({ altFireHeld: false }), 0.02, 1280, 720);
    const duckedChestY = player.pose.chest.y;
    for (let i = 0; i < 15; i++) sim.step(makeInput({ altFireHeld: true }), 0.02, 1280, 720);
    const peekingChestY = player.pose.chest.y;
    expect(player.peeking).toBe(true);
    expect(peekingChestY).toBeLessThan(duckedChestY - 4); // Higher up (smaller Y) when peeking!

    // 2. Melee shove knocks back and stuns close enemy
    const closeEnemy = sim.spawnSoldier('enemies', 'rifleman', player.x + 34, undefined, false, 100);
    closeEnemy.y = player.y;
    const enemyHpBefore = closeEnemy.hp;
    sim.step(makeInput({ meleePressed: true }), 0.02, 1280, 720);
    expect(closeEnemy.hp).toBeLessThan(enemyHpBefore);
    expect(closeEnemy.hitStunTimer).toBeGreaterThan(0.2);

    // 3. Grenade charge power scales throw speed
    sim.step(makeInput({ fragPressed: true, fragReleasePower: 0.2 }), 0.02, 1280, 720);
    const playerFragsAfterShort = sim.grenades.filter((g) => g.ownerId === player.id);
    const shortFrag = playerFragsAfterShort[playerFragsAfterShort.length - 1];
    sim.step(makeInput({ fragPressed: true, fragReleasePower: 1.0 }), 0.02, 1280, 720);
    const playerFragsAfterLong = sim.grenades.filter((g) => g.ownerId === player.id);
    const longFrag = playerFragsAfterLong[playerFragsAfterLong.length - 1];
    expect(Math.abs(longFrag.vx)).toBeGreaterThan(Math.abs(shortFrag.vx) + 180);

    // 4. Enemy bullet passing near player triggers whiz & suppression
    player.suppression = 0;
    sim.projectiles.push({
      id: 88888,
      ownerId: closeEnemy.id,
      faction: 'enemies',
      weaponId: 'lmg',
      x: player.pose.head.x + 15,
      y: player.pose.head.y - 18,
      prevX: player.pose.head.x + 40,
      prevY: player.pose.head.y - 18,
      vx: -1400,
      vy: 0,
      damage: 40,
      knockback: 120,
      dismemberFactor: 0.2,
      penetrationLeft: 0,
      blastRadius: 0,
      isTracer: true,
      life: 1,
      hitIds: [],
    });
    sim.step(makeInput(), 0.016, 1280, 720);
    expect(player.suppression).toBeGreaterThan(0.15);
  });

  it('animates idle human gestures (like smoking ember / helmet adjust) and startle flinch on calm soldiers', () => {
    const terrain = new BattlefieldTerrain(1944);
    const vet = createSoldier({
      faction: 'allies',
      role: 'rifleman',
      x: 1500,
      y: terrain.getTerrainY(1500),
    });
    vet.personality = 'veteran';
    vet.idleGesture = 'smoke_ember';
    vet.idleGestureTimer = 0.8;
    vet.idleGestureDuration = 3.2;

    const buddy = createSoldier({
      faction: 'allies',
      role: 'rifleman',
      x: 1545,
      y: terrain.getTerrainY(1545),
    });
    buddy.pendingReplyText = '凑合抽两口吧。';
    buddy.pendingReplyTimer = 0.02;

    // Step buddy AI to deliver conversational reply
    computeSoldierAI(buddy, [vet, buddy], [], [], [], [], [], terrain, 12800, null, 0.05);
    expect(buddy.speechText).toBe('凑合抽两口吧。');

    // Verify smoke_ember sets ember glow position on skeleton pose
    updateSoldierSkeleton(vet, terrain, 0.016);
    expect(vet.pose.smokeEmberPos).toBeDefined();
  });

  it('allows both allied and enemy forces to accept surrenders, disarm POWs, stop shooting them, and march them to the captor rear', () => {
    const audio = new BattlefieldAudio();
    const sim = new WorldSimulation(audio, 1944);
    const player = sim.getPlayer()!;
    player.x = 2000;
    player.y = sim.terrain.getTerrainY(2000);

    // 1. Allied player accepts surrendered enemy soldier -> disarmed POW walking left (allied rear)
    const enemySurr = sim.spawnSoldier('enemies', 'rifleman', 2040, undefined, false, 199);
    enemySurr.desertionState = 'surrendered';
    enemySurr.stance = 'crouch';
    const tasksBefore = sim.tasksCompleted;
    sim.acceptSurrender(player, enemySurr);
    expect(enemySurr.desertionState).toBe('captured');
    expect(enemySurr.capturedByFaction).toBe('allies');
    expect(enemySurr.slots.length).toBe(0);
    expect(sim.tasksCompleted).toBe(tasksBefore + 1);

    const powMove = computeSoldierAI(enemySurr, [player, enemySurr], [], [], [], [], [], sim.terrain, 30000, null, 0.05);
    expect(powMove.intent.moveX).toBeLessThan(0);

    // 2. Enemy AI accepts surrendered allied soldier -> disarmed POW walking right (enemy rear)
    const enemyCaptor = createSoldier({
      faction: 'enemies',
      role: 'rifleman',
      x: 5000,
      y: sim.terrain.getTerrainY(5000),
    });
    const allySurr = createSoldier({
      faction: 'allies',
      role: 'rifleman',
      x: 5032,
      y: sim.terrain.getTerrainY(5032),
    });
    allySurr.desertionState = 'surrendered';
    const aiCapture = computeSoldierAI(enemyCaptor, [enemyCaptor, allySurr], [], [], [], [], [], sim.terrain, 30000, null, 0.05);
    expect(aiCapture.acceptedSurrenderId).toBe(allySurr.id);
    expect(aiCapture.firePressed).toBe(false);

    sim.acceptSurrender(enemyCaptor, allySurr);
    expect(allySurr.desertionState).toBe('captured');
    expect(allySurr.capturedByFaction).toBe('enemies');
    expect(allySurr.slots.length).toBe(0);

    const allyPowMove = computeSoldierAI(allySurr, [enemyCaptor, allySurr], [], [], [], [], [], sim.terrain, 30000, null, 0.05);
    expect(allyPowMove.intent.moveX).toBeGreaterThan(0);
  });

  it('prompts suppressed or wounded AI soldiers to board non-full friendly tanks while leaving a spare seat for the player', () => {
    const audio = new BattlefieldAudio();
    const sim = new WorldSimulation(audio, 1944);
    const tank = sim.vehicles.find((v) => v.faction === 'allies' && v.kind === 'tank')!;
    tank.x = 18000;
    tank.vx = 0;
    tank.passengerIds = [];

    const rifleman = createSoldier({
      faction: 'allies',
      role: 'rifleman',
      x: tank.x - 128,
      y: sim.terrain.getTerrainY(tank.x - 128),
    });
    rifleman.suppression = 0.72;
    rifleman.hp = 48;

    const decBoard = computeSoldierAI(rifleman, [rifleman], [tank], [], [], [], [], sim.terrain, 30000, null, 0.05);
    expect(decBoard.boardVehicleId).toBe(tank.id);

    // When tank already holds 3 AI passengers, leave spare seat for player instead of boarding!
    tank.passengerIds = [901, 902, 903];
    const decFull = computeSoldierAI(rifleman, [rifleman], [tank], [], [], [], [], sim.terrain, 30000, null, 0.05);
    expect(decFull.boardVehicleId).toBeNull();
  });
});
