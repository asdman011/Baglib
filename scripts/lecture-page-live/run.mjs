// KEY-823 live run: the lecture page and all lectures, on the real videos. Off-screen, throwaway profile, the built page.
// Run: node scripts/lecture-page-live/run.mjs en   (or ar; add "dark", "narrow"). BAGLIB_LECTURE_BEFORE=<folder of an older build> only takes pictures.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import electron from 'electron';

const data = path.resolve('.baglib-data'), evidence = path.join(data, 'lecture-page-evidence');
fs.mkdirSync(evidence, { recursive: true });
const lang = process.argv.includes('ar') ? 'ar' : 'en', ar = lang === 'ar';
const real = folder => { const at = path.resolve('tests/real-files', folder); return path.join(at, fs.readdirSync(at, { recursive: true }).find(name => /\.(mp4|mp3|m4a|ogg|wav)$/iu.test(name))); };
const directory = fs.mkdtempSync(path.join(data, 'lecture-page-live-'));
const folder = path.join(directory, 'media', ar ? 'كيف تقرأ كتابًا' : 'How to read a book');
fs.mkdirSync(folder, { recursive: true });
const names = ar ? ['اختيار الكتاب', 'القراءة الأولى', 'القراءة الثانية', 'ما يبقى'] : ['Choosing a book', 'The first reading', 'The second reading', 'What stays'];
const said = ar ? ['أهلًا بكم. حديثنا اليوم عن القراءة.', 'يُقرأ الكتاب مرتين: مرة ليُعرف، ومرة ليُنتفع به.', 'القراءة الأولى سريعة، والثانية بطيئة.', 'فماذا نصنع بما وضعنا تحته خطًا؟', 'نعود إليه.', 'ونكتب بجانبه سطرًا واحدًا.', 'وذلك السطر أنفع من الصفحة التي خرج منها.', 'فاجعل كلامك قصيرًا، واجعله قريبًا.', 'ولننظر الآن إلى مثال.', 'كان الأولون يكتبون في الهامش، لا في كتاب آخر.', 'والهامش موضع الفكر.', 'ثم اسأل نفسك بعد أيام: ماذا بقي؟', 'فإن بقي السطر فقد بقيت الصفحة.', 'والسلام عليكم.']
  : ['Welcome. Today we talk about reading.', 'A book is read twice: once to know it, and once to use it.', 'The first reading is quick, and the second is slow.', 'So what do we do with what we underlined?', 'We come back to it.', 'And we write one line beside it.', 'That line is worth more than the page it came from.', 'So keep your words short, and keep them close.', 'Now let us look at an example.', 'The old scholars wrote in the margin, not in another book.', 'The margin is where the thinking is.', 'Then ask yourself days later: what stayed?', 'If the line stayed, the page stayed.', 'Thank you.'];
const time = seconds => `00:0${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')},000`;
const files = names.map((name, index) => {
  const file = path.join(folder, `${index + 1}. ${name}.mp4`);
  // A second name of the same file: nothing is copied, and removing the name leaves the file.
  fs.linkSync(real(index % 2 === (ar ? 0 : 1) ? 'video/ar' : 'video/en'), file);
  return file;
});
fs.writeFileSync(files[2].replace(/mp4$/u, 'srt'), said.map((text, index) => `${index + 1}\n${time(index * 5)} --> ${time(index * 5 + 5)}\n${text}\n`).join('\n'));
// The real sound files are WMA, which lectures do not take: ninety quiet seconds, made here.
const audio = path.join(directory, 'media', 'talk.wav'), rate = 8000, bytes = rate * 90, head = Buffer.alloc(44);
head.write('RIFF', 0); head.writeUInt32LE(36 + bytes, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22);
head.writeUInt32LE(rate, 24); head.writeUInt32LE(rate, 28); head.writeUInt16LE(1, 32); head.writeUInt16LE(8, 34); head.write('data', 36); head.writeUInt32LE(bytes, 40);
fs.writeFileSync(audio, Buffer.concat([head, Buffer.alloc(bytes, 128)]));
// A long series: thirty names of that sound file (KEY-831).
const many = path.join(directory, 'media', ar ? 'سلسلة طويلة' : 'A long series'); fs.mkdirSync(many);
for (let index = 1; index <= 30; index++) fs.linkSync(audio, path.join(many, `${index}. ${ar ? 'الدرس' : 'Lesson'} ${index}.wav`));
fs.writeFileSync(path.join(directory, 'files.json'), JSON.stringify({ folder, audio, names, said, many }));
const env = { ...process.env, BAGLIB_DATA_DIR: directory, BAGLIB_LECTURE_DIR: directory, BAGLIB_LECTURE_EVIDENCE: evidence, BAGLIB_LECTURE_ARGS: JSON.stringify({ lang, dark: process.argv.includes('dark'), narrow: process.argv.includes('narrow') }), BAGLIB_RENDERER: 'export' };
delete env.ELECTRON_RUN_AS_NODE;
const code = await new Promise(resolve => {
  const child = spawn(electron, ['scripts/lecture-page-live/main.cjs', '--user-data-dir=' + directory, '--disable-features=CalculateNativeWinOcclusion', '--autoplay-policy=no-user-gesture-required', '--mute-audio'], { env, stdio: 'inherit', windowsHide: true });
  const limit = setTimeout(() => { console.log('FAIL the run took too long'); spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }); }, 100_000);
  child.once('exit', value => { clearTimeout(limit); resolve(value ?? 1); });
});
assert.equal(path.dirname(path.resolve(directory)), data);
try { fs.rmSync(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch (error) { console.error(String(error)); }
process.exit(code);
