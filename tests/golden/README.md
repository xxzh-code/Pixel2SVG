# Golden fixtures

这些文件是 Pixel2SVG v1.5 Python 核心（`legacy/pixel2svg_core.py`）的**一次性**输出，
用于锁定 TS 核心与 legacy 的行为一致性。当前覆盖 strict / compact / merged / outline
四种模式，以及 crop、fractional crop、crop + alphaThreshold、透明度、容差分组、
孔洞/不连通轮廓、basename 与 format 规范化等场景。

- `manifest.json`：输入位图（RGBA base64）、alpha 统计、每个导出用例的选项与期望结果。
- `*.svg`：legacy `export_svg` 生成的完整 SVG。TS 测试做逐字节比较。
- `opacity.json`：alpha 0–255 的 `fill-opacity` 文本表。
- `generate_golden.py`：人工生成脚本，直接 import `legacy/pixel2svg_core.py`。

测试运行（`pnpm test`）只读取这些文件，**不执行 Python**；CI 不依赖 Python。
需要更新 golden 时，在仓库根目录人工运行：

```text
python tests/golden/generate_golden.py
```

生成脚本只用于开发期对照，不进入 core 运行时，也不会被打包。运行前需要一个
带 Pillow 的 Python（demo PNG 通过 Pillow 解码；其余用例只用标准库）。
