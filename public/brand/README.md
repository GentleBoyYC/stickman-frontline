# 固定品牌标题资产（STICKMAN WORLD WAR）

本目录保存由 [`src/render/carvedTitle.ts`](../../src/render/carvedTitle.ts) 唯一真源导出的**固定透明底超清灰石雕花标题**，可直接用于游戏主菜单、网页、PPT、视频封面、商店图与 README，无需运行时重绘。

## 文件清单

| 文件 | 尺寸 | 特点 | 推荐用途 |
| :--- | :--- | :--- | :--- |
| `stickman-world-war-logo-single.png` | `1840 × 224` | 透明底 · 单行冷灰石刻 | 横版封面、网页横幅、视频片头 |
| `stickman-world-war-logo-single-fire.png` | `1840 × 224` | 透明底 · 底部微带暖橙火光反光 | 叠加在爆炸/火场暗色背景上 |
| `stickman-world-war-logo-stacked.png` | `1020 × 360` | 透明底 · 双行冷灰石刻 | 游戏主菜单（已默认引用）、竖版海报、方形图标 |

## 如何随时修改并重新导出

1. 直接编辑 [`src/render/carvedTitle.ts`](../../src/render/carvedTitle.ts)（可修改字母材质渐变、裂纹密度、或任意一个微缩火柴人/坦克/残旗的位置与姿势）。
2. 启动开发服务（`npm run dev`），打开 `http://127.0.0.1:5195/poster-studio/` 实时预览并点击顶部按钮一键导出新版透明底标题 PNG，覆盖到本目录即可让游戏主菜单与所有调用处同步更新。
