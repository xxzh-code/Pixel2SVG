import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

const fromRoot = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

// 根级测试直接跑 workspace 的 TypeScript 源码，不需要先构建各 package。
export default defineConfig({
  resolve: {
    alias: {
      "@pixel2svg/core": fromRoot("./packages/core/src/index.ts"),
      "@pixel2svg/platform/browser": fromRoot("./packages/platform/src/browser/index.ts"),
      "@pixel2svg/platform": fromRoot("./packages/platform/src/index.ts"),
      "@pixel2svg/ui": fromRoot("./packages/ui/src/index.ts"),
    },
  },
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
    // 用 worker 线程而不是 fork 子进程：受限环境/CI 中更稳，也更快。
    pool: "threads",
  },
});
