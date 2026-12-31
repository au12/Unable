<p align="center"><img src="icon.png" width="128" alt=""></p>
<h1 align="center">Unable</h1>
<p align="center">
January 15, 2009. Geese stop both engines over the Bronx. You have three and a half minutes and a river.<br>
A brutally hard flight game about one flight, with the real radio, for iPhone, Android and any browser.
</p>
<p align="center"><b><a href="https://au12.github.io/Unable/">Play it now</a></b> · <a href="docs/apps.md">The apps</a> · <a href="docs/install.md">Host it yourself</a> · <a href="docs/flying.md">How to fly it</a> · <a href="docs/story.md">The story</a></p>

![Over upper Manhattan, gliding, with the George Washington Bridge ahead](docs/screenshots/desktop-bridge.jpg)

## What it is

Land an airliner on the Hudson, softer and slower than it was really done: **under 120 knots and under 250 feet a minute.** The first try takes a minute. Getting it right takes a good deal longer, and you will know every time what you did wrong.

- **One landing you can get better at.** Two marks show where the airplane should be going, the numbers turn green when they pass, and your worst number is your score. Again is one tap. [How to fly it](docs/flying.md)
- **Eight challenges.** Skim the river, clear the bridge as close as you dare, land with no instruments at all, or fly today's landing, new every day. Bronze, silver and gold. [The challenges](docs/flying.md#the-challenges)
- **The whole flight.** Take off from LaGuardia, follow the captain's real route, meet the geese, and glide it over the George Washington Bridge.
- **The real recording.** Every word on the radio is the FAA's own tape of that afternoon, and each transmission waits for its moment in *your* flight. Nothing that was said after the splash is ever heard before yours. [How the radio works](docs/radio.md)
- **The real place.** New York as it stood that winter, from the aerial photographs and the city's own 3D model, with an inch of snow and the sun low down the river. [New York, January 2009](docs/new-york.md)
- **The real airplane.** An A320 without engines, set to the numbers in the accident report and checked against its flight recorder. [The airplane](docs/airplane.md)
- **A picture to send.** Every landing makes one, with your numbers on it.
- **Small and private.** 13 MB, no account, no ads, nothing sent anywhere. It plays without a network. [Speed](docs/performance.md)

| | |
|---|---|
| ![The first screen: three cards for where to start: takeoff, bird strike or landing](docs/screenshots/mobile-home.jpg) | ![Seventy feet over the river: the circle between the marks](docs/screenshots/mobile-marks.jpg) |
| ![The geese, half a second away](docs/screenshots/mobile-birds.jpg) | ![After the birds, turning for the river](docs/screenshots/mobile-turn.jpg) |
| ![Sliding down the river past midtown](docs/screenshots/mobile-splash.jpg) | ![The results: four numbers beside the real landing](docs/screenshots/mobile-results.jpg) |
| ![The eight challenges and their medals](docs/screenshots/mobile-challenges.jpg) | ![Flying it from outside](docs/screenshots/mobile-chase.jpg) |
| ![People on the wings and the ferries arriving](docs/screenshots/mobile-afloat.jpg) | ![The settings](docs/screenshots/mobile-settings.jpg) |

## Why it exists

In March 2009 the makers of X-Plane sold a 99-cent iPhone app of this flight. It was brutal and wonderful. It was withdrawn, by one of its developers' account over the airline's logo and the captain's name, and no copy is known to survive. Unable began in its memory and became a game of its own. It uses none of that app's code, pictures or sound. [The flight, and the app from 2009](docs/story.md)

## Get it

**Right now, in a browser:** [au12.github.io/Unable](https://au12.github.io/Unable/). On a phone, add it to the home screen for the full picture.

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

Tap **Fly**, and the way you hold the phone at that moment is the middle. Tilt it like a stick: pull it toward you to climb. On a computer, the mouse or the arrow keys are the stick, and game controllers work.

The game explains itself one line at a time, and lights up the lever it means. It starts you at the **bird strike**. Practice the **landing** alone if that goes badly, and fly it from **takeoff** once it goes well. [Everything else](docs/flying.md)

## What it doesn't do

- Nobody has flown it on a real phone yet, and no A320 pilot has checked it. The numbers behind it are in [The airplane](docs/airplane.md).
- One airplane, one river, one afternoon. There is no free flight.
- The cracks in the windshield are from the app of 2009. The real glass held.
- What the crew said to each other was never released as sound, so it appears as words on the screen.

## More

[Flying it](docs/flying.md) · [The radio](docs/radio.md) · [The airplane](docs/airplane.md) · [New York](docs/new-york.md) · [The story](docs/story.md) · [Apps](docs/apps.md) · [Web install](docs/install.md) · [When something is wrong](docs/troubleshooting.md) · [Speed](docs/performance.md) · [Working on it](docs/development.md) · [Sources and credits](docs/sources.md) · [Changelog](CHANGELOG.md) · [Roadmap](ROADMAP.md)

## Credits and license

The code is under the [MIT license](LICENSE). The city's building shapes include data from Overture Maps and OpenStreetMap contributors and are under the ODbL. Everything else and everybody else is on [Sources, credits and licenses](docs/sources.md).

This game has nothing to do with anyone who was on flight 1549, the airline, Airbus or Laminar Research.
