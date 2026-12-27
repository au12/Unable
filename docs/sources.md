# Sources, credits and licenses

Unable's own code is under the [MIT license](../LICENSE). It also contains things other people made or measured. This page says what they are, where they came from and what their terms ask for.

## The flight

| What | Where from | Terms |
|---|---|---|
| Speeds, heights, angles, times, the route, the words said in the cockpit | [NTSB AAR-10/03](https://www.ntsb.gov/investigations/AccidentReports/Reports/AAR1003.pdf), the accident report, with its recorder data and transcript | US government work, public domain |
| The radio (`public/audio/radio.mp3`) | [FAA recordings of January 15, 2009](https://www.faa.gov/data_research/accident_incident/2009-01-15): New York TRACON's LaGuardia departure position and LaGuardia tower | US government recordings, released by the FAA |
| Weather | LaGuardia's own observations in the report, and NOAA's daily records for that date (an inch of new snow in Central Park, 1.3 at LaGuardia) | US government work, public domain |

The recording is cut into 60 transmissions. No word is changed, sped up or put into anybody's mouth. Only the silences between them differ from the tape. See [How the radio works](radio.md).

## New York

Built once by the scripts in [`tools/world`](../tools/world) and stored in `public/world`.

| What | Where from | Terms |
|---|---|---|
| Aerial photographs, New York side | NYS Orthos Online, 2008 | New York State, free to use with credit |
| Aerial photographs, New Jersey side | New Jersey Office of GIS, Natural Color 2007 | State of New Jersey, free to use with credit |
| Aerial photographs, the edges | USGS, The National Map | US government work, public domain |
| Terrain | USGS 3D Elevation Program | US government work, public domain |
| Buildings, New York City | NYC 3D Building Model and Building Footprints, less anything that was not standing in January 2009 | NYC Open Data |
| Buildings, New Jersey | [Overture Maps Foundation](https://overturemaps.org), with data © OpenStreetMap contributors and others | [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) |
| Trees | Placed by [`tools/world/trees.py`](../tools/world/trees.py) from the park outlines in the data above and dark spots in the photographs | |
| Piers, shorelines | NYC hydrography, US Census TIGER 2009 | Public |

**`public/world/world.bin` holds building shapes derived from Overture Maps data and is available under the Open Database License (ODbL) 1.0**, not the MIT license. The scripts that make it are in this repository.

The George Washington Bridge, the airplane, the ferries, the geese, LaGuardia's runways and everything drawn on the glass were modeled for this game.

## Sound

- The voices that read heights aloud and warn of a stall were made with [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M), an open speech model (Apache 2.0). They are nobody's voice.
- Wind, engines, birds and water are computed while you fly. There are no other recordings.

## Built with

No engine and no libraries in the game itself. To build and test it: [TypeScript](https://www.typescriptlang.org) (Apache 2.0), [esbuild](https://esbuild.github.io) (MIT), [Playwright](https://playwright.dev) (Apache 2.0), [XcodeGen](https://github.com/yonaskolb/XcodeGen) (MIT). The Android app uses AndroidX (Apache 2.0).

## Thanks

To Laminar Research for the app this one remembers. To the people of flight 1549, its crew, its controller, and the ferry crews of the Hudson.
