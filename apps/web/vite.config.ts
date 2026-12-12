import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// 使用相对 base，让构建产物在 GitHub Pages 的仓库子路径下也能直接访问。
export default defineConfig({
  base: "./",
  plugins: [react()],
  build: {
    target: "es2022",
    outDir: "dist",
    // 发布构建不产出来源映射，避免把源码带进静态产物；开发调试由 dev server 自带的 sourcemap 负责。
    sourcemap: false,
  },
  // 转换 Worker 使用 ES module 输出，便于和主线程共享 workspace 的 TS 源码。
  worker: {
    format: "es",
  },
  server: {
    port: 5173,
  },
});
