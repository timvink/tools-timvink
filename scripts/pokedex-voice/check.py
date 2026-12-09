# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["transformers", "torch", "huggingface-hub", "numpy"]
# [tool.uv]
# exclude-newer = "24 hours"
# ///
"""
Listen to recorded clips, since nobody can listen to a thousand. Runs on the GPU machine.

    uv run check.py targets.json clips/ > report.json

targets.json maps a clip key to the phonemes it should say (misaki symbols, as in
pronunciations.json). For each clips/<key>.mp3 or .wav the report holds the phonemes a phoneme
recogniser heard, their error rate against the target (coarse: it forgives vowel shades a
recogniser can't tell apart), whether a stray sound comes before the first one, and what Whisper
understood, which catches silence and garbage.
"""

import json
import subprocess
import sys
from pathlib import Path

import numpy as np
import torch
from huggingface_hub import snapshot_download
from transformers import Wav2Vec2ForCTC, pipeline

PHONE_REPO, PHONE_REVISION = "facebook/wav2vec2-lv-60-espeak-cv-ft", "ae45363bf3413b374fecd9dc8bc1df0e24c3b7f4"
WHISPER_REPO, WHISPER_REVISION = "openai/whisper-large-v3-turbo", "41f01f3fe87f28c78e2fbf8b568835947dd65ed9"
UNITS = ("eɪ", "aɪ", "oʊ", "aʊ", "ɔɪ", "dʒ", "tʃ")
CLASS = {"ʌ": "ə", "ɐ": "ə", "ɜ": "ə", "ɒ": "ɑ", "ɔ": "ɑ", "a": "ɑ", "ɪ": "i", "ɨ": "i", "ʊ": "u",
         "æ": "ɛ", "e": "ɛ", "g": "ɡ", "r": "ɹ", "ɫ": "l", "ɾ": "t"}


def units(ipa):
    """IPA string -> coarse phone list."""
    for a, b in {"ɚ": "əɹ", "ɝ": "ɜɹ", "ᵻ": "ɪ", "ᵊ": "ə", "ʔ": ""}.items():
        ipa = ipa.replace(a, b)
    ipa = "".join(c for c in ipa if c not in "ˈˌː .,!?-")
    out, i = [], 0
    while i < len(ipa):
        unit = next((u for u in UNITS if ipa.startswith(u, i)), ipa[i])
        out.append(CLASS.get(unit, unit))
        i += len(unit)
    return out


def from_misaki(ph):
    for a, b in {"A": "eɪ", "I": "aɪ", "O": "oʊ", "W": "aʊ", "Y": "ɔɪ", "ʤ": "dʒ", "ʧ": "tʃ"}.items():
        ph = ph.replace(a, b)
    return units(ph)


def load(path):
    """16 kHz mono float samples, trimmed like the finished clips (so a raw take scores as it will
    sound), then 0.3 s of silence around: both models miss a first sound without it."""
    trim = "silenceremove=start_periods=1:start_threshold=-50dB,areverse,silenceremove=start_periods=1:start_threshold=-50dB,areverse"
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(path), "-ac", "1", "-ar", "16000", "-af",
                          f"{trim},adelay=300,apad=pad_dur=0.3", "-f", "f32le", "-"], check=True, capture_output=True).stdout
    return np.frombuffer(raw, np.float32).copy()


def distance(a, b):
    row = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        prev, row[0] = row[0], i
        for j, y in enumerate(b, 1):
            prev, row[j] = row[j], min(row[j] + 1, row[j - 1] + 1, prev + (x != y))
    return row[-1]


def main():
    targets, clips = json.loads(Path(sys.argv[1]).read_text()), Path(sys.argv[2])
    device = "cuda" if torch.cuda.is_available() else "cpu"
    dtype = torch.float16 if device == "cuda" else torch.float32
    audio = {}
    for key in targets:
        path = next((p for p in (clips / f"{key}.mp3", clips / f"{key}.wav") if p.exists()), None)
        audio[key] = load(path) if path else None
    report = {k: {"missing": True} for k, a in audio.items() if a is None}
    audio = {k: a for k, a in audio.items() if a is not None}

    # one model at a time, so this fits on a small GPU next to other work
    root = Path(snapshot_download(PHONE_REPO, revision=PHONE_REVISION, allow_patterns=["*.json", "pytorch_model.bin"]))
    vocab = {i: t for t, i in json.loads((root / "vocab.json").read_text()).items()}
    phones = Wav2Vec2ForCTC.from_pretrained(root, dtype=dtype).to(device).eval()
    for key, a in audio.items():
        with torch.inference_mode():
            ids = phones(torch.from_numpy(a)[None].to(device, dtype)).logits.argmax(-1)[0].tolist()
        heard = [vocab[i] for k, i in enumerate(ids) if (k == 0 or i != ids[k - 1]) and not vocab[i].startswith("<")]
        want, got = from_misaki(targets[key]), units("".join(heard))
        report[key] = {"target": targets[key], "heard": " ".join(heard), "per": round(distance(got, want) / max(len(want), 1), 3),
                       "stray_start": got[:1] != want[:1] and got[1:2] == want[:1],  # e.g. "a-Liepard"
                       "seconds": round(len(a) / 16000 - 0.6, 2)}
    del phones
    torch.cuda.empty_cache()

    whisper = pipeline("automatic-speech-recognition", model=snapshot_download(WHISPER_REPO, revision=WHISPER_REVISION),
                       device=device, dtype=dtype)
    for key, a in audio.items():
        report[key]["text"] = whisper(a.copy(), generate_kwargs={"language": "en", "task": "transcribe"})["text"].strip()
    json.dump(report, sys.stdout, ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
