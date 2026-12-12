"""Distant air-raid siren for the base alert (numpy): python siren.py <out.mp3>
A rotating-horn wail: pitch climbs ~190 -> 560 Hz, holds, sinks, climbs again; odd harmonics for the horn, a
10 Hz rotor chop, a lowpass and a long reverb tail so it sounds far off across the airfield."""
import subprocess, sys, wave
import numpy as np
SR = 48000
T = 14.0
t = np.arange(int(T * SR)) / SR
def env(x, pts):
    xs, ys = zip(*pts); return np.interp(x, xs, ys)
f = env(t, [(0, 150), (3.2, 560), (5.0, 560), (8.6, 230), (10.8, 545), (12.2, 545), (14.0, 300)])
ph = 2 * np.pi * np.cumsum(f) / SR
tone = sum(np.sin(k * ph) / k ** 1.3 for k in (1, 3, 5, 7, 9))
chop = 0.72 + 0.28 * np.sin(2 * np.pi * 10.5 * t) ** 2
amp = env(t, [(0, 0), (0.6, 0.6), (3.2, 1.0), (8.6, 0.85), (10.8, 1.0), (13.0, 0.8), (14.0, 0)])
x = tone * chop * amp
X = np.fft.rfft(x); fr = np.fft.rfftfreq(len(x), 1 / SR)
x = np.fft.irfft(X / (1 + (fr / 2600) ** 4) / (1 + (120 / np.maximum(fr, 1)) ** 4), len(x))
rng = np.random.default_rng(3)
n = int(2.4 * SR); ir = rng.standard_normal(n) * np.exp(-np.arange(n) / SR * 2.2)
m = len(x) + n
wet = np.fft.irfft(np.fft.rfft(x, m) * np.fft.rfft(ir, m), m)[: len(x)]
wet /= np.abs(wet).max() + 1e-9
y = 0.45 * x / (np.abs(x).max() + 1e-9) + 0.75 * wet
d = int(0.013 * SR)
st = np.stack([y, np.concatenate([np.zeros(d), y[:-d]])], 1)
st = st / np.abs(st).max() * 0.8
pcm = (st * 32767).astype(np.int16)
tmp = sys.argv[1] + ".wav"
with wave.open(tmp, "wb") as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes(pcm.tobytes())
subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", tmp, "-c:a", "libmp3lame", "-q:a", "3", sys.argv[1]], check=True)
print("SIREN", sys.argv[1])
