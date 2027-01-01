# Changelog

## v1.0.3 — 2026-12-31

Cleaner hoops to fly through, and a clearer panel for the last 150 feet. There was no release 1.0.2; its changes are in this one.

### Changed
- **Your height is in the middle of the landing panel, and the largest number.** It reads FEET TO WATER. Speed is to its left, and how fast you are coming down to its right.
- **Every number there says what it is.** Speed is in knots and the way down in feet a minute. Before, one only said DOWN.
- **Both limits are always there**, under 120 and under 250. The second one was not on the panel at all, and the first took the place of the word KNOTS when you were too fast.
- **The hoops** are thin, square boxes with one even line. The bold corners are gone, because in a turn they looked like marks of their own. The next box is the brightest and the ones behind it fade, so there is one thing to aim at. Near the controls the lines go out softly instead of being cut off.
- **The hoops' place is the same.** The real flight runs through the exact middle of all 84, and a test now holds them to it.

### Fixed
- **The three cards where you choose the start show the flight again on older Android phones.** With an older Android System WebView only a dot was there, without the line.

## v1.0.1 — 2026-12-31

Choosing where to start is hard to miss now, and the first flight begins where it gets interesting.

### Changed
- **Where to start** is three cards beside Fly: Takeoff, Bird strike and Landing (Runway, Birds and River before). Each shows which part of the flight you get, and the chosen one is as solid as Fly itself.
- **Your first flight** starts at the bird strike, twelve seconds before both engines stop. After that the game remembers what you chose. Your scores stay.
- **Once you have made it,** with 40 points or more, the game asks whether you want to fly it from takeoff. It asks once, and until you have done it there is a From takeoff button after every landing.

### Fixed
- **A tap that just misses** a starting point no longer begins the flight.

## v1.0.0 — 2026-12-27

Nearly everything you see and touch is new. Six people took 0.1.0 apart, argued about what it should be, and built it: two who just like hard games, two app designers and two game developers. Tested in Chrome and WebKit, on an Android emulator and in the iPhone simulator, not yet on a real phone.

Play it [in the browser](https://au12.github.io/Unable/), or install [the apps](https://github.com/au12/Unable/blob/main/docs/apps.md) or [the web game](https://github.com/au12/Unable/blob/main/docs/install.md) on your own server.

### Added
- **Marks for the last 150 feet.** Two white marks show where the airplane should be going at this height and speed. Keep the circle between them. The mark to beat is still 120 knots and 250 feet a minute.
- **Eight challenges** with bronze, silver and gold: Flare, Skim, The Bridge, As They Had It, Gusts, Bare Glass, Their Computers, and Today, a new landing every day.
- **A picture to share** of every landing, with your numbers on it.
- **Flying from outside**, with the instruments. It counts the same.
- **Close calls.** Over the bridge, past a ferry, across a roof: you hear it, and the results say how close.
- **Sound you can fly by.** The note of the wind is your speed, the river rushes by under 60 feet, the seat shakes before the wing lets go, and the warnings are about what you are doing.
- **The web version** at au12.github.io/Unable, updated with every release.

### Changed
- **The instruments** are drawn anew: solid numbers on dark plates, scales with the stall marked on them, a trend arrow, one hoop at a time. In the last 150 feet only the three numbers that matter are left, in one place, with nothing over them.
- **The controls** look and move like the ones in an airliner: painted and scratched panels, screws, machined slots, molded handles that throw a shadow, a ribbed trim wheel. Only thrust and flaps are on the glass, and thrust goes when the engines do. The others are a setting.
- **The instructions** come one at a time at the top, in six words or fewer, and the lever they mean lights up. They know where the river is, whether the wings are level and how fast you are sinking.
- **The first screen** is the airplane and the real flight as a line, with three places to start. A new player starts with the landing.
- **The results** show your four numbers beside the real landing, which number decided it, and what to do next time.
- **The picture.** Film-like light, a real sky, haze with depth, lit facades, 45,000 bare trees, thinner snow, ripples and foam near the water, parked airplanes and signs at LaGuardia, a splash worth waiting for, and one unbroken shot from the seat to the people on the wings.
- **The airplane** has moving parts. Ailerons, elevators, rudder, spoilers, slats and flaps are separate, with gaps, seams, rivets and wear, and they do what you and the flight computers ask of them.
- **The stick** answers in the flare. Before, the first tenth of it did nothing you could feel. A trembling hand is filtered out.
- **The landing starts** at 400 feet with flaps 2, on the first try and on every other.
- **After a crash** Again comes up on the black screen in a second and a half.

### Fixed
- **The left engine really stops.** It went on pushing all the way down the river, stretched the glide, and rolled her slowly to the right.
- **The height above the water** no longer jumps at 131 feet in a turn.
- **The advice after a landing** looks only at the last forty seconds. It could tell you that you had climbed 1,310 feet, which was the takeoff.
- **The instructions** no longer say left while the arrow says right.

## v0.1.0 — 2026-12-27

The first version: one flight from LaGuardia into the Hudson, with the real radio, for iPhone, iPad, Android and the browser. Tested in Chrome and WebKit, on an Android emulator and in the iPhone simulator, not yet on a real phone.

How to install [the apps](https://github.com/au12/Unable/blob/main/docs/apps.md) and [the web game](https://github.com/au12/Unable/blob/main/docs/install.md).

### Added
- **The flight.** Take off from runway 4, follow the captain's real route through the hoops, meet the geese at about 2,900 feet, and glide it into the river. Three places to start: the runway, twelve seconds before the birds, or over the river with a minute to go.
- **The real recording.** 60 transmissions from the FAA's tapes of January 15, 2009, each waiting for its moment in your flight. On the real route every one as far as "We're gonna be in the Hudson" comes on the second it was made, counted from the birds. Only the silences are longer or shorter than they were, and nothing said after the splash is heard before yours.
- **An airplane that behaves like the real one.** An A320 without engines, set to the accident report and checked against its recorder. Plain controls by default, or the real flight computers, which are harder.
- **A landing worth trying again.** Under 120 knots and under 250 feet a minute is GOOD, the pass mark of the app from 2009. Four numbers are graded, the worst one counts, and one line says what to do next time.
- **New York as it stood that winter.** 1.9 million triangles of buildings and 930 square miles of aerial photographs, with an inch of snow, long shadows and the sun down the river.
- **Words from the cockpit.** A dozen lines of the NTSB's transcript, as words on the screen, only while they are true, and the radio comes first.
- **After the splash.** People climb out onto the wings and into the rafts, the ferries come, and a replay shows your landing beside the real one.
- **Tilt, thumb, mouse, keys or a game controller.** One tap starts, and however you hold the phone is level.
- **Help that looks for itself.** A page that checks the picture, the city, the radio and the motion sensor while you watch, and a report in one file that names no one.
- **A small container for a home server.** The web game for amd64 and arm64, with an Unraid template. It stores nothing.
