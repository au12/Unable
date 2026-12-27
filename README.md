<p align="center"><img src="icon.png" width="128" alt=""></p>
<h1 align="center">Unable</h1>
<p align="center">
January 15, 2009. Geese stop both engines over the Bronx. You have three and a half minutes and a river.<br>
A flight simulator of one flight, with the real radio, for iPhone, Android and any browser.
</p>
<p align="center"><a href="docs/apps.md">The apps</a> · <a href="docs/install.md">The web game</a> · <a href="docs/flying.md">How to fly it</a> · <a href="docs/story.md">The story</a></p>

![Over upper Manhattan, gliding, with the George Washington Bridge ahead](docs/screenshots/desktop-bridge.jpg)

## What it is

You take off from LaGuardia and climb through hoops along the captain's real route. At about 2,900 feet the birds come, whatever you do. Then it is a glider, LaGuardia slips out of reach, and you have to put it in the river softer and slower than the real one: **under 120 knots and under 250 feet a minute.** That is hard. It is meant to be.

In the NTSB's simulator one ditching in twelve came down as gently as the airplane was certified for. That pilot leveled off a few feet up and let the speed run out. That is how you pass here.

- **The real recording.** Every word on the radio is the FAA's own tape of that afternoon, and each transmission waits for its moment in *your* flight. The birds come in the middle of the same word. "We're gonna be in the Hudson" comes on the second it was said, once you are over the river. Nothing that was said after the splash is ever heard before yours. [How the radio works](docs/radio.md)
- **The real airplane.** An A320 without engines, set to the numbers in the accident report and checked against its flight recorder. Fly it with plain controls, or with the flight computers the crew had. [The airplane](docs/airplane.md)
- **The real place.** New York as it stood that winter, built from the aerial photographs of 2007 and 2008 and the city's own 3D model, with that day's inch of snow and that hour's low sun down the river. [New York, January 2009](docs/new-york.md)
- **A score that tells you why.** Four numbers at the first touch, the worst one counts, and one line on what to do next time. Again is one tap and a second away. [Flying it](docs/flying.md)
- **Small.** 13 MB, no engine, no libraries, no account, no ads, nothing sent anywhere. It plays without a network. [Speed](docs/performance.md)

## Why it exists

In March 2009 the makers of X-Plane sold a 99-cent iPhone app of this flight. It was brutal and wonderful. It was withdrawn, by one of its developers' account over the airline's logo and the captain's name, and no copy is known to survive. Unable is a new game, built from scratch in its memory. It uses none of that app's code, pictures or sound. [The flight, and the app from 2009](docs/story.md)

| | |
|---|---|
| ![The skein of geese a tenth of a second away](docs/screenshots/mobile-birds.jpg) | ![Five feet over the river, waiting for the speed to run down](docs/screenshots/mobile-flare.jpg) |
| ![Down, with the score, still sliding](docs/screenshots/mobile-splash.jpg) | ![The results: speed, sink, nose and wings beside the real landing](docs/screenshots/mobile-results.jpg) |
| ![The replay: your landing, and the real one beside it throwing up a wall of water](docs/screenshots/mobile-replay.jpg) | ![People on the wings and the ferries arriving](docs/screenshots/mobile-afloat.jpg) |
| ![Down the river at 600 feet, with the radio on the screen](docs/screenshots/mobile-river.jpg) | ![The settings](docs/screenshots/mobile-settings.jpg) |

## Get it

**iPhone, iPad and Android:** both apps are on the [releases page](https://github.com/au12/Unable/releases). They carry the whole game. [Installing the apps](docs/apps.md)

**Unraid:** Docker, **Add Container**, and paste this into **Template**:

```
https://raw.githubusercontent.com/au12/Unable/main/unraid/unable.xml
```

**Docker:**

```sh
docker run -d --name unable -p 1549:1549 --restart unless-stopped ghcr.io/au12/unable:latest
```

There is a [docker-compose.yml](docker-compose.yml) too. Then open `http://your-server:1549`. The container only hands out the game: it stores nothing and has one setting, its port. [Installing the web game](docs/install.md)

**Behind a proxy:** phones give a web page the tilt sensor only over https. In Nginx Proxy Manager, add a proxy host to port 1549 with a certificate and Force SSL. No WebSockets, nothing else. [More](docs/install.md#use-https-on-phones)

## How to fly it

Tap, and the way you hold the phone at that moment is the middle. Tilt it like a stick: pull it toward you to climb. On a computer, the mouse or the arrow keys are the stick, and game controllers work.

The first flight explains itself one line at a time. To go straight to the hard part, choose **River** on the first screen. [Everything else](docs/flying.md)

## What it doesn't do

- Nobody has flown it on a real phone yet, and no A320 pilot has checked it. The numbers behind it are in [The airplane](docs/airplane.md).
- One flight, one airplane, one afternoon. There is no free flight.
- The cracks in the windshield are from the app of 2009. The real glass held.
- What the crew said to each other was never released as sound, so it appears as words on the screen.

## More

[Flying it](docs/flying.md) · [The radio](docs/radio.md) · [The airplane](docs/airplane.md) · [New York](docs/new-york.md) · [The story](docs/story.md) · [Apps](docs/apps.md) · [Web install](docs/install.md) · [When something is wrong](docs/troubleshooting.md) · [Speed](docs/performance.md) · [Working on it](docs/development.md) · [Sources and credits](docs/sources.md) · [Changelog](CHANGELOG.md) · [Roadmap](ROADMAP.md)

## Credits and license

The code is under the [MIT license](LICENSE). The city's building shapes include data from Overture Maps and OpenStreetMap contributors and are under the ODbL. Everything else and everybody else is on [Sources, credits and licenses](docs/sources.md).

This game has nothing to do with anyone who was on flight 1549, the airline, Airbus or Laminar Research.
