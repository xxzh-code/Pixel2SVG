import { describe, expect, it } from "vitest";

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
});
