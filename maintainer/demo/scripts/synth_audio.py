#!/usr/bin/env python3
"""Deterministic background bed and outro chime for the ocproxy demo (stdlib only)."""
import math
import os
import random
import struct
import sys
import wave

SR = 48000


def write_wav(path: str, samples: list[float], sr: int = SR) -> None:
    os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
    with wave.open(path, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sr)
        frames = bytearray()
        for s in samples:
            v = max(-1.0, min(1.0, s))
            frames += struct.pack("<h", int(v * 32767))
        w.writeframes(frames)


def env_ad(t: float, attack: float, decay: float) -> float:
    if t < 0:
        return 0.0
    if t < attack:
        return t / attack if attack > 0 else 1.0
    return math.exp(-(t - attack) / max(decay, 1e-4))


def music_bed(bpm: int, seconds: float) -> list[float]:
    n = int(SR * seconds)
    beat = 60.0 / bpm
    bar = beat * 4
    prog = [
        (110.00, 164.81, 220.00, 261.63),
        (98.00, 146.83, 196.00, 246.94),
        (130.81, 196.00, 261.63, 329.63),
        (87.31, 130.81, 174.61, 220.00),
    ]
    out = [0.0] * n
    noise_seed = random.Random(42)
    for i in range(n):
        t = i / SR
        bar_idx = int(t // bar) % len(prog)
        chord = prog[bar_idx]
        phase_in_bar = (t % bar) / bar
        pad_env = 0.55 + 0.45 * math.sin(math.pi * phase_in_bar)
        pad = 0.0
        for k, f in enumerate(chord):
            detune = 1.0 + (k - 1.5) * 0.0015
            pad += math.sin(2 * math.pi * f * detune * t) * (0.16 / (k + 1))
            pad += math.sin(2 * math.pi * f * 2 * t) * 0.025
        pad *= pad_env * 0.55

        beat_pos = (t % beat) / beat
        kick_phase = t % beat
        kick = (
            math.sin(2 * math.pi * (62.0 + 34.0 * math.exp(-kick_phase * 18)) * kick_phase)
            * env_ad(kick_phase, 0.004, 0.11)
            * 0.28
        )

        half = beat / 2
        hp = t % half
        arp_note = chord[int(t / half) % len(chord)] * 2
        arp = math.sin(2 * math.pi * arp_note * hp) * env_ad(hp, 0.003, 0.12) * 0.06

        eighth = beat / 4
        ep = t % eighth
        hat = (noise_seed.random() * 2 - 1) * env_ad(ep, 0.001, 0.025) * 0.025

        out[i] = (pad + kick + arp + hat) * 0.8

    fade = int(SR * 0.15)
    for i in range(min(fade, n)):
        g = i / fade
        out[i] *= g
        out[n - 1 - i] *= g
    return out


def chime(seconds: float = 1.4) -> list[float]:
    n = int(SR * seconds)
    freqs = [523.25, 659.25, 783.99, 1046.5]
    out = []
    for i in range(n):
        t = i / SR
        v = sum(math.sin(2 * math.pi * f * t) * env_ad(t, 0.006, 0.35 + 0.1 * k) for k, f in enumerate(freqs))
        out.append(v * 0.13)
    return out


def main() -> None:
    out_dir = sys.argv[1] if len(sys.argv) > 1 else "assets/synth"
    os.makedirs(out_dir, exist_ok=True)
    write_wav(os.path.join(out_dir, "music_bed.wav"), music_bed(100, 50.0))
    write_wav(os.path.join(out_dir, "chime.wav"), chime())
    print(f"wrote music_bed.wav and chime.wav to {out_dir}")


if __name__ == "__main__":
    main()
