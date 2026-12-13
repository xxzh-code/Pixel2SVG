import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ConversionWorkerClient,
  ExportCancelledError,
  PreviewSupersededError,
  WorkerRequestError,
} from "../../apps/web/src/worker/client";
import type {
  DecodedImageInfo,
  ExportRequestOptions,
  ExportStats,
  WorkerRequest,
} from "../../apps/web/src/worker/protocol";

const info: DecodedImageInfo = {
  width: 48,
  height: 36,
  format: "PNG",
  formatLabel: "PNG",
  mime: "image/png",
  frames: 1,
  opaqueCount: 1716,
  translucentCount: 0,
  sourceName: "demo.png",
  fileSize: 1234,
};

const stats: ExportStats = {
  rectCount: 1716,
  colorPaths: 0,
  width: 48,
  height: 36,
  displayWidth: 48,
  displayHeight: 36,
  byteLength: 4096,
};

const previewStats = {
  width: 20,
  height: 10,
  pixelCount: 200,
  opaqueCount: 150,
  translucentCount: 2,
  shapeCount: 12,
  byteSize: 777,
};

const options: ExportRequestOptions = {
  mode: "strict",
  tolerance: 0,
  alphaThreshold: 0,
  scale: 1,
};

class FakeWorker {
  static instances: FakeWorker[] = [];

  onmessage: ((event: MessageEvent<unknown>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  onmessageerror: (() => void) | null = null;
  readonly posted: WorkerRequest[] = [];
  terminated = false;

  constructor(
    readonly url: URL,
    readonly workerOptions?: WorkerOptions,
  ) {
    FakeWorker.instances.push(this);
  }

  postMessage(message: WorkerRequest): void {
    this.posted.push(message);
  }

  terminate(): void {
    this.terminated = true;
  }

  emit(payload: unknown): void {
    this.onmessage?.({ data: payload } as MessageEvent<unknown>);
  }

  lastRequest(): WorkerRequest {
    const request = this.posted.at(-1);
    if (!request) {
      throw new Error("fake worker received no requests");
    }
    return request;
  }
}

function decodeRequest(): Extract<WorkerRequest, { type: "decode" }> {
  const request = FakeWorker.instances.at(-1)?.lastRequest();
  if (!request || request.type !== "decode") {
    throw new Error("expected a decode request");
  }
  return request;
}

async function waitForRequest(worker: FakeWorker, type: WorkerRequest["type"]): Promise<void> {
  await vi.waitFor(() => {
    expect(worker.posted.some((request) => request.type === type)).toBe(true);
  });
}

function fakeBitmap(): { bitmap: ImageBitmap; close: ReturnType<typeof vi.fn> } {
  const close = vi.fn();
  return {
    bitmap: { width: 48, height: 36, close } as unknown as ImageBitmap,
    close,
  };
}

async function waitForFirstWorkerDecode(): Promise<FakeWorker> {
  await vi.waitFor(() => {
    const worker = FakeWorker.instances[0];
    expect(worker?.posted.some((request) => request.type === "decode")).toBe(true);
  });
  return FakeWorker.instances[0]!;
}

async function decodedClient(): Promise<{
  client: ConversionWorkerClient;
  worker: FakeWorker;
}> {
  const client = new ConversionWorkerClient();
  const file = new File([new Uint8Array([1])], "demo.png", { type: "image/png" });
  const loadPromise = client.loadFile(file);
  const worker = await waitForFirstWorkerDecode();
  worker.emit({
    type: "decoded",
    requestId: decodeRequest().requestId,
    bitmap: fakeBitmap().bitmap,
    info,
  });
  await loadPromise;
  return { client, worker };
}

describe("ConversionWorkerClient", () => {
  beforeEach(() => {
    FakeWorker.instances = [];
    vi.stubGlobal("Worker", FakeWorker);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("decodes a file and delivers the preview bitmap", async () => {
    const onDecoded = vi.fn();
    const client = new ConversionWorkerClient({ onDecoded });
    const file = new File([new Uint8Array([1, 2, 3, 4])], "demo.png", {
      type: "image/png",
    });

    const loadPromise = client.loadFile(file);
    await vi.waitFor(() => {
      expect(FakeWorker.instances).toHaveLength(1);
      expect(FakeWorker.instances[0]!.posted).toHaveLength(1);
    });

    const worker = FakeWorker.instances[0]!;
    const request = decodeRequest();
    expect(request.file).toEqual({ name: "demo.png", mime: "image/png", size: 4 });
    expect(request.bytes).toBeInstanceOf(ArrayBuffer);

    const { bitmap } = fakeBitmap();
    worker.emit({ type: "decoded", requestId: request.requestId, bitmap, info });

    await expect(loadPromise).resolves.toEqual(info);
    expect(onDecoded).toHaveBeenCalledWith(info, bitmap);
    client.dispose();
  });

  it("ignores a stale decode when a new load starts before it finishes", async () => {
    const onDecoded = vi.fn();
    const client = new ConversionWorkerClient({ onDecoded });
    const fileA = new File([new Uint8Array([1])], "a.png", { type: "image/png" });
    const fileB = new File([new Uint8Array([2])], "b.png", { type: "image/png" });

    const promiseA = client.loadFile(fileA);
    const promiseB = client.loadFile(fileB);
    await vi.waitFor(() => {
      const worker = FakeWorker.instances[0];
      expect(worker?.posted.filter((request) => request.type === "decode")).toHaveLength(2);
    });
    const worker = FakeWorker.instances[0]!;
    const requests = worker.posted.filter(
      (request): request is Extract<WorkerRequest, { type: "decode" }> =>
        request.type === "decode",
    );
    const requestA = requests.find((request) => request.file.name === "a.png");
    const requestB = requests.find((request) => request.file.name === "b.png");
    expect(requestA).toBeDefined();
    expect(requestB).toBeDefined();

    const stale = fakeBitmap();
    worker.emit({
      type: "decoded",
      requestId: requestA!.requestId,
      bitmap: stale.bitmap,
      info,
    });
    // 旧解码只完成自己的 promise，不交付预览、不覆盖当前来源。
    await expect(promiseA).resolves.toEqual(info);
    expect(stale.close).toHaveBeenCalledTimes(1);
    expect(onDecoded).not.toHaveBeenCalled();

    const current = fakeBitmap();
    worker.emit({
      type: "decoded",
      requestId: requestB!.requestId,
      bitmap: current.bitmap,
      info: { ...info, sourceName: "b.png" },
    });
    await expect(promiseB).resolves.toEqual({ ...info, sourceName: "b.png" });
    expect(onDecoded).toHaveBeenCalledTimes(1);
    expect(onDecoded).toHaveBeenCalledWith(
      { ...info, sourceName: "b.png" },
      current.bitmap,
    );
    expect(current.close).not.toHaveBeenCalled();
    client.dispose();
  });

  it("streams export progress and returns SVG bytes", async () => {
    const client = new ConversionWorkerClient();
    const file = new File([new Uint8Array([1])], "demo.png", { type: "image/png" });

    const loadPromise = client.loadFile(file);
    const worker = await waitForFirstWorkerDecode();
    worker.emit({
      type: "decoded",
      requestId: decodeRequest().requestId,
      bitmap: fakeBitmap().bitmap,
      info,
    });
    await loadPromise;

    const progress: Array<[number, number]> = [];
    const exportPromise = client.exportSvg(options, (done, total) => {
      progress.push([done, total]);
    });
    await waitForRequest(worker, "export");
    const request = worker.lastRequest();
    if (request.type !== "export") {
      throw new Error("expected export request");
    }
    expect(request.options).toEqual(options);

    worker.emit({
      type: "export-progress",
      requestId: request.requestId,
      done: 5,
      total: 10,
    });
    expect(progress).toEqual([[5, 10]]);

    const svgBytes = new TextEncoder().encode("<svg/>").buffer;
    worker.emit({
      type: "exported",
      requestId: request.requestId,
      svgBytes,
      stats,
      elapsedMs: 12,
    });
    await expect(exportPromise).resolves.toEqual({ stats, svgBytes, elapsedMs: 12 });
    client.dispose();
  });

  it("rejects a failed request with the worker error name", async () => {
    const client = new ConversionWorkerClient();
    const file = new File([new Uint8Array([1])], "demo.png", { type: "image/png" });
    const loadPromise = client.loadFile(file);
    const worker = await waitForFirstWorkerDecode();
    const request = decodeRequest();

    worker.emit({
      type: "failed",
      requestId: request.requestId,
      errorName: "UnsupportedImageFormatError",
      message: "TIFF 暂不支持",
    });

    await expect(loadPromise).rejects.toBeInstanceOf(WorkerRequestError);
    await expect(loadPromise).rejects.toMatchObject({
      name: "UnsupportedImageFormatError",
      message: "TIFF 暂不支持",
    });
    client.dispose();
  });

  it("cancels by terminating the worker and re-decoding on the next operation", async () => {
    const client = new ConversionWorkerClient();
    const file = new File([new Uint8Array([1])], "demo.png", { type: "image/png" });

    const loadPromise = client.loadFile(file);
    await waitForFirstWorkerDecode();
    const firstWorker = FakeWorker.instances[0]!;
    const { bitmap } = fakeBitmap();
    firstWorker.emit({
      type: "decoded",
      requestId: decodeRequest().requestId,
      bitmap,
      info,
    });
    await loadPromise;

    const exportPromise = client.exportSvg(options);
    await waitForRequest(firstWorker, "export");
    client.cancelExport();

    await expect(exportPromise).rejects.toBeInstanceOf(ExportCancelledError);
    expect(firstWorker.terminated).toBe(true);

    // 取消后重新导出会创建新 Worker，并先重新解码原始 File。
    const nextExport = client.exportSvg(options);
    await vi.waitFor(() => {
      const worker = FakeWorker.instances[1];
      expect(worker?.posted.some((request) => request.type === "decode")).toBe(true);
    });
    const secondWorker = FakeWorker.instances[1]!;
    const decode = decodeRequest();
    const { bitmap: secondBitmap, close: closeSecondBitmap } = fakeBitmap();
    secondWorker.emit({
      type: "decoded",
      requestId: decode.requestId,
      bitmap: secondBitmap,
      info,
    });
    // 同一来源重解码不再交付预览：新位图应被关闭，预览保持用户缩放/平移。
    expect(closeSecondBitmap).toHaveBeenCalledTimes(1);
    await waitForRequest(secondWorker, "export");
    const request = secondWorker.lastRequest();
    if (request.type !== "export") {
      throw new Error("expected export request");
    }
    secondWorker.emit({
      type: "exported",
      requestId: request.requestId,
      svgBytes: new ArrayBuffer(8),
      stats,
      elapsedMs: 1,
    });
    await expect(nextExport).resolves.toBeTruthy();
    client.dispose();
  });

  it("generates an output preview with the export geometry", async () => {
    const client = new ConversionWorkerClient();
    const file = new File([new Uint8Array([1])], "demo.png", { type: "image/png" });
    const loadPromise = client.loadFile(file);
    const worker = await waitForFirstWorkerDecode();
    worker.emit({
      type: "decoded",
      requestId: decodeRequest().requestId,
      bitmap: fakeBitmap().bitmap,
      info,
    });
    await loadPromise;

    const previewOptions = {
      mode: "merged" as const,
      tolerance: 8,
      alphaThreshold: 0,
      crop: { x: 2, y: 3, width: 20, height: 10 },
    };
    const previewPromise = client.preview(previewOptions);
    await waitForRequest(worker, "preview");
    const request = worker.lastRequest();
    if (request.type !== "preview") {
      throw new Error("expected preview request");
    }
    expect(request.options).toEqual(previewOptions);

    const output = fakeBitmap();
    worker.emit({
      type: "previewed",
      requestId: request.requestId,
      bitmap: output.bitmap,
      width: 20,
      height: 10,
      stats: previewStats,
      elapsedMs: 7,
      crop: previewOptions.crop,
    });

    await expect(previewPromise).resolves.toEqual({
      bitmap: output.bitmap,
      fastPath: false,
      width: 20,
      height: 10,
      elapsedMs: 7,
      stats: previewStats,
      crop: previewOptions.crop,
    });
    client.dispose();
  });

  it("resolves a fast-path preview without a bitmap and never rasterizes on main", async () => {
    const { client, worker } = await decodedClient();
    const createImageBitmap = vi.fn();
    vi.stubGlobal("createImageBitmap", createImageBitmap);
    const fastStats = { ...previewStats, width: 48, height: 36, pixelCount: 1728 };

    const previewPromise = client.preview({
      mode: "strict",
      tolerance: 0,
      alphaThreshold: 0,
    });
    await waitForRequest(worker, "preview");
    const request = worker.lastRequest();
    if (request.type !== "preview") {
      throw new Error("expected preview request");
    }
    worker.emit({
      type: "previewed",
      requestId: request.requestId,
      fastPath: true,
      width: 48,
      height: 36,
      stats: fastStats,
      elapsedMs: 3,
    });

    await expect(previewPromise).resolves.toEqual({
      bitmap: null,
      fastPath: true,
      width: 48,
      height: 36,
      elapsedMs: 3,
      stats: fastStats,
    });
    expect(createImageBitmap).not.toHaveBeenCalled();
    client.dispose();
  });

  it("rejects Worker rasterization failure without a main-thread fallback", async () => {
    const { client, worker } = await decodedClient();
    const createImageBitmap = vi.fn();
    vi.stubGlobal("createImageBitmap", createImageBitmap);

    const previewPromise = client.preview({
      mode: "merged",
      tolerance: 8,
      alphaThreshold: 0,
    });
    await waitForRequest(worker, "preview");
    const request = worker.lastRequest();
    if (request.type !== "preview") {
      throw new Error("expected preview request");
    }
    worker.emit({
      type: "failed",
      requestId: request.requestId,
      message: "Worker 无法光栅化预览 SVG：decode failed",
      errorName: "Error",
    });

    await expect(previewPromise).rejects.toBeInstanceOf(WorkerRequestError);
    expect(createImageBitmap).not.toHaveBeenCalled();
    client.dispose();
  });

  it("keeps one preview in flight and only retains the latest pending", async () => {
    const { client, worker } = await decodedClient();
    const firstOptions = {
      mode: "merged" as const,
      tolerance: 1,
      alphaThreshold: 0,
    };
    const staleOptions = { ...firstOptions, tolerance: 2 };
    const latestOptions = { ...firstOptions, tolerance: 3 };

    const first = client.preview(firstOptions);
    await waitForRequest(worker, "preview");
    const firstRequest = worker.lastRequest();
    if (firstRequest.type !== "preview") {
      throw new Error("expected preview request");
    }
    const previewCount = () =>
      worker.posted.filter((request) => request.type === "preview").length;
    expect(previewCount()).toBe(1);

    const staleExpectation = expect(
      client.preview(staleOptions),
    ).rejects.toBeInstanceOf(PreviewSupersededError);
    const latest = client.preview(latestOptions);
    await staleExpectation;
    // 旧 pending 被覆盖，Worker 中没有第二个 preview 排队。
    expect(previewCount()).toBe(1);

    const firstBitmap = fakeBitmap();
    worker.emit({
      type: "previewed",
      requestId: firstRequest.requestId,
      bitmap: firstBitmap.bitmap,
      width: 20,
      height: 10,
      stats: previewStats,
      elapsedMs: 4,
    });
    await expect(first).resolves.toMatchObject({
      bitmap: firstBitmap.bitmap,
      fastPath: false,
    });

    await vi.waitFor(() => {
      expect(previewCount()).toBe(2);
    });
    const latestRequest = worker.lastRequest();
    if (latestRequest.type !== "preview") {
      throw new Error("expected latest preview request");
    }
    expect(latestRequest.options).toEqual(latestOptions);

    const latestBitmap = fakeBitmap();
    worker.emit({
      type: "previewed",
      requestId: latestRequest.requestId,
      bitmap: latestBitmap.bitmap,
      width: 20,
      height: 10,
      stats: { ...previewStats, byteSize: 999 },
      elapsedMs: 5,
    });
    await expect(latest).resolves.toMatchObject({
      bitmap: latestBitmap.bitmap,
      stats: { byteSize: 999 },
    });
    client.dispose();
  });

  it("drops queued previews on export without preempting the active one", async () => {
    const { client, worker } = await decodedClient();
    const active = client.preview({
      mode: "merged",
      tolerance: 1,
      alphaThreshold: 0,
    });
    await waitForRequest(worker, "preview");
    const activeRequest = worker.lastRequest();
    if (activeRequest.type !== "preview") {
      throw new Error("expected preview request");
    }
    const queuedPromise = client.preview({
      mode: "merged",
      tolerance: 2,
      alphaThreshold: 0,
    });
    const queuedExpectation = expect(queuedPromise).rejects.toBeInstanceOf(
      PreviewSupersededError,
    );
    // 等 preview 的 ensureDecoded await 完成、真正进入 queued 槽后再取消。
    await new Promise((resolve) => setTimeout(resolve, 0));

    client.cancelPendingPreview();
    await queuedExpectation;
    expect(
      worker.posted.filter((request) => request.type === "preview"),
    ).toHaveLength(1);

    // 正在执行的请求仍可完成；完成后不会启动已丢弃的 pending。
    worker.emit({
      type: "previewed",
      requestId: activeRequest.requestId,
      bitmap: fakeBitmap().bitmap,
      width: 20,
      height: 10,
      stats: previewStats,
      elapsedMs: 4,
    });
    await expect(active).resolves.toBeTruthy();
    expect(
      worker.posted.filter((request) => request.type === "preview"),
    ).toHaveLength(1);
    client.dispose();
  });

  it("rasterizes Worker SVG bytes with the main-thread createImageBitmap path", async () => {
    const { client, worker } = await decodedClient();
    const output = fakeBitmap();
    const createImageBitmap = vi.fn(async () => output.bitmap);
    vi.stubGlobal("createImageBitmap", createImageBitmap);
    const fastStats = { ...previewStats, width: 48, height: 36, pixelCount: 1728 };
    const previewPromise = client.preview({
      mode: "merged",
      tolerance: 8,
      alphaThreshold: 0,
    });
    await waitForRequest(worker, "preview");
    const request = worker.lastRequest();
    if (request.type !== "preview") {
      throw new Error("expected preview request");
    }
    worker.emit({
      type: "previewed",
      requestId: request.requestId,
      svgBytes: new TextEncoder().encode("<svg/>").buffer,
      width: 48,
      height: 36,
      stats: fastStats,
      elapsedMs: 3,
    });

    await expect(previewPromise).resolves.toEqual({
      bitmap: output.bitmap,
      fastPath: false,
      width: 48,
      height: 36,
      elapsedMs: 3,
      stats: fastStats,
    });
    expect(createImageBitmap).toHaveBeenCalledTimes(1);
    client.dispose();
  });

  it("falls back to <img> + Canvas when createImageBitmap cannot decode SVG", async () => {
    const { client, worker } = await decodedClient();
    const output = fakeBitmap();
    const createImageBitmap = vi
      .fn()
      .mockRejectedValueOnce(new Error("The source image could not be decoded."))
      .mockResolvedValueOnce(output.bitmap);
    vi.stubGlobal("createImageBitmap", createImageBitmap);

    const drawImage = vi.fn();
    const context = {
      imageSmoothingEnabled: true,
      drawImage,
      getImageData: vi.fn(),
    };
    const canvas = {
      width: 0,
      height: 0,
      getContext: vi.fn(() => context),
    };
    vi.stubGlobal("document", {
      createElement: vi.fn(() => canvas),
    });
    class FakeImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      decoding = "";
      naturalWidth = 48;
      naturalHeight = 36;
      width = 48;
      height = 36;
      set src(_value: string) {
        queueMicrotask(() => this.onload?.());
      }
    }
    vi.stubGlobal("Image", FakeImage);
    const createObjectURL = vi.fn(() => "blob:preview");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", { createObjectURL, revokeObjectURL });

    const fastStats = { ...previewStats, width: 48, height: 36, pixelCount: 1728 };
    const previewPromise = client.preview({
      mode: "outline",
      tolerance: 8,
      alphaThreshold: 0,
    });
    await waitForRequest(worker, "preview");
    const request = worker.lastRequest();
    if (request.type !== "preview") {
      throw new Error("expected preview request");
    }
    worker.emit({
      type: "previewed",
      requestId: request.requestId,
      svgBytes: new TextEncoder().encode("<svg/>").buffer,
      width: 48,
      height: 36,
      stats: fastStats,
      elapsedMs: 3,
    });

    await expect(previewPromise).resolves.toMatchObject({
      bitmap: output.bitmap,
      fastPath: false,
    });
    expect(createImageBitmap).toHaveBeenCalledTimes(2);
    expect(drawImage).toHaveBeenCalledTimes(1);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledTimes(1);
    client.dispose();
  });

  it("does not start a second fallback while one preview is active", async () => {
    const { client, worker } = await decodedClient();
    let releaseFirst!: (bitmap: ImageBitmap) => void;
    const firstGate = new Promise<ImageBitmap>((resolve) => {
      releaseFirst = resolve;
    });
    const secondBitmap = fakeBitmap();
    const createImageBitmap = vi
      .fn()
      .mockImplementationOnce(() => firstGate)
      .mockImplementationOnce(async () => secondBitmap.bitmap);
    vi.stubGlobal("createImageBitmap", createImageBitmap);
    const firstOptions = {
      mode: "merged" as const,
      tolerance: 1,
      alphaThreshold: 0,
    };
    const secondOptions = { ...firstOptions, tolerance: 2 };

    const first = client.preview(firstOptions);
    await waitForRequest(worker, "preview");
    const firstRequest = worker.lastRequest();
    if (firstRequest.type !== "preview") {
      throw new Error("expected preview request");
    }
    worker.emit({
      type: "previewed",
      requestId: firstRequest.requestId,
      svgBytes: new TextEncoder().encode("<svg/>").buffer,
      width: 48,
      height: 36,
      stats: { ...previewStats, width: 48, height: 36, pixelCount: 1728 },
      elapsedMs: 3,
    });
    await vi.waitFor(() => {
      expect(createImageBitmap).toHaveBeenCalledTimes(1);
    });

    const second = client.preview(secondOptions);
    // 等 second 的 ensureDecoded await 完成并进入 queued 槽。
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(
      worker.posted.filter((request) => request.type === "preview"),
    ).toHaveLength(1);
    expect(createImageBitmap).toHaveBeenCalledTimes(1);

    const firstBitmap = fakeBitmap();
    releaseFirst(firstBitmap.bitmap);
    await expect(first).resolves.toMatchObject({ bitmap: firstBitmap.bitmap });

    await vi.waitFor(() => {
      expect(
        worker.posted.filter((request) => request.type === "preview"),
      ).toHaveLength(2);
    });
    const secondRequest = worker.lastRequest();
    if (secondRequest.type !== "preview") {
      throw new Error("expected latest preview request");
    }
    worker.emit({
      type: "previewed",
      requestId: secondRequest.requestId,
      svgBytes: new TextEncoder().encode("<svg/>").buffer,
      width: 48,
      height: 36,
      stats: { ...previewStats, width: 48, height: 36, pixelCount: 1728 },
      elapsedMs: 4,
    });
    await expect(second).resolves.toMatchObject({
      bitmap: secondBitmap.bitmap,
    });
    expect(createImageBitmap).toHaveBeenCalledTimes(2);
    client.dispose();
  });

  it("rejects when both Worker and main-thread fallback fail", async () => {
    const { client, worker } = await decodedClient();
    const createImageBitmap = vi.fn().mockRejectedValue(new Error("decode failed"));
    vi.stubGlobal("createImageBitmap", createImageBitmap);
    const previewPromise = client.preview({
      mode: "outline",
      tolerance: 8,
      alphaThreshold: 0,
    });
    await waitForRequest(worker, "preview");
    const request = worker.lastRequest();
    if (request.type !== "preview") {
      throw new Error("expected preview request");
    }
    worker.emit({
      type: "previewed",
      requestId: request.requestId,
      svgBytes: new TextEncoder().encode("<svg/>").buffer,
      width: 48,
      height: 36,
      stats: { ...previewStats, width: 48, height: 36, pixelCount: 1728 },
      elapsedMs: 3,
    });

    await expect(previewPromise).rejects.toBeInstanceOf(WorkerRequestError);
    expect(createImageBitmap).toHaveBeenCalledTimes(1);
    client.dispose();
  });
});
