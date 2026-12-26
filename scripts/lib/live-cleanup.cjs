// Deletes the throwaway profile of a live check when its app has closed (AGENTS.md, "Clean up after every check").
// Call it at the start: it also works when the check fails or is stopped. BAGLIB_KEEP_PROFILE=1 keeps the profile for one look.
const { spawn } = require('node:child_process');
const fs = require('node:fs'), path = require('node:path');
module.exports = profile => {
  const root = path.resolve(__dirname, '../../.baglib-data'), folder = path.resolve(profile);
  if (path.dirname(folder) !== root || !/-live(-|$)/.test(path.basename(folder))) throw new Error('Not a profile of a live check: ' + folder);
  if (process.env.BAGLIB_KEEP_PROFILE === '1') return;
  const code = `const fs=require('fs');const [pid,folder]=process.argv.slice(1);const alive=()=>{try{process.kill(+pid,0);return true}catch{return false}};
    const look=()=>alive()?setTimeout(look,1000):setTimeout(()=>{try{if(!fs.lstatSync(folder).isSymbolicLink())fs.rmSync(folder,{recursive:true,force:true,maxRetries:10,retryDelay:500})}catch{}},1500);look();`;
  spawn(process.execPath, ['-e', code, String(process.pid), folder], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, cwd: root, detached: true, stdio: 'ignore', windowsHide: true }).unref();
};
