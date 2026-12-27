# Working on Unable

```sh
npm ci
npm run dev          # builds, serves http://localhost:5173 and rebuilds as you type
npm test             # flight, radio, scoring, world and input, without a browser (5 seconds)
npm run typecheck
npm run build        # dist/
npm run server:web && npm run test:ui   # the built game in a real browser; needs Go and Chrome
npm run test:webkit  # and in WebKit, the engine of every iPhone; on Ubuntu, with webkit2gtk-driver and xvfb
```

Node 22 or later. There is no framework and nothing to install for the game itself.

## Where things are

| | |
|---|---|
| `src/sim` | The airplane: physics, engines, flight computers |
| `src/story` | The real route, the radio calls, the scheduler that keeps them in step, the words from the cockpit, an autopilot for tests |
| `src/world` | Unpacks New York in a worker; the bridge, the runways, the airplane and the ferries |
| `src/render` | WebGL 2: land, water, buildings, sky, spray, the head-up display |
| `src/game` | One attempt, the hints, the score, settings, replay, cameras, the splash |
| `src/input` | Tilt, touch, mouse, keys and game controllers |
| `src/audio` | The tape, and everything that is made up on the spot |
| `src/ui` | Levers, first screen, results, settings |
| `src/debug` | The record, the self-check and the report |
| `src/native` | What the page asks of the phone apps |
| `server` | The Go web server in the container |
| `apps` | The iPhone and Android apps |
| `tools` | How the data was made: the city, the route, the codec, the icons |

`src/sim` and `src/story` never touch the screen or the clock on the wall, so a whole flight runs in a few milliseconds in a test.

## While working

- `window.unable` is the running game. `unable.flight.a` is the airplane.
- In a development build, load `auto.js` and call `auto(true)` to put the autopilot at the controls.
- `still.html` draws one picture from any place, for looking at the city without flying there.

## Making the data again

You only need this to change the city, the route or the recording. The results are in the repository.

The city takes public data of about 2 GB and an hour. In `tools/world`, in this order: `dem.py`, `water.py`, `buildings_nyc.py`, `buildings_nj.py`, `rasters.py`, `masks.py`, `imagery.py`, `mesh.py`. They need Python with numpy, opencv, shapely, pyproj and pillow, and read and write in the folder named by `UNABLE_GEO`.

- `tools/track.py` makes the real route from the report's figure and recorder data.
- `tools/radio.py` cuts the FAA's recordings into the 60 transmissions, and `tools/voice.py` makes the voice that reads heights aloud.
- `tools/codec.sh` compiles the texture unpacker to WebAssembly. It needs clang.
- `tools/controls/make.py` renders the levers and their panels with a small path tracer in C, `trace.c`. `python3 tools/controls/make.py 220` does all of them in about a quarter of an hour. It needs gcc and Python with Pillow. Keep the folder under 150 KB.
- `tools/icons.sh` draws every icon from `assets/icon.svg`.
- `tools/screenshots.mjs` takes the pictures in the README.

`node tools/listen.mjs flight.wav` lets the autopilot fly and writes down everything there is to hear, in ten seconds. Run it after any change to the sound: a wrong level or two voices at once show up there long before anybody plays.

`node tools/people.ts` lets a crowd of modeled people land on the river and fly whole first flights: a third of a second from eye to hand, a tremor, one number read at a time, and nothing known but the hints on the screen. It says how many crash and how many pass, on the first try and with practice. Run it after any change to the airplane, the hints or the score. Compare before and after, and believe real flights over the model.

## Releases

A release is a commit on `main` that changes the version in `package.json` and adds its section to `CHANGELOG.md`. The workflow then tests, builds the image for two kinds of processor and both apps, tags the commit and publishes everything together. An ordinary push starts nothing.
