# Speed

The goal is a picture that never stutters, on a phone that is a few years old and stays cool.

## What is done about it

- **No engine and no libraries.** The game's own code is about 100 KB to download. Everything else is New York and the radio.
- **Little to draw at a time.** 40 to 113 draw calls and 60,000 to 330,000 triangles a frame over a whole flight, near things first, so what they hide costs nothing.
- **One texture for the ground, one for the shore, one for the waves.** They are bound once.
- **Sharpness gives way before smoothness does.** The game watches how long frames take and draws fewer pixels when they come late. If that doesn't help, it leaves out small buildings far away. Settings, **Sharpness**, can hold it at one level.
- **An even beat on every screen.** 60 pictures a second on screens of 60 and 120 Hz, 90 on those of 90 Hz. An even 60 looks better than an uneven 80, and stays cooler.
- **The physics doesn't care about the frame rate.** It always runs 240 steps a second, so a slow phone flies the same airplane as a fast one.
- **Nothing is drawn behind the pause screen or the settings.**

## What was measured, and what was not

On a two-core Linux machine without a graphics chip:

| | |
|---|---|
| Download, first visit | 13.3 MB |
| From opening the page to ready, everything local | 2.4 s |
| Unfolding the city | 0.13 to 0.27 s |
| One second of flight, physics and radio | under 1 ms |

**No phone has been measured yet.** The self-check under Settings, **Help and support**, shows the frame rate and the sharpness your device settled on, and a report has the late frames, the worst ten seconds, how often the tilt is read and how late the sound arrives. Reports from real phones are welcome.
