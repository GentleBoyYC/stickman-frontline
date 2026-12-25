# gl2d-lite — 轻量零依赖 WebGL2 2D 批渲染引擎

从 `STICKMAN WORLD WAR` 抽离出来的纯 TypeScript 零依赖 2D WebGL2 渲染核心。以后新开任何横版射击、塔防、Roguelike、动作或策略小游戏，直接复制本目录即可开箱即用。

## 特性
- **零第三方依赖**，gzip 后体积极小（~10–15 KB）。
- **零 GC 顶点合批**：预分配 `Float32Array` 缓冲 + `bufferSubData` 流式提交。
- **丰富 2D 原语**：矩形、旋转矩形、渐变矩形、任意四边形/多边形、线段、胶囊体、圆/椭圆、圆弧/扇形、平铺贴图、倾斜 UV 贴图四边形、精灵图集与地形条带。
- **单 Pass GPU 后处理（可选离屏 `sceneFBO`）**：
  - 最多 **4 个实时爆炸冲击波空气折射扭曲**（Heat Distortion）
  - 最多 **8 个动态点光源暖光照明**
  - 暗角、压制隧道、35mm 动态颗粒、闪白、血幕脉动与淡出黑屏
- **移动端友好**：GLSL ES 3.0 保守精度（`highp` / `mediump`）+ 内置带滞回防抖的自动动态分辨率控制器（`DynamicResolutionController`）。

## 最小使用示例
```ts
import { createWebGL2Context, GLBatcher2D, DynamicResolutionController } from './packages/gl2d-lite';

const canvas = document.querySelector('canvas')!;
const gl = createWebGL2Context(canvas)!;
const batch = new GLBatcher2D(gl);
const drs = new DynamicResolutionController();

function frame(timeSec: number) {
  batch.beginFrame(canvas.width, canvas.height, true); // true = 启用离屏 FBO 特效
  batch.setView(0, 0, window.innerWidth, window.innerHeight);

  batch.fillRect(100, 100, 120, 80, '#49583c');
  batch.fillCapsule(300, 100, 360, 180, 6, '#e6dcc4');

  batch.drawPostFx({
    time: timeSec,
    width: canvas.width,
    height: canvas.height,
    vignetteRgb: [6, 10, 14],
    vignetteAlpha: 0.56,
    suppression: 0,
    grainAlpha: 0.65,
    flashRgb: [255, 225, 170],
    flashAlpha: 0,
    bloodAlpha: 0,
    collapseAlpha: 0,
    fadeOutAlpha: 0,
  });
  requestAnimationFrame((t) => frame(t * 0.001));
}
```
