#!/usr/bin/env python3
"""KEY-688: every OCR set-up, on Arabic and English pages, measured the same way (run with the PDF engine Python).

  run      runs each scenario on each page as its own process and samples the whole process tree every 100 ms:
           wall time, CPU time, average and peak cores in use, peak memory. Two rounds, so consistency shows.
  score    accuracy of round 1 (same measures as scripts/ocr-benchmark), plus round-to-round sameness,
           then writes .baglib-data/ocr-scenarios/report.md and report.json.

Arabic pages: the 9 hand-checked real scans in .baglib-data/ocr-gt. English pages: 9 pages of the user's English
PDFs rendered and made scan-like by build_english.py, in .baglib-data/ocr-gt-en. Nothing here is committed data.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
import tempfile
import time
import unicodedata
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import psutil

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts" / "ocr-benchmark"))
import benchmark as bm  # noqa: E402

DATA = ROOT / ".baglib-data"
OUT = DATA / "ocr-scenarios"
ENGINE = DATA / "pdf-engine"
TESSERACT = ENGINE / "tesseract" / "tesseract.exe"
TESSDATA = ENGINE / "ocr-best"
PYTHON = ENGINE / "venv" / "Scripts" / "python.exe"
WARAQA_PY = DATA / "waraqa" / "venv" / "Scripts" / "python.exe"
WARAQA_CLI = DATA / "waraqa" / "venv" / "Scripts" / "waraqa.exe"
HELPER = Path(__file__).with_name("waraqa_page.py")
COMPACT_LAYOUT = DATA / "waraqa" / "compact" / "layout-fp16w.onnx"  # made by scripts/waraqa-fp16-weights.py
PLUGIN = Path(__file__).with_name("waraqa_ocrmypdf.py")
PDFTOTEXT = next((ENGINE / "poppler").rglob("pdftotext.exe"))
GHOSTSCRIPT = next((ENGINE / "ghostscript").rglob("gswin64c.exe")).parent
CORES = psutil.cpu_count(logical=True)
# The reader without any line finder treats a whole page as one line: it fails and takes minutes, so it gets only
# these pages, enough to show what happens.
ALONE_PAGES = {"tafsir_p5", "muhaddith_p30", "lyrics_p60", "newsci_p20"}
TIMEOUT = 300

SETS = {
    "ar": DATA / "ocr-gt",
    "en": DATA / "ocr-gt-en",
}


def env(extra: dict | None = None) -> dict:
    base = {**os.environ, "PYTHONUTF8": "1", "PYTHONIOENCODING": "utf-8", "HF_HUB_OFFLINE": "1",
            "TESSDATA_PREFIX": str(TESSDATA),
            "PATH": f"{TESSERACT.parent};{GHOSTSCRIPT};{os.environ['PATH']}"}
    return {**base, **(extra or {})}


def scenarios() -> dict:
    """name -> (builder(image, lang, work) -> (command, env, result-reader), description)."""
    def full(version, layout=None):
        def build(image, lang, work):
            command = [str(WARAQA_CLI), "--page", "--version", version, "--page-separator", "", str(image), "-o", str(work)]
            if layout:
                command[1:1] = ["--layout-model", str(layout)]
            return command, env(), lambda _out: {"text": (work / "book.txt").read_text(encoding="utf-8")}
        return build

    def helper(mode, version):
        def build(image, lang, work):
            command = [str(WARAQA_PY), str(HELPER), "--image", str(image), "--mode", mode, "--version", version, "--lang", lang,
                       "--tesseract", str(TESSERACT), "--tessdata", str(TESSDATA)]
            return command, env(), lambda out: json.loads(out.decode("utf-8"))
        return build

    def ocrmypdf_pdf(plugin_version):
        def build(image, lang, work):
            pdf, side = work / "out.pdf", work / "side.txt"
            command = [str(PYTHON), "-m", "ocrmypdf", "-q", "--image-dpi", "300", "--output-type", "pdf", "--optimize", "0",
                       "--sidecar", str(side), "-l", "ara" if lang == "ar" else "eng"]
            extra = {}
            if plugin_version:
                command += ["--plugin", str(PLUGIN)]
                extra = {"WARAQA_PYTHON": str(WARAQA_PY), "WARAQA_VERSION": plugin_version, "WARAQA_LANG": lang,
                         "WARAQA_TESSERACT": str(TESSERACT), "WARAQA_TESSDATA": str(TESSDATA)}
            command += [str(image), str(pdf)]

            def read(_out):
                pdf_text = subprocess.run([str(PDFTOTEXT), "-enc", "UTF-8", str(pdf), "-"], capture_output=True).stdout.decode("utf-8", "replace")
                return {"text": side.read_text(encoding="utf-8"), "pdfText": pdf_text, "pdfBytes": pdf.stat().st_size}
            return command, env(extra), read
        return build

    def tesseract(psm):
        def build(image, lang, work):
            command = [str(TESSERACT), str(image), "stdout", "-l", "ara" if lang == "ar" else "eng", "--psm", str(psm)]
            return command, env(), lambda out: {"text": out.decode("utf-8", "replace")}
        return build

    def baglib(image, lang, work):
        command = [str(PYTHON), str(ROOT / "assets" / "ocr" / "ocrmypdf_worker.py"), "--image", str(image), "--language", lang,
                   "--dpi", "300", "--engine-root", str(ENGINE), "--layout", "lines"]
        return command, env(), lambda out: {"text": json.loads(out.decode("utf-8"))["text"]}

    def baglib_waraqa(image, lang, work):
        command = [str(PYTHON), str(ROOT / "assets" / "ocr" / "waraqa_worker.py"), "--image", str(image), "--language", "auto",
                   "--dpi", "300", "--engine-root", str(ENGINE)]
        return command, env(), lambda out: {"text": json.loads(out.decode("utf-8"))["text"]}

    table = {
        "1 full Waraqa (v1)": (full("v1"), "the whole Waraqa book pipeline, 24 MB reader"),
        "1 full Waraqa (int8)": (full("v1-int8"), "the whole Waraqa book pipeline, 14 MB reader"),
        "1 full Waraqa (int8, compact layout)": (full("v1-int8", COMPACT_LAYOUT), "as above, with the layout model's weights stored as float16 (86 MB instead of 172 MB)"),
        "2 reader alone (v1)": (helper("alone", "v1"), "the 24 MB reader with no line finder"),
        "2 reader alone (int8)": (helper("alone", "v1-int8"), "the 14 MB reader with no line finder"),
        "3 reader + own line finder (v1)": (helper("ownlines", "v1"), "24 MB reader + Waraqa's 5 MB line finder"),
        "3 reader + own line finder (int8)": (helper("ownlines", "v1-int8"), "14 MB reader + Waraqa's 5 MB line finder"),
        "4 reader + Tesseract lines (v1)": (helper("tesslines", "v1"), "Tesseract finds lines, 24 MB reader reads"),
        "4 reader + Tesseract lines (int8)": (helper("tesslines", "v1-int8"), "Tesseract finds lines, 14 MB reader reads"),
        "5 OCRmyPDF + reader (v1)": (ocrmypdf_pdf("v1"), "OCRmyPDF with the 24 MB reader instead of Tesseract, searchable PDF"),
        "5 OCRmyPDF + reader (int8)": (ocrmypdf_pdf("v1-int8"), "OCRmyPDF with the 14 MB reader instead of Tesseract, searchable PDF"),
        "B OCRmyPDF + Tesseract": (ocrmypdf_pdf(None), "stock OCRmyPDF with Tesseract, searchable PDF"),
        "W BagLib with Waraqa (auto language)": (baglib_waraqa, "BagLib's new OCR worker: Waraqa for Arabic, Tesseract for English, language detected"),
        "B BagLib OCR today": (baglib, "BagLib's current OCR worker (OCRmyPDF + Tesseract, cleaned up)"),
        "B Tesseract psm3": (tesseract(3), "Tesseract alone, automatic layout"),
        "B Tesseract psm6": (tesseract(6), "Tesseract alone, one text block"),
    }
    return table


def pages() -> list:
    result = []
    for lang, folder in SETS.items():
        for entry in json.loads((folder / "manifest.json").read_text(encoding="utf-8")):
            result.append({**entry, "lang": lang, "image": folder / "pages" / f"{entry['id']}.png", "truth": folder / f"{entry['id']}.txt"})
    return result


def measured(command: list, environment: dict) -> tuple[bytes, dict]:
    """Run a command and sample its whole process tree: CPU, cores in use, memory."""
    started = time.perf_counter()
    process = psutil.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.PIPE, env=environment)
    cpu_seen: dict[int, float] = {}
    peak_rss = 0
    peak_cores = 0.0
    last_cpu, last_time = 0.0, started
    import threading
    chunks: list[bytes] = []
    errors: list[bytes] = []
    readers = [threading.Thread(target=lambda: chunks.append(process.stdout.read())), threading.Thread(target=lambda: errors.append(process.stderr.read()))]
    for reader in readers:
        reader.start()
    timed_out = False
    while process.poll() is None:
        try:
            tree = [process] + process.children(recursive=True)
        except psutil.Error:
            tree = []
        rss = 0
        for proc in tree:
            try:
                times = proc.cpu_times()
                cpu_seen[proc.pid] = times.user + times.system
                rss += proc.memory_info().rss
            except psutil.Error:
                pass
        peak_rss = max(peak_rss, rss)
        now = time.perf_counter()
        total_cpu = sum(cpu_seen.values())
        if now - last_time >= 0.25:
            peak_cores = max(peak_cores, (total_cpu - last_cpu) / (now - last_time))
            last_cpu, last_time = total_cpu, now
        if now - started > TIMEOUT:
            timed_out = True
            for proc in tree[::-1]:
                try:
                    proc.kill()
                except psutil.Error:
                    pass
            break
        time.sleep(0.1)
    process.wait()
    for reader in readers:
        reader.join()
    wall = time.perf_counter() - started
    cpu = sum(cpu_seen.values())
    stats = {"seconds": round(wall, 2), "cpuSeconds": round(cpu, 2), "avgCores": round(cpu / wall, 2) if wall else 0,
             "peakCores": round(max(peak_cores, cpu / wall if wall else 0), 2), "peakMemMB": round(peak_rss / 2**20),
             "exit": process.returncode, "timedOut": timed_out}
    if process.returncode and not timed_out:
        stats["stderr"] = (errors[0] if errors else b"")[-600:].decode("utf-8", "replace")
    return (chunks[0] if chunks else b""), stats


def run(rounds: int, only: str | None, skip: list | None = None, first: int = 1) -> None:
    table = scenarios()
    for round_number in range(first, rounds + 1):
        for name, (build, _description) in table.items():
            if only and only not in name:
                continue
            if skip and any(name.startswith(prefix) for prefix in skip):
                continue
            target = OUT / f"round{round_number}" / safe(name)
            target.mkdir(parents=True, exist_ok=True)
            for page in pages():
                if name.startswith("2 ") and page["id"] not in ALONE_PAGES:
                    continue
                if (target / f"{page['id']}.json").exists():
                    continue
                with tempfile.TemporaryDirectory() as work:
                    command, environment, reader = build(page["image"], page["lang"], Path(work))
                    out, stats = measured(command, environment)
                    result = {}
                    if stats["exit"] == 0 and not stats["timedOut"]:
                        try:
                            result = reader(out)
                        except Exception as error:  # noqa: BLE001
                            stats["readError"] = str(error)[:300]
                (target / f"{page['id']}.txt").write_text(result.get("text", ""), encoding="utf-8")
                if "pdfText" in result:
                    (target / f"{page['id']}.pdf.txt").write_text(result["pdfText"], encoding="utf-8")
                for key in ("loadSeconds", "readSeconds", "pdfBytes"):
                    if key in result:
                        stats[key] = result[key]
                (target / f"{page['id']}.json").write_text(json.dumps(stats), encoding="utf-8")
                print(f"r{round_number} {name} {page['id']} {stats['seconds']}s cores~{stats['avgCores']} peak {stats['peakCores']} mem {stats['peakMemMB']}MB"
                      + (" TIMEOUT" if stats["timedOut"] else "") + (f" EXIT {stats['exit']}" if stats["exit"] else ""), flush=True)


def safe(name: str) -> str:
    return re.sub(r"[^A-Za-z0-9]+", "-", name).strip("-")


# English scoring mirrors the Arabic one: letters and digits only, lower case, single spaces.
def en_letters(text: str) -> str:
    text = unicodedata.normalize("NFKC", text).lower().replace("-\n", "")
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9\s]", " ", text)).strip()


def en_recall(truth: str, read: str) -> float:
    expected, found = Counter(en_letters(truth).split()), Counter(en_letters(read).split())
    return sum((expected & found).values()) / max(1, sum(expected.values()))


def score_one(job: tuple) -> dict:
    name, page_id, lang, vocalized, truth, read, pdf_read = job
    row = {"scenario": name, "page": page_id, "lang": lang}
    if lang == "ar":
        row["cer"] = bm.rate(bm.letters(truth), bm.letters(read))
        row["wer"] = bm.rate(bm.letters(truth).split(), bm.letters(read).split())
        row["wordsRead"] = bm.word_recall(truth, read)
        row["orderErr"] = bm.reading_order_error(truth, read)
        row["marksCer"] = bm.rate(bm.with_marks(truth), bm.with_marks(read)) if vocalized else None
        if pdf_read is not None:
            row["pdfWordsRead"] = bm.word_recall(truth, pdf_read)
    else:
        t, r = en_letters(truth), en_letters(read)
        row["cer"] = bm.rate(t, r)
        row["wer"] = bm.rate(t.split(), r.split())
        row["wordsRead"] = en_recall(truth, read)
        lcs = bm.lcs_length(t.split(), r.split()) / max(1, len(t.split()))
        row["orderErr"] = max(0.0, row["wordsRead"] - lcs)
        row["marksCer"] = None
        if pdf_read is not None:
            row["pdfWordsRead"] = en_recall(truth, pdf_read)
    return row


def score() -> None:
    table = scenarios()
    page_list = pages()
    jobs, stats = [], {}
    for name in table:
        for page in page_list:
            first = OUT / "round1" / safe(name) / f"{page['id']}"
            if not first.with_suffix(".json").exists():
                continue
            pdf = Path(str(first) + ".pdf.txt")
            jobs.append((name, page["id"], page["lang"], page.get("vocalized", False),
                         page["truth"].read_text(encoding="utf-8"), first.with_suffix(".txt").read_text(encoding="utf-8"),
                         pdf.read_text(encoding="utf-8") if pdf.exists() else None))
            runs = []
            for round_number in (1, 2):
                path = OUT / f"round{round_number}" / safe(name) / f"{page['id']}"
                if path.with_suffix(".json").exists():
                    runs.append((json.loads(path.with_suffix(".json").read_text(encoding="utf-8")), path.with_suffix(".txt").read_text(encoding="utf-8")))
            stats[(name, page["id"])] = runs
    with ProcessPoolExecutor(max_workers=max(1, CORES - 2)) as pool:
        rows = list(pool.map(score_one, jobs, chunksize=2))
    for row in rows:
        runs = stats[(row["scenario"], row["page"])]
        row["runs"] = [r[0] for r in runs]
        row["sameText"] = len(runs) == 2 and runs[0][1] == runs[1][1]
    (OUT / "report.json").write_text(json.dumps(rows, ensure_ascii=False, indent=1), encoding="utf-8")
    write_report(rows, table)


def write_report(rows: list, table: dict) -> None:
    pct = lambda v: "-" if v is None else f"{v * 100:.1f}%"
    mean = lambda values: sum(values) / len(values) if values else None
    lines = ["# OCR scenarios (KEY-688)", "",
             f"Machine: {CORES} logical cores. Each page runs as its own process (cold start, models loaded each time).",
             "Accuracy is from round 1; 'same text' compares round 1 with round 2. Times are averages over both rounds.", ""]
    for lang, label in (("ar", "Arabic: 9 hand-checked real scans"), ("en", "English: 9 scan-like pages from real English PDFs")):
        lines += [f"## {label}", "",
                  "| Scenario | Pages | Wrong letters | Wrong words | Words read | Order err | Wrong w/ marks | Worst page | Same text | Sec/page | Spread | CPU cores avg | Peak cores | Peak MB | Load s | Words in PDF |",
                  "|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|"]
        for name in table:
            group = [r for r in rows if r["scenario"] == name and r["lang"] == lang]
            if not group:
                continue
            all_runs = [run for r in group for run in r["runs"] if run.get("exit") == 0 and not run.get("timedOut")]
            failed = sum(1 for r in group for run in r["runs"] if run.get("exit") or run.get("timedOut"))
            secs = [run["seconds"] for run in all_runs]
            spread = mean([abs(r["runs"][0]["seconds"] - r["runs"][1]["seconds"]) for r in group if len(r["runs"]) == 2])
            marks = [r["marksCer"] for r in group if r["marksCer"] is not None]
            loads = [run["loadSeconds"] for run in all_runs if "loadSeconds" in run]
            pdf_words = [r["pdfWordsRead"] for r in group if r.get("pdfWordsRead") is not None]
            lines.append("| " + " | ".join([
                name, f"{len(group)}" + (f" ({failed} failed)" if failed else ""),
                pct(mean([r["cer"] for r in group])), pct(mean([r["wer"] for r in group])), pct(mean([r["wordsRead"] for r in group])),
                pct(mean([r["orderErr"] for r in group])), pct(mean(marks)) if marks else "-", pct(max(r["cer"] for r in group)),
                f"{sum(r['sameText'] for r in group)}/{len(group)}",
                f"{mean(secs):.1f}" if secs else "-", f"±{spread:.1f}" if spread is not None else "-",
                f"{mean([run['avgCores'] for run in all_runs]):.1f}" if all_runs else "-",
                f"{max(run['peakCores'] for run in all_runs):.1f}" if all_runs else "-",
                f"{max(run['peakMemMB'] for run in all_runs)}" if all_runs else "-",
                f"{mean(loads):.1f}" if loads else "-", pct(mean(pdf_words)) if pdf_words else "-",
            ]) + " |")
        lines.append("")
    lines += ["## What each scenario is", ""] + [f"- **{name}**: {description}" for name, (_b, description) in table.items()]
    pdf_sizes = {}
    for r in rows:
        for run in r["runs"]:
            if "pdfBytes" in run:
                pdf_sizes.setdefault((r["scenario"], r["lang"]), []).append(run["pdfBytes"])
    if pdf_sizes:
        lines += ["", "## Searchable PDF size (one page, image kept as is, no optimisation)", ""]
        lines += [f"- {name} ({lang}): {mean(v) / 1024:.0f} KB" for (name, lang), v in sorted(pdf_sizes.items())]
    (OUT / "report.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print("\n".join(lines))


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("command", choices=["run", "score"])
    parser.add_argument("--rounds", type=int, default=2)
    parser.add_argument("--only")
    parser.add_argument("--skip", nargs="*", help="scenario number prefixes to leave out, e.g. 2 3")
    parser.add_argument("--first-round", type=int, default=1)
    args = parser.parse_args()
    if args.command == "run":
        run(args.rounds, args.only, [f'{n} ' for n in (args.skip or [])], args.first_round)
    else:
        score()


if __name__ == "__main__":
    main()
