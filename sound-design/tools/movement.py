"""Render three jump and landing pairs for each art style (numpy, scipy, soundfile)."""

from pathlib import Path

import numpy as np
from scipy import signal
import soundfile as sf

RATE = 48000
DEST = Path(__file__).resolve().parents[1] / "auditions"
TAU = np.pi * 2


def curve(t, *knots):
    return np.interp(t, *zip(*knots))


def pluck(t, release, attack=.001, delay=0):
    t = np.maximum(0, t - delay)
    return -np.expm1(-t / attack) * np.exp(-t / release)


def phase(frequency):
    return np.cumsum(frequency) / RATE


def tri(p):
    return 4 * np.abs(p % 1 - .5) - 1


def sine(p):
    return np.sin(TAU * p)


def chip(t, freq, duty=None):
    # Hold the pitch register between ticks and use a 4-bit amplitude table.
    step = np.arange(len(t)) // 240 * 240
    p = phase(np.rint(freq[step] / 5) * 5)
    if duty is None:
        return np.round(tri(p) * 7) / 7
    return ((p % 1 < duty) - duty) * 1.5


def dust(t, divisor):
    # A clocked 15-bit noise register for the narrow-band palette.
    bits, _ = signal.max_len_seq(15, length=(len(t) + divisor - 1) // divisor)
    return np.repeat(bits.astype(float) * 2 - 1, divisor)[:len(t)]


def band(x, lo, hi):
    return signal.sosfilt(signal.butter(2, [lo, hi], btype="bandpass", fs=RATE, output="sos"), x)


def grain(t, lo, hi, seed):
    x = band(np.random.default_rng(seed).standard_normal(len(t)), lo, hi)
    return x / x.std()


def spring_jump(t, classic):
    # Rising glissando with a quick catch in the pitch at takeoff.
    f = curve(t, (0, 360), (.012, 267), (.046, 391), (.095, 704), (.139, 867), (.170, 884))
    amp = curve(t, (0, 0), (.003, 1), (.05, .88), (.086, .6), (.124, .37), (.17, 0))
    if classic:
        return chip(t, f, .25) * amp + .34 * dust(t, 11) * pluck(t, .007)
    p = phase(f)
    tone = sine(p + .105 * np.exp(-t / .047) * sine(p * 2)) + .33 * tri(p * .5)
    bell = .25 * sine(p * 2.003) * pluck(t, .032, .014, .053)
    air = .14 * grain(t, 2400, 9000, 1) * pluck(t, .021, .002)
    return amp * tone + bell + air


def spring_land(t, classic):
    f = 88 + 162 * np.exp(-t / .012)
    if classic:
        return chip(t, f) * pluck(t, .029) + .62 * dust(t, 9) * pluck(t, .014)
    p = phase(f)
    thump = (sine(p) + .38 * sine(1.97 * p)) * pluck(t, .031)
    crack = grain(t, 480, 4300, 2) * pluck(t, .014, .0005)
    return thump + .39 * crack + .20 * sine(384 * t) * pluck(t, .018, .003, .005)


def cadet_jump(t, classic):
    # Separated G and C, so even repeated jumps have a little breath.
    f = curve(t, (0, 331), (.014, 392), (.053, 392), (.057, 482), (.066, 523), (.158, 532))
    amp = pluck(t, .029) * curve(t, (.041, 1), (.053, 0)) + .81 * pluck(t, .031, .002, .057)
    if classic:
        return chip(t, f, .5) * amp
    p = phase(f)
    body = sine(p + .084 * sine(p * 3.002)) + .38 * tri(p / 2)
    chime = (.26 * sine(2.004 * p) + .1 * sine(4.01 * p)) * pluck(t, .042, .001, .057)
    return body * amp + chime + .11 * grain(t, 840, 6200, 3) * pluck(t, .011)


def cadet_land(t, classic):
    # Two boot taps, the second lighter and carrying a little gear rattle.
    foot = pluck(t, .016)
    heel = pluck(t, .019, .0007, .049)
    f = curve(t, (0, 238), (.011, 155), (.043, 123), (.049, 204), (.074, 115), (.15, 98))
    if classic:
        return chip(t, f, .25) * (foot + .58 * heel) + dust(t, 16) * (.44 * foot + .26 * heel)
    p = phase(f)
    sole = (sine(p) + .42 * sine(p * 2.32)) * (foot + .72 * heel)
    scuff = .43 * grain(t, 950, 7100, 4) * (foot + .54 * heel)
    gear = .17 * (sine(1380 * t) + .46 * sine(2210 * t)) * pluck(t, .016, .0006, .052)
    return sole + scuff + gear


def vault_jump(t, classic):
    # A lower arc, air first, with a rounded whistle disappearing at the top.
    f = curve(t, (0, 175), (.024, 210), (.065, 339), (.128, 476), (.18, 455), (.22, 425))
    amp = curve(t, (0, 0), (.008, .62), (.051, 1), (.101, .63), (.166, .23), (.212, 0))
    if classic:
        return chip(t, f) * amp + .43 * dust(t, 21) * pluck(t, .036, .003)
    p = phase(f)
    whistle = .74 * sine(p) + .21 * sine(2.002 * p) + .09 * sine(3.025 * p)
    wind = grain(t, 330, 1750, 5) * pluck(t, .048, .004)
    silk = grain(t, 3100, 9700, 6) * pluck(t, .056, .018, .016)
    return whistle * amp + .32 * wind + .19 * silk


def vault_land(t, classic):
    # Quiet skid with a few irregular gravel ticks after impact.
    f = 67 + 110 * np.exp(-t / .024)
    grit = sum(vol * pluck(t, .006, .0006, delay)
               for delay, vol in [(.019, .28), (.037, .21), (.051, .18), (.085, .12), (.11, .06)])
    if classic:
        return .7 * chip(t, f) * pluck(t, .044) + dust(t, 23) * (.51 * pluck(t, .03) + grit)
    p = phase(f)
    bed = (.93 * sine(p) + .43 * sine(p * 2.05)) * pluck(t, .039, .0018)
    slide = grain(t, 260, 2100, 7) * pluck(t, .041, .002)
    flecks = grain(t, 1450, 8700, 8) * (grit + .15 * pluck(t, .023))
    return bed + .37 * slide + .77 * flecks


def render(kind, mode, option, ms, synth):
    classic = mode == "classic"
    t = np.arange(round(ms * RATE / 1000)) / RATE
    x = synth(t, classic)
    if classic:
        # Keep the exported sample rate intact while limiting the actual voice bandwidth.
        x = np.round(x * 31) / 31
        x = signal.sosfilt(signal.butter(4, 4200, fs=RATE, output="sos"), x)
    else:
        x = np.tanh(.94 * x)
    x = band(x, 58 if classic else 37, 7100 if classic else 15500)
    x[:24] *= np.sin(np.linspace(0, np.pi / 2, 24)) ** 2
    x[-576:] *= np.cos(np.linspace(0, np.pi / 2, 576)) ** 2
    blocks = np.array_split(x, ms // 5)
    active = np.concatenate([w for w in blocks if np.std(w) > np.std(x) * .18])
    target = -18.8 if kind == "jump" else -21.2
    gain = min(10 ** (target / 20) / np.std(active), .73 / abs(x).max())
    dst = DEST / f"{kind}-{mode}-{option}.wav"
    sf.write(dst, x * gain, RATE, subtype="PCM_16")
    y, rate = sf.read(dst)
    assert rate == RATE and len(y) == len(t) and y[0] == y[-1] == 0 and abs(y).max() < .74
    print(f"{dst.name:27s} {ms:3d} ms   active {20*np.log10(gain*np.std(active)):5.1f} dBFS"
          f"   peak {20*np.log10(abs(y).max()):5.1f} dBFS")


if __name__ == "__main__":
    DEST.mkdir(parents=True, exist_ok=True)
    for mode in ("classic", "remastered"):
        for i, (jump, jms, land, lms) in enumerate([
            (spring_jump, 170, spring_land, 115),
            (cadet_jump, 160, cadet_land, 145),
            (vault_jump, 215, vault_land, 175),
        ], 1):
            render("jump", mode, i, jms, jump)
            render("landing", mode, i, lms, land)
