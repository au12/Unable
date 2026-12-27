# New York, January 2009

The city is not a drawing. It is built from surveys and photographs taken within about a year and a half of the flight.

- **The ground** is 196 aerial photographs in tiles, the finest along the route and coarser toward the edges, over a surface with real heights. The pictures were taken in the winters of 2007 and 2008, without leaves.
- **The buildings** are the city's own 3D model for New York and measured footprints with heights for New Jersey. Anything finished after that winter was taken out, so the World Trade Center site is still a construction site and the towers on 57th Street are not there yet. 8 Spruce Street stands half way up, as it did.
- **The snow.** An inch fell on Central Park that day, and a little more at LaGuardia. Roofs and parks are white with the grass showing through, streets are not.
- **The light.** The sun stood twelve degrees up in the southwest, almost straight down the river. Long shadows from every building and hill are baked into the ground.
- **The trees** are bare, and there are 45,000 of them, in the parks and along the river.
- **The river** has the wind of that afternoon on it, eight to ten knots from the northwest, and the ferries cross where they do.
- **The George Washington Bridge** is modeled to its real size and stands where it stands. It can be hit. There is room to fly under it, too.

The whole of it, 1.9 million triangles of buildings and 930 square miles of ground, is 12 MB to download.

## How it fits on a phone

- `world.bin` holds shapes as small whole numbers: a building corner takes about 30 bits, not the 96 a program would normally use. A background thread unfolds it in a fraction of a second.
- `tiles.bin` holds the photographs as WebP, a tenth of the size a graphics chip can use. The same background threads turn them into the chip's own compressed format (BC1 or ETC2) with a 7 KB WebAssembly program, so the pictures take 34 MB of graphics memory instead of 270.
- Some chips accept a picture and show black. So once the ground is there, the game looks at every piece of it, in every size, and sends again what is missing. That takes a few thousandths of a second.
- Buildings are sorted by size in each block. Far away only the big ones are drawn, so a view of the whole city costs no more than a street.
- Windows are not in the data. They are worked out for each pixel while the building is close enough to see them.

## What is wrong with it

- Buildings have the right shape, place and height, but not their real faces. Brick, stone and glass are chosen by age, size and use.
- The trees stand where a park is and the photograph is dark. That is likely, not surveyed.
- Sills, cornices, water tanks and the high thin cloud are made up. The weather report has only the lower one.
- There is no traffic on the streets and no other airplane in the sky, although you hear several.
- New Jersey is coarser than New York. The data for that year is.
