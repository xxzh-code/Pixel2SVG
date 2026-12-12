# Golden fixtures

这些文件是 Pixel2SVG v1.5 Python 核心（`legacy/pixel2svg_core.py`）的**一次性**输出，
用于锁定 TS 核心与 legacy 的行为一致性。

- `manifest.json`：输入位图（RGBA base64）、alpha 统计、每个导出用例的选项与期望结果。
- `*.svg`：legacy `export_svg` 生成的完整 SVG。TS 测试做逐字节比较。
- `opacity.json`：alpha 0–255 的 `fill-opacity` 文本表。

测试运行（`pnpm test`）只读取这些文件，**不执行 Python**；CI 不依赖 Python。
重新生成 golden 属于人工操作：用 `legacy/pixel2svg_core.py` 的
`load_bitmap` / `bitmap_from_rgba`、`crop_bitmap`、`apply_alpha_threshold`、
`export_svg` 按 `manifest.json` 中的用例重跑即可，生成逻辑有意不放进 v2 运行时。
