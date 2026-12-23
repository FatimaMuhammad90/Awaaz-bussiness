"""Per-language evaluation. Run inside the ai container:
    python eval/evaluate.py eval/manifest.csv
manifest.csv columns: file,lang,reference,expected_intents   (intents separated by |)
"""
import csv
import json
import os
import sys
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from app import speech_to_text, to_english, understand_text  # noqa: E402


def edit_distance(a, b):
    row = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        prev, row[0] = row[0], i
        for j, y in enumerate(b, 1):
            prev, row[j] = row[j], min(row[j] + 1, row[j - 1] + 1, prev + (x != y))
    return row[-1]


def main(manifest):
    with urllib.request.urlopen(os.getenv("CATALOGUE_FILE", "file:///app/eval/catalogue.json")) as f:
        catalogue = json.load(f)
    base = os.path.dirname(os.path.abspath(manifest))
    stats, rows = {}, []
    for r in csv.DictReader(open(manifest, encoding="utf-8")):
        with open(os.path.join(base, r["file"]), "rb") as f:
            text, clear = speech_to_text(f.read(), r["lang"])
        english = to_english(text) if clear else ""
        out = understand_text(english, catalogue, []) if english else {"actions": []}
        got = "|".join(a["intent"] for a in out["actions"])
        ref = r["reference"]
        s = stats.setdefault(r["lang"], dict(n=0, cer=0, wer=0, chars=0, words=0, ok=0))
        s["n"] += 1
        s["cer"] += edit_distance(ref, text)
        s["chars"] += len(ref)
        s["wer"] += edit_distance(ref.split(), text.split())
        s["words"] += len(ref.split())
        s["ok"] += got == r["expected_intents"]
        rows.append({**r, "transcript": text, "english": english, "got_intents": got})
    with open(os.path.join(base, "results.csv"), "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=rows[0].keys())
        w.writeheader()
        w.writerows(rows)
    print("| Language | Samples | CER | WER | Intent accuracy |\n|---|---|---|---|---|")
    for lang, s in stats.items():
        print(f"| {lang} | {s['n']} | {s['cer'] / max(s['chars'], 1):.1%} | {s['wer'] / max(s['words'], 1):.1%} | {s['ok'] / s['n']:.0%} |")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "eval/manifest.csv")
