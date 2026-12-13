# Pixel2SVG v2

把一张位图**逐像素**翻译成 SVG：默认每个不完全透明的像素变成一个独立的 `1×1` 矢量正方形，严格模式下不做轮廓拟合、不做颜色聚类、不合并同色像素。

> **状态：Phase 3（Web 裁剪 + 像素 hover）已完成。**
> Web 版支持打开/拖拽/粘贴、Canvas 预览、四种输出模式、容差、Alpha 阈值、
> 裁剪选区、像素 hover、Worker 导出进度和 SVG 保存/下载；最近文件仅桌面版。
> 真实浏览器 smoke 已由 headless Edge 完成（裁剪、hover、下载）。
> 旧的 Python/Tkinter v1.5 应用已完整归档到 [`legacy/`](legacy/)，仅作为行为参照，不参与构建。

![Pixel2SVG Web MVP](docs/web-mvp.png)

## 目标

同一套 React + TypeScript 代码，交付两个产品：

- **Pixel2SVG Web**：纯静态站点，在浏览器内完成图片读取、预览、转换和下载，图片不上传。
- **Pixel2SVG Desktop**：Electron 壳，加载与 Web 相同的 renderer，增加原生文件对话框和窗口控制（Phase 4）。

转换核心只有一份纯 TypeScript 实现，不保留 Python 运行时。

## Web 版当前能力

- 打开文件、拖拽、`Ctrl+V` 粘贴
- PNG / JPEG / WebP / GIF / BMP（GIF 取首帧）
- 严格 rect、紧凑 path、合并块、轮廓四种输出
- 容差 0–100、Alpha 阈值 0–254、显示倍数 1–100
- 棋盘格透明预览、滚轮缩放、拖动平移、网格
- 预览由实际输出 SVG 生成，随模式、容差、Alpha 和裁剪同步
- 快速调整规则时只保留“当前 + 最新”预览，不排队堆积
- 区域数、透明/半透明、体积与预览同一次生成，不再“导出时算”
- 裁剪选区，统计与导出共用同一 crop
- 像素 hover：原图坐标、`#RRGGBB`、alpha、阈值忽略标记
- Worker 中执行导出，显示进度、可取消
- File System Access API 保存，降级为浏览器下载
- 24 MP Web 像素上限
- 纯本地处理，不上传图片

## 仓库结构

```text
Pixel2SVG/
├── apps/
│   ├── web/          # Vite + React + TypeScript Web 应用（Electron 复用其构建产物）
│   └── desktop/      # Electron 占位（Phase 4 实现，当前不安装 Electron）
├── packages/
│   ├── core/         # 纯 TS 类型与转换核心（不依赖 DOM/Node/React）
│   ├── ui/           # React 组件与设计系统
│   └── platform/     # PlatformAdapter 类型与 browser/electron 实现
├── tests/            # 根级 Vitest 测试
├── legacy/           # Python/Tkinter v1.5 归档，不参与 v2 构建
└── .github/workflows # 最小 CI
```

依赖方向：`apps/web → packages/ui → packages/core`，平台能力通过 `packages/platform` 注入。

## 环境要求

- Node.js 24（`>=24 <25`）
- pnpm 11（`>=11 <12`）
- 仓库通过 `packageManager` 和 `engines` 固定主版本

## 常用命令

```bash
pnpm install       # 安装 workspace 依赖
pnpm dev:web       # 启动 Web 开发服务器
pnpm typecheck     # 所有 package + 根级测试的 TypeScript 检查
pnpm lint          # ESLint
pnpm test          # Vitest
pnpm build:web     # 构建静态 Web 产物到 apps/web/dist
pnpm preview:web   # 本地预览构建产物
```

## 路线图

| 阶段 | 内容 |
| --- | --- |
| Phase 0 | 规划、`rewrite` 分支、pnpm workspace、可编译骨架、最小 CI |
| Phase 1 | TypeScript 核心、四种输出模式、golden 基线 |
| Phase 2 | Web MVP：打开、预览、四模式、容差、Alpha、Worker 导出 |
| Phase 3 | 裁剪、像素 hover、真实浏览器 smoke 与边界打磨 |
| Phase 4 | Electron 桌面壳、原生文件与窗口能力 |
| Phase 5 | 发布：GitHub Pages、Windows 安装包 |

## 隐私

Web 版是纯静态应用：图片、SVG 和设置都不会上传到任何服务器。

## 许可证

[MIT](LICENSE)
