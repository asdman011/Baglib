// Turns the recorded chapters into one MP4 with the label strip. Usage: node scripts/demo-video/render.mjs [chapter ...]
// With chapter names, only those are encoded again; the full video is always joined afterwards.
import fs from 'node:fs';
import path from 'node:path';
import { execFile, execFileSync } from 'node:child_process';
const ffmpeg = process.env.FFMPEG || (fs.existsSync('D:/Program Files/FFmpeg/bin/ffmpeg.exe') ? 'D:/Program Files/FFmpeg/bin/ffmpeg.exe' : 'ffmpeg');
const root = path.resolve('.baglib-data/demo-video'), scenes = path.join(root, 'scenes'), clips = path.join(root, 'clips');
fs.mkdirSync(clips, { recursive: true });
const wanted = process.argv.slice(2);
const all = fs.readdirSync(scenes).filter(n => fs.existsSync(path.join(scenes, n, 'frames.json'))).sort();
const time = ms => { const cs = Math.max(0, Math.round(ms / 10)); return `${Math.floor(cs / 360000)}:${String(Math.floor(cs / 6000) % 60).padStart(2, '0')}:${String(Math.floor(cs / 100) % 60).padStart(2, '0')}.${String(cs % 100).padStart(2, '0')}`; };
const clean = text => text.replace(/[{}\\]/g, '').replace(/\n/g, ' ');
const encode = name => new Promise((resolve, reject) => {
  const directory = path.join(scenes, name);
  const { frames, captions, screens, end } = JSON.parse(fs.readFileSync(path.join(directory, 'frames.json'), 'utf8'));
  const start = frames[0].at;
  let list = 'ffconcat version 1.0\n';
  frames.forEach((f, i) => { list += `file ${f.name}\nduration ${Math.max(0.001, ((frames[i + 1]?.at ?? end) - f.at) / 1000).toFixed(3)}\n`; });
  list += `file ${frames.at(-1).name}\n`;
  fs.writeFileSync(path.join(directory, 'list.txt'), list);
  const events = [];
  const lines = (items, make) => items.forEach((s, i) => { const text = make(s); if (text) events.push(`Dialogue: 0,${time(s.at - start)},${time((items[i + 1]?.at ?? end) - start)},${text}`); });
  lines(screens, s => s.title && `Screen,,0,0,0,,{\\pos(40,1000)}${clean(s.title)}`);
  lines(screens, s => s.text && `About,,0,0,0,,{\\pos(40,1040)}${clean(s.text)}`);
  lines(captions, s => s.text && `Now,,0,0,0,,{\\pos(1880,1002)}${clean(s.text)}`);
  fs.writeFileSync(path.join(directory, 'labels.ass'), `[Script Info]\nScriptType: v4.00+\nPlayResX: 1920\nPlayResY: 1080\nWrapStyle: 2\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Screen,Segoe UI,34,&H004AD5FF,&H0,&H0,&H0,-1,0,0,0,100,100,0,0,1,0,0,7,0,0,0,1\nStyle: About,Segoe UI,27,&H00F2F2F2,&H0,&H0,&H0,0,0,0,0,100,100,0,0,1,0,0,7,0,0,0,1\nStyle: Now,Segoe UI,25,&H00B8D8C4,&H0,&H0,&H0,0,0,0,0,100,100,0,0,1,0,0,9,0,0,0,1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n${events.join('\n')}\n`);
  execFile(ffmpeg, ['-v', 'error', '-y', '-f', 'concat', '-i', 'list.txt', '-vf', 'fps=30,scale=1920:988:flags=lanczos,pad=1920:1080:0:0:color=0x101a1f,ass=labels.ass,format=yuv420p', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-threads', '5', '-movflags', '+faststart', path.join(clips, `${name}.mp4`)], { cwd: directory, maxBuffer: 1e8 }, (error, _out, err) => error ? reject(new Error(err || error.message)) : (console.log('encoded', name), resolve()));
});
const queue = all.filter(n => wanted.length ? wanted.some(w => n.startsWith(w)) : true);
await Promise.all([0, 1, 2].map(async () => { while (queue.length) await encode(queue.shift()); }));
const ready = all.filter(n => fs.existsSync(path.join(clips, `${n}.mp4`)));
fs.writeFileSync(path.join(clips, 'all.txt'), ready.map(n => `file ${n}.mp4`).join('\n'));
let at = 0, meta = ';FFMETADATA1\ntitle=BagLib demo\n';
const seconds = file => { let text = ''; try { execFileSync(ffmpeg, ['-i', file], { stdio: 'pipe' }); } catch (e) { text = String(e.stderr); } const m = /Duration: (\d+):(\d+):([\d.]+)/.exec(text); return m[1] * 3600 + m[2] * 60 + Number(m[3]); };
const index = [];
for (const n of ready) { const length = seconds(path.join(clips, `${n}.mp4`)); const title = n.replace(/^\d+[a-z]?-/, '').replace(/-/g, ' ').replace(/^./, c => c.toUpperCase()); meta += `[CHAPTER]\nTIMEBASE=1/1000\nSTART=${Math.round(at * 1000)}\nEND=${Math.round((at + length) * 1000)}\ntitle=${title}\n`; index.push(`${Math.floor(at / 60)}:${String(Math.floor(at % 60)).padStart(2, '0')}  ${title}`); at += length; }
fs.writeFileSync(path.join(clips, 'chapters.txt'), meta);
const video = path.join(root, 'BagLib demo.mp4');
execFileSync(ffmpeg, ['-v', 'error', '-y', '-f', 'concat', '-i', 'all.txt', '-i', 'chapters.txt', '-map_metadata', '1', '-c', 'copy', '-movflags', '+faststart', video], { cwd: clips });
fs.writeFileSync(path.join(root, 'chapters.txt'), index.join('\n'));
console.log(index.join('\n')); console.log(video, Math.round(at), 's', Math.round(fs.statSync(video).size / 1e6), 'MB');
