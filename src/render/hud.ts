import { SECTORS, WEAPON_SPECS, WORLD_WIDTH } from '../core/constants';
import { clamp } from '../core/math';
import { loadCampaignProgress } from '../core/campaignProgress';
import { loadCheckpoint, CHECKPOINT_MILESTONES, type CampaignCheckpoint } from '../core/checkpoint';
import {
  isFullscreenActive,
  isFullscreenSupported,
  onFullscreenChange,
  toggleFullscreen,
  tryEnterFullscreen,
} from '../core/fullscreen';
import { loadMemorialWall } from '../core/memorialWall';
import {
  loadCollectedLeaflets,
  loadCollectedLetters,
  type CollectedLeafletRecord,
  type CollectedLetterRecord,
} from '../core/letterArchive';
import type { GameMode, GameSettings } from '../core/settings';
import type { CampaignRoleMode, MapTheme, PlayerNation, SoldierRole } from '../core/types';
import { formatPromptHtml } from '../input/touchGlyphs';
import { TUTORIAL_STEPS, type WorldSimulation } from '../simulation/worldSim';
import { FACTION_META, getNationalFlagSvg, resolveVisualFaction } from './flags';
import { PROLOGUE_DURATION } from '../prologue/prologueRenderer';

export interface HUDCallbacks {
  onStartMode: (mode: GameMode, nation?: PlayerNation, roleMode?: CampaignRoleMode, mapTheme?: MapTheme) => void;
  onPreviewMapTheme?: (mapTheme: MapTheme) => void;
  onSelectRole?: (role: SoldierRole) => void;
  onContinueCheckpoint: (cp: CampaignCheckpoint) => void;
  onSettingsChanged: (settings: GameSettings) => void;
  onContinueAfterDeath: () => void;
  onRestartMode: () => void;
  onReturnToMenu: () => void;
  onRangeRefill: () => void;
  onRangeToggleVehicle: () => void;
  onSkipTutorial: () => void;
  onSelectWeaponSlot: (idx: number) => void;
  onOpenPrologue?: () => void;
  onClosePrologue?: () => void;
  onPrologueTogglePause?: () => void;
  onPrologueReplay?: () => void;
  onPrologueSeek?: (t: number) => void;
}

export class BattlefieldHUD {
  private root: HTMLElement;
  private titleVisible = true;
  private pauseVisible = false;
  private settingsVisible = false;
  private trainingMenuOpen = false;
  private redIronMenuOpen = false;
  private chapterMenuOpen = false;
  private prologueVisible = false;
  private archiveVisible = false;
  private archiveTab: 'wall' | 'letters' | 'leaflets' = 'wall';
  private roleVisible = false;
  private noteExpanded = false;
  private readonly isTouchCapable: boolean;
  private lastNoteKey = '';
  private currentNoteData: {
    kind: 'letter' | 'leaflet';
    faction: 'allies' | 'enemies';
    title: string;
    sender: string;
    recipient: string;
    dateLabel: string;
    summary: string;
    body: string[];
  } | null = null;
  private selectedMapTheme: MapTheme = 'rain';
  private settings: GameSettings;
  private controlsVisible = true;
  private lastSlotsKey = '';
  private lastTutDotsKey = '';
  private lastFallenKey = '';
  private lastNationKey = '';
  private lastHud = new Map<string, string | boolean>();
  private dom!: {
    topBar: HTMLElement | null;
    vitals: HTMLElement | null;
    weapons: HTMLElement | null;
    keys: HTMLElement | null;
    rangeBar: HTMLElement | null;
    frontStrip: HTMLElement | null;
    sector: HTMLElement | null;
    toggleVehBtn: HTMLElement | null;
    frontPlayer: HTMLElement | null;
    frontClash: HTMLElement | null;
    frontIfv: HTMLElement | null;
    frontHq: HTMLElement | null;
    tutCard: HTMLElement | null;
    tutStepTag: HTMLElement | null;
    tutTitle: HTMLElement | null;
    tutHint: HTMLElement | null;
    tutDots: HTMLElement | null;
    event: HTMLElement | null;
    deathOverlay: HTMLElement | null;
    victoryOverlay: HTMLElement | null;
    victoryEyebrow: HTMLElement | null;
    victoryTitle: HTMLElement | null;
    victorySub: HTMLElement | null;
    victoryStats: HTMLElement | null;
    victoryFallen: HTMLElement | null;
    vFallenList: HTMLElement | null;
    restartBtn: HTMLElement | null;
    vTime: HTMLElement | null;
    vAllies: HTMLElement | null;
    vEnemies: HTMLElement | null;
    vArmor: HTMLElement | null;
    vTasks: HTMLElement | null;
    memorialName: HTMLElement | null;
    memorialDates: HTMLElement | null;
    memorialCause: HTMLElement | null;
    memorialHint: HTMLElement | null;
    hpFill: HTMLElement | null;
    stance: HTMLElement | null;
    bleed: HTMLElement | null;
    limbs: HTMLElement | null;
    ammo: HTMLElement | null;
    slots: HTMLElement | null;
    tactical: HTMLElement | null;
    prologueOverlay: HTMLElement | null;
    prologueCanvas: HTMLCanvasElement | null;
    prologueAct: HTMLElement | null;
    prologueFill: HTMLElement | null;
    prologueTime: HTMLElement | null;
    prologuePlayBtn: HTMLElement | null;
    prologueMuteBtn: HTMLElement | null;
    prologueEndActions: HTMLElement | null;
    noteToast: HTMLElement | null;
    noteToastTitle: HTMLElement | null;
    noteToastSummary: HTMLElement | null;
    noteModal: HTMLElement | null;
  };
  private callbacks: HUDCallbacks | null = null;

  constructor(root: HTMLElement, initialSettings: GameSettings) {
    this.root = root;
    this.settings = { ...initialSettings };
    this.controlsVisible = initialSettings.showKeyHints;
    this.isTouchCapable =
      typeof window !== 'undefined' &&
      (('ontouchstart' in window && navigator.maxTouchPoints > 0) ||
        (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches));

    this.root.innerHTML = `
      <div class="hud-top-bar" id="hud-top-bar">
        <div class="sector-label" id="hud-sector">后方主基地</div>
        <div class="front-strip" id="front-strip">
          <span class="front-flag front-flag-left" id="front-flag-left" title="${FACTION_META.allies.name}">${getNationalFlagSvg('allies', 20, 13)}</span>
          <div class="front-line-track" id="front-track">
            <span class="track-tick" style="left: 7%" title="基地"><i>基地</i></span>
            <span class="track-tick" style="left: 18%" title="村落"><i>村落</i></span>
            <span class="track-tick" style="left: 35%" title="河谷"><i>河谷</i></span>
            <span class="track-tick" style="left: 73%" title="前线"><i>前线</i></span>
            <span class="track-tick" style="left: 98%" title="总部"><i>总部</i></span>
            <div class="front-hq-dot" id="front-hq" title="敌军总指挥部 · ${FACTION_META.enemies.name}"></div>
            <div class="front-clash-dot" id="front-clash"></div>
            <div class="front-ifv-dot" id="front-ifv"></div>
            <div class="front-player-dot" id="front-player"></div>
          </div>
          <span class="front-flag front-flag-right" id="front-flag-right" title="${FACTION_META.enemies.name}">${getNationalFlagSvg('enemies', 20, 13)}</span>
        </div>
        <div class="hud-top-actions">
          <button type="button" class="hud-btn-mini" id="btn-hud-fullscreen" title="全屏切换">全屏</button>
          <button type="button" class="hud-btn-mini" id="btn-hud-mute" title="静音切换">音效: 开</button>
          <button type="button" class="hud-btn-mini" id="btn-hud-settings" title="设置">设置</button>
          <button type="button" class="hud-btn-mini" id="btn-hud-menu" title="菜单 (Esc)">菜单</button>
        </div>
      </div>

      <div class="hud-range-bar hidden" id="hud-range-bar">
        <button class="hud-btn-mini" id="btn-range-refill">补给弹药/油料</button>
        <button class="hud-btn-mini" id="btn-range-toggle-veh">切换靶车: 坦克</button>
        <button class="hud-btn-mini" id="btn-range-reset">重置靶场</button>
      </div>

      <div class="hud-tutorial-card hidden" id="hud-tutorial-card">
        <div class="tut-header">
          <span class="tut-step-tag" id="tut-step-tag">指引 1 / 8</span>
          <div class="tut-dots" id="tut-dots"></div>
          <button class="hud-btn-mini" id="btn-tut-skip">跳过</button>
        </div>
        <div class="tut-title" id="tut-title"></div>
        <div class="tut-hint" id="tut-hint"></div>
      </div>

      <div class="hud-event-banner" id="hud-event"></div>

      <div class="hud-bottom-left" id="hud-vitals">
        <div class="hp-row">
          <span class="vital-tag" id="hud-stance">站姿</span>
          <div class="hp-bar-bg"><div class="hp-bar-fill" id="hud-hp-fill"></div></div>
          <span class="bleed-tag" id="hud-bleed"></span>
        </div>
        <div class="limb-row" id="hud-limbs"></div>
      </div>

      <div class="hud-bottom-right" id="hud-weapons">
        <div class="ammo-readout" id="hud-ammo"></div>
        <div class="slots-strip" id="hud-slots"></div>
        <div class="tactical-strip" id="hud-tactical"></div>
      </div>

      <div class="hud-keys-strip ${this.controlsVisible ? '' : 'hidden'}" id="hud-keys">
        A/D 移动 · W/Space 跳 · C 蹲(右键探头) · Z 趴 · E 登车/整备/受降 · F 包扎 · X 近战 · G 手雷 · Q 烟雾 · V 呼喊 · Ctrl+滚轮缩放 · 0 重置 · [H] 隐藏 · [Esc] 菜单
      </div>

      <div class="overlay-memorial hidden" id="death-overlay">
        <div class="memorial-content">
          <div class="memorial-name" id="memorial-name"></div>
          <div class="memorial-rule"></div>
          <div class="memorial-dates" id="memorial-dates"></div>
          <div class="memorial-cause" id="memorial-cause"></div>
        </div>
        <div class="memorial-hint" id="memorial-hint">${this.isTouchCapable ? '轻触屏幕继续' : '按 [空格] 或点击继续'}</div>
      </div>

      <div class="overlay-victory hidden" id="victory-overlay">
        <div class="victory-card">
          <div class="victory-eyebrow" id="victory-eyebrow">敌军总指挥部已摧毁</div>
          <h2 class="victory-title" id="victory-title">战役胜利</h2>
          <p class="victory-sub" id="victory-sub">前线硝烟暂歇，幸存的战友在雨中抬头望向远方</p>
          <div class="victory-stats" id="victory-stats">
            <div class="v-stat"><span class="v-label">耗时</span><span class="v-val" id="v-time">00:00</span></div>
            <div class="v-stat"><span class="v-label">我军阵亡</span><span class="v-val" id="v-allies">0</span></div>
            <div class="v-stat"><span class="v-label">敌军阵亡</span><span class="v-val" id="v-enemies">0</span></div>
            <div class="v-stat"><span class="v-label">摧毁装甲</span><span class="v-val" id="v-armor">0</span></div>
            <div class="v-stat"><span class="v-label">完成支援</span><span class="v-val" id="v-tasks">0</span></div>
          </div>
          <div class="victory-fallen hidden" id="victory-fallen">
            <div class="v-fallen-title">本局阵亡将士</div>
            <div class="v-fallen-list" id="v-fallen-list"></div>
          </div>
          <div class="menu-row-btns">
            <button class="btn-start" id="btn-restart">重新开战</button>
            <button class="btn-secondary hidden" id="btn-victory-rediron">赤铁联邦视角</button>
            <button class="btn-secondary" id="btn-victory-range">前往训练场</button>
            <button class="btn-secondary" id="btn-victory-menu">返回主菜单</button>
          </div>
        </div>
      </div>

      <div class="overlay-title" id="title-overlay">
        <div class="title-card">
          <div class="title-emblem">前线纪实 · 火柴人战线：泥泞与硝烟</div>
          <h1 class="title-carved-h1" aria-label="STICKMAN WORLD WAR">
            <img id="menu-carved-title" class="menu-carved-title" src="./brand/stickman-world-war-logo-stacked.png" alt="STICKMAN WORLD WAR" draggable="false" />
          </h1>
          <p class="title-sub">绵延战线与冷雨之间，你只是大时代炮火中的一员</p>

          <div class="menu-stack" id="menu-main-panel">
            <button class="btn-menu-primary hidden" id="btn-continue-checkpoint">继续战役</button>
            <button class="btn-menu-primary" id="btn-mode-campaign">新战役 · 青原共和国</button>
            <button class="btn-menu-item" id="btn-menu-chapters">章节直达</button>
            <button class="btn-menu-item btn-menu-locked" id="btn-mode-rediron" disabled>赤铁联邦战役（通关青原解锁）</button>
            <button class="btn-menu-item" id="btn-menu-map-theme">战场天候：冷雨夜</button>
            <button class="btn-menu-item" id="btn-open-prologue">序幕动画</button>
            <button class="btn-menu-item" id="btn-open-archive">灰石档案</button>
            <button class="btn-menu-item" id="btn-menu-training">训练</button>
            <button class="btn-menu-item" id="btn-open-settings">设置</button>
            <button class="btn-menu-item" id="btn-menu-fullscreen">全屏显示</button>
          </div>

          <div class="menu-stack hidden" id="menu-chapter-panel">
            ${CHECKPOINT_MILESTONES.map(
              (m, idx) =>
                `<button class="btn-menu-item" data-chapter-idx="${idx}">第 ${idx + 1} 段 · ${m.name}</button>`
            ).join('')}
            <button class="btn-menu-ghost" id="btn-chapter-back">返回</button>
          </div>

          <div class="menu-stack hidden" id="menu-training-panel">
            <button class="btn-menu-primary" id="btn-mode-range">训练场</button>
            <button class="btn-menu-item" id="btn-mode-tutorial">新手指引</button>
            <button class="btn-menu-ghost" id="btn-training-back">返回</button>
          </div>

          <div class="menu-stack hidden" id="menu-rediron-panel">
            <button class="btn-menu-primary" id="btn-rediron-offense">进攻 · 反攻灰石</button>
            <button class="btn-menu-item btn-menu-rediron" id="btn-rediron-defense">防守 · 死守东岸（4波）</button>
            <button class="btn-menu-item" id="btn-map-theme-slot">战场天候：冷雨夜</button>
            <button class="btn-menu-ghost" id="btn-rediron-back">返回</button>
          </div>
        </div>
      </div>

      <div class="overlay-modal hidden" id="pause-overlay">
        <div class="modal-card">
          <button type="button" class="modal-close-x" id="btn-pause-close-x" aria-label="关闭">×</button>
          <h2 class="modal-title">暂停菜单</h2>
          <div class="menu-stack">
            <button class="btn-menu-primary" id="btn-pause-resume">继续</button>
            <button class="btn-menu-item" id="btn-pause-restart">重新开始</button>
            <button class="btn-menu-item" id="btn-pause-settings">设置</button>
            <button class="btn-menu-ghost" id="btn-pause-menu">返回主菜单</button>
          </div>
        </div>
      </div>

      <div class="overlay-modal hidden" id="settings-overlay">
        <div class="modal-card settings-card">
          <button type="button" class="modal-close-x" id="btn-settings-close-x" aria-label="关闭">×</button>
          <h2 class="modal-title">设置</h2>
          <div class="settings-grid">
            <div class="setting-row">
              <span>主音量</span>
              <div class="setting-control">
                <input type="range" id="set-volume" min="0" max="100" step="1" />
                <span class="setting-val" id="set-volume-val">65%</span>
              </div>
            </div>
            <div class="setting-row">
              <span>静音</span>
              <button type="button" class="toggle-btn" id="set-mute">关</button>
            </div>
            <div class="setting-row">
              <span>行军军歌</span>
              <button type="button" class="toggle-btn" id="set-music">开</button>
            </div>
            <div class="setting-row">
              <span>屏幕震动</span>
              <div class="setting-control">
                <input type="range" id="set-shake" min="0" max="150" step="5" />
                <span class="setting-val" id="set-shake-val">100%</span>
              </div>
            </div>
            <div class="setting-row">
              <span>操作提示条</span>
              <button type="button" class="toggle-btn" id="set-hints">开</button>
            </div>
            <div class="setting-row">
              <span>流血与断肢效果</span>
              <button type="button" class="toggle-btn" id="set-gore">开</button>
            </div>
            <div class="setting-row">
              <span>画质档位</span>
              <button type="button" class="toggle-btn active" id="set-quality">高</button>
            </div>
            <div class="setting-row">
              <span>渲染分辨率</span>
              <button type="button" class="toggle-btn active" id="set-render-scale">原生</button>
            </div>
            <div class="setting-row">
              <span>渲染引擎</span>
              <button type="button" class="toggle-btn active" id="set-renderer">自动</button>
            </div>
            <div class="setting-row">
              <span>全屏显示</span>
              <button type="button" class="toggle-btn" id="set-fullscreen">开启</button>
            </div>
          </div>
          <div class="settings-hint hidden" id="set-fullscreen-hint">当前浏览器不支持网页全屏，请点「分享 → 添加到主屏幕」后打开体验全屏。</div>
          <div class="modal-footer">
            <button type="button" class="btn-start" id="btn-settings-close">完成</button>
          </div>
        </div>
      </div>

      <div class="overlay-modal hidden" id="archive-overlay">
        <div class="modal-card archive-card">
          <button type="button" class="modal-close-x" id="btn-archive-close-x" aria-label="关闭">×</button>
          <h2 class="modal-title">灰石档案 · 双国与纪念墙</h2>
          <div class="archive-nations">
            <div class="archive-nation-card">
              <div class="archive-flag-wrap">${getNationalFlagSvg('allies', 72, 48)}</div>
              <div class="archive-nation-name">${FACTION_META.allies.name}</div>
              <div class="archive-nation-desc">界河西岸农工业共和国 · 榆树村与灰石镇所在地。因国防担忧冻结了旧约过境通道。</div>
            </div>
            <div class="archive-nation-card">
              <div class="archive-flag-wrap">${getNationalFlagSvg('enemies', 72, 48)}</div>
              <div class="archive-nation-name">${FACTION_META.enemies.name}</div>
              <div class="archive-nation-desc">界河东岸重工业矿业联邦 · 矿脉衰竭与寒冬逼迫其冒险越过灰石河谷。</div>
            </div>
          </div>
          <div class="archive-tabs">
            <button type="button" class="archive-tab active" id="tab-archive-wall">阵亡纪念墙</button>
            <button type="button" class="archive-tab" id="tab-archive-letters">收集的家书</button>
            <button type="button" class="archive-tab" id="tab-archive-leaflets">空投传单</button>
          </div>
          <div id="archive-wall-pane">
            <div class="archive-wall-header">永久阵亡纪念墙（跨局保留 · 2026.12.19）</div>
            <div class="archive-wall-list" id="archive-wall-list"></div>
          </div>
          <div id="archive-letters-pane" class="hidden">
            <div class="archive-wall-header">未寄出的前线家书（点击可展开全文阅读）</div>
            <div class="archive-wall-list" id="archive-letters-list"></div>
          </div>
          <div id="archive-leaflets-pane" class="hidden">
            <div class="archive-wall-header">收集的战场空投传单（点击可展开全文）</div>
            <div class="archive-wall-list" id="archive-leaflets-list"></div>
          </div>
          <div class="modal-footer">
            <button class="btn-start" id="btn-archive-close">返回</button>
          </div>
        </div>
      </div>

      <div class="rotate-device-overlay" id="rotate-device-overlay">
        <div class="rotate-card">
          <div class="rotate-icon">↻</div>
          <strong>请横屏游玩</strong>
          <span>将设备旋转至横向，以获得完整战线视野与触控操作体验。</span>
        </div>
      </div>

      <button type="button" class="note-toast hidden" id="note-toast">
        <div class="note-toast-meta">
          <span class="note-toast-title" id="note-toast-title"></span>
          <span class="note-toast-hint">${this.isTouchCapable ? '点按展开阅读' : '[L] 展开阅读'}</span>
        </div>
        <div class="note-toast-summary" id="note-toast-summary"></div>
      </button>

      <div class="overlay-modal hidden" id="note-modal">
        <div class="letter-paper" id="letter-paper">
          <div class="letter-seal" id="letter-seal">青原</div>
          <div class="letter-header">
            <h2 class="letter-title" id="letter-title"></h2>
            <div class="letter-meta-row">
              <span id="letter-sender"></span>
              <span id="letter-date"></span>
            </div>
            <div class="letter-recipient" id="letter-recipient"></div>
          </div>
          <div class="letter-body" id="letter-body"></div>
          <div class="letter-footer">
            <button type="button" class="letter-close-btn" id="btn-note-close">${this.isTouchCapable ? '收起信纸' : '收起信纸 [L / Esc]'}</button>
          </div>
        </div>
      </div>

      <div class="overlay-modal hidden" id="role-overlay">
        <div class="modal-card role-card-modal">
          <button type="button" class="modal-close-x" id="btn-role-close-x" aria-label="关闭">×</button>
          <h2 class="modal-title">军械棚 · 选择作战兵种</h2>
          <div class="role-grid" id="role-grid">
            <button type="button" class="role-pick" data-role="assault">
              <strong>突击兵</strong>
              <span>突击步枪 / 步枪 / 手枪 / 工兵铲</span>
              <em>标准均衡配置 · 3绷带 2雷 2烟</em>
            </button>
            <button type="button" class="role-pick" data-role="mg_gunner">
              <strong>重机枪手</strong>
              <span>轻机枪 / 手枪 / 工兵铲</span>
              <em>伏卧与蹲姿后坐力更稳 · 火力压制</em>
            </button>
            <button type="button" class="role-pick" data-role="medic">
              <strong>战地医疗兵</strong>
              <span>冲锋枪 / 手枪 / 工兵铲</span>
              <em>包扎救援提速 55% · 6绷带 3烟</em>
            </button>
            <button type="button" class="role-pick" data-role="at_specialist">
              <strong>反坦克手</strong>
              <span>冲锋枪 / 火箭筒(5发) / 工兵铲</span>
              <em>专克坦克与堡垒 · 3手雷</em>
            </button>
            <button type="button" class="role-pick" data-role="sapper">
              <strong>排雷工兵</strong>
              <span>步枪 / 手枪 / 工兵铲</span>
              <em>快挖战壕 · 2次扳手修车 · 2.2s爆破筒</em>
            </button>
          </div>
          <div class="modal-footer">
            <button class="btn-secondary" id="btn-role-close">保持当前兵种</button>
          </div>
        </div>
      </div>

      <div class="overlay-prologue hidden" id="prologue-overlay">
        <canvas id="prologue-canvas"></canvas>
        <div class="prologue-top">
          <span class="prologue-act-tag" id="prologue-act">序章 · 灰石档案</span>
          <button class="hud-btn-mini prologue-skip-btn" id="btn-prologue-skip">跳过 (Esc)</button>
        </div>
        <div class="prologue-end hidden" id="prologue-end-actions">
          <button class="btn-menu-primary" id="btn-prologue-campaign">进入战役</button>
          <button class="btn-menu-item" id="btn-prologue-end-replay">重播序幕</button>
          <button class="btn-menu-ghost" id="btn-prologue-end-menu">返回主菜单</button>
        </div>
        <div class="prologue-bar">
          <button class="hud-btn-mini" id="btn-prologue-play">暂停</button>
          <button class="hud-btn-mini" id="btn-prologue-replay">重播</button>
          <div class="prologue-progress" id="prologue-progress" title="点击跳转">
            <div class="prologue-fill" id="prologue-fill"></div>
          </div>
          <span class="prologue-time" id="prologue-time">00:00 / 01:02</span>
          <button class="hud-btn-mini" id="btn-prologue-mute">声音: 开</button>
        </div>
      </div>
    `;

    const q = (sel: string) => this.root.querySelector(sel) as HTMLElement | null;
    this.dom = {
      topBar: q('#hud-top-bar'),
      vitals: q('#hud-vitals'),
      weapons: q('#hud-weapons'),
      keys: q('#hud-keys'),
      rangeBar: q('#hud-range-bar'),
      frontStrip: q('#front-strip'),
      sector: q('#hud-sector'),
      toggleVehBtn: q('#btn-range-toggle-veh'),
      frontPlayer: q('#front-player'),
      frontClash: q('#front-clash'),
      frontIfv: q('#front-ifv'),
      frontHq: q('#front-hq'),
      tutCard: q('#hud-tutorial-card'),
      tutStepTag: q('#tut-step-tag'),
      tutTitle: q('#tut-title'),
      tutHint: q('#tut-hint'),
      tutDots: q('#tut-dots'),
      event: q('#hud-event'),
      deathOverlay: q('#death-overlay'),
      victoryOverlay: q('#victory-overlay'),
      victoryEyebrow: q('#victory-eyebrow'),
      victoryTitle: q('#victory-title'),
      victorySub: q('#victory-sub'),
      victoryStats: q('#victory-stats'),
      victoryFallen: q('#victory-fallen'),
      vFallenList: q('#v-fallen-list'),
      restartBtn: q('#btn-restart'),
      vTime: q('#v-time'),
      vAllies: q('#v-allies'),
      vEnemies: q('#v-enemies'),
      vArmor: q('#v-armor'),
      vTasks: q('#v-tasks'),
      memorialName: q('#memorial-name'),
      memorialDates: q('#memorial-dates'),
      memorialCause: q('#memorial-cause'),
      memorialHint: q('#memorial-hint'),
      hpFill: q('#hud-hp-fill'),
      stance: q('#hud-stance'),
      bleed: q('#hud-bleed'),
      limbs: q('#hud-limbs'),
      ammo: q('#hud-ammo'),
      slots: q('#hud-slots'),
      tactical: q('#hud-tactical'),
      prologueOverlay: q('#prologue-overlay'),
      prologueCanvas: q('#prologue-canvas') as HTMLCanvasElement | null,
      prologueAct: q('#prologue-act'),
      prologueFill: q('#prologue-fill'),
      prologueTime: q('#prologue-time'),
      prologuePlayBtn: q('#btn-prologue-play'),
      prologueMuteBtn: q('#btn-prologue-mute'),
      prologueEndActions: q('#prologue-end-actions'),
      noteToast: q('#note-toast'),
      noteToastTitle: q('#note-toast-title'),
      noteToastSummary: q('#note-toast-summary'),
      noteModal: q('#note-modal'),
    };
    this.syncSettingsControls();
  }

  private setText(key: string, el: HTMLElement | null, val: string): void {
    if (!el || this.lastHud.get(key) === val) return;
    this.lastHud.set(key, val);
    el.textContent = val;
  }

  private setRichText(key: string, el: HTMLElement | null, val: string): void {
    const cacheKey = `r:${key}:${this.isTouchCapable ? 1 : 0}`;
    if (!el || this.lastHud.get(cacheKey) === val) return;
    this.lastHud.set(cacheKey, val);
    if (this.isTouchCapable) {
      el.innerHTML = formatPromptHtml(val, true);
    } else {
      el.textContent = val;
    }
  }

  private setToggle(key: string, el: HTMLElement | null, cls: string, flag: boolean): void {
    if (!el || this.lastHud.get(key) === flag) return;
    this.lastHud.set(key, flag);
    el.classList.toggle(cls, flag);
  }

  private setStyle(key: string, el: HTMLElement | null, prop: 'left' | 'width' | 'display' | 'backgroundColor', val: string): void {
    if (!el || this.lastHud.get(key) === val) return;
    this.lastHud.set(key, val);
    el.style[prop] = val;
  }

  public bindCallbacks(cb: HUDCallbacks): void {
    this.callbacks = cb;

    const launchMode = (
      mode: GameMode,
      nation: PlayerNation = 'qingyuan',
      roleMode: CampaignRoleMode = 'offense',
      mapTheme: MapTheme = 'rain'
    ) => {
      this.titleVisible = false;
      this.pauseVisible = false;
      this.settingsVisible = false;
      this.trainingMenuOpen = false;
      this.redIronMenuOpen = false;
      this.chapterMenuOpen = false;
      this.roleVisible = false;
      this.lastSlotsKey = '';
      this.lastNationKey = '';
      this.root.querySelector('#title-overlay')?.classList.add('hidden');
      this.root.querySelector('#pause-overlay')?.classList.add('hidden');
      this.root.querySelector('#settings-overlay')?.classList.add('hidden');
      this.root.querySelector('#victory-overlay')?.classList.add('hidden');
      this.root.querySelector('#role-overlay')?.classList.add('hidden');
      this.root.querySelector('#menu-rediron-panel')?.classList.add('hidden');
      this.root.querySelector('#menu-chapter-panel')?.classList.add('hidden');
      this.root.querySelector('#menu-main-panel')?.classList.remove('hidden');
      if (this.isTouchCapable) void tryEnterFullscreen();
      cb.onStartMode(mode, nation, roleMode, mapTheme);
    };

    // Main Menu & Training Submenu
    try {
      const savedTheme = typeof localStorage !== 'undefined' ? localStorage.getItem('stickman_frontline_map_theme_v1') : null;
      this.selectedMapTheme = savedTheme === 'winter' ? 'winter' : 'rain';
    } catch {
      this.selectedMapTheme = 'rain';
    }
    this.syncMapThemeButtons();
    cb.onPreviewMapTheme?.(this.selectedMapTheme);

    const toggleMapTheme = () => {
      this.selectedMapTheme = this.selectedMapTheme === 'rain' ? 'winter' : 'rain';
      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem('stickman_frontline_map_theme_v1', this.selectedMapTheme);
        }
      } catch {
        // ignore storage errors
      }
      this.syncMapThemeButtons();
      cb.onPreviewMapTheme?.(this.selectedMapTheme);
    };
    this.root.querySelector('#btn-menu-map-theme')?.addEventListener('click', toggleMapTheme);
    this.root.querySelector('#btn-map-theme-slot')?.addEventListener('click', toggleMapTheme);

    this.syncCheckpointButton();
    this.syncRedIronButton();
    this.root.querySelector('#btn-continue-checkpoint')?.addEventListener('click', () => {
      const cp = loadCheckpoint();
      if (!cp) return;
      this.titleVisible = false;
      this.pauseVisible = false;
      this.settingsVisible = false;
      this.trainingMenuOpen = false;
      this.roleVisible = false;
      this.lastSlotsKey = '';
      this.lastNationKey = '';
      this.root.querySelector('#title-overlay')?.classList.add('hidden');
      this.root.querySelector('#pause-overlay')?.classList.add('hidden');
      this.root.querySelector('#settings-overlay')?.classList.add('hidden');
      this.root.querySelector('#victory-overlay')?.classList.add('hidden');
      this.root.querySelector('#role-overlay')?.classList.add('hidden');
      if (this.isTouchCapable) void tryEnterFullscreen();
      cb.onContinueCheckpoint(cp);
    });
    this.root.querySelector('#btn-menu-chapters')?.addEventListener('click', () => {
      this.chapterMenuOpen = true;
      this.root.querySelector('#menu-main-panel')?.classList.add('hidden');
      this.root.querySelector('#menu-chapter-panel')?.classList.remove('hidden');
    });
    this.root.querySelector('#btn-chapter-back')?.addEventListener('click', () => {
      this.chapterMenuOpen = false;
      this.root.querySelector('#menu-chapter-panel')?.classList.add('hidden');
      this.root.querySelector('#menu-main-panel')?.classList.remove('hidden');
    });
    this.root.querySelector('#menu-chapter-panel')?.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement | null)?.closest('[data-chapter-idx]') as HTMLElement | null;
      if (!btn) return;
      const m = CHECKPOINT_MILESTONES[Number(btn.dataset.chapterIdx)];
      if (!m) return;
      this.titleVisible = false;
      this.chapterMenuOpen = false;
      this.lastSlotsKey = '';
      this.lastNationKey = '';
      this.root.querySelector('#title-overlay')?.classList.add('hidden');
      this.root.querySelector('#menu-chapter-panel')?.classList.add('hidden');
      this.root.querySelector('#menu-main-panel')?.classList.remove('hidden');
      if (this.isTouchCapable) void tryEnterFullscreen();
      cb.onContinueCheckpoint({
        sectorId: m.id,
        sectorName: m.name,
        playerNation: 'qingyuan',
        mapTheme: this.selectedMapTheme,
        playerX: m.x,
        frontlineX: Math.max(m.x + 1200, 30800),
        elapsedTime: 0,
        warKillsAllies: 0,
        warKillsEnemies: 0,
        enemyVehiclesDestroyed: 0,
        tasksCompleted: 0,
        fallenPlayerNames: [],
        savedAt: Date.now(),
      });
    });

    this.root.querySelector('#btn-mode-campaign')?.addEventListener('click', () => launchMode('campaign', 'qingyuan', 'offense', this.selectedMapTheme));
    this.root.querySelector('#btn-mode-rediron')?.addEventListener('click', () => {
      if (!loadCampaignProgress().qingyuanCleared) return;
      this.redIronMenuOpen = true;
      this.root.querySelector('#menu-main-panel')?.classList.add('hidden');
      this.root.querySelector('#menu-rediron-panel')?.classList.remove('hidden');
    });
    this.root.querySelector('#btn-rediron-offense')?.addEventListener('click', () => launchMode('campaign', 'rediron', 'offense', this.selectedMapTheme));
    this.root.querySelector('#btn-rediron-defense')?.addEventListener('click', () => launchMode('campaign', 'rediron', 'defense', this.selectedMapTheme));
    this.root.querySelector('#btn-rediron-back')?.addEventListener('click', () => {
      this.redIronMenuOpen = false;
      this.root.querySelector('#menu-rediron-panel')?.classList.add('hidden');
      this.root.querySelector('#menu-main-panel')?.classList.remove('hidden');
    });
    this.root.querySelector('#btn-victory-rediron')?.addEventListener('click', () => launchMode('campaign', 'rediron', 'offense', this.selectedMapTheme));
    this.root.querySelector('#role-grid')?.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement | null)?.closest('[data-role]') as HTMLElement | null;
      if (!btn) return;
      const role = btn.dataset.role as SoldierRole;
      if (role) {
        cb.onSelectRole?.(role);
        this.lastSlotsKey = '';
      }
      this.roleVisible = false;
      this.root.querySelector('#role-overlay')?.classList.add('hidden');
    });
    const closeRole = () => {
      this.roleVisible = false;
      this.root.querySelector('#role-overlay')?.classList.add('hidden');
    };
    this.root.querySelector('#btn-role-close')?.addEventListener('click', closeRole);
    this.root.querySelector('#btn-role-close-x')?.addEventListener('click', closeRole);
    this.root.querySelector('#role-overlay')?.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) closeRole();
    });
    this.root.querySelector('#btn-mode-range')?.addEventListener('click', () => launchMode('training_range'));
    this.root.querySelector('#btn-mode-tutorial')?.addEventListener('click', () => launchMode('tutorial'));

    const closePrologue = () => {
      this.prologueVisible = false;
      this.dom.prologueOverlay?.classList.add('hidden');
      this.dom.prologueEndActions?.classList.add('hidden');
      cb.onClosePrologue?.();
    };
    this.root.querySelector('#btn-open-prologue')?.addEventListener('click', () => {
      this.prologueVisible = true;
      this.dom.prologueEndActions?.classList.add('hidden');
      this.dom.prologueOverlay?.classList.remove('hidden');
      cb.onOpenPrologue?.();
    });
    const renderArchiveWall = () => {
      const listEl = this.root.querySelector('#archive-wall-list');
      if (!listEl) return;
      const entries = loadMemorialWall();
      if (entries.length === 0) {
        listEl.innerHTML = '<div class="archive-empty">名册尚空——愿他们平安归乡。</div>';
        return;
      }
      listEl.innerHTML = entries
        .map(
          (e) =>
            `<div class="archive-wall-row"><strong>${e.faction === 'enemies' ? '赤铁' : '青原'} · ${e.name}</strong><span>${e.birthDate} — ${e.deathDate}（${e.age}岁）</span><em>${e.distanceMeters}m 处阵亡</em></div>`
        )
        .join('');
    };
    const renderArchiveLetters = () => {
      const listEl = this.root.querySelector('#archive-letters-list');
      if (!listEl) return;
      const letters = loadCollectedLetters();
      if (letters.length === 0) {
        listEl.innerHTML = `<div class="archive-empty">${formatPromptHtml('尚未拾取任何家书——在战场上靠近信封按 [E] 收集。', this.isTouchCapable)}</div>`;
        return;
      }
      listEl.innerHTML = letters
        .map(
          (l, idx) =>
            `<button type="button" class="archive-letter-row" data-letter-idx="${idx}"><strong>${l.faction === 'enemies' ? '赤铁' : '青原'} · ${l.title}</strong><span>${l.summary}</span><em>${l.fallenSoldierName ? `自 ${l.fallenSoldierName} 遗物收起 · ` : ''}${l.sender} · ${l.dateLabel}</em></button>`
        )
        .join('');
    };
    const renderArchiveLeaflets = () => {
      const listEl = this.root.querySelector('#archive-leaflets-list');
      if (!listEl) return;
      const leaflets = loadCollectedLeaflets();
      if (leaflets.length === 0) {
        listEl.innerHTML = '<div class="archive-empty">尚未收集任何传单——留意侦察机空投的飘落纸片。</div>';
        return;
      }
      listEl.innerHTML = leaflets
        .map(
          (lf, idx) =>
            `<button type="button" class="archive-letter-row" data-leaflet-idx="${idx}"><strong>${lf.faction === 'enemies' ? '赤铁' : '青原'} · ${lf.title}</strong><span>${lf.summary}</span><em>战场空投印刷件</em></button>`
        )
        .join('');
    };
    const syncArchiveTab = () => {
      const isWall = this.archiveTab === 'wall';
      const isLetters = this.archiveTab === 'letters';
      const isLeaflets = this.archiveTab === 'leaflets';
      this.root.querySelector('#tab-archive-wall')?.classList.toggle('active', isWall);
      this.root.querySelector('#tab-archive-letters')?.classList.toggle('active', isLetters);
      this.root.querySelector('#tab-archive-leaflets')?.classList.toggle('active', isLeaflets);
      this.root.querySelector('#archive-wall-pane')?.classList.toggle('hidden', !isWall);
      this.root.querySelector('#archive-letters-pane')?.classList.toggle('hidden', !isLetters);
      this.root.querySelector('#archive-leaflets-pane')?.classList.toggle('hidden', !isLeaflets);
      if (isWall) renderArchiveWall();
      else if (isLetters) renderArchiveLetters();
      else renderArchiveLeaflets();
    };
    const openExpandedNote = (data: {
      kind: 'letter' | 'leaflet';
      faction: 'allies' | 'enemies';
      title: string;
      sender: string;
      recipient: string;
      dateLabel: string;
      summary: string;
      body: string[];
    }) => {
      this.currentNoteData = data;
      this.noteExpanded = true;
      const paper = this.root.querySelector('#letter-paper');
      paper?.classList.toggle('is-rediron', data.faction === 'enemies');
      const seal = this.root.querySelector('#letter-seal');
      if (seal) seal.textContent = data.faction === 'enemies' ? '赤铁' : '青原';
      const titleEl = this.root.querySelector('#letter-title');
      if (titleEl) titleEl.textContent = data.title;
      const senderEl = this.root.querySelector('#letter-sender');
      if (senderEl) senderEl.textContent = data.kind === 'leaflet' ? '战场空投印刷件' : `寄信人：${data.sender}`;
      const dateEl = this.root.querySelector('#letter-date');
      if (dateEl) dateEl.textContent = data.dateLabel;
      const recEl = this.root.querySelector('#letter-recipient');
      if (recEl) recEl.textContent = data.kind === 'leaflet' ? '' : `致：${data.recipient}`;
      const bodyEl = this.root.querySelector('#letter-body');
      if (bodyEl) {
        bodyEl.innerHTML = data.body
          .map((p) => `<p>${p.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>`)
          .join('');
      }
      this.dom.noteToast?.classList.add('hidden');
      this.dom.noteModal?.classList.remove('hidden');
    };
    const closeExpandedNote = () => {
      this.noteExpanded = false;
      this.dom.noteModal?.classList.add('hidden');
    };

    this.root.querySelector('#btn-open-archive')?.addEventListener('click', () => {
      this.archiveVisible = true;
      this.archiveTab = 'wall';
      syncArchiveTab();
      this.root.querySelector('#archive-overlay')?.classList.remove('hidden');
    });
    this.root.querySelector('#tab-archive-wall')?.addEventListener('click', () => {
      this.archiveTab = 'wall';
      syncArchiveTab();
    });
    this.root.querySelector('#tab-archive-letters')?.addEventListener('click', () => {
      this.archiveTab = 'letters';
      syncArchiveTab();
    });
    this.root.querySelector('#tab-archive-leaflets')?.addEventListener('click', () => {
      this.archiveTab = 'leaflets';
      syncArchiveTab();
    });
    this.root.querySelector('#archive-leaflets-list')?.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement | null)?.closest('[data-leaflet-idx]') as HTMLElement | null;
      if (!btn) return;
      const idx = Number(btn.dataset.leafletIdx);
      const list: CollectedLeafletRecord[] = loadCollectedLeaflets();
      const lf = list[idx];
      if (!lf) return;
      openExpandedNote({
        kind: 'leaflet',
        faction: lf.faction,
        title: lf.title,
        sender: '空投传单',
        recipient: '',
        dateLabel: '前线印件',
        summary: lf.summary,
        body: lf.body,
      });
    });
    this.root.querySelector('#archive-letters-list')?.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement | null)?.closest('[data-letter-idx]') as HTMLElement | null;
      if (!btn) return;
      const idx = Number(btn.dataset.letterIdx);
      const list: CollectedLetterRecord[] = loadCollectedLetters();
      const l = list[idx];
      if (!l) return;
      openExpandedNote({
        kind: 'letter',
        faction: l.faction,
        title: l.title,
        sender: l.sender,
        recipient: l.recipient,
        dateLabel: l.dateLabel,
        summary: l.summary,
        body: l.body,
      });
    });
    this.root.querySelector('#note-toast')?.addEventListener('click', () => {
      if (this.currentNoteData) openExpandedNote(this.currentNoteData);
    });
    this.root.querySelector('#btn-note-close')?.addEventListener('click', closeExpandedNote);
    this.root.querySelector('#note-modal')?.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) closeExpandedNote();
    });
    const closeArchive = () => {
      this.archiveVisible = false;
      this.root.querySelector('#archive-overlay')?.classList.add('hidden');
    };
    this.root.querySelector('#btn-archive-close')?.addEventListener('click', closeArchive);
    this.root.querySelector('#btn-archive-close-x')?.addEventListener('click', closeArchive);
    this.root.querySelector('#archive-overlay')?.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) closeArchive();
    });
    this.root.querySelector('#btn-prologue-skip')?.addEventListener('click', closePrologue);
    this.root.querySelector('#btn-prologue-end-menu')?.addEventListener('click', closePrologue);
    this.root.querySelector('#btn-prologue-campaign')?.addEventListener('click', () => {
      closePrologue();
      launchMode('campaign');
    });
    this.root.querySelector('#btn-prologue-play')?.addEventListener('click', () => cb.onPrologueTogglePause?.());
    this.root.querySelector('#btn-prologue-replay')?.addEventListener('click', () => {
      this.dom.prologueEndActions?.classList.add('hidden');
      cb.onPrologueReplay?.();
    });
    this.root.querySelector('#btn-prologue-end-replay')?.addEventListener('click', () => {
      this.dom.prologueEndActions?.classList.add('hidden');
      cb.onPrologueReplay?.();
    });
    this.root.querySelector('#btn-prologue-mute')?.addEventListener('click', () => {
      this.settings.muted = !this.settings.muted;
      this.emitSettings();
    });
    this.root.querySelector('#prologue-progress')?.addEventListener('click', (ev) => {
      const bar = ev.currentTarget as HTMLElement;
      const rect = bar.getBoundingClientRect();
      if (rect.width <= 0) return;
      const ratio = clamp((ev as MouseEvent).clientX - rect.left, 0, rect.width) / rect.width;
      cb.onPrologueSeek?.(ratio * PROLOGUE_DURATION);
    });

    this.root.querySelector('#btn-menu-training')?.addEventListener('click', () => {
      this.trainingMenuOpen = true;
      this.root.querySelector('#menu-main-panel')?.classList.add('hidden');
      this.root.querySelector('#menu-training-panel')?.classList.remove('hidden');
    });
    this.root.querySelector('#btn-training-back')?.addEventListener('click', () => {
      this.trainingMenuOpen = false;
      this.root.querySelector('#menu-training-panel')?.classList.add('hidden');
      this.root.querySelector('#menu-rediron-panel')?.classList.add('hidden');
      this.root.querySelector('#menu-main-panel')?.classList.remove('hidden');
      this.redIronMenuOpen = false;
    });

    // Settings open/close
    const openSettings = () => {
      this.settingsVisible = true;
      this.syncSettingsControls();
      this.root.querySelector('#settings-overlay')?.classList.remove('hidden');
    };
    const closeSettings = () => {
      this.settingsVisible = false;
      this.root.querySelector('#settings-overlay')?.classList.add('hidden');
    };
    this.root.querySelector('#btn-open-settings')?.addEventListener('click', openSettings);
    this.root.querySelector('#btn-hud-settings')?.addEventListener('click', openSettings);
    this.root.querySelector('#btn-pause-settings')?.addEventListener('click', openSettings);
    this.root.querySelector('#btn-settings-close')?.addEventListener('click', closeSettings);
    this.root.querySelector('#btn-settings-close-x')?.addEventListener('click', closeSettings);
    this.root.querySelector('#settings-overlay')?.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) closeSettings();
    });

    // Fullscreen buttons (main menu, top HUD, settings)
    const handleFullscreenToggle = () => {
      if (!isFullscreenSupported()) {
        const hint = this.root.querySelector('#set-fullscreen-hint');
        hint?.classList.remove('hidden');
        this.syncFullscreenButtons();
        return;
      }
      void toggleFullscreen().then(() => this.syncFullscreenButtons());
    };
    this.root.querySelector('#btn-hud-fullscreen')?.addEventListener('click', handleFullscreenToggle);
    this.root.querySelector('#btn-menu-fullscreen')?.addEventListener('click', handleFullscreenToggle);
    this.root.querySelector('#set-fullscreen')?.addEventListener('click', handleFullscreenToggle);
    onFullscreenChange(() => this.syncFullscreenButtons());
    this.syncFullscreenButtons();

    // Settings inputs
    const volInput = this.root.querySelector('#set-volume') as HTMLInputElement | null;
    volInput?.addEventListener('input', () => {
      this.settings.volume = Number(volInput.value) / 100;
      this.emitSettings();
    });
    const shakeInput = this.root.querySelector('#set-shake') as HTMLInputElement | null;
    shakeInput?.addEventListener('input', () => {
      this.settings.shakeScale = Number(shakeInput.value) / 100;
      this.emitSettings();
    });
    const bindToggle = (sel: string, key: 'muted' | 'marchingMusic' | 'showKeyHints' | 'goreEnabled') => {
      this.root.querySelector(sel)?.addEventListener('click', () => {
        this.settings[key] = !this.settings[key];
        if (key === 'showKeyHints') {
          this.controlsVisible = this.settings.showKeyHints;
          this.root.querySelector('#hud-keys')?.classList.toggle('hidden', !this.controlsVisible);
        }
        this.emitSettings();
      });
    };
    bindToggle('#set-mute', 'muted');
    bindToggle('#set-music', 'marchingMusic');
    bindToggle('#set-hints', 'showKeyHints');
    bindToggle('#set-gore', 'goreEnabled');
    this.root.querySelector('#set-quality')?.addEventListener('click', () => {
      this.settings.quality = this.settings.quality === 'high' ? 'smooth' : 'high';
      this.emitSettings();
    });
    this.root.querySelector('#set-render-scale')?.addEventListener('click', () => {
      const order: Array<'native' | 'balanced' | 'performance'> = ['native', 'balanced', 'performance'];
      const nextIdx = (order.indexOf(this.settings.renderScale) + 1) % order.length;
      this.settings.renderScale = order[nextIdx];
      this.emitSettings();
    });
    this.root.querySelector('#set-renderer')?.addEventListener('click', () => {
      const order: Array<'auto' | 'webgl2' | 'canvas2d'> = ['auto', 'webgl2', 'canvas2d'];
      const nextIdx = (order.indexOf(this.settings.renderer) + 1) % order.length;
      this.settings.renderer = order[nextIdx];
      this.emitSettings();
    });

    // Quick mute button in top HUD
    this.root.querySelector('#btn-hud-mute')?.addEventListener('click', () => {
      this.settings.muted = !this.settings.muted;
      this.emitSettings();
    });

    // Pause menu
    const togglePause = (open: boolean) => {
      if (this.titleVisible) return;
      this.pauseVisible = open;
      this.root.querySelector('#pause-overlay')?.classList.toggle('hidden', !open);
    };
    this.root.querySelector('#btn-hud-menu')?.addEventListener('click', () => togglePause(!this.pauseVisible));
    this.root.querySelector('#btn-pause-resume')?.addEventListener('click', () => togglePause(false));
    this.root.querySelector('#btn-pause-close-x')?.addEventListener('click', () => togglePause(false));
    this.root.querySelector('#pause-overlay')?.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) togglePause(false);
    });
    this.root.querySelector('#btn-pause-restart')?.addEventListener('click', () => {
      togglePause(false);
      this.lastSlotsKey = '';
      cb.onRestartMode();
    });
    const returnMainMenu = () => {
      this.titleVisible = true;
      this.pauseVisible = false;
      this.settingsVisible = false;
      this.archiveVisible = false;
      this.noteExpanded = false;
      this.trainingMenuOpen = false;
      this.chapterMenuOpen = false;
      this.root.querySelector('#pause-overlay')?.classList.add('hidden');
      this.root.querySelector('#settings-overlay')?.classList.add('hidden');
      this.root.querySelector('#archive-overlay')?.classList.add('hidden');
      this.root.querySelector('#note-modal')?.classList.add('hidden');
      this.root.querySelector('#note-toast')?.classList.add('hidden');
      this.root.querySelector('#victory-overlay')?.classList.add('hidden');
      this.root.querySelector('#death-overlay')?.classList.add('hidden');
      this.root.querySelector('#menu-training-panel')?.classList.add('hidden');
      this.root.querySelector('#menu-rediron-panel')?.classList.add('hidden');
      this.root.querySelector('#menu-chapter-panel')?.classList.add('hidden');
      this.root.querySelector('#menu-main-panel')?.classList.remove('hidden');
      this.redIronMenuOpen = false;
      this.root.querySelector('#title-overlay')?.classList.remove('hidden');
      this.root.querySelector('#role-overlay')?.classList.add('hidden');
      this.roleVisible = false;
      this.syncCheckpointButton();
      this.syncRedIronButton();
      cb.onReturnToMenu();
    };
    this.root.querySelector('#btn-pause-menu')?.addEventListener('click', returnMainMenu);

    // Training Range controls
    this.root.querySelector('#btn-range-refill')?.addEventListener('click', () => cb.onRangeRefill());
    this.root.querySelector('#btn-range-toggle-veh')?.addEventListener('click', () => cb.onRangeToggleVehicle());
    this.root.querySelector('#btn-range-reset')?.addEventListener('click', () => {
      this.lastSlotsKey = '';
      cb.onRestartMode();
    });
    this.root.querySelector('#btn-tut-skip')?.addEventListener('click', () => cb.onSkipTutorial());

    // Victory / Tutorial complete actions
    this.root.querySelector('#btn-restart')?.addEventListener('click', () => {
      this.lastSlotsKey = '';
      cb.onRestartMode();
    });
    this.root.querySelector('#btn-victory-range')?.addEventListener('click', () => launchMode('training_range'));
    this.root.querySelector('#btn-victory-menu')?.addEventListener('click', returnMainMenu);

    // Memorial click continue
    this.root.querySelector('#death-overlay')?.addEventListener('click', () => {
      if (!this.titleVisible && !this.pauseVisible && !this.settingsVisible) {
        cb.onContinueAfterDeath();
      }
    });

    // Clickable weapon slot pills (handy in Training Range with 8 weapons & mobile touch!)
    this.root.querySelector('#hud-slots')?.addEventListener('click', (e) => {
      const target = (e.target as HTMLElement | null)?.closest('[data-slot]') as HTMLElement | null;
      if (!target) return;
      const idx = Number(target.dataset.slot);
      if (Number.isFinite(idx) && this.callbacks) {
        this.callbacks.onSelectWeaponSlot(idx);
        this.lastSlotsKey = '';
      }
    });

    window.addEventListener('keydown', (e) => {
      if (this.prologueVisible) {
        if (e.code === 'Escape') {
          e.preventDefault();
          closePrologue();
        } else if (e.code === 'Space') {
          e.preventDefault();
          cb.onPrologueTogglePause?.();
        }
        return;
      }
      if (e.code === 'KeyL' && !this.titleVisible && !this.pauseVisible && !this.settingsVisible) {
        if (this.noteExpanded) {
          closeExpandedNote();
        } else if (this.currentNoteData && !this.dom.noteToast?.classList.contains('hidden')) {
          openExpandedNote(this.currentNoteData);
        }
      }
      if (e.code === 'KeyH' && !this.titleVisible && !this.noteExpanded) {
        this.controlsVisible = !this.controlsVisible;
        this.settings.showKeyHints = this.controlsVisible;
        this.root.querySelector('#hud-keys')?.classList.toggle('hidden', !this.controlsVisible);
        this.emitSettings();
      }
      if (e.code === 'Escape') {
        if (this.noteExpanded) {
          closeExpandedNote();
        } else if (this.roleVisible) {
          this.roleVisible = false;
          this.root.querySelector('#role-overlay')?.classList.add('hidden');
        } else if (this.archiveVisible) {
          this.archiveVisible = false;
          this.root.querySelector('#archive-overlay')?.classList.add('hidden');
        } else if (this.settingsVisible) {
          this.settingsVisible = false;
          this.root.querySelector('#settings-overlay')?.classList.add('hidden');
        } else if (this.titleVisible && this.chapterMenuOpen) {
          this.chapterMenuOpen = false;
          this.root.querySelector('#menu-chapter-panel')?.classList.add('hidden');
          this.root.querySelector('#menu-main-panel')?.classList.remove('hidden');
        } else if (this.titleVisible && this.redIronMenuOpen) {
          this.redIronMenuOpen = false;
          this.root.querySelector('#menu-rediron-panel')?.classList.add('hidden');
          this.root.querySelector('#menu-main-panel')?.classList.remove('hidden');
        } else if (this.titleVisible && this.trainingMenuOpen) {
          this.trainingMenuOpen = false;
          this.root.querySelector('#menu-training-panel')?.classList.add('hidden');
          this.root.querySelector('#menu-main-panel')?.classList.remove('hidden');
        } else if (!this.titleVisible) {
          togglePause(!this.pauseVisible);
        }
      }
    });
  }

  private emitSettings(): void {
    this.syncSettingsControls();
    if (this.callbacks) this.callbacks.onSettingsChanged({ ...this.settings });
  }

  private syncSettingsControls(): void {
    const vol = this.root.querySelector('#set-volume') as HTMLInputElement | null;
    const volVal = this.root.querySelector('#set-volume-val');
    if (vol) vol.value = String(Math.round(this.settings.volume * 100));
    if (volVal) volVal.textContent = `${Math.round(this.settings.volume * 100)}%`;

    const shake = this.root.querySelector('#set-shake') as HTMLInputElement | null;
    const shakeVal = this.root.querySelector('#set-shake-val');
    if (shake) shake.value = String(Math.round(this.settings.shakeScale * 100));
    if (shakeVal) shakeVal.textContent = `${Math.round(this.settings.shakeScale * 100)}%`;

    const setToggleText = (sel: string, active: boolean) => {
      const el = this.root.querySelector(sel);
      if (!el) return;
      el.textContent = active ? '开' : '关';
      el.classList.toggle('active', active);
    };
    setToggleText('#set-mute', this.settings.muted);
    setToggleText('#set-music', this.settings.marchingMusic);
    setToggleText('#set-hints', this.settings.showKeyHints);
    setToggleText('#set-gore', this.settings.goreEnabled);

    const qualBtn = this.root.querySelector('#set-quality');
    if (qualBtn) {
      qualBtn.textContent = this.settings.quality === 'smooth' ? '流畅' : '高';
      qualBtn.classList.toggle('active', this.settings.quality === 'high');
    }
    const rsBtn = this.root.querySelector('#set-render-scale');
    if (rsBtn) {
      rsBtn.textContent =
        this.settings.renderScale === 'performance'
          ? '流畅 1.0x'
          : this.settings.renderScale === 'balanced'
          ? '均衡 1.5x'
          : '原生';
      rsBtn.classList.toggle('active', this.settings.renderScale === 'native');
    }
    const renBtn = this.root.querySelector('#set-renderer');
    if (renBtn) {
      renBtn.textContent =
        this.settings.renderer === 'canvas2d'
          ? '兼容 2D'
          : this.settings.renderer === 'webgl2'
          ? 'WebGL2'
          : '自动 (GL2)';
      renBtn.classList.toggle('active', this.settings.renderer !== 'canvas2d');
    }

    const hudMute = this.root.querySelector('#btn-hud-mute');
    if (hudMute) hudMute.textContent = this.settings.muted ? '音效: 关' : '音效: 开';
    const proMute = this.dom.prologueMuteBtn;
    if (proMute) proMute.textContent = this.settings.muted ? '声音: 关' : '声音: 开';
    this.syncFullscreenButtons();
  }

  private syncFullscreenButtons(): void {
    const supported = isFullscreenSupported();
    const active = isFullscreenActive();
    const hudBtn = this.root.querySelector('#btn-hud-fullscreen') as HTMLButtonElement | null;
    if (hudBtn) {
      hudBtn.textContent = active ? '退全屏' : '全屏';
      hudBtn.classList.toggle('hidden', !supported && !active);
    }
    const menuBtn = this.root.querySelector('#btn-menu-fullscreen') as HTMLButtonElement | null;
    if (menuBtn) {
      menuBtn.textContent = !supported ? '全屏（添加到主屏幕）' : active ? '退出全屏' : '全屏显示';
      menuBtn.classList.toggle('btn-menu-locked', !supported);
    }
    const setBtn = this.root.querySelector('#set-fullscreen') as HTMLButtonElement | null;
    if (setBtn) {
      setBtn.textContent = !supported ? '不支持' : active ? '退出' : '开启';
      setBtn.classList.toggle('active', active);
    }
    const hint = this.root.querySelector('#set-fullscreen-hint');
    if (hint) {
      hint.classList.toggle('hidden', supported);
    }
  }

  private syncCheckpointButton(): void {
    const btn = this.root.querySelector('#btn-continue-checkpoint');
    if (!btn) return;
    const cp = loadCheckpoint();
    if (cp) {
      btn.textContent = `继续战役 · ${cp.playerNation === 'rediron' ? '赤铁 · ' : '青原 · '}${cp.sectorName}`;
      btn.classList.remove('hidden');
    } else {
      btn.classList.add('hidden');
    }
  }

  public isTitleOpen(): boolean {
    return this.titleVisible;
  }

  public isPrologueOpen(): boolean {
    return this.prologueVisible;
  }

  public getPrologueCanvas(): HTMLCanvasElement | null {
    return this.dom.prologueCanvas;
  }

  public updatePrologueUI(t: number, duration: number, actLabel: string, paused: boolean): void {
    const fmt = (sec: number) => {
      const s = Math.max(0, Math.floor(sec));
      return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
    };
    this.setText('t:pact', this.dom.prologueAct, actLabel);
    this.setStyle('s:pfill', this.dom.prologueFill, 'width', `${((clamp(t, 0, duration) / Math.max(1, duration)) * 100).toFixed(2)}%`);
    this.setText('t:ptim', this.dom.prologueTime, `${fmt(t)} / ${fmt(duration)}`);
    this.setText('t:pplay', this.dom.prologuePlayBtn, t >= duration ? '重播' : paused ? '播放' : '暂停');
    this.setToggle('h:pend', this.dom.prologueEndActions, 'hidden', t < duration - 0.15);
  }

  private syncMapThemeButtons(): void {
    const label = this.selectedMapTheme === 'winter' ? '战场天候：寒冬雪原' : '战场天候：冷雨夜';
    for (const sel of ['#btn-menu-map-theme', '#btn-map-theme-slot']) {
      const el = this.root.querySelector(sel) as HTMLButtonElement | null;
      if (el) {
        el.disabled = false;
        el.textContent = label;
        el.classList.remove('btn-menu-locked');
      }
    }
  }

  private syncRedIronButton(): void {
    const btn = this.root.querySelector('#btn-mode-rediron') as HTMLButtonElement | null;
    if (!btn) return;
    const unlocked = loadCampaignProgress().qingyuanCleared;
    btn.disabled = !unlocked;
    btn.textContent = unlocked ? '新战役 · 赤铁联邦（镜像视角）' : '赤铁联邦战役（通关青原解锁）';
    btn.classList.toggle('btn-menu-locked', !unlocked);
    btn.classList.toggle('btn-menu-rediron', unlocked);
  }

  public isMenuBlockingInput(): boolean {
    return (
      this.titleVisible ||
      this.pauseVisible ||
      this.settingsVisible ||
      this.prologueVisible ||
      this.archiveVisible ||
      this.roleVisible ||
      this.noteExpanded
    );
  }

  public update(sim: WorldSimulation): void {
    const d = this.dom;
    const player = sim.getPlayer();
    const isCampaign = sim.mode === 'campaign';
    const isRange = sim.mode === 'training_range';
    const isTutorial = sim.mode === 'tutorial';

    if (sim.roleMenuRequest && !this.titleVisible) {
      sim.roleMenuRequest = false;
      this.roleVisible = true;
      const overlay = this.root.querySelector('#role-overlay');
      overlay?.classList.remove('hidden');
      this.root.querySelectorAll('#role-grid [data-role]').forEach((el) => {
        el.classList.toggle('active', (el as HTMLElement).dataset.role === sim.selectedPlayerRole);
      });
    }

    if (sim.playerNation !== this.lastNationKey) {
      this.lastNationKey = sim.playerNation;
      const leftVf = resolveVisualFaction('allies', sim.playerNation);
      const rightVf = resolveVisualFaction('enemies', sim.playerNation);
      const leftFlag = this.root.querySelector('#front-flag-left');
      const rightFlag = this.root.querySelector('#front-flag-right');
      if (leftFlag) {
        leftFlag.innerHTML = getNationalFlagSvg(leftVf, 20, 13);
        leftFlag.setAttribute('title', FACTION_META[leftVf].name);
      }
      if (rightFlag) {
        rightFlag.innerHTML = getNationalFlagSvg(rightVf, 20, 13);
        rightFlag.setAttribute('title', FACTION_META[rightVf].name);
      }
      d.frontHq?.setAttribute('title', `${FACTION_META[rightVf].name}指挥部`);
    }

    // Hide gameplay HUD strips cleanly while on main menu (cached refs + dirty checks = zero redundant DOM writes!)
    this.setToggle('h:top', d.topBar, 'hidden', this.titleVisible);
    this.setToggle('h:vit', d.vitals, 'hidden', this.titleVisible);
    this.setToggle('h:wpn', d.weapons, 'hidden', this.titleVisible);
    this.setToggle('h:key', d.keys, 'hidden', this.titleVisible || !this.controlsVisible);
    this.setToggle('h:rng', d.rangeBar, 'hidden', this.titleVisible || !isRange);
    this.setToggle('h:frt', d.frontStrip, 'hidden', !isCampaign);

    const refX = player?.x ?? sim.cameraX;
    const distMeters = Math.round(refX / 18);
    if (isRange) {
      this.setText('t:sec', d.sector, `训练场 · ${distMeters}m`);
      this.setText('t:rngv', d.toggleVehBtn, `切换靶车: ${sim.rangeTargetVehKind === 'tank' ? '坦克' : '步战车'}`);
    } else if (isTutorial) {
      const shownStep = Math.min(sim.tutorialStep + 1, TUTORIAL_STEPS.length);
      this.setText('t:sec', d.sector, sim.tutorialCompleted ? '新手指引 · 已完成' : `新手指引 · ${shownStep}/${TUTORIAL_STEPS.length}`);
    } else if (sim.campaignRoleMode === 'defense' && sim.defenseState) {
      const ds = sim.defenseState;
      const lineNames = { 1: '前沿哨线', 2: '主战壕防线', 3: '指挥部核心' } as const;
      let aliveEnemies = ds.spawnQueue.length;
      for (let i = 0; i < sim.soldiers.length; i++) {
        const s = sim.soldiers[i];
        if (s.alive && s.faction === 'enemies') aliveEnemies++;
      }
      for (let i = 0; i < sim.vehicles.length; i++) {
        const v = sim.vehicles[i];
        if (!v.destroyed && v.faction === 'enemies') aliveEnemies++;
      }
      if (ds.phase === 'prep') {
        this.setRichText('t:sec', d.sector, `死守东岸 · 整备 ${Math.max(0, Math.ceil(ds.timer))}s · 余雷${ds.minesLeft} [B]`);
      } else if (ds.phase === 'lull') {
        this.setRichText('t:sec', d.sector, `战歇 ${Math.max(0, Math.ceil(ds.timer))}s · ${lineNames[ds.activeLine]} · 余雷${ds.minesLeft} [B]`);
      } else {
        this.setText('t:sec', d.sector, `第 ${ds.wave}/${ds.totalWaves} 波 · ${lineNames[ds.activeLine]} · 敌余 ${aliveEnemies}`);
      }
    } else {
      const sector = SECTORS.find((s) => refX >= s.startX && refX < s.endX) ?? SECTORS[0];
      this.setText('t:sec', d.sector, `${sector.name} · ${distMeters}m`);
    }

    // Frontline strip indicators (Campaign only, quantized to 0.05% so idle floats never thrash layout)
    if (isCampaign) {
      if (player) this.setStyle('s:fp', d.frontPlayer, 'left', `${(Math.round(clamp((player.x / WORLD_WIDTH) * 2000, 0, 2000)) * 0.05).toFixed(2)}%`);
      this.setStyle('s:fc', d.frontClash, 'left', `${(Math.round(clamp((sim.director.frontlineX / WORLD_WIDTH) * 2000, 0, 2000)) * 0.05).toFixed(2)}%`);
      const enemyHq = sim.getEnemyHq();
      if (enemyHq) {
        this.setStyle('s:fhq', d.frontHq, 'left', `${(Math.round(clamp((enemyHq.x / WORLD_WIDTH) * 2000, 0, 2000)) * 0.05).toFixed(2)}%`);
        this.setToggle('c:fhq', d.frontHq, 'destroyed', enemyHq.hp <= 0);
      }
      const mainIfv = sim.vehicles.find((v) => v.faction === 'allies' && !v.destroyed);
      this.setStyle('d:fi', d.frontIfv, 'display', mainIfv ? 'block' : 'none');
      if (mainIfv) {
        this.setStyle('s:fi', d.frontIfv, 'left', `${(Math.round(clamp((mainIfv.x / WORLD_WIDTH) * 2000, 0, 2000)) * 0.05).toFixed(2)}%`);
      }
    }

    // Tutorial step strip (only rebuild dots DOM when step actually changes!)
    const showTut = isTutorial && !this.titleVisible && !sim.tutorialCompleted;
    this.setToggle('h:tut', d.tutCard, 'hidden', !showTut);
    if (showTut) {
      const cur = TUTORIAL_STEPS[clamp(sim.tutorialStep, 0, TUTORIAL_STEPS.length - 1)];
      this.setText('t:ttag', d.tutStepTag, `指引 ${sim.tutorialStep + 1} / ${TUTORIAL_STEPS.length}`);
      this.setText('t:tttl', d.tutTitle, cur.title);
      this.setRichText('t:thnt', d.tutHint, cur.hint);
      const dotsKey = `${sim.tutorialStep}:${TUTORIAL_STEPS.length}`;
      if (d.tutDots && dotsKey !== this.lastTutDotsKey) {
        this.lastTutDotsKey = dotsKey;
        d.tutDots.innerHTML = TUTORIAL_STEPS.map((_, idx) => {
          const cls = idx < sim.tutorialStep ? 'done' : idx === sim.tutorialStep ? 'active' : '';
          return `<span class="tut-dot ${cls}"></span>`;
        }).join('');
      }
    }

    // Event Banner
    const activeEv = sim.events[0];
    const showEv = Boolean(activeEv && !this.titleVisible && !isTutorial);
    if (showEv && activeEv) {
      this.setRichText('t:ev', d.event, activeEv.title);
    }
    this.setToggle('c:ev', d.event, 'visible', showEv);

    // Victory / Defeat / Tutorial Complete overlay
    if ((sim.victory || sim.defeat || (isTutorial && sim.tutorialCompleted)) && !this.titleVisible) {
      this.setToggle('h:dth', d.deathOverlay, 'hidden', true);

    // Expandable Letter / Leaflet Preview Toast (clicking or pressing [L] opens full scrollable parchment)
    if (!this.titleVisible && sim.activeNote && !this.noteExpanded) {
      const nt = sim.activeNote;
      const nKey = `${nt.entryId ?? nt.title}:${nt.text.slice(0, 24)}`;
      if (nKey !== this.lastNoteKey) {
        this.lastNoteKey = nKey;
        const visualFac = nt.faction ? resolveVisualFaction(nt.faction, sim.playerNation) : 'allies';
        this.currentNoteData = {
          kind: nt.kind ?? (nt.sender ? 'letter' : 'leaflet'),
          faction: visualFac,
          title: nt.title,
          sender: nt.sender ?? '前线士兵',
          recipient: nt.recipient ?? '家人',
          dateLabel: nt.dateLabel ?? (sim.mapTheme === 'winter' ? '寒冬前线' : '冷雨前线'),
          summary: nt.summary ?? nt.text.replace(/\n+/g, ' ').slice(0, 42),
          body: nt.body && nt.body.length > 0 ? nt.body : nt.text.split(/\n+/).filter(Boolean),
        };
        this.setText('t:ntt', d.noteToastTitle, nt.title);
        this.setText('t:nts', d.noteToastSummary, this.currentNoteData.summary);
        d.noteToast?.classList.toggle('is-rediron', visualFac === 'enemies');
      }
      this.setToggle('h:ntt', d.noteToast, 'hidden', false);
    } else if (!this.noteExpanded) {
      this.setToggle('h:ntt', d.noteToast, 'hidden', true);
      if (!sim.activeNote) this.lastNoteKey = '';
    }
      const ready = isTutorial ? true : sim.victory ? sim.victoryTimer > 2.2 : sim.defeatTimer > 1.8;
      if (ready) {
        this.setToggle('h:vic', d.victoryOverlay, 'hidden', false);
        if (isTutorial) {
          this.setText('t:veye', d.victoryEyebrow, '新兵整训完毕');
          this.setText('t:vttl', d.victoryTitle, '指引完成');
          this.setText('t:vsub', d.victorySub, '已掌握基本作战操作，可以前往训练场自由试枪或直接投入战役');
          this.setToggle('h:vsts', d.victoryStats, 'hidden', true);
          this.setToggle('h:vfal', d.victoryFallen, 'hidden', true);
          this.setText('t:vrst', d.restartBtn, '再练一遍');
        } else {
          const isDef = sim.campaignRoleMode === 'defense';
          const isRed = sim.playerNation === 'rediron';
          if (sim.defeat) {
            this.setText('t:veye', d.victoryEyebrow, '赤铁总指挥部已失守');
            this.setText('t:vttl', d.victoryTitle, '防线溃败');
            this.setText('t:vrst', d.restartBtn, '重守东岸');
          } else {
            this.setText(
              't:veye',
              d.victoryEyebrow,
              isDef ? '四波攻势全部瓦解' : isRed ? '青原河谷指挥部已陷落' : '敌军总指挥部已摧毁'
            );
            this.setText('t:vttl', d.victoryTitle, isDef ? '东岸防线守住' : isRed ? '赤铁战役胜利' : '战役胜利');
            this.setText('t:vrst', d.restartBtn, '重新开战');
          }
          this.setToggle('h:vsts', d.victoryStats, 'hidden', false);
          const redBtn = this.root.querySelector('#btn-victory-rediron');
          if (redBtn) redBtn.classList.toggle('hidden', sim.defeat || isRed || !loadCampaignProgress().qingyuanCleared);
          const mins = Math.floor(sim.elapsedTime / 60);
          const secs = Math.floor(sim.elapsedTime % 60);
          this.setText('t:vtm', d.vTime, `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`);
          this.setText('t:val', d.vAllies, String(sim.warKillsAllies));
          this.setText('t:ven', d.vEnemies, String(sim.warKillsEnemies));
          this.setText('t:var', d.vArmor, String(sim.enemyVehiclesDestroyed));
          this.setText('t:vtk', d.vTasks, String(sim.tasksCompleted));
          if (sim.fallenPlayerNames.length > 0) {
            this.setToggle('h:vfal', d.victoryFallen, 'hidden', false);
            const fallenKey = sim.fallenPlayerNames.slice(0, 12).map((f) => f.name).join('|');
            if (d.vFallenList && fallenKey !== this.lastFallenKey) {
              this.lastFallenKey = fallenKey;
              d.vFallenList.innerHTML = sim.fallenPlayerNames
                .slice(0, 12)
                .map((f) => `<span class="v-fallen-chip">${f.name} · ${f.birthDate.slice(0, 4)}—2026</span>`)
                .join('');
            }
          } else {
            this.setToggle('h:vfal', d.victoryFallen, 'hidden', true);
          }
          const squadAlive = sim.getSquadSurvivorCount();
          const squadLine = ` · 第1班存活 ${squadAlive}/${sim.squadTotalCount} 人` +
            (sim.lettersCollected > 0 ? ` · 带回未寄家书 ${sim.lettersCollected} 封` : '') +
            (sim.justUnlockedRedIron ? ' · 已解锁「赤铁联邦」镜像战役！' : '');
          const isWinSnow = sim.mapTheme === 'winter';
          this.setText(
            't:vsub',
            d.victorySub,
            (sim.defeat
              ? isWinSnow
                ? '青原军队突破了最后一道掩体，东岸阵地沉入风雪'
                : '青原军队突破了最后一道掩体，东岸阵地沉入雨夜'
              : sim.playerSacrificedAtVictory
              ? '你在最后的爆炸声中倒下，但防线已被彻底撕开'
              : sim.campaignRoleMode === 'defense'
              ? isWinSnow
                ? '炮声停息，东岸的红铁旗仍在风雪中飘扬'
                : '炮声停息，东岸的红铁旗仍在冷雨中飘扬'
              : isWinSnow
              ? '前线硝烟暂歇，幸存的战友在落雪中抬头望向远方'
              : '前线硝烟暂歇，幸存的战友在雨中抬头望向远方') + squadLine
          );
        }
      }
      return;
    }
    this.setToggle('h:vic', d.victoryOverlay, 'hidden', true);

    // Battlefield 1 style fallen soldier memorial (ONLY when player dies)
    if (!player || !player.alive) {
      if (!this.titleVisible && sim.activeMemorial && sim.playerDeathTimer > 0.35) {
        this.setText('t:mn', d.memorialName, sim.activeMemorial.name);
        this.setText('t:md', d.memorialDates, `${sim.activeMemorial.birthDate} — ${sim.activeMemorial.deathDate}`);
        this.setText('t:mc', d.memorialCause, sim.activeDeathReason || '阵亡于前线交火');
        this.setToggle('h:dth', d.deathOverlay, 'hidden', false);
        this.setToggle('c:mh', d.memorialHint, 'visible', sim.playerDeathTimer > 1.8);
      } else {
        this.setToggle('h:dth', d.deathOverlay, 'hidden', true);

    // Expandable Letter / Leaflet Preview Toast (clicking or pressing [L] opens full scrollable parchment)
    if (!this.titleVisible && sim.activeNote && !this.noteExpanded) {
      const nt = sim.activeNote;
      const nKey = `${nt.entryId ?? nt.title}:${nt.text.slice(0, 24)}`;
      if (nKey !== this.lastNoteKey) {
        this.lastNoteKey = nKey;
        const visualFac = nt.faction ? resolveVisualFaction(nt.faction, sim.playerNation) : 'allies';
        this.currentNoteData = {
          kind: nt.kind ?? (nt.sender ? 'letter' : 'leaflet'),
          faction: visualFac,
          title: nt.title,
          sender: nt.sender ?? '前线士兵',
          recipient: nt.recipient ?? '家人',
          dateLabel: nt.dateLabel ?? (sim.mapTheme === 'winter' ? '寒冬前线' : '冷雨前线'),
          summary: nt.summary ?? nt.text.replace(/\n+/g, ' ').slice(0, 42),
          body: nt.body && nt.body.length > 0 ? nt.body : nt.text.split(/\n+/).filter(Boolean),
        };
        this.setText('t:ntt', d.noteToastTitle, nt.title);
        this.setText('t:nts', d.noteToastSummary, this.currentNoteData.summary);
        d.noteToast?.classList.toggle('is-rediron', visualFac === 'enemies');
      }
      this.setToggle('h:ntt', d.noteToast, 'hidden', false);
    } else if (!this.noteExpanded) {
      this.setToggle('h:ntt', d.noteToast, 'hidden', true);
      if (!sim.activeNote) this.lastNoteKey = '';
    }
      }
      return;
    }
    this.setToggle('h:dth', d.deathOverlay, 'hidden', true);

    // Expandable Letter / Leaflet Preview Toast (clicking or pressing [L] opens full scrollable parchment)
    if (!this.titleVisible && sim.activeNote && !this.noteExpanded) {
      const nt = sim.activeNote;
      const nKey = `${nt.entryId ?? nt.title}:${nt.text.slice(0, 24)}`;
      if (nKey !== this.lastNoteKey) {
        this.lastNoteKey = nKey;
        const visualFac = nt.faction ? resolveVisualFaction(nt.faction, sim.playerNation) : 'allies';
        this.currentNoteData = {
          kind: nt.kind ?? (nt.sender ? 'letter' : 'leaflet'),
          faction: visualFac,
          title: nt.title,
          sender: nt.sender ?? '前线士兵',
          recipient: nt.recipient ?? '家人',
          dateLabel: nt.dateLabel ?? (sim.mapTheme === 'winter' ? '寒冬前线' : '冷雨前线'),
          summary: nt.summary ?? nt.text.replace(/\n+/g, ' ').slice(0, 42),
          body: nt.body && nt.body.length > 0 ? nt.body : nt.text.split(/\n+/).filter(Boolean),
        };
        this.setText('t:ntt', d.noteToastTitle, nt.title);
        this.setText('t:nts', d.noteToastSummary, this.currentNoteData.summary);
        d.noteToast?.classList.toggle('is-rediron', visualFac === 'enemies');
      }
      this.setToggle('h:ntt', d.noteToast, 'hidden', false);
    } else if (!this.noteExpanded) {
      this.setToggle('h:ntt', d.noteToast, 'hidden', true);
      if (!sim.activeNote) this.lastNoteKey = '';
    }

    const hpPct = `${Math.round(clamp((player.hp / player.maxHp) * 100, 0, 100))}%`;
    this.setStyle('s:hpw', d.hpFill, 'width', hpPct);
    this.setStyle('s:hpb', d.hpFill, 'backgroundColor', player.hp < 35 ? '#d9534f' : '#ffffff');

    const stanceLabel =
      player.inVehicleId !== null
        ? player.vehicleSeat === 'gunner'
          ? '炮手'
          : player.vehicleSeat === 'driver'
          ? '驾驶'
          : '乘车'
        : player.operatingNodeId !== null
        ? '机枪'
        : player.stance === 'stand'
        ? '站姿'
        : player.stance === 'crouch'
        ? '蹲伏'
        : player.stance === 'prone'
        ? '匍匐'
        : player.stance === 'climbing'
        ? '攀越'
        : '重伤';
    this.setText('t:st', d.stance, stanceLabel);

    const bleedText =
      player.healMode === 'ally'
        ? '急救战友中...'
        : player.healMode === 'self'
        ? '包扎止血中...'
        : player.bleedRate > 0.4
        ? '流血 [F包扎]'
        : '';
    this.setRichText('t:bl', d.bleed, bleedText);

    const L = player.limbs;
    let limbsText = '';
    if (player.gearChecked && !L.helmetOn) limbsText = '失盔';
    if (!L.leftArmIntact || !L.rightArmIntact) limbsText = limbsText ? `${limbsText} · 断臂` : '断臂';
    else if (L.leftArmInjured || L.rightArmInjured) limbsText = limbsText ? `${limbsText} · 臂伤` : '臂伤';
    if (!L.leftLegIntact || !L.rightLegIntact) limbsText = limbsText ? `${limbsText} · 断腿` : '断腿';
    else if (L.leftLegInjured || L.rightLegInjured) limbsText = limbsText ? `${limbsText} · 腿伤` : '腿伤';
    this.setText('t:lm', d.limbs, limbsText);

    const slot = player.slots[player.activeSlot];
    const spec = slot ? WEAPON_SPECS[slot.weaponId] : null;
    let ammoText: string;
    if (player.operatingNodeId !== null) {
      let foundMg = false;
      let mgAmmo = 0;
      let mgMax = 0;
      for (let i = 0; i < sim.nodes.length; i++) {
        if (sim.nodes[i].id === player.operatingNodeId) {
          foundMg = true;
          mgAmmo = sim.nodes[i].ammo;
          mgMax = sim.nodes[i].maxAmmo;
          break;
        }
      }
      ammoText = foundMg ? `重机枪阵地  ${mgAmmo} / ${mgMax} · [E] 离开` : '重机枪阵地';
    } else if (player.inVehicleId !== null && player.vehicleSeat === 'gunner') {
      const veh = sim.getVehicleById(player.inVehicleId);
      if (veh?.kind === 'tank') {
        ammoText = `120mm 主炮  ${veh.turretAmmo} / ${veh.maxTurretAmmo} · 右键并列机枪`;
      } else {
        ammoText = veh ? `30mm 机炮  ${veh.turretAmmo} / ${veh.maxTurretAmmo}` : '乘员';
      }
    } else if (!slot || !spec) {
      ammoText = player.gearChecked ? '徒手' : '未领取装备 · 前往军械棚按 [E]';
    } else if (spec.category === 'tool') {
      ammoText = `${spec.name} · 长按左键挖战壕`;
    } else if (player.reloading) {
      ammoText = `${spec.name} · 装填中...`;
    } else {
      ammoText = `${spec.name}  ${slot.magAmmo} / ${slot.reserveAmmo}`;
    }
    this.setRichText('t:am', d.ammo, ammoText);

    if (d.slots) {
      let slotsKey = `${player.activeSlot}:${player.slots.length}:`;
      for (let i = 0; i < player.slots.length; i++) {
        slotsKey += player.slots[i].weaponId + ',';
      }
      if (slotsKey !== this.lastSlotsKey) {
        this.lastSlotsKey = slotsKey;
        d.slots.innerHTML = player.slots
          .map((s, idx) => {
            const sp = WEAPON_SPECS[s.weaponId];
            return `<button type="button" data-slot="${idx}" class="slot-pill ${idx === player.activeSlot ? 'active' : ''}">${idx + 1}:${sp.name}</button>`;
          })
          .join('');
      }
    }
    this.setText('t:tac', d.tactical, `绷带×${player.bandages}  烟雾×${player.smokeGrenades}  手雷×${player.fragGrenades}`);
  }
}
