import { describe, expect, it, vi } from "vitest";

import {
  saveSvgToTargetOrDownload,
  type SvgDownloader,
  type SvgSaveTarget,
} from "@pixel2svg/platform/browser";

function fileTarget(createWritable: () => Promise<unknown>): Extract<SvgSaveTarget, { kind: "file" }> {
  return {
    kind: "file",
    name: "demo.svg",
    handle: { createWritable } as unknown as FileSystemFileHandle,
  };
}

const content = new Blob(["<svg/>"], { type: "image/svg+xml" });

describe("save fallback", () => {
  it("saves through the picked file handle", async () => {
    const write = vi.fn(async () => undefined);
    const close = vi.fn(async () => undefined);
    const downloader = vi.fn<SvgDownloader>(() => ({ status: "downloaded" }));

    const result = await saveSvgToTargetOrDownload(
      fileTarget(async () => ({ write, close })),
      content,
      "demo.svg",
      downloader,
    );

    expect(result.status).toBe("saved");
    expect(write).toHaveBeenCalledWith(content);
    expect(close).toHaveBeenCalledTimes(1);
    expect(downloader).not.toHaveBeenCalled();
  });

  it("falls back to download when writing the picked file fails", async () => {
    const close = vi.fn(async () => undefined);
    const downloader = vi.fn<SvgDownloader>(() => ({ status: "downloaded" }));

    const result = await saveSvgToTargetOrDownload(
      fileTarget(async () => ({
        write: async () => {
          throw new Error("disk full");
        },
        close,
      })),
      content,
      "demo.svg",
      downloader,
    );

    expect(result.status).toBe("downloaded");
    expect(downloader).toHaveBeenCalledWith(content, "demo.svg");
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("falls back to download when closing the file fails", async () => {
    const downloader = vi.fn<SvgDownloader>(() => ({ status: "downloaded" }));

    const result = await saveSvgToTargetOrDownload(
      fileTarget(async () => ({
        write: async () => undefined,
        close: async () => {
          throw new Error("handle revoked");
        },
      })),
      content,
      "demo.svg",
      downloader,
    );

    expect(result.status).toBe("downloaded");
    expect(downloader).toHaveBeenCalledTimes(1);
  });

  it("does not download when the user cancelled the picker", async () => {
    const downloader = vi.fn<SvgDownloader>(() => ({ status: "downloaded" }));
    const result = await saveSvgToTargetOrDownload(
      { kind: "cancelled" },
      content,
      "demo.svg",
      downloader,
    );

    expect(result.status).toBe("cancelled");
    expect(downloader).not.toHaveBeenCalled();
  });

  it("downloads directly when File System Access is unavailable", async () => {
    const downloader = vi.fn<SvgDownloader>(() => ({ status: "downloaded" }));
    const result = await saveSvgToTargetOrDownload(
      { kind: "download" },
      content,
      "demo.svg",
      downloader,
    );

    expect(result.status).toBe("downloaded");
    expect(downloader).toHaveBeenCalledWith(content, "demo.svg");
  });
});
