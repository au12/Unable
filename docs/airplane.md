# The airplane

An A320 with no engines is a 75-ton glider, and this one is flown by the numbers in the accident report. The simulation has six degrees of freedom and runs 240 times a second. It is in [`src/sim`](../src/sim).

## Checked against the recorder

| | Report | Here |
|---|---|---|
| Angle of attack at 189 knots, no flaps | 7 to 9 degrees | 7.9 |
| Angle of attack at 125 knots, flaps 2 | 13 to 14 degrees | 13.3 |
| Time from the strike to the river, at the recorded speeds along the recorded route | 3 min 32 s | within a second or two |
| Lowest selectable speed, flaps 2 | 145 knots | 145 |
| Balloon when the flaps come out at 270 feet | peaks near 360 feet | 351 with a hand on the stick |
| Turning straight back to runway 13 | works in the simulator | works |
| Turning back after 35 seconds | failed, in its one try | works, if flown perfectly |

`npm test` holds the first four, so a change that breaks them does not get in.

Also modeled: takeoff and climb thrust, the left engine that kept grinding after the strike and was shut down for a restart, flaps and slats moving at their own speed, gear, speedbrake, ground effect, the wind that day, wheels and brakes, the hull, engines and wings meeting the water at twelve points, sliding, settling and floating.

## Two sets of controls

**Classic** is the default. The stick moves the control surfaces directly. The airplane trims itself for the speed it is at, and the TRIM lever moves that. You can stall it, and close to the water you will.

**The real airplane's computers** is what the crew had. They started the auxiliary power unit within seconds, so the flight computers stayed in their normal law. It cannot be stalled. Pull all the way and it settles at the angle that gives the most lift. But low and slow it gives back less than you ask for: the report found that a feature meant to damp a slow swing of the nose kept the airplane from flaring as much as the captain asked, though the wing still had some to give. Feeding the captain's recorded stick into this law gives close to his recorded touchdown.

It is the harder of the two. Scores are kept apart.

## The stick

Tilt goes through a filter that takes a trembling hand out and leaves the movement in: about 40 milliseconds behind at rest, under ten in a quick pull. Small tilts do little and large ones a lot, but less so than in 0.1.0, where the whole flare happened in the first tenth of the stick and nothing came of it. The elevator answers a movement a little more than a held stick, and more strongly the slower you fly, so that the last thirty feet feel like the first.

## The landing

Four numbers are taken at the first touch, and each is graded from 0 to 100. The lowest is your score.

| | 95 and up, PERFECT | 70 and up, GOOD | 40 and up, SAFE | The real landing |
|---|---|---|---|---|
| Speed | 118 knots or less | under 120 | up to 130 | 125 |
| Sink | 210 feet a minute or less | under 250 | up to 800 | 750 |
| Nose | 8 to 15.5 degrees up | 5 to 18.5 | 3 to 20.5 | 9.5 |
| Wings | within 1 degree of level | within 4 | within 6 | 0.4 |

The line between SAFE and GOOD on speed and sink is the pass mark of the app from 2009, and it has not moved. PERFECT is what the airplane was certified for. The real landing scores 42, SAFE, which is a fair description of a landing that tore the tail open and saved everybody.

With the wheels out the score stops at 39, HARD, however soft the touch. They dig in and throw her on her nose.

## What it does not do

- The engines cannot be restarted. They could not be on the day.
- Damage is not modeled. The hull does not break up on the screen; the score says what would have happened.
- There is no sideslip approach with real pedals, though Q and E move the rudder on a keyboard.
- The lift and drag are a fit to the report's figures and to published numbers for the type, not Airbus's own data. Nobody who flies one has checked it yet.
