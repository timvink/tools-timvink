# Adams Pokédex voice

Every sound Adams Pokédex says is a recorded clip in `site/adams-pokedex/voice/`:

- **Every Pokémon name and the English game phrases** ("Where is", "Yes! Good job!") use
  [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M), voice `af_heart`, under the Apache-2.0 licence.
- **The few Dutch phrases** ("Hoi Adam!", the type names) use the macOS voice Xander.

Clips work better than the browser's own speech:

- On a Mac, the browser's speech ends with a painful click.
- Text-to-speech guesses at invented names; a clip says each name as written in `pronunciations.json`.

## Files

| File | Runs on | What it does |
|---|---|---|
| `build.py` | Mac | Records the clips. Each name is recorded in four takes, and the take `check.py` scores best is kept. It then trims silence, adds short fades, evens out loudness and saves small MP3s. It runs the two scripts below on the GPU machine over SSH. |
| `tts.py` | GPU machine | Speaks phonemes with Kokoro. |
| `check.py` | GPU machine | Checks each clip with a phoneme recogniser and Whisper, so not every clip needs a listen. |
| `pronunciations.json` | | How to say every name, by national dex number, in Kokoro's phoneme symbols (below). |

`tts.py` and `check.py` are uv scripts. Their `.lock` files pin every package, and the scripts pin the
model revisions. `tts.py` also checks the Kokoro weights against a SHA-256 hash.

## Requirements

- **GPU machine:**
  - Linux with an NVIDIA GPU; 8 GB is plenty.
  - `uv` and `ffmpeg`.
  - Reachable with `ssh` and `scp` under a host name from your SSH config.
  - On the first run it downloads about 3.5 GB of models.
- **Mac:**
  - Python 3, `ffmpeg` with libmp3lame, and `say`.

## Use

```sh
python3 scripts/pokedex-voice/build.py --host gpu-box            # record missing clips
python3 scripts/pokedex-voice/build.py --host gpu-box 25 130     # record Pikachu and Gyarados again
python3 scripts/pokedex-voice/build.py --host gpu-box --force    # record everything again
python3 scripts/pokedex-voice/build.py --host gpu-box --check    # score every English clip
```

After recording clips again, bump `VOICE_VERSION` in `site/adams-pokedex/index.html`, so installed apps
fetch the new clips.

### Fixing a name

1. Edit the name's entry in `pronunciations.json`.
2. Run `build.py --host gpu-box <number>`.
3. Listen to the new clip.

The entries started from the official respellings on
[Serebii](https://www.serebii.net/pokemon/pronunciation/gen1pokemon.shtml), such as `GARE-uh-dos`. Two
independent passes converted them, and the passes were checked against each other, against the syllable
count and against where the stress falls.

`--check` and every recording run list the clips whose sounds are furthest from their entry. A high score
can also mean the recogniser simply misheard an invented word, so listen before changing anything.

Said on its own, a word sometimes gets a short stray sound in front, such as "uh-Liepard", most often
before l, v or s. The check flags these, and the four takes avoid most of them.

### Phoneme symbols

The symbols are misaki's, for US English. Kokoro silently skips any symbol it does not know, so `tts.py`
refuses those.

| Kind | Symbols |
|---|---|
| Consonants | `b d f h j k l m n p s t v w z ɡ ŋ ɹ ʃ ʒ ð θ ʤ ʧ` (`j` is the "y" in "yes"; `ɡ` is U+0261) |
| Vowels | `i` fleece · `ɪ` kit · `ɛ` dress · `æ` trap · `ɑ` father · `ɔ` thought (`ɔɹ` "or") · `ʊ` foot · `u` goose · `ʌ` strut · `ə` schwa · `ɜɹ` nurse |
| Diphthongs | `A` face · `I` price · `O` goat · `W` mouth · `Y` choice |
| Stress | `ˈ` primary, `ˌ` secondary; each goes straight before the stressed vowel |

Examples:

| Name | Phonemes |
|---|---|
| Pikachu | `pˈikəʧˌu` |
| Gyarados | `ɡˈɛɹədˌOs` |
| Mr. Mime | `mˈɪstəɹ mˈIm` |
