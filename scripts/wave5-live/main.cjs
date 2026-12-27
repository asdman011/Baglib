const {app,dialog,shell}=require('electron');
const fs=require('node:fs');
const path=require('node:path');
const http=require('node:http');
const assert=require('node:assert/strict');
const Database=require('better-sqlite3');
const directory=process.env.BAGLIB_WAVE5_LIVE_DIR;
app.setPath('userData',directory);
const opened=[];
shell.openExternal=async url=>{opened.push(url);};
dialog.showSaveDialog=async(_,options)=>({canceled:false,filePath:path.join(directory,path.basename((options||_).defaultPath))});
const pause=duration=>new Promise(resolve=>setTimeout(resolve,duration));
const labels={
  ar:{nav:'المسارات',name:'اسم المسار',template:'قالب',create:'إنشاء المسار',linkTitle:'عنوان الرابط',linkUrl:'عنوان الموقع',addLink:'إضافة رابط',pin:'تثبيت',step:'خطوة جديدة',addStep:'إضافة خطوة',bib:'تصدير BibTeX',md:'تصدير قائمة مراجع',ai:'موضوع المنهج',draft:'مسودة بالذكاء الاصطناعي',search:'مركز الاكتشاف والبحث',sources:'القرآن والسنة والشعر',quran:'القرآن الكريم',frequency:'تكرار الألفاظ',sunnah:'السنة النبوية',insights:'الموضوعات والإحصاءات',subjects:'ابحث في الموضوعات',stats:'الإحصاءات',beside:'بجوار الحديث',kinds:['مشروع بحث','منهج دراسي'],down:'نقل لأسفل',islamweb:'إسلام ويب',freqSearch:'ابحث عن جذر أو لفظ'},
  en:{nav:'Pathways',name:'Pathway name',template:'Template',create:'Create pathway',linkTitle:'Link title',linkUrl:'Web address',addLink:'Add link',pin:'Pin',step:'New step',addStep:'Add step',bib:'Export BibTeX',md:'Export reference list',ai:'Curriculum subject',draft:'Draft with AI',search:'Discovery Hub',sources:'Quran, Sunnah and poetry',quran:'Quran',frequency:'Word frequency',sunnah:'Sunnah',insights:'Subjects and statistics',subjects:'Search subjects',stats:'Statistics',beside:'Beside the hadith',kinds:['Research project','Curriculum'],down:'Move down',islamweb:'Islamweb',freqSearch:'Search a root or lemma'},
};
const outline='# البداية\nقراءة المقدمة\n# التعمق\nدراسة المسائل';
const stub=http.createServer((request,response)=>{
  let body='';request.on('data',chunk=>{body+=chunk;});
  request.on('end',()=>{
    const fail=body.includes('stub-fail');
    response.setHeader('Content-Type','application/json');
    response.end(JSON.stringify({message:{content:fail?'# heading only':outline},models:[]}));
  });
});
let started=false;
app.on('browser-window-created',(_,owner)=>{
  if(started)return;started=true;
  const evaluate=code=>owner.webContents.executeJavaScript(code,true).catch(error=>{throw new Error(`${error.message}: ${code.slice(0,200)}`);});
  owner.webContents.on('did-finish-load', () => { evaluate("window.electronAPI?.settings.set('onboarding.v1',{seen:true})").catch(() => {}); });
  const until=async(code,tries=200)=>{for(let index=0;index<tries;index++){try{if(await evaluate(code))return;}catch{}await pause(300);}throw new Error(`Timed out: ${code}\n${await evaluate("document.body.innerText.slice(-2200)")}`);};
  const press=(text,selector='button')=>evaluate(`(()=>{const items=[...document.querySelectorAll(${JSON.stringify(selector)})];const item=items.find(b=>b.textContent.trim()===${JSON.stringify(text)}||b.getAttribute('aria-label')===${JSON.stringify(text)});if(!item)throw new Error('no button '+${JSON.stringify(text)});item.click();})()`);
  const fill=(label,value)=>evaluate(`(()=>{const element=[...document.querySelectorAll('input,textarea,select')].find(item=>item.getAttribute('aria-label')===${JSON.stringify(label)});if(!element)throw new Error('no field '+${JSON.stringify(label)});const proto=element.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:element.tagName==='SELECT'?HTMLSelectElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(element,${JSON.stringify(value)});element.dispatchEvent(new Event(element.tagName==='SELECT'?'change':'input',{bubbles:true}));})()`);
  const menu = async (selector, action) => {
    await evaluate(`(() => { const item = document.querySelector(${JSON.stringify(selector)}); item.scrollIntoView({block:'center'}); const r = item.getBoundingClientRect(); item.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:r.x+r.width/2,clientY:r.y+r.height/2})); })()`);
    await until(`!!document.querySelector('[data-menu-action="${action}"]')`);
    await evaluate(`document.querySelector('[data-menu-action="${action}"]').click()`);
  };
  // KEY-754: templates, the own outline and the AI draft live in the New pathway dialog.
  const templates = async () => {
    await evaluate("window.dispatchEvent(new CustomEvent('baglib:new-pathway'))");await until("!!document.querySelector('[data-pathway-more-plan]')");await pause(400);await click('[data-pathway-more-plan]');
    await until('!!document.querySelector("[data-pathway-create] [data-template-card=research]")');
  };
  const click = selector => evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const setField = (selector, value) => evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  const more = async action => { await click('[data-pathway-more]'); await until(`!!document.querySelector('[data-menu-action="${action}"]')`); await click(`[data-menu-action="${action}"]`); };
  const fileAppears = async file => { for (let index = 0; index < 50 && !fs.existsSync(file); index++) await pause(200); assert.ok(fs.existsSync(file), 'exported ' + file); };
  const shot=async name=>{await pause(500);owner.webContents.invalidate();await pause(300);await fs.promises.writeFile(path.join(directory,`${name}.png`),(await owner.webContents.capturePage()).toPNG());};
  const noOverflow=async()=>assert.ok(await evaluate('document.documentElement.scrollWidth<=window.innerWidth+1'),'page overflows sideways');
  (async()=>{
    await new Promise(resolve=>stub.listen(0,'127.0.0.1',resolve));
    await until('!!window.electronAPI?.pathways && !!document.querySelector("[data-app-shell]")');
    const db=new Database(path.join(directory,'data','baglib.db'));
    db.prepare("INSERT INTO app_settings(key,value,updated_at) VALUES('ai_settings',?,datetime('now'))").run(JSON.stringify({enabled:true,provider:'ollama',ollamaModel:'stub',ollamaEndpoint:`http://127.0.0.1:${stub.address().port}`}));
    db.prepare("INSERT INTO work(id,title) VALUES('wave5-book','فتح الباري')").run();db.close();
    const results=[];
    for(const language of ['ar','en']){
      const L=labels[language];const result={language};
      owner.setContentSize(1280,900);
      await evaluate(`localStorage.setItem('baglib-lang','${language}')`);await owner.loadURL('http://localhost:3000');
      await until('!!window.electronAPI?.pathways && !!document.querySelector("[data-app-shell]")');
      await evaluate("window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");await pause(1500);

      console.log('STAGE', language, 'pathways');
      // KEY-248 and KEY-249 through the real view
      await evaluate("document.querySelector('[data-nav-item=pathways]').click()");await until('!!document.querySelector("[data-pathways-space]")');await templates();await click('[data-template-use=research]');
      assert.equal(await evaluate("document.querySelector('[data-pathway-create]').dir"),language==='ar'?'rtl':'ltr');
      await setField('[data-pathway-name]',`بحث ${language}`);
      await click('[data-pathway-create-submit]');await until(`document.querySelector('[data-pathway-title]')?.textContent===${JSON.stringify(`بحث ${language}`)}`);
      const list=await evaluate('window.electronAPI.pathways.list()');
      const research=list.find(item=>item.name===`بحث ${language}`);assert.equal(research.kind,'research');assert.equal(research.steps,8);
      await evaluate(`window.electronAPI.pathways.addItem({pathwayId:'${research.id}',section:'',kind:'link',url:'https://example.com/مقال',title:'مقال عن الموضوع'})`);await evaluate("window.dispatchEvent(new Event('baglib:steps-changed'))");
      await until(`document.querySelector('[data-source-list]')?.textContent.includes('مقال عن الموضوع')`);
      await menu('[data-pathway-item-kind=link]', 'pin');await until(`window.electronAPI.pathways.get('${research.id}').then(row=>row.items.some(item=>item.pinned))`);
      await evaluate(`window.electronAPI.pathways.addItem({pathwayId:'${research.id}',section:'',kind:'resource',reference:'book:wave5-book',title:'فتح الباري'})`);
      await click('[data-pathway-tab=steps]');await until('!!document.querySelector(\'[data-pathway-add-step=""]\')');
      await evaluate(`[...document.querySelectorAll('[data-pathway-add-step=""]')].pop().click()`);await until('!!document.querySelector("[data-pathway-step-input]")');
      await setField('[data-pathway-step-input]','خطوة مضافة');await evaluate("document.querySelector('[data-pathway-step-input]').form.requestSubmit()");await until(`document.body.textContent.includes('خطوة مضافة')`);
      await evaluate("document.querySelector('[data-pathway-steps-panel] input[type=checkbox], [role=tabpanel] input[type=checkbox]').click()");
      await until(`window.electronAPI.pathways.get('${research.id}').then(row=>row.done===1)`);
      const before=(await evaluate(`window.electronAPI.pathways.get('${research.id}')`)).items.map(item=>item.id);
      await menu('[data-pathway-item-kind=step]', 'down');
      await until(`window.electronAPI.pathways.get('${research.id}').then(row=>row.items.map(item=>item.id).join()!==${JSON.stringify(before.join())})`);
      const detail=await evaluate(`window.electronAPI.pathways.get('${research.id}')`);
      assert.equal(detail.items.filter(item=>item.pinned).length,1);assert.equal(detail.done,1);assert.notDeepEqual(detail.items.map(item=>item.id),before);
      await more('export-bib');await fileAppears(path.join(directory,`بحث ${language}.bib`));await pause(300);
      const bib=fs.readFileSync(path.join(directory,`بحث ${language}.bib`),'utf8');assert.match(bib,/فتح الباري/u);assert.match(bib,/url = \{https:\/\/example.com/u);
      await click('[data-pathway-export-md]');await fileAppears(path.join(directory,`بحث ${language}.md`));await pause(300);assert.match(fs.readFileSync(path.join(directory,`بحث ${language}.md`),'utf8'),/مقال عن الموضوع/u);
      await noOverflow();await shot(`pathways-${language}-1280`);
      owner.setContentSize(480,1000);await pause(500);await noOverflow();await shot(`pathways-${language}-480`);owner.setContentSize(1280,900);
      const tasks=await evaluate('window.electronAPI.planner.list()');
      const open=tasks.find(task=>task.title===(language==='ar'?'تحديد نطاق البحث':'Set the scope'));assert.ok(open);
      await evaluate(`window.electronAPI.planner.save({...${JSON.stringify(open)},expectedUpdatedAt:${JSON.stringify(open.updatedAt)},status:'completed'})`);
      assert.equal((await evaluate(`window.electronAPI.pathways.get('${research.id}')`)).done,2);
      result.pathways={steps:detail.steps,planner:true,bibtex:true,markdown:true};

      await templates();await click('[data-pathway-create-mode=ai]');await fill(L.ai,'أصول الفقه');await press(L.draft);
      await until(`document.querySelector('[data-pathway-outline]')?.value.includes('قراءة المقدمة')`);
      await setField('[data-pathway-name]',`منهج ${language}`);await click('[data-pathway-create-submit]');await until(`document.querySelector('[data-pathway-title]')?.textContent===${JSON.stringify(`منهج ${language}`)}`);
      assert.equal((await evaluate('window.electronAPI.pathways.list()')).find(item=>item.name===`منهج ${language}`).kind,'curriculum');
      await templates();await click('[data-pathway-create-mode=ai]');await fill(L.ai,'stub-fail');await press(L.draft);await until("document.querySelector('[data-pathway-create] [role=alert]')");
      await click('[data-pathway-create] header button');await until("!document.querySelector('[data-pathway-create]')");
      result.aiDraft={draft:true,refusedEmpty:true};

      if(process.env.BAGLIB_WAVE5_ONLY==='pathways'){results.push(result);console.log(JSON.stringify(result));continue;} // run only the Pathways stage
      console.log('STAGE', language, 'discovery');
      // KEY-250
      await evaluate("document.querySelector('[data-nav-item=search]').click()");await until(`[...document.querySelectorAll('button')].some(b=>b.textContent.trim()===${JSON.stringify(L.sources)})`);
      await press(L.sources);
      await evaluate(`(()=>{const input=document.querySelector('[role=dialog] input[type=text]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'الرحمن الرحيم');input.dispatchEvent(new Event('input',{bubbles:true}));})()`);
      await until("[...document.querySelectorAll('.fixed button')].filter(b=>b.querySelector('bdi')).length>0");
      await until(`document.querySelector('.fixed').textContent.includes('صحيح')||document.querySelectorAll('.fixed button span[lang=ar]').length>0`);
      const plain=await evaluate("document.querySelectorAll('.fixed button .font-reading').length");assert.ok(plain>0);
      await evaluate(`(()=>{const input=document.querySelector('[role=dialog] input[type=text]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'الرَّحْمَٰنِ الرَّحِيمِ');input.dispatchEvent(new Event('input',{bubbles:true}));})()`);
      await until("document.querySelectorAll('[role=dialog] button .font-reading').length>0");
      const marked=await evaluate("document.querySelectorAll('.fixed button .font-reading').length");assert.ok(marked>0);
      const hadiths=await evaluate("window.electronAPI.sunnah.search({text:'الرحمن الرحيم'}).then(result=>result.data.length)");assert.ok(hadiths>0);
      await press(L.islamweb);await pause(200);assert.ok(opened[opened.length-1].startsWith('https://www.islamweb.net/ar/index.php?page=websearch&stxt=%D8'));
      await shot(`search-${language}-1280`);
      result.search={quranPlain:plain,quranWithMarks:marked,hadiths,site:opened[opened.length-1].slice(0,60)};
      await evaluate("document.querySelector('.fixed button .font-reading').closest('button').click()");
      await until("!document.querySelector('.fixed input[type=text]')");

      console.log('STAGE', language, 'frequency');
      // KEY-252
      await until('!!document.querySelector("[data-quran-reader]")');
      await press(L.frequency);await until(`[...document.querySelectorAll('input')].some(item=>item.getAttribute('aria-label')===${JSON.stringify(L.freqSearch)})`);
      await fill(L.freqSearch,'رحم');
      await until(`document.querySelector('ol')?.textContent.includes(${JSON.stringify(language==='ar'?'٣٣٩':'339')})`);
      const roots=await evaluate("window.electronAPI.quran.frequency({family:'root',text:'رحم'}).then(result=>result.data)");
      assert.equal(roots.rows.find(row=>row.text.replace(/\s/g,'')==='رحم').stated,339);
      const hamd=(await evaluate("window.electronAPI.quran.frequency({family:'root',text:'حمد'}).then(result=>result.data)")).rows.find(row=>row.text.replace(/\s/g,'')==='حمد');
      assert.deepEqual([hamd.stated,hamd.count],[63,68]);
      const lemma=await evaluate("window.electronAPI.quran.frequency({family:'lemma',limit:5})");
      const surah=await evaluate("window.electronAPI.quran.frequency({family:'root',surah:112,limit:5}).then(result=>result.data)");assert.ok(surah.total>0&&surah.rows.every(row=>row.stated===undefined));
      await evaluate("document.querySelector('ol button').click()");await until("document.querySelector('ol div button')");
      await shot(`frequency-${language}-1280`);await noOverflow();
      result.frequency={rahm:339,hamd:[hamd.stated,hamd.count],lemma:lemma.ok?lemma.data.distinct:'missing',surah112:surah.total};

      console.log('STAGE', language, 'ayah-commentary');
      // KEY-251 in the real Quran view
      await evaluate(`document.querySelector('[data-quran-reader] nav button').click()`);
      await until('!!document.querySelector("[data-quran-reader] .mushaf-svg-surface [data-surah][data-aya]")');
      const mouse=kind=>`(()=>{const word=document.querySelector('[data-quran-reader] .mushaf-svg-surface [data-surah][data-aya]');const box=word.getBoundingClientRect();word.dispatchEvent(new MouseEvent('${kind}',{bubbles:true,clientX:box.left+box.width/2,clientY:box.top+box.height/2}));})()`;
      await evaluate(mouse('click'));
      await until('!!document.querySelector("[data-quran-inspector-layer] [data-personal-commentary]")');
      await evaluate(`document.querySelector('[data-quran-inspector-layer] [data-personal-commentary]').open=true`);
      await until('!!document.querySelector("[data-quran-inspector-layer] [data-personal-commentary] textarea")');
      await evaluate(`(()=>{const area=document.querySelector('[data-quran-inspector-layer] [data-personal-commentary] textarea');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(area,'تأملي في الآية ${language}');area.dispatchEvent(new Event('input',{bubbles:true}));})()`);
      await evaluate("[...document.querySelectorAll('[data-quran-inspector-layer] [data-personal-commentary] button')].find(b=>!b.disabled&&b.className.includes('p-2')).click()");
      await until('!!document.querySelector("[data-quran-inspector-layer] [data-commentary-entry]")');
      await shot(`ayah-commentary-${language}-1280`);
      result.ayahCommentaryForm=true;
      await evaluate(`document.querySelector('#quran-inspector-title').closest('aside').querySelector('header button').click()`);await pause(400);
      await evaluate(mouse('dblclick'));
      await until('!!document.querySelector("[data-islamic-reader-panel]")');
      await until(`document.querySelector('[data-islamic-reader-panel]').textContent.includes('QUL')`);
      await shot(`connections-${language}-1280`);
      result.connectionSource=true;

      console.log('STAGE', language, 'sunnah');
      // KEY-253 and KEY-254 on the real corpus
      await evaluate(`document.querySelector('[data-nav-item][aria-label=${JSON.stringify(L.sunnah)}]').click()`);await until(`[...document.querySelectorAll('button')].some(b=>b.textContent.trim()===${JSON.stringify(L.insights)})`);
      await press(L.insights);await until('!!document.querySelector(".sunnah-insights")');
      await fill(L.subjects,'الصلاة');await until("document.querySelectorAll('.sunnah-subjects > li').length>0");
      const stall=await evaluate(`(async()=>{let worst=0;let last=performance.now();const timer=setInterval(()=>{const now=performance.now();worst=Math.max(worst,now-last);last=now;},20);const start=performance.now();const ping=[];const pinger=(async()=>{for(;;){const t=performance.now();const list=await window.electronAPI.pathways.list().catch(()=>null);ping.push(performance.now()-t);if(window.__statsDone)break;await new Promise(r=>setTimeout(r,50));}})();const out=await window.electronAPI.sunnah.statistics();window.__statsDone=true;await pinger;clearInterval(timer);return {ms:performance.now()-start,worstPing:Math.max(...ping),hadiths:out.data.totals.hadiths,chain:out.data.totals.chainLinks};})()`);
      assert.equal(stall.hadiths,73325);assert.equal(stall.chain,325841);
      await press(L.stats,'.sunnah-insights button');await until("!!document.querySelector('.sunnah-stats tbody tr')");
      await shot(`stats-${language}-1280`);
      await evaluate("document.querySelector('.sunnah-subjects button')?.click()");
      result.statistics=stall;
      await press(L.insights).catch(()=>{});
      await evaluate("document.querySelector('.sunnah-workspace [data-reader-panel-toggle]').click()");
      await until('!!document.querySelector("[data-islamic-reader-panel]")');
      await evaluate(`document.querySelector('[data-islamic-reader-panel] [role=tab][id$="-related"]').click()`);
      await until("document.querySelectorAll('.sunnah-research').length>0");
      await evaluate("document.querySelector('.sunnah-research').open=true");
      await until("!!document.querySelector('.sunnah-research-tabs')");
      await until(`[...document.querySelectorAll('.sunnah-research button')].some(b=>b.textContent.includes(${JSON.stringify(L.beside)}))||!!document.querySelector('.sunnah-research-empty')`);
      const hasCommentary=await evaluate(`[...document.querySelectorAll('.sunnah-research button')].some(b=>b.textContent.includes(${JSON.stringify(L.beside)}))`);
      if(hasCommentary){
        await press(L.beside);await until("!!document.querySelector('.sunnah-beside')");
        const columns=await evaluate("getComputedStyle(document.querySelector('.sunnah-beside')).gridTemplateColumns.split(' ').length");assert.equal(columns,2);
        assert.ok(await evaluate("document.querySelector('.sunnah-research-citation strong').textContent.length>0"));
        await evaluate("document.querySelector('.sunnah-beside').scrollIntoView()");
        await shot(`shrouh-${language}-1280`);
        owner.setContentSize(480,1000);await pause(500);
        assert.equal(await evaluate("getComputedStyle(document.querySelector('.sunnah-beside')).gridTemplateColumns.split(' ').length"),1);
        await evaluate("document.querySelector('.sunnah-beside').scrollIntoView()");
        await noOverflow();await shot(`shrouh-${language}-480`);owner.setContentSize(1280,900);
      }
      await evaluate("document.querySelector('.sunnah-research [data-personal-commentary]').open=true");
      await until("!!document.querySelector('[data-personal-commentary] textarea')");
      await evaluate(`(()=>{const area=document.querySelector('[data-personal-commentary] textarea');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(area,'تأملي في الحديث ${language}');area.dispatchEvent(new Event('input',{bubbles:true}));})()`);
      await evaluate("[...document.querySelectorAll('[data-personal-commentary] button')].find(b=>!b.disabled&&b.className.includes('p-2')).click()");
      await until("!!document.querySelector('[data-commentary-entry]')");
      result.shrouh={hasCommentary,sideBySide:hasCommentary};result.hadithCommentaryForm=true;
      results.push(result);console.log(JSON.stringify(result));
    }
    assert.equal((await evaluate("window.electronAPI.pathways.list()")).length,4);
    fs.writeFileSync(path.join(directory,'results.json'),JSON.stringify(results,null,2));console.log(JSON.stringify({directory,passed:true}));stub.close();app.quit();
  })().catch(error=>{console.error(error);fs.writeFileSync(path.join(directory,'failure.txt'),String(error.stack||error));owner.webContents.capturePage().then(image=>fs.writeFileSync(path.join(directory,'failure.png'),image.toPNG())).finally(()=>app.exit(1));});
});
require('../../dist/main/index.js');
