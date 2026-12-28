#!/usr/bin/env python3
"""
Generate XJTU Courses extension icons (16/32/48/128), Edge Store 300x300 icon,
and README logo banner.
Uses Pillow (PIL) with supersampled anti-aliasing for crisp Tahoe-glass sapphire aesthetics.
"""
import os
from PIL import Image, ImageDraw, ImageFont, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ICONS_DIR = os.path.join(ROOT, "icons")
DOCS_DIR = os.path.join(ROOT, "docs")
STORE_DIR = os.path.join(DOCS_DIR, "store")


def load_font(size, bold=False):
    candidates = (
        [
            r"C:\Windows\Fonts\segoeuib.ttf",
            r"C:\Windows\Fonts\arialbd.ttf",
            r"C:\Windows\Fonts\msyhbd.ttc",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        ]
        if bold
        else [
            r"C:\Windows\Fonts\segoeui.ttf",
            r"C:\Windows\Fonts\arial.ttf",
            r"C:\Windows\Fonts\msyh.ttc",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        ]
    )
    for path in candidates:
        if os.path.exists(path):
            try:
                return ImageFont.truetype(path, size)
            except Exception:
                pass
    return ImageFont.load_default()


def draw_icon(size):
    scale = 4
    s = size * scale
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    # Rounded macOS squircle-style background with vertical sapphire gradient
    pad = int(s * 0.05)
    radius = int(s * 0.24)
    bg = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    bg_draw = ImageDraw.Draw(bg)
    for y in range(pad, s - pad):
        t = (y - pad) / max(1, (s - 2 * pad))
        r = int(12 * (1 - t) + 0 * t)
        g = int(112 * (1 - t) + 64 * t)
        b = int(208 * (1 - t) + 142 * t)
        bg_draw.line([(pad, y), (s - pad, y)], fill=(r, g, b, 255))

    mask = Image.new("L", (s, s), 0)
    ImageDraw.Draw(mask).rounded_rectangle(
        [pad, pad, s - pad, s - pad], radius=radius, fill=255
    )
    img.paste(bg, (0, 0), mask)

    # Soft liquid glass top highlight arc
    glass = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    g_draw = ImageDraw.Draw(glass)
    g_draw.ellipse(
        [-int(s * 0.12), -int(s * 0.32), int(s * 1.12), int(s * 0.52)],
        fill=(255, 255, 255, 48),
    )
    img.alpha_composite(Image.composite(glass, Image.new("RGBA", (s, s), (0, 0, 0, 0)), mask))

    # Subtle inner rim highlight
    rim = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    ImageDraw.Draw(rim).rounded_rectangle(
        [pad + scale, pad + scale, s - pad - scale, s - pad - scale],
        radius=max(1, radius - scale),
        outline=(255, 255, 255, 95),
        width=max(2, scale),
    )
    img.alpha_composite(rim)

    # Golden wutong-leaf / timetable grid accent dot in top-right
    if size >= 32:
        dot_r = int(s * 0.08)
        cx, cy = int(s * 0.77), int(s * 0.24)
        draw = ImageDraw.Draw(img)
        draw.ellipse(
            [cx - dot_r, cy - dot_r, cx + dot_r, cy + dot_r],
            fill=(245, 194, 82, 240),
        )

    # Crisp centered monogram "XJ" (or "X" for 16px)
    draw = ImageDraw.Draw(img)
    label = "X" if size <= 16 else "XJ"
    font_size = int(s * (0.60 if label == "X" else 0.44))
    font = load_font(font_size, bold=True)
    bbox = draw.textbbox((0, 0), label, font=font)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    tx = (s - tw) / 2 - bbox[0]
    ty = (s - th) / 2 - bbox[1] - (s * 0.02 if size >= 32 else 0)
    # Soft drop shadow
    draw.text((tx, ty + scale * 1.5), label, font=font, fill=(0, 26, 66, 110))
    draw.text((tx, ty), label, font=font, fill=(255, 255, 255, 252))

    # Minimal timetable bar below letters for >= 48px
    if size >= 48:
        bar_y = int(s * 0.77)
        bar_h = max(3, int(s * 0.055))
        draw.rounded_rectangle(
            [int(s * 0.22), bar_y, int(s * 0.56), bar_y + bar_h],
            radius=bar_h // 2,
            fill=(255, 255, 255, 215),
        )
        draw.rounded_rectangle(
            [int(s * 0.60), bar_y, int(s * 0.78), bar_y + bar_h],
            radius=bar_h // 2,
            fill=(245, 194, 82, 230),
        )

    return img.resize((size, size), Image.Resampling.LANCZOS)


def draw_banner():
    w, h = 1280, 360
    img = Image.new("RGBA", (w, h), (245, 247, 251, 255))
    draw = ImageDraw.Draw(img)

    # Soft radial sapphire & wutong-gold glass washes
    wash = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    wd = ImageDraw.Draw(wash)
    wd.ellipse([-120, -140, 620, 420], fill=(0, 91, 172, 42))
    wd.ellipse([720, -120, 1400, 440], fill=(217, 152, 44, 34))
    wd.ellipse([360, 120, 980, 520], fill=(37, 99, 235, 26))
    wash = wash.filter(ImageFilter.GaussianBlur(radius=64))
    img.alpha_composite(wash)

    # Floating Tahoe glass card
    card_rect = [44, 38, w - 44, h - 38]
    shadow = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rounded_rectangle(
        [card_rect[0], card_rect[1] + 10, card_rect[2], card_rect[3] + 10],
        radius=34,
        fill=(15, 23, 42, 24),
    )
    shadow = shadow.filter(ImageFilter.GaussianBlur(radius=18))
    img.alpha_composite(shadow)

    card = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    cd = ImageDraw.Draw(card)
    cd.rounded_rectangle(
        card_rect,
        radius=34,
        fill=(255, 255, 255, 224),
        outline=(15, 23, 42, 28),
        width=2,
    )
    img.alpha_composite(card)

    # Place 128px icon on the left
    icon = draw_icon(148)
    img.alpha_composite(icon, (104, 106))

    # Title & subtitle
    draw = ImageDraw.Draw(img)
    f_title = load_font(64, bold=True)
    f_sub = load_font(26, bold=False)
    f_pill = load_font(20, bold=True)

    draw.text((294, 96), "XJTU Courses", font=f_title, fill=(20, 24, 33, 255))
    draw.text(
        (296, 178),
        "Xi'an Jiaotong University Course Selection Workbench",
        font=f_sub,
        fill=(75, 85, 99, 255),
    )

    pills = [
        ("xkfw.xjtu.edu.cn", (0, 91, 172, 255), (232, 242, 253, 255)),
        ("Timetable & Conflict", (20, 122, 75, 255), (233, 246, 239, 255)),
        ("5-Tier Volunteer Prob", (148, 93, 12, 255), (251, 243, 228, 255)),
        ("Safe Manual & AI Studio", (109, 40, 217, 255), (242, 236, 254, 255)),
    ]
    px = 296
    py = 234
    for text, fg, bg in pills:
        bb = draw.textbbox((0, 0), text, font=f_pill)
        pw = (bb[2] - bb[0]) + 28
        ph = 38
        draw.rounded_rectangle([px, py, px + pw, py + ph], radius=19, fill=bg)
        draw.text((px + 14, py + 7), text, font=f_pill, fill=fg)
        px += pw + 12

    return img


def main():
    os.makedirs(ICONS_DIR, exist_ok=True)
    os.makedirs(DOCS_DIR, exist_ok=True)
    os.makedirs(STORE_DIR, exist_ok=True)
    for sz in (16, 32, 48, 128):
        out = os.path.join(ICONS_DIR, f"{sz}.png")
        draw_icon(sz).save(out, "PNG")
        print(f"Generated {out}")
    store_icon = os.path.join(STORE_DIR, "icon-300.png")
    draw_icon(300).save(store_icon, "PNG")
    print(f"Generated {store_icon} (300x300)")
    banner_out = os.path.join(DOCS_DIR, "logo-banner.png")
    draw_banner().save(banner_out, "PNG")
    print(f"Generated {banner_out}")


if __name__ == "__main__":
    main()
