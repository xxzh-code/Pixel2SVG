import { PIXEL_MODES, type PixelMode } from "@pixel2svg/core";

import "./styles/app.css";

const MODE_LABELS = {
  strict: "严格逐像素",
  compact: "紧凑 path",
  merged: "合并块",
  outline: "轮廓合并",
} satisfies Record<PixelMode, string>;

/**
 * Phase 0 的占位 App 壳。
 *
 * 只展示产品名、阶段和规划中的输出模式；不包含图片读取、预览或导出逻辑。
 */
export function App() {
  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="app-brand">
          <span className="app-brand__mark" aria-hidden="true" />
          <span className="app-brand__name">Pixel2SVG</span>
          <span className="app-brand__version">v2</span>
        </div>
        <span className="app-badge">Web scaffold</span>
      </header>

      <main className="app-main">
        <p className="app-eyebrow">Phase 0 · Monorepo scaffold</p>
        <h1 className="app-title">像素，原样变成矢量。</h1>
        <p className="app-lede">
          这是 Pixel2SVG v2 的 Web 占位界面。图像读取、预览、裁剪与 SVG
          导出将在后续阶段接入；当前页面只用于验证 workspace 和构建链路。
        </p>

        <section className="app-panel" aria-labelledby="modes-heading">
          <h2 id="modes-heading" className="app-panel__title">
            规划中的输出模式
          </h2>
          <ul className="mode-list">
            {PIXEL_MODES.map((mode) => (
              <li key={mode} className="mode-list__item">
                <span className="mode-list__key">{mode}</span>
                <span className="mode-list__label">{MODE_LABELS[mode]}</span>
              </li>
            ))}
          </ul>
        </section>

        <dl className="app-facts">
          <div className="app-facts__item">
            <dt>UI</dt>
            <dd>React + TypeScript + Vite</dd>
          </div>
          <div className="app-facts__item">
            <dt>Core</dt>
            <dd>纯 TS，不依赖 DOM / Node / React</dd>
          </div>
          <div className="app-facts__item">
            <dt>Privacy</dt>
            <dd>纯本地处理，图片不上传</dd>
          </div>
        </dl>
      </main>

      <footer className="app-footer">
        <span>Pixel2SVG v2 · Phase 0</span>
        <span>MIT License</span>
      </footer>
    </div>
  );
}
