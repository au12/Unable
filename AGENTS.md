# Unable: rules for this repo

One goal: **an awesome modern game about the flight of January 15, 2009: brutally hard, fair, beautiful, and true.** It began as a memory of *Sully's Flight* (Laminar Research, 2009), which is lost. au12, December 2026: being fun and modern comes before being like that app. What happened that afternoon still comes before both.

## Settled. Don't reopen without au12

- **The recording is the real one and is never changed.** Cut, leveled, and spaced; never stretched, never re-voiced. No line may be heard before the thing it is about. Nothing said after the splash is heard before the splash. `tests/radio.test.ts` and `tests/story.test.ts` hold this. A change that weakens them is wrong.
- **The pass mark is 120 knots and 250 feet a minute.** It is hard on purpose. Don't make it easier; make it clearer.
- **Birds can't be dodged.** They come after the same distance on any route.
- **Nothing from the 2009 app**: no code, picture, sound or text. Its name and the captain's name stay out of ours. No airline name, colors or logo on the airplane.
- **No blood, no bodies, no jokes about it.** 155 people were aboard and lived. A crash is a black screen and the controller's question.
- **What the crew said is shown as words, never spoken.** That recording was never released, and faking a voice for it would be a lie.
- **One tap starts.** No countdown, no calibration screen, no two-thumb gesture (tried, dropped). Again is one tap and about a second.
- **The coach never lies.** One line at a time, at most six words, and only while it is true: the side it names is the side to turn to. Stall, wings, river and sink come before the script.
- **The first flight starts at the bird strike**, and where it starts is three plain cards beside Fly. After the first landing of 40 points or more the game asks, once, about flying it from takeoff.
- **The hoops are thin, square, even green boxes**, and the real path runs through the exact middle of every one. `tests/hoops.test.ts` holds this. The autopilot in `src/dev/auto.ts` holds the recorded speeds, not the heights, so never judge the hoops by where it flies.
- **The landing panel has the height in the middle, white and largest**, speed to the left and sink to the right, each with its unit and its limit always written on it.
- **Nothing covers the numbers** or the marks in the last 150 feet. Instructions at the top, the radio at the bottom.
- **Green passes, amber doesn't, white is a target, red is lost.** On the glass and in the results.
- **The controls look like the real thing**: painted panel, machined slots, molded handles, engraved letters, worn metal, all matte. No Liquid Glass, no gloss, no bubbles. They are rendered by `tools/controls` and never drawn by hand.
- **It knows nobody.** No accounts, analytics, crash service, ads or network calls of any kind after loading. The apps have no network permission.

## How it is built, and why

- TypeScript without a framework or an engine, hand-written WebGL 2. Everything else was bigger than the whole game. A dependency needs a measured reason.
- The two apps are thin shells around the web build in the system's web view. The page is the product; a shell adds the motion sensor, vibration, a locked screen, sound with the ring switch off, and sharing a file.
- `src/sim` and `src/story` never touch the screen, the sound or the clock on the wall, so whole flights run in tests in milliseconds. Keep it so.
- 240 physics steps a second whatever the frame rate. The frame loop makes about 40 KB of garbage a frame, and should make less, not more: no lists, closures or `Math.hypot` per object.
- Budgets: 13 MB to download, 110 draw calls, 400,000 triangles, 60 frames a second on a five-year-old phone. The game lowers its sharpness before it drops frames.
- iOS serves the page from `unable://localhost/`, Android from `https://appassets.androidplatform.net/`. Scores belong to those addresses, so **never change them**.
- The container only hands out files: no data folder, no `PUID`, `PGID` or `TZ`, one port, 1549. It runs read-only without capabilities. Framing the page is allowed, so a homepage can embed it.
- `public/world/world.bin` is under the ODbL (Overture, OpenStreetMap). The rest is MIT. Keep `docs/sources.md` true when data changes.

## Working on it

- `npm run check` before every push, and `npm run server:web && npm run test:ui && npm run test:webkit` when a screen, a tap, a key or a shader changed. WebKit is what every iPhone draws with, and Ubuntu has it as a package.
- After a change to sound: `node tools/listen.mjs flight.wav`, and look at the levels or run a speech recognizer over it. It found the voice reading heights talking over the tape.
- After a change to the airplane, the hints or the score: `node tools/people.ts`. A crowd of modeled people with slow hands lands on the river and flies whole first flights by nothing but the hints, and it says how many crash and how many pass. It is a model: believe real flights over it.
- After a change to the radio's clock: the story tests hold it to the second. "In the Hudson" comes when it was said, counted from the birds, and a dive must not hurry it.
- After a visible change: `node tools/screenshots.mjs`, and look at every picture.
- The world, the audio and the icons are made by scripts in `tools`. Never edit `world.bin`, `tiles.bin`, `radio.mp3`, `calls-data.ts` or `track-data.ts` by hand.
- `tests/docs.test.ts` fails on British spelling, dead links and a version without a changelog entry.
- The web view on a phone is not Chrome on a desk. No uniform blocks: Safari fills a table for them at every draw, and in the simulator that ended the graphics process. No `generateMipmap` on a stack of pictures. A chip can say yes and show black: the simulator loses the first pieces of ground it is sent, 1 one time and 33 the next, whatever is done before. So `Scene.missing()` looks at every piece afterwards and the lost ones are sent again. Say in the changelog when something was only tested in a simulator.

## Releases

Bump `version` in `package.json` and add `## vX.Y.Z — YYYY-MM-DD` to the top of `CHANGELOG.md` in one commit on `main`. The workflow tests, builds the image and both apps, tags the commit and publishes. If it fails, run it again by hand on `main`; a version without its tag is still unreleased. Push nothing under `.github/workflows` while one runs.

## Open, and au12's to decide

- Whether it goes to the App Store and Google Play. Apple took the original down over the captain's name; ours doesn't use it, but a review may still ask.
- What the original's end screen showed. No source has it. If he remembers, the results page can bow to it.
