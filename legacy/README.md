# Pixel2SVG · 像素矢量工坊

把一张位图**逐像素**翻译成 SVG：默认每个不透明或半透明像素变成一个独立的
`1×1` 矢量正方形。严格模式下不做轮廓拟合、不做颜色聚类、不合并同色像素。

另外提供三档可选的轻量结构：**紧凑 path**、允许调容差的**合并块**，以及
沿像素边追踪任意轮廓、支持孔洞的**轮廓合并**。

这是它和市面上大多数“位图转矢量”工具最根本的区别：那些工具试图猜测出一组
光滑曲线，而 Pixel2SVG 只做一件事——把像素网格原样保存成矢量格式。

![Pixel2SVG 界面](docs/screenshot.png)

## 功能

- **严格逐像素**：一个像素 = 一个 `<rect width="1" height="1">`，相邻同色像素也不合并
- **裁剪选区**：在预览区拖出局部区域，直接导出该区域，适合大图取图和精灵提取
- **可选紧凑 path**：默认仍是严格 rect；切换到紧凑模式后，每种 RGBA 颜色一条
  `<path>`，每条路径仍由多个 `1×1` 正方形子路径组成。示例图从 95.6 KB 降到 24.5 KB
- **合并块 + 容差**：允许把相邻且 RGBA 差值在容差内的像素合并成更大的矩形；
  容差 0–100 可调。示例图在容差 16 时从 1716 个图形降到 238 个、约 15.1 KB
- **任意轮廓 + 容差**：把相邻近似色连通成区域，沿像素边追踪非矩形轮廓
  （含孔洞）。示例图在容差 16 时只有 112 个区域、约 9.0 KB
- **保留透明度**：`alpha = 0` 的像素不生成图形；`1 ≤ alpha < 255` 的像素使用
  `fill-opacity` 精确保留透明度
- **常见格式**：PNG、JPEG、BMP、GIF、WebP、TIFF（Windows 内置 WIC 解码）
- **更多格式**：安装 Pillow 后支持 ICO、TGA、PPM/PGM/PBM、PCX、DDS 等
- **拖入 / 粘贴**：图片可直接拖进窗口，或按 `Ctrl+V` 粘贴剪贴板截图
- **像素信息**：鼠标悬停预览时显示原图坐标、`#RRGGBB` 和 alpha
- **Alpha 阈值**：把 `alpha ≤ N` 的像素按透明处理，清理抠图残边和扫描噪声
- **记住设置**：输出结构、容差、Alpha 阈值、倍数、网格和最近文件会保存
- **像素级预览**：棋盘格透明背景、滚轮缩放、拖动平移、1:1 查看、可选像素网格
- **可调显示尺寸**：SVG 内部仍是 1:1 像素坐标，只改变根节点的显示宽高
- **安全导出**：后台线程生成，显示进度、可取消；先写临时文件，成功后再原子替换
- **无需安装第三方库也能在 Windows 上运行**：自动回退到系统 WIC 解码器
- **自绘界面**：无边框标题栏、窗口控制、模式选择、步进器、滑杆、滚动条和
  最近文件菜单都按同一套硬边风格重绘；字体整体放大，适合长时间操作

## 界面设计

- 自定义标题栏集成窗口拖动、双击最大化、最小化、最大化、关闭
- 输出结构使用四段式选择器，切换时做短促的 crossfade + ease-out
- 数字步进器、横向容差滑杆、侧栏滚动条和最近文件菜单均为自绘
- 无圆角、渐变、阴影和多余悬浮动画，保持原有的纸张/墨绿/珊瑚色系统

## 快速开始

要求 Python 3.10+，并且 Python 自带 Tkinter。

### Windows 双击运行

双击 **`启动 Pixel2SVG.bat`**。它会优先使用 `pythonw`，不显示黑色控制台窗口。

也可以直接双击 `Pixel2SVG.pyw`。

### 命令行运行

```powershell
python pixel2svg.py
python pixel2svg.py examples/demo_pixel_art.png
```

打开后点击左侧“源图像”区域选择图片，也可以把文件直接拖进窗口；
`Ctrl+O` 打开文件，`Ctrl+V` 粘贴剪贴板中的截图。

### 可选：安装 Pillow

Windows 上不装 Pillow 也能使用。安装后支持更多格式，预览的缩放也会更快、
更平滑：

```powershell
python -m pip install -r requirements.txt
```

macOS / Linux 上请安装 Pillow：

```bash
python3 -m pip install Pillow
```

## 输入格式

| 解码器 | 说明 |
| --- | --- |
| Windows WIC（默认回退） | PNG、JPEG/JFIF、BMP、GIF、WebP、TIFF；不需要安装任何东西（WebP 取决于系统编解码器） |
| Pillow（如果已安装） | 上述格式 + ICO、TGA、PPM/PGM/PBM、PCX、DDS 等 Pillow 支持的格式 |

补充说明：

- 动图（GIF/WebP）只取**第一帧**，界面会显示“取第 1 帧”
- JPEG / PNG / TIFF 的 EXIF 方向会被自动应用，手机竖拍照片不会横过来
- 默认保留原始 alpha；透明区域在 SVG 中保持透明
- 不做 ICC 色彩管理：颜色按解码后的 RGB 数值写入，追求的是像素值本身
- CMYK JPEG 的 CMYK→RGB 结果由解码器决定，WIC 与 Pillow 可能略有差异；对颜色有严格要求时，建议先转换为 sRGB PNG

## 使用说明

1. 点击源图像区域选择位图，或直接拖入文件，或按 `Ctrl+V` 粘贴截图。
2. 在预览区检查透明区域和像素网格；鼠标悬停可查看像素坐标、颜色和 alpha。
3. 如需局部导出，点工具栏的 **裁剪**，在预览中左键拖出选区；裁剪模式中可用
   右键拖动平移画布。点 **清除** 恢复整图。
4. 在“输出规则”中设置 **SVG 显示倍数**（1–100）和 **SVG 结构**：
   **严格 rect**、**紧凑 path**、**合并块** 或 **轮廓**。选择合并块或轮廓时
   可调 **颜色容差**（0–100，0 表示只合并完全同色）。显示倍数只改变 SVG
   根节点的显示宽高，坐标仍是 1 像素 = 1 单位。**Alpha 阈值**会把
   `alpha ≤ N` 的像素当透明处理；它作用于全部输出结构，预览仍显示原图。
5. 点击“选择位置并导出 SVG”。
6. 导出完成后，可以点“在文件夹中显示”。

当预计输出图形超过 **250,000** 个时，程序会先提示预计文件大小，再决定是否继续。

### 快捷键

| 快捷键 | 功能 |
| --- | --- |
| `Ctrl+O` | 打开图片 |
| `Ctrl+V` | 粘贴剪贴板图片或文件 |
| `Ctrl+S` | 导出 SVG |
| `Ctrl+0` | 适合窗口 |
| `Ctrl+1` | 1:1 显示 |
| 鼠标滚轮 | 以指针为中心缩放 |
| 拖动预览 | 平移画布 |
| 裁剪模式右键拖动 | 平移画布（左键用于选区） |
| 双击预览 | 适合窗口 |
| `Esc` | 退出裁剪模式；没有裁剪模式时清除选区 |

### 记住设置与最近文件

关闭窗口时会保存当前输出结构、容差、Alpha 阈值、显示倍数和网格开关。
Windows 上保存在：

```text
%APPDATA%\Pixel2SVG\settings.json
```

标题栏右侧的 **最近** 按钮会列出最近打开的图片；文件被移动或删除后，
该项会从菜单中移除。剪贴板图像不会写入最近文件列表。

## 导出的 SVG 长什么样

```xml
<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="48" height="36"
     viewBox="0 0 48 36" version="1.1" shape-rendering="crispEdges">
  <title>demo.png · 像素矢量</title>
  <desc>Pixel2SVG 严格逐像素转换：1716 个不透明或半透明像素……</desc>
  <g id="pixels">
    <rect x="0" y="0" width="1" height="1" fill="#ff0000"/>
    <rect x="1" y="0" width="1" height="1" fill="#00ff00" fill-opacity="0.501961"/>
    <rect x="3" y="2" width="1" height="1" fill="#0000ff"/>
  </g>
</svg>
```

- 每个矩形都固定在整数像素网格上，`width` 与 `height` 都是 `1`
- 根节点使用 `viewBox="0 0 宽 高"` 与 `shape-rendering="crispEdges"`，
  放大查看时不会因为抗锯齿产生模糊边
- 完全透明的像素不写 `<rect>`，所以透明区域在 SVG 里仍是透明的
- `fill-opacity` 使用最多 6 位小数（去掉尾零），8 位 alpha 值可以精确还原

## 裁剪与紧凑模式

### 裁剪导出

点工具栏的 **裁剪**，在预览中按住左键拖出区域：

- 选区吸附到整数像素网格，并显示宽高和正方形数量
- 选区外会压暗，方便确认
- 导出时只写选区，坐标归一化到 `0,0`，SVG 的 `viewBox` 也变成选区尺寸
- 裁剪模式中左键拖选区、右键拖动画布；**清除** 恢复整图
- `Esc` 先退出裁剪模式，再按一次清除选区

![裁剪选区](docs/screenshot-crop.png)

### 紧凑 path

默认的“严格 rect”保持一个像素一个 `<rect>`。切到“紧凑 path”后，程序按
**完全相同的 RGBA 颜色**分组，每种颜色写一条 `<path>`：

```xml
<svg ... data-pixel-mode="compact">
  <g id="pixels">
    <path fill="#e45c3a" d="M0 0h1v1h-1zM1 0h1v1h-1z"/>
    <path fill="#00ff00" fill-opacity="0.501961"
          d="M2 1h1v1h-1z"/>
  </g>
</svg>
```

- 每个 `M…h1v1h-1z` 仍然是一个 `1×1` 正方形，没有把相邻像素合并成大方块
- 颜色分组只影响 XML 结构，视觉结果与严格模式相同
- 示例图：严格模式 95.6 KB，紧凑模式 24.5 KB
- 颜色超过 **2048** 种时会拒绝紧凑模式，提示改用严格 rect；照片通常属于这种情况
- 大面积少色像素画、图标、精灵表最适合紧凑模式

示例文件：[严格 rect](examples/demo_pixel_art.svg) ·
[紧凑 path](examples/demo_pixel_art_compact.svg)

### 合并块（可调容差）

“合并块”会把相邻、颜色接近的像素合并成更大的矩形，不再要求每个矩形都是
`1×1`：

![合并块模式](docs/screenshot-merge.png)

- 容差 `0`：只合并 RGBA 完全相同的相邻像素，视觉精确
- 容差 `1–100`：RGBA 四个通道分别允许最多相差这个值
- 先做水平游程，再与上一行 x 范围相同的矩形纵向合并
- 容差大于 0 时，输出颜色取矩形合并起点的颜色，可能和原始像素略有差异
- 示例图容差 16：1716 个非透明像素合并为 **238 个矩形**，约 **15.1 KB**

示例文件：[合并块输出（容差 16）](examples/demo_pixel_art_merged.svg)

这个模式会改变“每个像素一个独立图形”的结构，**默认不启用**。需要完全逐像素
保真时请使用严格 rect 或紧凑 path。

### 轮廓合并（任意轮廓 + 孔洞）

“轮廓”模式不再把合并结果限制为矩形。它把 4 邻接的近似色像素连通成区域，
再沿像素边追踪区域外轮廓和孔洞，每个区域输出一条 `<path>`：

![轮廓合并模式](docs/screenshot-outline.png)

- 轮廓是沿像素边的正交折线，支持凹形、L 形、环形和多个孔洞
- 使用 `fill-rule="evenodd"` 处理孔洞
- 不拟合贝塞尔曲线，保持像素边缘的硬朗风格
- 容差规则与合并块一致：RGBA 四通道分别允许差值；`0` 只连通完全同色像素
- 示例图容差 16：1716 个非透明像素合并为 **112 个轮廓区域**，约 **9.0 KB**
- 轮廓区域按 4 邻接判断；对角相接但不共享边的像素属于不同区域

示例文件：[轮廓合并输出（容差 16）](examples/demo_pixel_art_outline.svg)

轮廓模式同样会改变逐像素结构，默认不启用；容差大于 0 时颜色取区域起点颜色。

## 文件体积

严格逐像素意味着矩形数量 = 非全透明像素数量，文件会比“合并色块/曲线拟合”的
SVG 大很多。导出一千万像素的照片会生成数亿字符，**请先用小图或像素画测试**。

大致估算（全不透明图片、每像素一个矩形）：

| 图片尺寸 | 矩形数 | SVG 大约体积 |
| ---: | ---: | ---: |
| 100 × 100 | 10,000 | 0.6 MB |
| 256 × 256 | 65,536 | 3.7 MB |
| 500 × 500 | 250,000 | 14 MB |
| 1000 × 1000 | 1,000,000 | 57 MB |
| 2000 × 2000 | 4,000,000 | 230 MB |

这是这种“像素级保真”方式的固有代价。SVG 是文本格式，gzip 之后会小很多，但
文件本身的节点数量不会减少。

## 命令行模式（无界面）

适合批量处理或自动化测试：

```powershell
python pixel2svg.py 输入.png --export 输出.svg
python pixel2svg.py 输入.png --export 输出.svg --scale 2
python pixel2svg.py 输入.png --export 输出.svg --mode compact
python pixel2svg.py 输入.png --export 输出.svg --mode merged --tolerance 16
python pixel2svg.py 输入.png --export 输出.svg --mode outline --tolerance 16
python pixel2svg.py 输入.png --export 输出.svg --backend wic
```

- `--scale`：SVG 显示倍数，1–100
- `--mode`：`strict`（默认，每像素一个 rect）/ `compact`（每色一条 path）/
  `merged`（合并相邻近似色为矩形）/ `outline`（合并为任意轮廓）
- `--tolerance`：`merged` / `outline` 模式的 RGBA 颜色容差，0–100
- `--backend`：`auto`（默认）/ `pillow` / `wic`

## 项目结构

```text
.
├── pixel2svg.py           # 入口：GUI 启动 + 命令行导出
├── pixel2svg_gui.py       # Tkinter 界面、裁剪、预览、缩放、导出进度
├── pixel2svg_core.py      # 图像解码、WIC 回退、裁剪、SVG 生成、预览渲染
├── Pixel2SVG.pyw          # 无控制台窗口启动器
├── 启动 Pixel2SVG.bat     # Windows 双击启动
├── requirements.txt       # 可选依赖 Pillow
├── LICENSE                # MIT License
├── examples/
│   ├── demo_pixel_art.png         # 带透明度的示例图片
│   ├── demo_pixel_art.svg         # 严格 rect 输出
│   ├── demo_pixel_art_compact.svg # 紧凑 path 输出
│   ├── demo_pixel_art_merged.svg  # 合并块输出（容差 16）
│   └── demo_pixel_art_outline.svg # 轮廓合并输出（容差 16）
├── docs/
│   ├── screenshot.png         # 界面截图
│   ├── screenshot-crop.png    # 裁剪选区截图
│   ├── screenshot-merge.png   # 合并块与容差截图
│   └── screenshot-outline.png # 轮廓合并截图
└── tests/test_core.py     # 核心行为测试
```

## 测试

```powershell
python -m unittest discover -s tests -v
# 如果本机有 Pillow，再用带 Pillow 的 Python 跑一遍，覆盖两套解码路径
```

测试覆盖：每像素一个矩形、同色像素不合并、透明度、alpha 精度、Alpha 阈值、
从严格/紧凑 SVG 逐像素还原、合并块的精确/容差合并、轮廓区域/孔洞/容差连通、
裁剪区域、颜色上限、显示倍数、取消导出、预览 PPM 尺寸、PNG/JPEG/TIFF EXIF
方向，以及 Pillow 与 WIC 解码结果一致性等。

## 已知限制

- 严格逐像素，因此大图生成的 SVG 很大；这是设计目标，不是 bug
- 紧凑模式只是减少 XML 节点，不能改变“每个像素仍需一个正方形”的信息量
- 合并块会改变图形结构；容差大于 0 时颜色也可能与原始像素略有偏差
- 轮廓模式追踪的是沿像素边的正交轮廓，不做曲线拟合；区域按 4 邻接判定
- 颜色超过 2048 种时紧凑模式会拒绝导出，以免文件反而更大
- 动图只取第一帧
- 不合并同色像素、不做轮廓拟合、不做抗锯齿
- 不写入 ICC 配置文件，也不做色彩空间转换
- 未安装 Pillow 的 Windows 环境依赖系统 WIC；个别格式（如 TGA）需要 Pillow
- 未安装 Pillow 时，带 EXIF 旋转的大图（如 12MP JPEG）会多花约 2–3 秒做纯 Python 旋转，但界面不会冻结
- 预览是叠加棋盘格的位图；导出的 SVG 才是真正的矢量文件

## License

本项目采用 **MIT License**，详见 [LICENSE](LICENSE)。

Copyright (c) 2026 xxzh-code
