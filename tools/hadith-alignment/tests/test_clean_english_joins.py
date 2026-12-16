import sqlite3
from pathlib import Path
import pytest

import clean_english_joins as cleaner
from clean_english_joins import WordStats, clean_database, clean_english_text


def _sample_stats() -> WordStats:
    """Synthetic corpus stats with realistic English & Islamic frequencies."""
    texts = [
        "The people of Paradise will enter Paradise and the people of the Fire will enter the Fire",
        "The Prophet said O the people of the Fire no death anymore but Eternity",
        "Narrated by Abu Bakr and Abu Hurayrah from Allah's Apostle and the Prophet's wife",
        "There will be a time when he was with the people of the house and I saw him",
        "He did not forgive another person without understanding what was within his household",
        "Therefore maybe he cannot enter into the hereafter upon that day",
        "AbdurRahman and AbdulMuttalib and AzZubair and rahmatAllahi",
    ] * 40
    # Add rare joined errors as they appear in the real corpus
    texts.extend([
        "Fire willenter O thepeople butEternity Allah'sApostle theProphet ofAllah andI AbuBakr",
        "willbe ofthe ofthepeople Prophet'swife",
    ])
    return WordStats.from_texts(texts)


def test_bukhari_6544_joins_are_split_cleanly():
    stats = _sample_stats()
    raw = (
        'The Prophet; said, "The people of Paradise will enter Paradise, '
        "and the people of the (Hell) Fire willenter the (Hell) Fire: "
        "then a call-maker will get up (and make an announcement) among them, "
        "'O thepeople of the (Hell) Fire! No death anymore ! "
        'And O people of Paradise! No death (anymore) butEternity."'
    )
    cleaned, changes = clean_english_text(raw, stats)
    assert "will enter the (Hell) Fire" in cleaned
    assert "O the people of the (Hell) Fire" in cleaned
    assert "but Eternity." in cleaned
    assert changes == [
        ("willenter", "will enter"),
        ("thepeople", "the people"),
        ("butEternity", "but Eternity"),
    ]


def test_possessive_and_camel_case_joins_and_protections():
    stats = _sample_stats()
    text = (
        "Allah'sApostle and theProphet'swife spoke ofAllah andI heard AbuBakr "
        "while AbdurRahman, AbdulMuttalib, AzZubair, and rahmatAllahi listened."
    )
    cleaned, _ = clean_english_text(text, stats)
    assert "Allah's Apostle" in cleaned
    assert "the Prophet's wife" in cleaned
    assert "of Allah" in cleaned
    assert "and I" in cleaned
    assert "Abu Bakr" in cleaned
    # Protected Arabic transliterations must stay intact
    assert "AbdurRahman" in cleaned
    assert "AbdulMuttalib" in cleaned
    assert "AzZubair" in cleaned
    assert "rahmatAllahi" in cleaned


def test_real_english_words_and_compounds_are_not_split():
    stats = _sample_stats()
    text = (
        "Another person cannot enter into the household without understanding "
        "what is within; therefore maybe he will forgive upon the hereafter."
    )
    cleaned, changes = clean_english_text(text, stats)
    assert cleaned == text
    assert changes == []


def test_recursive_lowercase_joins_and_arabic_preservation():
    stats = _sample_stats()
    text = "قَالَ رَسُولُ اللَّهِ ﷺ: There willbe many ofthepeople ofthe town."
    cleaned, _ = clean_english_text(text, stats)
    assert cleaned.startswith("قَالَ رَسُولُ اللَّهِ ﷺ: ")
    assert "will be" in cleaned
    assert "of the people" in cleaned
    assert "of the town." in cleaned


def test_clean_database_dry_run_apply_and_shipped_guard(tmp_path: Path, monkeypatch):
    db_path = tmp_path / "copy.sqlite"
    con = sqlite3.connect(db_path)
    con.execute(
        """
        CREATE TABLE hadiths (
            id INTEGER PRIMARY KEY,
            book_key TEXT,
            Hadith_number TEXT,
            English_Isnad TEXT,
            English_Matn TEXT,
            English_Hadith TEXT,
            Arabic_Matn TEXT
        )
        """
    )
    # Seed enough clean rows so corpus-derived bigrams are strong
    clean_matn = "The people of the Fire will enter the Fire and the Prophet said but Eternity"
    for i in range(1, 35):
        con.execute(
            "INSERT INTO hadiths VALUES (?, 'Bukhari', ?, 'Narrated by Abu Bakr:', ?, ?, 'متن عربي')",
            (i, str(i), clean_matn, f"Narrated by Abu Bakr: {clean_matn}"),
        )
    # Add 2 affected rows
    con.execute(
        "INSERT INTO hadiths VALUES (100, 'Bukhari', '6544', 'Narrated Ibn Umar:', "
        "'Fire willenter O thepeople butEternity', "
        "'Narrated Ibn Umar: Fire willenter O thepeople butEternity', 'أهل الجنة والنار')"
    )
    con.execute(
        "INSERT INTO hadiths VALUES (101, 'AbuDaud', '12', '', "
        "'theProphet spoke', 'theProphet spoke', 'حديث شريف')"
    )
    con.commit()
    con.close()

    # Dry run does not mutate DB
    dry = clean_database(db_path, apply=False)
    assert dry["affected_rows_before"] == 2
    assert dry["affected_rows_after"] == 0

    con = sqlite3.connect(db_path)
    assert "willenter" in con.execute("SELECT English_Matn FROM hadiths WHERE id = 100").fetchone()[0]
    con.close()

    # Apply mutates English columns only and writes samples markdown
    samples_md = tmp_path / "samples.md"
    applied = clean_database(db_path, apply=True, samples_out=samples_md, sample_count=10, seed=42)
    assert applied["affected_rows_before"] == 2
    assert applied["affected_rows_after"] == 0
    assert samples_md.exists()
    md_text = samples_md.read_text(encoding="utf-8")
    assert "Bukhari #6544" in md_text
    assert "`willenter` → `will enter`" in md_text

    con = sqlite3.connect(db_path)
    matn, hadith, arabic = con.execute(
        "SELECT English_Matn, English_Hadith, Arabic_Matn FROM hadiths WHERE id = 100"
    ).fetchone()
    con.close()
    assert matn == "Fire will enter O the people but Eternity"
    assert hadith == "Narrated Ibn Umar: Fire will enter O the people but Eternity"
    assert arabic == "أهل الجنة والنار"

    # Guardrail refuses to modify shipped DB path unless allow_in_place=True
    monkeypatch.setattr(cleaner, "DEFAULT_SHIPPED_DB", db_path)
    with pytest.raises(ValueError, match="Refusing to modify the shipped corpus"):
        clean_database(db_path, apply=True)
