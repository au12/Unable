# How the radio works

The tape is real and the flight is yours, so the two never quite agree. This page says how they are kept together, what was changed, and what never is.

## The recording

The FAA released its recordings of that afternoon. Two are used: New York TRACON's LaGuardia departure position, where Patrick Harten worked flight 1549, and LaGuardia tower. They are cut into 60 transmissions, each with the time it was made to within about a tenth of a second.

- **No word is changed, left out of a sentence, sped up or slowed down.** The hum below the voices is filtered out and every cut is brought to the same loudness.
- **Only the silences are different.** That is the one thing that bends.
- [`tools/radio.py`](../tools/radio.py) makes the game's sound file from the FAA's two files, with every cut point in it.

## Two clocks

From the birds on, the game runs a second clock: the recorder's. It starts at the real moment of the strike and has to reach the real moment of the splash exactly when *your* airplane gets there. So the game keeps working out how long you have left and lets the recorder's clock run a little faster or slower. A transmission is due when that clock reaches the time it was really made.

How long you have left comes from your height, your speed and your drag, not from how fast the ground is coming up. A dive right after the birds is no hurry: height turned into speed comes back.

- **From the birds to "We may end up in the Hudson"** the clock runs in real time on all but the shortest flights.
- **From there to "We're gonna be in the Hudson"** it still does, unless your glide is going to be more than a tenth longer or shorter than theirs. On the real route every call up to this one comes within a tenth of a second or two of when it was made, counted from the birds.
- **After it** the difference is taken from the silences that are left, so that the tape and you arrive together. On the real route that is less than a second at "radar contact is lost", and about three at "you still on?".

The tests fly it and hold it to that.

## Nothing is ever heard too soon

A clock is not enough. Some lines are about something, and they wait for it.

| What is said | Waits for |
|---|---|
| "Hit birds. We lost thrust in both engines." | the birds. They arrive in the middle of another pilot's call, on the same word as they did. |
| "Over the George Washington Bridge" | you, at the bridge |
| "We're gonna be in the Hudson" | you, over the river and heading along it. If you get there much sooner than they did, it is said before you touch, whatever else has to go. |
| "Radar contact is lost" | you, low enough to be lost |
| "Off your right side is Teterboro" | New Jersey being on your right |
| Everything that was said after the splash | your splash |

The last one is the strictest. The recorder's clock stops just short of the splash until the airplane has touched the river, however long you hold it off. The controllers did not know yet, and neither does the tape.

A line that would no longer be true is left out, and with it whatever only makes sense after it. Once you point at LaGuardia, nobody says "Unable" to it.

## When there isn't time for everything

Come down early and the real conversation does not fit. Then it goes in this order: other airplanes first, then the offers of runways, one whole exchange at a time. "Hit birds", "We may end up in the Hudson" and "We're gonna be in the Hudson" stay. A conversation that has begun is finished, unless it stops being true, and nobody is cut off except by the end of the flight.

Stay up longer than they did, and the controller or other airplanes fill what would be a long silence.

## If it goes wrong

Hit the city, the bridge, or the river too hard, and the radio breaks off. The screen is black. After three seconds comes a call that is on the real tape too: "Cactus 1529, uh, you still on?" If he has asked that already, you hear what his position told somebody three minutes after the splash, not knowing: "You know about the Cactus?" "Uh, I guess it was a double bird strike and he lost all thrust, so..."

## Words from the cockpit

What the crew said to each other was recorded as well. That recording was never released, only the NTSB's transcript of it. So a dozen lines of it appear as words on the screen, in italics and marked as what they are, and never as a voice.

They follow the same rule: only while they are true. The radio comes first, so a line waits for a silence long enough to read it in. "This is the captain. Brace for impact" was said over the radio's chatter, and comes about ten seconds later here than it did.

One word everybody knows is missing: "Mayday". The captain said it three times. The controller was transmitting at that moment, telling him to turn left, so it never reached the controller's tape.

## What else you hear

The first chimes and ground warnings come where the recorder has them. The voice that reads heights aloud is computer speech made for this game, high up it stays quiet while somebody is talking, and near the water it lowers its voice. Wind, engines, birds and water are computed as you fly, and step back whenever the radio speaks.

Radio, sounds and the heights have their own settings.

## For the curious

The scheduler is [`src/story/radio.ts`](../src/story/radio.ts), 400 lines without any sound in them, and the time you have left is worked out in [`src/story/arrival.ts`](../src/story/arrival.ts). [`tests/radio.test.ts`](../tests/radio.test.ts) flies it through real, fast, slow and foolish flights. `node tools/listen.mjs flight.wav` writes down what a whole flight sounds like.
