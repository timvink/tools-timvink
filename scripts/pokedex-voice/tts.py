# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = [
#   "kokoro==0.9.4", "misaki[en]==0.9.4", "soundfile==0.13.1", "huggingface-hub",
#   # misaki would otherwise download this spaCy model at run time, unpinned
#   "en-core-web-sm @ https://github.com/explosion/spacy-models/releases/download/en_core_web_sm-3.8.0/en_core_web_sm-3.8.0-py3-none-any.whl",
# ]
# [tool.uv]
# exclude-newer = "24 hours"
# ///
"""
Record clips with Kokoro-82M. Runs on the GPU machine (see README.md); build.py drives it.

    uv run tts.py jobs.json out/

jobs.json is a list of {"key", "text" | "phonemes", "speed", "style"}. Phonemes use misaki's
symbols (pronunciations.json). Kokoro picks the voice's style by input length; "style" overrides
that (a lone word said in the style of a longer sentence gets fewer stray sounds in front).
Writes out/<key>.wav (24 kHz) and out/phonemes.json with what was said.
"""

import hashlib
import json
import sys
from pathlib import Path

import soundfile as sf
import torch
from huggingface_hub import snapshot_download
from kokoro import KModel, KPipeline

REPO = "hexgrad/Kokoro-82M"
REVISION = "f3ff3571791e39611d31c381e3a41a3af07b4987"
VOICE = "af_heart"
SHA256 = {
    "kokoro-v1_0.pth": "496dba118d1a58f5f3db2efc88dbdc216e0483fc89fe6e47ee1f2c53f18ad1e4",
    f"voices/{VOICE}.pt": "0ab5709b8ffab19bfd849cd11d98f75b60af7733253ad0d67b12382a102cb4ff",
}


def weights():
    root = Path(snapshot_download(REPO, revision=REVISION, allow_patterns=["config.json", *SHA256]))
    for name, digest in SHA256.items():
        actual = hashlib.sha256((root / name).read_bytes()).hexdigest()
        if actual != digest:
            sys.exit(f"{name}: sha256 {actual}, expected {digest}")
    return root


def main():
    jobs, out = json.loads(Path(sys.argv[1]).read_text()), Path(sys.argv[2])
    out.mkdir(parents=True, exist_ok=True)
    root = weights()
    device = "cuda" if torch.cuda.is_available() else "cpu"
    model = KModel(repo_id=REPO, config=str(root / "config.json"), model=str(root / "kokoro-v1_0.pth")).to(device).eval()
    pipeline = KPipeline(lang_code="a", repo_id=REPO, model=model)
    voice = str(root / "voices" / f"{VOICE}.pt")
    pack = pipeline.load_voice(voice).to(device)
    known = set(model.vocab)
    said = {}
    for job in jobs:
        speed = job.get("speed", 1)
        if "phonemes" in job:
            ph = job["phonemes"]
            unknown = set(ph) - known - {" "}
            if unknown:  # the model would silently skip these
                sys.exit(f"{job['key']}: symbols not in the model's vocabulary: {''.join(sorted(unknown))}")
            if job.get("style") is not None:
                with torch.inference_mode():
                    audio = model(ph, pack[job["style"]], speed).cpu().numpy()
                sf.write(out / f"{job['key']}.wav", audio, 24000, subtype="FLOAT")
                said[job["key"]] = ph
                continue
            results = list(pipeline.generate_from_tokens(ph, voice=voice, speed=speed))
        else:
            results = list(pipeline(job["text"], voice=voice, speed=speed))
        audio = torch.cat([r.audio for r in results]).numpy()
        sf.write(out / f"{job['key']}.wav", audio, 24000, subtype="FLOAT")
        said[job["key"]] = " ".join(r.phonemes for r in results)
    (out / "phonemes.json").write_text(json.dumps(said, ensure_ascii=False, indent=1))
    print(f"recorded {len(jobs)} clips on {device}")


if __name__ == "__main__":
    main()
