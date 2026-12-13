import { describe, expect, it } from "vitest";

import {
  appReducer,
  createInitialAppState,
} from "../../apps/web/src/app/state/app-state";
import type { DecodedImageInfo, MeasureResult } from "../../apps/web/src/worker/protocol";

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

const measure: MeasureResult = {
  pixelCount: 1728,
  opaqueCount: 1716,
  translucentCount: 20,
  alphaThreshold: 0,
  shapeCount: 1716,
  colorCount: null,
  pathChars: 0,
  estimatedBytes: 100000,
  exceedsMeasureLimit: false,
};

describe("app reducer", () => {
  it("starts empty with default settings", () => {
    const state = createInitialAppState();
    expect(state.source).toBeNull();
    expect(state.crop).toBeNull();
    expect(state.cropMode).toBe(false);
    expect(state.loadPhase).toBe("empty");
    expect(state.settings.mode).toBe("strict");
    expect(state.measure.status).toBe("idle");
    expect(state.exportState.phase).toBe("idle");
  });

  it("loads a source and resets derived state", () => {
    let state = createInitialAppState();
    state = appReducer(state, { type: "source/loading" });
    expect(state.loadPhase).toBe("loading");

    state = appReducer(state, { type: "source/loaded", source });
    expect(state.source?.sourceName).toBe("demo.png");
    expect(state.loadPhase).toBe("ready");
    expect(state.measure.status).toBe("idle");

    state = appReducer(state, { type: "measure/pending", requestKey: "strict" });
    state = appReducer(state, {
      type: "measure/ready",
      result: measure,
      requestKey: "strict",
    });
    expect(state.measure.status).toBe("ready");
    expect(state.measure.result?.shapeCount).toBe(1716);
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

  it("resets a stuck measure request without losing a matching result", () => {
    let state = createInitialAppState();
    state = appReducer(state, { type: "source/loaded", source });
    state = appReducer(state, {
      type: "measure/ready",
      result: measure,
      requestKey: "strict|0|0",
    });
    state = appReducer(state, {
      type: "measure/pending",
      requestKey: "strict|0|0",
    });
    state = appReducer(state, { type: "measure/reset", currentKey: "strict|0|0" });

    expect(state.measure.status).toBe("idle");
    expect(state.measure.message).toBeNull();
    expect(state.measure.requestKey).toBeNull();
    expect(state.measure.result?.alphaThreshold).toBe(0);
    expect(state.measure.resultKey).toBe("strict|0|0");
  });

  it("drops a reset result that no longer matches the current settings", () => {
    let state = createInitialAppState();
    state = appReducer(state, { type: "source/loaded", source });
    state = appReducer(state, {
      type: "measure/ready",
      result: measure,
      requestKey: "strict|0|0",
    });
    state = appReducer(state, { type: "measure/reset", currentKey: "merged|8|0" });

    expect(state.measure.status).toBe("idle");
    expect(state.measure.result).toBeNull();
    expect(state.measure.resultKey).toBeNull();
  });

  it("clears stale stats immediately when mode/tolerance/alpha changes", () => {
    let state = createInitialAppState();
    state = appReducer(state, { type: "source/loaded", source });
    state = appReducer(state, {
      type: "measure/ready",
      result: measure,
      requestKey: "strict|0|0",
    });
    state = appReducer(state, { type: "settings/patch", patch: { mode: "merged" } });

    expect(state.measure.status).toBe("pending");
    expect(state.measure.result).toBeNull();
    expect(state.measure.resultKey).toBeNull();
  });

  it("keeps stats when only display settings change", () => {
    let state = createInitialAppState();
    state = appReducer(state, { type: "source/loaded", source });
    state = appReducer(state, {
      type: "measure/ready",
      result: measure,
      requestKey: "strict|0|0",
    });
    state = appReducer(state, { type: "settings/patch", patch: { scale: 4 } });

    expect(state.measure.status).toBe("ready");
    expect(state.measure.result).not.toBeNull();
  });

  it("drops stale result when a different key starts measuring", () => {
    let state = createInitialAppState();
    state = appReducer(state, { type: "source/loaded", source });
    state = appReducer(state, {
      type: "measure/ready",
      result: measure,
      requestKey: "strict|0|0",
    });
    state = appReducer(state, {
      type: "measure/pending",
      requestKey: "merged|8|0",
    });

    expect(state.measure.status).toBe("pending");
    expect(state.measure.result).toBeNull();
    expect(state.measure.resultKey).toBeNull();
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

  it("resets crop when a new source is loaded or cleared", () => {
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
  });

  it("clears stats and export status when crop changes", () => {
    let state = createInitialAppState();
    state = appReducer(state, { type: "source/loaded", source });
    state = appReducer(state, {
      type: "measure/ready",
      result: measure,
      requestKey: "strict|0|0|full",
    });
    state = appReducer(state, {
      type: "export/done",
      message: "saved",
      byteLength: 100,
      elapsedMs: 10,
    });

    state = appReducer(state, {
      type: "crop/set",
      crop: { x: 1, y: 2, width: 3, height: 4 },
    });
    expect(state.crop).toEqual({ x: 1, y: 2, width: 3, height: 4 });
    expect(state.cropMode).toBe(true);
    expect(state.measure.status).toBe("pending");
    expect(state.measure.result).toBeNull();
    expect(state.measure.resultKey).toBeNull();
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
    expect(state.measure.status).toBe("pending");
  });

  it("exits crop mode on Esc-style clear even without a crop", () => {
    let state = createInitialAppState();
    state = appReducer(state, { type: "source/loaded", source });
    state = appReducer(state, { type: "crop/mode", active: true });
    state = appReducer(state, { type: "crop/clear", exitMode: true });

    expect(state.crop).toBeNull();
    expect(state.cropMode).toBe(false);
  });

  it("clears the source and derived state", () => {
    let state = createInitialAppState();
    state = appReducer(state, { type: "source/loaded", source });
    state = appReducer(state, { type: "source/cleared" });

    expect(state.source).toBeNull();
    expect(state.loadPhase).toBe("empty");
    expect(state.measure.status).toBe("idle");
    expect(state.exportState.phase).toBe("idle");
  });
});
