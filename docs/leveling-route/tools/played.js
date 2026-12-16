// 내 캐릭터들이 실제로 한 퀘스트 기록(Questie SavedVariables)을 읽어 build/played.json 으로 정리한다.
// - 개인 기록(캐릭터 이름·계정·시각)은 결과에 남기지 않는다. 퀘스트 ID 별로 "몇 명이 몇 레벨에 끝냈는지"와 진행 순서만 남긴다.
// - build/ 는 커밋하지 않는 폴더다(.gitignore).
// 사용: node tools/played.js [Questie.lua 경로]
const fs = require('fs');
const path = require('path');
const { parseLua } = require('./luaparse');

const DEFAULT = 'C:/Program Files (x86)/World of Warcraft/_forever_/WTF/Account';
function findSavedVars() {
  if (process.argv[2]) return [process.argv[2]];
  const out = [];
  for (const acc of fs.readdirSync(DEFAULT)) {
    const f = path.join(DEFAULT, acc, 'SavedVariables', 'Questie.lua');
    if (fs.existsSync(f)) out.push(f);
  }
  return out;
}

const chars = [];       // { levelMin, levelMax, events: [{q, type, level, t}], complete: Set }
for (const f of findSavedVars()) {
  const cfg = parseLua(fs.readFileSync(f, 'utf8')).QuestieConfig;
  for (const ch of Object.values(cfg.char || {})) {
    if (!ch.journey) continue;
    const events = [];
    let lastLevel = null;
    for (const e of Object.values(ch.journey)) {
      if (e.Event === 'Level') { lastLevel = e.NewLevel; continue; }
      if (e.Event === 'Quest' && e.Quest) events.push({ q: e.Quest, type: e.SubType, level: e.Level || lastLevel, t: e.Timestamp });
    }
    events.sort((a, b) => a.t - b.t);
    const lv = events.map(e => e.level).filter(Boolean);
    chars.push({ levelMin: Math.min(...lv), levelMax: Math.max(...lv), events, complete: new Set(Object.keys(ch.complete || {}).map(Number)) });
  }
}

// 퀘스트별 집계
const quests = {};
chars.forEach((c, ci) => {
  c.events.forEach((e, order) => {
    if (e.type !== 'Complete') return;
    const q = quests[e.q] = quests[e.q] || { chars: [], levels: [], order: [] };
    if (!q.chars.includes(ci)) { q.chars.push(ci); q.levels.push(e.level); q.order.push(order / c.events.length); }
  });
  for (const id of c.complete) {      // journey 에 없는(기록 시작 전) 완료 퀘스트도 "했다"로 센다
    const q = quests[id] = quests[id] || { chars: [], levels: [], order: [] };
    if (!q.chars.includes(ci)) { q.chars.push(ci); q.levels.push(null); q.order.push(null); }   // 자리를 비워 둬야 chars 와 levels/order 가 맞는다
  }
});
const out = {
  characters: chars.map(c => ({ levelMin: c.levelMin, levelMax: c.levelMax })),    // 이름 없음
  quests,
};
fs.mkdirSync(path.join(__dirname, 'build'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'build', 'played.json'), JSON.stringify(out));
console.log('캐릭터', chars.length, '개, 퀘스트', Object.keys(quests).length, '개 →', 'tools/build/played.json');
for (const c of out.characters) console.log('  기록 레벨', c.levelMin, '~', c.levelMax);
