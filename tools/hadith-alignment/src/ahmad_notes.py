"""Pair Musnad Ahmad hadiths with their own takhrij footnotes on Shamela pages.

A page holds several hadiths ("23899 - حدثنا ..."), each carrying markers "(1)",
"(2)" for footnotes listed below as "1. ...". A footnote that begins "1. =" is
the continuation of the previous page's last note. Hadiths are keyed by the
edition's own number (Shu'ayb al-Arna'ut, al-Risala), which these rows use.
"""
import re
from pathlib import Path

import pyarrow.parquet as pq

DIG = '0-9'
HADITH = re.compile(r'(?:^|(?<=[\s.»"\)]))(\d{1,5})\s*-\s*(?=[ء-يً-ْ(])')
MARKER = re.compile(r'\((\d{1,2})\)')
NOTE = re.compile(r'^\s*(?:\((\d{1,2})\)|(\d{1,2})\s*\.)\s*(=\s*)?(.*)$')  # "1. text" or "(1) text"
MAX_VOLUME = 45  # volumes after 45 are indexes, as in the original build


def volume(page):
    try:
        return int(str(page['volume_number']).split()[0])
    except (TypeError, ValueError):
        return 0


def page_notes(page, carry):
    """Return {marker: text} for a page; continuation text is appended to `carry` (the previous page's open note)."""
    notes, last = {}, None
    for line in (page['foot_note'] or '').split('\n'):
        text = line.strip()
        if not text or text == 'None':
            continue
        match = NOTE.match(text)
        if match and match.group(3) and last is None:
            if carry is not None:
                carry.append(match.group(4).strip())
            continue
        if match:
            last = int(match.group(1) or match.group(2))
            notes[last] = [match.group(4).strip()]
        elif last is not None:
            notes[last].append(text)
        elif carry is not None:
            carry.append(text)
    return notes


def collect(parquet: Path):
    """Return {hadith_number: {'note', 'volume', 'page', 'serial', 'start'}} in reading order."""
    pages = [p for p in pq.read_table(parquet).to_pylist() if 0 < volume(p) <= MAX_VOLUME]
    pages.sort(key=lambda p: int(p['serial_number']))
    result, current, previous_open = {}, None, None
    last_number = 0
    for page in pages:
        notes = page_notes(page, previous_open)
        text = page['text'] or ''
        starts = []
        for match in HADITH.finditer(text):
            number = int(match.group(1))
            if last_number < number <= last_number + 60:  # numbers run upward; skips references like (1370)
                starts.append((match.start(), number))
                last_number = number
        cut = [0] + [s for s, _ in starts] + [len(text)]
        pieces = [(cut[0], cut[1], current)] + [(cut[i + 1], cut[i + 2], number) for i, (_, number) in enumerate(starts)]
        for begin, end, number in pieces:
            if number is None:
                continue
            entry = result.setdefault(number, {'notes': [], 'volume': page['volume_number'], 'page': page['page_number'], 'serial': page['serial_number'], 'head': text[begin:begin + 400]})
            for marker in MARKER.findall(text[begin:end]):
                note = notes.get(int(marker))
                if note is not None and note not in entry['notes']:
                    entry['notes'].append(note)
        if starts:
            current = starts[-1][1]
        # the last note on this page stays open for an "=" continuation on the next page
        previous_open = notes[max(notes)] if notes else None
    for entry in result.values():
        entry['note'] = '\n'.join(' '.join(part) for part in entry['notes'])
        del entry['notes']
    return result
