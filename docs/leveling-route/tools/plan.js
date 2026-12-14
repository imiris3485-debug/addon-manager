// 와우 포에버 얼라이언스 인간 1 → 60 레벨링 동선 계산 (QuestieDB 추출 결과 → data/route.json)
//
// 목표는 "퀘스트를 많이 하는 것"이 아니라 "빨리 레벨을 올리는 것"이다. 그래서
//  1) 사람들이 잘 하지 않는 지역은 처음부터 뺀다(EXCLUDE_ZONE).
//  2) 오래 걸리는 퀘스트는 뺀다: 호위, 정예, 드랍률이 낮거나 모르는 수집 퀘스트, 흩어진 오브젝트 수집 퀘스트.
//  3) 남은 퀘스트 중에서 처치 퀘스트와 전달 퀘스트가 중심이 되고, 수집 퀘스트는 드랍률이 높아 금방 끝나는 것만 들어간다.
const fs = require('fs');
const { loadToc, makeReader } = require('./qdb');
const path = require('path');
const Q = require('./build/quests.json');
const NPC = require('./build/npcs.json');
// 와우 포에버 AddOns 폴더(extract.js 와 같은 값). 끝에 / 를 붙여 둔다.
const A = (process.env.ADDONS || "C:/Program Files (x86)/World of Warcraft/_forever_/Interface/AddOns").replace(/[\/]?$/, '/');
const r = makeReader(loadToc(A + "QuestieDB/QuestieDB_Forever.toc"));

const START_LEVEL = +(process.env.START || 1);
const NOFILTER = !!process.env.NOFILTER;           // 비교용: 비선호 지역·느린 퀘스트 필터를 끄고 모든 퀘스트를 쓴다
const RACE_MASK = +(process.env.RACE || 1);       // 종족 마스크: 1 인간, 4 드워프, 8 나이트 엘프, 64 노움
const LEVEL_AHEAD = +(process.env.AHEAD || 2);    // solo: quest level <= player level + AHEAD
const TRAVEL_K = +(process.env.TRAVEL || 6);      // travel cost in "quest equivalents"
// 퀘스트를 하며 몹을 잡아 얻는 경험치를 퀘스트 보상의 몇 배로 볼지. 퀘스트 종류마다 다르다(가정값):
//  - 처치·수집 퀘스트(몹을 많이 잡는다) 0.8,  오브젝트 퀘스트 0.2,  전달·대화 퀘스트(이동 중 잡는 몹뿐) 0.15
//  - 필터를 끈 비교 실행(NOFILTER)은 종류를 구분할 수 없어 전체에 0.4(퀘스트를 거의 다 했을 때 1→60 에 맞는 값)를 쓴다.
//  KILL 환경 변수를 주면 종류와 상관없이 그 값으로 통일한다.
const KILL_ALL = process.env.KILL !== undefined ? +process.env.KILL : null;
const KILL_BY_KIND = { kill: 0.8, item: 0.8, object: 0.2, talk: 0.15, any: 0.4 };
const killOf = q => KILL_ALL !== null ? KILL_ALL : (KILL_BY_KIND[q.kind] ?? 0.4);
const MIN_VISIT = +(process.env.MINV || 7);
const CONT_K = +(process.env.CONT || 8);
// 수집 퀘스트는 "금방 끝나는 정도"를 두 단계로 나눈다. 1순위(좋음)만으로 동선이 끊길 때만 2순위(보통)를 보충으로 쓰고, 그보다 느린 것은 끝까지 뺀다.
const ITEM_RATE = +(process.env.ITEMRATE || 35);      // 좋음: 일반 몹의 최고 드랍률(%)이 이 값 이상
const ITEM_RATE_LOW = +(process.env.ITEMRATELOW || 20); // 보통: 이 값 이상 ITEM_RATE 미만. 그 아래는 뺀다
const OBJ_SPAWNS = +(process.env.OBJSPAWNS || 8);     // 좋음: 오브젝트에서 줍는 퀘스트의 그 오브젝트가 지도에 이만큼 이상
const OBJ_SPAWNS_LOW = +(process.env.OBJSPAWNSLOW || 4); // 보통: 이 값 이상. 그 아래는 뺀다
const COMMON_DROPPERS = +(process.env.COMMON || 3);    // 드랍률을 모를 때: 일반 몹 드랍원이 이만큼 이상이면 보통(보충)
const KALIMDOR = new Set([331,400,405,406,440,357,15,16,361,490,618,1377,616,493,16651,1657,148,141,17,702,1116,978,987,2079,1216,2361]);
const contOf = k => KALIMDOR.has(parseInt(k)) ? 'K' : 'E';

// Classic 레벨업 필요 경험치(레벨 L → L+1). 포에버 값은 확인하지 못해 클래식 표를 쓴다.
const XPN = {1:400,2:900,3:1400,4:2100,5:2800,6:3600,7:4500,8:5400,9:6500,10:7600,11:8800,12:10100,13:11400,14:12900,15:14400,16:16000,17:17700,18:19400,19:21300,
  20:23200,21:25200,22:27300,23:29400,24:31700,25:34000,26:36400,27:38900,28:41400,29:44300,
  30:47400,31:50800,32:54500,33:58600,34:62800,35:67100,36:71600,37:76100,38:80800,39:85700,40:90700,41:95800,42:101000,43:106300,44:111800,45:117500,46:123200,47:129100,48:135100,49:141200,50:147500,51:153900,52:160400,53:167100,54:173900,55:180800,56:187900,57:195000,58:202300,59:209800};

const ZN = {
  9:'노스샤이어 계곡', 12:'엘윈 숲', 40:'서부 몰락지대', 44:'붉은마루 산맥', 10:'그늘숲', 38:'모단 호수', 148:'어둠해안', 11:'저습지',
  3:'황야의 땅', 4:'저주받은 땅', 8:'슬픔의 늪', 15:'먼지진흙 습지대', 16:'아즈샤라', 28:'서부 역병지대',
  33:'가시덤불 골짜기', 36:'알터랙 산맥', 45:'아라시 고원', 46:'불타는 평원', 47:'동부 내륙지', 51:'이글거리는 협곡',
  139:'동부 역병지대', 267:'힐스브래드 구릉지', 331:'잿빛 골짜기', 357:'페랄라스', 361:'악령의 숲', 400:'버섯구름 봉우리',
  405:'잊혀진 땅', 406:'돌발톱 산맥', 440:'타나리스', 490:'운고로 분화구', 618:'여명의 설원', 1377:'실리더스', 616:'하이잘 산',
  493:'달의 숲', 16591:'강물터', 16651:'셴드랄라스', 1519:'스톰윈드', 1537:'아이언포지', 1657:'다르나서스',
  1:'던 모로', 141:'텔드랏실', 130:'은빛소나무 숲', 85:'티리스팔 숲', 17:'불모의 땅',
  1216:'아즈샤라', 2079:'먼지진흙 습지대', 1116:'페랄라스', 978:'타나리스', 702:'텔드랏실', 348:'동부 내륙지', 146:'저습지', 1857:'저습지',
  987:'타나리스', 2361:'여명의 설원', 1977:'줄구룹', 41:'저승바람 고개',
};
const DUNGEON = {
  717:'스톰윈드 지하감옥', 721:'놈리건', 1717:'가시덩굴 우리', 722:'가시덩굴 구릉', 796:'붉은십자군 수도원', 1337:'울다만', 1517:'울다만',
  1176:'줄파락', 2100:'마라우돈', 1417:'가라앉은 사원', 1477:'가라앉은 사원', 1584:'검은바위 나락', 1583:'검은바위 첨탑', 2557:'혈투의 전장',
  2057:'스칼로맨스', 2017:'스트라솔름', 16550:'가라앉은 도시', 16842:'크롤도크 보루', 16620:'알카즈 섬', 16554:'검은아귀 요새',
  16544:'달라란', 16732:'발굴 현장: 저습지', 16667:'구체자의 정원', 1581:'데드마인', 719:'검은심연의 나락',
};
const RAID_OR_PVP = new Set([2597, 3358, 3277, 2717, 2677, 2159, 3428, 3429, 3456, 1977, 2317, 16941]);
const CITY = new Set([1519, 1537, 1657]);

// 인간이 하지 않을 시작 지역·반대 진영 지역(퀘스트 자체는 종족 조건으로도 걸러지지만, 지역째로 뺀다)
const SKIP_HUB = new Set([1, 141, 130, 85, 17]);
// 사람들이 잘 하지 않는 지역. 와우 포에버 레벨링 가이드(games.gg, ExpCarry, SCUF, Warcraft Tavern 등)를 비교해서 정했다.
//  - 실리더스(1377): 주 동선에서 빠지거나 맨 마지막 선택지이고, 그룹 퀘스트가 많다.
//  - 저주받은 땅(4): "버프 퀘스트 때만 들른다"고 하고, 드랍이 오래 걸리는 퀘스트는 건너뛰라고 한다.
//  - 저승바람 고개(41): 퀘스트가 없다.  달의 숲(493): 드루이드 위주라 일반 동선에 없다.
const EXCLUDE_ZONE = new Set([1377, 4, 41, 493]);
// 대안 지역: 가이드가 "다른 선택지"로만 소개하는 곳. 주 지역으로 동선이 끊길 때만 쓴다.
//  - 돌발톱 산맥(406), 아즈샤라(16)
const ALT_ZONE = new Set([406, 16]);

// 지역별로 가볼 만한 레벨 구간 [처음, 마지막]. 와우 포에버 레벨링 가이드들이 말하는 구간을 합쳐 잡았다:
//  - games.gg(지역별 구간): 서부 몰락지대 10-20, 어둠해안 11-19, 붉은마루 15-25, 저습지 20-30, 그늘숲 18-35(본격 24-30), 가시덤불 30-45,
//    아라시 30-40, 잊혀진 땅 30-40, 알터랙 30-40, 강물터 36-44, 슬픔의 늪 35-42, 먼지진흙 습지대 35-45, 황야의 땅 35-45, 동부 내륙지 40-51,
//    페랄라스 44-50, 이글거리는 협곡 45-50, 서부 역병지대 51-58, 동부 역병지대 54-59, 하이잘 55-60
//  - Warcraft Tavern(처음 갈 만한 최소 레벨): 서부 몰락지대·모단 호수·어둠해안 10, 붉은마루 15, 잿빛 골짜기 18, 저습지·힐스브래드·그늘숲 20,
//    버섯구름 봉우리 25, 알터랙·아라시·잊혀진 땅·가시덤불 30, 타나리스·동부 내륙지 40, 운고로 48, 불타는 평원·서부 역병지대 50, 여명의 설원·동부 역병지대 53
// 마지막 값은 가이드의 끝 레벨에 4~5레벨 여유를 둔다(높은 퀘스트가 처음엔 빨간색이라 나중에 다시 오기도 한다).
const ZONE_RANGE = {
  9: [1, 8], 12: [1, 16], 40: [9, 24], 38: [9, 24], 148: [10, 24], 44: [14, 30], 10: [18, 36], 11: [19, 34], 331: [17, 34], 267: [19, 36],
  406: [14, 32], 33: [29, 48], 45: [29, 44], 36: [29, 42], 405: [29, 44], 15: [34, 48], 3: [34, 48], 8: [34, 46], 16591: [34, 47], 400: [24, 44],
  440: [39, 54], 47: [39, 54], 357: [43, 54], 51: [42, 54], 361: [44, 58], 490: [47, 58], 16: [44, 58], 46: [49, 60], 28: [49, 60], 618: [52, 60],
  139: [52, 60], 616: [54, 60], 16651: [39, 54],
};
const inRange = (id, lvl) => { const r = ZONE_RANGE[id]; return !r || (lvl >= r[0] && lvl <= r[1]); };

// NPC info (rank, spawns) for objective creatures
const npcCache = {};
function npcInfo(id) {
  if (npcCache[id] !== undefined) return npcCache[id];
  if (NPC[id] && NPC[id].rank !== undefined) return npcCache[id] = NPC[id];
  const row = r.raw(`X-Npc-${id}-S`);
  if (!row) return npcCache[id] = null;
  return npcCache[id] = { id, rank: row[6] || 0, zone: row[9], spawns: r.raw(`X-Npc-${id}-7`) };
}
const rankCache = {};
function npcRank(id) { if (rankCache[id] !== undefined) return rankCache[id]; const row = r.raw(`X-Npc-${id}-S`); return rankCache[id] = row ? (row[6] || 0) : 0; }

// Elite tags from Questie corrections (unconditional or Era-flavoured)
const tagSrc = fs.readFileSync(A + "Questie/Database/Corrections/questTagInfoCorrections.lua", 'utf8');
const TAG = {};
for (const m of tagSrc.matchAll(/\[(\d+)\]\s*=\s*(?:Expansions\.Current == Expansions\.Era and )?\{(\d+),/g)) TAG[m[1]] = +m[2];
const TAG_ELITE = 1, TAG_DUNGEON = 81, TAG_ESCORT = 84;

// 아이템 드랍률 표(Wowhead 자료): [아이템 ID] = { [NPC ID] = 퍼센트 }
const DROPS = {};
{
  const src = fs.readFileSync(A + "QuestieDB/support/Forever/DropTables/classicItemDrops.lua", 'utf8');
  const from = src.indexOf('[[return {') + 9;
  let cur = null;
  for (const line of src.slice(from, src.indexOf(']]', from)).split('\n')) {
    const h = /^\s*\[(\d+)\]\s*=\s*\{/.exec(line);
    if (h) { cur = DROPS[h[1]] = {}; continue; }
    const d = /^\s*\[(\d+)\]\s*=\s*([\d.]+)/.exec(line);
    if (d && cur) cur[d[1]] = +d[2];
  }
}

const isMyRace = q => q.races === 0 || (q.races & RACE_MASK);
const badName = n => /NYI|REUSE|UNUSED|<|\[|DEPRECATED|Legacy Reward|유산 보상|장인의 계약서/i.test(n);

// XP estimate for quests missing data: 같은 레벨 퀘스트의 중간값, 없으면 가까운 레벨 값을 레벨업 필요 경험치 비율로 조정
const byLvl = {};
for (const q of Q) if (q.xp && q.xp.xp > 0) (byLvl[q.lvl] = byLvl[q.lvl] || []).push(q.xp.xp);
const median = a => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
const estXP = lvl => {
  for (let d = 0; d < 8; d++) for (const l of d === 0 ? [lvl] : [lvl - d, lvl + d]) {
    const a = byLvl[l];
    if (a && a.length >= 5 && XPN[l] && XPN[lvl]) return Math.round(median(a) * XPN[lvl] / XPN[l]);
  }
  return 3000;
};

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
function objectivesOf(q) {
  const o = q.objectives;
  if (!o) return { creatures: [], objects: [], items: [] };
  if (Array.isArray(o)) return { creatures: o[0] || [], objects: o[1] || [], items: o[2] || [] };
  return { creatures: o['1'] || [], objects: o['2'] || [], items: o['3'] || [] };
}
function repY(q, zone) {
  const ys = [];
  for (const c of objectivesOf(q).creatures) { const sp = spawnsOf(c[0])[zone]; if (sp) sp.forEach(p => p[1] >= 0 && ys.push(p[1])); }
  if (!ys.length) for (const list of [q.startNpc, q.endNpc]) for (const id of (list || [])) { const sp = spawnsOf(id)[zone]; if (sp) sp.forEach(p => ys.push(p[1])); }
  return ys.length ? median(ys) : null;
}
function eliteOf(q) {
  if (TAG[q.id] === TAG_ELITE) return true;
  if (TAG[q.id] === TAG_DUNGEON) return 'dungeon';
  for (const c of objectivesOf(q).creatures) if (npcRank(c[0]) >= 1) return true;
  return false;
}

// ---- 퀘스트 성격 분류: 처치 / 전달 / 오브젝트 / 수집(드랍률 확인). 오래 걸릴 것 같으면 이유를 돌려준다.
const objSpawnCache = {};
function objectSpawnCount(oid) {
  if (objSpawnCache[oid] !== undefined) return objSpawnCache[oid];
  const sp = r.raw(`X-Object-${oid}-4`);
  let n = 0;
  if (sp) for (const z of Object.values(sp)) n += z.length;
  return objSpawnCache[oid] = n;
}
/** 아이템 하나를 모으는 데 걸리는 시간을 가늠한다. rate: 일반 몹의 최고 드랍률(%), 오브젝트에서 줍는 것은 spawns. */
function itemSource(itemId) {
  const table = DROPS[itemId];
  if (table) {
    let best = 0;
    for (const [npc, rate] of Object.entries(table)) { if (npcRank(+npc) >= 1) continue; best = Math.max(best, rate); }   // 정예·희귀 몹이 떨어뜨리는 것은 따지지 않는다
    return { src: 'npc', rate: best };
  }
  const npcDrops = r.raw(`X-Item-${itemId}-2`);
  if (npcDrops && npcDrops.length) return { src: 'npc-unknown', common: npcDrops.filter(n => npcRank(n) < 1).length };
  const objDrops = r.raw(`X-Item-${itemId}-3`);
  if (objDrops && objDrops.length) return { src: 'object', spawns: objDrops.reduce((n, o) => n + objectSpawnCount(o), 0) };
  return { src: 'other' };   // 상점·제작·전달받는 아이템 등 출처를 알 수 없다
}
function classify(q) {
  if (TAG[q.id] === TAG_ESCORT || (q.flags & 1)) return { ok: false, reason: 'escort' };
  const { creatures, objects, items } = objectivesOf(q);
  if (!items.length) return { ok: true, tier: 1, kind: creatures.length ? 'kill' : objects.length ? 'object' : 'talk' };

  // 수집 퀘스트: 가장 느린 아이템이 퀘스트의 속도를 정한다. tier 1 = 금방 끝남, tier 2 = 보통(보충용), 그보다 느리면 뺀다.
  let slowest = null, tier = 1;
  for (const it of items) {
    const s = itemSource(it[0]);
    if (s.src === 'npc') {
      if (s.rate < ITEM_RATE_LOW) return { ok: false, reason: 'slowDrop', drop: s.rate };
      if (s.rate < ITEM_RATE) tier = 2;
      slowest = slowest === null ? s.rate : Math.min(slowest, s.rate);
    } else if (s.src === 'npc-unknown') {
      // 드랍률을 모르는 NPC 드랍. 그 퀘스트가 처치 목표도 함께 요구하면 처치하면서 얻는 것이라 받아들이고, 아니면 확인할 수 없어 뺀다.
      if (!creatures.length) {
        if (s.common < COMMON_DROPPERS) return { ok: false, reason: 'unknownDrop' };
        tier = 2;      // 일반 몹 여러 종류가 떨어뜨리는 아이템: 확률은 모르지만 흔한 드랍으로 보고 보충으로만 쓴다
      }
    } else if (s.src === 'object') {
      if (s.spawns < OBJ_SPAWNS_LOW) return { ok: false, reason: 'scarceObject' };
      if (s.spawns < OBJ_SPAWNS) tier = 2;
    } else {
      return { ok: false, reason: 'noSource' };
    }
  }
  const kind = creatures.length ? 'kill' : 'item';
  return { ok: true, kind, tier, drop: slowest === null ? undefined : Math.round(slowest) };
}

// Build candidate set
const C = [];
const SEEN = new Map(), DUPS = new Map();
const filtered = { zone: {}, escort: 0, slowDrop: 0, unknownDrop: 0, scarceObject: 0, noSource: 0 };
// 필터로 뺀 퀘스트. 이 퀘스트를 선행으로 요구하는 뒤 퀘스트는 받을 수 없으므로 함께 빠진다.
const REMOVED = new Set();
const HUBNAME = k => k === '33N' ? '가시덤불 골짜기 북부' : k === '33S' ? '가시덤불 골짜기 남부' : k.startsWith('D:') ? k.slice(2) : ZN[k];
for (const q of Q) {
  if (!isMyRace(q) || q.classes || q.skill || (q.special & 1) || q.minRep) continue;
  if (q.lvl < 1 || q.lvl > 60 || badName(q.name) || badName(q.en)) continue;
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
  // 동선에 넣을 퀘스트만 비선호 지역·느린 퀘스트 검사를 한다(정예·던전 퀘스트는 어차피 동선에서 빠지고 따로 보여 준다)
  if (!q.elite) {
    if (NOFILTER) {
      q.kind = 'any'; q.tier = 1;      // 비교용: 필터 없이 모든 퀘스트를 쓴다
    } else {
      if (hub.kind === 'zone' && EXCLUDE_ZONE.has(hub.id)) { const n = ZN[hub.id]; filtered.zone[n] = (filtered.zone[n] || 0) + 1; REMOVED.add(q.id); continue; }
      const c = classify(q);
      if (!c.ok) { filtered[c.reason]++; REMOVED.add(q.id); continue; }
      q.kind = c.kind; q.drop = c.drop; q.tier = c.tier;
    }
    if (hub.kind === 'zone' && ALT_ZONE.has(hub.id)) q.alt = true;
  }
  const dk = q.hubKey + '|' + q.name + '|' + q.lvl;
  if (SEEN.has(dk)) { DUPS.set(q.id, SEEN.get(dk)); continue; }
  SEEN.set(dk, q.id);
  C.push(q);
}
const byId = Object.fromEntries(C.map(q => [q.id, q]));
if (process.env.DIAG) {
  const band = l => Math.min(5, Math.floor((l - 1) / 10));      // 1-10, 11-20, ... 51-60
  const mk = () => [0, 0, 0, 0, 0, 0];
  const st = { 후보전체: mk(), 비선호지역: mk(), 호위: mk(), 느린수집: mk(), 출처불명: mk(), 남음: mk(), 선행막힘: mk() };
  const dead = new Set();
  // 선행(뺀 퀘스트)이 있으면 도달 불가. 반복해서 전파한다.
  let changed = true;
  while (changed) {
    changed = false;
    for (const q of C) {
      if (dead.has(q.id) || q.elite) continue;
      const bad = id => { const k = DUPS.get(id) ?? id; return REMOVED.has(k) || dead.has(k); };
      const pg = q.preGroup || [], ps = q.preSingle || [];
      if (pg.some(bad) || (ps.length && ps.every(bad)) || (q.parent && (REMOVED.has(q.parent) || dead.has(q.parent)))) { dead.add(q.id); changed = true; }
    }
  }
  for (const q of C) if (!q.elite) { st.남음[band(q.lvl)] += q.baseXP; if (dead.has(q.id)) st.선행막힘[band(q.lvl)] += q.baseXP; }
  console.log('레벨대별 퀘스트 XP(천) [1-10, 11-20, ..., 51-60]');
  for (const [k, v] of Object.entries(st)) if (k === '남음' || k === '선행막힘') console.log(k.padEnd(8), v.map(x => Math.round(x / 1000)).join('  '));
  console.log('XP 필요량(천)', [1,11,21,31,41,51].map(a => { let t = 0; for (let l = a; l < a + 10 && l < 60; l++) t += XPN[l]; return Math.round(t / 1000); }).join('  '));
}

// Simulation
const done = new Set();
const blocked = new Set();
let L = START_LEVEL, into = 0, total = 0;
const prereqOK = q => {
  const pg = q.preGroup || [], ps = q.preSingle || [];
  // 선행 퀘스트가 우리가 뺀 퀘스트(느린 수집 퀘 등)면 그 뒤 퀘스트는 받을 수 없으니 함께 빠진다. 그래서 "목록에 있는 선행"만 따진다.
  const ok = id => { const k = DUPS.get(id) ?? id; if (REMOVED.has(k)) return false; return !byId[k] || done.has(k); };
  if (!pg.every(ok)) return false;
  if (ps.length && !ps.some(ok)) return false;
  if (q.parent && (REMOVED.has(q.parent) || (byId[q.parent] && !done.has(q.parent)))) return false;
  return true;
};
let allowTier2 = false;   // 1순위만으로 동선이 끊길 때만 true
const available = (hubKey, lvl) => C.filter(q => q.hubKey === hubKey && !done.has(q.id) && !blocked.has(q.id) && !q.elite
  && ((q.tier === 1 && !q.alt) || allowTier2) && q.req <= lvl && q.lvl <= lvl + LEVEL_AHEAD + (allowTier2 ? 1 : 0) && prereqOK(q));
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
    for (const q of av) { if (done.has(q.id) || blocked.has(q.id)) continue; const g = xpFor(q, L); list.push({ q, g, at: L }); xp += g; gain(Math.round(g * (1 + killOf(q)))); finish(q); }
  }
  const res = { hubKey, list, xp, endL: L, endInto: into };
  L = save.L; into = save.into; total = save.total; done.clear(); save.done.forEach(x => done.add(x)); blocked.clear(); save.blocked.forEach(x => blocked.add(x));
  return res;
}

const hubs = [...new Set(C.filter(q => q.hub.kind === 'zone').map(q => q.hubKey))];
const segments = [];
let prev = process.env.PREV || '9';
let tier2Segments = 0;
// 지금 레벨에서 갈 만한 방문을 고른다(없으면 null). 레벨이 낮을수록 지역에 퀘스트가 적어서 방문 최소 퀘스트 수를 줄인다.
function chooseVisit() {
  const baseMin = L < 12 ? 3 : L < 25 ? 5 : MIN_VISIT;
  const visits = [];
  for (const h of hubs) {
    if (!inRange(parseInt(h), L)) continue;
    const v = simulateVisit(h);
    const minVisit = allowTier2 ? (h === prev ? 2 : 5) : baseMin;
    if (v.list.length < minVisit) continue;
    if (v.xp / v.list.length < 0.55 * estXP(L)) continue; // mostly gray leftovers: not worth the trip
    v.score = v.xp / (v.list.length + (h === prev ? 0 : TRAVEL_K) + (prev && contOf(prev) !== contOf(h) ? CONT_K : 0));
    v.avgLvl = v.list.reduce((a, x) => a + x.q.lvl, 0) / v.list.length;
    visits.push(v);
  }
  if (!visits.length) return null;
  const top = Math.max(...visits.map(v => v.score));
  const DENS = +(process.env.DENS || 0.7);
  // among visits that are efficient enough, do the lowest-level content first (before it turns gray)
  const CL = +(process.env.CLVL || 6); // continent switch counted as this many quest levels
  const key = v => v.avgLvl + (prev && contOf(prev) !== contOf(v.hubKey) ? CL : 0) - Math.min(3, v.list.length / 15);
  return visits.filter(v => v.score >= top * DENS).sort((a, b) => key(a) - key(b) || b.score - a.score)[0];
}
while (L < 60) {
  allowTier2 = false;
  let best = chooseVisit();
  let usedTier2 = false;
  if (!best) { allowTier2 = true; best = chooseVisit(); usedTier2 = !!best; }
  if (!best) {
    allowTier2 = false;
    // gap: no worthwhile solo questing -> dungeons / grinding for one level
    const startL = L, startInto = into; const need = XPN[L] - into;
    gain(need);
    segments.push({ gap: true, name: '던전 / 사냥 구간', startL, startPct: Math.round(100 * startInto / XPN[startL]), endL: L, endPct: 0, xp: need, quests: [] });
    prev = null; continue;
  }
  const startL = L, startInto = into;
  if (usedTier2) tier2Segments++;
  allowTier2 = usedTier2;
  for (const { q, g } of best.list) { gain(Math.round(g * (1 + killOf(q)))); finish(q); }
  allowTier2 = false;
  segments.push({ hub: best.hubKey, cont: contOf(best.hubKey), name: HUBNAME(best.hubKey), startL, startPct: Math.round(100 * startInto / XPN[startL]), endL: L, endPct: L >= 60 ? 0 : Math.round(100 * into / XPN[L]), xp: best.xp,
    quests: best.list.map(({ q, g, at }) => ({ id: q.id, name: q.name, lvl: q.lvl, req: q.req, xp: g, est: q.xpEstimated, at, kind: q.kind, ...(q.tier === 2 || q.alt ? { sub: true } : {}), ...(q.drop !== undefined ? { drop: q.drop } : {}) })) });
  prev = best.hubKey;
  if (segments.length > 400) break;
}
// 같은 지역(또는 던전/사냥)이 이어지면 한 구간으로 합친다. 높은 퀘스트를 위해 같은 지역을 연달아 다시 가는 것은 동선에서 한 번의 방문이다.
for (let i = segments.length - 1; i > 0; i--) {
  const a = segments[i - 1], b = segments[i];
  if (a.gap !== b.gap || (!a.gap && a.hub !== b.hub)) continue;
  a.endL = b.endL; a.endPct = b.endPct; a.xp += b.xp; a.quests.push(...b.quests);
  segments.splice(i, 1);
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

const kinds = {};
for (const s of segments) for (const q of s.quests) kinds[q.kind] = (kinds[q.kind] || 0) + 1;
const result = { generatedAt: new Date().toISOString(), source: { questieDB: (fs.readFileSync(A + 'QuestieDB/QuestieDB_Forever.toc', 'utf8').match(/## Version: (.+)/) || [])[1] || null },
  race: 'human',
  params: { START_LEVEL, LEVEL_AHEAD, TRAVEL_K, KILL: KILL_ALL ?? KILL_BY_KIND.kill, KILL_TALK: KILL_ALL ?? KILL_BY_KIND.talk, KILL_OBJECT: KILL_ALL ?? KILL_BY_KIND.object, MIN_VISIT, DENS: +(process.env.DENS || 0.7), CLVL: +(process.env.CLVL || 6), ITEM_RATE, ITEM_RATE_LOW, OBJ_SPAWNS, OBJ_SPAWNS_LOW, COMMON_DROPPERS },
  excludedZones: [...EXCLUDE_ZONE].map(id => ZN[id]),
  filtered, kinds,
  finalLevel: L, finalPct: L >= 60 ? 100 : Math.round(100 * into / XPN[L]), totalXP: total, segments, extras, overview,
  estimatedCount: C.filter(q => q.xpEstimated).length, candidateCount: C.length };
fs.writeFileSync(process.env.OUT || path.join(__dirname, '..', 'data', 'route.json'), JSON.stringify(result, null, 1));
console.log('final', L, result.finalPct + '%', 'segments', segments.length, 'cand', C.length, 'est', result.estimatedCount);
for (const s of segments) console.log(`${s.startL}(${s.startPct}%) -> ${s.endL}(${s.endPct}%)  ${s.name}  ${s.quests.length}q  ${s.xp}xp`);
console.log('quest XP total', segments.reduce((a,s)=>a+(s.gap?0:s.xp),0), 'gap XP', segments.reduce((a,s)=>a+(s.gap?s.xp:0),0));
console.log('quest kinds', JSON.stringify(kinds), 'filtered', JSON.stringify(filtered), 'tier2 구간', tier2Segments, 'tier2 퀘스트', segments.reduce((n, s) => n + s.quests.filter(q => q.sub).length, 0), '/ gap', segments.filter(s => s.gap).length);

if (process.env.DEBUG) {
  const rem = C.filter(q => !done.has(q.id) && !blocked.has(q.id));
  const why = {}; const add=(k,q)=>{(why[k]=why[k]||[]).push(q)};
  for (const q of rem) {
    if (q.elite) add('elite:'+q.elite,q); else if (q.req > L) add('req',q); else if (q.lvl > L+LEVEL_AHEAD) add('lvl',q); else if (!prereqOK(q)) add('prereq',q); else add('other',q);
  }
  for (const [k,v] of Object.entries(why)) console.log(k, v.length, v.slice(0,6).map(q=>q.name+'('+q.lvl+','+HUBNAME(q.hubKey)+')').join(', '));
}
