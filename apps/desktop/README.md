# Pixel2SVG Desktop（Phase 4 占位）

本目录是 Electron 桌面壳的占位，**Phase 0 不安装 Electron，也没有可运行代码**。

计划：

- `src/main.ts`：创建 `BrowserWindow`，加载 `apps/web/dist/index.html`；开发模式加载 Vite dev server。
- `src/preload.ts`：通过 `contextBridge` 暴露白名单 API（打开/保存/剪贴板/设置/窗口控制）。
- `electron-builder` 配置：Windows NSIS 优先，后续补 macOS/Linux。
- 安全约定：`contextIsolation: true`、`nodeIntegration: false`、renderer 不直接访问 Node/IPC。
- 复用与 Web 完全相同的 renderer 构建产物，不复制业务逻辑。

实现前先阅读仓库根目录 README 和 `packages/platform` 的 `PlatformAdapter` 类型。
