#!/usr/bin/env python3
"""
Record every name and phrase that Adams Pokédex speaks into small MP3s in
site/adams-pokedex/voice/, using the macOS voices Samantha (English) and Xander (Dutch).

The app plays these through Web Audio with short fades, not through the browser's
speech engine: on macOS that engine ends every utterance with a 5 ms full-scale burst,
a painful click. Existing files are kept, so a new generation only adds its names;
pass --force to record everything again, and then bump VOICE_VERSION in index.html so
installed apps fetch the new clips. Needs macOS `say` and ffmpeg with libmp3lame.
"""

import json
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

APP = Path(__file__).parent.parent / "site" / "adams-pokedex"
OUT = APP / "voice"

# (voice, words per minute, gain in dB): Xander comes out about 1.5 dB softer than Samantha
ENGLISH = ("Samantha", 150, 0)
DUTCH = ("Xander", 175, 1.5)

# Names the English voice trips over, spelled the way they should sound.
SPOKEN = {29: "Nidoran", 32: "Nidoran", 83: "Farfetched", 233: "Porygon 2", 250: "Ho Oh",
          474: "Porygon Z", 772: "Type Null", 865: "Sirfetched"}

TYPES = {  # type: (Dutch name, Dutch attack)
    "normal": ("Normaal", "Kopstoot"), "fire": ("Vuur", "Vuurstraal"), "water": ("Water", "Waterkanon"),
    "grass": ("Gras", "Bladerstorm"), "electric": ("Elektrisch", "Bliksemschicht"), "ice": ("IJs", "IJsstraal"),
    "fighting": ("Vechten", "Karateslag"), "poison": ("Gif", "Gifwolk"), "ground": ("Grond", "Aardbeving"),
    "flying": ("Vliegend", "Windvlaag"), "psychic": ("Psychisch", "Psychische golf"), "bug": ("Insect", "Insectenzwerm"),
    "rock": ("Steen", "Steenregen"), "ghost": ("Geest", "Schaduwbal"), "dragon": ("Draak", "Drakenadem"),
    "dark": ("Duister", "Duistere klauw"), "steel": ("Staal", "Stalen staart"), "fairy": ("Fee", "Feeënstof"),
}

PHRASES = {
    "en-where-is": (ENGLISH, "Where is"),
    "en-yes": (ENGLISH, "Yes! Good job!"),
    "en-no": (ENGLISH, "No, not good!"),
    "en-this-is": (ENGLISH, "This is"),
    "en-not": (ENGLISH, "not"),
    "en-super": (ENGLISH, "Super job, Adam!"),
    "nl-hoi-adam": (DUTCH, "Hoi Adam!"),
    "nl-vriendje": (DUTCH, "Vriendje!"),
    "nl-wordt": (DUTCH, "wordt"),
    "nl-size-0": (DUTCH, "is veel kleiner dan jij!"),
    "nl-size-1": (DUTCH, "is kleiner dan jij!"),
    "nl-size-2": (DUTCH, "is net zo groot als jij!"),
    "nl-size-3": (DUTCH, "is groter dan jij!"),
    "nl-size-4": (DUTCH, "is veel en veel groter dan jij!"),
    **{f"nl-type-{t}": (DUTCH, name) for t, (name, _) in TYPES.items()},
    **{f"nl-move-{t}": (DUTCH, move + "!") for t, (_, move) in TYPES.items()},
}

# Trim silence at both ends (not inside, so "Yes! Good job!" keeps its pause), then fade
# in 5 ms and out 20 ms so no clip can start or stop on a click.
TRIM = ("silenceremove=start_periods=1:start_threshold=-50dB,areverse,"
        "silenceremove=start_periods=1:start_threshold=-50dB,afade=t=in:d=0.02,areverse,afade=t=in:d=0.005")


def record(job):
    key, ((voice, rate, gain), text), tmp = job
    out = OUT / f"{key}.mp3"
    aiff, part = Path(tmp) / f"{key}.aiff", OUT / f".{key}.part.mp3"
    subprocess.run(["say", "-v", voice, "-r", str(rate), "-o", aiff, text], check=True)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", aiff, "-af", f"{TRIM},volume={gain}dB",
                    "-ac", "1", "-ar", "24000", "-c:a", "libmp3lame", "-b:a", "40k", part], check=True)
    # only a clip that decodes to real audio replaces the old one, so an interrupted run can't leave a broken file
    seconds = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", part],
                             capture_output=True, text=True, check=True).stdout.strip()
    if float(seconds or 0) < 0.1:
        part.unlink()
        raise RuntimeError(f"{key}: recording came out empty")
    part.replace(out)
    return key


def main():
    data = (APP / "data.js").read_text()
    mons = json.loads(data[data.index("{"):data.rindex("}") + 1])["mons"]
    jobs = {**{str(i): (ENGLISH, SPOKEN.get(int(i), m[0].replace("♀", "").replace("♂", ""))) for i, m in mons.items()}, **PHRASES}
    OUT.mkdir(exist_ok=True)
    todo = {k: v for k, v in jobs.items() if "--force" in sys.argv or not (OUT / f"{k}.mp3").exists()}
    with tempfile.TemporaryDirectory() as tmp, ThreadPoolExecutor(8) as pool:
        done = list(pool.map(record, ((k, v, tmp) for k, v in todo.items())))
    stale = [p.name for p in OUT.glob("*.mp3") if p.stem not in jobs]
    print(f"recorded {len(done)}, kept {len(jobs) - len(done)}, {len(jobs)} clips in {OUT}")
    if stale:
        print("not used any more:", " ".join(sorted(stale)))


if __name__ == "__main__":
    main()
