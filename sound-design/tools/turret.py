"""Generate three pairs of turret-switch auditions with NumPy, SciPy and SoundFile."""

from pathlib import Path

import numpy as np
from scipy import signal
import soundfile as sf

RATE = 48000
OUT = Path(__file__).resolve().parents[1] / 'auditions'

# Each impact is (start ms, strength, contact frequency, decay ms, tick strength).
# Brief inharmonic modes convey the thickness of the hardware.
SWITCHES = [
    # Quick Snap. Spring contact and its lighter return click.
    (75, [(0, 1, 1420, 6, .9), (12, .43, 2100, 7, .52), (26, .37, 950, 10, .45)]),
    # Slide Bolt. Two stops with a quiet ratchet in the space between them.
    (145, [(0, .76, 630, 12, .65), (24, .21, 1190, 4, .94),
           (35, .19, 1340, 4, .9), (44, .27, 1540, 5, .76),
           (55, 1, 870, 14, .88), (63, .34, 1780, 17, .36)]),
    # Heavy Button. The cap bottoms out, then the return spring catches.
    (120, [(0, .63, 840, 6, .84), (6, 1, 315, 17, .55),
           (10, .48, 567, 9, .4), (47, .44, 475, 11, .65), (61, .22, 1070, 10, .31)]),
]


def band(x, lo, hi, order=2):
    return signal.sosfilt(signal.butter(order, [lo, hi], btype='bandpass', fs=RATE, output='sos'), x)


def render(index, classic):
    ms, contacts = SWITCHES[index]
    t = np.arange(ms * 48) / RATE
    y = np.zeros_like(t)
    rng = np.random.default_rng(4110 + index)
    if classic:
        # Clock the same short noise register at three speeds, one per switch.
        bits, _ = signal.max_len_seq(11, length=len(t))
        noise = np.repeat(bits.astype(float) * 2 - 1, (5, 7, 10)[index])[:len(t)]
        noise = band(noise, 550, 4600)
    else:
        noise = band(rng.standard_normal(len(t)), 1500, 12200)
    noise /= np.std(noise)

    for offset, strength, freq, decay, snap in contacts:
        u = np.maximum(0, t - offset / 1000)
        attack = -np.expm1(-u / .00021)
        env = attack * np.exp(-1000 * u / decay)
        tick = noise * attack * np.exp(-u / (.0028 if classic else .0022))
        if classic:
            # One pulse channel changes pitch in two discrete register writes.
            p = freq * (u + .28 * np.minimum(u, .0015) + .11 * np.minimum(u, .004))
            body = np.where(p % 1 < .375, 1., -.6)
            y += strength * (.76 * body * env + snap * .70 * tick)
        else:
            # A bright contact tick, a short steel resonance and a muted mounting plate.
            p = 2 * np.pi * freq * (u + .00038 * (1 - np.exp(-u / .0011)))
            body = np.sin(p) + .52 * np.sin(1.71 * p) + .27 * np.sin(2.94 * p)
            plate = np.sin(2 * np.pi * u * (540, 329, 188)[index]) * attack * np.exp(-u / .012)
            ring = np.sin(2 * np.pi * u * (3610, 2440, 1570)[index]) * attack * np.exp(-u / .021)
            y += strength * (.65 * body * env + .39 * plate + .18 * ring + snap * .63 * tick)
    if index == 1:
        y += .10 * noise * np.interp(t, [0, .012, .043, .056], [0, .4, 1, 0])
    if classic:
        y = np.round(y * 20) / 20
        y = band(y, 195, 4070, 4)
    else:
        y = band(y, 104, 15100)
    y = np.tanh(1.45 * y)
    y[:10] *= np.sin(np.linspace(0, np.pi / 2, 10)) ** 2
    y[-384:] *= np.cos(np.linspace(0, np.pi / 2, 384)) ** 2
    return y


def active_rms(x):
    blocks = x.reshape(-1, 240)
    return np.std(blocks[blocks.std(axis=1) > x.std() * .18])


if __name__ == '__main__':
    OUT.mkdir(exist_ok=True, parents=True)
    for mode in ('classic', 'remastered'):
        for index in range(len(SWITCHES)):
            y = render(index, mode == 'classic')
            y *= min(.1 / active_rms(y), .65 / abs(y).max())
            file = OUT / f'turret-{mode}-{index + 1}.wav'
            sf.write(file, y, RATE, subtype='PCM_16')
            data, sr = sf.read(file)
            peak = np.max(np.abs(signal.resample_poly(data, 4, 1)))
            rms_db = 20 * np.log10(active_rms(data))
            assert sr == RATE and peak < .80 and data[0] == data[-1] == 0
            assert -21 <= rms_db <= -19
            print(f'{file.name}: {len(data)/48:.0f} ms, active {rms_db:.1f} dBFS, 4x peak {20*np.log10(peak):.1f} dBFS')
