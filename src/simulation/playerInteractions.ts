import { MAP_ZONES, WEAPON_SPECS } from '../core/constants';
import { recordCollectedLeaflet, recordCollectedLetter } from '../core/letterArchive';
import { clamp } from '../core/math';
import type { PlayerInputState, Soldier, SupplyCrate } from '../core/types';
import { saySoldierLine } from './ai';
import { startNextDefenseWave } from './defenseMode';
import type { WorldSimulation } from './worldSim';

export interface PlayerInteractionResult {
  healSelf: boolean;
  healTargetId: number | null;
  boardVehicleId: number | null;
}
export function evaluatePlayerInteractions(
  sim: WorldSimulation,
  player: Soldier,
  input: PlayerInputState
): PlayerInteractionResult {
    const res = { healSelf: false, healTargetId: null as number | null, boardVehicleId: null as number | null };

    // Priority 1: Carrying wounded soldier -> drop or deliver to aid station!
    if (player.carryingSoldierId !== null) {
      const carried = sim.getSoldierById(player.carryingSoldierId);
      const aidStation = sim.nodes.find((n) => n.kind === 'aid_station' && n.faction === 'allies' && Math.abs(n.x - player.x) < 110);
      sim.activePrompt = {
        key: 'E',
        label: aidStation ? '送入救护站' : '放下伤员',
        worldX: player.x,
        worldY: player.y - 68,
      };
      if (input.interactPressed) {
        if (carried) {
          carried.carriedBySoldierId = null;
          carried.x = player.x + player.facing * 20;
          carried.y = sim.terrain.getTerrainY(carried.x);
          if (aidStation) {
            carried.downed = false;
            carried.bleedRate = 0;
            carried.hp = carried.maxHp;
            carried.blood = 100;
            carried.stance = 'stand';
            carried.speechText = '谢了兄弟，我还能打！';
            carried.speechTimer = 3.2;
            sim.tasksCompleted++;
            sim.director.addMomentum(24);
            sim.audio.playActionConfirm(player.x);
          }
        }
        player.carryingSoldierId = null;
      }
      return res;
    }

    // Priority 2: Carrying supply crate -> deliver to frontline node / IFV or drop
    if (player.carryingCrateId !== null) {
      const crate = sim.crates.find((c) => c.id === player.carryingCrateId);
      const targetNode = sim.nodes.find(
        (n) =>
          n.faction === 'allies' &&
          n.x > MAP_ZONES.baseEnd &&
          (crate?.kind === 'ammo' || crate?.kind === 'medical') &&
          Math.abs(n.x - player.x) < 105
      );
      const targetIfv = sim.vehicles.find(
        (v) => v.faction === 'allies' && !v.destroyed && Math.abs(v.x - player.x) < 145
      );

      if (crate?.kind === 'fuel' && targetIfv && targetIfv.fuel < targetIfv.maxFuel) {
        sim.activePrompt = {
          key: 'E',
          label: `为 ${targetIfv.callsign} 加注燃油 (${Math.round(targetIfv.fuel)}%)`,
          worldX: targetIfv.x,
          worldY: targetIfv.y - 72,
        };
        if (input.interactPressed) {
          targetIfv.fuel = targetIfv.maxFuel;
          sim.crates = sim.crates.filter((c) => c.id !== crate.id);
          player.carryingCrateId = null;
          sim.tasksCompleted++;
          if (sim.mode === 'tutorial') sim.tutorialFlags.deliveredFuel = true;
          sim.director.addMomentum(16);
          sim.audio.playRefuelGlug(targetIfv.x);
          saySoldierLine(player, `${targetIfv.callsign} 油箱加满了！`, 2.6, 2);
        }
      } else if (crate?.kind === 'shell' && targetIfv && targetIfv.turretAmmo < targetIfv.maxTurretAmmo) {
        sim.activePrompt = {
          key: 'E',
          label: `为 ${targetIfv.callsign} 装填${targetIfv.kind === 'tank' ? '120mm主炮弹' : '30mm炮弹'}`,
          worldX: targetIfv.x,
          worldY: targetIfv.y - 72,
        };
        if (input.interactPressed) {
          targetIfv.turretAmmo = Math.min(
            targetIfv.maxTurretAmmo,
            targetIfv.turretAmmo + (targetIfv.kind === 'tank' ? 10 : 60)
          );
          sim.crates = sim.crates.filter((c) => c.id !== crate.id);
          player.carryingCrateId = null;
          sim.tasksCompleted++;
          sim.director.addMomentum(18);
          sim.audio.playShellLoadClank(targetIfv.x);
          saySoldierLine(player, `${targetIfv.callsign} 炮弹装好了！`, 2.6, 2);
        }
      } else if (targetNode && crate) {
        sim.activePrompt = {
          key: 'E',
          label: `补给 ${targetNode.name}`,
          worldX: targetNode.x,
          worldY: targetNode.y - 54,
        };
        if (input.interactPressed) {
          targetNode.ammo = Math.min(targetNode.maxAmmo, targetNode.ammo + 120);
          targetNode.supplies = Math.min(targetNode.maxSupplies, targetNode.supplies + 80);
          sim.crates = sim.crates.filter((c) => c.id !== crate.id);
          player.carryingCrateId = null;
          sim.tasksCompleted++;
          sim.director.addMomentum(26);
          sim.audio.playActionConfirm(player.x);
          sim.refillSoldierAmmo(player);
          for (const ally of sim.soldiers) {
            if (ally.alive && !ally.isPlayer && ally.faction === 'allies' && Math.abs(ally.x - targetNode.x) < 280) {
              saySoldierLine(ally, '弹药箱送到了！兄弟们压上去！', 2.8, 3);
              break;
            }
          }
        }
      } else if (targetIfv && crate && (targetIfv.immobilized || targetIfv.hp < targetIfv.maxHp)) {
        sim.activePrompt = {
          key: 'E',
          label: '抢修步战车并补充车载弹药',
          worldX: targetIfv.x,
          worldY: targetIfv.y - 68,
        };
        if (input.interactPressed) {
          targetIfv.immobilized = false;
          targetIfv.hp = Math.min(targetIfv.maxHp, targetIfv.hp + 260);
          targetIfv.turretAmmo = targetIfv.maxTurretAmmo;
          sim.crates = sim.crates.filter((c) => c.id !== crate.id);
          player.carryingCrateId = null;
          sim.tasksCompleted++;
          sim.director.addMomentum(22);
          sim.audio.playActionConfirm(player.x);
        }
      } else {
        sim.activePrompt = { key: 'E', label: '放下物资箱', worldX: player.x, worldY: player.y - 64 };
        if (input.interactPressed && crate) {
          crate.carriedById = null;
          crate.vx = player.facing * 60;
          player.carryingCrateId = null;
        }
      }
      return res;
    }

    // Priority 2.5: Plant demolition charge on Enemy HQ bunker blast door!
    const enemyHq = sim.getEnemyHq();
    if (enemyHq && enemyHq.hp > 0 && !sim.hqChargeActive && !sim.victory && Math.abs(enemyHq.x - player.x) < 165) {
      sim.activePrompt = {
        key: 'E',
        label: '安放爆破炸药 (8s 引爆)',
        worldX: enemyHq.x - 52,
        worldY: enemyHq.y - 74,
      };
      if (input.interactPressed) {
        sim.plantHqCharge();
        return res;
      }
    }

    // Priority 2.6: Accept surrender of nearby enemy soldier kneeling with white flag
    const surrenderedEnemy = sim.soldiers.find(
      (s) =>
        s.alive &&
        s.faction !== player.faction &&
        s.desertionState === 'surrendered' &&
        s.inVehicleId === null &&
        Math.abs(s.x - player.x) < 76
    );
    if (surrenderedEnemy) {
      sim.activePrompt = {
        key: 'E',
        label: '接受投降（缴械俘虏）',
        worldX: surrenderedEnemy.x,
        worldY: surrenderedEnemy.y - 54,
      };
      if (input.interactPressed) {
        sim.acceptSurrender(player, surrenderedEnemy);
        return res;
      }
    }

    // Priority 3: Nearby downed/wounded ally -> [F] bandage or [E] carry
    const woundedAlly = sim.soldiers.find(
      (s) =>
        s.id !== player.id &&
        s.alive &&
        s.faction === 'allies' &&
        s.inVehicleId === null &&
        (s.downed || s.bleedRate > 1.2) &&
        Math.abs(s.x - player.x) < 52
    );
    if (woundedAlly) {
      sim.activePrompt = {
        key: 'F / E',
        label: woundedAlly.downed ? '包扎伤员 / 背起撤离' : '为战友包扎',
        worldX: woundedAlly.x,
        worldY: woundedAlly.y - 42,
      };
      if (input.bandagePressed && player.bandages > 0) {
        res.healTargetId = woundedAlly.id;
        return res;
      }
      if (input.interactPressed && woundedAlly.downed) {
        player.carryingSoldierId = woundedAlly.id;
        woundedAlly.carriedBySoldierId = player.id;
        sim.audio.playActionConfirm(player.x);
        return res;
      }
    }

    // Priority 3.5: Nearby Allied Heavy MG Nest -> rebuild if collapsed/damaged OR mount & fire [E]
    const nearMgNest = sim.nodes.find(
      (n) =>
        n.faction === 'allies' &&
        n.kind === 'mg_nest' &&
        (n.operatorId === null || n.operatorId === player.id) &&
        Math.abs(n.x - player.x) < 78
    );
    if (nearMgNest) {
      if (nearMgNest.hp <= 0) {
        sim.activePrompt = {
          key: 'E',
          label: '重垒沙袋并重建重机枪阵地',
          worldX: nearMgNest.x,
          worldY: nearMgNest.y - 44,
        };
        if (input.interactPressed) {
          nearMgNest.hp = nearMgNest.maxHp;
          nearMgNest.ammo = Math.max(nearMgNest.ammo, 85);
          sim.mgHeat.set(nearMgNest.id, 0);
          sim.tasksCompleted++;
          sim.director.addMomentum(16);
          sim.audio.playDigDirt(nearMgNest.x);
          sim.audio.playActionConfirm(nearMgNest.x);
          saySoldierLine(player, '机枪阵地修好了，重新架起来！', 2.4, 2);
          return res;
        }
      } else {
        sim.activePrompt = {
          key: 'E',
          label: `操作重机枪阵地 (${nearMgNest.ammo}/${nearMgNest.maxAmmo})`,
          worldX: nearMgNest.x,
          worldY: nearMgNest.y - 62,
        };
        if (input.interactPressed) {
          nearMgNest.operatorId = player.id;
          player.operatingNodeId = nearMgNest.id;
          player.stance = 'crouch';
          player.vx = 0;
          sim.audio.playActionConfirm(nearMgNest.x);
          return res;
        }
      }
    }

    // Priority 4: Nearby friendly IFV/Tank -> board [E], hitchhike wave-down, or repair if immobilized
    const nearIfv = sim.vehicles.find(
      (v) => v.faction === 'allies' && !v.destroyed && Math.abs(v.x - player.x) < 165
    );
    if (nearIfv) {
      if (nearIfv.immobilized) {
        sim.activePrompt = {
          key: 'E',
          label: nearIfv.kind === 'tank' ? '抢修受损坦克' : '抢修受损步战车',
          worldX: nearIfv.x,
          worldY: nearIfv.y - 72,
        };
        if (input.interactPressed) {
          nearIfv.repairProgress += 0.5;
          sim.audio.playActionConfirm(nearIfv.x);
          if (nearIfv.repairProgress >= 1) {
            nearIfv.immobilized = false;
            nearIfv.hp = Math.min(nearIfv.maxHp, nearIfv.hp + 200);
            nearIfv.repairProgress = 0;
            sim.tasksCompleted++;
            sim.director.addMomentum(18);
          }
        }
        return res;
      }
      const movingFast = Math.abs(nearIfv.vx) > 25;
      sim.activePrompt = {
        key: 'E',
        label: movingFast
          ? `招手拦停并登上 ${nearIfv.callsign}`
          : `登上 ${nearIfv.callsign} ${nearIfv.kind === 'tank' ? '主战坦克' : '步战车'}`,
        worldX: nearIfv.x - 45,
        worldY: nearIfv.y - 100,
      };
      if (input.interactPressed) {
        nearIfv.waitForPlayerTimer = 3.5;
        res.boardVehicleId = nearIfv.id;
        return res;
      }
    }

    // Priority 5: Nearby supply crate -> pickup [E]
    const nearCrate = sim.crates.find((c) => c.carriedById === null && Math.abs(c.x - player.x) < 48);
    if (nearCrate) {
      const labelMap: Record<SupplyCrate['kind'], string> = {
        ammo: '扛起弹药箱',
        medical: '扛起医疗物资箱',
        fortify: '扛起工兵物资箱',
        fuel: '拎起燃油桶（给战车加油）',
        shell: '扛起炮弹箱（给战车装弹）',
      };
      sim.activePrompt = {
        key: 'E',
        label: labelMap[nearCrate.kind],
        worldX: nearCrate.x,
        worldY: nearCrate.y - 44,
      };
      if (input.interactPressed) {
        nearCrate.carriedById = player.id;
        player.carryingCrateId = nearCrate.id;
        sim.audio.playActionConfirm(player.x);
        return res;
      }
    }

    // Priority 5.5: Armory gear rack (pick up & inspect equipment, choose combat role!)
    const nearRack = sim.nodes.find(
      (n) => n.faction === 'allies' && n.kind === 'gear_rack' && Math.abs(n.x - player.x) < 85
    );
    if (nearRack) {
      sim.activePrompt = {
        key: 'E',
        label: player.gearChecked ? '更换兵种 / 补充弹药装备' : '领取作战装备并选择兵种',
        worldX: nearRack.x,
        worldY: nearRack.y - 52,
      };
      if (input.interactPressed) {
        if (!player.gearChecked) {
          sim.applyPlayerRoleLoadout(sim.selectedPlayerRole, true);
        } else {
          sim.refillSoldierAmmo(player);
          sim.audio.playGearCheck(player.x);
        }
        sim.roleMenuRequest = true;
        return res;
      }
    }

    // Priority 5.8: Fuel Depot -> dispense spare fuel jerrycan
    const nearFuel = sim.nodes.find(
      (n) => n.faction === 'allies' && n.kind === 'fuel_depot' && Math.abs(n.x - player.x) < 82
    );
    if (nearFuel) {
      sim.activePrompt = {
        key: 'E',
        label: '提取备用燃油桶',
        worldX: nearFuel.x,
        worldY: nearFuel.y - 52,
      };
      if (input.interactPressed) {
        const can = sim.spawnCrate('fuel', player.x + player.facing * 12);
        can.carriedById = player.id;
        player.carryingCrateId = can.id;
        sim.audio.playActionConfirm(player.x);
        return res;
      }
    }

    // Priority 6: Nearby ammo dump -> resupply, grab shell box, or skip prep/lull in Defense Mode [E]
    const nearDump = sim.nodes.find(
      (n) => n.faction === 'allies' && n.kind === 'ammo_dump' && n.ammo > 0 && Math.abs(n.x - player.x) < 82
    );
    if (nearDump) {
      const canSkipPrep =
        sim.campaignRoleMode === 'defense' &&
        sim.defenseState !== null &&
        (sim.defenseState.phase === 'prep' || sim.defenseState.phase === 'lull');
      const canGrabShell = !canSkipPrep && nearDump.x < MAP_ZONES.baseEnd;
      sim.activePrompt = {
        key: 'E',
        label: canSkipPrep
          ? '补满弹药并提前迎敌'
          : canGrabShell
          ? '搬运炮弹箱 / 补满弹药'
          : '补充随身弹药与绷带',
        worldX: nearDump.x,
        worldY: nearDump.y - 44,
      };
      if (input.interactPressed) {
        sim.refillSoldierAmmo(player);
        if (canSkipPrep) {
          startNextDefenseWave(sim);
        } else if (canGrabShell) {
          const box = sim.spawnCrate('shell', player.x + player.facing * 14);
          box.carriedById = player.id;
          player.carryingCrateId = box.id;
        }
        sim.audio.playActionConfirm(player.x);
      }
    }

    // Priority 6.2: Disarm nearby armed landmine / tripwire [E]
    if (!sim.activePrompt) {
      const nearMine = sim.mines.find((m) => m.armed && m.triggerTimer <= 0 && Math.abs(m.x - player.x) < 48);
      if (nearMine) {
        sim.activePrompt = {
          key: 'E',
          label: nearMine.kind === 'at_mine' ? '拆除反坦克地雷' : '剪断绊线地雷',
          worldX: nearMine.x,
          worldY: nearMine.y - 32,
        };
        if (input.interactPressed) {
          nearMine.armed = false;
          sim.tasksCompleted++;
          sim.director.addMomentum(10);
          sim.audio.playActionConfirm(nearMine.x);
          saySoldierLine(player, nearMine.kind === 'at_mine' ? '反坦克雷拆好了，安全！' : '绊线剪断了！', 2.2, 2);
          return res;
        }
      }
    }

    // Priority 6.3: Pick up battlefield loot (bandage, ammo_mag, propaganda leaflet, or fallen comrade's letter) [E]
    if (!sim.activePrompt) {
      const nearLootIdx = sim.pickups.findIndex((pk) => Math.abs(pk.x - player.x) < 46);
      if (nearLootIdx >= 0) {
        const pk = sim.pickups[nearLootIdx];
        const label =
          pk.kind === 'bandage'
            ? '拾取急救绷带 (+1)'
            : pk.kind === 'ammo_mag'
            ? '拾取补充弹匣 (+1 弹匣)'
            : pk.kind === 'leaflet'
            ? `阅读空投传单 · ${pk.title ?? '阵地告示'}`
            : `收起${pk.senderName ?? '战友'}未寄出的家书`;
        sim.activePrompt = {
          key: 'E',
          label,
          worldX: pk.x,
          worldY: pk.y - 28,
        };
        if (input.interactPressed) {
          if (pk.kind === 'bandage') {
            player.bandages += 1;
          } else if (pk.kind === 'ammo_mag') {
            const slot = player.slots[player.activeSlot];
            if (slot && slot.weaponId !== 'shovel') {
              slot.reserveAmmo += WEAPON_SPECS[slot.weaponId].magSize;
            } else {
              const firstGun = player.slots.find((sl) => sl.weaponId !== 'shovel');
              if (firstGun) firstGun.reserveAmmo += WEAPON_SPECS[firstGun.weaponId].magSize;
            }
          } else if (pk.kind === 'leaflet') {
            sim.leafletsRead += 1;
            const lfBody = pk.body && pk.body.length > 0 ? pk.body : pk.text ? [pk.text] : [];
            const lfTitle = pk.title ?? '战场空投传单';
            const lfSummary = pk.summary ?? (pk.text ?? '').slice(0, 42);
            sim.activeNote = {
              entryId: pk.entryId,
              kind: 'leaflet',
              title: lfTitle,
              text: pk.text ?? lfBody.join('\n\n'),
              summary: lfSummary,
              body: lfBody,
              faction: pk.faction,
              timer: 11,
              maxTimer: 11,
            };
            if (lfBody.length > 0) {
              recordCollectedLeaflet({
                id: pk.entryId ?? `${pk.faction ?? 'enemies'}:${lfTitle}`,
                faction: pk.faction ?? 'enemies',
                title: lfTitle,
                summary: lfSummary,
                body: lfBody,
              });
            }
          } else if (pk.kind === 'letter') {
            sim.lettersCollected += 1;
            const body = pk.body && pk.body.length > 0 ? pk.body : pk.text ? [pk.text] : [];
            const sender = pk.senderName ?? '战友';
            const title = pk.body && pk.body.length > 0 && pk.title ? pk.title : `${sender}未寄出的家书`;
            const summary = pk.summary ?? (pk.text ?? '').slice(0, 42);
            const faction = pk.faction ?? 'allies';
            sim.activeNote = {
              entryId: pk.entryId,
              kind: 'letter',
              title,
              text: pk.text ?? body.join('\n\n'),
              summary,
              body,
              sender,
              recipient: pk.recipient,
              dateLabel: pk.dateLabel,
              faction,
              timer: 12,
              maxTimer: 12,
            };
            if (body.length > 0) {
              recordCollectedLetter({
                id: pk.entryId ?? `${sender}:${title}:${(pk.text ?? '').slice(0, 20)}`,
                faction,
                title,
                sender,
                recipient: pk.recipient ?? '家人',
                dateLabel: pk.dateLabel ?? '前线来信',
                summary,
                body,
                fallenSoldierName: sender,
              });
            }
            saySoldierLine(player, '收好了……等打完一定替你寄回去。', 3.0, 3);
          }
          sim.pickups.splice(nearLootIdx, 1);
          sim.audio.playActionConfirm(pk.x);
          return res;
        }
      }
    }

    // Priority 6.34: Field wrench repair on damaged/immobilized friendly armor OR defense fortifications [E]
    if (!sim.activePrompt && sim.defenseState && (sim.defenseState.phase === 'prep' || sim.defenseState.phase === 'lull')) {
      const dmgMg = sim.nodes.find(
        (n) => n.kind === 'mg_nest' && n.faction === 'allies' && n.hp < n.maxHp && Math.abs(n.x - player.x) < 76
      );
      if (dmgMg) {
        sim.activePrompt = {
          key: 'E',
          label: `加固重机枪阵地 (${Math.round(dmgMg.hp)}/${dmgMg.maxHp})`,
          worldX: dmgMg.x,
          worldY: dmgMg.y - 54,
        };
        if (input.interactPressed) {
          dmgMg.hp = Math.min(dmgMg.maxHp, dmgMg.hp + 95);
          dmgMg.ammo = Math.min(dmgMg.maxAmmo, dmgMg.ammo + 60);
          sim.tasksCompleted++;
          sim.audio.playWrenchClank(dmgMg.x);
          saySoldierLine(player, '沙袋补齐了，机枪弹药也压满！', 2.4, 2);
          return res;
        }
      }
      const dmgBag = sim.terrain.obstacles.find(
        (o) => o.kind === 'sandbag' && o.hp < 180 && Math.abs(o.x - player.x) < 58
      );
      if (dmgBag) {
        sim.activePrompt = {
          key: 'E',
          label: '修补掩体沙袋',
          worldX: dmgBag.x,
          worldY: dmgBag.y - 32,
        };
        if (input.interactPressed) {
          dmgBag.hp = Math.min(220, dmgBag.hp + 90);
          sim.tasksCompleted++;
          sim.audio.playActionConfirm(dmgBag.x);
          return res;
        }
      }
    }

    if (!sim.activePrompt) {
      const brokenVeh = sim.vehicles.find(
        (v) =>
          v.faction === 'allies' &&
          !v.destroyed &&
          (v.immobilized || v.hp < v.maxHp * 0.85) &&
          Math.abs(v.x - player.x) < v.width * 0.52 + 34
      );
      if (brokenVeh) {
        const pct = Math.round(clamp(brokenVeh.repairProgress, 0, 1) * 100);
        sim.activePrompt = {
          key: 'E',
          label: brokenVeh.immobilized ? `扳手抢修履带 (${pct}%)` : `现场抢修装甲 (${pct}%)`,
          worldX: brokenVeh.x,
          worldY: brokenVeh.y - 72,
        };
        if (input.interactPressed) {
          sim.repairVehicleStep(brokenVeh, player);
          return res;
        }
      }
    }

    // Priority 6.37: Plant demolition charge (Bangalore / satchel) on barbed wire or tank traps [E]
    if (!sim.activePrompt) {
      const blockObs = sim.terrain.obstacles.find(
        (o) =>
          (o.kind === 'wire' || o.kind === 'tank_trap') &&
          o.hp > 0 &&
          Math.abs(o.x - player.x) < 58 &&
          !sim.demolitionCharges.some((dc) => dc.obstacleId === o.id)
      );
      if (blockObs) {
        sim.activePrompt = {
          key: 'E',
          label: blockObs.kind === 'wire' ? '安放爆破筒炸开铁丝网' : '安放炸药破拆拒马',
          worldX: blockObs.x,
          worldY: blockObs.y - 36,
        };
        if (input.interactPressed) {
          sim.plantDemolitionCharge(blockObs.id, blockObs.x, blockObs.y, player.role);
          saySoldierLine(
            player,
            player.role === 'sapper' ? '工兵快引信安好了！两秒起爆，闪开！' : '炸药安好了！三秒后起爆，往后闪！',
            2.4,
            3
          );
          return res;
        }
      }
    }

    // Priority 6.4: Request red artillery signal flare beside a living allied officer (restrained, zero HUD skill bar!)
    if (
      !sim.activePrompt &&
      sim.mode === 'campaign' &&
      player.x > 13200 &&
      sim.supportCooldown <= 0
    ) {
      const nearOfficer = sim.soldiers.find(
        (s) =>
          s.alive &&
          !s.isPlayer &&
          !s.downed &&
          s.faction === 'allies' &&
          s.role === 'officer' &&
          s.inVehicleId === null &&
          Math.abs(s.x - player.x) < 120
      );
      if (nearOfficer) {
        sim.activePrompt = {
          key: 'E',
          label: '发射红星信号弹 · 请求炮火支援',
          worldX: nearOfficer.x,
          worldY: nearOfficer.y - 68,
        };
        if (input.interactPressed) {
          sim.callSupportFlare(nearOfficer, 480);
          return res;
        }
      }
    }

    // Priority 6.5: Build quick sandbag barricade using the entrenching shovel!
    const activeWep = player.slots[player.activeSlot]?.weaponId;
    if (!sim.activePrompt && activeWep === 'shovel' && player.onGround && player.digCooldown <= 0) {
      const buildX = player.x + player.facing * 30;
      const crowded = sim.terrain.obstacles.some(
        (o) => o.kind === 'sandbag' && Math.abs(o.x - buildX) < 36
      );
      if (!crowded) {
        sim.activePrompt = {
          key: 'E',
          label: '堆筑简易沙袋掩体',
          worldX: buildX,
          worldY: sim.terrain.getTerrainY(buildX) - 36,
        };
        if (input.interactPressed) {
          player.digCooldown = 1.6;
          const by = sim.terrain.getTerrainY(buildX);
          sim.terrain.obstacles.push({
            id: Date.now() % 1000000 + Math.floor(Math.random() * 1000),
            kind: 'sandbag',
            x: buildX,
            y: by,
            width: 40,
            height: 22,
            hp: 260,
          });
          // Cap total sandbags so prolonged battles never hurt performance
          const sandbags = sim.terrain.obstacles.filter((o) => o.kind === 'sandbag');
          if (sandbags.length > 42) {
            const dropId = sandbags[0].id;
            sim.terrain.obstacles = sim.terrain.obstacles.filter((o) => o.id !== dropId);
          }
          sim.spawnDirtParticles(buildX, by, 10);
          sim.audio.playDigDirt(buildX);
          sim.audio.playActionConfirm(buildX);
          saySoldierLine(player, '沙袋垒好了，先顶住！', 2.2, 2);
          return res;
        }
      }
    }

    // Self bandage [F]
    if (input.bandagePressed && player.bandages > 0 && (player.bleedRate > 0 || player.hp < player.maxHp)) {
      res.healSelf = true;
    }

    return res;
  }
