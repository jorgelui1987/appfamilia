"""Genera los iconos de la app (cruz dorada sobre azul). Uso: python icons/make_icons.py"""
import os
from PIL import Image, ImageDraw

OUT = os.path.join(os.path.dirname(__file__), "..", "public", "icons")
BLUE = "#172554"
GOLD = "#fbbf24"


def make_icon(size, name, maskable=False):
    img = Image.new("RGB", (size, size), BLUE)
    d = ImageDraw.Draw(img)
    # En iconos "maskable" el dibujo debe quedar dentro de la zona segura (80%).
    scale = 0.62 if maskable else 0.8
    s = size * scale
    cx, cy = size / 2, size / 2
    if not maskable:
        pad = size * 0.06
        d.rounded_rectangle([pad, pad, size - pad, size - pad], radius=int(size * 0.22), fill=GOLD)
        color = BLUE
    else:
        color = GOLD
    w = s * 0.16  # grosor de la cruz
    h = s * 0.78  # alto total
    arm = s * 0.52  # ancho del brazo horizontal
    top = cy - h / 2
    d.rectangle([cx - w / 2, top, cx + w / 2, top + h], fill=color)
    ay = top + h * 0.28
    d.rectangle([cx - arm / 2, ay - w / 2, cx + arm / 2, ay + w / 2], fill=color)
    os.makedirs(OUT, exist_ok=True)
    img.save(os.path.join(OUT, name))
    print("OK", name)


make_icon(192, "icon-192.png")
make_icon(512, "icon-512.png")
make_icon(512, "icon-maskable-512.png", maskable=True)
