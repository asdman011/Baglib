/**
 * KEY-787, KEY-863: what the phone shows. Two small self-contained pages (no outside files, so they work without internet),
 * in the language BagLib is used in: the notice before the one warning, and the camera, which takes a photo by itself when a
 * page lies still inside the green outline. Photos wait here until the computer has them; from then on they can be looked
 * at, taken again, turned, trimmed and deleted here too. That work is done on the computer.
 */
import { translations, type TranslationKey } from '../../../renderer/translations';
import { FIND_EDGE, findPage } from '../../../shared/page-finder';
import { phoneLanguage, type PhoneLanguage } from './phone-language';
import type { CameraPage } from './camera-link';

export const CAMERA_PAGE_KEYS = [
  'phoneCamTitle', 'phoneCamWarnTitle', 'phoneCamWarnText', 'phoneCamChromeOne', 'phoneCamChromeTwo', 'phoneCamFirefoxTwo', 'phoneCamSafariOne', 'phoneCamSafariTwo',
  'phoneCamOpenBelow', 'phoneCamAllow', 'phoneCamOpen', 'phoneCamChoose', 'phoneCamPage', 'phoneCamBook', 'phoneCamTitlePage', 'phoneCamTitleWhy', 'phoneCamTitleHelp', 'phoneCamAutoOn', 'phoneCamAutoOff',
  'phoneCamHold', 'phoneCamFindPage', 'phoneCamFindBook', 'phoneCamNextPage', 'phoneCamNextBook', 'phoneCamTap', 'phoneCamTake', 'phoneCamDone', 'phoneCamSent', 'phoneCamGoOn', 'phoneCamSending',
  'phoneCamStay', 'phoneCamMore', 'phoneCamMorePhotos', 'phoneCamWaiting', 'phoneCamClosed', 'phoneCamClosedText', 'phoneCamRefused', 'phoneCamRefusedText', 'phoneCamCant',
  'phoneCamAddTitle', 'phoneCamTitleOf', 'phoneCamTitleStep', 'phoneCamTitleTaken', 'phoneCamFindTitle', 'phoneCamRetakePage', 'phoneCamRetakeBook', 'phoneCamPictures', 'phoneCamView', 'phoneCamBack', 'phoneCamRetake', 'phoneCamTurn',
  'phoneCamTrim', 'phoneCamDelete', 'phoneCamDeleted', 'phoneCamUndo', 'phoneCamIsTitle', 'phoneCamCancel', 'phoneCamSave', 'phoneCamWholePhoto', 'phoneCamTrimHelp', 'phoneCamBefore', 'phoneCamAfter', 'phoneCamSame', 'phoneCamNotFound',
] as const satisfies readonly TranslationKey[];

const ICONS = {
  back: '<path d="m15 18-6-6 6-6"/>', next: '<path d="m9 18 6-6-6-6"/>', turn: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>', crop: '<path d="M6 2v14a2 2 0 0 0 2 2h14"/><path d="M18 22V8a2 2 0 0 0-2-2H2"/>',
  bin: '<path d="M3 6h18M8 6V4h8v2m3 0-1 14H6L5 6"/>', camera: '<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3z"/><circle cx="12" cy="13" r="3"/>',
} as const;
const icon = (name: keyof typeof ICONS) => `<svg class="ic i-${name}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
const inlineJson = (value: unknown) => JSON.stringify(value).replace(/</gu, '\\u003c').replace(/[\u2028\u2029]/gu, char => `\\u${char.charCodeAt(0).toString(16)}`);
const safe = (value: string) => value.replace(/[&<>"']/gu, char => `&#${char.charCodeAt(0)};`);

export function cameraPage(which: CameraPage, options: { nonce: string; /** BagLib's own language; without it the phone's. */ lang?: PhoneLanguage; acceptLanguage?: string; mode: 'pages' | 'covers'; camera: string; plain: string }): string {
  const lang: PhoneLanguage = options.lang ?? phoneLanguage(options.acceptLanguage), text = translations[lang], nonce = safe(options.nonce);
  const t = (key: typeof CAMERA_PAGE_KEYS[number]) => safe(text[key]);
  const data = { lang, mode: options.mode, camera: options.camera, words: Object.fromEntries(CAMERA_PAGE_KEYS.map(key => [key, text[key]])) };
  const phone = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="2" width="14" height="20" rx="2"/><path d="M12 18h.01"/></svg>';
  const over = `<section id="over" class="notice" hidden><div class="brand">${phone}BagLib</div><h1 id="overTitle" tabindex="-1"></h1><p id="overText"></p><div class="foot"><button id="more" class="main" type="button"></button><button id="instead" class="ghost" type="button" hidden>${t('phoneCamChoose')}</button></div></section>`;
  const body = which === 'welcome'
    ? `<section id="first" class="notice" hidden><div class="brand">${phone}BagLib</div><h1>${t('phoneCamWarnTitle')}</h1><p>${t('phoneCamWarnText')}</p><ol id="steps"></ol><div class="foot"><a class="main" id="go" href="${safe(options.camera)}">${t('phoneCamOpen')}</a><button id="choose" class="ghost" type="button">${t('phoneCamChoose')}</button></div></section>${over}`
    : `<main id="cam"><header><b id="number" role="status"></b><button id="auto" type="button" aria-pressed="true"></button></header>
<div id="stage"><video id="video" playsinline muted autoplay></video><svg id="sight" aria-hidden="true"><path id="mark"/></svg><div id="flash"></div>
<div id="task" hidden><div><b id="taskName"></b><span id="taskText"></span></div><button id="cancel" type="button">${t('phoneCamCancel')}</button></div>
<div id="low"><div id="why" role="tooltip" hidden>${t('phoneCamTitleWhy')}</div><p id="hint" role="status"></p>
<div id="offer" hidden><span id="offerName"></span><button id="title" type="button">+ ${t('phoneCamAddTitle')}</button><button id="info" type="button" aria-label="${t('phoneCamTitleHelp')}" aria-expanded="false">i</button></div></div></div>
<footer><button id="got" type="button" aria-label="${t('phoneCamView')}" hidden><canvas id="last" width="80" height="108"></canvas><b id="count"></b></button><button id="shoot" type="button" aria-label="${t('phoneCamTake')}"></button><button id="done" type="button">${t('phoneCamDone')}</button></footer></main>
<section id="shots" class="sheet" hidden><header><button id="back" type="button" class="flat">${icon('back')}${t('phoneCamBack')}</button><h2>${t('phoneCamPictures')}</h2></header><ul id="tiles"></ul></section>
<section id="one" class="sheet" hidden><header><button id="up" type="button" class="flat">${icon('back')}${t('phoneCamPictures')}</button><h2 id="oneName" tabindex="-1"></h2></header>
<div id="view"><img id="big" alt=""><svg id="trim" hidden><path id="shade"/><path id="edge"/></svg><i id="wait" class="spin"></i><button id="before" type="button" class="step" aria-label="${t('phoneCamBefore')}">${icon('back')}</button><button id="after" type="button" class="step" aria-label="${t('phoneCamAfter')}">${icon('next')}</button></div>
<button id="isTitle" type="button" class="flat" hidden></button>
<div id="tools" class="tools"><button id="retake" type="button">${icon('camera')}${t('phoneCamRetake')}</button><button id="turn" type="button">${icon('turn')}${t('phoneCamTurn')}</button><button id="cut" type="button">${icon('crop')}${t('phoneCamTrim')}</button><button id="drop" type="button">${icon('bin')}${t('phoneCamDelete')}</button></div>
<div id="trimming" hidden><p>${t('phoneCamTrimHelp')}</p><div class="tools"><button id="trimNo" type="button">${t('phoneCamCancel')}</button><button id="trimAll" type="button">${t('phoneCamWholePhoto')}</button><button id="trimYes" type="button" class="yes">${t('phoneCamSave')}</button></div></div></section>${over}`;
  return `<!doctype html>
<html lang="${lang}" dir="${lang === 'ar' ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta name="referrer" content="no-referrer"><meta name="color-scheme" content="light dark"><meta name="theme-color" content="${which === 'camera' ? '#0a0e10' : '#1e3e2b'}"><title>${t('phoneCamTitle')}</title><style nonce="${nonce}">${STYLE}</style></head>
<body class="${which}">${body}<input id="files" type="file" accept="image/jpeg,image/png" multiple hidden><div id="toast" role="alert" hidden></div>
<script nonce="${nonce}">var BAGLIB=${inlineJson(data)};var __name=function(f){return f};var FIND=${FIND_EDGE};var findPage=${findPage.toString()};${SHARED}${which === 'welcome' ? WELCOME : CAMERA}</script></body></html>`;
}

const STYLE = `
:root{--bg:#efece4;--raised:#fff;--border:#dcd4c3;--text:#2c221a;--muted:#6e5e4f;--primary:#1e3e2b;--ptext:#1e3e2b;--soft:#e3ebe2;color-scheme:light dark}
@media (prefers-color-scheme:dark){:root{--bg:#0e161b;--raised:#1c2a33;--border:#223440;--text:#efece4;--muted:#a3b4c0;--primary:#2d5a3f;--ptext:#8fd0a8;--soft:#1d3529}}
*{box-sizing:border-box}[hidden]{display:none!important}html,body{height:100%}html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--text);font:17px/1.6 system-ui,-apple-system,"Segoe UI","Noto Sans Arabic",Tahoma,sans-serif;overscroll-behavior:none}
[dir=rtl] body{line-height:1.8}button,a{font:inherit;-webkit-tap-highlight-color:transparent;touch-action:manipulation}
:focus-visible{outline:3px solid #6ba7c7;outline-offset:3px}h1:focus{outline:0}
.notice{min-height:100%;max-width:560px;margin:0 auto;padding:calc(48px + env(safe-area-inset-top)) 24px calc(24px + env(safe-area-inset-bottom));display:flex;flex-direction:column;gap:16px}
.brand{display:flex;align-items:center;gap:10px;font-weight:700;color:var(--ptext)}.brand svg{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
h1{margin:0;font-size:29px;line-height:1.35;font-weight:700}[dir=rtl] h1{line-height:1.55}p{margin:0;color:var(--muted)}
ol{list-style:none;margin:8px 0 0;padding:0;display:grid;gap:12px}li{display:flex;align-items:center;gap:14px;padding:14px 16px;border-radius:14px;background:var(--raised);border:1px solid var(--border)}
li>span:first-child{flex:none;width:32px;height:32px;border-radius:10px;background:var(--soft);color:var(--ptext);font-weight:700;display:grid;place-items:center}
.foot{margin-top:auto;padding-top:24px;display:grid;gap:8px}
.main{display:flex;align-items:center;justify-content:center;min-height:56px;border:0;border-radius:14px;background:var(--primary);color:#fff;font-size:18px;font-weight:700;text-decoration:none;cursor:pointer}
.ghost{min-height:48px;border:0;background:none;color:var(--ptext);font-weight:700;cursor:pointer}
#toast{position:fixed;inset-inline:16px;top:calc(16px + env(safe-area-inset-top));z-index:9;padding:12px 16px;border-radius:14px;background:#2c221a;color:#fff;text-align:center}
.camera{background:#0a0e10;overflow:hidden}.camera .notice{position:fixed;inset:0;max-width:none;z-index:5;background:var(--bg);overflow:auto}
.ic{width:22px;height:22px;flex:none;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}[dir=rtl] .i-back,[dir=rtl] .i-next{transform:scaleX(-1)}
#cam,.sheet{position:fixed;inset:0;background:#0a0e10;color:#fff;overflow:hidden;user-select:none;-webkit-user-select:none;display:flex;flex-direction:column}
#cam header,.sheet header{flex:none;min-height:52px;padding:calc(4px + env(safe-area-inset-top)) 16px 4px;display:flex;align-items:center;justify-content:space-between;gap:12px}
#stage{position:relative;flex:1;min-height:0;overflow:hidden}#video{position:absolute;inset:0;width:100%;height:100%;object-fit:contain}#sight{position:absolute;inset:0;width:100%;height:100%}
#mark{fill:rgba(143,208,168,.16);stroke:#8fd0a8;stroke-width:4;stroke-linejoin:round;opacity:0;transition:opacity .15s}#cam.title #mark{stroke:#f3c969;fill:rgba(243,201,105,.16)}
#flash{position:absolute;inset:0;background:#fff;opacity:0;pointer-events:none}#flash.on{animation:flash .28s ease-out}@keyframes flash{from{opacity:.75}to{opacity:0}}
#number{font-size:18px}#auto{min-height:44px;padding:0 14px;border-radius:14px;border:1.5px solid #ffffff80;background:none;color:#fff;font-size:15px;font-weight:700}#auto[aria-pressed=true]{border-color:#8fd0a8;color:#8fd0a8}
#task{position:absolute;inset-inline:10px;top:10px;padding:10px 14px;border-radius:14px;background:#f3c969;color:#2c221a;display:flex;align-items:center;gap:12px}#task div{flex:1;min-width:0;display:grid}#task b{font-size:17px}#task span{font-size:15px;line-height:1.5}#task button{min-height:44px;padding:0 14px;border-radius:12px;border:1.5px solid #2c221a;background:none;color:inherit;font-weight:700}
#low{position:absolute;inset-inline:10px;bottom:10px;display:flex;flex-direction:column;align-items:center;gap:8px;pointer-events:none}#low>*{pointer-events:auto}
#hint{padding:6px 16px;border-radius:14px;background:rgba(10,14,16,.78);color:#fff;font-size:16px;text-align:center}#hint:empty{display:none}
#offer{width:100%;max-width:420px;padding:6px 6px 6px 14px;border-radius:14px;background:#f8f6f0;color:#2c221a;display:flex;align-items:center;gap:6px;font-size:15px}[dir=rtl] #offer{padding:6px 14px 6px 6px}#offerName{flex:1;min-width:0}
#title{min-height:44px;padding:0 14px;border:0;border-radius:11px;background:#1e3e2b;color:#fff;font-weight:700}#info{width:40px;height:44px;border:0;background:none;color:#1e3e2b;font:italic 700 16px Georgia,serif;position:relative}#info::before{content:"";position:absolute;inset:9px 7px;border:2px solid currentColor;border-radius:50%}
#why{padding:12px 16px;border-radius:14px;background:#f8f6f0;color:#2c221a;font-size:15px}
footer{flex:none;padding:10px 20px calc(14px + env(safe-area-inset-bottom));display:grid;grid-template-columns:1fr auto 1fr;align-items:center}
#got{justify-self:start;min-height:56px;padding:0;border:0;background:none;color:#fff;display:flex;align-items:center;gap:10px;font-size:20px}#got canvas{width:42px;height:56px;border-radius:6px;background:#fff;box-shadow:0 0 0 2px #ffffff80}
#shoot{grid-column:2;width:74px;height:74px;border-radius:50%;border:5px solid #fff;background:#8fd0a8;padding:0}#cam.title #shoot{background:#f3c969}#shoot:active{transform:scale(.94)}#shoot:disabled{opacity:.5}
#done{grid-column:3;justify-self:end;min-height:48px;padding:0 20px;border:0;border-radius:14px;background:#fff;color:#1e3e2b;font-weight:700;font-size:17px}
.sheet{z-index:3}.sheet h2{margin:0;font-size:18px;outline:0}.flat{min-height:48px;padding:0 6px;border:0;background:none;color:#8fd0a8;font-weight:700;display:inline-flex;align-items:center;gap:6px}
#tiles{flex:1;overflow:auto;list-style:none;margin:0;padding:8px 12px calc(20px + env(safe-area-inset-bottom));display:grid;grid-template-columns:repeat(auto-fill,minmax(98px,1fr));gap:10px;align-content:start}
#tiles li{display:block;padding:0;border:0;background:none}#tiles button{position:relative;width:100%;aspect-ratio:3/4;padding:0;border:0;border-radius:10px;overflow:hidden;background:#1c2a33;display:grid;place-items:center}#tiles img{width:100%;height:100%;object-fit:contain}#tiles b{position:absolute;inset-inline-start:6px;bottom:6px;min-width:28px;padding:0 8px;border-radius:8px;background:rgba(10,14,16,.8);color:#fff;font-size:14px;line-height:26px}#tiles .t b{background:#f3c969;color:#2c221a}
.spin{width:30px;height:30px;border:3px solid #ffffff40;border-top-color:#fff;border-radius:50%;animation:spin 1s linear infinite}@keyframes spin{to{transform:rotate(1turn)}}
#view{position:relative;flex:1;min-height:0;touch-action:none}#big{position:absolute;inset:0;width:100%;height:100%;object-fit:contain}#trim{position:absolute;inset:0;width:100%;height:100%}#shade{fill:rgba(10,14,16,.6);fill-rule:evenodd}#edge{fill:none;stroke:#8fd0a8;stroke-width:3}#wait{position:absolute;inset:calc(50% - 15px)}
.step{position:absolute;top:calc(50% - 26px);width:48px;height:52px;border:0;border-radius:12px;background:rgba(10,14,16,.6);color:#fff;display:grid;place-items:center}#before{inset-inline-start:8px}#after{inset-inline-end:8px}
#isTitle{justify-content:center;color:#f3c969}.tools{flex:none;display:flex;gap:8px;padding:10px 12px calc(14px + env(safe-area-inset-bottom))}.tools button{flex:1;min-height:60px;padding:4px;border:0;border-radius:14px;background:#1c2a33;color:#fff;font-size:15px;font-weight:700;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px}.tools .yes{background:#8fd0a8;color:#10261a}#trimming p{margin:10px 16px 0;color:#fff;text-align:center;font-size:15px}
#toast{display:flex;align-items:center;justify-content:center;gap:14px}#toast button{min-height:44px;padding:0 12px;border:0;background:none;color:#8fd0a8;font-weight:700}
@media (orientation:landscape) and (max-height:520px){#cam{flex-direction:row}#cam header{flex-direction:column;justify-content:flex-start;padding:16px 12px;width:128px}footer{display:flex;flex-direction:column;justify-content:space-between;padding:16px}#got{order:2}}
@media (prefers-reduced-motion:reduce){#flash.on,.spin{animation:none}}
`;

/** Plain ES2019. The queue of photos, the words and the news from the computer. */
const SHARED = `
var base=location.pathname.replace(/\\/+$/,""),W=BAGLIB.words,covers=BAGLIB.mode==="covers";
var $=function(id){return document.getElementById(id)};
var jobs=[],sending=false,closed=false,online=true,count=0,again=null,source=null,toastTimer=0,lastId=null,sent=0,shots=[];
function num(n){return BAGLIB.lang==="ar"?String(n).replace(/[0-9]/g,function(d){return String.fromCharCode(1632+Number(d))}):String(n)}
function say(key,n){return W[key].split("{n}").join(n==null?"":num(n))}
function toast(text,word,act){var el=$("toast");el.textContent=text;if(word){var b=document.createElement("button");b.type="button";b.textContent=word;b.onclick=function(){el.hidden=true;act()};el.appendChild(b)}el.hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(function(){el.hidden=true},word?7000:4000)}
function newId(){var a=new Uint8Array(12);crypto.getRandomValues(a);return Array.prototype.map.call(a,function(b){return("0"+b.toString(16)).slice(-2)}).join("")}
function waiting(){return jobs.length}
function changed(){if(window.onState)window.onState();if(!$("over").hidden&&!closed&&!window.refused)showEnd()}
function add(blob,about){var job={id:newId(),blob:blob,about:about,tries:0};jobs.push(job);changed();pump();return job}
function pump(){
  if(sending||closed||!jobs.length)return;
  var job=jobs[0];sending=true;
  var about=Object.assign({},job.about);
  if(about.title&&!about.again){if(!lastId){about.title=false}else about.again=lastId}
  fetch(base+"/photo",{method:"POST",body:job.blob,cache:"no-store",headers:{"Content-Type":"image/jpeg","X-Upload-Id":job.id,"X-Photo":encodeURIComponent(JSON.stringify(about))}}).then(function(res){
    if(res.status===404){close();return}
    if(res.ok)return res.json().then(function(reply){jobs.shift();online=true;sent++;if(!job.about.title)lastId=reply.id});
    if(res.status===429||res.status>=500)throw new Error("later");
    jobs.shift();toast(W.phoneCamCant);
  }).then(function(){sending=false;changed();pump()},function(){
    // The photo stays at the head of the queue until the computer says that it has it.
    sending=false;online=false;job.tries++;changed();setTimeout(pump,Math.min(8000,700*Math.pow(2,Math.min(job.tries,4))));
  });
}
function listen(){
  if(closed||source)return;
  source=new EventSource(base+"/events");
  source.addEventListener("state",function(e){try{var s=JSON.parse(e.data);if(s.lang!==BAGLIB.lang&&!jobs.length&&!closed){location.reload();return}count=s.count;again=s.again;shots=s.shots||[];online=true;changed();pump()}catch(_){}});
  source.addEventListener("stopped",close);
  source.onerror=function(){if(source&&source.readyState===2){source.close();source=null;setTimeout(check,1500)}};
}
function check(){fetch(location.href,{cache:"no-store"}).then(function(res){if(res.status===404)close();else listen()},function(){setTimeout(check,3000)})}
function close(){closed=true;if(source)source.close();if(window.onClosed)window.onClosed();over(W.phoneCamClosed,W.phoneCamClosedText,null);}
function over(title,text,more){$("overTitle").textContent=title;$("overText").textContent=text;$("more").hidden=!more;if(more)$("more").textContent=more;var was=$("over").hidden;$("over").hidden=false;if(was)$("overTitle").focus()}
function showEnd(){var n=waiting(),more=window.moreWords();if(n)over(say("phoneCamSending",n),online?W.phoneCamStay:W.phoneCamWaiting,more);else over(W.phoneCamSent,W.phoneCamGoOn,more)}
function toJpeg(file){
  if(file.type==="image/jpeg"&&file.size<24e6)return Promise.resolve(file);
  return new Promise(function(resolve,reject){
    var url=URL.createObjectURL(file),img=new Image();
    img.onload=function(){var k=Math.min(1,4000/Math.max(img.naturalWidth,img.naturalHeight)),c=document.createElement("canvas");c.width=Math.max(1,Math.round(img.naturalWidth*k));c.height=Math.max(1,Math.round(img.naturalHeight*k));var g=c.getContext("2d");g.fillStyle="#fff";g.fillRect(0,0,c.width,c.height);g.drawImage(img,0,0,c.width,c.height);URL.revokeObjectURL(url);c.toBlob(function(b){b?resolve(b):reject(new Error("encode"))},"image/jpeg",.92)};
    img.onerror=function(){URL.revokeObjectURL(url);reject(new Error("decode"))};img.src=url;
  });
}
function chosen(files){
  var list=Array.prototype.slice.call(files),batch=newId(),chain=Promise.resolve();if(!list.length)return;
  window.refused=false;$("instead").hidden=true;
  list.forEach(function(file,i){chain=chain.then(function(){return toJpeg(file)}).then(function(blob){add(blob,{batch:batch,of:list.length,index:i,name:file.name,modified:file.lastModified||0});showEnd()},function(){toast(W.phoneCamCant)})});
}
$("files").onchange=function(){chosen(this.files);this.value=""};
$("instead").onclick=function(){$("files").click()};
document.addEventListener("visibilitychange",function(){if(document.visibilityState==="visible"){if(!closed&&(!source||source.readyState===2)){source=null;check()}pump()}});
window.addEventListener("online",pump);
window.addEventListener("beforeunload",function(e){if(jobs.length&&!closed){e.preventDefault();e.returnValue=""}});
`;

const WELCOME = `
(function(){
  var ua=navigator.userAgent,ios=/iPhone|iPad|iPod/.test(ua)||(/Macintosh/.test(ua)&&navigator.maxTouchPoints>1),fox=/Firefox|FxiOS/.test(ua);
  var steps=ios?[W.phoneCamSafariOne,W.phoneCamSafariTwo]:fox?[W.phoneCamChromeOne,W.phoneCamFirefoxTwo]:[W.phoneCamChromeOne,W.phoneCamChromeTwo];
  [W.phoneCamOpenBelow].concat(steps,W.phoneCamAllow).forEach(function(step,i){
    var li=document.createElement("li"),n=document.createElement("span"),s=document.createElement("span");n.textContent=num(i+1);
    step.split("**").forEach(function(part,k){if(!part)return;var el=document.createElement(k%2?"b":"span");el.textContent=part;s.appendChild(el)});
    li.appendChild(n);li.appendChild(s);$("steps").appendChild(li);
  });
  window.moreWords=function(){return W.phoneCamMorePhotos};
  $("choose").onclick=$("more").onclick=function(){$("files").click()};
  // A phone that accepted this computer before goes straight to the camera.
  var known=new Image(),told=false,show=function(){if(!told){told=true;$("first").hidden=false}};
  known.onload=function(){if(!told){told=true;location.replace(BAGLIB.camera)}};known.onerror=show;setTimeout(show,1500);known.src=BAGLIB.camera+"/known.svg";
  listen();
})();
`;

/**
 * The live camera, the pictures taken so far, and one of them large. A photo is taken when the outline has been still for a
 * moment and shows something else than the last photo. Measured by the clock, because a slow phone looks less often.
 */
const CAMERA = `
(function(){
  var video=$("video"),track=null,taker=null,auto=true,busy=false,running=false,awake=null;
  // What the next photo is, when it is not simply the next page or book: a title page, or one taken again.
  var task=null,offer=null;
  var small=document.createElement("canvas"),ctx=small.getContext("2d",{willReadFrequently:true});
  var before=null,since=0,looks=0,lost=0,taken=null,moved=true,sameSince=0,lastLook=null;
  window.moreWords=function(){return W.phoneCamMore};
  function number(){var pending=jobs.filter(function(j){return !j.about.title&&!j.about.again}).length;return again?again.number:count+pending+1}
  function titled(){return !!(task&&task.title)}
  window.onState=function(){
    $("number").textContent=task?"":again?say(covers?"phoneCamRetakeBook":"phoneCamRetakePage",again.number):say(covers?"phoneCamBook":"phoneCamPage",number());
    var got=again?count:number()-1;$("count").textContent=got?num(got):"";$("got").hidden=!got;
    $("task").hidden=!task;$("cam").className=titled()?"title":"";
    if(task){$("taskName").textContent=say(task.title?"phoneCamTitleOf":covers?"phoneCamRetakeBook":"phoneCamRetakePage",task.n);$("taskText").textContent=task.title?W.phoneCamTitleStep:""}
    $("offer").hidden=!offer||!!task;if(offer)$("offerName").textContent=say("phoneCamBook",offer);if(!offer||task){$("why").hidden=true;$("info").setAttribute("aria-expanded","false")}
    if(!online&&jobs.length)hint("phoneCamWaiting");
    if(!$("shots").hidden)tiles();
    if(!$("one").hidden)one(open);
  };
  window.onClosed=function(){stopCamera();$("shots").hidden=$("one").hidden=true};
  var hintNow=null;
  function hint(key){if(!online&&jobs.length)key="phoneCamWaiting";if(hintNow===key)return;hintNow=key;$("hint").textContent=key?W[key]:""}
  function find(){return titled()?"phoneCamFindTitle":covers?"phoneCamFindBook":"phoneCamFindPage"}
  function autoWords(){$("auto").textContent=auto?W.phoneCamAutoOn:W.phoneCamAutoOff;$("auto").setAttribute("aria-pressed",String(auto))}
  function start(){
    if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia){refuse();return}
    navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:"environment"},width:{ideal:4032},height:{ideal:3024},aspectRatio:{ideal:4/3}}}).then(function(stream){
      window.refused=false;$("over").hidden=true;$("instead").hidden=true;
      video.srcObject=stream;track=stream.getVideoTracks()[0];track.onended=function(){if(running){running=false;start()}};
      try{taker=window.ImageCapture?new ImageCapture(track):null}catch(_){taker=null}
      try{track.applyConstraints({advanced:[{focusMode:"continuous"}]}).catch(function(){})}catch(_){}
      return video.play();
    }).then(function(){running=true;fresh();moved=true;keepAwake();look()},refuse);
  }
  function fresh(){before=null;since=0;looks=0;lost=0;sameSince=0}
  function refuse(){running=false;window.refused=true;over(W.phoneCamRefused,W.phoneCamRefusedText,W.phoneCamOpen);$("instead").hidden=false}
  function stopCamera(){running=false;if(video.srcObject)video.srcObject.getTracks().forEach(function(one){one.onended=null;one.stop()});video.srcObject=null;if(awake){awake.release().catch(function(){});awake=null}}
  function keepAwake(){if(navigator.wakeLock)navigator.wakeLock.request("screen").then(function(lock){awake=lock},function(){})}
  /** Where a picture lies that is shown whole inside a box. */
  function lies(box,w,h){var k=Math.min(box.clientWidth/w,box.clientHeight/h);return{x:(box.clientWidth-w*k)/2,y:(box.clientHeight-h*k)/2,w:w*k,h:h*k}}
  function line(q){return "M"+q[0]+" "+q[1]+"L"+q[2]+" "+q[3]+"L"+q[4]+" "+q[5]+"L"+q[6]+" "+q[7]+"Z"}
  function put(q,r){return q.map(function(v,i){return i%2?r.y+v*r.h:r.x+v*r.w})}
  function draw(q){var mark=$("mark");if(!q){mark.style.opacity=0;return}mark.setAttribute("d",line(put(q,lies($("stage"),video.videoWidth,video.videoHeight))));mark.style.opacity=1}
  function grey(data){var out=new Float32Array(32*32),w=small.width,h=small.height,n=new Float32Array(32*32);for(var y=0;y<h;y+=2)for(var x=0;x<w;x+=2){var i=(y*w+x)*4,k=(y*32/h|0)*32+(x*32/w|0);out[k]+=data[i]*.3+data[i+1]*.59+data[i+2]*.11;n[k]++}for(var j=0;j<out.length;j++)out[j]/=n[j]||1;return out}
  /** The page itself as a small even grid, to tell whether it is the one that was just taken. */
  function grid(data,q){var out=new Float32Array(40*56),sum=0,w=small.width,h=small.height;for(var r=0;r<56;r++)for(var c=0;c<40;c++){var u=(c+.5)/40,v=(r+.5)/56,x=((q[0]*(1-u)+q[2]*u)*(1-v)+(q[6]*(1-u)+q[4]*u)*v)*w|0,y=((q[1]*(1-u)+q[3]*u)*(1-v)+(q[7]*(1-u)+q[5]*u)*v)*h|0,i=(Math.min(h-1,y)*w+Math.min(w-1,x))*4,g=data[i]*.3+data[i+1]*.59+data[i+2]*.11;out[r*40+c]=g;sum+=g}var mean=sum/out.length,size=0;for(var k=0;k<out.length;k++){out[k]-=mean;size+=out[k]*out[k]}size=Math.sqrt(size)||1;for(var m=0;m<out.length;m++)out[m]/=size;return out}
  function alike(a,b){var s=0;for(var i=0;i<a.length;i++)s+=a[i]*b[i];return s}
  function apart(a,b){var s=0;for(var i=0;i<a.length;i++)s+=Math.abs(a[i]-b[i]);return s/a.length}
  function looking(){return video.videoWidth&&!busy&&$("over").hidden&&$("shots").hidden&&$("one").hidden&&!document.hidden}
  function look(){
    if(!running)return;
    if(looking()){
      var k=FIND/Math.max(video.videoWidth,video.videoHeight);small.width=Math.round(video.videoWidth*k);small.height=Math.round(video.videoHeight*k);
      ctx.drawImage(video,0,0,small.width,small.height);
      // The facing page of an open book is left out; a cover has none.
      var now=Date.now(),data=ctx.getImageData(0,0,small.width,small.height).data,found=findPage(data,small.width,small.height,!covers||titled()),view=grey(data);
      if(taken&&!moved&&(!found||apart(view,taken.view)>9))moved=true;
      if(found&&found.sure>=.55){
        lost=0;var q=found.quad,far=before?Math.max.apply(null,q.map(function(v,i){return Math.abs(v-before[i])})):1;
        // Small shaking of the outline is smoothed; a real movement is followed at once.
        q=before&&far<.05?q.map(function(v,i){return before[i]*.5+v*.5}):q;
        if(far<.03&&(!lastLook||apart(view,lastLook)<7))looks++;else{looks=0;since=now;sameSince=0}
        before=q;draw(q);
        var held=now-since;
        if(!auto)hint("phoneCamTap");
        else if(taken&&!moved)hint(taken.word);
        else if(found.cut>1)hint(find());
        else if(looks>=3&&held>=(found.cut?1000:380)){
          // The same page again, only held a little differently. Two volumes of one set look alike too: then the button takes it.
          if(taken&&taken.grid&&alike(taken.grid,grid(data,q))>.8){if(!sameSince)sameSince=now;hint(now-sameSince>1200?"phoneCamSame":taken.word)}
          else shoot(q);
        }else hint(sameSince?hintNow:"phoneCamHold");
      }else{
        looks=0;since=now;if(!lost)lost=now;
        if(now-lost>300){before=null;draw(null);hint(auto?now-lost>4000&&moved?"phoneCamNotFound":find():"phoneCamTap")}
      }
      lastLook=view;
    }
    setTimeout(look,60);
  }
  function frame(){return new Promise(function(resolve,reject){var c=document.createElement("canvas");c.width=video.videoWidth;c.height=video.videoHeight;c.getContext("2d").drawImage(video,0,0);c.toBlob(function(b){b?resolve(b):reject(new Error("encode"))},"image/jpeg",.92)})}
  function photo(){
    // A real photo has more detail than a picture of the video, but takes a second; a cover does not need it. Some phones cannot take one.
    var long=Math.max(video.videoWidth,video.videoHeight);
    if(!taker||long>=3000||covers&&!titled()&&long>=1900)return frame();
    return Promise.race([taker.takePhoto(),new Promise(function(_,no){setTimeout(no,5000)})]).then(function(b){return b&&b.type==="image/jpeg"&&b.size>1000?b:frame()},function(){taker=null;return frame()});
  }
  function shoot(q){
    if(busy||!video.videoWidth||!running)return;busy=true;$("shoot").disabled=true;
    var data=ctx.getImageData(0,0,small.width,small.height).data,mine=task,title=titled(),n=mine?mine.n:number();
    taken={view:grey(data),grid:q?grid(data,q):null,word:title?"phoneCamTitleTaken":covers?"phoneCamNextBook":"phoneCamNextPage"};moved=false;fresh();
    var box=q?[Math.min(q[0],q[6]),Math.min(q[1],q[3]),Math.max(q[2],q[4]),Math.max(q[5],q[7])]:[0,0,1,1],vw=video.videoWidth,vh=video.videoHeight,pic=$("last");
    if(!title)pic.getContext("2d").drawImage(video,box[0]*vw,box[1]*vh,(box[2]-box[0])*vw,(box[3]-box[1])*vh,0,0,pic.width,pic.height);
    $("flash").className="";void $("flash").offsetWidth;$("flash").className="on";if(navigator.vibrate)navigator.vibrate(30);
    var about={quad:q||undefined,again:mine?mine.id:again?again.id:undefined,title:title};if(again&&!mine)again=null;
    photo().then(function(blob){task=null;offer=covers&&!title?n:null;add(blob,about)},function(){toast(W.phoneCamCant)}).then(function(){busy=false;$("shoot").disabled=false;window.onState()});
  }
  function begin(next){task=next;taken=null;moved=true;fresh();hintNow=null;window.onState()}
  $("shoot").onclick=function(){shoot(before)};
  $("auto").onclick=function(){auto=!auto;autoWords();fresh()};
  $("done").onclick=function(){stopCamera();showEnd()};
  $("more").onclick=function(){$("over").hidden=true;start()};
  // A title page belongs to the book just taken. That book may still be on its way, so its name is known only when it is sent.
  $("title").onclick=function(){begin({title:true,n:offer})};
  $("cancel").onclick=function(){begin(null)};
  $("info").onclick=function(){var open=$("why").hidden;$("why").hidden=!open;this.setAttribute("aria-expanded",String(open))};

  // ---- The pictures so far
  var open=null,quad=null,busyShot=false;
  function key(s){return s.id+(s.title?"/title":"")}
  function from(s,which){return base+"/shot/"+s.id+"/"+(s.title?"title":which)+"?v="+encodeURIComponent(s.v)}
  function ask(id,what,more){
    if(busyShot)return Promise.resolve(false);busyShot=true;
    return fetch(base+"/shot",{method:"POST",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify(Object.assign({id:id,"do":what},more||{}))}).then(function(res){if(res.status===404){close();return false}if(!res.ok)throw new Error("shot");return true}).then(function(ok){busyShot=false;return ok},function(){busyShot=false;toast(W.phoneCamWaiting);return false});
  }
  var made={};
  function tiles(){
    var list=$("tiles"),old=made;made={};
    shots.forEach(function(s,i){
      var id=key(s)+" "+s.v+" "+s.n+" "+s.ready,li=old[id];
      if(!li){
        li=document.createElement("li");var b=document.createElement("button"),n=document.createElement("b");b.type="button";if(s.title)li.className="t";
        n.textContent=s.title?W.phoneCamTitlePage:num(s.n);b.setAttribute("aria-label",name(s));
        if(s.ready){var img=new Image();img.alt="";img.decoding="async";img.src=from(s,"thumb");b.appendChild(img)}else{var w=document.createElement("i");w.className="spin";b.appendChild(w)}
        b.appendChild(n);b.onclick=function(){one(key(s));$("oneName").focus()};li.appendChild(b);
      }
      made[id]=li;if(list.children[i]!==li)list.insertBefore(li,list.children[i]||null);
    });
    while(list.children.length>shots.length)list.removeChild(list.lastChild);
  }
  function name(s){return s.title?say("phoneCamTitleOf",s.n):say(covers?"phoneCamBook":"phoneCamPage",s.n)}
  function at(){for(var i=0;i<shots.length;i++)if(key(shots[i])===open)return i;return -1}
  var showing="";
  function one(id){
    open=id;var i=at(),s=shots[i];if(!s){gallery();return}
    $("shots").hidden=true;$("one").hidden=false;$("oneName").textContent=name(s);
    $("before").hidden=!i||!!quad;$("after").hidden=i===shots.length-1||!!quad;
    $("turn").hidden=$("cut").hidden=!!s.title;$("tools").hidden=!!quad;$("trimming").hidden=!quad;$("trim").toggleAttribute("hidden",!quad);
    // A title page that was taken as if it were the next book finds its place here.
    var can=covers&&!s.title&&s.n>1&&!quad&&!shots.some(function(o){return o.title&&o.n===s.n-1});$("isTitle").hidden=!can;if(can)$("isTitle").textContent=say("phoneCamIsTitle",s.n-1);
    var src=quad?from(s,"photo"):s.ready?from(s,"page"):from(s,"photo");
    if(showing!==src){showing=src;$("wait").hidden=false;$("big").onload=function(){$("wait").hidden=true;if(quad)pull()};$("big").onerror=function(){$("wait").hidden=true};$("big").src=src}
  }
  function gallery(){open=null;quad=null;showing="";$("one").hidden=true;$("shots").hidden=false;tiles();if(!shots.length&&!jobs.length)camera()}
  function camera(){open=null;quad=null;$("one").hidden=$("shots").hidden=true;fresh()}
  $("got").onclick=gallery;$("back").onclick=camera;$("up").onclick=gallery;
  function step(by){var next=shots[at()+by];if(next&&!quad)one(key(next))}
  $("before").onclick=function(){step(-1)};$("after").onclick=function(){step(1)};
  $("retake").onclick=function(){var s=shots[at()];if(!s)return;camera();offer=null;begin({id:s.id,n:s.n,title:!!s.title})};
  $("turn").onclick=function(){var s=shots[at()];if(s)ask(s.id,"turn")};
  $("drop").onclick=function(){
    var i=at(),s=shots[i];if(!s)return;
    ask(s.id,"remove",{title:!!s.title}).then(function(ok){if(!ok)return;if(offer===s.n||offer===count)offer=null;gallery();if(s.title)toast(W.phoneCamDeleted);else toast(W.phoneCamDeleted,W.phoneCamUndo,function(){ask(s.id,"restore")})});
  };
  $("isTitle").onclick=function(){var s=shots[at()];if(s)ask(s.id,"is-title").then(function(ok){if(ok){offer=null;gallery()}})};

  // ---- Trimming: the corners are pulled on the photo as it came.
  var WHOLE=[0,0,1,0,1,1,0,1],held=-1;
  $("cut").onclick=function(){var s=shots[at()];if(!s)return;quad=s.quad?s.quad.slice():WHOLE.slice();quad.guess=!s.quad;one(open)};
  function pull(){
    var img=$("big");
    if(quad.guess&&img.naturalWidth){
      var k=FIND/Math.max(img.naturalWidth,img.naturalHeight),c=document.createElement("canvas");c.width=Math.round(img.naturalWidth*k);c.height=Math.round(img.naturalHeight*k);var g=c.getContext("2d");g.drawImage(img,0,0,c.width,c.height);
      try{var found=findPage(g.getImageData(0,0,c.width,c.height).data,c.width,c.height,!covers);quad=found?found.quad.slice():WHOLE.slice()}catch(_){quad=WHOLE.slice()}
    }
    corners();
  }
  function corners(){
    var r=lies($("view"),$("big").naturalWidth||3,$("big").naturalHeight||4),p=put(quad,r),svg=$("trim");
    $("shade").setAttribute("d","M"+r.x+" "+r.y+"h"+r.w+"v"+r.h+"h"+(-r.w)+"Z"+line(p));$("edge").setAttribute("d",line(p));
    Array.prototype.slice.call(svg.querySelectorAll("circle")).forEach(function(c){svg.removeChild(c)});
    for(var i=0;i<4;i++){var dot=document.createElementNS("http://www.w3.org/2000/svg","circle");dot.setAttribute("cx",p[i*2]);dot.setAttribute("cy",p[i*2+1]);dot.setAttribute("r",held===i?18:13);dot.setAttribute("fill","#fff");dot.setAttribute("stroke","#1e3e2b");dot.setAttribute("stroke-width",5);svg.appendChild(dot)}
  }
  function spot(e){var b=$("view").getBoundingClientRect(),r=lies($("view"),$("big").naturalWidth||3,$("big").naturalHeight||4);return[(e.clientX-b.left-r.x)/r.w,(e.clientY-b.top-r.y)/r.h]}
  $("view").addEventListener("pointerdown",function(e){
    if(!quad)return;var p=spot(e),best=.2;held=-1;for(var i=0;i<4;i++){var d=Math.hypot(quad[i*2]-p[0],quad[i*2+1]-p[1]);if(d<best){best=d;held=i}}
    if(held>=0){try{this.setPointerCapture(e.pointerId)}catch(_){}corners()}
  });
  $("view").addEventListener("pointermove",function(e){
    if(!quad||held<0)return;var p=spot(e),next=quad.slice();next[held*2]=Math.min(1,Math.max(0,p[0]));next[held*2+1]=Math.min(1,Math.max(0,p[1]));
    // Corners may not cross: the outline stays a page.
    for(var i=0;i<4;i++){var a=i*2,b=(a+2)%8,c=(a+4)%8;if((next[b]-next[a])*(next[c+1]-next[b+1])-(next[b+1]-next[a+1])*(next[c]-next[b])<.004)return}
    quad=next;corners();
  });
  ["pointerup","pointercancel"].forEach(function(n){$("view").addEventListener(n,function(){if(held>=0){held=-1;if(quad)corners()}})});
  $("trimNo").onclick=function(){quad=null;one(open)};
  $("trimAll").onclick=function(){quad=WHOLE.slice();corners()};
  $("trimYes").onclick=function(){var s=shots[at()],q=quad;if(!s||!q)return;ask(s.id,"trim",{quad:q}).then(function(ok){if(ok){quad=null;one(open)}})};
  window.addEventListener("resize",function(){if(quad)corners()});

  document.addEventListener("visibilitychange",function(){if(document.visibilityState==="visible"&&$("over").hidden&&!closed){if(!track||track.readyState==="ended")start();else{video.play().catch(function(){});keepAwake()}}});
  autoWords();window.onState();listen();start();
})();
`;
