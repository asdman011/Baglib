# KEY-470: the small real samples shown while a data part is not installed. Reads the installed profile on copies, writes
# src/renderer/data/feature-previews.json. Run: python -X utf8 -I - < scripts/feature-previews/build.py (from the repository).
import html, json, os, re, shutil, sqlite3, tempfile

A = os.path.join(os.environ['APPDATA'], 'baglib')
tmp = tempfile.mkdtemp()
try:
    for name in ('catalog.sqlite', 'catalog.sqlite-wal'):
        if os.path.exists(os.path.join(A, 'quran', name)):
            shutil.copy(os.path.join(A, 'quran', name), tmp)
    catalog = sqlite3.connect(os.path.join(tmp, 'catalog.sqlite'))
    packs = dict((resource, pack) for pack, resource in catalog.execute('SELECT id, resource_id FROM packs'))
    catalog.close()
    opened = []

    def pack(resource):
        copy = os.path.join(tmp, packs[resource] + '.sqlite')
        shutil.copy(os.path.join(A, 'quran', 'packs', packs[resource], '0.sqlite'), copy)
        connection = sqlite3.connect(copy)
        opened.append(connection)
        return connection

    def known(value):
        return '' if value in (None, 'nan', 'NA') else value

    def plain(text):
        text = re.sub(r'\[\[.*?\]\]', '', text or '', flags=re.S)
        text = re.sub(r'<(?:/p|/h\d|br\s*/?)>', '\n', text)
        return re.sub(r'\n{3,}', '\n\n', html.unescape(re.sub(r'<[^>]+>', '', text))).strip()

    script, translation, words = pack('quran-script/312'), pack('translation/193'), pack('translation/92')
    letters, whole = pack('transliteration/71'), pack('transliteration/en-transliteration-rtf-markup')
    tafsir, kathir, roots = pack('tafsir/251'), pack('tafsir/22'), pack('morphology/quran-word-roots')
    info, themes, topics, similar = pack('surah-info/ar-baglib'), pack('ayah-theme/62'), pack('ayah-topics/45'), pack('similar-ayah/74')
    root_of = dict(roots.execute("SELECT w.word_location, r.arabic_trilateral FROM root_words w JOIN roots r ON r.id = w.root_id WHERE w.word_location LIKE '1:%'"))
    meaning = {(a, int(w)): t for a, w, t in words.execute('SELECT ayah_number, word_number, text FROM word_translation WHERE surah_number = 1')}
    sound = {(a, int(w)): t for a, w, t in letters.execute('SELECT ayah_number, word_number, text FROM word_transliteration WHERE surah_number = 1')}
    ayahs = []
    for ayah in range(1, 8):
        tokens = [(w, t) for w, t in script.execute('SELECT word, text FROM words WHERE surah = 1 AND ayah = ? ORDER BY word', (ayah,))]
        english = translation.execute('SELECT text FROM translation WHERE sura = 1 AND ayah = ?', (ayah,)).fetchone()[0]
        try:
            english = json.loads(english)
        except ValueError:
            pass
        note = tafsir.execute('SELECT text FROM tafsir WHERE ayah_key = ?', (f'1:{ayah}',)).fetchone()
        ayahs.append({
            'number': ayah,
            'text': ' '.join(text for _, text in tokens),
            'translation': plain(english),
            'transliteration': plain(whole.execute('SELECT text FROM transliterations WHERE sura = 1 AND ayah = ?', (ayah,)).fetchone()[0]),
            'words': [{'text': text, 'meaning': meaning.get((ayah, w)), 'sound': sound.get((ayah, w)), 'root': re.sub(r'\s+', ' ', root_of[f'1:{ayah}:{w}']) if f'1:{ayah}:{w}' in root_of else None} for w, text in tokens if (ayah, w) in meaning and re.search('[\u0621-\u064a\u0671]', text)],
            'tafsir': plain(note[0]) if note and note[0] else '',
        })
    long_note = plain(kathir.execute("SELECT text FROM tafsir WHERE ayah_key = '1:1'").fetchone()[0])
    quran = {
        'ayahs': ayahs,
        'info': plain(info.execute('SELECT text FROM surah_infos WHERE surah_number = 1').fetchone()[0])[:1200],
        'kathir': long_note[:900],
        'themes': list(dict.fromkeys(row[0] for row in themes.execute('SELECT theme FROM themes WHERE surah_number = 1 ORDER BY ayah_from'))),
        'topics': [{'ar': ar, 'en': en} for en, ar, refs in topics.execute('SELECT name, arabic_name, ayahs FROM topics') if refs and any(re.fullmatch(r'1:\d', part.strip()) for part in refs.split(','))][:12],
        'similar': [row[0] for row in similar.execute("SELECT matched_ayah_key FROM similar_ayahs WHERE verse_key = '1:2' ORDER BY score DESC LIMIT 6")],
    }

    corpus = os.path.join(os.getcwd(), 'tools', 'hadith-alignment', 'data', 'output', 'sunnah_merged_quranlab_v1.sqlite')
    hadiths = sqlite3.connect('file:///' + corpus.replace('\\', '/').replace(' ', '%20').replace("'", '%27') + '?mode=ro&immutable=1', uri=True)
    rows = hadiths.execute("""SELECT Hadith_number, Section_Arabic, Section_English, Arabic_Isnad, Arabic_Matn, Arabic_Hadith, English_Hadith, English_Grade, Arabic_Tafseel, Commentary_Book_Title, Chapter_Arabic, Chapter_English
        FROM hadiths WHERE book_key = 'Bukhari' AND CAST(Chapter_Number AS INTEGER) = 1 ORDER BY CAST(Hadith_number AS INTEGER) LIMIT 7""").fetchall()
    sunnah = {'chapter': {'ar': rows[0][10], 'en': rows[0][11]}, 'hadiths': [{
        'number': str(int(float(row[0]))), 'section': {'ar': known(row[1]), 'en': known(row[2])}, 'isnad': known(row[3]), 'matn': known(row[4]) or known(row[5]), 'english': known(row[6]), 'grade': known(row[7]),
        'commentary': (plain(row[8])[:700] + '…') if known(row[8]) else '', 'commentaryBook': known(row[9]),
    } for row in rows]}
    hadiths.close()

    partition = os.path.join(A, 'partitions', 'bayan_poetry.sqlite')
    poems = sqlite3.connect('file:///' + partition.replace('\\', '/').replace(' ', '%20').replace("'", '%27') + '?mode=ro', uri=True)
    title, poet, era, meter, verses = poems.execute("SELECT p.title, a.name, a.era, p.meter, p.verses_json FROM poems p JOIN poets a ON a.id = p.poet_id WHERE a.name = 'امرؤ القيس' AND p.title LIKE 'قفا نبك من ذكرى%' LIMIT 1").fetchone()
    poems.close()
    poetry = {'title': title, 'poet': poet, 'era': era or '', 'meter': meter or '', 'verses': json.loads(verses)}

    target = os.path.join('src', 'renderer', 'data', 'feature-previews.json')
    os.makedirs(os.path.dirname(target), exist_ok=True)
    with open(target, 'w', encoding='utf8', newline='\n') as handle:
        json.dump({'quran': quran, 'sunnah': sunnah, 'poetry': poetry}, handle, ensure_ascii=False, indent=1)
        handle.write('\n')
    print(os.path.getsize(target), len(ayahs), sum(bool(a['tafsir']) for a in ayahs), len(sunnah['hadiths']), [h['number'] for h in sunnah['hadiths']], len(poetry['verses']), quran['themes'], len(quran['topics']), quran['similar'])
    for connection in opened:
        connection.close()
finally:
    shutil.rmtree(tmp, ignore_errors=True)
