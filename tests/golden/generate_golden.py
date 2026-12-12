#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Golden fixture generator (manual; NOT run by CI and NOT imported by v2 code).

This script imports the archived legacy Python v1.5 core to produce the reference
inputs/expected SVGs under tests/golden. Every v2 test reads only the generated
JSON/SVG files, so neither tests nor CI need Python.

Run manually with the bundled Python when fixtures need regeneration:
    python tests/golden/generate_golden.py
"""

from __future__ import annotations

import base64
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
LEGACY = ROOT / "legacy"
OUT = ROOT / "tests" / "golden"
TMP = ROOT / "tests" / ".tmp"
sys.path.insert(0, str(LEGACY))

import pixel2svg_core as core  # noqa: E402


def b64(data: bytes) -> str:
    return base64.b64encode(data).decode("ascii")


def region_obj(region):
    if region is None:
        return None
    left, top, width, height = region
    return {"x": left, "y": top, "width": width, "height": height}


def make_image(width, height, pixel, source_name, image_format="PNG"):
    rgba = bytearray()
    for y in range(height):
        for x in range(width):
            rgba.extend(pixel(x, y))
    return core.bitmap_from_rgba(
        width,
        height,
        bytes(rgba),
        source=source_name,
        image_format=image_format,
    )


def apply_ops(image, crop, alpha_threshold):
    work = image
    if crop is not None:
        work = core.crop_bitmap(
            work,
            (
                crop["x"],
                crop["y"],
                crop["x"] + crop["width"],
                crop["y"] + crop["height"],
            ),
        )
    if alpha_threshold:
        work = core.apply_alpha_threshold(work, alpha_threshold)
    return work


def spec(
    image,
    spec_id,
    mode,
    scale=1,
    tolerance=0,
    crop=None,
    alpha_threshold=0,
    expect_error=None,
):
    work = apply_ops(image, crop, alpha_threshold)
    entry = {
        "id": spec_id,
        "mode": mode,
        "scale": scale,
        "tolerance": tolerance,
        "alphaThreshold": alpha_threshold,
        "crop": crop,
    }

    path = TMP / f"{spec_id}.svg"
    if expect_error is not None:
        try:
            core.export_svg(work, path, scale=scale, mode=mode, tolerance=tolerance)
        except core.CompactColorLimitError:
            pass
        else:
            raise AssertionError(f"{spec_id}: expected CompactColorLimitError")
        finally:
            path.unlink(missing_ok=True)
        entry["expectError"] = expect_error
        return entry

    result = core.export_svg(work, path, scale=scale, mode=mode, tolerance=tolerance)
    svg = path.read_text(encoding="utf-8")
    path.unlink(missing_ok=True)
    (OUT / f"{spec_id}.svg").write_text(svg, encoding="utf-8", newline="\n")

    entry.update(
        {
            "rectCount": result.rect_count,
            "colorPaths": result.color_paths,
            "width": result.width,
            "height": result.height,
            "displayWidth": result.width * scale,
            "displayHeight": result.height * scale,
            "region": region_obj(work.region),
            "svgFile": f"{spec_id}.svg",
        }
    )
    if work.rgba != image.rgba:
        entry["processedRgbaBase64"] = b64(work.rgba)
    return entry


def case(name, image, exports, color_checks=None, source_name=None, image_format=None):
    return {
        "name": name,
        "sourceName": image.source.name if source_name is None else source_name,
        "format": image.format if image_format is None else image_format,
        "frames": image.frames,
        "width": image.width,
        "height": image.height,
        "rgbaBase64": b64(image.rgba),
        "opaqueCount": image.opaque_count,
        "translucentCount": image.translucent_count,
        "exports": exports,
        "colorChecks": color_checks or [],
    }


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    TMP.mkdir(parents=True, exist_ok=True)

    # 先清掉旧的生成产物，避免删除用例后留下陈旧 golden。
    for stale in OUT.glob("*.svg"):
        stale.unlink()

    # Opacity formatting table: every alpha value from 0 to 255.
    opacity = [core._opacity_text(alpha) for alpha in range(256)]
    (OUT / "opacity.json").write_text(
        json.dumps(opacity, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
        newline="\n",
    )

    cases = []

    # --- real demo image (decoded by Pillow, RGBA dumped into the fixture) ---
    demo = core.load_bitmap(LEGACY / "examples" / "demo_pixel_art.png", backend="pillow")
    demo_crop = {"x": 8, "y": 6, "width": 16, "height": 12}
    cases.append(
        case(
            "demo",
            demo,
            [
                spec(demo, "demo.strict", "strict"),
                spec(demo, "demo.compact", "compact"),
                spec(demo, "demo.crop-strict", "strict", scale=3, crop=demo_crop),
                spec(demo, "demo.crop-compact", "compact", crop=demo_crop),
                spec(demo, "demo.threshold-strict", "strict", alpha_threshold=230),
                spec(demo, "demo.merged", "merged", tolerance=0),
                spec(demo, "demo.merged-tolerance", "merged", tolerance=30),
                spec(demo, "demo.outline", "outline", tolerance=0),
                spec(demo, "demo.outline-tolerance", "outline", tolerance=30),
            ],
        )
    )

    # --- alpha / transparency from the legacy test suite ---
    def alpha_pixel(x, y):
        if (x, y) == (0, 0):
            return (255, 0, 0, 255)
        if (x, y) == (1, 0):
            return (0, 255, 0, 128)
        if (x, y) == (2, 0):
            return (0, 0, 255, 0)
        return (255, 255, 255, 255)

    alpha_image = make_image(3, 2, alpha_pixel, "alpha.png")
    cases.append(
        case(
            "alpha",
            alpha_image,
            [
                spec(alpha_image, "alpha.strict", "strict"),
                spec(alpha_image, "alpha.compact", "compact"),
                spec(alpha_image, "alpha.merged", "merged"),
                spec(alpha_image, "alpha.outline", "outline"),
            ],
        )
    )

    # --- reconstruction stress: many colors + translucent + transparent ---
    def reconstruct_pixel(x, y):
        if (x + y) % 3 == 0:
            return (0, 0, 0, 0)
        return (
            (x * 67 + 11) % 256,
            (y * 91 + 23) % 256,
            (x * 37 + y * 53) % 256,
            (x * 41 + y * 73 + 1) % 256,
        )

    reconstruct_image = make_image(7, 5, reconstruct_pixel, "reconstruct.png")
    cases.append(
        case(
            "reconstruct",
            reconstruct_image,
            [
                spec(reconstruct_image, "reconstruct.strict", "strict"),
                spec(reconstruct_image, "reconstruct.compact", "compact"),
                spec(reconstruct_image, "reconstruct.merged", "merged"),
                spec(reconstruct_image, "reconstruct.outline", "outline"),
            ],
        )
    )

    # --- crop metadata + clamp + fractional coordinates ---
    def crop_pixel(x, y):
        return (x * 30, y * 40, (x + y) * 10, 255 - x * 10)

    crop_image = make_image(5, 4, crop_pixel, "crop.png")
    cases.append(
        case(
            "crop",
            crop_image,
            [
                spec(
                    crop_image,
                    "crop.region-strict",
                    "strict",
                    crop={"x": 1, "y": 1, "width": 3, "height": 2},
                ),
                spec(
                    crop_image,
                    "crop.region-compact",
                    "compact",
                    scale=2,
                    crop={"x": 1, "y": 1, "width": 3, "height": 2},
                ),
                spec(
                    crop_image,
                    "crop.region-merged",
                    "merged",
                    crop={"x": 1, "y": 1, "width": 3, "height": 2},
                ),
                spec(
                    crop_image,
                    "crop.region-outline",
                    "outline",
                    crop={"x": 1, "y": 1, "width": 3, "height": 2},
                ),
                spec(
                    crop_image,
                    "crop.clamped-strict",
                    "strict",
                    crop={"x": -2, "y": -1, "width": 5, "height": 4},
                ),
                spec(
                    crop_image,
                    "crop.full-strict",
                    "strict",
                    crop={"x": 0, "y": 0, "width": 5, "height": 4},
                ),
            ],
        )
    )

    def fractional_crop_pixel(x, y):
        return (x * 30, y * 40, (x + y) * 10, 255 - x * 10)

    fractional_image = make_image(6, 5, fractional_crop_pixel, "fractional_crop.png")
    fractional_crop = {"x": 1.9, "y": 1.2, "width": 3.7, "height": 2.6}
    cases.append(
        case(
            "fractional-crop",
            fractional_image,
            [
                spec(
                    fractional_image,
                    "fractional-crop.strict",
                    "strict",
                    crop=fractional_crop,
                ),
                spec(
                    fractional_image,
                    "fractional-crop.compact",
                    "compact",
                    crop=fractional_crop,
                ),
            ],
        )
    )

    # --- alpha threshold ---
    threshold_alphas = [0, 40, 128, 255]
    threshold_image = make_image(
        4,
        1,
        lambda x, _y: (10, 20, 30, threshold_alphas[x]),
        "alpha_threshold.png",
    )
    cases.append(
        case(
            "threshold",
            threshold_image,
            [
                spec(threshold_image, "threshold.strict", "strict", alpha_threshold=50),
                spec(threshold_image, "threshold.compact", "compact", alpha_threshold=50),
                spec(threshold_image, "threshold.merged", "merged", alpha_threshold=50),
                spec(threshold_image, "threshold.outline", "outline", alpha_threshold=50),
            ],
        )
    )

    # --- crop + alpha threshold combination ---
    def crop_threshold_pixel(x, y):
        return (
            x * 30,
            y * 40,
            (x + y) * 10,
            (x * 37 + y * 53 + 1) % 256,
        )

    crop_threshold_image = make_image(
        6,
        5,
        crop_threshold_pixel,
        "crop_threshold.png",
    )
    crop_threshold_box = {"x": 1, "y": 1, "width": 4, "height": 3}
    cases.append(
        case(
            "crop-threshold",
            crop_threshold_image,
            [
                spec(
                    crop_threshold_image,
                    "crop-threshold.strict",
                    "strict",
                    crop=crop_threshold_box,
                    alpha_threshold=100,
                ),
                spec(
                    crop_threshold_image,
                    "crop-threshold.compact",
                    "compact",
                    crop=crop_threshold_box,
                    alpha_threshold=100,
                ),
                spec(
                    crop_threshold_image,
                    "crop-threshold.merged",
                    "merged",
                    crop=crop_threshold_box,
                    alpha_threshold=100,
                ),
                spec(
                    crop_threshold_image,
                    "crop-threshold.outline",
                    "outline",
                    crop=crop_threshold_box,
                    alpha_threshold=100,
                ),
            ],
        )
    )

    # --- alpha exactly at the 254 boundary ---
    boundary_image = make_image(
        3,
        1,
        lambda x, _y: (90, 80, 70, [254, 255, 1][x]),
        "alpha_boundary.png",
    )
    cases.append(
        case(
            "threshold-boundary",
            boundary_image,
            [
                spec(
                    boundary_image,
                    "threshold-boundary.strict",
                    "strict",
                    alpha_threshold=254,
                ),
                spec(
                    boundary_image,
                    "threshold-boundary.outline",
                    "outline",
                    alpha_threshold=254,
                ),
            ],
        )
    )

    # --- scale only changes the root display size ---
    scale_image = make_image(2, 2, lambda _x, _y: (1, 2, 3, 255), "scale.png")
    cases.append(
        case(
            "scale",
            scale_image,
            [
                spec(scale_image, "scale.strict", "strict", scale=4),
                spec(scale_image, "scale.merged", "merged", scale=4),
                spec(scale_image, "scale.outline", "outline", scale=2),
            ],
        )
    )

    # --- XML escaping in <title> ---
    escape_image = make_image(
        2,
        1,
        lambda x, _y: (255, 0, 0, 255) if x == 0 else (0, 0, 255, 255),
        'demo <&>"\'.png',
    )
    cases.append(
        case(
            "escape",
            escape_image,
            [
                spec(escape_image, "escape.strict", "strict"),
                spec(escape_image, "escape.merged", "merged"),
            ],
        )
    )

    # --- basename + format normalization ---
    basename_image = make_image(
        3,
        2,
        lambda x, y: (x * 40, y * 60, 30, 255),
        r"C:\tmp\folder\basename demo.png",
        image_format="png",
    )
    cases.append(
        case(
            "basename-format",
            basename_image,
            [
                spec(basename_image, "basename-format.strict", "strict"),
                spec(basename_image, "basename-format.merged", "merged"),
            ],
            source_name=r"C:\tmp\folder\basename demo.png",
            image_format="png",
        )
    )

    # --- fully transparent image ---
    transparent_image = make_image(3, 2, lambda _x, _y: (0, 0, 0, 0), "transparent.png")
    cases.append(
        case(
            "transparent",
            transparent_image,
            [
                spec(transparent_image, "transparent.strict", "strict"),
                spec(transparent_image, "transparent.compact", "compact"),
                spec(transparent_image, "transparent.merged", "merged"),
                spec(transparent_image, "transparent.outline", "outline"),
            ],
        )
    )

    # --- compact color limit (2116 unique colors) ---
    def many_colors_pixel(x, y):
        index = y * 46 + x
        return (index & 0xFF, (index >> 8) & 0xFF, 0, 255)

    many_colors_image = make_image(46, 46, many_colors_pixel, "too_many_colors.png")
    cases.append(
        case(
            "colors-limit",
            many_colors_image,
            [
                spec(
                    many_colors_image,
                    "colors-limit.compact",
                    "compact",
                    expect_error="compact-color-limit",
                )
            ],
            color_checks=[
                {"limit": 2048, "expected": None},
                {"limit": 4096, "expected": 2116},
            ],
        )
    )

    # --- compact mixed transparency / translucency ---
    def compact_pixel(x, y):
        if (x * 3 + y) % 11 == 0:
            return (0, 0, 0, 0)
        return (
            (x * 71 + 7) % 256,
            (y * 53 + 19) % 256,
            (x * 13 + y * 29) % 256,
            (x * 37 + y * 61 + 1) % 256,
        )

    compact_image = make_image(9, 6, compact_pixel, "compact.png")
    cases.append(
        case(
            "compact-mixed",
            compact_image,
            [
                spec(compact_image, "compact-mixed.compact", "compact"),
                spec(compact_image, "compact-mixed.outline", "outline"),
            ],
        )
    )

    # --- merged: solid block / tolerance grouping ---
    merged_solid_image = make_image(
        5, 4, lambda _x, _y: (20, 80, 160, 255), "merged_solid.png"
    )
    cases.append(
        case(
            "merged-solid",
            merged_solid_image,
            [
                spec(merged_solid_image, "merged-solid.merged", "merged", tolerance=0),
                spec(merged_solid_image, "merged-solid.outline", "outline", tolerance=0),
            ],
        )
    )

    def gradient_pixel(x, _y):
        return (100 + x * 2, 50, 60, 255)

    gradient_image = make_image(6, 2, gradient_pixel, "merged_tolerance.png")
    cases.append(
        case(
            "merged-tolerance",
            gradient_image,
            [
                spec(gradient_image, "merged-tolerance.merged-0", "merged", tolerance=0),
                spec(gradient_image, "merged-tolerance.merged-4", "merged", tolerance=4),
                spec(gradient_image, "merged-tolerance.merged-10", "merged", tolerance=10),
                spec(gradient_image, "merged-tolerance.outline-1", "outline", tolerance=1),
                spec(gradient_image, "merged-tolerance.outline-4", "outline", tolerance=4),
            ],
        )
    )

    # --- outline: hole / disconnected regions / random shape ---
    def hole_pixel(x, y):
        if 1 <= x <= 3 and 1 <= y <= 3:
            return (0, 0, 0, 0)
        return (200, 50, 40, 255)

    hole_image = make_image(5, 5, hole_pixel, "outline_hole.png")
    cases.append(
        case(
            "outline-hole",
            hole_image,
            [spec(hole_image, "outline-hole.outline", "outline", tolerance=0)],
        )
    )

    def disconnected_pixel(x, y):
        if 0 <= x < 2 and 0 <= y < 2:
            return (255, 0, 0, 255)
        if 4 <= x < 6 and 2 <= y < 4:
            return (255, 0, 0, 255)
        return (0, 0, 0, 0)

    disconnected_image = make_image(6, 4, disconnected_pixel, "outline_disconnected.png")
    cases.append(
        case(
            "outline-disconnected",
            disconnected_image,
            [
                spec(
                    disconnected_image,
                    "outline-disconnected.outline",
                    "outline",
                    tolerance=0,
                )
            ],
        )
    )

    def random_pixel(x, y):
        if (x * 5 + y * 7) % 13 == 0:
            return (0, 0, 0, 0)
        return (
            (x * 41 + y * 7) % 256,
            (y * 53 + x * 3) % 256,
            (x * 11 + y * 19) % 256,
            255 if (x + y) % 5 else 128,
        )

    random_image = make_image(10, 8, random_pixel, "outline_random.png")
    cases.append(
        case(
            "outline-random",
            random_image,
            [
                spec(random_image, "outline-random.outline-0", "outline", tolerance=0),
                spec(random_image, "outline-random.outline-5", "outline", tolerance=5),
                spec(random_image, "outline-random.merged-0", "merged", tolerance=0),
                spec(random_image, "outline-random.merged-5", "merged", tolerance=5),
            ],
        )
    )

    manifest = {
        "generatedBy": "legacy/pixel2svg_core.py (v1.5); manual one-off generation, CI never runs Python",
        "cases": cases,
    }
    (OUT / "manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
        newline="\n",
    )

    print(f"wrote {len(cases)} cases, {len(opacity)} opacity values to {OUT}")


if __name__ == "__main__":
    main()
