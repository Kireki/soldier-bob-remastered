"""Generate 1UP audition cues from scratch. Requires numpy, scipy and soundfile.

Reveille reference, page 2 of Twenty Bugle Calls
https://www.music.af.mil/Portals/33/Bands/USAF%20Band/PDFs/Twenty%20Bugle%20Calls.pdf#page=2
"""
from pathlib import Path
import numpy as np
from scipy import signal
import soundfile as sf

RATE = 48000
OUT = Path(__file__).resolve().parents[1] / 'auditions'
# Pitch (MIDI), duration in sixteenths, and relative accent.
SCORES = [
    # Roll Call: Reveille's pickup and first bar, with a held final E.
    (.072, [(67, 2, .82), (72, 2, 1), (76, 1, .95), (72, 1, .8),
            (67, 2, .87), (76, 3, 1)]),
    # Quick Salute: compress the opening and leap upwards for the payoff.
    (.052, [(67, 2, .8), (72, 2, .95), (76, 1, .92), (72, 1, .81),
            (79, 3.5, 1)]),
    # High Colors: the repeated E and high G answer from the second strain.
    (.054, [(76, 2, .93), (76, 2, .76), (76, 2, .86), (76, 2, .81),
            (79, 3, 1), (76, 1, .84), (72, 3.5, 1)]),
]


def voice(option, modern, f, length, last):
    t = np.arange(round(length * RATE)) / RATE
    if not modern:
        # Mono, one pulse oscillator with 4-bit volume steps.
        duty = [.25, .5, .375][option]
        phase = np.floor(t * f * 32) % 32 / 32
        pulse = (phase < duty) - duty
        amplitude = .58 + .42*np.exp(-t/.038)
        if last:
            amplitude *= np.minimum(1, (length-t) / (.63*length))
        return (pulse * np.round(15*amplitude)/15)[:, None]

    # Arcade FM horn with a short pitch scoop and a glassy octave attack.
    phi = 2*np.pi*f*(t - .00018*(1-np.exp(-t/.007)))
    drive = [.75, .37, .98][option] * (.37+.63*np.exp(-t/.042))
    lead = np.sin(phi-drive*np.sin(phi)) + .19*np.sin(3*phi)
    body = .28*np.sin(.5*phi+.28*np.sin(phi))
    tine = np.sin(2*phi+1.3*np.sin(4*phi)*np.exp(-t/.029))
    attack = [.24, .6, .32][option] * tine * np.exp(-t/.057)
    if last:
        # Chord underneath the reward. The upper tone is always the melody.
        body += .22 * np.sin(phi * [2/5, 1/3, 3/4][option])
        attack += .15 * np.sin(3.005*phi) * np.exp(-t/.11)
    stereo = np.column_stack([np.sin(phi*(1+.004*k)+k*.32) for k in (-1,1)])
    gate = (.72+.28*np.exp(-t/.027)) * (np.exp(-t/(length*1.1)) if last else 1)
    return ((lead+body+attack)[:, None]+.18*stereo)*gate[:, None]


def render(option, modern):
    step, notes = SCORES[option]
    end = sum(d for _,d,_ in notes) * step
    length = round((end + (.135 if modern else .012))*RATE)
    y = np.zeros((length, 2 if modern else 1))
    start = 0
    for i, (n, units, gain) in enumerate(notes):
        last = i == len(notes)-1
        duration = units*step
        gate = duration if last else duration * (.78 if option==2 and i<4 else .92)
        tone = voice(option, modern, 440*2**((n-69)/12), gate, last)
        for part, ms in [(tone, 2.4 if modern else .9), (tone[::-1], 29 if last else 4)]:
            k = round(ms*RATE/1000)
            part[:k] *= np.sin(np.linspace(0,np.pi/2,k))[:,None]**2
        offset = round(start*RATE)
        y[offset:offset+len(tone)] += gain*tone
        start += duration
    if modern:
        dry = y.copy()
        for channel in (0,1):
            for delay, gain in [(.029,.092),(.063,.06),(.099,.032)]:
                k = round(RATE*(delay+.008*channel))
                y[k:,channel] += dry[:-k,1-channel]*gain
    y = signal.sosfilt(signal.butter(4, [95, 11900 if modern else 3850],
                                    'bandpass', fs=RATE, output='sos'), y, axis=0)
    y[-480:] *= np.linspace(1,0,480)[:, None]
    y[0] = 0
    active = y[:round(end*RATE)]
    y *= 10**(-19.5/20)/np.sqrt(np.mean(active**2))
    assert np.abs(y).max() < .75
    return y


if __name__ == '__main__':
    OUT.mkdir(exist_ok=True, parents=True)
    for option in range(3):
        for style in ('classic','remastered'):
            path = OUT/f'1up-{style}-{option+1}.wav'
            sf.write(path, render(option,style=='remastered'), RATE, subtype='PCM_16')
            w, sr = sf.read(path, always_2d=True)
            assert sr==RATE and np.all(w[[0,-1]]==0)
            print(path.name, round(len(w)/sr,3), 's, RMS and peak dBFS',
                  round(10*np.log10(np.mean(w*w)),1), round(20*np.log10(abs(w).max()),1))
