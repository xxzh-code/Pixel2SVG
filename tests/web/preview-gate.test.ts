import { describe, expect, it, vi } from "vitest";

import { PreviewRequestGate } from "../../apps/web/src/app/preview-gate";

describe("PreviewRequestGate", () => {
  it("only accepts the latest request token", () => {
    const gate = new PreviewRequestGate();
    const first = gate.next();
    const second = gate.next();

    expect(gate.isCurrent(first)).toBe(false);
    expect(gate.isCurrent(second)).toBe(true);
  });

  it("invalidates all outstanding requests", () => {
    const gate = new PreviewRequestGate();
    const token = gate.next();
    gate.invalidate();

    expect(gate.isCurrent(token)).toBe(false);

    const next = gate.next();
    expect(gate.isCurrent(next)).toBe(true);
  });

  it("closes the bitmap of a stale preview", () => {
    const gate = new PreviewRequestGate();
    const first = gate.next();
    const second = gate.next();
    const close = vi.fn();
    const stale = { bitmap: { close } as unknown as ImageBitmap };
    const current = { bitmap: { close: vi.fn() } as unknown as ImageBitmap };

    expect(gate.accept(first, stale)).toBe(false);
    expect(close).toHaveBeenCalledTimes(1);
    expect(gate.accept(second, current)).toBe(true);
    expect(current.bitmap.close).not.toHaveBeenCalled();
  });
});
