import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const CORE_SRC = fileURLToPath(new URL("../../packages/core/src", import.meta.url));

function sourceFiles(directory: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const fullPath = join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...sourceFiles(fullPath));
    } else if (entry.name.endsWith(".ts")) {
      files.push(fullPath);
    }
  }
  return files;
}

const FILES = sourceFiles(CORE_SRC);

describe("packages/core 纯度", () => {
  it("扫描到全部核心源文件", () => {
    expect(FILES.length).toBeGreaterThan(10);
  });

  it("只使用相对 import，不依赖 Node / DOM / React / Electron", () => {
    const violations: string[] = [];

    for (const file of FILES) {
      const source = readFileSync(file, "utf8");
      for (const match of source.matchAll(/\bfrom\s+["']([^"']+)["']/g)) {
        const specifier = match[1]!;
        if (!specifier.startsWith("./") && !specifier.startsWith("../")) {
          violations.push(`${relative(CORE_SRC, file)}: ${specifier}`);
        }
      }
      if (/\brequire\s*\(/.test(source)) {
        violations.push(`${relative(CORE_SRC, file)}: require()`);
      }
      if (/\bimport\s*\(/.test(source)) {
        violations.push(`${relative(CORE_SRC, file)}: dynamic import()`);
      }
    }

    expect(violations).toEqual([]);
  });

  it("不使用浏览器或 Node 全局对象", () => {
    const forbidden: Array<[name: string, pattern: RegExp]> = [
      ["document", /\bdocument\s*[.[]/],
      ["window", /\bwindow\s*[.[]/],
      ["navigator", /\bnavigator\s*[.[]/],
      ["localStorage", /\blocalStorage\b/],
      ["Buffer", /\bBuffer\s*[.(]/],
      ["process", /\bprocess\s*[.[]/],
      ["createImageBitmap", /\bcreateImageBitmap\s*\(/],
      ["OffscreenCanvas", /\bOffscreenCanvas\b/],
      ["ImageData", /\bImageData\b/],
      ["self", /\bself\s*[.[]/],
      ["global", /\bglobal\s*[.[]/],
      ["globalThis", /\bglobalThis\s*[.[]/],
      ["TextDecoder", /\bTextDecoder\b/],
      ["TextEncoder", /\bTextEncoder\b/],
      ["atob", /\batob\s*\(/],
      ["btoa", /\bbtoa\s*\(/],
      ["fetch", /\bfetch\s*\(/],
      ["crypto", /\bcrypto\s*[.[]/],
      ["setTimeout", /\bsetTimeout\s*\(/],
      ["console", /\bconsole\s*[.[]/],
    ];
    const violations: string[] = [];

    for (const file of FILES) {
      const source = readFileSync(file, "utf8");
      for (const [name, pattern] of forbidden) {
        if (pattern.test(source)) {
          violations.push(`${relative(CORE_SRC, file)}: ${name}`);
        }
      }
    }

    expect(violations).toEqual([]);
  });
});
