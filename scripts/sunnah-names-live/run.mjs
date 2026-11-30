import fs from 'node:fs';
import path from 'node:path';
import {spawn} from 'node:child_process';
import electron from 'electron';
// Throwaway profile; the merged Sunnah database is attached read-only by path.
const directory=fs.mkdtempSync(path.resolve('.baglib-data/sunnah-names-live-'));
const corpus=path.resolve('tools/hadith-alignment/data/output/sunnah_merged_quranlab_v1.sqlite');
fs.mkdirSync(path.join(directory,'sunnah'));
fs.writeFileSync(path.join(directory,'sunnah','research-source.json'),JSON.stringify({filename:corpus}));
const env={...process.env,BAGLIB_DATA_DIR:directory,BAGLIB_NAMES_LIVE_DIR:directory};delete env.ELECTRON_RUN_AS_NODE;
const child=spawn(electron,['scripts/sunnah-names-live/main.cjs',`--user-data-dir=${directory}`,'--disable-features=CalculateNativeWinOcclusion'],{env,stdio:'inherit',windowsHide:true});
const timer=setTimeout(()=>child.kill(),300_000);
child.once('exit',code=>{clearTimeout(timer);process.exitCode=code??1;});
