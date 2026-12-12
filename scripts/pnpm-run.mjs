#!/usr/bin/env node
/**
 * 在 workspace 脚本中再次调用 pnpm。
 *
 * 本仓库可能通过 `node <path>/pnpm.mjs ...` 启动 pnpm（此时 pnpm 不在 PATH 上）。
 * pnpm 会把自身入口写入 npm_execpath：
 * - 入口是 JS（.js / .mjs / .cjs）时，用当前 Node 转发；
 * - 入口是 standalone 二进制（如 pnpm、pnpm.exe）时，直接执行该二进制。
 * 这样 `pnpm typecheck` / `node pnpm.mjs typecheck` 以及 standalone pnpm 都能工作。
 */
import { spawnSync } from "node:child_process";
import { extname } from "node:path";
import process from "node:process";

const pnpmEntry = process.env.npm_execpath;

if (!pnpmEntry) {
  process.stderr.write("pnpm-run: npm_execpath is not set; run this script through pnpm.\n");
  process.exit(1);
}

const args = process.argv.slice(2);
const isJsEntry = /\.(c|m)?js$/i.test(extname(pnpmEntry));

const result = isJsEntry
  ? spawnSync(process.execPath, [pnpmEntry, ...args], { stdio: "inherit" })
  : spawnSync(pnpmEntry, args, { stdio: "inherit" });

if (result.error) {
  process.stderr.write(`pnpm-run: ${result.error.message}\n`);
  process.exit(1);
}

process.exit(result.status ?? 1);
