import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
const esbuildPath = resolve(process.cwd(), 'node_modules', 'esbuild', 'lib', 'main.js');
const esbuild = await import(`file://${esbuildPath.replace(/\\/g, '/')}`);

const root = resolve(process.cwd());
const res = await esbuild.build({
  entryPoints: [resolve(root, 'src/prologue/standaloneEntry.ts')],
  bundle: true,
  minify: true,
  format: 'iife',
  target: ['es2020'],
  write: false,
});

const js = res.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');

const html = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' fill='%23161b1f'/%3E%3Cpath d='M6 19a10 10 0 0 1 20 0z' fill='%2357694a'/%3E%3Crect x='4' y='19' width='24' height='3' fill='%23e8dec8'/%3E%3C/svg%3E" />
  <title>灰石之雨 · 火柴人战线序幕动画</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; user-select: none; }
    html, body { width: 100%; height: 100%; overflow: hidden; background: #14100d; font-family: "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif; color: #f0e4c8; }
    #stage { display: block; width: 100vw; height: 100vh; }
    .top-bar { position: fixed; top: 16px; left: 20px; right: 20px; display: flex; justify-content: space-between; align-items: center; pointer-events: none; }
    .tag { padding: 5px 12px; background: rgba(16,13,10,0.74); border: 1px solid rgba(212,177,94,0.42); border-radius: 4px; font-size: 13px; font-weight: 600; }
    .link { pointer-events: auto; text-decoration: none; color: #e8d6b0; padding: 5px 12px; background: rgba(16,13,10,0.74); border: 1px solid rgba(232,214,176,0.28); border-radius: 4px; font-size: 12px; }
    .bar { position: fixed; left: 20px; right: 20px; bottom: 14px; display: flex; align-items: center; gap: 10px; padding: 8px 12px; background: rgba(14,11,9,0.78); border: 1px solid rgba(232,214,176,0.18); border-radius: 6px; backdrop-filter: blur(4px); }
    button { background: rgba(255,255,255,0.08); color: #efe5cc; border: 1px solid rgba(232,214,176,0.25); border-radius: 4px; padding: 4px 12px; font-size: 12px; cursor: pointer; white-space: nowrap; }
    button:hover { border-color: rgba(212,177,94,0.65); }
    .progress { flex: 1; height: 8px; border-radius: 4px; background: rgba(255,255,255,0.14); overflow: hidden; cursor: pointer; }
    .fill { height: 100%; width: 0%; background: linear-gradient(90deg, #6f8656 0%, #d4b15e 60%, #b5453d 100%); }
    .time { font-size: 12px; font-variant-numeric: tabular-nums; white-space: nowrap; color: #dcd2bc; }
  </style>
</head>
<body>
  <canvas id="stage"></canvas>
  <div class="top-bar" id="top-bar">
    <span class="tag" id="act-label">序章 · 灰石档案</span>
    <a class="link" href="./">返回游戏</a>
  </div>
  <div class="bar" id="controls">
    <button id="btn-play">暂停</button>
    <button id="btn-replay">重播</button>
    <div class="progress" id="progress-bar" title="点击跳转"><div class="fill" id="progress-fill"></div></div>
    <span class="time" id="time-label">00:00 / 01:02</span>
    <button id="btn-mute">声音: 开</button>
  </div>
  <script>${js}</script>
</body>
</html>
`;

const outPath = resolve(root, 'public/prologue.html');
writeFileSync(outPath, html, 'utf8');
console.log(`Built standalone prologue HTML: ${outPath} (${(html.length / 1024).toFixed(1)} kB)`);
