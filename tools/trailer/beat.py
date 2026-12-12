"""The trailer's music: an original 140 BPM heavy-bass trap beat in F minor, laid out on edl.json's beat grid, with the
film's own sound effects placed on their cuts. Plain Python (numpy + ffmpeg for decoding the effects).

    python beat.py --audio <wwwroot>/assets/audio --out trailer_audio.wav

Sections (beats): 0-16 intro (pad, sub drone, heartbeat kick, hats from 8, riser, a half-beat of silence before the
drop) | 16-48 drop (808, half-time kick and clap, hat rolls) | 48-52 break (808 dive, riser) | 52-66 second drop |
66-70 the title hit and its tail.
"""
import argparse
import json
import subprocess
from pathlib import Path

import numpy as np

ap = argparse.ArgumentParser()
ap.add_argument("--audio", required=True)
ap.add_argument("--out", default="trailer_audio.wav")
args = ap.parse_args()
SR = 48000
EDL = json.loads(Path("edl.json").read_text())
B = EDL["beat"]
DUR = EDL["duration"] + 0.3
N = int(DUR * SR)
rng = np.random.default_rng(7)
L = np.zeros(N); R = np.zeros(N)


def t_(n):
    return np.arange(n) / SR


def add(sig, at, gain=1.0, pan=0.0):
    i = int(round(at * SR))
    if i >= N:
        return
    sig = sig[: N - i]
    L[i:i + len(sig)] += sig * gain * (1 - max(0, pan))
    R[i:i + len(sig)] += sig * gain * (1 + min(0, pan))


def fft_filter(x, lo=None, hi=None):
    X = np.fft.rfft(x)
    f = np.fft.rfftfreq(len(x), 1 / SR)
    m = np.ones_like(f)
    if lo:
        m *= 1 / (1 + (lo / np.maximum(f, 1)) ** 4)
    if hi:
        m *= 1 / (1 + (f / hi) ** 4)
    return np.fft.irfft(X * m, len(x))


def reverb(x, secs=1.6, wet=0.25):
    n = int(secs * SR)
    ir = rng.standard_normal(n) * np.exp(-t_(n) * 4.0 / secs)
    ir = fft_filter(ir, lo=200, hi=6000)
    ir /= np.sqrt((ir ** 2).sum())
    m = len(x) + n
    y = np.fft.irfft(np.fft.rfft(x, m) * np.fft.rfft(ir, m), m)
    return np.concatenate([x, np.zeros(n)]) * (1 - wet) + y * wet


def kick(punch=1.0):
    n = int(0.45 * SR); t = t_(n)
    f = 46 + 110 * np.exp(-t * 32)
    ph = 2 * np.pi * np.cumsum(f) / SR
    s = np.sin(ph) * np.exp(-t * 7) + 0.4 * np.exp(-t * 300) * rng.standard_normal(n) * 0.3
    return np.tanh(s * 1.6 * punch)


def bass808(hz, dur, slide_to=None):
    n = int(dur * SR); t = t_(n)
    f = hz * (1 + 1.0 * np.exp(-t * 45))                       # the punch: an octave down in 20 ms
    if slide_to:
        f = f * (slide_to / hz) ** np.clip((t - dur * 0.55) / (dur * 0.4), 0, 1)
    ph = 2 * np.pi * np.cumsum(f) / SR
    env = np.minimum(1, t / 0.004) * np.exp(-t * 0.9) * np.clip((dur - t) / 0.06, 0, 1)
    s = np.sin(ph) + 0.25 * np.sin(2 * ph)
    return np.tanh(s * env * 2.4) * 0.9


def clap():
    n = int(0.35 * SR); t = t_(n)
    env = sum(np.exp(-np.maximum(0, t - d) * 60) * (t >= d) for d in (0, 0.011, 0.022)) + 0.6 * np.exp(-np.maximum(0, t - 0.03) * 14) * (t >= 0.03)
    s = fft_filter(rng.standard_normal(n), lo=900, hi=5200) * env
    s += 0.35 * np.sin(2 * np.pi * 190 * t) * np.exp(-t * 30)
    return reverb(s / np.abs(s).max(), 0.9, 0.22)


def hat(open_=False):
    n = int((0.22 if open_ else 0.04) * SR); t = t_(n)
    s = fft_filter(rng.standard_normal(n), lo=7000) * np.exp(-t * (14 if open_ else 110))
    return s / (np.abs(s).max() + 1e-9)


def impact(big=1.0):
    n = int(3.2 * SR); t = t_(n)
    boom = np.sin(2 * np.pi * (38 + 40 * np.exp(-t * 9)) * t) * np.exp(-t * 1.3)
    crack = fft_filter(rng.standard_normal(n), hi=3500) * np.exp(-t * 6)
    s = np.tanh((boom * 1.6 + crack * 0.6) * big)
    return reverb(s, 2.6, 0.35)


def riser(dur):
    n = int(dur * SR); t = t_(n)
    x = rng.standard_normal(n)
    y = np.zeros(n); a = 0.0
    cut = 300 * (40 ** (t / dur))                                 # one-pole lowpass opening from 300 Hz to 12 kHz
    alpha = 1 - np.exp(-2 * np.pi * cut / SR)
    for i in range(n):
        a += alpha[i] * (x[i] - a); y[i] = a
    tone = np.sin(2 * np.pi * np.cumsum(110 * 2 ** (3 * t / dur)) / SR) * 0.25
    return (y / np.abs(y).max() + tone) * (t / dur) ** 2


def pad(notes_hz, dur):
    n = int(dur * SR); t = t_(n)
    s = np.zeros(n)
    for hz in notes_hz:
        for det in (-0.007, 0.0, 0.006):
            ph = (t * hz * (1 + det) + rng.uniform()) % 1.0
            s += (2 * ph - 1)
    s = fft_filter(s, lo=60, hi=900)
    env = np.minimum(1, t / 2.5) * np.clip((dur - t) / 1.5, 0, 1) * (0.8 + 0.2 * np.sin(2 * np.pi * 0.23 * t))
    return s / np.abs(s).max() * env


def sfx(name, offset=0.0, dur=None):
    """Decode one of the film's sounds with ffmpeg (mono, 48 kHz)."""
    p = Path(args.audio) / name
    cmd = ["ffmpeg", "-v", "quiet", "-ss", str(offset), "-i", str(p), "-ac", "1", "-ar", str(SR)]
    if dur:
        cmd += ["-t", str(dur)]
    raw = subprocess.run(cmd + ["-f", "f32le", "-"], capture_output=True).stdout
    x = np.frombuffer(raw, np.float32).astype(np.float64)
    if dur and len(x):
        k = min(len(x), int(0.25 * SR))
        x[-k:] *= np.linspace(1, 0, k)
    return x / (np.abs(x).max() + 1e-9)


F1, Ab1, Bb1, C2, Db2, Eb2 = 43.65, 51.91, 58.27, 65.41, 69.30, 77.78
at = lambda beat: beat * B

# ---- intro ----------------------------------------------------------------------------------------------------
add(pad([174.6, 207.7, 261.6, 311.1], at(16) + 1.0), 0, 0.16, 0)
add(np.sin(2 * np.pi * F1 * t_(int(at(15.5) * SR))) * np.minimum(1, t_(int(at(15.5) * SR)) / 2.0) * 0.35, 0, 0.5)
for bt in (0, 4, 8, 12):
    add(kick(0.7), at(bt), 0.55)
for bt in np.arange(8, 15.5, 0.5):
    add(hat(), at(bt), 0.07 + 0.05 * (bt - 8) / 8, pan=0.25)
add(riser(at(4)), at(11.5), 0.33)
add(sfx("jet relative affect.mp3", offset=8.5 - at(16) + at(12)), at(12), 0.5)     # the pass over the birches peaks on the drop

# ---- drums and 808 for the drops ---------------------------------------------------------------------------------
bass_line = [(0, F1, 1.5), (1.75, F1, 0.6), (2.5, Ab1, 1.4), (4, F1, 1.4), (5.75, Db2, 0.6), (6.5, C2, 1.5)]


def groove(b0, b1, fills=True):
    for bar0 in np.arange(b0, b1, 8):
        for off, hz, d in bass_line:
            if bar0 + off < b1:
                add(bass808(hz, min(d, b1 - bar0 - off) * B + 0.05), at(bar0 + off), 0.62)
        for off in (0, 1.75, 3.5, 4, 5.75):
            if bar0 + off < b1:
                add(kick(), at(bar0 + off), 0.55)
        for off in (2, 6):
            if bar0 + off < b1:
                add(clap(), at(bar0 + off), 0.42)
        # hats: eighths with 16th and 32nd rolls at phrase ends
        for k in np.arange(0, 8, 0.5):
            if bar0 + k < b1:
                add(hat(), at(bar0 + k), 0.11 + 0.03 * (k % 1 == 0), pan=0.3)
        if fills:
            for k in np.arange(6.5, 8, 0.25 if (bar0 // 8) % 2 else 0.125):
                if bar0 + k < b1:
                    add(hat(), at(bar0 + k), 0.09, pan=-0.3)
        add(hat(True), at(bar0 + 3.5), 0.08, pan=0.2)


groove(16, 48)
add(impact(1.0), at(16), 0.85)                          # drop 1
add(impact(0.6), at(32), 0.45)                          # touchdown cut
add(sfx("jet relative affect.mp3", offset=8.0, dur=2.8), at(26.5), 0.32)
add(sfx("touchdown.mp3"), at(33) - 0.05, 0.42)
add(sfx("brakes.mp3"), at(34), 0.25)
add(sfx("spooldown.mp3"), at(40.5), 0.3)
add(sfx("canopy.mp3"), at(44.2), 0.3)

# ---- break -------------------------------------------------------------------------------------------------------
add(bass808(F1 * 2, at(3.5), slide_to=F1 * 0.5), at(48), 0.6)
add(riser(at(4)), at(48), 0.38)
add(pad([174.6, 207.7, 261.6], at(4) + 0.6), at(48), 0.12)

# ---- second drop -------------------------------------------------------------------------------------------------
groove(52, 66)
add(impact(0.9), at(52), 0.7)
add(sfx("Lighter macthing up.mp3"), at(57) - 0.22, 0.4)
# the bullet catch (beats 58-66): the rack pops the round on beat 60; four beats of slow motion, the music sunk under
# a low-pass as if time had thickened, carry it into the second gun's open port on 64; the slide slams home on 65
a0, a1, xf = int(at(60) * SR), int(at(64) * SR), int(0.06 * SR)
for ch in (L, R):
    seg = ch[a0 - xf:a1 + xf].copy()
    low = fft_filter(seg, hi=520) * 0.8
    w = np.ones(len(seg)); w[:xf] = np.linspace(0, 1, xf); w[-xf:] = np.linspace(1, 0, xf)
    ch[a0 - xf:a1 + xf] = seg * (1 - w) + low * w
add(sfx("slide-rack.mp3", offset=0.42), at(60) - 0.16, 0.75)
add(sfx(str(Path("sfx/slowmo-pass.mp3").resolve())), at(60) - 0.35, 0.55)        # peaks near the apex
add(sfx("gun-catch.mp3"), at(64) - 0.02, 0.65)
add(sfx("slide-rack.mp3", offset=0.6), at(65) - 0.04, 0.9)
add(impact(0.5), at(65), 0.45)
add(sfx("gun-spin.mp3"), at(65.6), 0.3)

# ---- title hit and tail ------------------------------------------------------------------------------------------
add(impact(1.25), at(66), 0.95)
add(bass808(F1, at(4) + 0.2), at(66), 0.7)
add(pad([174.6, 207.7, 261.6, 349.2], at(4) + 0.3), at(66), 0.14)

# ---- master: glue, gentle limiting, fade ---------------------------------------------------------------------------
mix = np.stack([L, R], 1)
mix *= 0.9 / (np.percentile(np.abs(mix), 99.9) + 1e-9)
mix = np.tanh(mix * 1.15) / np.tanh(1.15)
fade = np.clip((DUR - 0.25 - t_(N)) / 0.6, 0, 1)[:, None]
mix *= fade
mix = mix[: int(EDL["duration"] * SR)]
pcm = (np.clip(mix, -1, 1) * 32767 * 0.97).astype(np.int16)
import wave
with wave.open(args.out, "wb") as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
    w.writeframes(pcm.tobytes())
print(f"BEAT {args.out}: {len(mix) / SR:.2f} s at {EDL['bpm']} BPM")
