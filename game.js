'use strict';
const $=id=>document.getElementById(id), canvas=$('scene'), c=canvas.getContext('2d',{alpha:false}), video=$('camera');
const icons={
 touch:'<path d="M8 13V5a2 2 0 0 1 4 0v6-2a2 2 0 0 1 4 0v2a2 2 0 0 1 4 1v4q0 6-6 6h-2q-3 0-5-3l-4-5q-1-3 2-3z"/>',
 video:'<rect x="2" y="5" width="13" height="14" rx="3"/><path d="M15 10l7-4v12l-7-4z"/>',
 mouse:'<rect x="5" y="2" width="14" height="20" rx="7"/><path d="M12 6v4"/>',
 cup:'<path d="M6 3h12v5c0 11-12 11-12 0zM6 5H2q0 7 5 7M18 5h4q0 7-5 7M12 16v5M7 21h10"/>',
 help:'<path d="M7 8a5 5 0 1 1 7 4q-2 1-2 3M12 20h.01" stroke-width="3"/>',
 sound:'<path d="M3 9h4l5-5v16l-5-5H3zM16 8q4 4 0 8M19 5q6 7 0 14"/>',
 mute:'<path d="M3 9h4l5-5v16l-5-5H3zM16 9l6 6m0-6l-6 6"/>',
 full:'<path d="M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6"/>',
 shrink:'<path d="M3 9h6V3m6 0v6h6m0 6h-6v6m-6 0v-6H3"/>',
 pause:'<path d="M8 5v14M16 5v14" stroke-width="4"/>',
 home:'<path d="M2 11L12 2l10 9M5 9v12h5v-7h4v7h5V9"/>'
};
function icon(el,k){el.innerHTML='<svg viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.3" stroke-linejoin="round" stroke-linecap="round" fill="none">'+icons[k]+'</svg>'}
document.querySelectorAll('i').forEach(i=>icon(i,i.dataset.icon));
const src=path=>window.packedURL?window.packedURL(path):'./'+path;
const fruit=new Image(), sea=new Image();
fruit.src=src('assets/fruit.webp');
fruit.fetchPriority='low';
function loadSea(){if(!sea.src)sea.src=src('assets/sea.webp')}
const H=720, rnd=(a,b)=>a+Math.random()*(b-a), clamp=(x,l,h)=>Math.max(l,Math.min(h,x));
let W, scale, phase='home',mode='hand',audio,muted=false,stream,tracker,session=0,previousFrame=-1;
let score=0,combo=0,maxCombo=0,count=0,elapsed=0,lastCut=-2,next=0,wave=0,remaining,beep;
let objects=[],pieces=[],drops=[],texts=[],hands=[],lastSeen=0,steady=0,prev=performance.now();
let enableRec=false,recorder,download,saveTask,noticeTimeout;
let best=0,topInset=0,leftInset=0,busyModel=null;
const profiles=[
 {name:'标准',gap:95,threshold:.14,pad:4,extra:5},
 {name:'高灵敏度',gap:155,threshold:.085,pad:8,extra:12},
 {name:'极速',gap:210,threshold:.065,pad:12,extra:17}
];
let level=1,handCount=1,loadedHands=0;
try{
 const saved=JSON.parse(localStorage.airSlicePrefs||'{}');
 if([0,1,2].includes(saved.level))level=saved.level;
 if(saved.handCount===2)handCount=2;
}catch{}
function displaySettings(){
 $('sensitivity').textContent=(handCount===1?'单手':'双手')+' · '+profiles[level].name+'　设置';
}
displaySettings();
$('sensitivity').onclick=()=>{
 function group(title,key,items,selected){
  return '<fieldset><legend>'+title+'</legend><div>'+items.map((t,i)=>'<label><input type="radio" name="'+key+'" value="'+i+'" '+(selected===i?'checked':'')+'><span>'+t+'</span></label>').join('')+'</div></fieldset>';
 }
 modal('手势设置',group('追踪方式','countHands',['单手优先','双手同时'],handCount-1)+
  group('切割灵敏度','sens',profiles.map(x=>x.name),level)+
  '<p>快速挥手建议用单手，另一只手放在镜头外。光线从正面照过来，更容易看清指尖。</p><p>极速档允许更长的短暂遮挡，切割范围更宽。如果抖动也会切中，请调回标准档。</p>',[['保存设置',()=>{
    handCount=1+Number(document.querySelector('[name=countHands]:checked').value);
    level=Number(document.querySelector('[name=sens]:checked').value);
    try{localStorage.airSlicePrefs=JSON.stringify({handCount,level})}catch{}
    displaySettings();screen('home');
  }],['取消',()=>screen('home')]]);
};
try{best=Number(localStorage.airSliceBest)||0}catch{}
function resize(){
 if(recorder && recorder.state!=='inactive')return;
 const oldW=W;
 W=H*canvas.clientWidth/canvas.clientHeight;
 if(oldW&&oldW!==W){
  for(const seq of [objects,pieces,drops,texts])for(const f of seq){
   f.x*=W/oldW;if(f.vx)f.vx*=W/oldW;
   if(f.k!==undefined)f.r=Math.min([74,60,63,55][f.k],W*.115);
  }
 }
 topInset=(parseFloat(getComputedStyle($('best')).top)||0)*H/canvas.clientHeight;
 leftInset=(parseFloat(getComputedStyle($('best')).left)||0)*H/canvas.clientHeight;
 scale=Math.min(1.65,1600/W,Math.max(1,canvas.clientHeight*devicePixelRatio/H));
 canvas.width=Math.round(W*scale);canvas.height=Math.round(H*scale);
 c.setTransform(canvas.width/W,0,0,canvas.height/H,0,0);
 hands=[];
}
resize();addEventListener('resize',resize);
window.visualViewport?.addEventListener('resize',resize);
if(!document.fullscreenEnabled)$('full').hidden=true;
window.addEventListener('pagehide',home);
function notify(t,ms=0){
 clearTimeout(noticeTimeout);$('notice').textContent=t;$('notice').hidden=!t;
 if(ms)noticeTimeout=setTimeout(()=>notify(''),ms);
}
function screen(state){
 phase=state;notify('');$('shade').hidden=true;
 $('record').textContent=best;
 for(const id of ['home','best','help','rec'])$(id).hidden=state!=='home';
 $('rec').hidden ||= !window.MediaRecorder || !canvas.captureStream;
 $('pause').hidden=state!=='play';$('back').hidden=!['ready','load','count','lost'].includes(state);
 canvas.classList.toggle('active',mode==='mouse'&&state==='play');
}
function modal(title,body,btns){
 $('shade').hidden=false;$('heading').textContent=title;$('copy').innerHTML=body;
 $('buttons').replaceChildren();
 for(let i=0;i<btns.length;i++){
  const b=document.createElement('button');
  b.className=['big primary','big alt','plain'][i];b.textContent=btns[i][0];b.onclick=btns[i][1];$('buttons').append(b);
 }
 $('buttons').firstChild.focus({preventScroll:true});
}
function unlock(){
 try{audio ||= new (window.AudioContext||window.webkitAudioContext)();audio.resume().catch(()=>{})}catch{}
}
function tone(hz,len=.13,end=hz,volume=.09,delay=0){
 if(!audio||muted)return;
 const t=audio.currentTime+delay,o=audio.createOscillator(),g=audio.createGain();
 o.frequency.setValueAtTime(hz,t);o.frequency.exponentialRampToValueAtTime(end,t+len);
 g.gain.setValueAtTime(volume,t);g.gain.exponentialRampToValueAtTime(.0001,t+len);
 o.connect(g).connect(audio.destination);o.start(t);o.stop(t+len);
}
$('sound').onclick=()=>{unlock();muted=!muted;icon($('sound').firstChild,muted?'mute':'sound');tone(880)};
$('full').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen()}catch{notify('请按 F11 切换全屏',2000)}};
document.onfullscreenchange=()=>icon($('full').firstChild,document.fullscreenElement?'shrink':'full');
$('help').onclick=()=>modal('怎么玩？','<p><strong>先架好手机</strong><br>在 Safari 中打开网页，允许前置摄像头访问。后退一点，让上半身和手掌都能入镜。</p><p><strong>伸出食指</strong><br>看见指尖光点后保持片刻。倒数结束，按首页设置用单手或双手划过水果，每个 10 分。</p><p><strong>挑战连击</strong><br>0.8 秒内连续切中，每个多得 5 分。手离开画面一会儿就会暂停。</p><small>画面仅在本机处理。触屏试玩时直接在屏幕上滑动。</small>',[['知道了',()=>screen('home')]]);
$('rec').onclick=()=>{
 enableRec=!enableRec;$('rec').setAttribute('aria-pressed',enableRec);$('rec').lastChild.textContent=enableRec?'开':'关';
 notify(enableRec?'将录制本局画面，含人物与背景，无声音，仅保存在本机':'录像已关闭',3300);
};
function beginRecording(){
 saveTask=null;
 if(!enableRec)return;
 try{
  const feed=canvas.captureStream(30),chunks=[],r=recorder=new MediaRecorder(feed,{videoBitsPerSecond:5000000});
  r.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};
  saveTask=new Promise(resolve=>{r.onstop=()=>{
   feed.getTracks().forEach(t=>t.stop());
   resolve(chunks.length?new Blob(chunks,{type:r.mimeType}):null);
  }});
  r.start();
 }catch{notify('本机无法录像，仍可继续游戏',2200)}
}
function stopRecording(){
 if(recorder&&recorder.state!=='inactive')recorder.stop();
 recorder=null;
 if(download)URL.revokeObjectURL(download);download=null;
}
function closeCam(){
 if(videoCallback!==null)video.cancelVideoFrameCallback?.(videoCallback);
 videoCallback=null;frameId=0;
 stream?.getTracks().forEach(t=>t.stop());stream=null;video.srcObject=null;previousFrame=-1;hands=[];
}
function home(){
 session++;stopRecording();closeCam();screen('home');resize();c.clearRect(0,0,W,H);
 resetRecordingOption();
}
function resetRecordingOption(){
 enableRec=false;$('rec').setAttribute('aria-pressed','false');$('rec').lastChild.textContent='关';
}
$('back').onclick=home;
async function model(){
 if(tracker){
  if(loadedHands!==handCount){await tracker.setOptions({numHands:handCount});loadedHands=handCount}
  return tracker;
 }
 const [{HandLandmarker,FilesetResolver},response]=await Promise.all([import(src('lib/vision_bundle.js')),fetch(src('lib/hand.task'))]);
 if(!response.ok)throw new Error('Model '+response.status);
 const wasm=await FilesetResolver.forVisionTasks('lib');
 for(const k of ['wasmLoaderPath','wasmBinaryPath'])wasm[k]=src(wasm[k]);
 let received=0;
 async function readAsset(res){
  if(!res.ok)throw new Error('Resource '+res.status);
  if(!res.body?.getReader)return new Uint8Array(await res.arrayBuffer());
  const reader=res.body.getReader(),chunks=[];
  while(true){
   const {done,value}=await reader.read();if(done)break;
   chunks.push(value);received+=value.byteLength;
   if(phase==='load'&&mode==='hand')notify('手部识别加载中 · '+(received/1048576).toFixed(1)+' / '+((7819105+(wasm.wasmBinaryPath.includes('nosimd')?9448638:9574032))/1048576).toFixed(1)+' MB');
  }
  return new Uint8Array(await new Blob(chunks).arrayBuffer());
 }
 const [modelAssetBuffer,bytes]=await Promise.all([readAsset(response),fetch(wasm.wasmBinaryPath).then(readAsset)]);
 if(phase==='load'&&mode==='hand')notify('正在启动指尖追踪…');
 const url=URL.createObjectURL(new Blob([bytes],{type:'application/wasm'}));
 loadedHands=handCount;
 try{
  tracker=await HandLandmarker.createFromOptions({...wasm,wasmBinaryPath:url},{baseOptions:{modelAssetBuffer},runningMode:'VIDEO',numHands:loadedHands,minHandDetectionConfidence:.38,minHandPresenceConfidence:.35,minTrackingConfidence:.32});
 }finally{URL.revokeObjectURL(url)}
 return tracker;
}
function failCamera(error){
 console.warn(error);
 session++;closeCam();stopRecording();resetRecordingOption();screen('error');backdrop();
 const info={NotAllowedError:'摄像头权限未开启。请在浏览器地址栏的权限设置中允许访问，再重试。',NotFoundError:'没有找到摄像头，请连接摄像头后重试。',NotReadableError:'摄像头可能被其他程序占用，请关闭占用它的程序再试。',AbortError:'摄像头连接中断，请检查设备后重试。',Unsupported:'请使用新版 Edge 或 Chrome 打开离线版，或从 localhost 启动源码。'};
 info.Unsupported='请复制网页链接，用 iPhone 的 Safari 浏览器通过 HTTPS 打开。';
 info.NotAllowedError='请在 Safari 的网页设置中允许摄像头访问，再试一次。如果在其他应用里，请先用 Safari 打开。';
 modal('摄像头未就绪',info[error.name]||'手部识别加载失败，请检查网络后重试，或先体验触屏模式。',[['重新连接',()=>start('hand')],['触屏试玩',()=>start('mouse')],['返回首页',home]]);
}
async function start(m){
 unlock();session++;const id=session;stopRecording();closeCam();resize();mode=m;
 objects=[];pieces=[];drops=[];texts=[];score=combo=maxCombo=count=elapsed=wave=0;lastCut=-2;next=.1;steady=0;
 screen('load');backdrop();
 if(m==='mouse'){loadSea();countdown();return}
 notify('请允许使用摄像头，画面仅在本机处理');
 try{
  if(!navigator.mediaDevices?.getUserMedia)throw {name:'Unsupported'};
  video.muted=true;video.playsInline=true;
  const feed=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'user'},width:{ideal:1280},height:{ideal:720},frameRate:{ideal:60,max:60}},audio:false});
  if(id!==session){feed.getTracks().forEach(t=>t.stop());return}
  stream=feed;video.srcObject=stream;
  feed.getVideoTracks()[0].onended=()=>{if(session===id)failCamera({name:'AbortError'})};
  notify('正在加载手部识别，首次打开需要一点时间…');
  await video.play();if(id!==session)return;
  busyModel ||= model().finally(()=>busyModel=null);
  await busyModel;if(id!==session)return;
  if(loadedHands!==handCount)await model();
  if(id!==session)return;
  watchVideo(id);
  screen('ready');notify(handCount===1?'单手模式 · 举起一只手，伸出食指':'双手模式 · 举手定位，伸出食指');
 }catch(e){if(session===id)failCamera(e)}
}
$('start').onclick=()=>start('hand');$('practice').onclick=()=>start('mouse');
function countdown(){
 screen('count');remaining=3;beep=4;
 if(mode==='mouse')notify('在屏幕上滑动，切开水果');
 else notify('快速挥动食指，划过水果！');
}
function pause(){
 if(!['play','count','lost'].includes(phase))return;
 if(recorder?.state==='recording')recorder.pause();
 hands=[];screen('paused');
 modal('暂停一下','已切开 '+count+' 个水果　·　'+score+' 分',[['继续游戏',()=>{
  unlock();
  if(mode==='hand'){steady=0;screen('ready');notify('举手重新定位，准备继续');video.play().catch(failCamera)}
  else countdown();
 }],['重新挑战',()=>start(mode)],['返回首页',home]]);
}
$('pause').onclick=pause;
document.addEventListener('visibilitychange',()=>{if(document.hidden)pause()});
document.onkeydown=e=>{
 if(e.key==='Escape'&&phase==='home')$('shade').hidden=true;
 if((e.key===' '||e.key==='Escape')&&phase==='play'){e.preventDefault();pause()}
};
async function finish(){
 const id=++session,high=score>best;
 best=Math.max(best,score);try{localStorage.airSliceBest=best}catch{}
 stopRecording();closeCam();resetRecordingOption();screen('end');backdrop();
 [523,659,784,1046].forEach((f,i)=>tone(f,.38,f,.1,i*.1));
 modal(high?'刷新纪录！':'挑战结束','<div class="total">'+score+'</div><div class="stats"><div><b>'+count+'</b>切开水果</div><div><b>'+maxCombo+'</b>最高连击</div><div><b>'+best+'</b>历史最高</div></div><div id="saving"></div>',[['再来一局',()=>start(mode)],['返回首页',home]]);
 if(saveTask){
  $('saving').textContent='录像处理中…';const blob=await saveTask;if(id!==session)return;
  if(!blob){$('saving').textContent='本次录像未保存';return}
  const a=document.createElement('a');a.href=download=URL.createObjectURL(blob);a.download='果力全开-'+Date.now()+(blob.type.includes('mp4')?'.mp4':'.webm');a.textContent='↓ 保存本局录像（无声）';$('saving').replaceChildren(a);
 }
}
// The video crop and the finger projection always use the same transform.
function frameRect(w,h){
 const k=Math.max(W/w,H/h),dw=w*k,dh=h*k;
 return {x:(W-dw)/2,y:(H-dh)/2,w:dw,h:dh};
}
function backdrop(){
 if(stream&&video.readyState>=2){
  const r=frameRect(video.videoWidth,video.videoHeight);
  c.save();c.translate(W,0);c.scale(-1,1);c.drawImage(video,r.x,r.y,r.w,r.h);c.restore();
 }else if(sea.naturalWidth){
  const r=frameRect(sea.naturalWidth,sea.naturalHeight);
  c.drawImage(sea,r.x,r.y,r.w,r.h);
 }else{c.fillStyle='#037dda';c.fillRect(0,0,W,H)}
}
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
let frameId=0,videoCallback=null,frameTime=-1;
function watchVideo(id){
 if(!video.requestVideoFrameCallback)return;
 function sent(now){
  if(id!==session)return;
  frameTime=now;frameId++;
  videoCallback=video.requestVideoFrameCallback(sent);
 }
 videoCallback=video.requestVideoFrameCallback(sent);
}
function track(now){
 if(video.readyState<2 || !video.videoWidth)return;
 // Some browsers advance currentTime even when the same video frame is displayed.
 const stamp=frameId&&now-frameTime<110?frameId:video.currentTime;
 if(stamp===previousFrame)return;
 previousFrame=stamp;
 const r=frameRect(video.videoWidth,video.videoHeight);
 const result=tracker.detectForVideo(video,now);
 const map=p=>({x:r.x+(1-p.x)*r.w,y:r.y+p.y*r.h});
 const points=result.landmarks.map((l,i)=>{
  const side=result.handedness?.[i]?.[0],base=map(l[9]),tip=map(l[8]);
  return {...tip,t:now,clock:elapsed,base,size:distance(map(l[0]),base),id:side?.categoryName,conf:side?.score||0};
 }).filter(p=>p.x>=-18&&p.x<=W+18&&p.y>=-18&&p.y<=H+18);
 follow(points,now);
}
function follow(points,now){
 const cfg=profiles[level],pairs=[],matched=new Map(),used=new Set();
 for(const h of hands)for(const p of points){
  const a=h.p,dt=now-a.t;
  if(dt<=0||dt>cfg.gap)continue;
  const d=distance(a,p),m=distance(a.base,p.base),size=Math.max(25,a.size,p.size);
  const swap=a.id&&p.id&&a.id!==p.id&&Math.min(a.conf,p.conf)>.85;
  // Reconnect short gaps only when palm, hand size and direction agree.
  if(swap && (h.missing||d>size*1.4))continue;
  if(Math.min(a.size,p.size)<size*.38||Math.abs(d-m)>size*2.2+40)continue;
  if(d>Math.min(Math.hypot(W,H)*.88,120+dt*(level===2?7.2:5.6)))continue;
  const forward=h.vx*(p.x-a.x)+h.vy*(p.y-a.y);
  const priorSpeed=Math.hypot(h.vx,h.vy);
  if(h.missing&&d>size*2.5&&priorSpeed>.3&&forward<-.45*d*priorSpeed)continue;
  const pred={x:a.x+h.vx*Math.min(dt,55),y:a.y+h.vy*Math.min(dt,55)};
  pairs.push({p,h,cost:.5*distance(pred,p)+.25*d+.25*m+(swap?size*2:0)});
 }
 for(const {p,h} of pairs.sort((a,b)=>a.cost-b.cost)){
  if(!used.has(h)&&!matched.has(p)){used.add(h);matched.set(p,h)}
 }
 const nextHands=points.map(p=>advance(matched.get(p),p));
 for(const h of hands){
  if(used.has(h)||now-h.p.t>cfg.gap||nextHands.length>=handCount)continue;
  h.missing=true;nextHands.push(h);
 }
 hands=nextHands;
 if(points.length){
  lastSeen=now;
  if(!steady)steady=now;
  if(now-steady>650){
   if(phase==='ready')countdown();
   else if(phase==='lost'){screen('play');if(recorder?.state==='paused')recorder.resume()}
  }
 }else if(!hands.length)steady=0;
}
function advance(h,p){
 if(!h)return {p,path:[p],vx:0,vy:0};
 const a=h.p,dt=Math.max(1,p.t-a.t),cfg=profiles[level],hand=mode==='hand';
 const dist=distance(a,p);
 // Suppress small jitter while leaving fast movement unfiltered.
 if(hand&&dist<5){
  const weight=.34+dist*.11;
  p.x=a.x+(p.x-a.x)*weight;p.y=a.y+(p.y-a.y)*weight;
 }
 const moved=distance(a,p),speed=moved/dt;
 h.vx=(p.x-a.x)/dt;h.vy=(p.y-a.y)/dt;
 if(phase==='play'&&moved>Math.max(hand?2.2:1,dt*(hand?cfg.threshold:.07))){
  const width=hand?cfg.pad+cfg.extra*clamp((speed-.25)/1.6,0,1):3;
  slice(a,p,width);
 }
 h.missing=false;h.path.push(p);h.p=p;
 return h;
}

let pointer=null;
function mousePoint(e){
 return {x:e.clientX*W/canvas.clientWidth,y:e.clientY*H/canvas.clientHeight,t:performance.now()};
}
canvas.onpointerdown=e=>{
 if(mode!=='mouse'||phase!=='play'||e.button!==0)return;
 canvas.setPointerCapture(e.pointerId);pointer=e.pointerId;hands=[advance(null,mousePoint(e))];
};
canvas.onpointermove=e=>{if(mode==='mouse'&&phase==='play'&&pointer===e.pointerId&&hands.length)advance(hands[0],mousePoint(e))};
canvas.onlostpointercapture=canvas.onpointercancel=canvas.onpointerup=e=>{
 if(mode==='mouse'&&pointer===e.pointerId){pointer=null;hands=[]}
};
function slice(a,b,width=0){
 const dx=b.x-a.x,dy=b.y-a.y;
 for(const f of objects){
  if(f.hit||f.y>H+f.r*.2)continue;
  // Sweep the finger relative to the moving fruit, not just its final position.
  const dt=clamp(elapsed-Math.max(a.clock??elapsed,f.born??0),0,.22);
  const x0=a.x-f.x+f.vx*dt,y0=a.y-f.y+f.vy*dt-gravity*dt*dt/2;
  const u=b.x-f.x-x0,v=b.y-f.y-y0;
  const t=clamp(-(x0*u+y0*v)/(u*u+v*v||1),0,1);
  if(Math.hypot(x0+t*u,y0+t*v)>f.r+width)continue;
  f.hit=true;count++;combo=elapsed-lastCut<=.8?combo+1:1;lastCut=elapsed;
  maxCombo=Math.max(maxCombo,combo);
  const add=combo>1?15:10;score+=add;
  const angle=Math.atan2(dy,dx);
  for(const s of [-1,1])pieces.push({...f,side:s,a:angle,vx:f.vx*.4-s*Math.sin(angle)*235,vy:f.vy*.25+s*Math.cos(angle)*235-130,spin:s*rnd(.7,2.4),life:.86});
  const juice=['#fd2848','#ffac00','#ff4751','#b3ec0a'][f.k];
  for(let i=0;i<26;i++){
   const dir=rnd(0,6.283),v=rnd(95,530);
   drops.push({x:f.x,y:f.y,vx:v*Math.cos(dir)+dx*.45,vy:v*Math.sin(dir)-70,r:rnd(2,10),life:rnd(.27,.63),color:i%5?juice:'white'});
  }
  texts.push({x:clamp(f.x,76,W-76),y:clamp(f.y-42,146,H-50),life:.8,add,combo});
  tone(760, .10,85,.14);tone(470*Math.pow(1.08,Math.min(combo,9)),.24,1000+Math.min(combo,15)*45,.13,.025);
 }
}
const gravity=1070;
function spawn(){
 const stage=Math.floor(elapsed/10),n=wave===0?1:Math.min(W<600?2:4,1+stage+(wave%3!==0?1:0));
 const spread=Math.min(182,W*.72/n),center=wave===0?W*.5:rnd(.26*W+spread*(n-1)*.32,.74*W-spread*(n-1)*.32);
 const top=W<600?rnd(234,355):rnd(168,322);
 for(let i=0;i<n;i++){
  const k=(wave+i)%4,r=Math.min([74,60,63,55][k],W*.115);
  const x=clamp(center+spread*(i-(n-1)*.5),r*1.4,W-r*1.4);
  const start=x+rnd(-.14,.14)*W,y=H+r+10+i*26;
  const vy=-Math.sqrt(2*gravity*(y-top-rnd(-35,50)));
  objects.push({x:start,y,r,k,born:elapsed,a:rnd(-.6,.6),spin:rnd(-1.55,1.55),vx:(x-start)*gravity/-vy,vy});
 }
 wave++;next=elapsed+1.62-stage*.24;
}
function update(dt){
 elapsed+=dt;
 if(elapsed>=30){finish();return}
 if(elapsed>=next&&elapsed<29.38)spawn();
 objects=objects.filter(f=>!f.hit&&(f.y<H+f.r*1.4||f.vy<0));
 for(const arr of [texts,pieces,drops]){
  for(let i=arr.length-1;i>=0;i--)if((arr[i].life-=dt)<=0)arr.splice(i,1);
 }
 for(const arr of [objects,pieces,drops])for(const f of arr){
  f.x+=f.vx*dt;f.y+=f.vy*dt+gravity*dt*dt/2;f.vy+=gravity*dt;if(f.spin)f.a+=f.spin*dt;
 }
 for(const p of texts)p.y-=92*dt;
}
function label(t,x,y,size,color='#fff',align='center'){
 c.save();c.textAlign=align;c.textBaseline='middle';c.font='1000 '+size+'px "Microsoft YaHei", Arial,sans-serif';
 c.lineWidth=Math.max(3,size*.145);c.lineJoin='round';c.strokeStyle='#031e50';c.strokeText(t,x,y);c.fillStyle=color;c.fillText(t,x,y);c.restore();
}
function drawFruit(f){
 const half=!!f.side,r=f.r,cell=fruit.naturalWidth/4,ch=fruit.naturalHeight/2,sz=r*(half?1.10:1.18);
 if(!cell)return;
 c.save();c.translate(f.x,f.y);c.rotate(f.a);
 c.shadowColor='#001e48aa';c.shadowBlur=8;c.shadowOffsetY=6;
 if(half){
  c.globalAlpha=Math.min(1,f.life*4);
  c.beginPath();c.rect(-sz,0,sz*2,sz*f.side);c.clip();
 }
 c.drawImage(fruit,f.k*cell+2,half?ch+2:1,cell-4,ch-4,-sz,-sz-(half?0:sz*.04),2*sz,2*sz);
 c.restore();
}
function dot(x,y,r,color){
 c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.fillStyle=color;c.fill();
}
function trails(now){
 for(const h of hands){
  h.path=h.path.filter(p=>now-p.t<155);
  c.save();c.lineCap='round';c.lineJoin='round';
  for(let z=0;z<3;z++){
   c.strokeStyle=['#004a90','#05ebff','#fff'][z];
   for(let i=1;i<h.path.length;i++){
    const a=h.path[i-1],b=h.path[i],s=1-(now-b.t)/155;
    c.lineWidth=Math.max(1,[22,17,8][z]*s);c.globalAlpha=Math.max(.05,s);
    c.beginPath();c.moveTo(a.x,a.y);c.lineTo(b.x,b.y);c.stroke();
   }
  }
  c.globalAlpha=h.missing?Math.max(0,1-(now-h.p.t)/profiles[level].gap):1;
  const {x,y}=h.p;
  c.shadowColor='#00efff';c.shadowBlur=16;
  dot(x,y,14,'#00367d');dot(x,y,11,'#00ebff');dot(x,y,7,'white');
  if(steady&&['ready','lost'].includes(phase)){
   c.beginPath();c.arc(x,y,23,-Math.PI/2,-Math.PI/2+Math.min(1,(now-steady)/650)*Math.PI*2);
   c.strokeStyle='#ffe034';c.lineWidth=5;c.stroke();
  }
  c.restore();
 }
}
function pill(x,y,w,h){
 c.beginPath();c.roundRect(x,y,w,h,h/2);c.fillStyle='#021c4acc';c.fill();c.lineWidth=2;c.strokeStyle='#ffffffca';c.stroke();
}
function hud(){
 const left=Math.ceil(30-elapsed),narrow=W<690;
 c.save();c.translate(leftInset,topInset);
 if(narrow)c.scale(.63,.63);
 pill(0,0,164,57);label('得分',43,29,21);label(score,114,30,35,'#ffdf31');
 if(elapsed-lastCut<.8&&combo>=2)label(combo+' 连击！',82,90,29,'#ffdf31');
 c.restore();
 c.save();c.translate(W/2,topInset+(narrow?78:29));
 if(narrow)c.scale(.77,.77);
 const x=0,y=0;
 pill(x-71,y-29,142,58);
 label(left+' s',x,y-4,31,left<=5?'#ff885c':'white');
 c.fillStyle='#00e9fa';c.fillRect(x-47,y+15,94*(1-elapsed/30),4);
 if(recorder?.state==='recording')dot(x-50,y-5,6,'#ff4242');
 c.restore();
}
function paint(now){
 for(const f of objects)if(!f.hit)drawFruit(f);
 for(const p of pieces)drawFruit(p);
 for(const d of drops){c.globalAlpha=clamp(d.life*4,0,1);dot(d.x,d.y,d.r,d.color)}
 c.globalAlpha=1;
 c.globalAlpha=1;trails(now);
 for(const f of texts){
  c.globalAlpha=Math.min(1,f.life*4);
  label('+'+f.add,f.x,f.y,45,'#ffe335');
  if(f.combo>1)label(f.combo+' 连击',f.x,f.y+39,24);
 }
 c.globalAlpha=1;
 if(phase==='play'||phase==='lost')hud();
 if(phase==='count')label(Math.ceil(remaining),W/2,H*.46,148,'#ffe13a');
}
function loop(now){
 requestAnimationFrame(loop);
 const dt=clamp((now-prev)/1000,0,.18);prev=now;
 if(!['ready','count','play','lost','load'].includes(phase))return;
 backdrop();
 if(phase==='load')return;
 if(mode==='hand'){
  try{track(now)}catch(e){failCamera(e);return}
  if(now-lastSeen>240){hands=[];steady=0}
  if(phase==='count'&&now-lastSeen>600){screen('ready');notify('请举手，让指尖回到画面中')}
  if(phase==='play'&&now-lastSeen>1200){
   screen('lost');notify('已暂停计时 · 举手回到画面继续');
   if(recorder?.state==='recording')recorder.pause();
  }
 }
 if(phase==='count'){
  remaining-=dt;
  if(remaining<=0){
   screen('play');tone(1000,.32,1300);
   if(recorder?.state==='paused')recorder.resume();else if(elapsed===0)beginRecording();
  }else if(beep!==Math.ceil(remaining)){beep=Math.ceil(remaining);tone(540,.17)}
 }
 if(phase==='play'){
  update(dt);if(phase!=='play')return;
  if(mode==='hand'&&now-lastSeen>380)label('请将手移回画面',W/2,H-75,24);
 }
 paint(now);
}
screen('home');requestAnimationFrame(loop);
