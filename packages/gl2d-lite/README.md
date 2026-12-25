# gl2d-lite — 轻量零依赖 WebGL2 2D 微引擎

从 `STICKMAN WORLD WAR` 抽离出来的纯 TypeScript 零依赖 2D WebGL2 渲染与运行底座。以后新开任何横版射击、塔防、Roguelike、动作或策略小游戏，直接复制本目录即可开箱即用。

## 模块清单
| 文件 | 功能 |
| --- | --- |
| `glContext.ts` | WebGL2 上下文创建、移动端安全参数与支持度探测 |
| `shaders.ts` | 保守精度 GLSL ES 3.0 着色器（纯色/渐变、贴图精灵、单 pass 后处理） |
| `batcher.ts` | 预分配 `Float32Array` 零 GC 顶点合批器 + 可选离屏 `sceneFBO`（4 路冲击波折射 + 8 路动态点光源） |
| `textures.ts` | 通用 `GLTextureStore`：Shelf Packing 精灵图集打包 + 异步平铺贴图加载与自动回退 |
| `loop.ts` | `FixedStepLoop`：固定步长主循环（防螺旋死亡、支持暂停/恢复） |
| `particlePool.ts` | `ParticlePool`：基于 TypedArray 的零 GC 粒子对象池（SoA + swap-remove） |
| `drs.ts` | `DynamicResolutionController`：带滞回防抖的自动动态分辨率缩放 |
| `colorUtil.ts` | 带缓存的 CSS 颜色解析器（`#hex` / `rgb` / `rgba`） |
| `demo.html` / `demo.ts` | 最小可运行交互演示页（点击触发冲击波折射 + 动态光 + 粒子爆破） |

## 最小运行方式
在 Vite 开发服务器下直接打开 `/packages/gl2d-lite/demo.html`，或在你的新项目里直接引用：

```ts
import {
  createWebGL2Context,
  GLBatcher2D,
  GLTextureStore,
  FixedStepLoop,
  ParticlePool,
  DynamicResolutionController,
} from './packages/gl2d-lite';
```
