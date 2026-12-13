import { describe, expect, it } from "vitest";

import {
  appReducer,
  createInitialAppState,
} from "../../apps/web/src/app/state/app-state";
import type { DecodedImageInfo } from "../../apps/web/src/worker/protocol";

const source: DecodedImageInfo = {
  width: 48,
  height: 36,
  format: "PNG",
  formatLabel: "PNG",
  mime: "image/png",
  frames: 1,
  opaqueCount: 1716,
  translucentCount: 20,
  sourceName: "demo.png",
  fileSize: 1234,
};

describe("app reducer", () => {
  it("starts empty with default settings", () => {
    const state = createInitialAppState();
    expect(state.source).toBeNull();
    expect(state.crop).toBeNull();
    expect(state.cropMode).toBe(false);
    expect(state.loadPhase).toBe("empty");
    expect(state.settings.mode).toBe("strict");
    expect(state.exportState.phase).toBe("idle");
  });

  it("loads a source and resets crop/export state", () => {
    let state = createInitialAppState();
    state = appReducer(state, { type: "source/loading" });
    expect(state.loadPhase).toBe("loading");

    state = appReducer(state, { type: "source/loaded", source });
    expect(state.source?.sourceName).toBe("demo.png");
    expect(state.loadPhase).toBe("ready");
    expect(state.crop).toBeNull();
    expect(state.cropMode).toBe(false);
    expect(state.exportState.phase).toBe("idle");
  });

  it("keeps the previous source when a later open fails", () => {
    let state = createInitialAppState();
    state = appReducer(state, { type: "source/loaded", source });
    state = appReducer(state, { type: "source/loading" });
    state = appReducer(state, {
      type: "source/load-error",
      message: "unsupported",
    });

    expect(state.source).not.toBeNull();
    expect(state.loadPhase).toBe("ready");
    expect(state.error).toBe("unsupported");

    state = appReducer(state, { type: "error/clear" });
    expect(state.error).toBeNull();
  });

  it("clamps export progress and keeps running state across setting edits", () => {
    let state = createInitialAppState();
    state = appReducer(state, { type: "source/loaded", source });
    state = appReducer(state, { type: "export/start" });
    expect(state.exportState.phase).toBe("running");

    state = appReducer(state, { type: "export/progress", progress: 2 });
    expect(state.exportState.progress).toBe(1);
    state = appReducer(state, { type: "export/progress", progress: -1 });
    expect(state.exportState.progress).toBe(0);

    state = appReducer(state, {
      type: "settings/patch",
      patch: { mode: "merged", tolerance: 12 },
    });
    expect(state.settings.mode).toBe("merged");
    expect(state.settings.tolerance).toBe(12);
    expect(state.exportState.phase).toBe("running");
  });

  it("clears completed export status when settings change", () => {
    let state = createInitialAppState();
    state = appReducer(state, { type: "source/loaded", source });
    state = appReducer(state, {
      type: "export/done",
      message: "saved",
      byteLength: 4096,
      elapsedMs: 120,
    });
    expect(state.exportState.phase).toBe("done");

    state = appReducer(state, { type: "settings/patch", patch: { scale: 4 } });
    expect(state.exportState.phase).toBe("idle");
    expect(state.settings.scale).toBe(4);
  });

  it("clears crop when a new source is loaded or cleared", () => {
    let state = createInitialAppState();
    state = appReducer(state, { type: "source/loaded", source });
    state = appReducer(state, {
      type: "crop/set",
      crop: { x: 1, y: 2, width: 3, height: 4 },
    });
    expect(state.crop).not.toBeNull();
    expect(state.cropMode).toBe(true);

    state = appReducer(state, { type: "source/loaded", source });
    expect(state.crop).toBeNull();
    expect(state.cropMode).toBe(false);

    state = appReducer(state, {
      type: "crop/set",
      crop: { x: 1, y: 2, width: 3, height: 4 },
    });
    state = appReducer(state, { type: "source/cleared" });
    expect(state.crop).toBeNull();
    expect(state.cropMode).toBe(false);
    expect(state.source).toBeNull();
    expect(state.loadPhase).toBe("empty");
    expect(state.exportState.phase).toBe("idle");
  });

  it("clears crop but can keep crop mode for reselecting", () => {
    let state = createInitialAppState();
    state = appReducer(state, { type: "source/loaded", source });
    state = appReducer(state, {
      type: "crop/set",
      crop: { x: 1, y: 2, width: 3, height: 4 },
    });
    state = appReducer(state, { type: "crop/clear", exitMode: false });

    expect(state.crop).toBeNull();
    expect(state.cropMode).toBe(true);
  });

  it("exits crop mode on an Esc-style clear even without a crop", () => {
    let state = createInitialAppState();
    state = appReducer(state, { type: "source/loaded", source });
    state = appReducer(state, { type: "crop/mode", active: true });
    state = appReducer(state, { type: "crop/clear", exitMode: true });

    expect(state.crop).toBeNull();
    expect(state.cropMode).toBe(false);
  });
});
