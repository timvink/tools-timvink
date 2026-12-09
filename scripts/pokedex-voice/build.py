#!/usr/bin/env python3
"""
Record every name and phrase Adams Pokédex speaks into small MP3s in site/adams-pokedex/voice/.

English (every name and the game's phrases) comes from Kokoro-82M on a GPU machine reached
over SSH (tts.py); names are said as written in pronunciations.json. Dutch comes from the
macOS voice Xander. See README.md.

    build.py --host HOST                record what is missing
    build.py --host HOST 25 en-yes      record these clips again
    build.py --host HOST --force        record everything again
    build.py --host HOST --check        score every English clip by ear (check.py)

Each English clip is recorded in a few takes and check.py's scores keep the best one.

After recording clips again, bump VOICE_VERSION in index.html so installed apps fetch them.
Needs ssh/scp to HOST (with uv and ffmpeg there), and macOS `say` and ffmpeg here.
"""

import argparse
import json
import re
import shlex
import statistics
import subprocess
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).parent
APP = HERE.parent.parent / "site" / "adams-pokedex"
OUT = APP / "voice"
NAMES = json.loads((HERE / "pronunciations.json").read_text())  # id: [name, phonemes]

SPEED = 0.9  # a little slower than normal, for a four-year-old learning the names
LOUDNESS = -17  # dB mean volume of every clip, so names and phrases sound equally loud
CEILING = -1  # dB peak
# Kokoro sometimes starts a lone word with a stray sound ("uh-Liepard"), so like in a studio every
# name is recorded in a few takes, (ending, speed, style), and check.py's scores pick the best one.
# Style 30 says it the way Kokoro says a longer sentence: fewer stray sounds, a bit less clear.
TAKES = [(".", SPEED, None), ("!", SPEED, None), (".", SPEED - .05, None), (".", SPEED, 30)]
MORE_TAKES = [(".", SPEED + .05, 20), ("!", SPEED - .05, 30), (".", SPEED, 45), ("?", SPEED, 30), ("!", SPEED + .05, None),
              (".", 1, 30)]
EXTRA = re.compile(r"^(a|an|the|is|it's|it|and|i|oh|so|this|uh|ah|um)\b[ ,]", re.I)

# English phrases: (text, phonemes); the phonemes fix where the stress goes
ENGLISH = {
    "en-where-is": ("Where is", "wˈɛɹ ɪz"),
    "en-yes": ("Yes! Good job!", "jˈɛs! ɡˈʊd ʤˈɑb!"),
    "en-no": ("No, not good!", "nˈO, nˌɑt ɡˈʊd!"),
    "en-this-is": ("This is", "ðˈɪs ɪz"),
    "en-not": ("not", "nˈɑt"),
    "en-super": ("Super job, Adam!", "sˈupəɹ ʤˈɑb, ˈædəm!"),
}
TYPES = {  # type: Dutch name
    "normal": "Normaal", "fire": "Vuur", "water": "Water", "grass": "Gras", "electric": "Elektrisch",
    "ice": "IJs", "fighting": "Vechten", "poison": "Gif", "ground": "Grond", "flying": "Vliegend",
    "psychic": "Psychisch", "bug": "Insect", "rock": "Steen", "ghost": "Geest", "dragon": "Draak",
    "dark": "Duister", "steel": "Staal", "fairy": "Fee",
}
DUTCH = {"nl-hoi-adam": "Hoi Adam!", "nl-vriendje": "Vriendje!", **{f"nl-type-{t}": n for t, n in TYPES.items()}}

# Trim silence at both ends (not inside, so "Yes! Good job!" keeps its pause), then fade
# in 5 ms and out 20 ms so no clip can start or stop on a click.
TRIM = ("silenceremove=start_periods=1:start_threshold=-50dB,areverse,"
        "silenceremove=start_periods=1:start_threshold=-50dB,afade=t=in:d=0.02,areverse,afade=t=in:d=0.005")


def run(*cmd, **kw):
    return subprocess.run(cmd, check=True, text=True, capture_output=True, **kw).stdout.strip()


def volume(path):
    """(mean, max) volume in dB."""
    err = subprocess.run(["ffmpeg", "-hide_banner", "-i", str(path), "-af", "volumedetect", "-f", "null", "-"],
                         capture_output=True, text=True, check=True).stderr
    get = lambda what: float(err.split(f"{what}_volume: ")[1].split(" dB")[0])
    return get("mean"), get("max")


def finish(key, source, tmp):
    """Raw recording -> trimmed, faded, level-matched MP3, replacing the old clip only if it is sound."""
    trimmed, part, out = Path(tmp) / f"{key}.trim.wav", OUT / f".{key}.part.mp3", OUT / f"{key}.mp3"
    run("ffmpeg", "-v", "error", "-y", "-i", str(source), "-af", TRIM, "-ac", "1", "-ar", "24000", str(trimmed))
    mean, peak = volume(trimmed)
    gain = min(LOUDNESS - mean, CEILING - peak)
    run("ffmpeg", "-v", "error", "-y", "-i", str(trimmed), "-af", f"volume={gain:.2f}dB",
        "-c:a", "libmp3lame", "-b:a", "48k", str(part))
    seconds = run("ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(part))
    if float(seconds or 0) < 0.1:
        part.unlink()
        raise RuntimeError(f"{key}: recording came out empty")
    part.replace(out)
    return key


def dutch(key, tmp):
    aiff = Path(tmp) / f"{key}.aiff"
    run("say", "-v", "Xander", "-r", "175", "-o", str(aiff), DUTCH[key])
    return finish(key, aiff, tmp)


def remote(host, scripts, files, command):
    """Copy GPU scripts and files to a fresh folder on host and run command there; returns the folder."""
    work = run("ssh", host, "mktemp -d")
    run("scp", "-q", *(str(HERE / f) for s in scripts for f in (s, f"{s}.lock")), *map(str, files), f"{host}:{work}/")
    subprocess.run(["ssh", host, f"cd {shlex.quote(work)} && {{ {command}; }} 2> log.txt || {{ tail -5 log.txt; exit 1; }}"], check=True)
    return work


def fetch(host, work, paths, dest):
    """Copy paths (relative to host:work) into dest, then remove work."""
    if not paths:
        return run("ssh", host, f"rm -rf {shlex.quote(work)}")
    with subprocess.Popen(["ssh", host, f"tar -C {shlex.quote(work)} -cf - {' '.join(map(shlex.quote, paths))} && rm -rf {shlex.quote(work)}"],
                          stdout=subprocess.PIPE) as tar:
        subprocess.run(["tar", "-xf", "-", "-C", str(dest)], stdin=tar.stdout, check=True)
    if tar.returncode:
        raise RuntimeError(f"copying takes from {host} failed")


def english_targets():
    return {**{i: ph for i, (_, ph) in NAMES.items()}, **{k: ph for k, (_, ph) in ENGLISH.items()}}


def plain(text):
    return "".join(c for c in text.lower() if c.isalnum())


def score(key, r):
    """Lower is better: how far the sounds are from the target, penalties for a stray sound before
    the first one and for Whisper hearing a word before the name (it also does that on its own,
    "A Greninja", so it weighs less), and a bonus when Whisper writes the name exactly."""
    said = NAMES[key][0] if key in NAMES else ENGLISH[key][0]
    return (r["per"] + .6 * r["stray_start"] + .4 * (key in NAMES and EXTRA.match(r["text"]) is not None)
            - .3 * (plain(r["text"]) == plain(said)))


def summary(report):
    """Print how the clips scored, worst first, and save the whole report."""
    path = Path(tempfile.gettempdir()) / "pokedex-voice-report.json"
    path.write_text(json.dumps(report, ensure_ascii=False, indent=1))
    names = [r for k, r in report.items() if k in NAMES]
    stray = [k for k, r in report.items() if r["stray_start"]]
    if names:
        print(f"names: mean phoneme error {statistics.mean(r['per'] for r in names):.3f} (0 = exactly as written)")
    print(f"a stray sound before {len(stray)} clips: {' '.join(stray)}")
    print("worst: clip | score | should say | heard | Whisper understood")
    for k, r in sorted(report.items(), key=lambda kr: -score(*kr))[:30]:
        print(f"  {k:>12} {NAMES.get(k, [k])[0]:<14} {score(k, r):5.2f} | {r['target']} | {r['heard']} | {r['text']!r}")
    print(f"full report: {path}")


def flawed(r):
    return r["stray_start"] or EXTRA.match(r["text"]) or r["per"] > .6


def takes(host, takes_of, tmp, first=0):
    """Record and score takes on host: takes_of maps a clip to its (ending, speed, style) takes.
    Returns the folder on host and the scores by take ("<clip>~<n>", numbered from first)."""
    targets = english_targets()
    jobs = [{"key": f"{k}~{n}", "phonemes": targets[k] + end, "speed": speed, "style": style}
            for k, variants in takes_of.items() for n, (end, speed, style) in enumerate(variants, first)]
    (Path(tmp) / "jobs.json").write_text(json.dumps(jobs, ensure_ascii=False))
    (Path(tmp) / "targets.json").write_text(json.dumps({j["key"]: targets[j["key"].split("~")[0]] for j in jobs}, ensure_ascii=False))
    work = remote(host, ["tts.py", "check.py"], [Path(tmp) / "jobs.json", Path(tmp) / "targets.json"],
                  "uv run --quiet --script tts.py jobs.json takes && uv run --quiet --script check.py targets.json takes > report.json")
    return work, json.loads(run("ssh", host, f"cat {shlex.quote(work)}/report.json"))


def record(host, keys):
    english = [k for k in keys if k in NAMES or k in ENGLISH]
    with tempfile.TemporaryDirectory() as tmp, ThreadPoolExecutor(8) as pool:
        done = list(pool.map(lambda k: dutch(k, tmp), [k for k in keys if k in DUTCH]))
        if not english:
            return done
        if not host:
            raise SystemExit("English clips are recorded on a GPU machine: pass --host")
        work, report = takes(host, {k: TAKES if k in NAMES else [("", 1, None)] for k in english}, tmp)
        where = dict.fromkeys(report, work)
        best = lambda k: min((t for t in report if t.split("~")[0] == k), key=lambda t: score(k, report[t]))
        retry = [k for k in english if k in NAMES and flawed(report[best(k)])]
        if retry:  # a second round, with more varied takes, for names none of the first takes got right
            work2, report2 = takes(host, {k: MORE_TAKES for k in retry}, tmp, first=len(TAKES))
            report |= report2
            where |= dict.fromkeys(report2, work2)
        chosen = {k: best(k) for k in english}
        for folder in set(where.values()):
            fetch(host, folder, [f"takes/{t}.wav" for t in chosen.values() if where[t] == folder], tmp)
        done += pool.map(lambda k: finish(k, Path(tmp) / "takes" / f"{chosen[k]}.wav", tmp), english)
    print(f"{len(retry)} names needed a second round")
    summary({k: report[t] for k, t in chosen.items()})
    return done


def check(host):
    """Score every English clip as it is now."""
    targets = english_targets()
    with tempfile.TemporaryDirectory() as tmp:
        (Path(tmp) / "targets.json").write_text(json.dumps(targets, ensure_ascii=False))
        run("tar", "--no-xattrs", "-cf", str(Path(tmp) / "clips.tar"), "-C", str(OUT), *(f"{k}.mp3" for k in targets))
        work = remote(host, ["check.py"], [Path(tmp) / "targets.json", Path(tmp) / "clips.tar"],
                      "mkdir clips && tar -xf clips.tar -C clips && uv run --quiet --script check.py targets.json clips > report.json")
        report = json.loads(run("ssh", host, f"cat {shlex.quote(work)}/report.json && rm -rf {shlex.quote(work)}"))
    summary(report)


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("keys", nargs="*", help="clips to record again, e.g. 25 en-yes nl-hoi-adam")
    ap.add_argument("--host", help="GPU machine for the English clips, as ssh knows it")
    ap.add_argument("--force", action="store_true", help="record every clip again")
    ap.add_argument("--check", action="store_true", help="score every English clip instead of recording")
    a = ap.parse_args()
    if a.check:
        return check(a.host)
    every = [*NAMES, *ENGLISH, *DUTCH]
    a.keys = list(dict.fromkeys(a.keys))
    unknown = set(a.keys) - set(every)
    if unknown:
        raise SystemExit(f"unknown clips: {' '.join(sorted(unknown))}")
    OUT.mkdir(exist_ok=True)
    keys = a.keys or [k for k in every if a.force or not (OUT / f"{k}.mp3").exists()]
    done = record(a.host, keys)
    stale = [p.name for p in OUT.glob("*.mp3") if p.stem not in every]
    print(f"recorded {len(done)}, {len(every)} clips in {OUT}")
    if stale:
        print("not used any more:", " ".join(sorted(stale)))


if __name__ == "__main__":
    main()
