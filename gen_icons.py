#!/usr/bin/env python3
"""依存ゼロでアプリアイコン(PNG)を生成する。¥マークの簡易グリフを描画。"""
import struct, zlib, math, os

BG = (13, 148, 136)       # teal-600 アプリのアクセント色
FG = (255, 255, 255)

def write_png(path, w, h, px):
    def chunk(typ, data):
        return (struct.pack('>I', len(data)) + typ + data +
                struct.pack('>I', zlib.crc32(typ + data) & 0xffffffff))
    raw = bytearray()
    for y in range(h):
        raw.append(0)
        raw += px[y * w * 4:(y + 1) * w * 4]
    with open(path, 'wb') as f:
        f.write(b'\x89PNG\r\n\x1a\n')
        f.write(chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)))
        f.write(chunk(b'IDAT', zlib.compress(bytes(raw), 9)))
        f.write(chunk(b'IEND', b''))

def new_canvas(s, color=(0, 0, 0, 0)):
    px = bytearray(s * s * 4)
    if color[3]:
        for i in range(s * s):
            px[i*4:i*4+4] = bytes(color)
    return px

def setpx(px, s, x, y, rgb, a=255):
    if 0 <= x < s and 0 <= y < s:
        i = (y * s + x) * 4
        ia = a / 255.0
        for k in range(3):
            px[i+k] = int(px[i+k] * (1 - ia) + rgb[k] * ia)
        px[i+3] = max(px[i+3], a)

def fill_rounded(px, s, x0, y0, x1, y1, r, rgb):
    for y in range(int(y0), int(y1)):
        for x in range(int(x0), int(x1)):
            cx = min(max(x, x0 + r), x1 - r)
            cy = min(max(y, y0 + r), y1 - r)
            if (x - cx) ** 2 + (y - cy) ** 2 <= r * r:
                setpx(px, s, x, y, rgb)

def thick_line(px, s, x0, y0, x1, y1, w, rgb):
    steps = int(math.hypot(x1 - x0, y1 - y0)) + 1
    rad = w / 2.0
    for t in range(steps + 1):
        cx = x0 + (x1 - x0) * t / steps
        cy = y0 + (y1 - y0) * t / steps
        for dy in range(int(-rad - 1), int(rad + 2)):
            for dx in range(int(-rad - 1), int(rad + 2)):
                if dx*dx + dy*dy <= rad*rad:
                    setpx(px, s, int(cx) + dx, int(cy) + dy, rgb)

def draw_yen(px, s, full_bleed=False):
    # 背景
    if full_bleed:
        for i in range(s * s):
            px[i*4:i*4+4] = bytes(BG) + b'\xff'
    else:
        fill_rounded(px, s, s*0.06, s*0.06, s*0.94, s*0.94, s*0.22, BG)
    w = s * 0.05            # 線の太さ
    cx = s * 0.5
    top = s * 0.32
    midV = s * 0.50
    bottom = s * 0.70
    # V字（上の2本）
    thick_line(px, s, s*0.34, top, cx, midV, w, FG)
    thick_line(px, s, s*0.66, top, cx, midV, w, FG)
    # 縦棒
    thick_line(px, s, cx, midV - w*0.3, cx, bottom, w, FG)
    # 横棒2本
    thick_line(px, s, s*0.37, s*0.555, s*0.63, s*0.555, w, FG)
    thick_line(px, s, s*0.37, s*0.625, s*0.63, s*0.625, w, FG)

def make(path, size, full_bleed=False):
    px = new_canvas(size)
    draw_yen(px, size, full_bleed)
    write_png(path, size, size, px)
    print('wrote', path)

here = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'icons')
os.makedirs(here, exist_ok=True)
make(os.path.join(here, 'icon-512.png'), 512)
make(os.path.join(here, 'icon-192.png'), 192)
make(os.path.join(here, 'apple-touch-icon.png'), 180)
make(os.path.join(here, 'icon-maskable-512.png'), 512, full_bleed=True)
