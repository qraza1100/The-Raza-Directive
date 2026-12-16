"""Build the landing page's poster assets: the subject (cut out, black suit, red back light),
the drifting haze and the backdrop.

python make_assets.py            (needs numpy, Pillow, onnxruntime)

Reads tools/downloads/photo/studio.jpg (kept out of git), the ISNet matting model and the render from
tools/blender/poster_backdrop.py; writes wwwroot/assets/poster/*.webp. All processing is local.
"""
from pathlib import Path

import numpy as np
import onnxruntime as ort
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
PHOTO = ROOT / "tools/downloads/photo/studio.jpg"
MODEL = Path("D:/Apps/Models/rembg/isnet-general-use.onnx")
OUT = ROOT / "src/CinematicPortfolio.Web/wwwroot/assets/poster"

# Hand-marked on the 796x1024 portrait: everything that is suit, and the shirt inside it.
SUIT = [(360, 281), (384, 303), (402, 332), (432, 352), (470, 362), (484, 346), (504, 362), (540, 405),
        (566, 490), (575, 640), (640, 900), (640, 1024), (140, 1024), (150, 700), (172, 470), (232, 358), (300, 318)]
SHIRT = [(362, 272), (400, 296), (452, 340), (482, 318), (497, 345), (506, 420), (532, 486), (536, 570),
         (522, 590), (500, 525), (468, 452), (430, 384), (376, 304)]


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def polygon(size, points, feather):
    mask = Image.new("L", size, 0)
    ImageDraw.Draw(mask).polygon(points, fill=255)
    return np.asarray(mask.filter(ImageFilter.GaussianBlur(feather)), np.float32) / 255


def blur(a, radius):
    img = Image.fromarray((np.clip(a, 0, 1) * 255).astype(np.uint8))
    return np.asarray(img.filter(ImageFilter.GaussianBlur(radius)), np.float32) / 255


def matte(photo):
    session = ort.InferenceSession(str(MODEL), providers=["CPUExecutionProvider"])
    x = np.asarray(photo.resize((1024, 1024), Image.BILINEAR), np.float32) / 255
    x = (x - 0.5).transpose(2, 0, 1)[None]
    y = session.run(None, {session.get_inputs()[0].name: x})[0][0, 0]
    y = (y - y.min()) / (y.max() - y.min())
    alpha = Image.fromarray((y * 255).astype(np.uint8)).resize(photo.size, Image.LANCZOS)
    return smoothstep(0.10, 0.92, np.asarray(alpha, np.float32) / 255)


def black_suit(rgb, size):
    luma = rgb @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    hi, lo = rgb.max(-1), rgb.min(-1)
    sat = (hi - lo) / np.maximum(hi, 0.08)
    weight = polygon(size, SUIT, 2.0) * (1 - polygon(size, SHIRT, 1.2) * smoothstep(0.40, 0.54, luma))
    weight *= (1 - smoothstep(0.62, 0.78, luma)) * (1 - smoothstep(0.30, 0.45, sat))
    # keep the folds: dark cloth stays dark, the lit ridges keep a soft sheen
    target = 0.22 * luma + 0.55 * luma ** 2
    gain = (target / np.maximum(luma, 1e-3))[..., None]
    cloth = rgb * gain * np.array([0.98, 0.98, 1.02], np.float32)
    return rgb + (cloth - rgb) * weight[..., None]


def screen(base, layer):
    return 1 - (1 - base) * (1 - np.clip(layer, 0, 1))


def relight(rgb, alpha):
    """Red light from behind: a hard rim on the right edge, a faint one on the left."""
    h, w = alpha.shape
    inner = blur(alpha, 2.5)
    rim = lambda dx: alpha * np.clip(1 - np.roll(inner, dx, axis=1), 0, 1)
    right, left = rim(-6), rim(4)
    right[:, -20:] = 0
    left[:, :12] = 0
    soft = blur(right, 9)
    red = np.array([1.0, 0.16, 0.07], np.float32)
    rgb = rgb * np.array([1.02, 0.95, 0.94], np.float32)
    rgb = screen(rgb, (right * 0.72 + soft * 0.30)[..., None] * red)
    rgb = screen(rgb, (left * 0.22)[..., None] * red)
    spill = np.linspace(0, 1, w, dtype=np.float32)[None, :] ** 3
    return screen(rgb, (spill * alpha * 0.10)[..., None] * red)


def subject():
    photo = Image.open(PHOTO).convert("RGB")
    rgb = np.asarray(photo, np.float32) / 255
    alpha = matte(photo)
    # remove the grey studio backdrop bleeding into soft edges (hair, shoulders)
    backdrop = np.median(rgb[alpha < 0.02], axis=0)
    rows = np.linspace(0, 1, alpha.shape[0], dtype=np.float32)[:, None]
    a = np.clip(alpha, 0.35, 1)[..., None]
    unmixed = np.clip((rgb - (1 - a) * backdrop) / a, 0, 1)
    rgb = rgb + (unmixed - rgb) * (1 - smoothstep(0.35, 0.55, rows))[..., None]
    solid = Image.fromarray((alpha * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(9))
    solid = np.asarray(solid.filter(ImageFilter.MinFilter(9)).filter(ImageFilter.GaussianBlur(1)), np.float32) / 255
    alpha = alpha + (np.maximum(alpha, solid) - alpha) * smoothstep(0.55, 0.70, rows)
    rgb = relight(black_suit(rgb, photo.size), alpha)
    alpha = alpha * (1 - smoothstep(0.86, 1.0, np.linspace(0, 1, alpha.shape[0], dtype=np.float32))[:, None])
    rgba = (np.dstack([rgb, alpha]) * 255).round().astype(np.uint8)
    img = Image.fromarray(rgba, "RGBA")
    img = img.crop(Image.fromarray((alpha > 0.01).astype(np.uint8) * 255).getbbox())
    img.save(OUT / "subject.webp", quality=92, method=6)
    print("subject", img.size)


# Black sunglasses, traced over the frames in subject.webp (pixel coordinates of the trimmed cut-out).
SHADES_BOX = (180, 100, 190, 80)     # left, top, width, height
LENSES = [
    [(233, 121), (246, 117), (262, 117), (279, 121), (288, 128), (287, 139), (280, 152), (270, 161), (256, 163), (244, 160), (236, 152), (233, 138)],
    [(303, 128), (315, 123), (330, 122), (344, 124), (353, 130), (352, 146), (347, 160), (337, 167), (323, 168), (311, 163), (305, 153), (302, 139)],
]
ARM = [(234, 123), (222, 123), (207, 126), (192, 133)]


def spline(points, closed=True, steps=12):
    """Catmull-Rom through the traced points."""
    n = len(points)
    out = []
    for i in range(n if closed else n - 1):
        p0, p1, p2, p3 = (np.array(points[(i + k) % n if closed else min(max(i + k, 0), n - 1)], float) for k in (-1, 0, 1, 2))
        for t in np.linspace(0, 1, steps, endpoint=False):
            out.append(tuple(0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t ** 3)))
    return out if closed else out + [tuple(map(float, points[-1]))]


def shades():
    k = 16
    x0, y0, w, h = SHADES_BOX
    size = (w * k, h * k)
    to = lambda pts: [((x - x0) * k, (y - y0) * k) for x, y in pts]
    lenses = []
    for lens in LENSES:
        c = np.mean(lens, axis=0)
        lenses.append(to(spline([tuple(c + (np.array(q) - c) * 1.07) for q in lens])))

    frame = Image.new("L", size, 0)
    d = ImageDraw.Draw(frame)
    for pts in lenses:
        d.line(pts + pts[:2], fill=255, width=int(3.6 * k), joint="curve")
        top = [p for p in pts if p[1] < np.mean([q[1] for q in pts]) - 5 * k]
        d.line(sorted(top), fill=255, width=int(6 * k), joint="curve")          # heavier brow bar
    d.line(to(spline([(287, 129), (295, 125), (303, 129)], closed=False)), fill=255, width=int(4.2 * k), joint="curve")
    d.line(to(spline(ARM, closed=False)), fill=255, width=int(4.4 * k), joint="curve")
    d.line(to([(352, 130), (359, 131)]), fill=255, width=int(4.4 * k))

    glass = Image.new("L", size, 0)
    d = ImageDraw.Draw(glass)
    for pts in lenses:
        d.polygon(pts, fill=255)

    W, H = size
    u = np.linspace(0, 1, W, dtype=np.float32)[None, :]
    v = np.linspace(0, 1, H, dtype=np.float32)[:, None]
    rgb = np.zeros((H, W, 3), np.float32) + np.array([0.035, 0.028, 0.034], np.float32)
    rgb += (v ** 2)[..., None] * np.array([0.10, 0.015, 0.012], np.float32)          # red room in the lower lens
    for centre, width, strength in ((0.36, 0.022, 0.16), (0.42, 0.008, 0.10), (0.76, 0.018, 0.14)):
        streak = np.exp(-(((u + v * 0.18 - centre) / width) ** 2)) * (1 - v * 0.5)
        rgb += (streak * strength)[..., None] * np.array([1.0, 0.82, 0.82], np.float32)
    f = np.asarray(frame, np.float32)[..., None] / 255
    edge = np.asarray(frame.filter(ImageFilter.GaussianBlur(k)), np.float32) / 255
    body = np.array([0.02, 0.016, 0.018], np.float32) + (np.clip(u - 0.55, 0, 1) * (1 - edge))[..., None] * np.array([0.9, 0.14, 0.08], np.float32)
    rgb = rgb + (body - rgb) * f
    alpha = np.maximum(np.asarray(glass, np.float32) / 255 * 0.975, f[..., 0])
    img = Image.fromarray((np.dstack([np.clip(rgb, 0, 1), alpha]) * 255).round().astype(np.uint8), "RGBA")
    img = img.resize((w * 4, h * 4), Image.LANCZOS)
    img.save(OUT / "shades.webp", quality=95, method=6)

    # worn on the still used by the film's engage page
    base = Image.open(OUT / "subject.webp").convert("RGBA")
    base.alpha_composite(img.resize((w, h), Image.LANCZOS), (x0, y0))
    base.save(OUT / "subject-shades.webp", quality=92, method=6)


def haze(width=1024, height=512, seed=7):
    """Seamless drifting smoke: noise shaped in the frequency domain wraps on both axes."""
    rng = np.random.default_rng(seed)
    fy = np.fft.fftfreq(height)[:, None]
    fx = np.fft.fftfreq(width)[None, :]
    f = np.sqrt(fx ** 2 + (fy * 1.6) ** 2)
    f[0, 0] = 1
    field = np.fft.ifft2(np.fft.fft2(rng.standard_normal((height, width))) * f ** -2.1).real
    field = (field - field.mean()) / field.std()
    alpha = smoothstep(-0.4, 2.2, field) * 0.6
    rgb = np.ones((height, width, 3), np.float32) * np.array([0.95, 0.20, 0.12], np.float32)
    Image.fromarray((np.dstack([rgb, alpha]) * 255).astype(np.uint8), "RGBA").save(
        OUT / "haze.webp", quality=80, method=6)


def backdrop():
    """The Blender render, with the top of the smoke volume feathered into black."""
    render = ROOT / "tools/blender/build/poster_backdrop.png"
    img = np.asarray(Image.open(render).convert("RGB"), np.float32) / 255
    black = img[:8].mean((0, 1))
    fade = smoothstep(0.11, 0.36, np.linspace(0, 1, img.shape[0], dtype=np.float32))[:, None, None]
    img = black + (img - black) * fade
    Image.fromarray((img * 255).round().astype(np.uint8)).save(OUT / "backdrop.webp", quality=84, method=6)


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    subject()
    shades()
    haze()
    backdrop()
