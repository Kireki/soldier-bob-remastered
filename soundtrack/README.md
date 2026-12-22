# Soldier Bob soundtrack

Open **Soldier Bob.mid** in a sequencer to edit the 36-bar arrangement. The file uses Standard MIDI File format 1 at 480 ticks per quarter note, 125 BPM and 4/4. The first track holds the tempo and section markers. The eight music tracks contain 623 notes.

For the sound in **Soldier Bob - MIDI Preview.wav**, load **Soldier Bob.sf2** in a SoundFont player and let the MIDI file select its presets. The preview was rendered in FluidSynth at 48 kHz with reverb and chorus disabled. The MIDI also plays through General MIDI instruments, with different timbres and dynamics.

If your sequencer ignores program changes, assign the presets below. MIDI channels are numbered from 1 and program numbers from 0.

| Track | Channel | Bank | Program | SoundFont preset |
| --- | ---: | ---: | ---: | --- |
| Chip lead | 2 | 0 | 81 | Chip lead |
| Low riff and fills | 1 | 0 | 38 | Low chip |
| Sustained saw bass | 3 | 0 | 80 | Sustained saw |
| All five percussion tracks | 10 | 128 | 0 | Electronic kit |

The kit maps deep kick to key 35, pulse kick to 36, pitch-drop tom to 41, stereo closed hats to 42 and noise splash to 46. Keep the percussion tracks separate to edit their rhythms. They share channel 10, so use note velocities for independent dynamics.

The SoundFont uses individual synth notes and percussion hits isolated from the project MP3, plus a reconstructed looping bass waveform. The short chip notes have a fixed decay. Changing their pitch also changes the sample playback speed. Noise hits use a small set of variations. The apparent chords in the riff follow the harmonics of a single synth voice, so the transcription keeps that line monophonic.
