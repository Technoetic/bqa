#!/usr/bin/env python3
"""
Python stdlib-only visual asset generator for mes-barcode-bqa:
- assets/icon.png (256x256 RGBA crisp geometric barcode + laser scanline + shield badge)
- docs/art/hero.svg (dark industrial telemetry banner with barcode waveform & 3-tier cascade diagram)
- docs/art/kpi-overview.svg (4-card KPI & architecture overview)
- docs/art/badge-*.svg (5 crisp status badges)
"""

import os
import json
import struct
import zlib
from xml.sax.saxutils import escape as xml_escape

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def write_png(path, width, height, rgba_bytes):
    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    raw = bytearray()
    row_len = width * 4
    for y in range(height):
        raw.append(0)  # filter type 0
        raw.extend(rgba_bytes[y * row_len : (y + 1) * row_len])

    png = bytearray(b"\x89PNG\r\n\x1a\n")
    png.extend(chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)))
    png.extend(chunk(b"IDAT", zlib.compress(bytes(raw), 9)))
    png.extend(chunk(b"IEND", b""))
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "wb") as f:
        f.write(png)


def build_icon_png():
    W = H = 256
    buf = bytearray(W * H * 4)

    def set_px(x, y, r, g, b, a=255):
        if 0 <= x < W and 0 <= y < H:
            i = (y * W + x) * 4
            buf[i : i + 4] = bytes((r, g, b, a))

    # Rounded square dark slate background (#0B1320 -> #12263F vertical gradient)
    rad = 44
    for y in range(H):
        t = y / (H - 1)
        bg_r = int(11 + t * 9)
        bg_g = int(19 + t * 21)
        bg_b = int(32 + t * 33)
        for x in range(W):
            dx = max(rad - x, 0, x - (W - 1 - rad))
            dy = max(rad - y, 0, y - (H - 1 - rad))
            dist2 = dx * dx + dy * dy
            if dist2 <= rad * rad:
                # Subtle cyan border ring
                if dist2 >= (rad - 4) ** 2:
                    set_px(x, y, 47, 129, 247, 255)
                else:
                    set_px(x, y, bg_r, bg_g, bg_b, 255)

    # Corner viewfinder brackets (#3FB950 emerald)
    def rect(x0, y0, x1, y1, r, g, b):
        for y in range(y0, y1):
            for x in range(x0, x1):
                set_px(x, y, r, g, b)

    # Top-left, top-right, bottom-left, bottom-right brackets
    c = (63, 185, 80)
    rect(34, 34, 78, 42, *c); rect(34, 34, 42, 78, *c)
    rect(178, 34, 222, 42, *c); rect(214, 34, 222, 78, *c)
    rect(34, 214, 78, 222, *c); rect(34, 178, 42, 222, *c)
    rect(178, 214, 222, 222, *c); rect(214, 178, 222, 222, *c)

    # Crisp Code 128-style integer-aligned bars (#E6EDF3)
    bars = [
        (56, 8), (70, 4), (80, 12), (98, 4), (108, 8), (122, 12),
        (140, 4), (150, 8), (164, 12), (182, 4), (192, 8),
    ]
    for bx, bw in bars:
        rect(bx, 64, bx + bw, 192, 230, 237, 243)

    # Glowing emerald aim-line across center (y=125..131)
    for y in range(123, 133):
        if 126 <= y <= 129:
            for x in range(36, 220):
                set_px(x, y, 63, 215, 110)
        else:
            for x in range(36, 220):
                i = (y * W + x) * 4
                buf[i] = min(255, buf[i] // 2 + 15)
                buf[i + 1] = min(255, buf[i + 1] // 2 + 95)
                buf[i + 2] = min(255, buf[i + 2] // 2 + 45)

    write_png(os.path.join(ROOT, "assets", "icon.png"), W, H, buf)


def make_badge(label, value, color):
    lw = max(56, len(label) * 7 + 16)
    vw = max(54, len(value) * 7 + 16)
    tw = lw + vw
    elabel = xml_escape(label)
    evalue = xml_escape(value)
    return f"""<svg xmlns="http://www.w3.org/2000/svg" width="{tw}" height="22" role="img" aria-label="{elabel}: {evalue}">
  <rect width="{lw}" height="22" rx="4" fill="#1b2432"/>
  <rect x="{lw - 4}" width="8" height="22" fill="#1b2432"/>
  <rect x="{lw}" width="{vw}" height="22" rx="4" fill="{color}"/>
  <rect x="{lw}" width="6" height="22" fill="{color}"/>
  <g font-family="Segoe UI,Consolas,sans-serif" font-size="11" font-weight="600" text-anchor="middle">
    <text x="{lw / 2:.1f}" y="15" fill="#d0d7de">{elabel}</text>
    <text x="{lw + vw / 2:.1f}" y="15" fill="#ffffff">{evalue}</text>
  </g>
</svg>
"""


def build_svgs():
    with open(os.path.join(ROOT, "package.json"),encoding="utf-8") as source:
        version = json.load(source)["version"]
    art = os.path.join(ROOT, "docs", "art")
    os.makedirs(art, exist_ok=True)

    badges = {
        "badge-release.svg": make_badge("source", "v" + version, "#0f4c81"),
        "badge-zero-dep.svg": make_badge("reader", "offline WASM", "#1f883d"),
        "badge-controls.svg": make_badge("MES controls", "21 static", "#6f42c1"),
        "badge-tests.svg": make_badge("CI", "node --test", "#2da44e"),
        "badge-license.svg": make_badge("license", "MIT", "#57606a"),
    }
    for name, content in badges.items():
        with open(os.path.join(art, name), "w", encoding="utf-8", newline="\n") as f:
            f.write(content)

    # Hero SVG (960x260)
    bar_rects = []
    pattern = [4, 2, 6, 2, 4, 4, 2, 6, 2, 4, 6, 2, 2, 4, 6, 4, 2, 4, 2, 6, 4, 2, 4, 6]
    cx = 640
    for i, w in enumerate(pattern):
        if i % 2 == 0:
            bar_rects.append(f'<rect x="{cx}" y="58" width="{w * 3}" height="118" fill="#e6edf3"/>')
        cx += w * 3
    bars_svg = "\n    ".join(bar_rects)

    hero = f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 260" width="960" height="260" role="img" aria-label="MES Barcode BQA Banner">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0b1320"/>
      <stop offset="55%" stop-color="#112238"/>
      <stop offset="100%" stop-color="#0d1b2a"/>
    </linearGradient>
    <linearGradient id="beam" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#3fb950" stop-opacity="0"/>
      <stop offset="20%" stop-color="#3fb950" stop-opacity="1"/>
      <stop offset="80%" stop-color="#3fb950" stop-opacity="1"/>
      <stop offset="100%" stop-color="#3fb950" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <rect width="960" height="260" rx="14" fill="url(#bg)"/>
  <rect x="1" y="1" width="958" height="258" rx="13" fill="none" stroke="#263b59" stroke-width="1.5"/>

  <g font-family="Segoe UI,Malgun Gothic,sans-serif">
    <text x="42" y="54" fill="#58a6ff" font-size="12" font-weight="700" letter-spacing="1.6">MANUFACTURING MES BARCODE QUALITY ASSURANCE</text>
    <text x="42" y="98" fill="#ffffff" font-size="34" font-weight="800">MES Barcode BQA</text>
    <text x="42" y="130" fill="#9fb3c8" font-size="15">ISO/IEC 15416:2025 · 15415:2024 · 15417 · GS1 R26.0 · TOSHIBA B-FV4 TPCL</text>
    <text x="42" y="156" fill="#c9d1d9" font-size="13.5">8 Formats · Independent Decode · Photo Matching · TPCL / ZPL</text>
    <text x="42" y="178" fill="#c9d1d9" font-size="13.5">Web Serial 0x1D Framing · KS X 5002 Korean IME Scancode Guard · 21 Audit Controls</text>
  </g>

  <g font-family="Consolas,monospace" font-size="11.5">
    <rect x="42" y="200" width="166" height="28" rx="6" fill="#162b46" stroke="#2f81f7"/>
    <text x="125" y="218" fill="#e6edf3" text-anchor="middle">Offline WASM</text>
    <rect x="218" y="200" width="176" height="28" rx="6" fill="#133322" stroke="#3fb950"/>
    <text x="306" y="218" fill="#7ee787" text-anchor="middle">13 Stress Scenarios</text>
    <rect x="404" y="200" width="186" height="28" rx="6" fill="#2a1e3e" stroke="#a371f7"/>
    <text x="497" y="218" fill="#d2a8ff" text-anchor="middle">AGY · Claude · Codex</text>
  </g>

  <g shape-rendering="crispEdges">
    <rect x="616" y="34" width="304" height="192" rx="10" fill="#0d1522" stroke="#2a3f5f"/>
    {bars_svg}
    <rect x="626" y="114" width="284" height="4" fill="url(#beam)"/>
  </g>
  <text x="768" y="206" fill="#7ee787" font-family="Consolas,monospace" font-size="11.5" text-anchor="middle">T-DISTANCE LOCK · 3-DOT (0.375mm) · QZ 10X</text>
</svg>
"""
    with open(os.path.join(art, "hero.svg"), "w", encoding="utf-8", newline="\n") as f:
        f.write(hero)

    # KPI Overview SVG (960x132)
    cards = [
        ("6-Gate Pre-Print BQA", "Integer Dot &amp; Dual Decode", "1-bit PNG · SVG · TPCL / ZPL", "#2f81f7"),
        ("3-Tier Vision Cascade", "T-Distance &amp; 15-Line Fan", "Barcode photo comparison", "#3fb950"),
        ("Lossless Input Layer", "Web Serial &amp; KS X 5002", "0x1D preserved · IME recovered", "#d29922"),
        ("21 MES Controls", "B01–B21 Static Audit", "1D/2D BQA · Loopback API · Demo", "#a371f7"),
    ]
    card_svgs = []
    for idx, (title, main, sub, accent) in enumerate(cards):
        x = 16 + idx * 236
        # Escape raw values (preserving explicit &amp; by writing plain '&' then xml_escape)
        etitle = xml_escape(title)
        emain = xml_escape(main.replace("&amp;", "&"))
        esub = xml_escape(sub)
        card_svgs.append(f"""  <g>
    <rect x="{x}" y="14" width="220" height="104" rx="10" fill="#141b26" stroke="#2c3748"/>
    <rect x="{x}" y="14" width="220" height="4" rx="2" fill="{accent}"/>
    <text x="{x + 14}" y="42" fill="#8b949e" font-size="11.5" font-weight="600">{etitle}</text>
    <text x="{x + 14}" y="70" fill="#ffffff" font-size="14.5" font-weight="700">{emain}</text>
    <text x="{x + 14}" y="96" fill="#9fb3c8" font-size="10.8">{esub}</text>
  </g>""")

    kpi = f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 132" width="960" height="132" role="img" aria-label="MES Barcode BQA Architecture Overview">
  <rect width="960" height="132" rx="12" fill="#0d1117"/>
  <g font-family="Segoe UI,Malgun Gothic,sans-serif">
{chr(10).join(card_svgs)}
  </g>
</svg>
"""
    with open(os.path.join(art, "kpi-overview.svg"), "w", encoding="utf-8", newline="\n") as f:
        f.write(kpi)


if __name__ == "__main__":
    build_icon_png()
    build_svgs()
    print("Generated assets/icon.png and docs/art/*.svg cleanly.")
