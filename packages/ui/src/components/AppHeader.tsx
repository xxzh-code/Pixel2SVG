export interface AppHeaderProps {
  onOpen: () => void;
  onExport: () => void;
  canOpen: boolean;
  canExport: boolean;
  exporting: boolean;
}

/** Web 头：沿用 v1.5 的深墨绿条、硬边框和珊瑚色主操作。 */
export function AppHeader({
  onOpen,
  onExport,
  canOpen,
  canExport,
  exporting,
}: AppHeaderProps) {
  return (
    <header className="app-header">
      <div className="app-brand">
        <span className="app-brand__mark" aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
        </span>
        <div className="app-brand__lockup">
          <h1 className="app-brand__name">Pixel2SVG</h1>
          <span className="app-brand__sub">像素矢量工坊 / 一个像素，一个正方形</span>
        </div>
        <span className="app-brand__version">v2</span>
      </div>

      <div className="app-header__actions">
        <button
          type="button"
          className="button button--ghost-dark"
          onClick={onOpen}
          disabled={!canOpen}
          title="打开图片（Ctrl+O）"
        >
          打开图片
        </button>
        <button
          type="button"
          className="button button--primary"
          onClick={onExport}
          disabled={!canExport}
          title="导出 SVG（Ctrl+S）"
        >
          {exporting ? "导出中…" : "导出 SVG"}
        </button>
        <span className="app-header__privacy" title="图片只在本地浏览器内处理">
          本地处理
        </span>
      </div>
    </header>
  );
}
