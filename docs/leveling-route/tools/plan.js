// Route optimizer for WoW Forever Alliance 34 -> 60 from QuestieDB extract
const fs = require('fs');
const { loadToc, makeReader } = require('./qdb');
const path = require('path');
const Q = require('./build/quests.json');
const NPC = require('./build/npcs.json');
// 와우 포에버 AddOns 폴더(extract.js 와 같은 값). 끝에 / 를 붙여 둔다.
const A = (process.env.ADDONS || "C:/Program Files (x86)/World of Warcraft/_forever_/Interface/AddOns").replace(/[\/]?$/, '/');
const r = makeReader(loadToc(A + "QuestieDB/QuestieDB_Forever.toc"));

const START_LEVEL = +(process.env.START || 34);
const LEVEL_AHEAD = +(process.env.AHEAD || 2);    // solo: quest level <= player level + AHEAD
const TRAVEL_K = +(process.env.TRAVEL || 6);      // travel cost in "quest equivalents"
const KILL = +(process.env.KILL ?? 0.4);          // mob-kill XP earned while questing, as a fraction of quest XP
const MIN_VISIT = +(process.env.MINV || 7);
const CONT_K = +(process.env.CONT || 8);
const KALIMDOR = new Set([331,400,405,406,440,357,15,16,361,490,618,1377,616,493,16651,1657,148,141,17,702,1116,978,987,2079,1216,2361]);
const contOf = k => KALIMDOR.has(parseInt(k)) ? 'K' : 'E';

// Classic XP needed to go from level L to L+1
const XPN = {30:47400,31:50800,32:54500,33:58600,34:62800,35:67100,36:71600,37:76100,38:80800,39:85700,40:90700,41:95800,42:101000,43:106300,44:111800,45:117500,46:123200,47:129100,48:135100,49:141200,50:147500,51:153900,52:160400,53:167100,54:173900,55:180800,56:187900,57:195000,58:202300,59:209800};

const ZN = {
  3:'황야의 땅', 4:'저주받은 땅', 8:'슬픔의 늪', 10:'그늘숲', 11:'저습지', 15:'먼지진흙 습지대', 16:'아즈샤라', 28:'서부 역병지대',
  33:'가시덤불 골짜기', 36:'알터랙 산맥', 45:'아라시 고원', 46:'불타는 평원', 47:'동부 내륙지', 51:'이글거리는 협곡',
  139:'동부 역병지대', 267:'힐스브래드 구릉지', 331:'잿빛 골짜기', 357:'페랄라스', 361:'악령의 숲', 400:'버섯구름 봉우리',
  405:'잊혀진 땅', 406:'돌발톱 산맥', 440:'타나리스', 490:'운고로 분화구', 618:'여명의 설원', 1377:'실리더스', 616:'하이잘 산',
  148:'어둠해안', 493:'달의 숲', 16591:'강물터', 16651:'셴드랄라스', 1519:'스톰윈드', 1537:'아이언포지', 1657:'다르나서스',
  17:'불모의 땅', 38:'모단 호수', 44:'붉은마루 산맥', 40:'서부 몰락지대', 12:'엘윈 숲', 1:'던 모로', 141:'텔드랏실', 130:'은빛소나무 숲', 85:'티리스팔 숲',
  1216:'아즈샤라', 2079:'먼지진흙 습지대', 1116:'페랄라스', 978:'타나리스', 702:'텔드랏실', 348:'동부 내륙지', 146:'저습지', 1857:'저습지',
  987:'타나리스', 2361:'여명의 설원', 1977:'줄구룹',
};
const DUNGEON = {
  717:'스톰윈드 지하감옥', 721:'놈리건', 1717:'가시덩굴 우리', 722:'가시덩굴 구릉', 796:'붉은십자군 수도원', 1337:'울다만', 1517:'울다만',
  1176:'줄파락', 2100:'마라우돈', 1417:'가라앉은 사원', 1477:'가라앉은 사원', 1584:'검은바위 나락', 1583:'검은바위 첨탑', 2557:'혈투의 전장',
  2057:'스칼로맨스', 2017:'스트라솔름', 16550:'가라앉은 도시', 16842:'크롤도크 보루', 16620:'알카즈 섬', 16554:'검은아귀 요새',
  16544:'달라란', 16732:'발굴 현장: 저습지', 16667:'구체자의 정원',
};
const DUNGEON_LVL = { '가라앉은 도시':'35-40','크롤도크 보루':'40-45','알카즈 섬':'48-53','검은아귀 요새':'55-60','구체자의 정원':'58-60','달라란':'28-33',
  '가시덩굴 구릉':'37-46','붉은십자군 수도원':'30-45','울다만':'41-51','줄파락':'44-54','마라우돈':'46-55','가라앉은 사원':'50-56','검은바위 나락':'52-60',
  '검은바위 첨탑':'55-60','혈투의 전장':'55-60','스칼로맨스':'58-60','스트라솔름':'58-60','놈리건':'29-38','가시덩굴 우리':'29-38' };
const RAID_OR_PVP = new Set([2597, 3358, 3277, 2717, 2677, 2159, 3428, 3429, 3456, 1977, 2317, 16941]);
const CITY = new Set([1519, 1537, 1657]);
const SKIP_HUB = new Set([10, 11, 44, 40, 12, 1, 38, 141, 148, 130, 85, 17]); // already-finished / low zones

// NPC info (rank, spawns) for objective creatures
const npcCache = {};
function npcInfo(id) {
  if (npcCache[id] !== undefined) return npcCache[id];
  if (NPC[id] && NPC[id].rank !== undefined) return npcCache[id] = NPC[id];
  const row = r.raw(`X-Npc-${id}-S`);
  if (!row) return npcCache[id] = null;
  return npcCache[id] = { id, rank: row[6] || 0, zone: row[9], spawns: r.raw(`X-Npc-${id}-7`) };
}
function npcRank(id) { const row = r.raw(`X-Npc-${id}-S`); return row ? (row[6] || 0) : 0; }

// Elite tags from Questie corrections (unconditional or Era-flavoured)
const tagSrc = fs.readFileSync(A + "Questie/Database/Corrections/questTagInfoCorrections.lua", 'utf8');
const TAG = {};
for (const m of tagSrc.matchAll(/\[(\d+)\]\s*=\s*(?:Expansions\.Current == Expansions\.Era and )?\{(\d+),/g)) TAG[m[1]] = +m[2];

const isAlliance = q => q.races === 0 || (q.races & 77);
const badName = n => /NYI|REUSE|UNUSED|<|\[|DEPRECATED|Legacy Reward|유산 보상|장인의 계약서/i.test(n);

// XP estimate for quests missing data
const byLvl = {};
for (const q of Q) if (q.xp && q.xp.xp > 0 && q.xp.src === 'trace') (byLvl[q.lvl] = byLvl[q.lvl] || []).push(q.xp.xp);
const median = a => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
const estXP = lvl => { for (let d = 0; d < 5; d++) { const a = byLvl[lvl - d] || byLvl[lvl + d]; if (a && a.length >= 5) return median(a); } return 3000; };

function xpFor(q, L) {
  const base = q.baseXP;
  let m = 2 * (q.lvl - L) + 20; m = Math.max(5, Math.min(10, m));
  return Math.floor(base * m / 10);
}

function spawnsOf(id) { const n = npcInfo(id); return n && n.spawns ? n.spawns : {}; }
function hubOf(q) {
  if (DUNGEON[q.zone]) return { kind: 'dungeon', name: DUNGEON[q.zone] };
  if (q.zone > 0 && !CITY.has(q.zone) && ZN[q.zone]) return { kind: 'zone', id: q.zone };
  // fall back to finisher, then starter NPC location
  for (const list of [q.endNpc, q.startNpc]) for (const id of (list || [])) {
    const sp = spawnsOf(id); const z = Object.keys(sp).map(Number).find(z => !CITY.has(z) && ZN[z]);
    if (z) return { kind: 'zone', id: z };
  }
  if (q.zone > 0 && ZN[q.zone]) return { kind: 'zone', id: q.zone };
  return null;
}
// representative y-coordinate in a zone (objective creatures first, then NPCs)
function repY(q, zone) {
  const ys = [];
  const obj = q.objectives || {};
  const creatures = Array.isArray(obj) ? obj[0] : obj['1'];
  for (const c of (creatures || [])) { const sp = spawnsOf(c[0])[zone]; if (sp) sp.forEach(p => p[1] >= 0 && ys.push(p[1])); }
  if (!ys.length) for (const list of [q.startNpc, q.endNpc]) for (const id of (list || [])) { const sp = spawnsOf(id)[zone]; if (sp) sp.forEach(p => ys.push(p[1])); }
  return ys.length ? median(ys) : null;
}
function eliteOf(q) {
  if (TAG[q.id] === 1) return true;
  if (TAG[q.id] === 81) return 'dungeon';
  const obj = q.objectives || {};
  const creatures = Array.isArray(obj) ? obj[0] : obj['1'];
  for (const c of (creatures || [])) if (npcRank(c[0]) >= 1) return true;
  return false;
}

// Build candidate set
const C = [];
const SEEN = new Map(), DUPS = new Map();
for (const q of Q) {
  if (!isAlliance(q) || q.classes || q.skill || (q.special & 1) || q.minRep) continue;
  if (q.lvl < 28 || q.lvl > 60 || badName(q.name) || badName(q.en)) continue;
  if (RAID_OR_PVP.has(q.zone) || q.zone < 0) continue;
  const hub = hubOf(q); if (!hub) continue;
  if (hub.kind === 'zone' && SKIP_HUB.has(hub.id)) continue;
  q.baseXP = q.xp && q.xp.xp > 0 ? q.xp.xp : estXP(q.lvl);
  q.xpEstimated = !(q.xp && q.xp.xp > 0);
  q.hub = hub;
  q.elite = hub.kind === 'dungeon' ? 'dungeon' : eliteOf(q);
  if (hub.kind === 'zone') {
    let key = String(hub.id);
    if (hub.id === 33) { const y = repY(q, 33); key = (y !== null && y > 50) || (y === null && q.lvl >= 41) ? '33S' : '33N'; }
    q.hubKey = key;
  } else q.hubKey = 'D:' + hub.name;
  const dk = q.hubKey + '|' + q.name + '|' + q.lvl;
  if (SEEN.has(dk)) { DUPS.set(q.id, SEEN.get(dk)); continue; }
  SEEN.set(dk, q.id);
  C.push(q);
}
const byId = Object.fromEntries(C.map(q => [q.id, q]));
const HUBNAME = k => k === '33N' ? '가시덤불 골짜기 북부' : k === '33S' ? '가시덤불 골짜기 남부' : k.startsWith('D:') ? k.slice(2) : ZN[k];

// Simulation
const done = new Set();
const blocked = new Set();
let L = START_LEVEL, into = 0, total = 0;
const prereqOK = q => {
  const pg = q.preGroup || [], ps = q.preSingle || [];
  const ok = id => { const k = DUPS.get(id) ?? id; return !byId[k] || done.has(k); };
  if (!pg.every(ok)) return false;
  if (ps.length && !ps.some(ok)) return false;
  if (q.parent && byId[q.parent] && !done.has(q.parent)) return false;
  return true;
};
const available = (hubKey, lvl) => C.filter(q => q.hubKey === hubKey && !done.has(q.id) && !blocked.has(q.id) && !q.elite
  && q.req <= lvl && q.lvl <= lvl + LEVEL_AHEAD && prereqOK(q));
function gain(xp) { total += xp; into += xp; while (L < 60 && into >= XPN[L]) { into -= XPN[L]; L++; } if (L >= 60) into = 0; }
function finish(q) { done.add(q.id); for (const e of (q.exclusive || [])) blocked.add(e); }

// simulate a visit without committing
function simulateVisit(hubKey) {
  const save = { L, into, total, done: new Set(done), blocked: new Set(blocked) };
  const list = [];
  let xp = 0;
  for (;;) {
    const av = available(hubKey, L).sort((a, b) => a.lvl - b.lvl);
    if (!av.length || L >= 60) break;
    for (const q of av) { if (done.has(q.id) || blocked.has(q.id)) continue; const g = xpFor(q, L); list.push({ q, g, at: L }); xp += g; gain(Math.round(g * (1 + KILL))); finish(q); }
  }
  const res = { hubKey, list, xp, endL: L, endInto: into };
  L = save.L; into = save.into; total = save.total; done.clear(); save.done.forEach(x => done.add(x)); blocked.clear(); save.blocked.forEach(x => blocked.add(x));
  return res;
}

const hubs = [...new Set(C.filter(q => q.hub.kind === 'zone').map(q => q.hubKey))];
const segments = [];
let prev = process.env.PREV || '11';
while (L < 60) {
  let best = null;
  const visits = [];
  for (const h of hubs) {
    const v = simulateVisit(h);
    if (v.list.length < MIN_VISIT) continue;
    if (v.xp / v.list.length < 0.55 * estXP(L)) continue; // mostly gray leftovers: not worth the trip
    v.score = v.xp / (v.list.length + (h === prev ? 0 : TRAVEL_K) + (prev && contOf(prev) !== contOf(h) ? CONT_K : 0));
    v.avgLvl = v.list.reduce((a, x) => a + x.q.lvl, 0) / v.list.length;
    visits.push(v);
  }
  if (visits.length) {
    const top = Math.max(...visits.map(v => v.score));
    const DENS = +(process.env.DENS || 0.7);
    // among visits that are efficient enough, do the lowest-level content first (before it turns gray)
    const CL = +(process.env.CLVL || 6); // continent switch counted as this many quest levels
    const key = v => v.avgLvl + (prev && contOf(prev) !== contOf(v.hubKey) ? CL : 0) - Math.min(3, v.list.length / 15);
    best = visits.filter(v => v.score >= top * DENS).sort((a, b) => key(a) - key(b) || b.score - a.score)[0];
  }
  if (!best) {
    // gap: no worthwhile solo questing -> dungeons / grinding for one level
    const startL = L, startInto = into; const need = XPN[L] - into;
    gain(need);
    segments.push({ gap: true, name: '던전 / 사냥 구간', startL, startPct: Math.round(100 * startInto / XPN[startL]), endL: L, endPct: 0, xp: need, quests: [] });
    prev = null; continue;
  }
  const startL = L, startInto = into;
  for (const { q, g } of best.list) { gain(Math.round(g * (1 + KILL))); finish(q); }
  segments.push({ hub: best.hubKey, cont: contOf(best.hubKey), name: HUBNAME(best.hubKey), startL, startPct: Math.round(100 * startInto / XPN[startL]), endL: L, endPct: L >= 60 ? 0 : Math.round(100 * into / XPN[L]), xp: best.xp,
    quests: best.list.map(({ q, g, at }) => ({ id: q.id, name: q.name, lvl: q.lvl, req: q.req, xp: g, est: q.xpEstimated, at })) });
  prev = best.hubKey;
  if (segments.length > 60) break;
}

// Dungeon & elite quests summary
const extras = {};
for (const q of C) if (q.elite) {
  const k = q.hub.kind === 'dungeon' ? HUBNAME(q.hubKey) : HUBNAME(q.hubKey) + ' (정예)';
  (extras[k] = extras[k] || { kind: q.hub.kind, n: 0, xp: 0, min: 99, max: 0, quests: [] });
  const e = extras[k]; e.n++; e.xp += q.baseXP; e.min = Math.min(e.min, q.lvl); e.max = Math.max(e.max, q.lvl); e.quests.push({ id: q.id, name: q.name, lvl: q.lvl, xp: q.baseXP, est: q.xpEstimated });
}
// Zone overview
const overview = {};
for (const q of C) if (!q.elite) { const k = HUBNAME(q.hubKey); const o = overview[k] = overview[k] || { n: 0, xp: 0, lv: [] }; o.n++; o.xp += q.baseXP; o.lv.push(q.lvl); }
for (const o of Object.values(overview)) { o.lv.sort((a, b) => a - b); o.p10 = o.lv[Math.floor(o.lv.length * 0.1)]; o.p90 = o.lv[Math.floor(o.lv.length * 0.9)]; o.min = o.lv[0]; o.max = o.lv[o.lv.length - 1]; delete o.lv; }

const result = { generatedAt: new Date().toISOString(), source: { questieDB: (fs.readFileSync(A + 'QuestieDB/QuestieDB_Forever.toc', 'utf8').match(/## Version: (.+)/) || [])[1] || null }, params: { START_LEVEL, LEVEL_AHEAD, TRAVEL_K, KILL, MIN_VISIT, DENS: +(process.env.DENS || 0.7), CLVL: +(process.env.CLVL || 6) }, finalLevel: L, finalPct: L >= 60 ? 100 : Math.round(100 * into / XPN[L]), totalXP: total, segments, extras, overview,
  estimatedCount: C.filter(q => q.xpEstimated).length, candidateCount: C.length };
fs.writeFileSync(process.env.OUT || path.join(__dirname, '..', 'data', 'route.json'), JSON.stringify(result, null, 1));
console.log('final', L, result.finalPct + '%', 'segments', segments.length, 'cand', C.length, 'est', result.estimatedCount);
for (const s of segments) console.log(`${s.startL}(${s.startPct}%) -> ${s.endL}(${s.endPct}%)  ${s.name}  ${s.quests.length}q  ${s.xp}xp`);
console.log('quest XP total', segments.reduce((a,s)=>a+(s.gap?0:s.xp),0), 'gap XP', segments.reduce((a,s)=>a+(s.gap?s.xp:0),0));
if (process.env.DEBUG) {
  const rem = C.filter(q => !done.has(q.id) && !blocked.has(q.id));
  const why = {}; const add=(k,q)=>{(why[k]=why[k]||[]).push(q)};
  for (const q of rem) {
    if (q.elite) add('elite:'+q.elite,q); else if (q.req > L) add('req',q); else if (q.lvl > L+LEVEL_AHEAD) add('lvl',q); else if (!prereqOK(q)) add('prereq',q); else add('other',q);
  }
  for (const [k,v] of Object.entries(why)) console.log(k, v.length, v.slice(0,6).map(q=>q.name+'('+q.lvl+','+HUBNAME(q.hubKey)+')').join(', '));
  const pr = why.prereq||[]; const blockers={}; for(const q of pr){ for(const id of [...(q.preGroup||[]),...(q.preSingle||[])]){ const b=byId[id]; if(b&&!done.has(id)) blockers[id]=(blockers[id]||0)+1; } }
  console.log('top blockers', Object.entries(blockers).sort((a,b)=>b[1]-a[1]).slice(0,15).map(([id,n])=>byId[id].name+'['+(byId[id].elite||'')+','+byId[id].lvl+','+(blocked.has(+id)?'X':'')+']x'+n).join(' | '));
  const ranks={}; for (const q of C) if(q.elite===true) ranks[HUBNAME(q.hubKey)]=(ranks[HUBNAME(q.hubKey)]||0)+1; console.log('elite by hub', JSON.stringify(ranks));
}
