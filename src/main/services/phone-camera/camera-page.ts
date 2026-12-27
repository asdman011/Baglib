/**
 * KEY-787: what the phone shows. Two small self-contained pages (no outside files, so they work without internet), in the
 * phone's own language: the notice before the one warning, and the camera, which takes a photo by itself when a page lies
 * still inside the green outline. Photos wait here until the computer has them.
 */
import { translations, type TranslationKey } from '../../../renderer/translations';
import { FIND_EDGE, findPage } from '../../../shared/page-finder';
import { phoneLanguage, type PhoneLanguage } from '../book-scanner/phone-page';
import type { CameraPage } from './camera-link';

export const CAMERA_PAGE_KEYS = [
  'phoneCamTitle', 'phoneCamWarnTitle', 'phoneCamWarnText', 'phoneCamChromeOne', 'phoneCamChromeTwo', 'phoneCamFirefoxTwo', 'phoneCamSafariOne', 'phoneCamSafariTwo',
  'phoneCamAllow', 'phoneCamOpen', 'phoneCamChoose', 'phoneCamPage', 'phoneCamBook', 'phoneCamTitlePage', 'phoneCamTitleWhy', 'phoneCamTitleHelp', 'phoneCamAutoOn', 'phoneCamAutoOff',
  'phoneCamHold', 'phoneCamFindPage', 'phoneCamFindBook', 'phoneCamNextPage', 'phoneCamNextBook', 'phoneCamTap', 'phoneCamTake', 'phoneCamDone', 'phoneCamSent', 'phoneCamGoOn', 'phoneCamSending',
  'phoneCamStay', 'phoneCamMore', 'phoneCamMorePhotos', 'phoneCamWaiting', 'phoneCamClosed', 'phoneCamClosedText', 'phoneCamRefused', 'phoneCamRefusedText', 'phoneCamCant',
] as const satisfies readonly TranslationKey[];

const inlineJson = (value: unknown) => JSON.stringify(value).replace(/</gu, '\\u003c').replace(/[\u2028\u2029]/gu, char => `\\u${char.charCodeAt(0).toString(16)}`);
const safe = (value: string) => value.replace(/[&<>"']/gu, char => `&#${char.charCodeAt(0)};`);

export function cameraPage(which: CameraPage, options: { nonce: string; acceptLanguage?: string; mode: 'pages' | 'covers'; camera: string; plain: string }): string {
  const lang: PhoneLanguage = phoneLanguage(options.acceptLanguage), text = translations[lang], nonce = safe(options.nonce);
  const t = (key: typeof CAMERA_PAGE_KEYS[number]) => safe(text[key]);
  const data = { lang, mode: options.mode, camera: options.camera, words: Object.fromEntries(CAMERA_PAGE_KEYS.map(key => [key, text[key]])) };
  const phone = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="2" width="14" height="20" rx="2"/><path d="M12 18h.01"/></svg>';
  const over = `<section id="over" class="notice" hidden><div class="brand">${phone}BagLib</div><h1 id="overTitle" tabindex="-1"></h1><p id="overText"></p><div class="foot"><button id="more" class="main" type="button"></button><button id="instead" class="ghost" type="button" hidden>${t('phoneCamChoose')}</button></div></section>`;
  const body = which === 'welcome'
    ? `<section id="first" class="notice" hidden><div class="brand">${phone}BagLib</div><h1>${t('phoneCamWarnTitle')}</h1><p>${t('phoneCamWarnText')}</p><ol id="steps"></ol><div class="foot"><a class="main" id="go" href="${safe(options.camera)}">${t('phoneCamOpen')}</a><button id="choose" class="ghost" type="button">${t('phoneCamChoose')}</button></div></section>${over}`
    : `<main id="cam"><video id="video" playsinline muted autoplay></video><svg id="sight" aria-hidden="true"><path id="mark"/></svg><div id="flash"></div>
<header><b id="number" role="status"></b><button id="auto" type="button" aria-pressed="true"></button></header>
<div id="why" role="tooltip" hidden>${t('phoneCamTitleWhy')}</div>
<footer><div class="hint"><span id="hint"></span>${options.mode === 'covers' ? `<button id="title" type="button" aria-pressed="false" hidden><i>+</i>${t('phoneCamTitlePage')}</button><button id="info" type="button" aria-label="${t('phoneCamTitleHelp')}" aria-expanded="false" hidden>i</button>` : ''}</div>
<div class="row"><div class="got"><canvas id="last" width="80" height="108" hidden></canvas><b id="count"></b></div><button id="shoot" type="button" aria-label="${t('phoneCamTake')}"></button><div class="end"><button id="done" type="button">${t('phoneCamDone')}</button></div></div></footer></main>${over}`;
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
#cam{position:fixed;inset:0;background:#0a0e10;color:#fff;overflow:hidden;user-select:none;-webkit-user-select:none}
#video,#sight{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}#mark{fill:rgba(143,208,168,.16);stroke:#8fd0a8;stroke-width:4;stroke-linejoin:round;opacity:0;transition:opacity .15s}
#flash{position:absolute;inset:0;background:#fff;opacity:0;pointer-events:none}#flash.on{animation:flash .28s ease-out}@keyframes flash{from{opacity:.75}to{opacity:0}}
header{position:absolute;inset-inline:0;top:0;padding:calc(20px + env(safe-area-inset-top)) 20px 14px;background:rgba(10,14,16,.72);display:flex;align-items:center;justify-content:space-between;gap:12px}
#number{font-size:18px}#auto{min-height:44px;padding:0 16px;border-radius:14px;border:1.5px solid #ffffff80;background:none;color:#fff;font-size:15px;font-weight:700}#auto[aria-pressed=true]{border-color:#8fd0a8;color:#8fd0a8}
footer{position:absolute;inset-inline:0;bottom:0;min-height:208px;padding:12px 20px calc(24px + env(safe-area-inset-bottom));background:rgba(10,14,16,.86);display:flex;flex-direction:column;justify-content:space-between;gap:12px}
.hint{min-height:44px;display:flex;align-items:center;justify-content:center;gap:8px;font-size:16px;text-align:center}
.row{display:grid;grid-template-columns:1fr auto 1fr;align-items:center}.got{display:flex;align-items:center;gap:10px;font-size:20px}#last{width:40px;height:54px;border-radius:5px;background:#fff}
#shoot{width:80px;height:80px;border-radius:50%;border:5px solid #fff;background:#8fd0a8;padding:0}#shoot:active{transform:scale(.94)}#shoot:disabled{opacity:.5}
.end{display:flex;justify-content:flex-end}#done{min-height:48px;padding:0 20px;border:0;border-radius:14px;background:#fff;color:#1e3e2b;font-weight:700;font-size:17px}
#title{display:inline-flex;align-items:center;gap:8px;min-height:44px;padding:0 16px;border-radius:12px;border:1.5px solid #fff;background:none;color:#fff;font-weight:700}#title i{font-style:normal;font-size:20px;line-height:1}#title[aria-pressed=true]{background:#8fd0a8;border-color:#8fd0a8;color:#10261a}
#info{width:44px;height:44px;border:0;background:none;color:#8fd0a8;font:italic 700 17px Georgia,serif;position:relative}#info::before{content:"";position:absolute;inset:10px;border:2px solid currentColor;border-radius:50%}
#why{position:absolute;inset-inline:20px;bottom:calc(216px + env(safe-area-inset-bottom));padding:14px 16px;border-radius:14px;background:#f8f6f0;color:#2c221a;font-size:15px}
@media (orientation:landscape) and (max-height:520px){footer{min-height:0;inset-inline:auto 0;top:0;width:190px;padding-top:80px}.row{grid-template-columns:1fr;justify-items:center;gap:12px}header{inset-inline-end:190px}#why{bottom:16px;inset-inline-end:206px}}
@media (prefers-reduced-motion:reduce){#flash.on{animation:none}}
`;

/** Plain ES2019. The queue of photos, the words and the news from the computer. */
const SHARED = `
var base=location.pathname.replace(/\\/+$/,""),W=BAGLIB.words,covers=BAGLIB.mode==="covers";
var $=function(id){return document.getElementById(id)};
var jobs=[],sending=false,closed=false,online=true,count=0,again=null,source=null,toastTimer=0,lastId=null,sent=0;
function num(n){return BAGLIB.lang==="ar"?String(n).replace(/[0-9]/g,function(d){return String.fromCharCode(1632+Number(d))}):String(n)}
function say(key,n){return W[key].split("{n}").join(n==null?"":num(n))}
function toast(text){var el=$("toast");el.textContent=text;el.hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(function(){el.hidden=true},4000)}
function newId(){var a=new Uint8Array(12);crypto.getRandomValues(a);return Array.prototype.map.call(a,function(b){return("0"+b.toString(16)).slice(-2)}).join("")}
function waiting(){return jobs.length}
function changed(){if(window.onState)window.onState();if(!$("over").hidden&&!closed&&!window.refused)showEnd()}
function add(blob,about){var job={id:newId(),blob:blob,about:about,tries:0};jobs.push(job);changed();pump();return job}
function pump(){
  if(sending||closed||!jobs.length)return;
  var job=jobs[0];sending=true;
  var about=Object.assign({},job.about);
  if(about.title){if(!lastId){about.title=false}else about.again=lastId}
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
  source.addEventListener("state",function(e){try{var s=JSON.parse(e.data);count=s.count;again=s.again;online=true;changed();pump()}catch(_){}});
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
  steps.concat(W.phoneCamAllow).forEach(function(step,i){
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

/** The live camera. A photo is taken when the outline has been still for a moment and the page is not the one just taken. */
const CAMERA = `
(function(){
  var video=$("video"),track=null,taker=null,auto=true,busy=false,title=false,running=false,awake=null;
  var small=document.createElement("canvas"),ctx=small.getContext("2d",{willReadFrequently:true});
  var before=null,still=0,lost=0,taken=null,moved=true,lastLook=null,shown=0;
  window.moreWords=function(){return W.phoneCamMore};
  function number(){var pending=jobs.filter(function(j){return !j.about.title&&!j.about.again}).length;return again?again.number:count+pending+1}
  window.onState=function(){
    $("number").textContent=title?W.phoneCamTitlePage:say(covers?"phoneCamBook":"phoneCamPage",number());
    var got=again?count:number()-1;$("count").textContent=got?num(got):"";
    if($("title")){var has=got>0;$("title").hidden=!has;$("info").hidden=!has;$("hint").hidden=has&&!title&&!hintNow;$("title").setAttribute("aria-pressed",String(title))}
    if(!online&&jobs.length)hint("phoneCamWaiting");
  };
  window.onClosed=stopCamera;
  var hintNow="";
  function hint(key){if(!online&&jobs.length)key="phoneCamWaiting";var word=key?W[key]:"";if(hintNow===key)return;hintNow=key;$("hint").textContent=word;if($("title"))$("hint").hidden=!key||(key!=="phoneCamWaiting"&&!title&&!$("title").hidden)}
  function autoWords(){$("auto").textContent=auto?W.phoneCamAutoOn:W.phoneCamAutoOff;$("auto").setAttribute("aria-pressed",String(auto))}
  function start(){
    if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia){refuse();return}
    navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:"environment"},width:{ideal:3840},height:{ideal:2160}}}).then(function(stream){
      window.refused=false;$("over").hidden=true;$("instead").hidden=true;
      video.srcObject=stream;track=stream.getVideoTracks()[0];track.onended=function(){if(running){running=false;start()}};
      try{taker=window.ImageCapture?new ImageCapture(track):null}catch(_){taker=null}
      try{track.applyConstraints({advanced:[{focusMode:"continuous"}]}).catch(function(){})}catch(_){}
      return video.play();
    }).then(function(){running=true;before=null;still=0;moved=true;keepAwake();look()},refuse);
  }
  function refuse(){running=false;window.refused=true;over(W.phoneCamRefused,W.phoneCamRefusedText,W.phoneCamOpen);$("instead").hidden=false}
  function stopCamera(){running=false;if(video.srcObject)video.srcObject.getTracks().forEach(function(one){one.onended=null;one.stop()});video.srcObject=null;if(awake){awake.release().catch(function(){});awake=null}}
  function keepAwake(){if(navigator.wakeLock)navigator.wakeLock.request("screen").then(function(lock){awake=lock},function(){})}
  /** From shares of the photo to places on the screen: the picture covers the screen and is cut at two sides. */
  function onScreen(q){var w=innerWidth,h=innerHeight,k=Math.max(w/video.videoWidth,h/video.videoHeight),dx=(w-video.videoWidth*k)/2,dy=(h-video.videoHeight*k)/2;return q.map(function(v,i){return i%2?dy+v*video.videoHeight*k:dx+v*video.videoWidth*k})}
  function draw(q){var mark=$("mark");if(!q){mark.style.opacity=0;return}var p=onScreen(q);mark.setAttribute("d","M"+p[0]+" "+p[1]+"L"+p[2]+" "+p[3]+"L"+p[4]+" "+p[5]+"L"+p[6]+" "+p[7]+"Z");mark.style.opacity=1}
  function grey(data){var out=new Float32Array(32*32),w=small.width,h=small.height,n=new Float32Array(32*32);for(var y=0;y<h;y+=2)for(var x=0;x<w;x+=2){var i=(y*w+x)*4,k=(y*32/h|0)*32+(x*32/w|0);out[k]+=data[i]*.3+data[i+1]*.59+data[i+2]*.11;n[k]++}for(var j=0;j<out.length;j++)out[j]/=n[j]||1;return out}
  /** The page itself as a small even grid, to tell whether it is the one that was just taken. */
  function grid(data,q){var out=new Float32Array(40*56),sum=0,w=small.width,h=small.height;for(var r=0;r<56;r++)for(var c=0;c<40;c++){var u=(c+.5)/40,v=(r+.5)/56,x=((q[0]*(1-u)+q[2]*u)*(1-v)+(q[6]*(1-u)+q[4]*u)*v)*w|0,y=((q[1]*(1-u)+q[3]*u)*(1-v)+(q[7]*(1-u)+q[5]*u)*v)*h|0,i=(Math.min(h-1,y)*w+Math.min(w-1,x))*4,g=data[i]*.3+data[i+1]*.59+data[i+2]*.11;out[r*40+c]=g;sum+=g}var mean=sum/out.length,size=0;for(var k=0;k<out.length;k++){out[k]-=mean;size+=out[k]*out[k]}size=Math.sqrt(size)||1;for(var m=0;m<out.length;m++)out[m]/=size;return out}
  function alike(a,b){var s=0;for(var i=0;i<a.length;i++)s+=a[i]*b[i];return s}
  function apart(a,b){var s=0;for(var i=0;i<a.length;i++)s+=Math.abs(a[i]-b[i]);return s/a.length}
  function look(){
    if(!running)return;
    if(video.videoWidth&&!busy&&$("over").hidden&&!document.hidden){
      var k=FIND/Math.max(video.videoWidth,video.videoHeight);small.width=Math.round(video.videoWidth*k);small.height=Math.round(video.videoHeight*k);
      ctx.drawImage(video,0,0,small.width,small.height);
      var data=ctx.getImageData(0,0,small.width,small.height).data,found=findPage(data,small.width,small.height),view=grey(data);
      if(taken&&!moved&&(!found||apart(view,taken.view)>9))moved=true;
      if(found&&found.sure>=.55){
        lost=0;var q=found.quad,far=before?Math.max.apply(null,q.map(function(v,i){return Math.abs(v-before[i])})):1;
        // Small shaking of the outline is smoothed; a real movement is followed at once.
        q=before&&far<.05?q.map(function(v,i){return before[i]*.5+v*.5}):q;
        still=far<.022&&(!lastLook||apart(view,lastLook)<5)?still+1:0;before=q;draw(q);
        if(!auto)hint("phoneCamTap");
        else if(taken&&!moved)hint(title?"phoneCamTitlePage":covers?"phoneCamNextBook":"phoneCamNextPage");
        else if(found.cut){still=0;hint(covers&&!title?"phoneCamFindBook":"phoneCamFindPage")}
        else{hint("phoneCamHold");if(still>=5){if(taken&&taken.grid&&alike(taken.grid,grid(data,q))>.93){still=0;hint(covers?"phoneCamNextBook":"phoneCamNextPage")}else shoot(q)}}
      }else{still=0;if(++lost>3){before=null;draw(null);hint(auto?(covers&&!title?"phoneCamFindBook":"phoneCamFindPage"):"phoneCamTap")}}
      lastLook=view;
    }
    setTimeout(look,110);
  }
  function frame(){return new Promise(function(resolve,reject){var c=document.createElement("canvas");c.width=video.videoWidth;c.height=video.videoHeight;c.getContext("2d").drawImage(video,0,0);c.toBlob(function(b){b?resolve(b):reject(new Error("encode"))},"image/jpeg",.92)})}
  function photo(){
    // A real photo has far more detail than a picture of the video; some phones cannot take one and give the video's.
    if(!taker||Math.max(video.videoWidth,video.videoHeight)>=3000)return frame();
    return Promise.race([taker.takePhoto(),new Promise(function(_,no){setTimeout(no,5000)})]).then(function(b){return b&&b.type==="image/jpeg"&&b.size>1000?b:frame()},function(){taker=null;return frame()});
  }
  function shoot(q){
    if(busy||!video.videoWidth||!running)return;busy=true;$("shoot").disabled=true;
    var data=ctx.getImageData(0,0,small.width,small.height).data;
    taken={view:grey(data),grid:q?grid(data,q):null};moved=false;still=0;
    var box=q?[Math.min(q[0],q[6]),Math.min(q[1],q[3]),Math.max(q[2],q[4]),Math.max(q[5],q[7])]:[0,0,1,1],vw=video.videoWidth,vh=video.videoHeight,pic=$("last");
    if(!title){pic.getContext("2d").drawImage(video,box[0]*vw,box[1]*vh,(box[2]-box[0])*vw,(box[3]-box[1])*vh,0,0,pic.width,pic.height);pic.hidden=false}
    $("flash").className="";void $("flash").offsetWidth;$("flash").className="on";if(navigator.vibrate)navigator.vibrate(30);
    var about={quad:q||undefined,again:again&&!title?again.id:undefined,title:title};if(again&&!title)again=null;
    photo().then(function(blob){title=false;add(blob,about)},function(){toast(W.phoneCamCant)}).then(function(){busy=false;$("shoot").disabled=false;window.onState()});
  }
  $("shoot").onclick=function(){shoot(before)};
  $("auto").onclick=function(){auto=!auto;autoWords();still=0};
  $("done").onclick=function(){stopCamera();showEnd()};
  $("more").onclick=function(){$("over").hidden=true;start()};
  if($("title")){$("title").onclick=function(){title=!title;taken=null;moved=true;still=0;window.onState()};$("info").onclick=function(){var open=$("why").hidden;$("why").hidden=!open;this.setAttribute("aria-expanded",String(open))}}
  document.addEventListener("visibilitychange",function(){if(document.visibilityState==="visible"&&$("over").hidden&&!closed){if(!track||track.readyState==="ended")start();else{video.play().catch(function(){});keepAwake()}}});
  autoWords();window.onState();listen();start();
})();
`;
