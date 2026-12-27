"""Cuts the FAA's recordings into the transmissions the game plays: public/audio/radio.mp3 and src/story/calls-data.ts.

    python3 tools/radio.py N90_AWE1546_1-15-09_L116.mp3 LGA_LC.mp3

Both files are on https://www.faa.gov/data_research/accident_incident/2009-01-15 : New York TRACON's LaGuardia
departure position, and LaGuardia tower. Needs ffmpeg, numpy and scipy.

Nothing is done to the words. Each cut loses the hum below 180 Hz, is brought to the same loudness as the others,
and fades in and out over 12 ms so it doesn't click. The cut points were found with a speech recognizer, compared
with the FAA's and the NTSB's transcripts, and checked by ear against the energy of the tape. Seconds from the
start of each file.
"""
import json, os, subprocess, sys

import numpy as np
from scipy.signal import butter, resample_poly, sosfiltfilt

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
SR, OUT = 44100, 24000
# Clock times at which the two files start, found by matching the calls to the cockpit recorder's times.
START = {"n90": 15 * 3600 + 19 * 60 + 34.8, "lga": 15 * 3600 + 8 * 60 + 54.9}
THRUST = 15 * 3600 + 24 * 60 + 57  # the levers went forward: zero on the story's clock

CUTS = [
    # id, tape, start, end, who, caption
    ("clear", "lga", 958.95, 961.28, "LaGuardia Tower", "Cactus 1549, runway four, cleared for takeoff."),
    ("clear_rb", "lga", 961.95, 963.9, "Cactus 1549", "Cactus 1549, cleared for takeoff."),
    ("handoff", "lga", 1010.32, 1012.62, "LaGuardia Tower", "Cactus 1549, contact New York departure. Good day."),
    ("goodday", "lga", 1012.92, 1013.8, "Cactus 1549", "Good day."),
    ("checkin", "n90", 376.18, 379.69, "Cactus 1549", "Cactus 1549, seven hundred, climbing five thousand."),
    ("radar", "n90", 384.39, 388.35, "New York Departure", "Cactus 1549, New York departure, radar contact. Climb and maintain one five thousand."),
    ("radar_rb", "n90", 388.85, 391.89, "Cactus 1549", "Maintain one five thousand, Cactus 1549."),
    ("jl5000", "n90", 447.462, 451.407, "Jetlink 2760", "New York, Jetlink 2760 is five thousand, turning right to one five zero."),
    ("jl10k", "n90", 451.608, 454.592, "New York Departure", "Jetlink 2760, climb maintain one zero thousand."),
    ("jl10krb", "n90", 455.734, 457.756, "Jetlink 2760", "One zero thousand, Jetlink 2760."),
    ("turn270", "n90", 477.621, 480.57, "New York Departure", "Cactus 1549, turn left heading two seven zero."),
    ("mayday", "n90", 480.35, 486.9, "Cactus 1549", "This is, uh, Cactus 1539. Hit birds. We lost thrust in both engines. We're turning back towards LaGuardia."),
    ("return220", "n90", 487.22, 490.83, "New York Departure", "Okay, uh, you need to return to LaGuardia. Turn left heading of, uh, two two zero."),
    ("rb220", "n90", 491.17, 492.03, "Cactus 1549", "Two two zero."),
    ("stopdep", "n90", 493.89, 497.05, "New York Departure", "Tower, stop your departures. We got an emergency returning."),
    ("whoisit", "n90", 497.39, 498.065, "LaGuardia Tower", "Who is it?"),
    ("birdstrike", "n90", 498.025, 503.792, "New York Departure", "It's 1529. He, uh, bird strike. He lost all engines. He lost the thrust in the engines. He is returning immediately."),
    ("whicheng", "n90", 503.672, 506.31, "LaGuardia Tower", "Cactus 1529. Which engines?"),
    ("botheng", "n90", 506.094, 508.477, "New York Departure", "He lost thrust in both engines, he said."),
    ("gotit", "n90", 508.157, 508.96, "LaGuardia Tower", "Got it."),
    ("rwy13", "n90", 510.039, 515.22, "New York Departure", "Cactus 1529, if we can get it to you, do you want to try to land runway one three?"),
    ("unable1", "n90", 515.55, 517.63, "Cactus 1549", "We're unable. We may end up in the Hudson."),
    ("jl070", "n90", 521.3, 523.84, "New York Departure", "Jetlink 2760, turn left zero seven zero."),
    ("jl070rb", "n90", 524.08, 526.32, "Jetlink 2760", "Left turn zero seven zero, Jetlink 2760."),
    ("rwy31", "n90", 535.69, 539.31, "New York Departure", "All right, Cactus 1549, it's gonna be left traffic for runway three one."),
    ("unable2", "n90", 539.48, 540.06, "Cactus 1549", "Unable."),
    ("whatneed", "n90", 541.09, 542.63, "New York Departure", "Okay, what do you need to land?"),
    ("rwy4", "n90", 550.567, 554.932, "New York Departure", "Cactus 1549, runway four's available if you wanna make left traffic to runway four."),
    ("notsure", "n90", 554.54, 559.51, "Cactus 1549", "I'm not sure we can make any runway. Uh, what's over to our right? Anything in New Jersey? Maybe Teterboro?"),
    ("tebright", "n90", 559.86, 562.85, "New York Departure", "Okay, yeah, off your right side is Teterboro airport."),
    ("wannatry", "n90", 566.485, 567.747, "New York Departure", "Do you wanna try and go to Teterboro?"),
    ("yes", "n90", 567.727, 568.67, "Cactus 1549", "Yes."),
    ("tebcall", "n90", 569.35, 574.435, "New York Departure", "Teterboro, uh, Empire. Actually, LaGuardia departure. Got an emergency inbound."),
    ("goahead", "n90", 574.15, 575.18, "Teterboro Tower", "Okay, go ahead."),
    ("overgwb", "n90", 574.895, 578.89, "New York Departure", "Cactus 1529, over the George Washington Bridge, wants to go to the airport right now."),
    ("assist", "n90", 578.74, 581.263, "Teterboro Tower", "He wants to go to our airport, check. Does he need any assistance?"),
    ("rwy1q", "n90", 581.17, 584.767, "New York Departure", "Ah, yes. He, uh, he was a bird strike. Can I get him in for runway one?"),
    ("rwy1ok", "n90", 584.567, 585.62, "Teterboro Tower", "Runway one, that's good."),
    ("turn280", "n90", 585.848, 589.86, "New York Departure", "Cactus 1529, turn right two eight zero. You can land runway one at Teterboro."),
    ("cantdoit", "n90", 589.64, 590.68, "Cactus 1549", "We can't do it."),
    ("whichrwy", "n90", 591.02, 593.137, "New York Departure", "Okay, which runway would you like at Teterboro?"),
    ("hudson", "n90", 592.936, 594.21, "Cactus 1549", "We're gonna be in the Hudson."),
    ("sayagain", "n90", 597.89, 599.29, "New York Departure", "I'm sorry, say again, Cactus?"),
    ("jl1268", "n90", 606.69, 609.27, "New York Departure", "Jetlink 2760, contact New York, one two six point eight."),
    ("jl1268rb", "n90", 609.94, 612.14, "Jetlink 2760", "Twenty-six eight, Jetlink 2760."),
    ("radarlost", "n90", 615.71, 623.02, "New York Departure", "Cactus, uh... Cactus 1549, radar contact is lost. You also got Newark airport off your two o'clock in about seven miles."),
    ("eg210", "n90", 630.81, 633.37, "New York Departure", "Eagle Flight 4718, turn left heading two one zero."),
    ("ithink", "n90", 634.26, 638.42, "Eagle Flight 4718", "Two one zero, uh, 4718. I don't know, I think he said he was going in the Hudson."),
    ("stillon", "n90", 638.891, 641.22, "New York Departure", "Cactus 1529, uh, you still on?"),
    ("newark29", "n90", 647.25, 654.39, "New York Departure", "Cactus 1529, if you can, uh... you got, uh, runway, uh, two nine available at Newark. It'll be two o'clock and seven miles."),
    ("eg12k", "n90", 656.58, 659.28, "New York Departure", "Eagle Flight 4718, climb maintain one two thousand."),
    ("eg12krb", "n90", 659.48, 662.96, "Eagle Flight 4718", "Okay, one two thousand, and, uh, leaving five and two eighty heading."),
    ("egmissed", "n90", 666.483, 668.91, "New York Departure", "And Eagle Flight 4718, uh, I'm sorry, I missed that. Say again?"),
    ("eg280", "n90", 670.08, 672.85, "Eagle Flight 4718", "And, uh, we're up to twelve thousand, uh, two eighty on the heading."),
    ("eg220", "n90", 673.19, 676.01, "New York Departure", "Okay, thank you. Eagle Flight 4718, turn left two two zero."),
    ("eg220rb", "n90", 676.274, 677.57, "Eagle Flight 4718", "Two two zero, 4718."),
    ("tappan", "n90", 714.07, 716.34, "Unidentified pilot", "Was that Cactus up by the Tappan Zee?"),
    ("gwbafter", "n90", 717.15, 721.44, "New York Departure", "Uh, yeah, it was a Cactus. He was just north of the, uh, George Washington Bridge when they had the bird strike."),
    ("uknow", "n90", 849.262, 850.624, "New York Departure", "You know about the Cactus?"),
    ("double", "n90", 851.047, 854.374, "New York Departure", "Uh, I guess it was a double bird strike and he lost all thrust, so..."),
]


def load(path):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-ac", "1", "-ar", str(SR), "-f", "s16le", "-"], stdout=subprocess.PIPE, check=True).stdout
    return np.frombuffer(raw, np.int16).astype(np.float32) / 32768


def clean(x):
    x = sosfiltfilt(butter(3, 180, "highpass", fs=SR, output="sos"), x).astype(np.float32)
    f = int(0.012 * SR)
    x[:f] *= np.linspace(0, 1, f)
    x[-f:] *= np.linspace(1, 0, f)
    level = np.sqrt(np.convolve(x * x, np.ones(882) / 882, "same"))
    speech = level[level > level.max() * 0.12]
    x *= 0.125 / np.sqrt((speech**2).mean())
    x = np.tanh(x * 1.05) / 1.05  # rounds off the odd peak
    return resample_poly(x, 80, 147).astype(np.float32)


def main():
    tapes = dict(n90=load(sys.argv[1]), lga=load(sys.argv[2]))
    rows, parts, at = [], [], 0
    gap = np.zeros(int(0.14 * OUT), np.float32)
    for id_, tape, a, b, who, caption in CUTS:
        y = clean(tapes[tape][int(a * SR) : int(b * SR)].copy())
        rows.append([id_, who, caption, round(at / OUT, 4), round(len(y) / OUT, 4), round(START[tape] + a - THRUST, 2)])
        parts += [y, gap]
        at += len(y) + len(gap)
    pcm = (np.clip(np.concatenate(parts), -1, 1) * 32767).astype(np.int16).tobytes()
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "s16le", "-ar", str(OUT), "-ac", "1", "-i", "-", "-b:a", "56k", os.path.join(ROOT, "public/audio/radio.mp3")], input=pcm, check=True)
    path = os.path.join(ROOT, "src/story/calls-data.ts")
    text = open(path).read()
    head = text[: text.index("= [") + 4]
    body = "".join(f"  [{', '.join(json.dumps(v, ensure_ascii=False) for v in r)}],\n" for r in rows)
    open(path, "w").write(head + body + "];\n")
    print(len(rows), "transmissions,", round(at / OUT, 1), "seconds")


main()
