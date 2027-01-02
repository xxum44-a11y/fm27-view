'use strict';
// Read-only copy: /api/... requests of app.js are answered from the stored files next to this page.
// <html data-locked>: the files are encrypted (see encrypt.mjs) and requests wait until the password is entered.
(()=>{
  const base=new URL('.',document.currentScript.src),real=window.fetch.bind(window),root=document.documentElement,locked=root.hasAttribute('data-locked');
  const enc=new TextEncoder(),hex=b=>[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('');
  const json=(status,body)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}});
  let keys=null,open;const ready=locked?new Promise(r=>open=r):Promise.resolve();
  async function unseal(k,path,response){
    if(!response.ok)throw new Error('missing');
    const data=await response.arrayBuffer();
    const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:data.slice(0,12),additionalData:enc.encode(path)},k.aes,data.slice(12));
    return new Response(new Response(plain).body.pipeThrough(new DecompressionStream('gzip')),{headers:{'Content-Type':'application/json'}});
  }
  async function derive(password,lock){
    const raw=await crypto.subtle.importKey('raw',enc.encode(password.toLowerCase().replace(/[^a-z0-9]/g,'')),'PBKDF2',false,['deriveBits']);
    const bits=await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:Uint8Array.from(lock.salt.match(/../g),x=>parseInt(x,16)),iterations:lock.iterations},raw,768);
    return {salt:lock.salt,aes:await crypto.subtle.importKey('raw',bits.slice(0,32),'AES-GCM',false,['decrypt']),name:await crypto.subtle.importKey('raw',bits.slice(32,64),{name:'HMAC',hash:'SHA-256'},false,['sign'])};
  }
  // The remembered keys cannot be read back out of the browser as text; the password itself is not stored.
  const store=(mode,work)=>new Promise((ok,no)=>{const q=indexedDB.open('fm27-view',1);q.onupgradeneeded=()=>q.result.createObjectStore('k');q.onerror=()=>no(q.error);
    q.onsuccess=()=>{const t=q.result.transaction('k',mode),r=work(t.objectStore('k'));t.oncomplete=()=>{q.result.close();ok(r?.result);};t.onerror=()=>no(t.error);};});
  const loadView=async k=>locked?(await unseal(k,'view',await real(new URL('d/view',base),{cache:'no-cache'}))).json():(await real(new URL('view.json',base),{cache:'no-cache'})).json();
  let view=null;const info=ready.then(async()=>{const v=view||await loadView(keys);v.set=new Set(v.paths);return v;});info.catch(()=>{});
  window.fetch=async(input,options)=>{
    const url=new URL(typeof input==='string'?input:input.url,location.origin);
    if(!url.pathname.startsWith('/api/'))return real(input,options);
    if(options?.method&&options.method!=='GET')return json(403,{error:'보기 전용 사본에서는 수집과 분석을 실행할 수 없습니다.'});
    const path=decodeURIComponent(url.pathname);
    if(path==='/api/matches/auto')return json(200,{enabled:false,full:null,lastResult:null});
    let v;try{v=await info;}catch{return json(503,{error:'보기용 자료를 불러오지 못했습니다. 인터넷 연결을 확인해 주세요.'});}
    if(!v.set.has(path))return json(404,{error:'이 사본에는 저장된 자료가 없습니다.',absent:true});
    // The stamp makes a new copy load new files while an unchanged one comes from the browser cache.
    let file=new URL('.'+path+'.json',base);
    if(locked){const n=hex(await crypto.subtle.sign('HMAC',keys.name,enc.encode(path))).slice(0,40);file=new URL(`d/${n.slice(0,2)}/${n.slice(2)}`,base);}
    file.searchParams.set('v',v.updatedAtUtc);
    if(!locked)return real(file);
    try{return await unseal(keys,path,await real(file));}catch{return json(503,{error:'자료를 불러오지 못했습니다. 방금 갱신됐다면 화면을 새로 고쳐 주세요.'});}
  };
  window.setInterval=()=>0; // app.js uses it only to poll the running Analyzer
  root.classList.add('static-view');if(locked)root.classList.add('waiting');
  async function unlock(){
    const form=document.createElement('form');form.id='unlock';form.innerHTML='<h2>FM27 Analyzer</h2><label for="unlock-pw">비밀번호</label><input id="unlock-pw" type="password" autocomplete="current-password" autocapitalize="none" autocorrect="off" spellcheck="false" required><label class="keep"><input id="unlock-keep" type="checkbox" checked> 이 기기에 기억하기</label><button>열기</button><p role="status"></p>';
    const say=t=>form.querySelector('p').textContent=t,done=k=>{keys=k;form.remove();root.classList.remove('waiting');open();};
    document.body.append(form);let lock;
    try{const r=await real(new URL('lock.json',base),{cache:'no-cache'});if(!r.ok)throw 0;lock=await r.json();}catch{say('자료를 불러오지 못했습니다. 인터넷 연결을 확인한 뒤 새로 고쳐 주세요.');return;}
    if(!window.crypto?.subtle||!window.DecompressionStream){say('이 브라우저에서는 열 수 없습니다. 브라우저를 최신 버전으로 업데이트해 주세요.');return;}
    try{const k=await store('readonly',s=>s.get('keys'));if(k?.salt===lock.salt){view=await loadView(k);done(k);return;}}catch{view=null;}
    form.addEventListener('submit',async e=>{e.preventDefault();const b=form.querySelector('button');b.disabled=true;say('확인하는 중입니다…');
      let k;try{k=await derive(form.querySelector('#unlock-pw').value,lock);view=await loadView(k);}
      catch(x){view=null;b.disabled=false;say(x?.name==='OperationError'?'비밀번호가 맞지 않습니다.':'자료를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.');return;}
      if(form.querySelector('#unlock-keep').checked)try{await store('readwrite',s=>s.put(k,'keys'));}catch{}
      done(k);});
    form.classList.add('on');form.querySelector('#unlock-pw').focus();
  }
  document.addEventListener('DOMContentLoaded',async()=>{
    if(locked)unlock();
    const p=document.createElement('p');p.id='static-note';p.setAttribute('role','status');document.querySelector('main').prepend(p);
    document.querySelector('.main-tabs').addEventListener('click',e=>e.target.closest('.tab')?.scrollIntoView({inline:'center',block:'nearest'}));
    try{const v=await info;p.textContent=`보기 전용 · ${v.club} · 게임 날짜 ${v.gameDate||'—'} · 갱신 ${new Date(v.updatedAtUtc).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',dateStyle:'short',timeStyle:'short'})}`;
      document.querySelector('.version').textContent='보기용 사본 '+v.version;
      if(locked){const b=document.createElement('button');b.type='button';b.className='secondary';b.id='lock-again';b.textContent='잠그기';b.addEventListener('click',async()=>{try{await store('readwrite',s=>s.delete('keys'));}catch{}location.reload();});p.append(' ',b);}}
    catch{p.textContent='보기용 자료를 불러오지 못했습니다. 인터넷 연결을 확인해 주세요.';}
  });
})();
