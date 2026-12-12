/**
 * KEY-640: the page the phone opens from the QR code. One self-contained document (no outside files, so it works on a
 * home Wi-Fi with no internet), in Arabic (RTL) or English (LTR) following the phone, with a one-tap switch.
 *
 * The camera button is `<input type=file capture=environment>`: it opens the phone's own camera app and works over
 * plain http, where a live in-page viewfinder (`getUserMedia`) is blocked. Each photo is turned upright, reduced to a
 * 2000 px long edge and re-encoded as JPEG on the phone (this also turns iPhone HEIC into JPEG), then sent from a queue
 * that retries until BagLib accepts it. Status comes back through Server-Sent Events.
 */
import { translations, type TranslationKey } from '../../../renderer/translations';

/** Every string the phone page shows; all live in the central translations. */
export const PHONE_PAGE_KEYS = [
  'phonePageTitle', 'phoneBatch', 'phoneLive', 'phoneOffline', 'phoneStopped', 'phoneThisBook', 'phonePartOfSet', 'phoneSetTitle',
  'phoneSetTitlePlaceholder', 'phoneVolume', 'phoneOfVolumes', 'phoneKeepSet', 'phoneShoot', 'phoneGallery', 'phoneTip', 'phoneSent',
  'phoneNothingYet', 'phoneUploading', 'phoneRetrying', 'phoneAddTitlePage', 'phoneTitlePageAdded', 'phoneCantRead', 'phoneRejected',
  'phoneVolumeShort', 'phoneOtherLanguage', 'phoneUntitled', 'phoneWaiting',
  'scannerStatusQueued', 'scannerStatusReading', 'scannerStatusSearching', 'scannerStatusReady', 'scannerStatusReview',
  'scannerStatusFailed', 'scannerStatusFiled', 'scannerStatusSkipped', 'scannerReadByGemini',
] as const satisfies readonly TranslationKey[];

export type PhoneLanguage = 'ar' | 'en';

/** The phone's first language that BagLib speaks, from Accept-Language; English otherwise. */
export function phoneLanguage(acceptLanguage: string | undefined): PhoneLanguage {
  for (const part of (acceptLanguage ?? '').split(',')) {
    const tag = part.split(';')[0].trim().toLowerCase();
    if (tag.startsWith('ar')) return 'ar';
    if (tag.startsWith('en')) return 'en';
  }
  return 'en';
}

const strings = (lang: PhoneLanguage) => Object.fromEntries(PHONE_PAGE_KEYS.map(key => [key, translations[lang][key]]));

/** `</` inside inline JSON could end the script element early. */
const inlineJson = (value: unknown) => JSON.stringify(value).replace(/</gu, '\\u003c').replace(/[\u2028\u2029]/gu, char => `\\u${char.charCodeAt(0).toString(16)}`);

const escapeHtml = (value: string) => value.replace(/[&<>"']/gu, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] as string);

export function phonePage(options: { nonce: string; acceptLanguage?: string; sessionName: string }): string {
  const lang = phoneLanguage(options.acceptLanguage);
  const text = translations[lang];
  const data = { lang, session: options.sessionName, strings: { ar: strings('ar'), en: strings('en') } };
  const nonce = escapeHtml(options.nonce);
  return `<!doctype html>
<html lang="${lang}" dir="${lang === 'ar' ? 'rtl' : 'ltr'}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="referrer" content="no-referrer">
<meta name="color-scheme" content="light dark">
<meta name="theme-color" content="#0f3d3a">
<title>${escapeHtml(text.phonePageTitle)}</title>
<style nonce="${nonce}">${STYLE}</style>
</head>
<body>
<header class="bar">
  <div class="brand">
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z"/><path d="M4 20.5A2.5 2.5 0 0 1 6.5 18H20v3H6.5A2.5 2.5 0 0 1 4 20.5z"/></svg>
    <div><h1 data-t="phonePageTitle"></h1><p id="batch"></p></div>
  </div>
  <div class="bar-end">
    <span id="link" class="dot" role="status"></span>
    <button id="lang" class="chip" type="button"></button>
  </div>
</header>
<div id="stopped" class="banner" hidden data-t="phoneStopped"></div>
<main>
  <section class="card">
    <h2 data-t="phoneThisBook"></h2>
    <label class="switch"><input id="isSet" type="checkbox" role="switch"><span class="track"><span class="thumb"></span></span><span data-t="phonePartOfSet"></span></label>
    <div id="setFields" class="set" hidden>
      <label class="field"><span data-t="phoneSetTitle"></span><input id="setTitle" dir="auto" autocomplete="off" enterkeyhint="done"></label>
      <div class="vol">
        <label class="field"><span data-t="phoneVolume"></span><input id="volume" inputmode="numeric" autocomplete="off" maxlength="20"></label>
        <span class="of" data-t="phoneOfVolumes"></span>
        <label class="field"><span class="sr" data-t="phoneOfVolumes"></span><input id="total" inputmode="numeric" autocomplete="off" maxlength="3"></label>
      </div>
      <label class="check"><input id="keep" type="checkbox" checked><span data-t="phoneKeepSet"></span></label>
    </div>
  </section>
  <section class="shoot">
    <input id="camera" type="file" accept="image/*" capture="environment" hidden>
    <input id="gallery" type="file" accept="image/*" multiple hidden>
    <input id="imprint" type="file" accept="image/*" capture="environment" hidden>
    <button id="shoot" class="shutter" type="button"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4 7.5 6H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-2.5L15 4z"/><circle cx="12" cy="13" r="3.6"/></svg><span data-t="phoneShoot"></span></button>
    <button id="pick" class="ghost" type="button" data-t="phoneGallery"></button>
    <p class="tip" data-t="phoneTip"></p>
  </section>
  <section>
    <div class="list-head"><h2 data-t="phoneSent"></h2><span id="count" class="muted"></span></div>
    <p id="empty" class="muted" data-t="phoneNothingYet"></p>
    <ul id="list" class="list"></ul>
  </section>
</main>
<div id="toast" class="toast" role="alert" hidden></div>
<script nonce="${nonce}">const BAGLIB=${inlineJson(data)};${SCRIPT}</script>
</body>
</html>`;
}

const STYLE = `
:root{--bg:#f6f3ec;--card:#fffdf8;--ink:#1d2321;--muted:#66706c;--line:#e4ded1;--accent:#0f6b63;--accent-ink:#fff;--ready:#1f7a4a;--review:#a35a00;--fail:#b3261e;--work:#3b5bdb;color-scheme:light dark}
@media (prefers-color-scheme:dark){:root{--bg:#0f1514;--card:#17201e;--ink:#e8efec;--muted:#9aa7a2;--line:#26322f;--accent:#2bb3a3;--accent-ink:#04211e;--ready:#4cc38a;--review:#f0a33a;--fail:#ff8a80;--work:#8ea6ff}}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.6 system-ui,-apple-system,"Segoe UI","Noto Naskh Arabic","Noto Sans Arabic",Tahoma,sans-serif;padding-bottom:env(safe-area-inset-bottom)}
[dir=rtl] body{line-height:1.8}
.bar{position:sticky;top:0;z-index:2;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:calc(10px + env(safe-area-inset-top)) 16px 10px;background:linear-gradient(135deg,#0f3d3a,#145c55);color:#fff;box-shadow:0 2px 12px #0003}
.brand{display:flex;align-items:center;gap:10px;min-width:0}
.brand svg{width:30px;height:30px;flex:none;fill:none;stroke:#f3d38a;stroke-width:1.6;stroke-linejoin:round}
.brand h1{margin:0;font-size:.98rem;line-height:1.4}
.brand p{margin:0;font-size:.8rem;opacity:.85;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:56vw}
.bar-end{display:flex;align-items:center;gap:10px;flex:none}
.dot{display:inline-flex;align-items:center;gap:6px;font-size:.75rem;opacity:.95}
.dot::before{content:"";width:9px;height:9px;border-radius:50%;background:#f0a33a;box-shadow:0 0 0 3px #f0a33a33}
.dot.on::before{background:#4cc38a;box-shadow:0 0 0 3px #4cc38a33}
.chip{border:1px solid #ffffff55;background:#ffffff14;color:#fff;border-radius:999px;padding:4px 12px;font:inherit;font-size:.85rem}
.banner{margin:12px 16px 0;padding:12px 14px;border-radius:14px;background:#b3261e1a;border:1px solid #b3261e55;color:var(--fail)}
main{max-width:640px;margin:0 auto;padding:16px;display:grid;gap:18px}
h2{font-size:1rem;margin:0 0 10px}
.card{background:var(--card);border:1px solid var(--line);border-radius:18px;padding:16px;box-shadow:0 1px 3px #0000000d}
.switch{display:flex;align-items:center;gap:12px;cursor:pointer;min-height:44px}
.switch input{position:absolute;opacity:0;width:1px;height:1px}
.track{flex:none;width:48px;height:28px;border-radius:999px;background:var(--line);position:relative;transition:background .2s}
.thumb{position:absolute;top:3px;inset-inline-start:3px;width:22px;height:22px;border-radius:50%;background:#fff;box-shadow:0 1px 3px #0004;transition:inset-inline-start .2s}
.switch input:checked+.track{background:var(--accent)}
.switch input:checked+.track .thumb{inset-inline-start:23px}
.switch input:focus-visible+.track{outline:3px solid var(--accent);outline-offset:2px}
.set{display:grid;gap:12px;margin-top:12px;padding-top:12px;border-top:1px dashed var(--line)}
.field{display:grid;gap:4px;font-size:.85rem;color:var(--muted)}
.field input{font:inherit;font-size:16px;color:var(--ink);background:var(--bg);border:1px solid var(--line);border-radius:12px;padding:10px 12px;width:100%}
.field input:focus{outline:2px solid var(--accent);border-color:transparent}
.vol{display:grid;grid-template-columns:1fr auto 1fr;align-items:end;gap:10px}
.of{padding-bottom:12px;color:var(--muted)}
.check{display:flex;align-items:center;gap:10px;font-size:.9rem;min-height:40px}
.check input{width:20px;height:20px;accent-color:var(--accent)}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
.shoot{display:grid;gap:10px;text-align:center}
.shutter{display:flex;align-items:center;justify-content:center;gap:12px;width:100%;min-height:76px;border:0;border-radius:22px;background:var(--accent);color:var(--accent-ink);font:inherit;font-size:1.15rem;font-weight:700;box-shadow:0 8px 24px #0f6b6340;cursor:pointer}
.shutter:active{transform:scale(.98)}
.shutter:disabled,.ghost:disabled{opacity:.45;box-shadow:none}
.shutter svg{width:30px;height:30px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linejoin:round}
.ghost{border:1px solid var(--line);background:var(--card);color:var(--ink);border-radius:14px;min-height:46px;font:inherit;cursor:pointer}
.tip{margin:0;font-size:.82rem;color:var(--muted)}
.list-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px}
.muted{color:var(--muted);font-size:.85rem;margin:0}
.list{list-style:none;margin:0;padding:0;display:grid;gap:10px}
.item{display:grid;grid-template-columns:56px 1fr;gap:12px;align-items:center;background:var(--card);border:1px solid var(--line);border-radius:16px;padding:10px}
.cover{width:56px;height:80px;border-radius:8px;object-fit:cover;background:var(--line)}
.meta{min-width:0;display:grid;gap:4px}
.title{font-weight:600;overflow:hidden;text-overflow:ellipsis;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
.sub{font-size:.8rem;color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.row{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
.pill{display:inline-flex;align-items:center;gap:6px;font-size:.75rem;font-weight:600;border-radius:999px;padding:2px 10px;background:color-mix(in srgb,var(--c,var(--muted)) 15%,transparent);color:var(--c,var(--muted))}
.pill.work{--c:var(--work)}.pill.ready{--c:var(--ready)}.pill.review{--c:var(--review)}.pill.fail{--c:var(--fail)}
.pill.work::before{content:"";width:8px;height:8px;border-radius:50%;border:2px solid currentColor;border-inline-end-color:transparent;animation:spin 1s linear infinite}
.tag{font-size:.72rem;color:var(--muted);border:1px solid var(--line);border-radius:999px;padding:1px 8px}
.link{border:0;background:none;color:var(--accent);font:inherit;font-size:.8rem;font-weight:600;padding:4px 0;cursor:pointer}
.toast{position:fixed;inset-inline:16px;bottom:calc(16px + env(safe-area-inset-bottom));z-index:3;background:#1d2321;color:#fff;border-radius:14px;padding:12px 14px;box-shadow:0 8px 24px #0005}
@keyframes spin{to{transform:rotate(360deg)}}
@media (min-width:720px){main{padding:24px}.shutter{min-height:84px}}
`;

/** Plain ES2019 so older phone browsers run it; no outside files. */
const SCRIPT = `
(function(){
"use strict";
var base=location.pathname.replace(/\\/+$/,"");
var lang=BAGLIB.lang, S=BAGLIB.strings;
var $=function(id){return document.getElementById(id)};
var items={}, order=[], jobs=[], sending=false, stopped=false, toastTimer=0;
function t(key,vars){var s=S[lang][key]||S.en[key]||key;if(vars)for(var k in vars)s=s.split("{"+k+"}").join(vars[k]);return s}
function applyLang(){
  document.documentElement.lang=lang;document.documentElement.dir=lang==="ar"?"rtl":"ltr";
  document.title=t("phonePageTitle");
  var nodes=document.querySelectorAll("[data-t]");for(var i=0;i<nodes.length;i++)nodes[i].textContent=t(nodes[i].getAttribute("data-t"));
  $("setTitle").placeholder=t("phoneSetTitlePlaceholder");$("lang").textContent=t("phoneOtherLanguage");
  $("batch").textContent=t("phoneBatch",{name:BAGLIB.session});setLink(linkOn);render();
}
var linkOn=false;
function setLink(on){linkOn=on;var el=$("link");el.className="dot"+(on?" on":"");el.textContent=on?t("phoneLive"):t("phoneOffline")}
function toast(msg){var el=$("toast");el.textContent=msg;el.hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(function(){el.hidden=true},4000)}
function id(){var a=new Uint8Array(12);(crypto||window.msCrypto).getRandomValues(a);return Array.prototype.map.call(a,function(b){return("0"+b.toString(16)).slice(-2)}).join("")}
var STATUS={queued:["scannerStatusQueued","work"],reading:["scannerStatusReading","work"],searching:["scannerStatusSearching","work"],ready:["scannerStatusReady","ready"],review:["scannerStatusReview","review"],failed:["scannerStatusFailed","fail"],filed:["scannerStatusFiled","ready"],skipped:["scannerStatusSkipped",""]};
function el(tag,cls,text){var e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e}
function render(){
  var list=$("list");list.textContent="";
  var cards=[];
  for(var i=0;i<jobs.length;i++)if(jobs[i].kind==="photo"&&!jobs[i].itemId)cards.push({job:jobs[i]});
  for(var j=order.length-1;j>=0;j--)cards.push({item:items[order[j]]});
  $("empty").hidden=cards.length>0;
  $("count").textContent=order.length?String(order.length):"";
  cards.forEach(function(card){
    var li=el("li","item"), img=el("img","cover");img.alt="";
    var preview=card.job?card.job.preview:(items[card.item.id]&&items[card.item.id].preview);
    if(preview)img.src=preview;li.appendChild(img);
    var meta=el("div","meta");
    if(card.job){
      meta.appendChild(el("div","title",t("phoneUntitled")));
      var row=el("div","row");row.appendChild(el("span","pill work",card.job.retry?t("phoneRetrying"):t("phoneUploading")));meta.appendChild(row);
    }else{
      var it=card.item, title=el("bdi","title",it.title||t("phoneUntitled"));meta.appendChild(title);
      if(it.author){var sub=el("div","sub");sub.appendChild(el("bdi",null,it.author));meta.appendChild(sub)}
      var r=el("div","row"), st=STATUS[it.status]||["scannerStatusQueued","work"];r.appendChild(el("span","pill "+st[1],t(st[0])));
      if(it.seriesTitle||it.volumeNumber){var tag=el("span","tag");if(it.seriesTitle)tag.appendChild(el("bdi",null,it.seriesTitle+" "));if(it.volumeNumber)tag.appendChild(document.createTextNode(t("phoneVolumeShort",{n:it.volumeNumber})));r.appendChild(tag)}
      if(it.readBy==="gemini")r.appendChild(el("span","tag",t("scannerReadByGemini")));
      if(it.hasImprint)r.appendChild(el("span","tag",t("phoneTitlePageAdded")));
      meta.appendChild(r);
      if(it.status!=="filed"&&it.status!=="skipped"){var b=el("button","link",t("phoneAddTitlePage"));b.type="button";b.onclick=function(){imprintFor=it.id;$("imprint").click()};meta.appendChild(b)}
    }
    li.appendChild(meta);list.appendChild(li);
  });
}
function update(item){if(!items[item.id]){order.push(item.id);items[item.id]=item}else{var p=items[item.id].preview;items[item.id]=item;item.preview=p}render()}
function prepare(file){
  return new Promise(function(resolve,reject){
    var url=URL.createObjectURL(file), img=new Image();
    img.onload=function(){
      var w=img.naturalWidth,h=img.naturalHeight,scale=Math.min(1,2000/Math.max(w,h));
      var c=document.createElement("canvas");c.width=Math.max(1,Math.round(w*scale));c.height=Math.max(1,Math.round(h*scale));
      var g=c.getContext("2d");g.imageSmoothingQuality="high";g.drawImage(img,0,0,c.width,c.height);URL.revokeObjectURL(url);
      c.toBlob(function(blob){blob?resolve(blob):reject(new Error("encode"))},"image/jpeg",0.9);
    };
    img.onerror=function(){URL.revokeObjectURL(url);reject(new Error("decode"))};
    img.src=url;
  });
}
function options(){
  if(!$("isSet").checked)return {};
  var o={seriesTitle:$("setTitle").value.trim(),volumeNumber:$("volume").value.trim()};
  var total=parseInt($("total").value,10);if(total>0)o.totalVolumes=total;return o;
}
function afterShot(){
  if(!$("isSet").checked)return;
  if(!$("keep").checked){$("isSet").checked=false;$("setFields").hidden=true;$("setTitle").value="";$("volume").value="";$("total").value="";return}
  var v=parseInt($("volume").value,10);if(v>0){var total=parseInt($("total").value,10);if(!(total>0)||v<total)$("volume").value=String(v+1)}
}
function queue(files,kind,itemId){
  Array.prototype.forEach.call(files,function(file){
    var job={uploadId:id(),kind:kind,itemId:itemId,options:kind==="photo"?options():{},retry:0,file:file};
    jobs.push(job);
    if(kind==="photo")afterShot();
    prepare(file).then(function(blob){job.blob=blob;job.preview=URL.createObjectURL(blob);render();pump()},function(){jobs.splice(jobs.indexOf(job),1);toast(t("phoneCantRead"));render()});
  });
  render();
}
function pump(){
  if(sending||stopped)return;
  var job=null;for(var i=0;i<jobs.length;i++)if(jobs[i].blob&&!jobs[i].wait){job=jobs[i];break}
  if(!job)return;
  sending=true;
  var path=job.kind==="photo"?"/photo":"/imprint/"+encodeURIComponent(job.itemId);
  fetch(base+path,{method:"POST",body:job.blob,headers:{"Content-Type":"image/jpeg","X-Upload-Id":job.uploadId,"X-Scan-Options":encodeURIComponent(JSON.stringify(job.options))},cache:"no-store"})
  .then(function(res){
    if(res.status===404){stop();throw null}
    if(res.ok)return res.json().then(function(item){
      jobs.splice(jobs.indexOf(job),1);
      if(job.kind==="photo"){job.itemId=item.id;update(item);items[item.id].preview=job.preview}else{update(item);toast(t("phoneTitlePageAdded"))}
      render();
    });
    if(res.status===429||res.status>=500)throw new Error("retry");
    jobs.splice(jobs.indexOf(job),1);toast(t("phoneRejected"));render();
  })
  .catch(function(error){
    if(error===null)return;
    job.retry++;job.wait=true;render();
    setTimeout(function(){job.wait=false;pump()},Math.min(30000,1500*Math.pow(2,Math.min(job.retry,5))));
  })
  .then(function(){sending=false;pump()});
}
function stop(){stopped=true;$("link").hidden=true;$("stopped").hidden=false;$("shoot").disabled=true;$("pick").disabled=true;if(source)source.close()}
var source=null;
function listen(){
  if(stopped||!window.EventSource)return;
  source=new EventSource(base+"/events");
  source.onopen=function(){setLink(true)};
  source.addEventListener("item",function(e){try{update(JSON.parse(e.data))}catch(_){}});
  source.addEventListener("stopped",stop);
  source.onerror=function(){setLink(false);refresh()};
}
function refresh(){
  fetch(base+"/state",{cache:"no-store"}).then(function(res){
    if(res.status===404){stop();return}
    return res.json().then(function(state){BAGLIB.session=state.session;$("batch").textContent=t("phoneBatch",{name:state.session});state.items.forEach(update);setLink(true)});
  }).catch(function(){setLink(false)});
}
var imprintFor=null;
$("lang").onclick=function(){lang=lang==="ar"?"en":"ar";applyLang()};
$("isSet").onchange=function(){$("setFields").hidden=!this.checked;if(this.checked&&!$("volume").value)$("volume").value="1"};
$("shoot").onclick=function(){$("camera").click()};
$("pick").onclick=function(){$("gallery").click()};
$("camera").onchange=function(){queue(this.files,"photo");this.value=""};
$("gallery").onchange=function(){queue(this.files,"photo");this.value=""};
$("imprint").onchange=function(){if(imprintFor)queue(this.files,"imprint",imprintFor);imprintFor=null;this.value=""};
document.addEventListener("visibilitychange",function(){if(document.visibilityState==="visible"){refresh();pump()}});
window.addEventListener("online",pump);
window.addEventListener("beforeunload",function(e){if(jobs.length){e.preventDefault();e.returnValue=""}});
applyLang();refresh();listen();
})();
`;
