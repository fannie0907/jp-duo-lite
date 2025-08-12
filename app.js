
// 简易SRS与测验引擎（本地存储）
const STORE_KEY = "jp_sprout_srs_v1";
const STATS_KEY = "jp_sprout_stats_v1";
const HEARTS_MAX = 5;

const el = (sel)=>document.querySelector(sel);
const els = (sel)=>Array.from(document.querySelectorAll(sel));

let voices = [];
let settings = {
  showRomaji: true,
  autoSpeak: true,
  voiceURI: null,
};

let state = {
  hearts: HEARTS_MAX,
  xp: 0,
  streak: 0,
  lastDay: null
};

let srs = {
  // key: {due:number, interval:number, ease:number, lapses:number}
};

function loadAll(){
  try{
    const s = JSON.parse(localStorage.getItem(STORE_KEY));
    if(s) srs = s;
    const st = JSON.parse(localStorage.getItem(STATS_KEY));
    if(st) state = {...state, ...st};
  }catch(e){}
  updateHeader();
}

function saveAll(){
  localStorage.setItem(STORE_KEY, JSON.stringify(srs));
  localStorage.setItem(STATS_KEY, JSON.stringify(state));
}

function todayKey(){
  const d = new Date();
  return d.toISOString().slice(0,10);
}

function updateStreak(){
  const t = todayKey();
  if(state.lastDay !== t){
    const yesterday = new Date(); yesterday.setDate(yesterday.getDate()-1);
    const ykey = yesterday.toISOString().slice(0,10);
    state.streak = (state.lastDay === ykey) ? (state.streak+1) : 1;
    state.lastDay = t;
  }
}

function updateHeader(){
  el("#xp").textContent = `XP ${state.xp}`;
  el("#streak").textContent = `🔥 ${state.streak}`;
  el("#hearts").textContent = "❤".repeat(state.hearts) + "♡".repeat(HEARTS_MAX-state.hearts);
}

function speak(text){
  if(!settings.autoSpeak) return;
  if(!("speechSynthesis" in window)) return;
  const uttr = new SpeechSynthesisUtterance(text);
  if(settings.voiceURI){
    const v = voices.find(v=>v.voiceURI===settings.voiceURI);
    if(v) uttr.voice = v;
  }
  uttr.lang = "ja-JP";
  speechSynthesis.speak(uttr);
}

// 渲染课程列表
function renderLessons(){
  const container = el("#lesson-list");
  container.innerHTML = "";
  LESSONS.forEach(lsn=>{
    const learned = progressForLesson(lsn.id);
    const card = document.createElement("div");
    card.className = "card";
    card.innerHTML = `
      <h3>${lsn.title}</h3>
      <div class="meta">${lsn.description}</div>
      <div class="meta">进度：${learned}/${lsn.items.length}</div>
      <button class="primary" data-start="${lsn.id}">开始</button>
    `;
    container.appendChild(card);
  });
  container.addEventListener("click", (e)=>{
    const btn = e.target.closest("button[data-start]");
    if(!btn) return;
    const id = btn.getAttribute("data-start");
    startLesson(id);
  });
}

function keyForItem(lsnId, idx){
  return `${lsnId}::${idx}`;
}

function progressForLesson(lsnId){
  const lsn = LESSONS.find(l=>l.id===lsnId);
  return lsn.items.reduce((acc,_,i)=>{
    const k = keyForItem(lsnId,i);
    return acc + (srs[k]?.interval?1:0);
  },0);
}

function scheduleNew(key){
  const now = Date.now();
  srs[key] = {due: now, interval: 0, ease: 250, lapses: 0};
}

function gradeCard(key, good){
  const now = Date.now();
  const c = srs[key] || {due: now, interval: 0, ease: 250, lapses: 0};
  if(good){
    c.interval = c.interval===0 ? 1*60*60*1000 : Math.min(c.interval * (c.ease/100), 60*24*60*60*1000);
    c.due = now + c.interval;
    c.ease = Math.max(130, c.ease + 10);
  }else{
    c.interval = 10*60*1000; // 10分钟后再来
    c.due = now + c.interval;
    c.ease = Math.max(130, c.ease - 20);
    c.lapses += 1;
  }
  srs[key] = c;
  saveAll();
}

// 题目生成（多种题型）
function buildQuestion(lsnId, idx){
  const lsn = LESSONS.find(l=>l.id===lsnId);
  const item = lsn.items[idx];
  const type = Math.random()<0.5 ? "choice" : "typing";
  if(type==="choice"){
    // 多选：给4个选项（含正确答案）
    const answers = shuffle([item, ...pickRandomItems(lsn, 3, idx)]);
    return {type, lsnId, idx, prompt: item.q, options: answers.map(x=>displayAnswer(x)), correct: displayAnswer(item), hint: item.hint, speak: item.speak};
  }else{
    return {type, lsnId, idx, prompt: item.q, correctSet: new Set(item.a.map(n=>normalizeAns(n))), hint: item.hint, speak: item.speak};
  }
}

function displayAnswer(it){
  // 显示答案（依据设置决定是否展示罗马音）
  const romaji = it.hint ? ` · ${it.hint}` : "";
  return settings.showRomaji ? `${it.q}${romaji}` : it.q;
}

function pickRandomItems(lsn, n, excludeIdx){
  const pool = lsn.items.map((x,i)=>({x,i})).filter(o=>o.i!==excludeIdx);
  shuffle(pool);
  return pool.slice(0,n).map(o=>o.x);
}

function shuffle(a){ for(let i=a.length-1;i>0;i--){ const j=Math.floor(Math.random()*(i+1)); [a[i],a[j]]=[a[j],a[i]];} return a; }

// 启动一节课
function startLesson(lsnId){
  updateStreak();
  const lsn = LESSONS.find(l=>l.id===lsnId);
  const queue = [];
  for(let i=0;i<lsn.items.length;i++){
    const key = keyForItem(lsnId,i);
    if(!srs[key]) scheduleNew(key);
    queue.push({lsnId, idx:i});
  }
  runQuiz(shuffle(queue).slice(0,10)); // 每次最多10题
}

function dueItems(){
  const now = Date.now();
  const arr = [];
  LESSONS.forEach(lsn=>{
    lsn.items.forEach((_,i)=>{
      const key = keyForItem(lsn.id,i);
      const card = srs[key];
      if(card && card.due <= now) arr.push({lsnId: lsn.id, idx:i});
    });
  });
  return arr;
}

function startReview(){
  const dq = dueItems();
  if(dq.length===0){
    el("#review-container").textContent = "今天暂时没有到期卡片，先学习新内容吧～";
    return;
  }
  runQuiz(shuffle(dq).slice(0,15));
}

// Quiz UI
let quizQueue = [];
let currentQ = null;

function runQuiz(queue){
  if(queue.length===0) return;
  quizQueue = queue;
  el("#quiz").classList.remove("hidden");
  nextQuestion();
}

function nextQuestion(){
  el("#feedback").textContent = "";
  el("#nextQ").classList.add("hidden");
  el("#quiz-options").innerHTML = "";
  el("#quiz-input").classList.add("hidden");
  if(quizQueue.length===0){
    el("#quiz-question").textContent = "本轮完成！";
    state.xp += 10;
    saveAll();
    updateHeader();
    return;
  }
  const it = quizQueue.shift();
  currentQ = buildQuestion(it.lsnId, it.idx);
  el("#quiz-progress").textContent = `剩余 ${quizQueue.length+1} 题`;
  el("#quiz-question").textContent = currentQ.prompt;
  if(currentQ.speak) speak(currentQ.speak);

  if(currentQ.type==="choice"){
    currentQ.options.forEach(opt=>{
      const b = document.createElement("button");
      b.className = "option";
      b.textContent = opt;
      b.addEventListener("click", ()=>gradeChoice(opt));
      el("#quiz-options").appendChild(b);
    });
  }else{
    el("#quiz-input").classList.remove("hidden");
    el("#typedAnswer").value = "";
    el("#typedAnswer").focus();
  }
}

function gradeChoice(opt){
  const ok = (opt === currentQ.correct);
  finishGrading(ok);
}

function normalizeAns(s){
  return s.toString().trim().toLowerCase()
    .replace(/[ー\-]/g,"")
    .replace(/\s+/g," ");
}

function gradeTyped(){
  const val = normalizeAns(el("#typedAnswer").value);
  const ok = currentQ.correctSet.has(val);
  finishGrading(ok);
}

function finishGrading(ok){
  const key = keyForItem(currentQ.lsnId, currentQ.idx);
  gradeCard(key, ok);
  if(ok){
    el("#feedback").textContent = "✅ 正确！+1 XP";
    state.xp += 1;
  }else{
    el("#feedback").textContent = `❌ 再想想：提示 ${currentQ.hint ?? ""}`;
    state.hearts = Math.max(0, state.hearts-1);
  }
  saveAll();
  updateHeader();
  el("#nextQ").classList.remove("hidden");
}

function closeQuiz(){
  el("#quiz").classList.add("hidden");
}

// Tabs
function setupTabs(){
  document.addEventListener("click",(e)=>{
    const t = e.target.closest(".tab");
    if(!t) return;
    els(".tab").forEach(x=>x.classList.remove("active"));
    els(".tabcontent").forEach(x=>x.classList.remove("active"));
    t.classList.add("active");
    el("#"+t.dataset.tab).classList.add("active");
  });
}

// Settings
function loadVoices(){
  voices = window.speechSynthesis ? speechSynthesis.getVoices() : [];
  const sel = el("#voiceSelect");
  sel.innerHTML = "";
  const opts = voices.filter(v=>v.lang.startsWith("ja")).concat(voices.filter(v=>v.lang.startsWith("zh")));
  opts.forEach(v=>{
    const o = document.createElement("option");
    o.value = v.voiceURI; o.textContent = `${v.name} (${v.lang})`;
    sel.appendChild(o);
  });
  if(settings.voiceURI){
    sel.value = settings.voiceURI;
  }
  sel.addEventListener("change", ()=>{
    settings.voiceURI = sel.value;
    saveAll();
  });
}

function setupSettings(){
  const r = el("#romajiToggle");
  const a = el("#audioAuto");
  r.checked = settings.showRomaji; a.checked = settings.autoSpeak;
  r.addEventListener("change", ()=>{settings.showRomaji = r.checked; saveAll();});
  a.addEventListener("change", ()=>{settings.autoSpeak = a.checked; saveAll();});
  el("#exportData").addEventListener("click", ()=>{
    const blob = new Blob([JSON.stringify({srs, state, settings}, null, 2)], {type:"application/json"});
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "nihongo-sprout-data.json";
    a.click();
    URL.revokeObjectURL(url);
  });
  el("#importData").addEventListener("change", async (ev)=>{
    const file = ev.target.files[0];
    if(!file) return;
    const txt = await file.text();
    try{
      const obj = JSON.parse(txt);
      if(obj.srs) srs = obj.srs;
      if(obj.state) state = obj.state;
      if(obj.settings) settings = {...settings, ...obj.settings};
      saveAll(); updateHeader(); renderLessons();
      alert("导入成功");
    }catch(e){ alert("导入失败"); }
  });
  el("#resetData").addEventListener("click", ()=>{
    if(confirm("确认清空所有进度？")){
      localStorage.removeItem(STORE_KEY);
      localStorage.removeItem(STATS_KEY);
      srs = {}; state = {hearts:HEARTS_MAX, xp:0, streak:0, lastDay:null};
      saveAll(); updateHeader(); renderLessons();
    }
  });
  el("#start-review").addEventListener("click", startReview);
  el("#submitTyped").addEventListener("click", gradeTyped);
  el("#typedAnswer").addEventListener("keydown", (e)=>{ if(e.key==="Enter") gradeTyped(); });
  el("#nextQ").addEventListener("click", nextQuestion);
  el("#quitQuiz").addEventListener("click", closeQuiz);
}

function registerSW(){
  if("serviceWorker" in navigator){
    navigator.serviceWorker.register("service-worker.js");
  }
}

window.addEventListener("load", ()=>{
  loadAll();
  setupTabs();
  renderLessons();
  setupSettings();
  registerSW();
  if(window.speechSynthesis){
    loadVoices();
    window.speechSynthesis.onvoiceschanged = loadVoices;
  }
});
