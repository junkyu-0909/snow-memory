/*
 * A Little Christmas Wish — 2008
 * VS Code: 使用 Live Server 打开 index.html（localhost）。
 * 四幕：Web Audio 吹雪 → Hands 拆礼物／相册 → Pose 旋转木马 → Face 张嘴吃蛋糕。
 * p5.js 负责画布动画；原生 DOM / Web Audio 负责界面和声音输入。
 * OpenProcessing 迁移说明见 README.md；DOM 页面不能仅粘贴此文件运行。
 */
'use strict';
const el = id => document.getElementById(id);
const COLORS = ['#FF3045', '#FFE600', '#39FF65', '#2878FF', '#FF39C8'];
const BREATH_HOLD_SECONDS = .38;
const MIC_CALIBRATION_MS = 1800;
// 礼盒沿用树的百分比坐标，礼物使用各自独立的透明原图抠图。
const GIFTS = [
  {title:'A Pink Princess Dress',memory:'Soft pink lace and ribbons, tucked away for a special day.',image:'assets/gift-princess-dress.png',x:47,y:31,color:'#e2a0ae'},
  {title:'A Pink Star Wand',memory:'A pearly little star for a birthday wish.',image:'assets/gift-star-wand.png',x:55,y:49,color:'#dbad86'},
  {title:'A Brown Teddy Bear',memory:'A soft brown bear with a paw raised to say hello.',image:'assets/gift-teddy-bear.png',x:47,y:66,color:'#b58566'}
];
let snow = [], gust = [], state = 'snow', transitionStarted = 0, lastFrame = 0;
let breath = 0, wind = 0, sustainedBlow = 0, simulatedUntil = 0;
let audioContext = null, micStream = null, analyser = null, waveform = null, spectrum = null;
let micStarting = false, calibrationEnd = 0, calibration = [], noiseFloor = .003, highNoiseFloor = 0, micGeneration = 0;
let microphoneMessage = 'Enable your microphone, or click “Blow a wish”.', lastStatus = 0;
let spriteCache = new Map(), opened = new Set(), activeGift = -1, giftVersion = 0;
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
let gentle = reducedMotion.matches;

function setup() {
  const canvas = createCanvas(windowWidth, windowHeight);
  canvas.parent('stage'); pixelDensity(Math.min(window.devicePixelRatio || 1, 1.5));
  createSnow(); buildLights(); buildGifts(); bindControls(); bindArcade(); layoutRoom(); initV3();
  lastFrame = performance.now(); setGentle(gentle);
  el('loading-note').hidden = true;
}
function createSnow() {
  const count = Math.min(650, Math.max(200, Math.round(width * height / 2500)));
  snow = Array.from({length:count},()=>({x:random(width),y:random(height),size:random(1.4,6),speed:random(15,55),phase:random(TWO_PI),depth:random(.4,1.5),vx:0,vy:0}));
}
function draw() {
  const now = performance.now(), dt = Math.min((now-lastFrame)/1000,.05); lastFrame = now;
  clear(); tickV3(now,dt); readBreath(now); wind += (breath-wind)*(1-Math.exp(-dt*6));
  if (state === 'snow') {
    sustainedBlow = breath > .3 ? sustainedBlow + dt : Math.max(0,sustainedBlow-dt*2);
    if (sustainedBlow >= BREATH_HOLD_SECONDS) beginTransition(now);
    drawSnow(now,dt,1);
  } else if (state === 'transition') {
    const age = (now-transitionStarted)/1000;
    drawSnow(now,dt,Math.max(0,1-age/2)); drawGust(dt,age);
    if (age >= 3.6) enterRoom();
  } else if (state === 'arcade-transition') {
    drawArcadeTransition(now);
  } else if (['room','hall','winter','ending','celebration'].includes(state)) {
    drawExtraScenes(now,dt);
  } else if (state === 'arcade') {
    updateGame(now,dt);
  }
  if (now-lastStatus>250) { updateStatus(now); lastStatus=now; }
}
function drawSnow(now,dt,opacity) {
  const ctx=drawingContext; ctx.save();
  const strength=state==='transition'?1.5:wind;
  for(const p of snow){
    const flow=Math.sin(now*.0006+p.phase)*13;
    p.vx+=(flow+strength*760*p.depth-p.vx)*(1-Math.exp(-dt*3));
    p.vy+=(p.speed-strength*180*p.depth-p.vy)*(1-Math.exp(-dt*3));
    p.x+=p.vx*dt;p.y+=p.vy*dt;
    if(p.x>width+30)p.x=-30;if(p.x< -30)p.x=width+30;
    if(p.y>height+30)p.y=-30;if(p.y< -30)p.y=height+30;
    ctx.globalAlpha=opacity*(p.depth>.9?.8:.45);ctx.fillStyle='#fff7ef';
    if(p.size>4){ctx.shadowColor='#fff7ef';ctx.shadowBlur=9;}else ctx.shadowBlur=0;
    ctx.beginPath();ctx.arc(p.x,p.y,p.size/2,0,Math.PI*2);ctx.fill();
  }ctx.restore();
}
function beginTransition(now) {
  if(state!=='snow')return;
  state='transition';transitionStarted=now;
  gust=Array.from({length:gentle?100:240},()=>({x:random(-width,width),y:random(height),r:random(30,160),speed:random(450,950),phase:random(TWO_PI)}));
  // 先用风雪遮住画面，再交叉淡入室内背景。
  el('blow-button').disabled=true;el('mic-button').disabled=true;
  microphoneMessage='Your wish is finding its way home…';
}
function drawGust(dt,age) {
  if(age>.8&&document.body.dataset.scene!=='transition')document.body.dataset.scene='transition';
  const envelope=Math.sin(Math.PI*Math.min(1,age/3.6));
  const ctx=drawingContext;ctx.save();
  ctx.fillStyle=`rgba(218,228,237,${envelope*(gentle?.07:.14)})`;ctx.fillRect(0,0,width,height);
  for(const p of gust){
    p.x+=p.speed*dt;p.y+=Math.sin(age*2+p.phase)*50*dt;
    if(p.x>width+p.r)p.x=-p.r;
    const grad=ctx.createRadialGradient(p.x,p.y,0,p.x,p.y,p.r);
    grad.addColorStop(0,`rgba(255,251,242,${envelope*(gentle?.09:.14)})`);grad.addColorStop(1,'rgba(255,251,242,0)');
    ctx.fillStyle=grad;ctx.fillRect(p.x-p.r,p.y-p.r,p.r*2,p.r*2);
  }ctx.restore();
}
function enterRoom() {
  stopTracker();musicScene('opening');setRoomTrackingHint();
  state='room';document.body.dataset.scene='room';
  el('room-scene').inert=false;el('room-scene').setAttribute('aria-hidden','false');
  el('snow-scene').setAttribute('aria-hidden','true');
  el('chapter').textContent='CHRISTMAS 2008 · A LITTLE WORLD OF MY OWN';
  el('story-title').innerHTML='Under the Christmas Tree<span class="title-star" aria-hidden="true">✦</span>';
  el('story-hint').textContent='Pinch a ribbon. Draw a little light. Find a memory.';
  el('mic-button').hidden=true;el('blow-button').hidden=true;el('breath-controls').hidden=true;el('reset-button').hidden=false;
  stopMicrophone();updateStatus(performance.now());
  layoutRoom();
}
function resetExperience(){
  resetV3();
  stopCamera();stopMicrophone();resetGame();el('arcade-scene').inert=true;el('arcade-scene').setAttribute('aria-hidden','true');
  el('story-controls').inert=false;el('arcade-entry').disabled=false;
  if(el('gift-dialog').open)el('gift-dialog').close();
  state='snow';document.body.dataset.scene='snow';transitionStarted=0;
  breath=0;wind=0;sustainedBlow=0;simulatedUntil=0;gust=[];createSnow();
  el('room-scene').inert=true;el('room-scene').setAttribute('aria-hidden','true');el('snow-scene').setAttribute('aria-hidden','false');
  el('chapter').textContent='CHRISTMAS 2008 · MY THIRD BIRTHDAY';
  el('story-title').innerHTML='A Little<br>Christmas Wish<span class="title-star" aria-hidden="true">✦</span>';
  el('story-hint').textContent='Make a wish. Gently blow.';
  el('mic-button').hidden=false;el('blow-button').hidden=false;el('breath-controls').hidden=false;el('reset-button').hidden=true;
  el('mic-button').disabled=false;el('blow-button').disabled=false;el('mic-button').textContent='Enable microphone';
  microphoneMessage='Enable your microphone, or click “Blow a wish”.';
  opened.clear();el('gifts').querySelectorAll('button').forEach(b=>b.classList.remove('opened'));updateStatus(performance.now());
}
function bindControls(){
  el('mic-button').addEventListener('click',()=>{if(analyser)calibrateMic();else startMicrophone();});
  el('blow-button').addEventListener('click',simulateBlow);
  el('reset-button').addEventListener('click',resetExperience);
  el('motion-button').addEventListener('click',()=>setGentle(!gentle));
  el('close-gift').addEventListener('click',()=>el('gift-dialog').close());
  el('keep-exploring').addEventListener('click',()=>el('gift-dialog').close());
  el('gift-dialog').addEventListener('close',()=>{
    if(el('gift-dialog').open)return;
    cancelUnwrap();
    giftVersion++;
    document.querySelector(`[data-gift="${activeGift}"]`)?.focus();
  });
  el('gift-dialog').addEventListener('click',e=>{if(e.target===el('gift-dialog')){const r=e.target.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)e.target.close();}});
  window.addEventListener('keydown',e=>{if(e.code==='KeyB'&&!e.repeat&&!['INPUT','BUTTON'].includes(e.target.tagName)&&!el('gift-dialog').open)simulateBlow();});
  document.addEventListener('visibilitychange',()=>{lastFrame=performance.now();sustainedBlow=0;simulatedUntil=0;if(document.hidden&&analyser){stopMicrophone();microphoneMessage='Microphone paused. Enable it again when you are ready.';el('mic-button').textContent='Enable microphone';el('mic-button').disabled=false;}});
  window.addEventListener('pagehide',stopMicrophone);
}
function simulateBlow(){if(state==='snow')simulatedUntil=performance.now()+1200;}
function setGentle(value){gentle=value;document.body.classList.toggle('gentle',value);el('motion-button').setAttribute('aria-pressed',String(value));el('motion-button').textContent=value?'Colorful flicker':'Gentle lights';}
function addBulb(parent,x,y,index,tree=false){
  const bulb=document.createElement('i');bulb.className=tree?'bulb tree-bulb':'bulb';
  bulb.style.left=`${x}%`;bulb.style.top=`${y}%`;
  bulb.style.setProperty('--lamp',COLORS[index%COLORS.length]);
  bulb.style.setProperty('--speed',`${1.2+(index*7%13)/10}s`);bulb.style.setProperty('--delay',`${-(index*.37)%5}s`);parent.append(bulb);
}
function buildLights(){
  const parent=el('string-lights');
  // 与 SVG 两段二次曲线保持一致，灯泡挂在线上。
  const curves=[[-20,25,360,110,735,32],[735,32,1100,100,1460,20],[-20,76,380,150,740,78],[740,78,1110,150,1460,72],[1390,100,1310,450,1400,780]];
  let index=0;
  curves.forEach((c,line)=>{const count=line===4?13:17;for(let i=0;i<count;i++){const t=(i+.5)/count,u=1-t;const x=u*u*c[0]+2*u*t*c[2]+t*t*c[4],y=u*u*c[1]+2*u*t*c[3]+t*t*c[5];addBulb(parent,x/14.4,y/9,index++);}});
  const tree=el('tree-lights');
  // 灯和礼物使用同一张 736×545 背景照片的归一化坐标。
  for(let row=0;row<7;row++){const y=14+row*8;const half=2+row*1.6;for(let i=0;i<4;i++){addBulb(tree,47-half+i*half*2/3,y+Math.sin(i*1.6+row),index++,true);}}
}
function buildGifts(){
  GIFTS.forEach((gift,index)=>{const button=document.createElement('button');button.type='button';button.className='present';button.dataset.gift=index;
    button.style.setProperty('--x',`${gift.x}%`);button.style.setProperty('--y',`${gift.y}%`);button.style.setProperty('--wrap',gift.color);button.style.setProperty('--tilt',`${index%2?7:-7}deg`);
    button.setAttribute('aria-label',`Open present ${index+1}: ${gift.title}`);
    button.style.setProperty('--gift-col',index%3);button.style.setProperty('--gift-row',Math.floor(index/3));button.innerHTML='<span class="gift-box-art" aria-hidden="true"></span><span class="tiny-ribbon" aria-hidden="true"></span><span class="bow" aria-hidden="true">∞</span><span class="present-label">Pick me up</span>';
    button.addEventListener('click',()=>openGift(index));el('gifts').append(button);
  });
}
function loadGiftSheet(path){
  if(!spriteCache.has(path))spriteCache.set(path,new Promise((resolve,reject)=>{const img=new Image();img.onload=()=>resolve(img);img.onerror=()=>{spriteCache.delete(path);reject(new Error('Image could not be loaded'));};img.src=path;}));
  return spriteCache.get(path);
}
async function revealGift(index){
  if(state!=='room')return;
  const gift=GIFTS[index],version=++giftVersion;activeGift=index;
  el('gift-title').textContent=gift.title;el('gift-memory').textContent=gift.memory;
  const picture=el('gift-image');
  picture.hidden=true;
  el('gift-progress').textContent='Unwrapping your present…';
  if(!el('gift-dialog').open)el('gift-dialog').showModal();
  try{const img=await loadGiftSheet(gift.image);if(version!==giftVersion||!el('gift-dialog').open)return;
    picture.src=img.src;
    picture.alt=gift.title;
    picture.hidden=false;
    opened.add(index);document.querySelector(`[data-gift="${index}"]`).classList.add('opened');
    el('gift-progress').textContent=`${opened.size} OF ${GIFTS.length} LITTLE MEMORIES FOUND`;
    if(opened.size===GIFTS.length)el('story-hint').textContent='Merry Christmas. Happy third birthday, little me.';
  }catch{if(version===giftVersion)el('gift-progress').textContent='This present could not load. Please try again.';}
}
async function startMicrophone(){
  if(micStarting||state!=='snow')return;
  if(!window.isSecureContext||!navigator.mediaDevices?.getUserMedia){microphoneMessage='Use localhost / HTTPS for the microphone, or click “Blow a wish”.';return;}
  micStarting=true;const generation=++micGeneration;el('mic-button').disabled=true;microphoneMessage='Opening microphone…';
  let pendingContext=null,pendingStream=null;
  try{
    const Audio=window.AudioContext||window.webkitAudioContext;if(!Audio)throw new Error('Web Audio is unavailable');
    pendingContext=new Audio();await pendingContext.resume();
    pendingStream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:{ideal:true},noiseSuppression:false,autoGainControl:false},video:false});
    if(generation!==micGeneration||state!=='snow'||document.hidden){pendingStream.getTracks().forEach(t=>t.stop());await pendingContext.close();return;}
    audioContext=pendingContext;micStream=pendingStream;
    analyser=audioContext.createAnalyser();analyser.fftSize=2048;analyser.smoothingTimeConstant=.35;
    audioContext.createMediaStreamSource(micStream).connect(analyser); // 不接扬声器，避免回授。
    waveform=new Float32Array(analyser.fftSize);spectrum=new Float32Array(analyser.frequencyBinCount);
    el('mic-button').textContent='Recalibrate microphone';calibrateMic();
  }catch(error){pendingStream?.getTracks().forEach(t=>t.stop());if(pendingContext&&pendingContext.state!=='closed')await pendingContext.close().catch(()=>{});
    if(generation===micGeneration)microphoneMessage=error.name==='NotAllowedError'?'Microphone permission was declined. Click “Blow a wish” instead.':'Microphone unavailable. Use “Blow a wish”, or try again.';
  }finally{if(generation===micGeneration){micStarting=false;el('mic-button').disabled=state!=='snow';}}
}
function calibrateMic(){
  calibration=[];
  calibrationEnd=performance.now()+MIC_CALIBRATION_MS;
  sustainedBlow=0;
  microphoneMessage='Stay quiet for two seconds. Then gently blow toward the microphone.';
}

function measureBreath(){
  analyser.getFloatTimeDomainData(waveform);
  let sum=0;
  for(const sample of waveform)sum+=sample*sample;
  analyser.getFloatFrequencyData(spectrum);
  let total=0, high=0, highPeak=0;
  const binHz=audioContext.sampleRate/analyser.fftSize;
  for(let i=Math.ceil(250/binHz);i<spectrum.length&&i*binHz<=8000;i++){
    const energy=Math.pow(10,spectrum[i]/10);
    total+=energy;
    if(i*binHz>=1800){
      high+=energy;
      highPeak=Math.max(highPeak,energy);
    }
  }
  return {rms:Math.sqrt(sum/waveform.length),total,high,highPeak};
}

function readBreath(now){
  let power=0;
  if(analyser&&audioContext?.state==='running'&&state==='snow'){
    const sample=measureBreath();
    if(now<calibrationEnd){
      // 给背景音乐的降音量留出时间，再采集环境底噪。
      if(calibrationEnd-now<MIC_CALIBRATION_MS-450)calibration.push(sample);
    }else{
      if(calibrationEnd){
        const index=Math.floor(calibration.length*.75);
        noiseFloor=calibration.sort((a,b)=>a.rms-b.rms)[index]?.rms??.003;
        highNoiseFloor=calibration.sort((a,b)=>a.high-b.high)[index]?.high??0;
        calibration=[];
        calibrationEnd=0;
        microphoneMessage='Make a wish. Give the microphone one soft, steady puff.';
      }
      const {rms,total,high,highPeak}=sample;
      const sensitivity=Number(el('sensitivity').value);
      const threshold=Math.max(.008,noiseFloor*2.1)/sensitivity;
      // 气流的高频通常较分散。过滤集中在少数频点的哨声和乐音。
      const broadband=high>total*.18&&highPeak<high*.24;
      if(rms>threshold&&high>highNoiseFloor*3&&broadband){
        power=Math.min(1,rms/threshold*.45);
      }
    }
  }
  if(now<simulatedUntil&&state==='snow')power=1;
  breath=power;el('breath-level').value=wind;
}
function stopMicrophone(){
  ++micGeneration;micStarting=false;micStream?.getTracks().forEach(t=>t.stop());micStream=null;
  const oldContext=audioContext;audioContext=null;analyser=null;waveform=null;spectrum=null;
  if(oldContext&&oldContext.state!=='closed')oldContext.close().catch(()=>{});
  calibration=[];calibrationEnd=0;breath=0;el('breath-level').value=0;
}
function updateStatus(now){
  const message=state==='room'?`${opened.size} / ${GIFTS.length} presents opened · Click a ribbon-wrapped gift.`:state==='transition'?'Your wish is finding its way home…':analyser&&now<calibrationEnd?'Stay quiet for two seconds. Calibrating…':microphoneMessage;
  if(el('status').textContent!==message)el('status').textContent=message;
}
function windowResized(){resizeCanvas(windowWidth,windowHeight);createSnow();layoutRoom();layoutGame();resizeCarousel();}
// CDN 加载失败时给出实际可见的提示。
window.addEventListener('load',()=>{if(typeof window.p5==='undefined')el('loading-note').textContent='p5.js could not load. Check your connection and reload.';});

/* ── 第二幕坐标与第三幕转场 ──────────────────────────────────── */
let roomMap={scale:1,left:0,top:0}, lightFlight=[];
function layoutRoom(){
  const scale=Math.max(window.innerWidth/736,window.innerHeight/545);
  const left=(window.innerWidth-736*scale)/2,top=(window.innerHeight-545*scale)/2;
  roomMap={scale,left,top};Object.assign(el('room-world').style,{width:`${736*scale}px`,height:`${545*scale}px`,left:`${left}px`,top:`${top}px`});
}
function beginArcade(){
  if(!['room','winter'].includes(state)||el('gift-dialog').open||el('album-dialog').open)return;
  stopTracker();musicScene('playtime');el('winter-scene').inert=true;el('winter-scene').setAttribute('aria-hidden','true');
  state='arcade-transition';transitionStarted=performance.now();el('arcade-entry').disabled=true;el('room-scene').inert=true;el('story-controls').inert=true;
  const lamps=el('tree-lights').children;
  lightFlight=Array.from(lamps,(lamp,index)=>({x:parseFloat(lamp.style.left)/100,y:parseFloat(lamp.style.top)/100,color:COLORS[index%5],index}));
  prepareArcade();
}
function drawArcadeTransition(now){
  const t=Math.min(1,(now-transitionStarted)/3000),ease=t*t*(3-2*t),ctx=drawingContext;
  if(t>.26)document.body.dataset.scene='arcade-transition';
  ctx.save();ctx.fillStyle=`rgba(31,13,27,${Math.sin(Math.PI*t)*.3})`;ctx.fillRect(0,0,width,height);
  const w=Math.min(width*.94,1380),h=Math.min(height*.92,880),left=(width-w)/2,top=(height-h)/2;
  for(const p of lightFlight){
    const perimeter=(p.index/lightFlight.length)*4,side=Math.floor(perimeter),u=perimeter-side;
    const targets=[[left+u*w,top],[left+w,top+u*h],[left+(1-u)*w,top+h],[left,top+(1-u)*h]];
    const [tx,ty]=targets[side];const x=(roomMap.left+p.x*736*roomMap.scale)*(1-ease)+tx*ease,y=(roomMap.top+p.y*545*roomMap.scale)*(1-ease)+ty*ease;
    ctx.globalAlpha=Math.sin(Math.PI*t)*.9;ctx.shadowColor=p.color;ctx.shadowBlur=gentle?6:18;ctx.fillStyle=p.color;ctx.beginPath();ctx.arc(x,y,4,0,Math.PI*2);ctx.fill();
  }ctx.restore();if(t>=1)enterArcade();
}
function enterArcade(){
  stopTracker();musicScene('playtime');
  state='arcade';document.body.dataset.scene='arcade';el('arcade-scene').inert=false;el('arcade-scene').setAttribute('aria-hidden','false');el('room-scene').setAttribute('aria-hidden','true');
  layoutGame();el('start-camera').focus();
}
function returnToTree(){
  stopTracker();musicScene('opening');setRoomTrackingHint();['hall-scene','winter-scene','ending-scene'].forEach(id=>{el(id).inert=true;el(id).setAttribute('aria-hidden','true')});
  stopCamera();resetGame();state='room';document.body.dataset.scene='room';
  el('arcade-scene').inert=true;el('arcade-scene').setAttribute('aria-hidden','true');el('room-scene').inert=false;el('room-scene').setAttribute('aria-hidden','false');el('story-controls').inert=false;el('arcade-entry').disabled=false;
  layoutRoom();el('arcade-entry').focus();
}

/* ── 游戏状态：6 个蛋糕；玩具、漏接不扣分；闭嘴才能重新接 ────── */
const GAME_CONFIG={goal:6,speed:.28175,gap:.9,closeTime:.18,hitBefore:.06,hitAfter:.035};
const CAKE_ORDER=[9,0,4,6,1,8,2,3,5,7];
let game,gameImages=null,gameImagePromise=null,foodNode=null;
let gameLayout={width:1000,height:450,mouthX:.82,mouthY:.44,size:120};
let cameraStream=null,faceModel=null,facePromise=null,cameraGeneration=0;
let lastFaceAt=-Infinity,lastDetection=0,lastVideoTime=-1,smoothedJaw=0,mouthOpen=false,mouthBlend=1;
let mouthCandidate=false,mouthCandidateSince=0,spaceHeld=false,feedbackUntil=0;

function resetGame(){
  game={phase:'idle',mode:null,count:0,sequence:0,cakeIndex:0,food:null,delay:1.2,armed:false,closedTime:0,valid:false};
  mouthOpen=false;mouthBlend=1;spaceHeld=false;feedbackUntil=0;
  if(foodNode){foodNode.remove();foodNode=null;}
  el('bite-effects').replaceChildren();el('win-panel').hidden=true;el('game-splash').hidden=false;
  el('start-camera').disabled=false;el('keyboard-mode').disabled=false;el('start-camera').textContent='Start & Enable Camera';
  el('camera-message').textContent='Six cakes to win. Misses and toys never take points away.';
  el('pause-game').disabled=true;el('pause-game').textContent='Pause';
  el('mouth-sensitivity').disabled=false;el('game-status').textContent='Open for cake. Close for toys.';
  updateProgress();drawChild();
}
function prepareArcade(){resetGame();loadGameImages().then(()=>{drawChild();layoutGame();}).catch(()=>{el('camera-message').textContent='A picture is missing. Check the assets folder and try again.';});}
function loadGameImages(){
  if(!gameImagePromise)gameImagePromise=Promise.all(['assets/child-birthday.png','assets/cakes.png','assets/jewel-cake.png'].map(loadGiftSheet)).then(([child,cakes,jewel])=>{gameImages={child,cakes,jewel};return gameImages;}).catch(error=>{gameImagePromise=null;throw error;});
  return gameImagePromise;
}
function bindArcade(){
  resetGame();el('arcade-entry').addEventListener('click',beginArcade);
  el('back-tree').addEventListener('click',returnToTree);el('win-back').addEventListener('click',returnToTree);
  el('start-camera').addEventListener('click',startCameraGame);el('keyboard-mode').addEventListener('click',startKeyboardGame);
  el('pause-game').addEventListener('click',togglePause);
  el('play-again').addEventListener('click',()=>{stopCamera();prepareArcade();el('start-camera').focus();});
  el('mouth-sensitivity').addEventListener('input',()=>{game.armed=false;game.closedTime=0;});
  window.addEventListener('keydown',e=>{if(state==='arcade'&&game.mode==='keyboard'&&e.code==='Space'&&!['INPUT','BUTTON'].includes(e.target.tagName)){e.preventDefault();spaceHeld=true;}});
  window.addEventListener('keyup',e=>{if(e.code==='Space')spaceHeld=false;});
  window.addEventListener('blur',()=>{spaceHeld=false;});
  document.addEventListener('visibilitychange',()=>{if(document.hidden&&state==='arcade'&&['ready','playing'].includes(game.phase)){game.phase='paused';game.armed=false;game.closedTime=0;stopCamera();spaceHeld=false;el('pause-game').disabled=false;el('pause-game').textContent='Resume';el('game-status').textContent='Paused while you were away. Press Resume when ready.';}});
  window.addEventListener('pagehide',()=>{stopCamera();faceModel?.close();faceModel=null;});
  if(typeof ResizeObserver!=='undefined')new ResizeObserver(layoutGame).observe(el('game-screen'));
}
function layoutGame(){
  if(!gameImages)return;
  const screen=el('game-screen').getBoundingClientRect(),child=el('child-canvas').getBoundingClientRect();
  if(screen.width<1||screen.height<1)return;
  gameLayout={width:screen.width,height:screen.height,mouthX:(child.left-screen.left+child.width*.485)/screen.width,mouthY:(child.top-screen.top+child.height*.442)/screen.height,size:Math.max(64,Math.min(135,screen.width*.115))};
  el('cake-lane').style.top=`${gameLayout.mouthY*gameLayout.height+gameLayout.size/2+7}px`;renderFood();
}
function drawChild(){
  if(!gameImages)return;const canvas=el('child-canvas'),ctx=canvas.getContext('2d'),img=gameImages.child,fw=img.width/2,h=img.height;
  ctx.clearRect(0,0,724,1086);ctx.drawImage(img,fw,0,fw,h,0,0,724,1086);
  // 身体和帽子固定用右帧，只混合左帧的闭嘴局部，避免两帧位置差导致全身跳动。
  if(mouthBlend>.01){ctx.save();ctx.globalAlpha=mouthBlend;ctx.beginPath();ctx.ellipse(352,479,47,30,0,0,Math.PI*2);ctx.clip();ctx.drawImage(img,fw*.502,h*.414,fw*.128,h*.056,306,450,93,61);ctx.restore();}
}
function spawnFood(){
  // 前两个为蛋糕，然后每四件中穿插一个玩具。每次只滑入一件。
  const toy=game.sequence>=2&&game.sequence%4===2,index=CAKE_ORDER[game.cakeIndex%CAKE_ORDER.length];
  game.food={kind:toy?'toy':'cake',variant:toy?Math.floor(game.sequence/4)%2:index,x:-.12,dy:0,vy:0,age:0,phase:'sliding'};
  if(!toy)game.cakeIndex++;game.sequence++;createFoodNode();
}
function createFoodNode(){
  foodNode?.remove();if(!game.food)return;
  const food=game.food;foodNode=document.createElement('div');foodNode.className='food';
  const art=document.createElement('div');art.className='food-art';
  if(food.kind==='cake'){
    art.classList.add('cake-art');art.style.backgroundImage=`url('${food.variant===9?'assets/jewel-cake.png':'assets/cakes.png'}')`;
    if(food.variant!==9){art.style.backgroundSize='300% 300%';art.style.backgroundPosition=`${food.variant%3*50}% ${Math.floor(food.variant/3)*50}%`;}else art.style.backgroundSize='contain';
    foodNode.dataset.kind='cake';
  }else if(food.variant===0){
    art.classList.add('cube-art');art.innerHTML='<div>'+Array.from({length:9},(_,i)=>`<i style="background:${COLORS[(i*3)%5]}"></i>`).join('')+'</div>';foodNode.dataset.kind='toy';
  }else{
    art.classList.add('car-art');art.innerHTML='<span class="car-window"></span><i></i><i></i>';foodNode.dataset.kind='toy';
  }
  const skate=document.createElement('span');skate.className='food-skate';skate.innerHTML='<i></i><i></i>';
  foodNode.append(art,skate);el('food-layer').append(foodNode);renderFood();
}
function resolveBite(food){
  if(food.phase!=='sliding')return;
  food.phase='eaten';food.age=0;game.armed=false;game.closedTime=0;
  if(food.kind==='cake'){game.count=Math.min(GAME_CONFIG.goal,game.count+1);setFeedback('Yum! Close your mouth for the next cake.','sweet');updateProgress();}
  else setFeedback('Oops! That’s a toy! Close and try the next one.','oops');
  if(game.count>=GAME_CONFIG.goal)winGame();
}
function updateGame(now,dt){
  animateChild(now);if(game.mode==='camera')detectMouth(now);
  else if(game.mode==='keyboard'){game.valid=true;mouthOpen=spaceHeld;}
  mouthBlend+=(Number(!mouthOpen)-mouthBlend)*(1-Math.exp(-dt*14));drawChild();
  if(game.phase==='paused'||game.phase==='idle'||game.phase==='loading'||game.phase==='won')return;
  if(!game.valid){game.armed=false;game.closedTime=0;el('game-status').textContent='Find your face in the camera. The cakes will wait.';el('mouth-state').textContent='Waiting for you ♡';return;}
  if(!mouthOpen){game.closedTime+=dt;if(game.closedTime>=GAME_CONFIG.closeTime)game.armed=true;}else game.closedTime=0;
  if(game.phase==='ready'){
    el('game-status').textContent='Close your mouth to get ready. Your first cake is on its way.';
    if(game.armed){game.phase='playing';game.delay=1.1;el('game-splash').hidden=true;}else return;
  }
  el('mouth-state').textContent=mouthOpen?(game.armed?'Open wide!':'Close before the next bite'):'Ready for a sweet bite ♡';
  if(now>feedbackUntil)el('game-status').textContent=game.mode==='keyboard'?'Hold Space to open. Release to close. Let toys pass.':game.armed?'Open for cake. Stay closed for toys.':'Close your mouth before the next bite.';
  if(!game.food){game.delay-=dt;if(game.delay<=0)spawnFood();return;}
  const food=game.food;food.age+=dt;
  if(food.phase==='sliding'){
    food.x+=GAME_CONFIG.speed*dt;
    const inRange=food.x>=gameLayout.mouthX-GAME_CONFIG.hitBefore&&food.x<=gameLayout.mouthX+GAME_CONFIG.hitAfter;
    if(inRange&&mouthOpen&&game.armed)resolveBite(food);
    else if(food.x>gameLayout.mouthX+GAME_CONFIG.hitAfter){food.phase='falling';food.age=0;if(food.kind==='cake')setFeedback('That one slipped away. Another cake is coming!','miss');}
  }else if(food.phase==='falling'){
    food.vy+=760*dt;food.dy+=food.vy*dt;food.x+=.06*dt;
    if(food.dy>gameLayout.height+gameLayout.size)removeFood();
  }else if(food.phase==='eaten'&&food.age>.32)removeFood();
  renderFood();
}
function removeFood(){foodNode?.remove();foodNode=null;game.food=null;game.delay=GAME_CONFIG.gap;}
function renderFood(){
  const food=game?.food;if(!food||!foodNode)return;
  const near=food.phase==='eaten'?1:Math.max(0,Math.min(1,(food.x-(gameLayout.mouthX-.15))/.15));
  const scale=food.phase==='eaten'?Math.max(.02,1-food.age/.32):1-near*.36;
  foodNode.style.width=`${gameLayout.size}px`;foodNode.style.height=`${gameLayout.size}px`;
  foodNode.style.left=`${food.x*100}%`;foodNode.style.top=`${gameLayout.mouthY*gameLayout.height+food.dy}px`;
  foodNode.style.transform=`translate(-50%,-50%) scale(${scale}) rotate(${food.phase==='falling'?food.age*60:Math.sin(food.age*5)*2}deg)`;
  foodNode.style.opacity=food.phase==='eaten'?String(Math.max(0,1-food.age/.32)):'1';
}
function updateProgress(){
  el('cake-progress').replaceChildren();for(let i=0;i<GAME_CONFIG.goal;i++){const icon=document.createElement('span');icon.className=i<game.count?'cake-dot filled':'cake-dot';icon.textContent='🧁';icon.setAttribute('aria-hidden','true');el('cake-progress').append(icon);}
  el('cake-progress').setAttribute('aria-label',`${game.count} of ${GAME_CONFIG.goal} cakes eaten`);
}
function setFeedback(message,type){
  feedbackSound(type);el('child-canvas').parentElement.classList.remove('bite-happy','bite-oops');if(type!=='miss'){void el('child-canvas').offsetWidth;el('child-canvas').parentElement.classList.add(type==='sweet'?'bite-happy':'bite-oops');}
  feedbackUntil=performance.now()+1700;el('game-status').textContent=message;
  const pop=document.createElement('span');pop.className=`bite-pop ${type}`;pop.textContent=type==='sweet'?(lastPraise.toUpperCase()+'! ✦'):type==='oops'?'OOPS!':'NEXT ONE ♡';pop.style.left=`${gameLayout.mouthX*100-10}%`;pop.style.top=`${gameLayout.mouthY*100-15}%`;el('bite-effects').append(pop);pop.addEventListener('animationend',()=>pop.remove(),{once:true});
}
function winGame(){
  game.phase='won';stopCamera();stopTracker();spaceHeld=false;mouthOpen=false;removeFood();
  el('pause-game').disabled=true;el('game-status').textContent='Six sweet wishes. Happy birthday, little me.';
  startCelebration();
}

/* ── 摄像头嘴巴输入：阈值滞回、短暂稳定判断、无脸时暂停 ───────── */
const MP='./vendor/mediapipe';
async function getFaceModel(){
  if(faceModel)return faceModel;
  if(!facePromise)facePromise=(async()=>{
    const {FaceLandmarker,FilesetResolver}=await import(MP+'/vision_bundle.mjs');
    const vision=await FilesetResolver.forVisionTasks(MP+'/wasm');
    faceModel=await FaceLandmarker.createFromOptions(vision,{baseOptions:{modelAssetPath:MP+'/face_landmarker.task',delegate:'CPU'},runningMode:'VIDEO',numFaces:1,outputFaceBlendshapes:true,minFaceDetectionConfidence:.5,minFacePresenceConfidence:.5,minTrackingConfidence:.5});
    return faceModel;
  })().catch(error=>{facePromise=null;throw error;});
  return facePromise;
}
async function startCameraGame(){
  if(state!=='arcade'||game.phase==='loading'||game.phase==='won')return;
  stopTracker();
  // file:// can grant camera permission but cannot import the local face module.
  if(window.location?.protocol==='file:'){
    el('camera-message').textContent='Please open this game with VS Code Live Server. Double-clicking index.html cannot load face tracking.';
    return;
  }
  stopCamera();const generation=cameraGeneration;game.mode='camera';game.phase='loading';game.armed=false;game.closedTime=0;game.valid=false;
  el('start-camera').disabled=true;el('start-camera').textContent='Preparing camera…';el('camera-message').textContent='Loading your birthday game. Please allow camera access.';
  let pending=null,stage='camera';
  try{
    if(!window.isSecureContext||!navigator.mediaDevices?.getUserMedia)throw new Error('Use localhost or HTTPS to enable the camera.');
    pending=await navigator.mediaDevices.getUserMedia({video:{width:640,height:480,facingMode:'user'},audio:false});
    if(generation!==cameraGeneration||state!=='arcade'||document.hidden){pending.getTracks().forEach(t=>t.stop());return;}
    cameraStream=pending;const video=el('face-video');video.srcObject=pending;stage='video';await video.play();
    el('camera-peek').hidden=false;
    el('camera-message').textContent='Camera ready. Loading face tracking…';
    stage='model';await getFaceModel();
    stage='pictures';await loadGameImages();
    if(generation!==cameraGeneration||state!=='arcade'||document.hidden)return;
    game.phase='ready';lastFaceAt=-Infinity;lastDetection=0;lastVideoTime=-1;smoothedJaw=0;mouthOpen=false;mouthCandidate=false;mouthCandidateSince=performance.now();
    el('camera-peek').hidden=false;el('game-splash').hidden=true;el('pause-game').disabled=false;el('pause-game').textContent='Pause';el('mouth-sensitivity').disabled=false;
    el('game-status').textContent='Face the camera and close your mouth to get ready.';layoutGame();
  }catch(error){
    if(generation!==cameraGeneration)return;pending?.getTracks().forEach(t=>t.stop());stopCamera();game.phase='idle';el('game-splash').hidden=false;
    console.error('Birthday camera startup failed:',stage,error);
    el('camera-message').textContent=cameraErrorMessage(error,stage);
  }finally{if(generation===cameraGeneration||game.phase==='idle'){el('start-camera').disabled=false;el('start-camera').textContent='Start & Enable Camera';}}
}
function cameraErrorMessage(error,stage){
  if(stage==='model')return 'Camera permission worked, but face tracking could not load. Extract the full ZIP including vendor, and open with VS Code Live Server. ('+(error.name||'Model error')+')';
  if(stage==='pictures')return 'Camera and face tracking are ready, but game pictures are missing. Keep the assets folder beside index.html.';
  if(!window.isSecureContext||!navigator.mediaDevices?.getUserMedia)return 'Please open this game on localhost with VS Code Live Server, or use HTTPS.';
  if(error.name==='NotAllowedError')return 'Camera permission was declined or blocked. Allow Camera in the browser site settings and retry.';
  if(error.name==='NotFoundError')return 'No camera was found. Connect or enable your webcam, then retry.';
  if(error.name==='NotReadableError'||error.name==='AbortError')return 'The camera could not start. Close other apps using it, check Windows camera access, then retry.';
  if(error.name==='OverconstrainedError')return 'This camera does not support the requested video settings. Try another camera or the keyboard.';
  if(stage==='video')return 'Camera access worked, but the preview could not play. Retry in Chrome or Edge, or use the keyboard.';
  return 'Camera startup failed ('+(error.name||'Unknown error')+'). Retry, or use the keyboard.';
}
function stopCamera(){
  cameraGeneration++;cameraStream?.getTracks().forEach(track=>track.stop());cameraStream=null;
  const video=el('face-video');video.pause();video.srcObject=null;el('camera-peek').hidden=true;
  if(game)game.valid=false;mouthOpen=false;lastFaceAt=-Infinity;
}
function detectMouth(now){
  if(!cameraStream||!faceModel||['loading','paused','won'].includes(game.phase))return;
  const video=el('face-video');
  if(video.readyState>=2&&now-lastDetection>=85&&video.currentTime!==lastVideoTime){
    lastDetection=now;lastVideoTime=video.currentTime;
    try{
      const result=faceModel.detectForVideo(video,now),lm=result.faceLandmarks?.[0];
      if(lm){
        lastFaceAt=now;const blend=result.faceBlendshapes?.[0]?.categories?.find(c=>c.categoryName==='jawOpen');
        const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
        // 同时看实际唇间距：张嘴不一定伴随很大的下颌表情分数。
        const lipRatio=distance(lm[13],lm[14])/Math.max(.001,distance(lm[78],lm[308]));
        const jaw=Math.max(blend?.score||0,lipRatio*.9);
        smoothedJaw=smoothedJaw*.45+jaw*.55;
        const threshold=Number(el('mouth-sensitivity').value),candidate=mouthOpen?smoothedJaw>threshold*.55:smoothedJaw>threshold;
        if(candidate!==mouthCandidate){mouthCandidate=candidate;mouthCandidateSince=now;}
        if(now-mouthCandidateSince>=80)mouthOpen=mouthCandidate;
      }else{lastFaceAt=-Infinity;mouthOpen=false;smoothedJaw=0;mouthCandidate=false;mouthCandidateSince=now;}
    }catch(error){stopCamera();game.phase='idle';el('game-splash').hidden=false;el('start-camera').disabled=false;el('camera-message').textContent='Face tracking stopped. Start the camera again or try the keyboard.';}
  }
  game.valid=now-lastFaceAt<500;
}
async function startKeyboardGame(){
  if(state!=='arcade'||game.phase==='won')return;
  stopCamera();const generation=cameraGeneration;game.mode='keyboard';game.phase='loading';game.armed=false;game.closedTime=0;spaceHeld=false;
  try{await loadGameImages();if(state!=='arcade'||game.mode!=='keyboard'||generation!==cameraGeneration)return;
    game.valid=true;game.phase='ready';el('game-splash').hidden=true;el('pause-game').disabled=false;el('pause-game').textContent='Pause';el('mouth-sensitivity').disabled=true;
    el('game-screen').setAttribute('tabindex','-1');el('game-screen').focus();layoutGame();
  }catch{game.phase='idle';el('camera-message').textContent='Game pictures could not load. Check the assets folder.';}
}
function togglePause(){
  if(game.phase==='paused'){
    if(game.mode==='camera')startCameraGame();else{game.phase='ready';game.armed=false;game.closedTime=0;spaceHeld=false;el('pause-game').textContent='Pause';el('game-screen').focus();}
  }else if(['ready','playing'].includes(game.phase)){game.phase='paused';game.armed=false;game.closedTime=0;el('pause-game').textContent='Resume';el('game-status').textContent='Take your time. Press Resume when you are ready.';}
}

/* V3 · 四幕与手势。依赖均从本地 vendor 读取；不上传摄像头画面。
 * OpenProcessing: setup/draw 可保留；需迁移 DOM、CSS、本地模型资源路径，
 * 并在支持 camera/microphone 的 HTTPS 运行环境承载完整页面。
 */
const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v));
const mix=(a,b,t)=>a+(b-a)*t;
const smooth=t=>t*t*(3-2*t);
let experienceEntered=false,muted=false,musicVolume=.55,musicCurrent='opening',musicDuckUntil=0;
const musicTracks={opening:new Audio('assets/opening.m4a'),playtime:new Audio('assets/playtime.m4a'),ending:new Audio('assets/ending.m4a')};
Object.values(musicTracks).forEach(a=>{a.loop=true;a.preload='metadata';a.volume=0;});
let soundContext=null,lastPraise='Good',lastSfxAt=0,fireNoise=null;
let unwrap={phase:'closed',progress:0,released:false,grab:null,started:0,index:-1};
let album={page:0,scale:1,x:0,y:0,grab:null,pair:null};
const ALBUM=[{file:'memory-1.jpg',title:'Christmas lights, little footsteps.',alt:'Two children standing beneath a Christmas Santa decoration'},
 {file:'memory-2.jpg',title:'A little hat. A very big day.',alt:'A childhood portrait wearing a birthday hat'},
 {file:'memory-3.jpg',title:'So much happiness around one little cake.',alt:'Two children celebrating beside a birthday cake'},
 {file:'memory-4.jpg',title:'A wish shared is a little warmer.',alt:'Two children leaning toward birthday candles',crop:true}];
let drawnLights=[],lightTrail=[],lastPaint=0,hoverGift=null,hoverSince=0,orbHover=false;
let tracker={stream:null,kind:null,phase:'off',generation:0,model:null,lastAt:0,lastTime:-1,hands:[],primary:null,previousPinch:false,releaseGate:true,visibleAt:0,error:null};
const models={};let visionFilesPromise=null;
let hall={started:0,progress:0,palmBase:0,palmHold:0,auto:false,exitAt:0};
let winter={angle:0,speed:0,target:0,stars:0,lastStarAt:-Infinity,raised:0,spread:0,spreadLatch:false,paradeUntil:0,paradeCooldown:0,calibration:[],baseYaw:null,yaw:0,manual:0,bodySeen:0,pose:null};
let carouselArt=null,celebration={started:0,particles:[],launches:0,lastLaunch:0},lastTick=0;

function initV3(){
  el('tracking-panel').hidden=true;el('sound-toggle').textContent='♫ Sound on';
  el('enter-memory').addEventListener('click',()=>enterMemory(true));el('enter-quiet').addEventListener('click',()=>enterMemory(false));
  el('sound-toggle').addEventListener('click',()=>{muted=!muted;if(!muted)unlockSound();else window.speechSynthesis?.cancel();syncSoundButton();});
  el('music-volume').addEventListener('input',e=>{musicVolume=Number(e.target.value);if(musicVolume>0&&!muted)unlockSound();});
  el('tracking-toggle').addEventListener('click',()=>tracker.phase==='on'||tracker.phase==='loading'?stopTracker():startTracker(state==='winter'?'pose':'hands'));
  el('memory-orb').addEventListener('click',openAlbum);
  el('album-close').addEventListener('click',()=>el('album-dialog').close());
  el('album-prev').addEventListener('click',()=>albumPage(-1));el('album-next').addEventListener('click',()=>albumPage(1));
  el('album-dialog').addEventListener('close',()=>{album.grab=null;album.pair=null;tracker.releaseGate=true;el('album-dialog').querySelector('.modal-cursor')?.remove();el('memory-orb').focus();});
  el('album-dialog').addEventListener('wheel',e=>{e.preventDefault();album.scale=clamp(album.scale-e.deltaY*.001, .7,1.45);renderAlbum();},{passive:false});
  el('album-globe').addEventListener('pointerdown',e=>{if(e.target.closest('button'))return;album.grab={x:e.clientX,y:e.clientY,bx:album.x,by:album.y,pointer:true};el('album-globe').setPointerCapture(e.pointerId);});
  el('album-globe').addEventListener('pointermove',e=>{if(album.grab?.pointer){album.x=album.grab.bx+e.clientX-album.grab.x;album.y=album.grab.by+e.clientY-album.grab.y;renderAlbum();}});
  el('album-globe').addEventListener('pointerup',()=>album.grab=null);
  el('ribbon-grip').addEventListener('pointerdown',e=>{if(unwrap.phase!=='ready')return;unwrap.grab={x:e.clientX,y:e.clientY,mouse:true};el('ribbon-grip').setPointerCapture(e.pointerId);});
  el('ribbon-grip').addEventListener('pointermove',e=>{if(unwrap.grab?.mouse)pullRibbon(e.clientX,e.clientY);});
  el('ribbon-grip').addEventListener('pointerup',()=>{unwrap.grab=null;});
  el('unwrap-click').addEventListener('click',()=>{if(unwrap.phase==='ready'){unwrap.phase='auto';unwrap.started=performance.now();}});
  el('winter-entry').addEventListener('click',beginHall);el('hall-back').addEventListener('click',returnToTree);
  el('push-door').addEventListener('click',()=>{hall.auto=true;el('door-instruction').textContent='Your winter adventure is waiting…';});
  el('winter-back').addEventListener('click',returnToTree);el('winter-birthday').addEventListener('click',beginArcade);
  el('body-enable').addEventListener('click',()=>startTracker('pose'));el('body-calibrate').addEventListener('click',calibrateBody);
  el('turn-left').addEventListener('click',()=>winter.manual=-.75);el('turn-right').addEventListener('click',()=>winter.manual=.75);
  el('turn-stop').addEventListener('click',()=>{winter.manual=0;winter.target=0;});
  el('catch-star').addEventListener('click',collectStar);el('light-parade').addEventListener('click',startParade);
  el('ending-replay').addEventListener('click',resetExperience);
  const text='HAPPY BIRTHDAY';for(const ch of text){const flag=document.createElement('span');flag.textContent=ch===' '?'✦':ch;el('party-bunting').append(flag);}
  carouselArt=new Image();carouselArt.onload=()=>{drawCarousel(performance.now());paintDoorView();};carouselArt.src='assets/carousel-parts.png';resizeCarousel();
  loadGiftSheet('assets/christmas-hall.png').then(img=>{const c=document.createElement('canvas');c.width=400;c.height=1000;c.className='door-texture';c.getContext('2d').drawImage(img,img.width*.395,img.height*.115,img.width*.208,img.height*.752,0,0,400,1000);el('door-leaf').append(c);}).catch(()=>{});
  window.addEventListener('keydown',e=>{if(el('album-dialog').open){if(e.code==='ArrowRight')albumPage(1);if(e.code==='ArrowLeft')albumPage(-1);}if(state==='winter'&&!e.target.matches('input,button')){if(e.code==='ArrowLeft')winter.manual=-.75;if(e.code==='ArrowRight')winter.manual=.75;}});
  window.addEventListener('keyup',e=>{if(state==='winter'&&['ArrowLeft','ArrowRight'].includes(e.code))winter.manual=0;});
  window.addEventListener('blur',()=>{winter.manual=0;winter.target=0;});
  document.addEventListener('visibilitychange',()=>{if(document.hidden){stopTracker();Object.values(musicTracks).forEach(a=>a.pause());soundContext?.suspend();spaceHeld=false;winter.manual=0;winter.target=0;unwrap.grab=null;}else{lastTick=performance.now();if(experienceEntered&&!muted)unlockSound();}});
  window.addEventListener('pagehide',()=>{stopTracker();Object.values(models).forEach(m=>m?.then(model=>model.close()).catch(()=>{}));Object.values(musicTracks).forEach(a=>a.pause());soundContext?.close();});
  for(const a of Object.values(musicTracks))a.addEventListener('error',()=>{el('sound-toggle').textContent='♫ Audio unavailable · retry';});
  document.addEventListener('pointerdown',()=>{if(experienceEntered&&!muted)unlockSound();},{passive:true});
}
function setRoomTrackingHint(){el('tracking-toggle').textContent='Enable hand gestures';el('tracking-status').textContent='Mouse controls are always available.';}
function enterMemory(sound){experienceEntered=true;muted=!sound;el('welcome').hidden=true;unlockSound();syncSoundButton();}
function syncSoundButton(){el('sound-toggle').textContent=muted?'♫ Sound off':'♫ Sound on';el('sound-toggle').setAttribute('aria-pressed',String(muted));}
function unlockSound(){
  if(muted||document.hidden)return;
  if(!soundContext){const AudioClass=window.AudioContext||window.webkitAudioContext;if(AudioClass)soundContext=new AudioClass();}
  soundContext?.resume().catch(()=>{});
  const a=musicTracks[musicCurrent];if(a?.paused)a.play().catch(()=>{el('sound-toggle').textContent='♫ Click to play';});
}
function musicScene(name){musicCurrent=name;if(experienceEntered&&!muted)unlockSound();}
function tickMusic(now,dt){
  const duck=state==='snow'&&analyser?.12:now<musicDuckUntil?.25:el('album-dialog').open?.45:1;
  for(const [name,a]of Object.entries(musicTracks)){
    const target=experienceEntered&&!muted&&!document.hidden&&name===musicCurrent?musicVolume*.6*duck:0;
    a.volume=clamp(mix(a.volume,target,1-Math.exp(-dt*1.9)));
    if(a.volume<.001&&name!==musicCurrent&&!a.paused)a.pause();
  }
}
function note(freq,time,length,gain=.1,type='sine'){
  if(muted||!experienceEntered||!soundContext||soundContext.state!=='running')return;
  const c=soundContext,o=c.createOscillator(),g=c.createGain();o.type=type;o.frequency.setValueAtTime(freq,time);g.gain.setValueAtTime(0,time);g.gain.linearRampToValueAtTime(gain,time+.008);g.gain.exponentialRampToValueAtTime(.0001,time+length);o.connect(g);g.connect(c.destination);o.start(time);o.stop(time+length+.03);o.onended=()=>{o.disconnect();g.disconnect();};
}
function chime(kind='sweet'){
  if(!soundContext||muted)return;const t=soundContext.currentTime;
  const seq=kind==='sweet'?[659,831,988]:kind==='win'?[523,659,784,1047]:kind==='oops'?[330,247]:kind==='door'?[147,196]:[440,330];
  seq.forEach((f,i)=>note(f,t+i*.095,.35,kind==='door'?.025:.07,'sine'));
}
function speakPraise(word){
  if(muted||!experienceEntered||!('speechSynthesis'in window))return;
  const u=new SpeechSynthesisUtterance(word+'!');u.lang='en-US';const voice=speechSynthesis.getVoices().find(v=>v.lang.startsWith('en')&&/female|zira|aria|samantha/i.test(v.name))||speechSynthesis.getVoices().find(v=>v.lang.startsWith('en'));if(voice)u.voice=voice;
  u.rate=1.08;u.pitch=word==='Oh'?.85:1.28;u.volume=.8;speechSynthesis.cancel();speechSynthesis.speak(u);
}
function feedbackSound(type){
  if(type==='sweet'){lastPraise=['Good','Excellent','Yummy','Great'][(game.count-1)%4];speakPraise(lastPraise);}
  else speakPraise(type==='oops'?'Oops':'Oh');
  musicDuckUntil=performance.now()+1200;chime(type);
}
function burstSound(){
  if(!soundContext||muted||!experienceEntered)return;const c=soundContext,t=c.currentTime;
  if(!fireNoise){fireNoise=c.createBuffer(1,c.sampleRate*.8,c.sampleRate);const d=fireNoise.getChannelData(0);for(let i=0;i<d.length;i++)d[i]=(Math.random()*2-1)*Math.exp(-i/d.length*5);}
  const s=c.createBufferSource(),filter=c.createBiquadFilter(),g=c.createGain();s.buffer=fireNoise;filter.type='lowpass';filter.frequency.setValueAtTime(2300,t);filter.frequency.exponentialRampToValueAtTime(180,t+.65);g.gain.setValueAtTime(.20,t);g.gain.exponentialRampToValueAtTime(.001,t+.75);s.connect(filter);filter.connect(g);g.connect(c.destination);s.start();s.onended=()=>{s.disconnect();g.disconnect();filter.disconnect();};
  [1200,1750,2300].forEach((f,i)=>note(f,t+.1+i*.07,.5,.028));
}

/* 放大礼物，选中动作必须先释放，才能抓取丝带。 */
function openGift(index){
  if(state!=='room'||el('album-dialog').open||el('gift-dialog').open)return;
  giftVersion++;
  activeGift=index;unwrap={phase:opened.has(index)?'revealed':'ready',index,progress:0,released:false,grab:null,started:performance.now()};
  const dialog=el('gift-dialog');dialog.classList.toggle('unwrapped',opened.has(index));dialog.style.setProperty('--gift-col',index%3);dialog.style.setProperty('--gift-row',Math.floor(index/3));dialog.style.setProperty('--pull','0');
  el('unwrap-hint').textContent='Release your fingers, then pinch the ribbon and pull right.';el('unwrap-progress').style.width='0%';dialog.showModal();tracker.releaseGate=true;chime();
  if(opened.has(index))revealGift(index);
}
function pullRibbon(x,y){
  if(!unwrap.grab||unwrap.phase!=='ready')return;
  const r=el('large-gift').getBoundingClientRect();unwrap.progress=clamp((x-unwrap.grab.x)/Math.max(100,r.width*.48));
  renderRibbon();if(unwrap.progress>=1)finishUnwrap();
}
function renderRibbon(){el('gift-dialog').style.setProperty('--pull',unwrap.progress);el('unwrap-progress').style.width=`${unwrap.progress*100}%`;}
function finishUnwrap(){
  if(!['ready','auto'].includes(unwrap.phase))return;
  unwrap.phase='opening';unwrap.started=performance.now();unwrap.grab=null;unwrap.progress=1;renderRibbon();chime();el('unwrap-hint').textContent='A little piece of childhood…';
}
function cancelUnwrap(){unwrap.phase='closed';unwrap.grab=null;tracker.releaseGate=true;el('hand-cursor').hidden=true;el('gift-dialog').querySelector('.modal-cursor')?.remove();}
function tickUnwrap(now,dt){
  if(!el('gift-dialog').open)return;
  if(unwrap.phase==='auto'){unwrap.progress=clamp((now-unwrap.started)/950);renderRibbon();if(unwrap.progress===1)finishUnwrap();}
  if(unwrap.phase==='ready'&&!unwrap.grab&&unwrap.progress>0){unwrap.progress=Math.max(0,unwrap.progress-dt*.8);renderRibbon();}
  if(unwrap.phase==='opening'&&now-unwrap.started>720){unwrap.phase='revealed';el('gift-dialog').classList.add('unwrapped');revealGift(unwrap.index);}
}
function openAlbum(){
  if(state!=='room'||el('gift-dialog').open||el('album-dialog').open)return;
  album={page:0,scale:.88,x:0,y:0,grab:null,pair:null};updateAlbum();el('album-dialog').showModal();tracker.releaseGate=true;chime();renderAlbum();
}
function albumPage(delta){album.page=(album.page+delta+ALBUM.length)%ALBUM.length;updateAlbum();chime();}
function updateAlbum(){
  const p=ALBUM[album.page],photo=el('album-photo');photo.src='assets/'+p.file;photo.alt=p.alt;
  let canvas=el('album-crop');if(!canvas){canvas=document.createElement('canvas');canvas.id='album-crop';photo.parentElement.append(canvas);}
  photo.hidden=!!p.crop;canvas.hidden=!p.crop;canvas.setAttribute('role','img');canvas.setAttribute('aria-label',p.alt);
  if(p.crop){const page=album.page;loadGiftSheet('assets/'+p.file).then(img=>{if(album.page!==page)return;const sy=Math.round(img.height*.1985),sh=Math.round(img.height*.6015);canvas.width=img.width;canvas.height=sh;canvas.getContext('2d').drawImage(img,0,sy,img.width,sh,0,0,img.width,sh);}).catch(()=>{el('album-caption').textContent='This photograph could not load. Please try another page.';});}
  el('album-caption').textContent=p.title;el('album-page').textContent=`0${album.page+1} / 04`;
}
function renderAlbum(){album.x=clamp(album.x,-innerWidth*.22,innerWidth*.22);album.y=clamp(album.y,-innerHeight*.16,innerHeight*.16);el('album-globe').style.transform=`translate(${album.x}px,${album.y}px) scale(${album.scale})`;}
function clearHover(){document.querySelectorAll('.present.preselected').forEach(b=>b.classList.remove('preselected'));el('memory-orb').classList.remove('preselected');hoverGift=null;orbHover=false;}
function nearestRoomItem(x,y){
  let result=null,best=Infinity;
  for(const button of [...el('gifts').children,el('memory-orb')]){
    const rect=button.getBoundingClientRect();
    const distance=Math.hypot(x-rect.left-rect.width/2,y-rect.top-rect.height/2);
    const radius=Math.max(52,Math.max(button.offsetWidth,button.offsetHeight)*.85);
    if(distance<radius&&distance<best){
      best=distance;
      result=button.id==='memory-orb'?'orb':Number(button.dataset.gift);
    }
  }
  return result;
}
function addDrawnLight(x,y,now){
  const rx=(x-roomMap.left)/(736*roomMap.scale),ry=(y-roomMap.top)/(545*roomMap.scale);
  const half=.022+Math.max(0,ry-.1)*.22;
  if(ry<.08||ry>.78||Math.abs(rx-.47)>half)return;
  if(now-lastPaint<70||drawnLights.length>180)return;lastPaint=now;
  const bulb=document.createElement('i');bulb.className='drawn-bulb';bulb.style.left=`${rx*100}%`;bulb.style.top=`${ry*100}%`;bulb.style.setProperty('--lamp',COLORS[drawnLights.length%5]);el('tree-lights').append(bulb);drawnLights.push(bulb);
  lightTrail.push({x,y,life:1,color:COLORS[drawnLights.length%5]});
}

/* 单一摄像头管理：房间/门口 hands，户外 pose，游戏 face；不同时占用设备。 */
async function getTrackingModel(kind){
  if(!models[kind])models[kind]=(async()=>{
    const lib=await import(MP+'/vision_bundle.mjs');
    if(!visionFilesPromise)visionFilesPromise=lib.FilesetResolver.forVisionTasks(MP+'/wasm').catch(e=>{visionFilesPromise=null;throw e;});
    const files=await visionFilesPromise;
    const common={baseOptions:{modelAssetPath:MP+'/'+(kind==='hands'?'hand_landmarker.task':'pose_landmarker_lite.task'),delegate:'CPU'},runningMode:'VIDEO'};
    return kind==='hands'?lib.HandLandmarker.createFromOptions(files,{...common,numHands:2,minHandDetectionConfidence:.55,minTrackingConfidence:.5}):lib.PoseLandmarker.createFromOptions(files,{...common,numPoses:1,minPoseDetectionConfidence:.5,minTrackingConfidence:.5,outputSegmentationMasks:false});
  })().catch(e=>{delete models[kind];throw e;});
  return models[kind];
}
async function startTracker(kind){
  if(!['room','hall','winter'].includes(state))return;
  if(location.protocol==='file:'||!isSecureContext||!navigator.mediaDevices?.getUserMedia){el('tracking-status').textContent='Open with VS Code Live Server on localhost to use the camera.';return;}
  stopCamera();stopTracker();const gen=tracker.generation,scene=state;
  tracker.kind=kind;tracker.phase='loading';el('tracking-toggle').textContent='Cancel camera loading';el('tracking-status').textContent='Please allow camera access. Loading '+(kind==='hands'?'hand':'body')+' tracking…';
  let stream=null;
  try{
    stream=await navigator.mediaDevices.getUserMedia({video:{width:{ideal:640},height:{ideal:480},facingMode:'user'},audio:false});
    if(gen!==tracker.generation||state!==scene||document.hidden){stream.getTracks().forEach(t=>t.stop());return;}
    tracker.stream=stream;const v=el('tracking-video');v.srcObject=stream;await v.play();
    const model=await getTrackingModel(kind);
    if(gen!==tracker.generation||state!==scene||document.hidden)return;
    tracker.model=model;tracker.phase='on';tracker.lastTime=-1;tracker.lastAt=0;tracker.releaseGate=true;
    el('tracking-toggle').textContent='Camera off';el('tracking-status').textContent=kind==='hands'?'Show your hand. Release, then pinch to pick up.':'Face forward for a moment to calibrate your shoulders.';
    if(kind==='pose'){winter.manual=0;calibrateBody();}
  }catch(error){if(gen!==tracker.generation)return;stream?.getTracks().forEach(t=>t.stop());stopTracker();el('tracking-status').textContent=cameraErrorMessage(error,error.name==='NotAllowedError'||error.name==='NotReadableError'?'camera':'model');}
}
function stopTracker(){
  tracker.generation++;tracker.stream?.getTracks().forEach(t=>t.stop());tracker.stream=null;tracker.phase='off';tracker.model=null;tracker.hands=[];tracker.primary=null;tracker.previousPinch=false;tracker.releaseGate=true;
  winter.target=0;winter.pose=null;winter.raised=0;winter.spread=0;unwrap.grab=null;album.grab=null;album.pair=null;hall.palmBase=0;hall.palmHold=0;
  const v=el('tracking-video');if(v){v.pause();v.srcObject=null;}if(el('tracking-toggle'))el('tracking-toggle').textContent=state==='winter'?'Enable body gestures':'Enable hand gestures';if(el('hand-cursor'))el('hand-cursor').hidden=true;clearHover();
}
function tickTracking(now,dt){
  if(tracker.phase!=='on'||document.hidden)return;
  const v=el('tracking-video');if(v.readyState<2||v.currentTime===tracker.lastTime||now-tracker.lastAt<100)return;
  tracker.lastTime=v.currentTime;tracker.lastAt=now;
  try{
    if(tracker.kind==='hands'){const result=tracker.model.detectForVideo(v,now);handleHands(result,now,dt);}
    else {const result=tracker.model.detectForVideo(v,now);handlePose(result,now);}
  }catch(error){console.error('Gesture inference failed',error);stopTracker();el('tracking-status').textContent='Tracking paused. Enable the camera again, or use the on-screen controls.';}
}
function handInfo(lm){
  const dist=(a,b)=>Math.hypot(lm[a].x-lm[b].x,lm[a].y-lm[b].y),palm=Math.max(.025,dist(5,17));
  const finger=(tip,pip)=>dist(tip,0)>dist(pip,0)*1.14;
  const ext=[finger(8,6),finger(12,10),finger(16,14),finger(20,18)],ratio=dist(4,8)/palm;
  const cx=(lm[4].x+lm[8].x)/2,cy=(lm[4].y+lm[8].y)/2;
  return {lm,x:clamp((1-cx-.12)/.76)*innerWidth,y:clamp((cy-.08)/.80)*innerHeight,palm,ratio,point:ext[0]&&!ext[1]&&!ext[2]&&!ext[3],open:ext.every(Boolean)&&ratio>.5};
}
function handleHands(result,now,dt){
  const hands=(result.landmarks||[]).map(handInfo);tracker.hands=hands;
  if(!hands.length){tracker.primary=null;tracker.previousPinch=false;tracker.releaseGate=true;unwrap.grab=null;album.grab=null;album.pair=null;hall.palmHold=0;hall.palmBase=0;clearHover();el('hand-cursor').hidden=true;document.querySelectorAll('.modal-cursor').forEach(n=>n.hidden=true);el('tracking-status').textContent='Show your hand in the camera. Your memory will wait.';return;}
  // Prefer the hand nearest the previous cursor so two-hand model ordering cannot steal a drag.
  if(tracker.primary)hands.sort((a,b)=>Math.hypot(a.x-tracker.primary.x,a.y-tracker.primary.y)-Math.hypot(b.x-tracker.primary.x,b.y-tracker.primary.y));
  const h=hands[0],old=tracker.primary;h.x=old?mix(old.x,h.x,.55):h.x;h.y=old?mix(old.y,h.y,.55):h.y;
  h.pinch=h.ratio<(tracker.previousPinch?.48:.30);const rising=h.pinch&&!tracker.previousPinch;
  tracker.previousPinch=h.pinch;tracker.primary=h;
  if(!h.pinch)tracker.releaseGate=false;
  const cursor=el('hand-cursor');cursor.hidden=false;cursor.style.left=`${h.x}px`;cursor.style.top=`${h.y}px`;cursor.classList.toggle('pinching',h.pinch);cursor.classList.toggle('painting',h.point&&!h.pinch);
  // Dialog top layer needs its own cursor copy, otherwise the page cursor is behind it.
  const modal=el('gift-dialog').open?el('gift-dialog'):el('album-dialog').open?el('album-dialog'):null;
  let modalCursor=modal?.querySelector('.modal-cursor');if(modal&&!modalCursor){modalCursor=document.createElement('span');modalCursor.className='modal-cursor';modalCursor.textContent='✦';modalCursor.setAttribute('aria-hidden','true');modal.append(modalCursor);}
  if(modalCursor){modalCursor.hidden=false;modalCursor.style.left=`${h.x-modal.getBoundingClientRect().left}px`;modalCursor.style.top=`${h.y-modal.getBoundingClientRect().top}px`;}cursor.hidden=!!modal;
  if(state==='hall'){handlePalmPush(h,now);return;}
  if(state!=='room')return;
  if(modal){handleModalHand(h,hands,rising&&!tracker.releaseGate,now);return;}
  if(h.point&&!h.pinch){clearHover();const p=h.lm[8];addDrawnLight(clamp((1-p.x-.12)/.76)*innerWidth,clamp((p.y-.08)/.8)*innerHeight,now);el('tracking-status').textContent='A little light, drawn by you.';return;}
  const key=nearestRoomItem(h.x,h.y),orb=key==='orb';
  if(key!==hoverGift){clearHover();hoverGift=key;hoverSince=now;}
  if(orb){el('memory-orb').classList.add('preselected');orbHover=true;}else if(key!==null)el('gifts').children[key].classList.add('preselected');
  el('tracking-status').textContent=key===null?'Move toward a gift or the snow globe.':orb?'Pinch to pick up your memories.':'Pinch to pick up this present.';
  if(rising&&!tracker.releaseGate&&now-hoverSince>120){if(orb)openAlbum();else if(key!==null)openGift(key);}
}
function inside(x,y,id,padding=0){const r=el(id).getBoundingClientRect();return x>=r.left-padding&&x<=r.right+padding&&y>=r.top-padding&&y<=r.bottom+padding;}
function handleModalHand(h,hands,rising,now){
  if(el('gift-dialog').open){
    if(rising&&inside(h.x,h.y,'close-gift',18)){el('gift-dialog').close();return;}
    if(unwrap.phase==='revealed'){if(rising&&inside(h.x,h.y,'keep-exploring',18))el('gift-dialog').close();return;}
    if(!h.pinch){unwrap.released=true;unwrap.grab=null;el('unwrap-hint').textContent='Pinch the glowing ribbon tip. Pull gently to the right.';}
    if(unwrap.phase==='ready'&&rising&&unwrap.released&&inside(h.x,h.y,'ribbon-grip',42)){unwrap.grab={x:h.x,y:h.y};chime();}
    if(unwrap.grab&&!unwrap.grab.mouse&&h.pinch)pullRibbon(h.x,h.y);
  }else if(el('album-dialog').open){
    for(const id of ['album-close','album-prev','album-next'])if(rising&&inside(h.x,h.y,id,15)){el(id).click();return;}
    if(hands.length>1&&hands.every(p=>p.ratio<.45)&&!tracker.releaseGate){
      const d=Math.hypot(hands[0].x-hands[1].x,hands[0].y-hands[1].y);
      if(!album.pair)album.pair={distance:Math.max(50,d),scale:album.scale};
      album.scale=clamp(album.pair.scale*d/album.pair.distance,.70,1.45);album.grab=null;renderAlbum();
    }else{
      album.pair=null;
      if(rising&&!tracker.releaseGate)album.grab={x:h.x,y:h.y,bx:album.x,by:album.y};
      if(h.pinch&&album.grab&&!album.grab.pointer){album.x=album.grab.bx+h.x-album.grab.x;album.y=album.grab.by+h.y-album.grab.y;renderAlbum();}
      if(!h.pinch)album.grab=null;
    }
  }
}

/* 客厅推进与掌心推门 */
function setExtraScene(name){
  state=name;document.body.dataset.scene=name;
  for(const [id,s]of [['room-scene','room'],['hall-scene','hall'],['winter-scene','winter'],['arcade-scene','arcade'],['ending-scene','ending']]){el(id).inert=name!==s;el(id).setAttribute('aria-hidden',String(name!==s));}
  el('story-controls').inert=!['room','snow'].includes(name);el('tracking-panel').hidden=!['room','hall','winter'].includes(name);
}
function beginHall(){
  if(state!=='room'||el('gift-dialog').open||el('album-dialog').open)return;
  const hadHands=tracker.phase==='on';stopTracker();hall={started:performance.now(),progress:0,palmBase:0,palmHold:0,auto:false,exitAt:0};
  setExtraScene('hall');el('door-instruction').textContent='Open your palm. Hold it over the door, then gently push forward.';el('door-meter').value=0;el('push-door').disabled=false;chime('door');
  if(hadHands)startTracker('hands');
}
function handlePalmPush(h,now){
  if(now-hall.started<2400||hall.exitAt)return;
  const aligned=h.open&&Math.abs(h.x-innerWidth*.5)<innerWidth*.24&&h.y>innerHeight*.13&&h.y<innerHeight*.85;
  el('palm-target').classList.toggle('aligned',aligned);
  if(!aligned){hall.palmHold=0;hall.palmBase=0;return;}
  if(!hall.palmHold){hall.palmHold=now;hall.palmBase=h.palm;}
  if(now-hall.palmHold<550){hall.palmBase=mix(hall.palmBase,h.palm,.25);el('door-instruction').textContent='Hold still a moment…';return;}
  el('door-instruction').textContent='Gently push your open palm toward the camera.';
  hall.progress=Math.max(hall.progress,clamp((h.palm/Math.max(.025,hall.palmBase)-1)/.42));
}
function tickHall(now,dt){
  const age=(now-hall.started)/1000,approach=smooth(clamp(age/2.6));
  if(hall.auto&&age>1.4)hall.progress=clamp(hall.progress+dt*.55);
  el('hall-scene').style.setProperty('--approach',approach);el('hall-scene').style.setProperty('--door',hall.progress);el('door-meter').value=hall.progress;
  if(hall.progress>=1&&!hall.exitAt){hall.exitAt=now;el('push-door').disabled=true;el('door-instruction').textContent='Step into a little winter wonder…';burstSoundQuiet();}
  if(hall.exitAt){const exit=smooth(clamp((now-hall.exitAt)/2400));el('hall-scene').style.setProperty('--exit',exit);if(exit===1)enterWinter();}
  else el('hall-scene').style.setProperty('--exit',0);
}
function burstSoundQuiet(){chime('door');}

/* 身体转动：世界坐标肩线深度，相对正面校准，不把侧倾当成转身。 */
function calibrateBody(){winter.calibration=[];winter.baseYaw=null;winter.target=0;winter.manual=0;winter.raised=0;winter.spread=0;el('winter-status').textContent='Face the camera. Keep your shoulders still for a moment.';}
function handlePose(result,now){
  const lm=result.landmarks?.[0],w=result.worldLandmarks?.[0];
  const visible=p=>p&&((p.visibility??1)>.55)&&((p.presence??1)>.5);
  if(!lm||!w||!visible(lm[11])||!visible(lm[12])){winter.pose=null;winter.target=0;winter.raised=0;winter.spread=0;el('tracking-status').textContent='Show both shoulders. The carousel will slow down and wait.';return;}
  winter.pose=lm;winter.bodySeen=now;
  const shoulderX=Math.abs(w[12].x-w[11].x),z=w[12].z-w[11].z,yaw=Math.atan2(z,Math.max(.06,shoulderX));
  if(winter.baseYaw===null){winter.calibration.push(yaw);if(winter.calibration.length>=12){winter.calibration.sort((a,b)=>a-b);winter.baseYaw=winter.calibration[6];el('winter-status').textContent='Turn your shoulders. Let the little world turn with you.';}return;}
  winter.yaw=mix(winter.yaw,yaw-winter.baseYaw,.25);const amount=Math.abs(winter.yaw)<.13?0:Math.sign(winter.yaw)*(Math.abs(winter.yaw)-.13);
  winter.target=clamp(amount*1.8,-1.25,1.25);el('tracking-status').textContent='Turn · raise one hand · open both arms';
  const shoulderSpan=Math.abs(lm[12].x-lm[11].x),wrists=visible(lm[15])&&visible(lm[16]);
  const spread=wrists&&lm[15].y<lm[11].y+.22&&lm[16].y<lm[12].y+.22&&Math.abs(lm[15].x-lm[16].x)>shoulderSpan*2.1;
  const oneRaised=wrists&&((lm[15].y<lm[11].y-.13)!==(lm[16].y<lm[12].y-.13));
  if(spread){if(!winter.spread)winter.spread=now;if(now-winter.spread>650&&!winter.spreadLatch){startParade();winter.spreadLatch=true;}winter.raised=0;}
  else {winter.spread=0;winter.spreadLatch=false;if(oneRaised){if(!winter.raised)winter.raised=now;if(winter.raised>0&&now-winter.raised>650){collectStar();winter.raised=-1;}}else winter.raised=0;}
}
function enterWinter(){
  stopTracker();setExtraScene('winter');musicScene('playtime');winter.target=0;winter.manual=0;winter.speed=0;winter.pose=null;resizeCarousel();
  el('winter-status').textContent='Turn your shoulders to set the carousel in motion.';el('tracking-status').textContent='Enable body gestures, or use the buttons below.';el('tracking-toggle').textContent='Enable body gestures';
}
function collectStar(){
  const now=performance.now();if(state!=='winter'||winter.stars>=3||now-winter.lastStarAt<1700)return;
  winter.lastStarAt=now;winter.stars++;el('winter-stars').textContent='★ '.repeat(winter.stars)+'☆ '.repeat(3-winter.stars);el('winter-stars').setAttribute('aria-label',`${winter.stars} of 3 stars collected`);el('winter-status').textContent=['','A star for the lights.','A star for the ribbons.','A star for the little world inside you.'][winter.stars];chime();
  for(let i=0;i<38;i++)lightTrail.push({x:innerWidth*.5+(Math.random()-.5)*120,y:innerHeight*.19+Math.random()*60,life:1.5,color:COLORS[i%5],fall:true});
}
function startParade(){
  const now=performance.now();if(state!=='winter'||now<winter.paradeCooldown)return;
  winter.paradeUntil=now+6000;winter.paradeCooldown=now+8500;el('winter-status').textContent='A little Christmas parade, just for you.';chime('win');
}
function resizeCarousel(){const c=el('carousel-canvas');if(!c)return;const d=Math.min(devicePixelRatio||1,1.5);c.width=Math.round(innerWidth*d);c.height=Math.round(innerHeight*d);c.getContext('2d').setTransform(d,0,0,d,0,0);}
function paintDoorView(){
  let view=el('door-carousel');if(!view){view=document.createElement('canvas');view.id='door-carousel';view.setAttribute('aria-hidden','true');el('door-view').append(view);}
  const source=el('carousel-canvas');view.width=source.width;view.height=source.height;view.getContext('2d').drawImage(source,0,0);
}
function drawCarousel(now){
  if(!carouselArt?.complete||!carouselArt.naturalWidth)return;
  const c=el('carousel-canvas'),ctx=c.getContext('2d'),vw=innerWidth,vh=innerHeight;ctx.clearRect(0,0,vw,vh);
  const size=Math.min(vw*.71,vh*1.05),x=vw*.56,y=vh*.57,aw=carouselArt.naturalWidth,ah=carouselArt.naturalHeight;
  // Atlas cell coordinates are normalized to avoid assumptions about generated resolution.
  const sprite=(rect,dx,dy,dw,dh)=>ctx.drawImage(carouselArt,rect[0]*aw,rect[1]*ah,rect[2]*aw,rect[3]*ah,dx,dy,dw,dh);
  ctx.save();ctx.translate(x,y);ctx.fillStyle='#ffd98122';ctx.beginPath();ctx.ellipse(0,size*.31,size*.48,size*.10,0,0,Math.PI*2);ctx.fill();
  // Platform and its moving gold radial marks.
  sprite([.50,.165,.50,.28],-size*.48,size*.12,size*.96,size*.30);
  ctx.save();ctx.translate(0,size*.25);ctx.scale(1,.22);ctx.rotate(winter.angle);ctx.strokeStyle='#e5ba6266';ctx.lineWidth=1.5;for(let i=0;i<16;i++){const a=i*Math.PI/8;ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(Math.cos(a)*size*.42,Math.sin(a)*size*.42);ctx.stroke();}ctx.restore();
  const horses=Array.from({length:8},(_,i)=>{const a=winter.angle+i*Math.PI/4;return {i,a,depth:Math.sin(a),x:Math.cos(a)*size*.34};}).sort((a,b)=>a.depth-b.depth);
  // Horses orbit on an ellipse, scale with depth, and bob independently.
  for(const h of horses){const scale=.78+(h.depth+1)*.10,hw=size*.27*scale,hh=hw*.80,bob=Math.sin(now*.002+h.i*1.7)*(gentle?2:7),hy=size*.055+h.depth*size*.075+bob;
    ctx.globalAlpha=.72+(h.depth+1)*.14;
    sprite([h.i%2?.50:0,.45,.50,.55],h.x-hw/2,hy-hh*.55,hw,hh);
    if(winter.stars>=2){ctx.strokeStyle=COLORS[h.i%5];ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(h.x,hy);ctx.quadraticCurveTo(h.x-15,hy-10+Math.sin(now*.004+h.i)*7,h.x-28,hy+3);ctx.stroke();}
  }
  ctx.globalAlpha=1;
  sprite([0,0,.50,.45],-size*.5,-size*.47,size,size*.50);
  const parade=now<winter.paradeUntil;
  for(let i=0;i<30;i++){const a=i/29*Math.PI,xp=-Math.cos(a)*size*.46,yp=-size*.13+Math.sin(a)*size*.045;const active=winter.stars>0||parade;ctx.fillStyle=parade?COLORS[(i+Math.floor(now/130))%5]:'#ffe8ad';ctx.shadowColor=ctx.fillStyle;ctx.shadowBlur=active?18:7;ctx.globalAlpha=active?1:.65;ctx.beginPath();ctx.arc(xp,yp,active?3.1:2,0,Math.PI*2);ctx.fill();}ctx.shadowBlur=0;ctx.globalAlpha=1;
  if(parade){for(let i=0;i<40;i++){const a=now*.0007+i*2.4,r=size*(.40+.10*Math.sin(i));ctx.fillStyle=COLORS[i%5];ctx.globalAlpha=.6+.3*Math.sin(now*.004+i);drawStar(ctx,Math.cos(a)*r,Math.sin(a)*r*.6-size*.12,3+(i%3));}}
  ctx.restore();
}
function drawStar(ctx,x,y,r){ctx.beginPath();for(let i=0;i<10;i++){const a=-Math.PI/2+i*Math.PI/5,rr=i%2?r*.42:r;const px=x+Math.cos(a)*rr,py=y+Math.sin(a)*rr;i?ctx.lineTo(px,py):ctx.moveTo(px,py);}ctx.closePath();ctx.fill();}

/* 蛋糕游戏：身体轻摇，命中坐标同步更新。 */
function animateChild(now){
  const child=el('child-canvas').parentElement;const angle=gentle?0:Math.sin(now*.0017)*1.6,shift=gentle?0:Math.sin(now*.0017)*4;
  child.style.setProperty('--sway',angle+'deg');child.style.setProperty('--sway-x',shift+'px');layoutGame();
}
function startCelebration(){
  celebration={started:performance.now(),particles:[],launches:0,lastLaunch:-Infinity};state='celebration';document.body.dataset.scene='celebration';el('arcade-scene').inert=true;
  speakPraise('Amazing');chime('win');musicDuckUntil=performance.now()+6000;
}
function launchFirework(now,final=false){
  const cx=final?width*.5:width*(.2+Math.random()*.6),cy=final?height*.42:height*(.18+Math.random()*.38),count=gentle?28:final?230:95;
  const color=COLORS[celebration.launches%5];for(let i=0;i<count;i++){const a=i/count*Math.PI*2,spd=(final?230:140)*( .5+Math.random()*.8);celebration.particles.push({x:cx,y:cy,vx:Math.cos(a)*spd,vy:Math.sin(a)*spd,life:final?2.5:1.8,age:0,color:i%5?color:'#fff0c0',trail:[]});}
  celebration.launches++;burstSound();
}
function drawCelebration(now,dt){
  const age=(now-celebration.started)/1000,ctx=drawingContext;
  if(age>.55&&age<4.5&&now-celebration.lastLaunch>670){launchFirework(now);celebration.lastLaunch=now;}
  if(age>4.65&&celebration.launches<8){launchFirework(now,true);celebration.launches=8;}
  ctx.save();ctx.fillStyle=`rgba(24,19,42,${clamp(age/5)*.5})`;ctx.fillRect(0,0,width,height);
  for(const p of celebration.particles){p.age+=dt;if(p.age>p.life)continue;p.trail.push([p.x,p.y]);if(p.trail.length>7)p.trail.shift();p.vx*=Math.exp(-dt*.35);p.vy+=35*dt;p.x+=p.vx*dt;p.y+=p.vy*dt;ctx.strokeStyle=p.color;ctx.lineWidth=gentle?1:2;ctx.shadowColor=p.color;ctx.shadowBlur=12;ctx.globalAlpha=(1-p.age/p.life)*.9;ctx.beginPath();p.trail.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));ctx.stroke();ctx.fillStyle=p.color;ctx.beginPath();ctx.arc(p.x,p.y,2,0,Math.PI*2);ctx.fill();}
  if(age<4.8){ctx.globalAlpha=clamp(age/.5)*clamp((4.8-age)/.6);ctx.shadowBlur=20;ctx.shadowColor='#eab5db';ctx.fillStyle='#fff1d6';ctx.textAlign='center';ctx.font=`${Math.min(width*.06,80)}px Pacifico`;ctx.fillText('Six Sweet Wishes!',width*.5,height*.44);ctx.font='17px "DM Sans", sans-serif';ctx.fillText('HAPPY THIRD BIRTHDAY, LITTLE ME',width*.5,height*.52);}
  if(age>4.8){const t=clamp((age-4.8)/1.7);ctx.globalAlpha=smooth(t);const r=Math.max(width,height)*t*1.4,g=ctx.createRadialGradient(width*.5,height*.42,0,width*.5,height*.42,Math.max(1,r));g.addColorStop(0,'#fff8e7');g.addColorStop(.6,'#f7dce8');g.addColorStop(1,'#c9ddeb00');ctx.fillStyle=g;ctx.fillRect(0,0,width,height);}
  ctx.restore();if(age>=6.5)enterEnding();
}
function enterEnding(){stopCamera();stopTracker();setExtraScene('ending');musicScene('ending');musicDuckUntil=0;el('ending-replay').focus();}
function resetV3(){
  stopTracker();window.speechSynthesis?.cancel();if(el('album-dialog').open)el('album-dialog').close();cancelUnwrap();drawnLights.forEach(n=>n.remove());drawnLights=[];lightTrail=[];
  winter.stars=0;winter.speed=0;winter.angle=0;winter.target=0;winter.manual=0;winter.paradeUntil=0;winter.paradeCooldown=0;winter.lastStarAt=-Infinity;el('winter-stars').textContent='☆ ☆ ☆';
  for(const id of ['hall-scene','winter-scene','ending-scene']){el(id).inert=true;el(id).setAttribute('aria-hidden','true');}el('tracking-panel').hidden=true;musicScene('opening');
}
function tickV3(now,dt){
  if(!experienceEntered){lastFrame=now;return;}
  tickMusic(now,dt);tickUnwrap(now,dt);
  const trackingScenes=['room','hall','winter'];el('tracking-panel').hidden=!trackingScenes.includes(state);
  if(trackingScenes.includes(state))tickTracking(now,dt);
  if(tracker.phase==='on'&&tracker.kind==='hands'&&now-tracker.lastAt>600){unwrap.grab=null;tracker.releaseGate=true;}
  if(state==='hall')tickHall(now,dt);
  if(state==='winter'){
    if(tracker.phase==='on'&&now-winter.bodySeen>600)winter.target=0;
    const target=tracker.phase==='on'?winter.target:winter.manual;winter.speed=mix(winter.speed,target,1-Math.exp(-dt*2));winter.angle+=winter.speed*dt;drawCarousel(now);
  }
}
function drawExtraScenes(now,dt){
  if(state==='celebration'){drawCelebration(now,dt);return;}
  if(['winter','ending'].includes(state))drawSnow(now,dt,state==='ending'?.48:.72);
  const ctx=drawingContext;ctx.save();for(const p of lightTrail){p.life-=dt;if(p.fall)p.y+=80*dt;ctx.globalAlpha=clamp(p.life);ctx.fillStyle=p.color;ctx.shadowColor=p.color;ctx.shadowBlur=12;drawStar(ctx,p.x,p.y,4);}ctx.restore();lightTrail=lightTrail.filter(p=>p.life>0);
}
