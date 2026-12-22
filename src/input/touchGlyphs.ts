export type TouchIconName =
  | 'fire'
  | 'reload'
  | 'bandage'
  | 'frag'
  | 'smoke'
  | 'melee'
  | 'crouch'
  | 'prone'
  | 'jump'
  | 'interact'
  | 'mine'
  | 'move';

const ICON_NAMES: readonly TouchIconName[] = [
  'fire',
  'reload',
  'bandage',
  'frag',
  'smoke',
  'melee',
  'crouch',
  'prone',
  'jump',
  'interact',
  'mine',
  'move',
];

const whiteImgCache = new Map<TouchIconName, HTMLImageElement>();
const darkCanvasCache = new Map<TouchIconName, HTMLCanvasElement>();
let preloadStarted = false;

export function isTouchUI(): boolean {
  if (typeof window === 'undefined') return false;
  if (typeof document !== 'undefined' && document.body?.classList.contains('is-touch')) return true;
  return (
    ('ontouchstart' in window && navigator.maxTouchPoints > 0) ||
    (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches)
  );
}

export function getIconUrl(name: TouchIconName): string {
  return `./icons/${name}.png`;
}

export function preloadTouchIcons(): void {
  if (preloadStarted || typeof Image === 'undefined') return;
  preloadStarted = true;
  for (const name of ICON_NAMES) {
    const img = new Image();
    img.decoding = 'async';
    img.src = getIconUrl(name);
    whiteImgCache.set(name, img);
  }
}

export function getTouchIconCanvas(name: TouchIconName, dark = false): HTMLImageElement | HTMLCanvasElement | null {
  if (!preloadStarted) preloadTouchIcons();
  const img = whiteImgCache.get(name);
  if (!img || !img.complete || img.naturalWidth === 0) return null;
  if (!dark) return img;
  const cached = darkCanvasCache.get(name);
  if (cached) return cached;
  if (typeof document === 'undefined') return img;
  const c = document.createElement('canvas');
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const cctx = c.getContext('2d');
  if (!cctx) return img;
  cctx.drawImage(img, 0, 0);
  cctx.globalCompositeOperation = 'source-in';
  cctx.fillStyle = '#111214';
  cctx.fillRect(0, 0, c.width, c.height);
  darkCanvasCache.set(name, c);
  return c;
}

function escapeHtml(raw: string): string {
  return raw.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function glyphSpan(icon: TouchIconName, variant: string, label: string): string {
  return `<span class="vkey vkey-${variant}" aria-label="${label}" title="${label}"><img src="${getIconUrl(icon)}" alt="${label}" draggable="false" /></span>`;
}

/**
 * Replaces keyboard key tokens like [E], [F], [B], A/D, W/Space, 左键
 * with PlayStation/Switch-style inline icon pills matching the on-screen touch controls.
 * On desktop non-touch browsers, returns escaped plain text unchanged.
 */
export function formatPromptHtml(raw: string, forceTouch = false): string {
  const touch = forceTouch || isTouchUI();
  const safe = escapeHtml(raw);
  if (!touch) return safe;

  let out = safe;
  // Compound tokens first
  out = out.replace(/\[\s*F\s*\/\s*E\s*\]/g, `${glyphSpan('bandage', 'bandage', '包扎')} ${glyphSpan('interact', 'interact', '交互')}`);
  out = out.replace(/\[\s*L\s*\/\s*Esc\s*\]/g, '');
  out = out.replace(/\[\s*L\s*\]\s*/g, '点按');
  out = out.replace(/按\s*\[\s*空格\s*\]\s*或点击继续/g, '轻触屏幕继续');
  out = out.replace(/\[\s*空格\s*\]/g, glyphSpan('jump', 'std', '跳跃'));
  out = out.replace(/按\s*\[\s*V\s*\]\s*或\s*\[\s*E\s*\]/g, `靠近轻触 ${glyphSpan('interact', 'interact', '交互')}`);
  out = out.replace(/按\s*\[\s*V\s*\]/g, `轻触 ${glyphSpan('interact', 'interact', '交互')}`);
  out = out.replace(/\[\s*V\s*\]/g, glyphSpan('interact', 'interact', '交互'));
  out = out.replace(/\[\s*F\s*包扎\s*\]/g, `${glyphSpan('bandage', 'bandage', '包扎')} 包扎`);

  // Bracketed single keys
  out = out.replace(/\[\s*E\s*\]/g, glyphSpan('interact', 'interact', '交互'));
  out = out.replace(/\[\s*F\s*\]/g, glyphSpan('bandage', 'bandage', '包扎'));
  out = out.replace(/\[\s*B\s*\]/g, glyphSpan('mine', 'mine', '布雷'));
  out = out.replace(/\[\s*R\s*\]/g, glyphSpan('reload', 'std', '换弹'));
  out = out.replace(/\[\s*G\s*\]/g, glyphSpan('frag', 'std', '手雷'));
  out = out.replace(/\[\s*Q\s*\]/g, glyphSpan('smoke', 'std', '烟雾'));
  out = out.replace(/\[\s*X\s*\]/g, glyphSpan('melee', 'std', '推击'));
  out = out.replace(/\[\s*C\s*\]/g, glyphSpan('crouch', 'std', '蹲伏'));
  out = out.replace(/\[\s*Z\s*\]/g, glyphSpan('prone', 'std', '伏卧'));

  // Plain tutorial/HUD key mentions
  out = out.replace(/1[–\-]8\s*切换全武器/g, '点右上武器栏切换全武器');
  out = out.replace(/按\s*4\s*切出/g, '点武器栏切出');
  out = out.replace(/按\s*A\s*\/\s*D/g, `推 ${glyphSpan('move', 'std', '摇杆移动')}`);
  out = out.replace(/A\s*\/\s*D/g, glyphSpan('move', 'std', '摇杆移动'));
  out = out.replace(/W\s*\/\s*Space/g, glyphSpan('jump', 'std', '跳跃'));
  out = out.replace(/按\s*C(?=\s|$)/g, `点 ${glyphSpan('crouch', 'std', '蹲伏')}`);
  out = out.replace(/按\s*Z(?=\s|$)/g, `点 ${glyphSpan('prone', 'std', '伏卧')}`);
  out = out.replace(/按\s*R(?=\s|$)/g, `点 ${glyphSpan('reload', 'std', '换弹')}`);
  out = out.replace(/按\s*E(?=\s|$)/g, `点 ${glyphSpan('interact', 'interact', '交互')}`);
  out = out.replace(/按\s*F(?=\s|$)/g, `点 ${glyphSpan('bandage', 'bandage', '包扎')}`);
  out = out.replace(/长按左键/g, `长按 ${glyphSpan('fire', 'fire', '开火')}`);
  out = out.replace(/按住左键/g, `按住 ${glyphSpan('fire', 'fire', '开火')}`);
  out = out.replace(/左键/g, glyphSpan('fire', 'fire', '开火'));
  out = out.replace(/右键并列机枪/g, `${glyphSpan('fire', 'fire', '开火')} 连射机枪`);
  out = out.replace(/前往军械棚按\s*(<span[^>]*>.*?<\/span>)/g, '前往军械棚点 $1');
  out = out.replace(/靠近信封按\s*(<span[^>]*>.*?<\/span>)/g, '靠近信封点 $1');

  return out;
}

export function mapPromptKeyToIcons(keyStr: string): Array<{ icon: TouchIconName; bg: string; dark: boolean; border: string }> {
  const parts = keyStr
    .split('/')
    .map((p) => p.trim().toUpperCase())
    .filter(Boolean);
  const out: Array<{ icon: TouchIconName; bg: string; dark: boolean; border: string }> = [];
  for (const p of parts) {
    if (p === 'F') {
      out.push({ icon: 'bandage', bg: '#f2f4f0', dark: true, border: 'rgba(255,255,255,0.9)' });
    } else if (p === 'B') {
      out.push({ icon: 'mine', bg: '#7a2e2a', dark: false, border: 'rgba(242,166,158,0.8)' });
    } else if (p === 'R') {
      out.push({ icon: 'reload', bg: 'rgba(30,36,42,0.92)', dark: false, border: 'rgba(255,255,255,0.5)' });
    } else {
      out.push({ icon: 'interact', bg: '#d4b15e', dark: true, border: 'rgba(255,240,195,0.95)' });
    }
  }
  return out;
}

/**
 * Draws a crisp console-style rounded icon badge directly onto a Canvas 2D context.
 * Returns the badge width so callers can lay out adjacent badges and text cleanly.
 */
export function drawCanvasIconBadge(
  ctx: CanvasRenderingContext2D,
  x: number,
  centerY: number,
  size: number,
  icon: TouchIconName,
  bg: string,
  border: string,
  darkIcon: boolean
): number {
  const y = centerY - size * 0.5;
  ctx.fillStyle = bg;
  ctx.strokeStyle = border;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(x, y, size, size, 4);
  ctx.fill();
  ctx.stroke();

  const img = getTouchIconCanvas(icon, darkIcon);
  if (img) {
    const pad = size * 0.14;
    ctx.drawImage(img, x + pad, y + pad, size - pad * 2, size - pad * 2);
  }
  return size;
}
