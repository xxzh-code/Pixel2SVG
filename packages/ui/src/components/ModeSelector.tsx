import { PIXEL_MODES } from "@pixel2svg/core";
import type { PixelMode } from "@pixel2svg/core";

import { MODE_META } from "../runtime/modes";

export interface ModeSelectorProps {
  mode: PixelMode;
  onChange: (mode: PixelMode) => void;
  disabled?: boolean;
}

/** 四种输出模式切换；用 aria-pressed 表达选中，不依赖自绘指示器。 */
export function ModeSelector({ mode, onChange, disabled = false }: ModeSelectorProps) {
  return (
    <div className="mode-selector" role="group" aria-label="SVG 结构">
      {PIXEL_MODES.map((value) => {
        const meta = MODE_META[value];
        return (
          <button
            key={value}
            type="button"
            className="mode-option"
            aria-pressed={value === mode}
            data-mode={value}
            disabled={disabled}
            title={`${meta.rule}\n${meta.note(0)}`}
            onClick={() => onChange(value)}
          >
            <span className="mode-option__key">{value}</span>
            <span className="mode-option__label">{meta.label}</span>
          </button>
        );
      })}
    </div>
  );
}
