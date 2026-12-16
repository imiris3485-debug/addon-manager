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

// 내 캐릭터들이 실제로 한 퀘스트 기록(tools/played.js 가 만든다). 있으면 그 기록을 기준으로 후보를 정한다. NOPLAYED=1 로 끈다.
const PLAY = (!process.env.NOPLAYED && fs.existsSync(__dirname + '/build/played.json')) ? require('./build/played.json') : null;
// 기록과 상관없이 전부 쓰는 지역: 노스샤이어(9)·엘윈 숲(12)은 1~10레벨을 채우고(기록 캐릭터가 거치지 않았다), 하이잘 산(616)은 연쇄 지역이라 전부 한다.
const OPEN_HUB = new Set([9, 12, 616]);
// 2단계 계산: ① 선정(SELECT=1): 기록 기준으로 동선에 넣을 퀘스트 집합을 정해 data/quest-set.json 에 저장한다.
// ② 배치(기본): 그 집합을 고정하고 수행 순서·시점만 다시 짠다. 퀘스트는 적정 레벨에 하고, 던전도 마찬가지로 배치하며, 지역 이동을 줄이는 것이 목표다.
// SET=파일 로 집합 파일을 바꿀 수 있고, 집합 파일이 없으면 선정 단계처럼 계산한다.
const MAIN = !PLAY ? -1 : process.env.MAIN !== undefined ? +process.env.MAIN : PLAY.characters.map((c, i) => ({ c, i })).filter(x => x.c.levelMax >= 50).sort((a, b) => b.c.levelMin - a.c.levelMin)[0]?.i ?? -1;
// 재현(기본): 기준 캐릭터(흑마법사)가 실제로 한 지역 순서를 그대로 동선으로 쓴다. 자동 배치를 하려면 NOREPLAY=1.
const REPLAY = !!PLAY && MAIN >= 0 && !process.env.NOREPLAY;
const SET_FILE = process.env.SET || __dirname + '/../data/quest-set.json';
const SELECT = !!process.env.SELECT;
const SETIDS = (!REPLAY && !SELECT && fs.existsSync(SET_FILE)) ? new Set(JSON.parse(fs.readFileSync(SET_FILE, 'utf8')).ids) : null;
const geo = require('./geo');                     // 걸어서 이동하는 지역 사이 거리
const TRAVEL_W = +(process.env.TRAVELW || 3);    // 이동 거리 1(맞닿은 지역 하나 건너기)당 비용. 클수록 이동을 줄이려고 퀘스트를 늦게/일찍 한다
const SMALL_BAN = process.env.SMALLBAN !== undefined ? !!+process.env.SMALLBAN : false;   // 지역 퀘스트 몇 개 때문에 일부러 가는 방문을 막는다(0 이면 허용)
// 졸업 방식: 지역을 시작하면 더 할 수 없을 때까지 하고 졸업한다(다시 오지 않는다). 정예 퀘스트는 그 지역을 마무리할 때 한다.
// 다시 가는 것은 다른 지역 퀘스트를 끝내야 열리는 퀘스트가 생겼을 때뿐이다. 던전은 사람들이 가는 레벨(DUNGEON_SLOT)에 간다.
const GRAD = !!SETIDS && !process.env.NOGRAD;
const AHEAD_STAY = +(process.env.STAY || 4);     // 지역 안에서는 내 레벨 +4 퀘스트까지 이어서 한다
const DUNGEON_SLOT = { '영주의 전당': 13, '죽음의 폐광': 19, '스톰윈드 지하감옥': 25, '발굴 현장: 저습지': 29, '놈리건': 30, '달라란': 32, '붉은십자군 수도원': 38,
  '가라앉은 도시': 42, '크롤도크 보루': 45, '줄파락': 46, '마라우돈': 48, '알카즈 감옥': 48, '가라앉은 사원': 52, '검은바위 나락': 55, '검은아귀 요새': 57 };
let AHEAD_NOW = +(process.env.AHEAD || 2);
const REENTER = process.env.REENTER !== undefined ? !!+process.env.REENTER : true;   // 졸업한 지역도 새 퀘스트가 충분히 열리면 다시 간다
const STALE_ALL = +(process.env.STALEALL || 99);                                   // 졸업 방식: 내 레벨이 퀘스트 레벨보다 이만큼 넘게 높으면 그 퀘스트는 건너뛴다(회색 퀘스트를 일부러 하러 가지 않는다)
const STALE = +(process.env.STALE || 99);                                           // 내 레벨이 퀘스트 레벨보다 이만큼 높으면 그 퀘스트는 안 한다
// 와우 포에버가 지도에 표시하는 지역별 퀘스트 수행 레벨(클라이언트 OpenMap 애드온 Data/Forever/Levels.lua, 워크래프트 위키 "Zones by level (original)").
// 지역 ID 는 우리 ZN 기준. 사람들은 이 범위 안에서 그 지역을 마치고 졸업한다(그늘숲 18-30 이면 30레벨에 정예 퀘까지 하고 더 가지 않는다).
const GAME_ZONE_LEVEL = {
  36: [30, 40], 45: [30, 40], 3: [35, 45], 4: [45, 55], 28: [51, 58], 139: [53, 60], 267: [20, 30], 47: [40, 50], 51: [45, 50], 46: [50, 58],
  12: [1, 10], 10: [18, 30], 38: [10, 20], 44: [15, 25], 33: [30, 45], 8: [35, 45], 40: [10, 20], 11: [20, 30],
  148: [10, 20], 331: [18, 30], 400: [25, 35], 406: [15, 27], 405: [30, 40], 357: [40, 50], 15: [35, 45], 440: [40, 50], 16: [45, 55],
  361: [48, 55], 490: [48, 55], 618: [55, 60], 16591: [35, 45], 616: [57, 60],
};
const winOf = h => GAME_ZONE_LEVEL[parseInt(h)] || null;
const WIN_EARLY = +(process.env.WINEARLY || 2);   // 범위 시작보다 이만큼 일찍부터 간다
const WIN_LATE = +(process.env.WINLATE || 1);     // 범위 끝을 이만큼 넘기면 그 지역은 졸업한 것으로 보고 다시 가지 않는다
const WIN_SOFT = +(process.env.WINSOFT || 3);       // 범위 안에 할 곳이 없을 때, 범위 끝을 이만큼까지 넘긴 지역의 남은 퀘스트는 한다(그 이상은 사냥이 낫다)
const WIN_PULL = +(process.env.WINPULL || 6);       // 할 곳이 없을 때(던전을 안 가서 경험치가 모자랄 때) 다음 지역을 범위 시작보다 이만큼 일찍부터 앞당겨 한다
const PULL_AHEAD = +(process.env.PULLAHEAD || 2);   // 앞당길 때는 내 레벨 +STAY +이만큼 퀘스트까지 연다
let lastPickStage = 0;
const WIN_WRAP = +(process.env.WINWRAP || 3);     // 범위 끝 몇 레벨 전부터 그 지역 마무리(정예 포함, 범위 끝+5 레벨 퀘스트까지)를 한다
// 던전 퀘스트는 동선에 넣지 않는다: 던전을 돌며 덤으로 얻는 경험치로 보고, 던전은 정한 레벨에 "한 번 돈다"(몹 경험치만 계산). DUNGEONQUESTS=1 이면 던전 퀘스트도 동선에 넣는다.
const DUNGEON_QUESTS = !!+(process.env.DUNGEONQUESTS || 0);
// 던전은 동선에 넣지 않는다: 던전을 가지 않는다고 보고 동선을 짜고, 던전은 몇 레벨에 어디로 가면 좋은지 별도 표(route.dungeons)로 추천만 한다.
// DUNGEONRUNS=1 이면 정한 레벨에 던전을 한 번 도는 구간(몹 경험치 DUNGEON_LV)을 넣는다.
const DUNGEON_RUNS = !!+(process.env.DUNGEONRUNS || 0);
const DUNGEON_LV = +(process.env.DUNGEONLV || 0.3);   // 던전을 한 번 돌 때 몹에서 얻는 경험치: 그 레벨 필요 경험치의 이 배(가정)
const MIN_PICK = +(process.env.MINPICK || 8);                 // 지역을 일부러 가려면 열린 퀘스트가 이만큼은 있어야 한다(범위 끝 무렵은 2개부터)
const MIN_PICK_FALLBACK = +(process.env.MINPICKFB || 4);   // 갈 곳이 없을 때 낮추는 값(0 이면 낮추지 않고 사냥 구간)
const FILL_ANY_ZONE = process.env.FILLANY !== undefined ? !!+process.env.FILLANY : true;   // 기록 캐릭터가 안 간 지역도 지역 수행 레벨이 있으면 "채움" 퀘스트를 쓸 수 있다(던전을 안 가서 모자란 경험치를 채운다)
const FILL_KAL_LO = +(process.env.FILLKALLO || 30);       // 칼림도어 지역은 수행 레벨 시작이 이 값 이상일 때만 채움(그 아래(어둠해안·잿빛 골짜기 등)는 배를 타고 건너가야 해서 쓰지 않는다)
const HOP_COST = +(process.env.HOP || 8);         // 지역을 옮길 때마다 드는 고정 비용(다시 들어가는 번거로움)
const KEYMODE = process.env.KEYMODE || 'avg';   // avg: 퀘스트 레벨이 내 레벨에 맞는 지역, min: 가장 오래된 퀘스트가 있는 지역(기한이 가장 가까운 곳)부터
const KT = +(process.env.KT || 1.5);            // 지역을 옮길 때 드는 비용(걸어서)
const KC = +(process.env.KC || 3);              // 대륙을 옮길 때 추가 비용(배)
const URG_MIN = +(process.env.URGMIN || 3);   // 급한 지역이라도 그 지역 퀘스트가 이만큼은 있어야 일부러 간다(1~2개 때문에 오가지 않게)
const LATE_D = +(process.env.LATED || 4);   // 던전은 그보다 일찍(퀘스트 레벨보다 이만큼 높아지면) 서두른다. 던전 퀘스트는 레벨이 맞아야 쉽다
const LATE = +(process.env.LATE || 5);       // 내 레벨이 퀘스트 레벨보다 이만큼 높아지면 그 퀘스트가 있는 지역을 서둘러 간다(회색 감소는 6부터)
// 57레벨까지의 기준 캐릭터. 60레벨 캐릭터는 먼저 키워서 동선이 지저분해, 두 번째로 키운 캐릭터(기록이 50~59레벨에서 끝나는 것)의 기록을 기준으로 삼는다.
// MAIN=번호 로 바꿀 수 있고, 없으면(-1) 모든 캐릭터를 똑같이 본다.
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
const KILL_BY_KIND = { kill: 0.3, item: 0.3, object: 0.1, talk: 0.05, any: 0.3 };
const killOf = q => KILL_ALL !== null ? KILL_ALL : (KILL_BY_KIND[q.kind] ?? 0.4);
const MIN_VISIT = +(process.env.MINV || 16);
const CONT_K = +(process.env.CONT || 8);
// 수집 퀘스트는 "금방 끝나는 정도"를 두 단계로 나눈다. 1순위(좋음)만으로 동선이 끊길 때만 2순위(보통)를 보충으로 쓰고, 그보다 느린 것은 끝까지 뺀다.
const ITEM_RATE = +(process.env.ITEMRATE || 35);      // 좋음: 일반 몹의 최고 드랍률(%)이 이 값 이상
const ITEM_RATE_LOW = +(process.env.ITEMRATELOW || 20); // 보통: 이 값 이상 ITEM_RATE 미만. 그 아래는 뺀다
const OBJ_SPAWNS = +(process.env.OBJSPAWNS || 8);     // 좋음: 오브젝트에서 줍는 퀘스트의 그 오브젝트가 지도에 이만큼 이상(그보다 적으면 보충)
const KALIMDOR = new Set([331,400,405,406,440,357,15,16,361,490,618,1377,616,493,16651,1657,148,141,17,702,1116,978,987,2079,1216,2361]);
// 칼림도어에 있는 던전(허브 키가 'D:이름')
const KALIMDOR_DUNGEON = new Set(['줄파락', '마라우돈', '가시덩굴 우리', '가시덩굴 구릉', '와일링 동굴', '성난불길 협곡', '검은심연의 나락', '혈투의 전장']);
const contOf = k => String(k).startsWith('D:') ? (KALIMDOR_DUNGEON.has(String(k).slice(2)) ? 'K' : 'E') : KALIMDOR.has(parseInt(k)) ? 'K' : 'E';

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
  2057:'스칼로맨스', 2017:'스트라솔름', 16550:'가라앉은 도시', 16842:'크롤도크 보루', 16620:'알카즈 감옥', 16554:'검은아귀 요새',
  16544:'달라란', 16732:'발굴 현장: 저습지', 16667:'구체자의 정원', 1581:'죽음의 폐광', 719:'검은심연의 나락',
  718:'와일링 동굴', 2437:'성난불길 협곡', 209:'그림자송곳니 성채', 16919:'영주의 전당', 133:'놈리건',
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
  139: [52, 60], 616: [57, 60], 16651: [39, 54],
};
const inRange = (id, lvl) => { if (SETIDS) return id === 616 ? lvl >= 57 : true; const r = PLAYED_RANGE[id] || ZONE_RANGE[id]; return !r || (lvl >= r[0] && lvl <= r[1]); };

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

// 드랍률 표(Wowhead)는 클래식 지역 자료라서 하이잘 산·강물터 같은 포에버 새 지역의 아이템은 드랍률을 모른다.
// 수집 퀘스트 중 드랍률 자료가 있는 것이 10% 미만인 지역(수집 퀘스트 8개 이상)을 "자료 없는 지역"으로 보고, 거르지 않는다.
// 이런 지역은 퀘스트가 이어지는 연쇄 위주로 만든 새 콘텐츠라서 "모른다"를 "느리다"로 읽으면 연쇄가 끊긴다.
const NODATA_ZONE = new Set();
{
  const stat = {};
  for (const q of Q) {
    if (!(q.races === 0 || (q.races & RACE_MASK)) || q.classes || q.skill) continue;
    const its = objectivesOf(q).items; if (!its.length) continue;
    const st = stat[q.zone] = stat[q.zone] || { n: 0, rate: 0 };
    st.n++; if (DROPS[its[0][0]]) st.rate++;
  }
  for (const [z, st] of Object.entries(stat)) if (+z > 0 && st.n >= 8 && st.rate / st.n < 0.1) NODATA_ZONE.add(+z);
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
// ---- 던전 퀘스트: 한 번만 들어가서 끝낼 수 있는 것만 동선에 넣는다.
// 던전 안에서 받아 던전 안에서 끝내거나(목표가 던전 안), 밖에서 받아 던전에서 목표를 채우고 밖에서 돌려주는 퀘스트는 한 번 가면 끝난다.
// 같은 던전의 선행 퀘스트를 던전 밖에서 돌려줘야 다음 퀘스트가 열리는 연쇄는 두 번 가야 하므로 뺀다.
const QID = new Map(Q.map(q => [q.id, q]));
const dzCache = new Map();
/** 퀘스트가 속한 던전의 지역 ID(없으면 0). 지역 퀘스트라도 던전 태그가 붙은 것은 목표 몹이 있는 던전을 찾는다. */
function dzOf(q) {
  if (dzCache.has(q.id)) return dzCache.get(q.id);
  let r = 0;
  if (DUNGEON[q.zone]) r = q.zone;
  else if (TAG[q.id] === TAG_DUNGEON) {
    for (const c of objectivesOf(q).creatures) { for (const z of Object.keys(spawnsOf(c[0]))) if (DUNGEON[z]) { r = +z; break; } if (r) break; }
  }
  dzCache.set(q.id, r); return r;
}
const srCache = new Map();
// 검은바위 나락 치안대장 윈저 연쇄(윈저 → 실망 → 꼬깃꼬깃한 쪽지 → 잔존하는 희망)는 "탈옥!"(4322) 앞까지 넣기로 정했다.
// 중간에 던전 밖에서 돌려주는 단계가 있어 원칙상 두 번 들어가지만 예외로 한 번에 끝내는 것으로 본다.
const FORCE_SINGLE = new Set([4241, 4242, 4264, 4282]);
function singleRun(q) {
  if (FORCE_SINGLE.has(q.id)) return true;
  if (srCache.has(q.id)) return srCache.get(q.id);
  srCache.set(q.id, true);            // 순환 방지
  const dz = dzOf(q);
  let ok = !!dz;
  for (const id of [...(q.preGroup || []), ...(q.preSingle || []), ...(q.parent ? [q.parent] : [])]) {
    if (!ok) break;
    const pq = QID.get(id);
    if (!pq || dzOf(pq) !== dz) continue;
    const endsInside = !(pq.endNpc && pq.endNpc.length) || pq.endNpc.some(n => spawnsOf(n)[dz]);
    if (!endsInside || !singleRun(pq)) ok = false;
  }
  srCache.set(q.id, ok); return ok;
}
function classify(q, noData = false) {
  if (TAG[q.id] === TAG_ESCORT || (q.flags & 1)) return { ok: false, reason: 'escort' };
  const { creatures, objects, items } = objectivesOf(q);
  if (!items.length) return { ok: true, tier: 1, kind: creatures.length ? 'kill' : objects.length ? 'object' : 'talk' };

  // 수집 퀘스트: 가장 느린 아이템이 퀘스트의 속도를 정한다. tier 1 = 금방 끝남, tier 2 = 보통(보충용), tier 3 = 느림(그래도 사냥보다 나을 때만).
  let slowest = null, tier = 1;
  for (const it of items) {
    const s = itemSource(it[0]);
    if (s.src === 'npc') {
      if (s.rate < ITEM_RATE_LOW) { tier = 3; supplement.slowDrop++; }   // 느린 수집: 빼지 않고 마지막 순위로 둔다(사냥으로 메우는 것보다 낫다)
      else if (s.rate < ITEM_RATE) tier = Math.max(tier, 2);
      slowest = slowest === null ? s.rate : Math.min(slowest, s.rate);
    } else if (noData) {
      // 드랍률 자료가 없는 새 지역: 느린지 알 수 없으므로 거르지 않는다(연쇄 퀘스트가 끊기지 않게)
      supplement.noData++;
    } else if (s.src === 'npc-unknown') {
      // 드랍률을 모르는 NPC 드랍. 그 퀘스트가 처치 목표도 함께 요구하면 처치하면서 얻는 것이라 그대로 받아들인다.
      // 아니면 모르는 것이지 느린 것이 아니므로 보충으로 내린다. 다만 드랍원이 전부 정예·희귀 몹이면 느리다고 보고 뺀다.
      if (!creatures.length) {
        if (s.common === 0) { tier = 3; supplement.eliteDrop++; }       // 정예·희귀 몹 드랍뿐: 마지막 순위
        else { tier = Math.max(tier, 2); supplement.unknownDrop++; }
      }
    } else if (s.src === 'object') {
      if (s.spawns < OBJ_SPAWNS) { tier = Math.max(tier, 2); supplement.scarceObject++; }       // 지도에 적은 오브젝트: 보충
    } else {
      // 출처를 모르는 아이템(퀘스트로 받는 소모품, 다른 퀘스트의 보상, 제작·상점 등). 느린 수집이 아니라 "모르는 것"이라 보충으로 둔다.
      tier = Math.max(tier, 2); supplement.noSource++;
    }
  }
  const kind = creatures.length ? 'kill' : 'item';
  return { ok: true, kind, tier, drop: slowest === null ? undefined : Math.round(slowest) };
}

// Build candidate set
const C = [];
const SEEN = new Map(), DUPS = new Map();
const DIAGZ = new Set((process.env.DIAGZONE || '').split(',').filter(Boolean).map(Number));
const REC = {};   // 퀘스트 ID → { name, lvl, req, zone, st }
const filtered = { zone: {}, escort: 0 };           // 완전히 뺀 퀘스트(이 퀘스트를 선행으로 요구하는 뒤 퀘스트도 함께 빠진다)
const supplement = { noData: 0, unknownDrop: 0, scarceObject: 0, noSource: 0, slowDrop: 0, eliteDrop: 0 };   // 모르거나 애매해서 보충으로 내린(또는 자료가 없어 거르지 않은) 퀘스트
// 필터로 뺀 퀘스트. 이 퀘스트를 선행으로 요구하는 뒤 퀘스트는 받을 수 없으므로 함께 빠진다.
const REMOVED = new Set();
const HUBNAME = k => k === '33N' ? '가시덤불 골짜기 북부' : k === '33S' ? '가시덤불 골짜기 남부' : k.startsWith('D:') ? k.slice(2) : ZN[k];
// 이 퀘스트부터는 동선에 넣지 않는다(뒤에 이어지는 퀘스트도 함께 빠진다).
// 4322 탈옥!: 검은바위 나락 치안대장 윈저 연쇄는 이 퀘스트 앞까지만 넣는다.
const CHAIN_STOP = new Set([4322]);
for (const q of Q) {
  const rec = DIAGZ.has(q.zone) ? (REC[q.id] = { name: q.en, ko: q.name, lvl: q.lvl, req: q.req, zone: q.zone, st: '' }) : null;
  const skip = why => { if (rec) rec.st = why; };
  if (CHAIN_STOP.has(q.id)) { REMOVED.add(q.id); skip('연쇄 끝'); continue; }
  if (!isMyRace(q) || q.classes || q.skill || (q.special & 1) || q.minRep) { skip(!isMyRace(q) ? '다른 종족' : q.classes ? '직업 전용' : q.skill ? '전문기술' : (q.special & 1) ? '반복' : '평판 조건'); continue; }
  if (q.lvl < 1 || q.lvl > 60 || badName(q.name) || badName(q.en)) { skip('레벨/이름'); continue; }
  if (RAID_OR_PVP.has(q.zone) || q.zone < 0) { skip('공격대/전장'); continue; }
  let hub = hubOf(q); if (!hub) { skip('지역 못 찾음'); continue; }
  if (hub.kind === 'zone' && SKIP_HUB.has(hub.id)) { skip('시작 지역 제외'); continue; }
  { const dz = dzOf(q); if (dz && hub.kind === 'zone') hub = { kind: 'dungeon', name: DUNGEON[dz] }; }
  q.baseXP = q.xp && q.xp.xp > 0 ? q.xp.xp : estXP(q.lvl);
  q.xpEstimated = !(q.xp && q.xp.xp > 0);
  q.hub = hub;
  // 필드 정예 퀘스트는 현상 수배처럼 혼자 할 수 있는 것이 섞여 있어 모두 동선에 넣는다. 던전 퀘스트만 따로 보여 준다.
  const eo = hub.kind === 'dungeon' ? 'dungeon' : eliteOf(q);
  q.elite = eo === 'dungeon' ? 'dungeon' : false;
  // 한 번에 끝낼 수 있는 던전 퀘스트는 동선에 넣는다(던전 안 몹·보스를 잡는 일이라 드랍률은 따지지 않는다)
  if (DUNGEON_QUESTS && q.elite === 'dungeon' && singleRun(q)) { q.elite = false; q.dungeon = true; }
  q.eliteMark = eo === true;
  if (hub.kind === 'zone') {
    let key = String(hub.id);
    if (hub.id === 33) { const y = repY(q, 33); key = (y !== null && y > 50) || (y === null && q.lvl >= 41) ? '33S' : '33N'; }
    q.hubKey = key;
  } else q.hubKey = 'D:' + hub.name;
  // 동선에 넣을 퀘스트만 비선호 지역·느린 퀘스트 검사를 한다(정예·던전 퀘스트는 어차피 동선에서 빠지고 따로 보여 준다)
  if (!q.elite) {
    if (NOFILTER) {
      q.kind = 'any'; q.tier = 1;      // 비교용: 필터 없이 모든 퀘스트를 쓴다
    } else if (q.dungeon) {
      const o = objectivesOf(q);
      if (PLAY && !PLAY.quests[q.id]) { skip('기록 없음(던전)'); continue; }
      q.kind = o.creatures.length ? 'kill' : o.items.length ? 'item' : o.objects.length ? 'object' : 'talk'; q.tier = 1;
      if (PLAY) q.played = PLAY.quests[q.id].chars.length;
    } else if (PLAY) {
      if (hub.kind === 'zone' && EXCLUDE_ZONE.has(hub.id)) { const n = ZN[hub.id]; filtered.zone[n] = (filtered.zone[n] || 0) + 1; REMOVED.add(q.id); skip('제외 지역'); continue; }
      const open = hub.kind === 'zone' && OPEN_HUB.has(hub.id);
      const pl = PLAY.quests[q.id];
      // 기록이 없는 퀘스트는 기록 있는 퀘스트로 경험치가 모자랄 때만 채우는 3순위로 둔다(호위 같은 느린 퀘스트는 뺀다)
      let c = classify(q, hub.kind === 'zone' && NODATA_ZONE.has(hub.id));
      if (!c.ok) {
        if (!pl) { filtered[c.reason]++; REMOVED.add(q.id); skip('거름:' + c.reason); continue; }
        c = { ok: true, kind: 'kill', tier: 2 };        // 호위 등: 직접 했던 것이라 보충으로 둔다
      }
      q.kind = c.kind; q.drop = c.drop;
      if (pl) {
        q.played = pl.chars.length;
        if (MAIN >= 0) {
          // 기준 캐릭터가 지나간 레벨의 퀘스트는 기준 캐릭터가 했으면 1순위, 다른 캐릭터만 했으면 2순위. 기준 캐릭터가 거치지 않은 낮은 레벨은 아무나 했으면 1순위.
          const m = PLAY.characters[MAIN];
          const inMain = q.lvl >= m.levelMin - 2 && q.lvl <= m.levelMax + 2;
          q.tier = open ? c.tier : (!inMain || pl.chars.includes(MAIN)) ? 1 : 2;
        } else {
          // 그 퀘스트 레벨을 지나간 기록 캐릭터 중 절반 이상이 했으면 공통 코스(1순위), 아니면 일부만 한 것(2순위, 보충)
          const elig = PLAY.characters.filter(ch => q.lvl >= ch.levelMin - 2 && q.lvl <= ch.levelMax + 2).length;
          const rate = pl.chars.length / Math.max(1, elig);
          q.tier = open ? c.tier : (rate >= 0.5 ? 1 : 2);
        }
      } else { q.played = 0; q.tier = open ? c.tier : 3; }
    } else {
      if (hub.kind === 'zone' && EXCLUDE_ZONE.has(hub.id)) { const n = ZN[hub.id]; filtered.zone[n] = (filtered.zone[n] || 0) + 1; REMOVED.add(q.id); skip('제외 지역'); continue; }
      const c = classify(q, hub.kind === 'zone' && NODATA_ZONE.has(hub.id));
      if (!c.ok) { filtered[c.reason]++; REMOVED.add(q.id); skip('거름:' + c.reason); continue; }
      q.kind = c.kind; q.drop = c.drop; q.tier = c.tier;
    }
    if (hub.kind === 'zone' && ALT_ZONE.has(hub.id) && !PLAY) q.alt = true;     // 기록 기준에서는 가는 지역을 기록이 정한다
  }
  const dk = q.hubKey + '|' + q.name + '|' + q.lvl;
  if (SEEN.has(dk)) {
    // 이름·레벨이 같아도 서로 선행 관계면 연쇄의 다른 단계다(예: 타우리산 폐허 3702 → 3701). 중복으로 합치면 자기 자신이 선행이 되어 막힌다.
    const sq = QID.get(SEEN.get(dk));
    const linked = sq && [...(sq.preGroup || []), ...(sq.preSingle || [])].includes(q.id) || [...(q.preGroup || []), ...(q.preSingle || [])].includes(SEEN.get(dk));
    if (!linked) { DUPS.set(q.id, SEEN.get(dk)); skip('같은 이름 중복'); continue; }
  }
  if (SETIDS) { if (!q.elite && !SETIDS.has(q.id)) { skip('집합 밖'); continue; } if (!q.elite) q.tier = 1; }
  if (rec) rec.st = q.elite ? '정예/던전' : '후보(tier' + q.tier + (q.alt ? ',대안' : '') + ')';
  SEEN.set(dk, q.id);
  C.push(q);
}
if (PLAY) {
  const cnt = {};
  for (const q of C) if (q.played > 0) cnt[q.hubKey] = (cnt[q.hubKey] || 0) + 1;
  for (let i = C.length - 1; i >= 0; i--) { const q = C[i]; if (q.played === 0 && !q.elite && !OPEN_HUB.has(parseInt(q.hubKey)) && (cnt[q.hubKey] || 0) < 5 && !(FILL_ANY_ZONE && winOf(q.hubKey) && (contOf(q.hubKey) === 'E' || winOf(q.hubKey)[0] >= FILL_KAL_LO))) C.splice(i, 1); }   // 채움은 동부 왕국 지역과 40레벨 이상 칼림도어 지역만(1~40레벨에 배를 타고 건너가지 않는다)
}
const byId = Object.fromEntries(C.map(q => [q.id, q]));
// 졸업 방식: 퀘스트 목표(몹·오브젝트·드랍 아이템)가 퀘스트가 속한 지역에는 없고 다른 지역에만 있으면, 그 퀘스트는 목표가 있는 지역에 갔을 때 한다.
// 예) 듀스크우드 "사라진 주괴" 는 저습지에서 구한다 → 저습지에 갔을 때 하고, 그 뒤 퀘스트(듀스크우드)는 그것이 끝나야 열리니 그때만 다시 간다.
const TRIP_FROM = {};
if (GRAD) {
  const zonesOf = q => {
    const o = objectivesOf(q), z = {};
    const add = sp => { for (const [k, v] of Object.entries(sp || {})) if (ZN[k] && +k !== 33) z[k] = (z[k] || 0) + (Array.isArray(v) ? v.length : 1); };
    for (const c of o.creatures) add(r.raw(`X-Npc-${c[0]}-7`));
    for (const c of o.objects) add(r.raw(`X-Object-${c[0]}-4`));
    for (const it of o.items) {
      for (const n of (r.raw(`X-Item-${it[0]}-2`) || []).slice(0, 25)) add(r.raw(`X-Npc-${n}-7`));
      for (const n of (r.raw(`X-Item-${it[0]}-3`) || []).slice(0, 25)) add(r.raw(`X-Object-${n}-4`));
    }
    return z;
  };
  const hubSet = new Set(C.filter(q => !q.elite && !q.hubKey.startsWith('D:')).map(q => q.hubKey));
  for (const q of C) {
    if (q.elite || q.dungeon || q.hubKey.startsWith('D:') || q.hubKey === '616' || q.lvl < 10) continue;
    const own = parseInt(q.hubKey);
    if ([9, 12].includes(own)) continue;
    const z = zonesOf(q);
    if (!Object.keys(z).length || z[own]) continue;                 // 자기 지역에도 목표가 있으면 그대로
    const top = Object.entries(z).sort((a, b) => b[1] - a[1])[0][0];
    if (!hubSet.has(top) || [9, 12, 616].includes(+top)) continue;
    TRIP_FROM[q.id] = q.hubKey; q.hubKey = top;
  }
}
const PLAYED_RANGE = {};
if (PLAY) {
  const lv = {}, lvMain = {};
  for (const q of C) {
    const pl = PLAY.quests[q.id];
    if (!pl || q.elite || q.dungeon || q.hubKey.startsWith('D:')) continue;
    const id = parseInt(q.hubKey);
    (lv[id] = lv[id] || []).push(...pl.levels.filter(Boolean));
    if (MAIN >= 0) { const k = pl.chars.indexOf(MAIN); if (k >= 0 && pl.levels[k]) (lvMain[id] = lvMain[id] || []).push(pl.levels[k]); }
  }
  for (const [id, all] of Object.entries(lv)) {
    if (all.length < 8 || OPEN_HUB.has(+id)) continue;
    // 기준 캐릭터의 레벨만으로 구간을 잡는다(기록이 8개 미만이면 모든 캐릭터). 기준 캐릭터가 거치지 않은 낮은 레벨은 다른 캐릭터의 시작 레벨을 쓴다.
    const a = (lvMain[id] && lvMain[id].length >= 8 ? lvMain[id] : all).slice().sort((x, y) => x - y);
    const allMin = Math.min(...all);
    const lo = MAIN >= 0 && allMin < PLAY.characters[MAIN].levelMin ? allMin : a[0], hi = a[Math.floor(a.length * 0.9)];
    PLAYED_RANGE[id] = [Math.max(1, lo - 2), Math.min(60, hi + 3)];    // 처음 시작한 레벨부터 대부분(90%) 끝낸 레벨까지, 앞뒤로 여유
  }
}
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
let maxTier = 1;   // 쓸 수 있는 가장 낮은 순위. 1순위만으로 동선이 끊길 때만 2, 3으로 올린다
const wrapOpen = (q, lvl) => { if (!GRAD || q.hubKey.startsWith('D:')) return false; const w = winOf(q.hubKey); return !!w && lvl >= w[1] - WIN_WRAP && q.lvl <= w[1] + 5; };
const available = (hubKey, lvl) => C.filter(q => q.hubKey === hubKey && !done.has(q.id) && !blocked.has(q.id) && !q.elite
  && q.tier <= maxTier && ((q.tier === 1 && !q.alt) || maxTier >= 2) && q.req <= lvl && (q.lvl <= lvl + AHEAD_NOW + (maxTier >= 2 ? 1 : 0) || wrapOpen(q, lvl)) && !(GRAD && lvl - q.lvl > STALE_ALL) && prereqOK(q));
function gain(xp) { total += xp; into += xp; while (L < 60 && into >= XPN[L]) { into -= XPN[L]; L++; } if (L >= 60) into = 0; }
function finish(q) { done.add(q.id); for (const e of (q.exclusive || [])) blocked.add(e); }

// simulate a visit without committing
function simulateVisit(hubKey, stopL = 99) {
  const save = { L, into, total, done: new Set(done), blocked: new Set(blocked) };
  const list = [];
  let xp = 0;
  let cur = -1;          // 하이잘 산: 지금까지 간 길의 위치. 한 방향(입구 → 정상)으로만 나아가고, 선행이 풀려 뒤로 가야 할 때만 되돌아온다
  for (;;) {
    let av = available(hubKey, L);
    if (PREP[hubKey]) av = av.concat(C.filter(q => PREP[hubKey].has(q.id) && !done.has(q.id) && !blocked.has(q.id) && q.req <= L && prereqOK(q)));   // 던전 앞 준비 퀘스트
    av = hubKey === '616' ? av.sort((a, b) => (pathP(a) >= cur - 1e-9 ? 0 : 10) + pathP(a) - ((pathP(b) >= cur - 1e-9 ? 0 : 10) + pathP(b)) || a.lvl - b.lvl) : av.sort((a, b) => a.lvl - b.lvl);
    // 57레벨부터는 하이잘 산으로 들어간다: 다른 지역 방문이 57을 넘어서 이어지지 않게 끊는다
    if (PLAY && L >= 57 && hubKey !== '616' && !hubKey.startsWith('D:') && available('616', L).length > 0) break;
    if (GRAD && hubKey !== '616') { const ne = av.filter(q => !q.eliteMark); if (ne.length) av = ne; }      // 정예는 그 지역을 마무리할 때(일반 퀘스트를 다 한 뒤)
    if (!av.length || L >= 60 || L >= stopL) break;
    for (const q of av) {
      if (L >= stopL) break;
      if (PLAY && L >= 57 && hubKey !== '616' && !hubKey.startsWith('D:') && available('616', L).length > 0) break;     // 57이 되면 하이잘로 간다
      if (done.has(q.id) || blocked.has(q.id)) continue; const g = xpFor(q, L); list.push({ q, g, at: L }); xp += g; gain(Math.round(g * (1 + killOf(q)))); finish(q);
      if (hubKey === '616') { cur = Math.max(cur, pathP(q)); break; }     // 하나 하고 나서 다음에 할 수 있는 것을 다시 고른다
    }
  }
  const res = { hubKey, list, xp, endL: L, endInto: into };
  L = save.L; into = save.into; total = save.total; done.clear(); save.done.forEach(x => done.add(x)); blocked.clear(); save.blocked.forEach(x => blocked.add(x));
  return res;
}

// ---- 하이잘 산: 여명의 설원에서 넘어와 동굴 입구에서 시작해 영원의 정상까지 이동하며 퀘스트를 받고 수행한다.
// 기록 캐릭터가 실제로 한 순서(입구 → 남쪽 → 중앙 → 서쪽)를 길의 뼈대로 삼고, 기록에 없는 퀘스트는 가장 가까운 뼈대 퀘스트 자리에 끼운다.
// 영원의 정상(69,50) 근처의 기록 없는 퀘스트는 마지막에 둔다. 같은 연쇄는 선행 조건이 순서를 맞춘다.
const SUMMIT = [69.5, 50.5];
const hyjalPos = q => {
  for (const list of [q.startNpc, q.endNpc]) for (const id of (list || [])) { const sp = spawnsOf(id)[616]; if (sp && sp[0]) return [sp[0][0], sp[0][1]]; }
  return null;
};
const hyjal = C.filter(q => q.hubKey === '616' && !q.elite);
if (hyjal.length) {
  const anchored = [];
  if (PLAY) {
    // 캐릭터마다 하이잘 퀘스트를 한 순서를 0~1 로 바꿔 평균
    const per = PLAY.characters.map(() => []);
    for (const q of hyjal) { const pl = PLAY.quests[q.id]; if (pl) pl.chars.forEach((ci, k) => { if (pl.order[k] != null) per[ci].push({ q, o: pl.order[k] }); }); }
    const acc = new Map();
    per.forEach(list => { list.sort((a, b) => a.o - b.o); list.forEach((x, i) => { const v = list.length > 1 ? i / (list.length - 1) : 0.5; const a = acc.get(x.q.id) || []; a.push(v); acc.set(x.q.id, a); }); });
    for (const q of hyjal) { const a = acc.get(q.id); const pos = hyjalPos(q); if (a && pos) { q.pathP = a.reduce((x, y) => x + y, 0) / a.length; anchored.push({ q, pos }); } }
  }
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  for (const q of hyjal) {
    if (q.pathP !== undefined) continue;
    const pos = hyjalPos(q);
    if (pos && dist(pos, SUMMIT) <= 4) q.pathP = 1 + q.lvl / 1000;                 // 영원의 정상: 마지막
    else if (pos && anchored.length) { let best = null; for (const a of anchored) { const d = dist(pos, a.pos); if (!best || d < best.d) best = { d, p: a.q.pathP }; } q.pathP = best.p + 0.001; }
  }
  // 위치를 모르는 퀘스트는 선행 퀘스트 바로 뒤, 없으면 레벨 순으로 가운데에 둔다
  for (let pass = 0; pass < 4; pass++) for (const q of hyjal) {
    if (q.pathP !== undefined) continue;
    const pre = [...(q.preGroup || []), ...(q.preSingle || [])].map(id => byId[DUPS.get(id) ?? id]).filter(x => x && x.pathP !== undefined);
    if (pre.length) q.pathP = Math.max(...pre.map(x => x.pathP)) + 0.0005; else if (pass === 3) q.pathP = 0.5 + q.lvl / 1000;
  }
}
const pathP = q => q.pathP ?? 0.5;
const hubs = [...new Set(C.filter(q => !q.elite).map(q => q.hubKey))];
// 던전은 밖에서 할 수 있는 선행 퀘스트를 모두 끝내고, 그 던전의 퀘스트를 전부 받을 수 있게 됐을 때 한 번만 들어간다(마지막 수단에서만 예외)
// 끝내 할 수 없는 퀘스트(선행이 빠졌거나 두 번 들어가야 하는 던전 퀘스트)는 "전부"에서 뺀다
const deadMemo = new Map();
function neverDoable(q) {
  if (deadMemo.has(q.id)) return deadMemo.get(q.id);
  deadMemo.set(q.id, false);
  const bad = id => { const k = DUPS.get(id) ?? id; if (REMOVED.has(k)) return true; const o = byId[k]; return !!o && (o.elite || neverDoable(o)); };
  const pg = q.preGroup || [], ps = q.preSingle || [];
  const r = pg.some(bad) || (ps.length > 0 && ps.every(bad)) || (q.parent ? bad(q.parent) : false);
  deadMemo.set(q.id, r); return r;
}
// 던전 퀘스트의 선행 퀘스트 중 던전 밖(다른 지역·도시)에서 하는 것. 던전에 가기 전에 모두 끝내는 것이 원칙이라 던전 방문 앞에 함께 넣는다.
const PREP = {};
for (const q of C) {
  if (q.elite || !q.hubKey.startsWith('D:')) continue;
  const set = PREP[q.hubKey] = PREP[q.hubKey] || new Set();
  const stack = [q];
  const seen = new Set();
  while (stack.length) {
    const c = stack.pop();
    for (const id of [...(c.preGroup || []), ...(c.preSingle || []), ...(c.parent ? [c.parent] : [])]) {
      const k = DUPS.get(id) ?? id; const o = byId[k];
      if (!o || seen.has(k) || o.elite) continue;
      seen.add(k);
      if (o.hubKey !== q.hubKey && !neverDoable(o)) set.add(k);
      stack.push(o);
    }
  }
}
const HUB_TOTAL = {};
for (const q of C) if (!q.elite && !neverDoable(q) && q.req <= 58) HUB_TOTAL[q.hubKey] = (HUB_TOTAL[q.hubKey] || 0) + 1;   // 58 넘는 req 는 끝에 가서야 받는다
const segments = [];
let prev = process.env.PREV || '9';
let tier2Segments = 0, tier3Segments = 0;
// 지금 레벨에서 갈 만한 방문을 고른다(없으면 null). 레벨이 낮을수록 지역에 퀘스트가 적어서 방문 최소 퀘스트 수를 줄인다.
// 고정 집합용: 가장 늦은(레벨이 퀘스트보다 많이 높아진) 퀘스트가 있는 지역을 먼저 가고, 급한 곳이 없으면 퀘스트 레벨이 내 레벨에 가장 맞는 지역을 간다.
// 같은 지역·대륙 안에서 이어 가면 가산점을 주어 이동을 줄인다. 던전은 퀘스트가 전부 열렸을 때만 간다(한 번에 끝내려고).
function eligibleVisits() {
  const baseMin = L < 12 ? 3 : L < 25 ? 5 : MIN_VISIT;
  const vs = [];
  for (const h of hubs) {
    if (!inRange(parseInt(h), L)) continue;
    const v = simulateVisit(h);
    if (!v.list.length) continue;
    const isD = h.startsWith('D:');
    const mine = v.list.filter(x => x.q.hubKey === h);
    if (!mine.length) continue;
    if (process.env.DIAGD === h && maxTier === 1 && !globalThis.__dd?.has(L)) {
      (globalThis.__dd = globalThis.__dd || new Set()).add(L);
      const miss = C.filter(q => q.hubKey === h && !done.has(q.id) && !neverDoable(q) && q.req <= 58 && !v.list.some(x => x.q.id === q.id));
      console.log('DIAGD L', L, '방문(던전만)', mine.length, '못 하는 것:', miss.map(q => q.en + '(req' + q.req + ',lvl' + q.lvl + (prereqOK(q) ? '' : ',선행') + ')').join('; '));
    }
    const lateNow = L - Math.min(...mine.map(x => x.q.lvl)) >= LATE_D;      // 던전도 너무 늦어지면 일부가 안 열려 있어도 간다(남은 퀘스트는 나중에)
    if (isD && maxTier < 4 && !lateNow && mine.length < C.filter(q => q.hubKey === h && !q.elite && !done.has(q.id) && !blocked.has(q.id) && !neverDoable(q) && q.req <= 58).length) continue;
    v.minLvl = Math.min(...mine.map(x => x.q.lvl));
    v.late = L - v.minLvl;
    v.avgLvl = mine.reduce((a, x) => a + x.q.lvl, 0) / mine.length;
    v.urgent = isD ? v.late >= LATE_D : v.late >= LATE && mine.length >= URG_MIN;
    const minVisit = isD ? 1 : maxTier >= 2 ? (h === prev ? 2 : 5) : baseMin;
    // 빔 서치는 늦음을 비용으로 다루므로, 지역 퀘스트가 적어도 급하다고 일부러 가는 예외는 던전에만 둔다(1~2개 때문에 오가지 않게)
    const bypass = v.urgent && (isD || !SMALL_BAN);
    if (!bypass && v.list.length < minVisit) continue;
    if (!bypass && v.xp / v.list.length < 0.55 * estXP(L)) continue;
    vs.push(v);
  }
  return vs;
}
function chooseVisitSet() {
  const vs = eligibleVisits();
  if (!vs.length) return null;
  const hj = vs.find(v => v.hubKey === '616');
  if (L >= 57 && hj) return hj;
  const ws = vs.find(v => v.hubKey === '618');
  if (L >= 54 && L < 57 && ws) return ws;
  const urgent = vs.filter(v => v.urgent);
  if (urgent.length) return urgent.sort((a, b) => b.late - a.late || b.list.length - a.list.length)[0];
  const key = v => (KEYMODE === 'min' ? v.minLvl - L : Math.abs(v.avgLvl - (L + 1))) + (v.hubKey === prev ? 0 : KT) + (prev && contOf(prev) !== contOf(v.hubKey) ? KC : 0) - Math.min(2, v.list.length / 12) - (v.hubKey.startsWith('D:') ? 1 : 0);
  return vs.sort((a, b) => key(a) - key(b))[0];
}
function chooseVisit() {
  if (SETIDS) return chooseVisitSet();
  const baseMin = L < 12 ? 3 : L < 25 ? 5 : MIN_VISIT;
  const visits = [];
  for (const h of hubs) {
    if (!inRange(parseInt(h), L)) continue;
    const v = simulateVisit(h);
    const minVisit = h.startsWith('D:') ? 1 : maxTier >= 2 ? (h === prev ? 2 : 5) : baseMin;   // 던전은 퀘스트가 적어 3개부터
    if (v.list.length < minVisit) continue;
    if (process.env.DIAGD === h && maxTier === 1 && !globalThis.__dd?.has(L)) {   // 디버그: 이 던전 방문이 왜 안 되는지
      (globalThis.__dd = globalThis.__dd || new Set()).add(L);
      const miss = C.filter(q => q.hubKey === h && !done.has(q.id) && !neverDoable(q) && q.req <= 58 && !v.list.some(x => x.q.id === q.id));
      console.log('DIAGD L', L, '방문(던전만)', v.list.filter(x => x.q.hubKey === h).length, '/ 전체', HUB_TOTAL[h], '못 하는 것:', miss.map(q => q.en + '(req' + q.req + ',lvl' + q.lvl + (prereqOK(q) ? '' : ',선행') + ')').join('; '));
    }
    if (h.startsWith('D:') && maxTier < 4 && v.list.filter(x => x.q.hubKey === h).length < C.filter(q => q.hubKey === h && !q.elite && !done.has(q.id) && !blocked.has(q.id) && !neverDoable(q) && q.req <= 58).length) continue;   // 아직 안 한 던전 퀘스트를 전부 한 번에 할 수 있을 때만
    if (v.xp / v.list.length < 0.55 * estXP(L)) continue; // mostly gray leftovers: not worth the trip
    v.score = v.xp / (v.list.length + (h === prev ? 0 : TRAVEL_K) + (prev && contOf(prev) !== contOf(h) ? CONT_K : 0));
    v.avgLvl = v.list.reduce((a, x) => a + x.q.lvl, 0) / v.list.length;
    visits.push(v);
  }
  if (!visits.length) return null;
  // 57레벨부터는 여명의 설원에서 하이잘 산으로 넘어가 거기서 끝까지 간다
  const hj = visits.find(v => v.hubKey === '616');
  if (PLAY && L >= 57 && hj) return hj;
  // 하이잘 산 바로 앞은 여명의 설원: 54레벨부터 여명의 설원 퀘스트가 있으면 거기서 올라가 57에 넘어간다
  const ws = visits.find(v => v.hubKey === '618');
  if (PLAY && L >= 54 && L < 57 && ws) return ws;
  // 던전은 퀘스트가 전부 열려 한 번에 끝낼 수 있게 된 때(위에서 걸렀다)가 곧 가야 할 때라서, 다른 지역보다 먼저 간다.
  // 그렇지 않으면 경험치가 큰 지역(하이잘 산 등) 때문에 60 레벨이 먼저 차서 고레벨 던전을 못 간다.
  const dv = visits.filter(v => v.hubKey.startsWith('D:'));
  if (dv.length) return dv.sort((a, b) => a.avgLvl - b.avgLvl)[0];
  const top = Math.max(...visits.map(v => v.score));
  const DENS = +(process.env.DENS || 0.7);
  // among visits that are efficient enough, do the lowest-level content first (before it turns gray)
  const CL = +(process.env.CLVL || 6); // continent switch counted as this many quest levels
  const key = v => v.avgLvl + (prev && contOf(prev) !== contOf(v.hubKey) ? CL : 0) - Math.min(3, v.list.length / 15);
  return visits.filter(v => v.score >= top * DENS).sort((a, b) => key(a) - key(b) || b.score - a.score)[0];
}
// ---- 빔 서치: 퀘스트 집합이 고정이므로 "어느 지역을 어떤 순서로 가는가"를 여러 후보 순서를 끝까지 비교해서 고른다.
// 비용 = 지역 이동(KT) + 대륙 이동(KC, 배) + 늦게 한 퀘스트(내 레벨이 퀘스트보다 LATE_OK 넘게 높을 때) + 퀘스트 레벨이 높은 것(앞서 하는 것)에 약간.
// 탈것 없이 걷는다고 보고, 지역 이동은 꼭 필요할 때만 하도록 이동 비용을 크게 둔다.
const BEAM_W = +(process.env.BEAM || 60);       // 진행도(반 레벨)마다 남기는 후보 순서 수. 0 이면 끈다
const LATE_OK = +(process.env.LATEOK || 4);      // 이 레벨 차이까지는 늦은 것으로 치지 않는다
const LATE_W = +(process.env.LATEW || 1.5);      // 늦은 퀘스트 1개당, 한 레벨 늦을 때마다의 비용
let BEAMPLAN = null;
if (SETIDS && BEAM_W > 0) {
  const snap = () => ({ L, into, total, done: new Set(done), blocked: new Set(blocked), prev });
  const load = st => { L = st.L; into = st.into; total = st.total; done.clear(); st.done.forEach(x => done.add(x)); blocked.clear(); st.blocked.forEach(x => blocked.add(x)); prev = st.prev; };
  const prog = st => st.L >= 60 ? 60 : st.L + st.into / XPN[st.L];
  const sig = st => st.done.size + ':' + st.L + ':' + Math.floor(st.into / 300) + ':' + st.prev;
  const start = snap();
  start.cost = 0; start.path = [];
  const buckets = new Map();
  let b = 0;
  const put = st => { const k = Math.max(Math.floor(prog(st) * 2), b); (buckets.get(k) || buckets.set(k, []).get(k)).push(st); };   // 반 레벨도 못 오르는 방문은 다음 칸으로(되돌아가지 않게)
  put(start);
  let finals = [];
  const t0 = Date.now();
  while (b <= 600) {
    let list = buckets.get(b);
    b++;
    if (!list) continue;
    // 같은 상태는 비용이 낮은 것만, 그다음 비용 순으로 BEAM_W 개
    const uniq = new Map();
    for (const st of list) { const k = sig(st); if (!uniq.has(k) || uniq.get(k).cost > st.cost) uniq.set(k, st); }
    list = [...uniq.values()].sort((x, y) => x.cost - y.cost).slice(0, BEAM_W);
    for (const st of list) {
      if (st.L >= 60) { finals.push(st); continue; }
      load(st);
      let vs = [], usedT = 1;
      for (const t of [1, 2, 3, 4]) { maxTier = t; vs = eligibleVisits(); if (vs.length) { usedT = t; break; } }
      let cands;
      if (!vs.length) cands = [null];
      else {
        const hjv = vs.find(v => v.hubKey === '616');
        if (L >= 57 && hjv) cands = [hjv];
        else {
          // 후보: 급한 곳 + 지금 있는 지역에서 이어 가기 + 이동 비용을 뺀 점수가 좋은 곳 위주로 몇 개만
          const cs = new Set();
          for (const v of vs) if (v.urgent) cs.add(v);
          const stay = vs.find(v => v.hubKey === st.prev); if (stay) cs.add(stay);
          const rank = v => Math.abs(v.avgLvl - (L + 1)) - Math.min(3, v.list.length / 10) + (v.hubKey.startsWith('D:') ? -1 : 0);
          for (const v of [...vs].sort((x, y) => rank(x) - rank(y)).slice(0, 7)) cs.add(v);
          for (const v of [...vs].sort((x, y) => x.minLvl - y.minLvl).slice(0, 3)) cs.add(v);
          for (const v of [...vs].sort((x, y) => geo.dist(st.prev, x.hubKey) - geo.dist(st.prev, y.hubKey) || rank(x) - rank(y)).slice(0, 3)) cs.add(v);     // 가까운 곳
          cands = [...cs];
        }
      }
      if (process.env.DIAGBEAM && prog(st) > 59) console.log('DIAGBEAM b', b, 'prog', prog(st).toFixed(3), 'vs', vs.length, 'tier', usedT, '후보', cands.map(v => v ? v.hubKey + ':' + v.list.length : 'gap').join(','));
      for (const v of cands) {
        load(st);
        maxTier = usedT;
        if (!v) {
          const need = XPN[L] - into; gain(need);
          const ns = snap(); ns.prev = null; ns.cost = st.cost + 30; ns.path = st.path.concat([{ hub: null }]); put(ns); continue;
        }
        let cost = st.cost;
        if (v.hubKey !== st.prev) cost += HOP_COST + TRAVEL_W * Math.max(1, geo.dist(st.prev, v.hubKey));
        if (v.hubKey === '616' && st.prev !== '618') cost += 30;       // 하이잘 산은 여명의 설원에서 넘어간다(바로 앞 지역이 여명의 설원이 되도록)
        if (usedT >= 3) cost += 0.5;
        const progBefore = prog(st);
        for (const { q, g } of v.list) { gain(Math.round(g * (1 + killOf(q)))); finish(q); }
        // 늦음 비용은 "아직 못 한 퀘스트가 늦어지는 동안" 계속 쌓는다(한참 뒤에 한꺼번에 벌을 받으면 빔이 미리 피하지 못한다).
        // 내 레벨이 퀘스트 레벨보다 LATE_OK 넘게 높은데 안 한 퀘스트 수 × 오른 레벨 × LATE_W
        let over = 0;
        for (const q of C) if (!q.elite && !done.has(q.id) && !blocked.has(q.id) && q.lvl + LATE_OK < L) over++;
        cost += over * Math.max(0, (L >= 60 ? 60 : L + into / XPN[L]) - progBefore) * LATE_W;
        const ns = snap(); ns.prev = v.hubKey; ns.cost = cost; ns.path = st.path.concat([{ hub: v.hubKey, tier: usedT }]);
        put(ns);
      }
    }
  }
  for (const st of [...buckets.values()].flat()) if (st.L >= 60) finals.push(st);
  finals.sort((x, y) => x.cost - y.cost);
  if (finals.length) {
    BEAMPLAN = finals[0].path;
    console.log('빔 서치: 후보 순서', finals.length, '개 중 최선 비용', finals[0].cost.toFixed(1), '구간', BEAMPLAN.length, '걸린 시간', Math.round((Date.now() - t0) / 1000) + '초');
  }
  load(start); maxTier = 1;
}
function commitSegment(best, usedTier) {
  const startL = L, startInto = into;
  if (usedTier >= 2) tier2Segments++;
  if (usedTier >= 3) tier3Segments++;
  maxTier = usedTier;
  for (const { q, g } of best.list) { gain(Math.round(g * (1 + killOf(q)))); finish(q); }
  let dungeonMob = 0;
  if (String(best.hubKey).startsWith('D:') && L < 60) { dungeonMob = Math.round(DUNGEON_LV * XPN[L]); gain(dungeonMob); }
  maxTier = 1;
  segments.push({ ...(dungeonMob ? { mobXp: dungeonMob } : {}), ...(best.hubKey === '616' ? { note: '여명의 설원에서 하이잘 산으로 넘어와 동굴 입구에서 시작해 영원의 정상까지 이동하면서 퀘스트를 받고 수행합니다. 목록은 이동 순서입니다.' } : {}), hub: best.hubKey, cont: contOf(best.hubKey), name: HUBNAME(best.hubKey), startL, startPct: Math.round(100 * startInto / XPN[startL]), endL: L, endPct: L >= 60 ? 0 : Math.round(100 * into / XPN[L]), xp: best.xp,
    quests: best.list.map(({ q, g, at }) => ({ id: q.id, name: q.name, lvl: q.lvl, req: q.req, xp: g, est: q.xpEstimated, at, kind: q.kind, ...(q.tier >= 2 || q.alt ? { sub: true } : {}), ...(q.tier === 3 ? { slow: true } : {}), ...(q.eliteMark ? { elite: true } : {}), ...(q.dungeon ? { dungeon: true } : {}), ...(q.played !== undefined && PLAY ? { played: q.played } : {}), ...(TRIP_FROM[q.id] ? { giver: HUBNAME(TRIP_FROM[q.id]) } : {}), ...(q.hubKey !== best.hubKey ? { prep: HUBNAME(q.hubKey) } : {}), ...(q.drop !== undefined ? { drop: q.drop } : {}) })) });
  prev = best.hubKey;
}

// ---- 졸업 방식 계산
function runGraduation() {
  const median = h => { const a = C.filter(q => q.hubKey === h && !q.elite).map(q => q.lvl).sort((x, y) => x - y); return a[Math.floor(a.length / 2)] || 30; };
  const slots = !(DUNGEON_RUNS || DUNGEON_QUESTS) ? [] : (DUNGEON_QUESTS ? hubs.filter(h => h.startsWith('D:')).map(h => ({ hub: h, lvl: DUNGEON_SLOT[h.slice(2)] ?? median(h), dead: false }))
    : Object.entries(DUNGEON_SLOT).map(([name, lvl]) => ({ hub: 'D:' + name, lvl, dead: false }))).sort((x, y) => x.lvl - y.lvl);
  const grad = new Set(), leftStep = {}, doneStep = new Map();
  let active = hubs.includes('9') ? '9' : null, step = 0;       // 노스샤이어에서 시작
  const commit = v => { const idx = step++; for (const x of v.list) doneStep.set(x.q.id, idx); commitSegment(v, 1); };
  const nextSlot = () => { const s0 = slots.find(x => !x.dead); return s0 ? s0.lvl : 99; };
  const remaining = h => C.filter(q => q.hubKey === h && !q.elite && !done.has(q.id) && !blocked.has(q.id));
  // 다른 지역 퀘스트를 끝내야 열린 퀘스트가 생긴 졸업한 지역(다시 가야 하는 경우)
  const errandHub = () => {
    for (const h of grad) {
      if (h === '616') continue;
      const w = winOf(h); if (w && L > w[1] + WIN_LATE + 2) continue;           // 졸업한 지역(범위가 한참 지난)은 한두 개 때문에 다시 가지 않는다
      AHEAD_NOW = AHEAD_STAY;
      for (const q of available(h, L)) {
        const pre = [...(q.preGroup || []), ...(q.preSingle || []), ...(q.parent ? [q.parent] : [])].map(id => byId[DUPS.get(id) ?? id]).filter(Boolean);
        if (pre.some(p => p.hubKey !== h && doneStep.has(p.id) && doneStep.get(p.id) >= leftStep[h])) return h;
      }
    }
    return null;
  };
  // 기준 캐릭터(흑마법사)가 실제로 한 지역 순서: 퀘스트 완료 순서대로 같은 지역을 묶고(3개 미만 끼어들기는 무시), 그 지역을 시작한 레벨을 모은다
  const agenda = {};
  if (PLAY && MAIN >= 0) {
    const tl = [];
    for (const [id, pl] of Object.entries(PLAY.quests)) {
      const k = pl.chars.indexOf(MAIN); if (k < 0 || pl.order[k] === undefined || !pl.levels[k]) continue;
      const q = byId[id];
      tl.push({ o: pl.order[k], lv: pl.levels[k], g: q && !q.elite && !q.hubKey.startsWith('D:') ? parseInt(q.hubKey) : null });
    }
    tl.sort((x, y) => x.o - y.o);
    let runs = [];
    for (const e of tl) { if (e.g === null) continue; const last = runs[runs.length - 1]; if (last && last.g === e.g) last.n++; else runs.push({ g: e.g, n: 1, lo: e.lv }); }
    const merged = [];
    for (const r0 of runs.filter(r1 => r1.n >= 3)) { const last = merged[merged.length - 1]; if (last && last.g === r0.g) last.n += r0.n; else merged.push({ ...r0 }); }
    for (const r0 of merged) (agenda[r0.g] = agenda[r0.g] || []).push(r0.lo);
  }
  const pickNext = (stage = 0) => {      // 0: 지역 수행 레벨 안, 1: 다음 지역 퀘스트를 앞당김, 2: 범위를 조금 지난 지역의 남은 퀘스트
    AHEAD_NOW = AHEAD_STAY + (stage === 1 ? PULL_AHEAD : 0);
    const cand = [];
    for (const h of hubs) {
      if (h.startsWith('D:') || h === '616') continue;
      if (grad.has(h) && !REENTER) continue;
      if (h === '618' && L < 56) continue;                     // 하이잘 산 바로 앞에 간다
      const w = winOf(h);
      if (w && (L < w[0] - (stage === 0 ? WIN_EARLY : WIN_PULL) || L > w[1] + (stage === 2 ? WIN_SOFT : WIN_LATE))) continue;   // 그 지역을 하는 레벨이 아니다
      const av = available(h, L).filter(q => L - q.lvl <= STALE); if (!av.length) continue;       // 너무 낮아진 퀘스트(회색)는 안 한다
      const rem = remaining(h).map(q => q.lvl).sort((x, y) => x - y);
      // 순서: 흑마법사가 그 지역을 시작한 레벨(지금 레벨 -2 이후 중 가장 이른 것), 없으면 지역 수행 레벨 범위의 가운데
      const st = (agenda[parseInt(h)] || []).find(x => x >= L - 2);
      cand.push({ h, last: !!w && L >= w[1] - 1, n: av.length, lo: st !== undefined ? st : w ? (w[0] + w[1]) / 2 : rem[Math.floor(rem.length * 0.25)] + 6, d: geo.dist(prev, h) });
    }
    if (L >= 56) { const w = cand.find(c => c.h === '618'); if (w) return w.h; }
    for (const minReady of (stage > 0 ? [3] : [L < 12 ? 3 : MIN_PICK, ...(MIN_PICK_FALLBACK ? [MIN_PICK_FALLBACK] : [])])) {
      const ok = cand.filter(c => c.n >= minReady || (c.last && c.n >= 2));
      if (ok.length) { lastPickStage = stage; return ok.sort((x, y) => (x.lo + 0.35 * x.d) - (y.lo + 0.35 * y.d))[0].h; }
    }
    return stage < 2 ? pickNext(stage + 1) : null;               // 범위 안에 할 곳이 없으면 → 다음 지역 퀘스트를 앞당김 → 범위를 조금 지난 지역의 남은 퀘스트 → 사냥
  };
  let guard = 0;
  while (L < 60 && guard++ < 400) {
    maxTier = 1;
    // 던전은 사람들이 가는 레벨이 되면 간다
    const slot = slots.find(x => !x.dead && x.lvl <= L);
    if (slot && !DUNGEON_QUESTS) {
      // 던전 퀘스트는 빼고 던전을 한 번 돈 몹 경험치만 더한다
      slot.dead = true;
      const startL = L, startInto = into, mob = Math.round(DUNGEON_LV * XPN[L]);
      gain(mob);
      segments.push({ hub: slot.hub, cont: contOf(slot.hub), name: HUBNAME(slot.hub), mobXp: mob, note: '던전을 한 번 도는 구간입니다. 던전 퀘스트는 동선에 넣지 않았고(하면 덤), 던전을 돌며 몹에서 얻는 경험치만 계산했습니다.',
        startL, startPct: Math.round(100 * startInto / XPN[startL]), endL: L, endPct: L >= 60 ? 0 : Math.round(100 * into / XPN[L]), xp: 0, quests: [] });
      prev = slot.hub; active = active;
      continue;
    }
    if (slot) {
      slot.dead = true; AHEAD_NOW = 6;                     // 던전 퀘스트는 던전 몹 레벨이라 레벨 창을 넓게 본다
      const v = simulateVisit(slot.hub);
      if (v.list.some(x => x.q.hubKey === slot.hub)) { commit(v); }
      continue;
    }
    // 57레벨부터는 하이잘 산
    if (L >= 57 && available('616', L).length) { AHEAD_NOW = AHEAD_STAY; const v = simulateVisit('616'); if (v.list.length) { commit(v); grad.add('616'); leftStep['616'] = step; active = null; continue; } }
    const er = errandHub();
    AHEAD_NOW = AHEAD_STAY;
    lastPickStage = 0;
    const hub = er || (active && available(active, L).length ? active : pickNext());
    AHEAD_NOW = AHEAD_STAY + (!er && hub !== active && lastPickStage === 1 ? PULL_AHEAD : 0);
    if (!hub) {
      // 할 수 있는 퀘스트가 없다: 던전/사냥 구간으로 한 레벨 채운다
      const startL = L, startInto = into; const need = XPN[L] - into; gain(need);
      segments.push({ gap: true, name: '던전 / 사냥 구간', startL, startPct: Math.round(100 * startInto / XPN[startL]), endL: L, endPct: 0, xp: need, quests: [] });
      prev = null; active = null; continue;
    }
    const v = simulateVisit(hub, nextSlot());
    if (!v.list.length) { grad.add(hub); leftStep[hub] = step; if (active === hub) active = null; continue; }
    commit(v);
    AHEAD_NOW = AHEAD_STAY;
    if (!er && available(hub, L).length) active = hub;                       // 던전·하이잘 때문에 잠깐 끊겼다: 돌아와서 이어 간다
    else if (!er) { grad.add(hub); leftStep[hub] = step; active = null; }    // 더 할 수 없다: 졸업
  }
  AHEAD_NOW = LEVEL_AHEAD;
  if (process.env.DIAGREM) {      // 디버그: 못 한 퀘스트를 지역별로
    const m = {};
    for (const q of C) if (!q.elite && !done.has(q.id)) { const o = m[q.hubKey] = m[q.hubKey] || { n: 0, lv: [] }; o.n++; o.lv.push(q.lvl); }
    for (const [h, o] of Object.entries(m).sort((a, b) => b[1].n - a[1].n)) console.log('남음', HUBNAME(h), winOf(h) ? JSON.stringify(winOf(h)) : '', o.n, '레벨', Math.min(...o.lv) + '~' + Math.max(...o.lv));
  }
}
// ---- 재현: 흑마법사의 실제 순서
function runReplay() {
  AHEAD_NOW = 4; maxTier = 3;
  const at57 = 57, seen = new Set(), pre = [], timed = [];
  for (const [id, pl] of Object.entries(PLAY.quests)) {
    const k = pl.chars.indexOf(MAIN); if (k < 0) continue;
    const q = byId[DUPS.get(+id) ?? +id];
    if (!q || q.elite || seen.has(q.id) || ['9', '12', '616'].includes(q.hubKey)) continue;
    seen.add(q.id);
    if (pl.order[k] == null) pre.push(q); else if (pl.levels[k] < at57) timed.push({ q, o: pl.order[k], lv: pl.levels[k] });
  }
  const push = (hubKey, list, startL, endL, note) => {
    const quests = list.map(({ q, lv }) => ({ id: q.id, name: q.name, lvl: q.lvl, req: q.req, xp: xpFor(q, lv), est: q.xpEstimated, at: lv, kind: q.kind, ...(q.eliteMark ? { elite: true } : {}), ...(q.played !== undefined ? { played: q.played } : {}) }));
    segments.push({ ...(note ? { note } : {}), hub: hubKey, cont: contOf(hubKey), name: HUBNAME(hubKey), startL, startPct: 0, endL, endPct: 0, xp: quests.reduce((a, x) => a + x.xp, 0), quests });
  };
  // 1) 노스샤이어·엘윈 숲(1~10): 기록 캐릭터가 거치지 않아 퀘스트를 전부 넣는다
  for (const h of ['9', '12']) { const v = simulateVisit(h); if (v.list.length) commitSegment(v, 1); }
  // 2) 흑마가 기록(journey) 시작 전에 끝낸 퀘스트: 순서를 알 수 없어 지역별로 묶고 퀘스트 레벨이 낮은 지역부터
  const first = timed.length ? Math.min(...timed.map(x => x.lv)) : at57;
  const groups = {};
  for (const q of pre) if (q.lvl <= first + 3) (groups[q.hubKey] = groups[q.hubKey] || []).push(q);
  const mean = a => a.reduce((x, q) => x + q.lvl, 0) / a.length;
  let cur = Math.min(L, first);
  for (const [h, qs] of Object.entries(groups).sort((a, b) => mean(a[1]) - mean(b[1]))) {
    qs.sort((a, b) => a.lvl - b.lvl);
    L = cur; into = 0;
    const list = qs.map(q => { const lv = Math.min(L, first); gain(Math.round(xpFor(q, L) * (1 + killOf(q)))); return { q, lv }; });
    const end = Math.max(cur, Math.min(L, first)); push(h, list, cur, end); cur = end;
  }
  if (segments.length && timed.length) { segments[segments.length - 1].endL = first; cur = first; }   // 기록 시작 레벨까지 이어 준다
  // 3) 기록이 있는 구간: 실제 순서 그대로. 4개 미만의 끼어들기는 같은 지역의 가장 가까운 큰 방문에 합친다
  timed.sort((a, b) => a.o - b.o);
  let runs = [];
  for (const x of timed) { const last = runs[runs.length - 1]; if (last && last.h === x.q.hubKey) last.list.push(x); else runs.push({ h: x.q.hubKey, list: [x] }); }
  for (let i = 0; i < runs.length; i++) {
    const r0 = runs[i]; if (r0.list.length >= 4 || !r0.list.length) continue;
    let best = -1;
    for (let j = 0; j < runs.length; j++) if (j !== i && runs[j].h === r0.h && runs[j].list.length >= 4 && (best < 0 || Math.abs(j - i) < Math.abs(best - i))) best = j;
    if (best < 0) continue;
    runs[best].list = best > i ? r0.list.concat(runs[best].list) : runs[best].list.concat(r0.list);
    r0.list = [];
  }
  runs = runs.filter(r0 => r0.list.length);
  runs.forEach((r0, i) => {
    const start = Math.max(cur, r0.list[0].lv);
    const next = runs[i + 1] ? Math.max(start, runs[i + 1].list[0].lv) : at57;
    push(r0.h, r0.list, start, next); cur = next;
  });
  // 4) 57레벨부터 하이잘 산(정한 길 순서대로 전부)
  L = at57; into = 0;
  const v = simulateVisit('616'); if (v.list.length) commitSegment(v, 1);
  AHEAD_NOW = LEVEL_AHEAD; maxTier = 1;
}
if (REPLAY) runReplay(); else if (GRAD) runGraduation();
while (!REPLAY && !GRAD && L < 60) {
  let best = null, usedTier = 1;
  if (BEAMPLAN) {
    const e = BEAMPLAN.shift();
    if (e && e.hub) { maxTier = e.tier; best = simulateVisit(e.hub); usedTier = e.tier; }
    else best = null;
  } else
  // 4단계는 마지막 수단이다: 던전 퀘스트가 다 열리지 않았어도 들어간다
  for (const t of [1, 2, 3, 4]) { maxTier = t; best = chooseVisit(); if (best) { usedTier = t; break; } }
  if (!best) {
    maxTier = 1;
    // gap: no worthwhile solo questing -> dungeons / grinding for one level
    const startL = L, startInto = into; const need = XPN[L] - into;
    gain(need);
    segments.push({ gap: true, name: '던전 / 사냥 구간', startL, startPct: Math.round(100 * startInto / XPN[startL]), endL: L, endPct: 0, xp: need, quests: [] });
    prev = null; continue;
  }
  commitSegment(best, usedTier);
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
// 던전 추천: 몇 레벨에 어디로 가면 좋은지(동선에는 넣지 않는다)
const dungeons = [];
for (const [k, e] of Object.entries(extras)) {
  if (e.kind !== 'dungeon') continue;
  const host = geo.DUNGEON_HOST[k];
  // 입구 지역 이름: 거리 계산용 호스트(geo.js)와 별개로 화면에 보이는 이름. 그래프에 없는 던전은 알려진 위치를 직접 적었다.
  const AREA_NAME = { TIR: '티리스팔 숲', '33S': '가시덤불 골짜기', '와일링 동굴': '불모의 땅', '가시덩굴 우리': '불모의 땅', '가시덩굴 구릉': '불모의 땅' };
  const area = AREA_NAME[k] ?? (host === undefined ? null : AREA_NAME[host] ?? (ZN[host] || String(host)));
  dungeons.push({ name: k, level: DUNGEON_SLOT[k] ?? Math.round((e.min + e.max) / 2), area, n: e.n, xp: e.xp, min: e.min, max: e.max, recommended: DUNGEON_SLOT[k] !== undefined });
}
dungeons.sort((a, b) => a.level - b.level);
// Zone overview
const overview = {};
for (const q of C) if (!q.elite) { const k = HUBNAME(q.hubKey); const o = overview[k] = overview[k] || { n: 0, xp: 0, lv: [] }; o.n++; o.xp += q.baseXP; o.lv.push(q.lvl); }
for (const o of Object.values(overview)) { o.lv.sort((a, b) => a - b); o.p10 = o.lv[Math.floor(o.lv.length * 0.1)]; o.p90 = o.lv[Math.floor(o.lv.length * 0.9)]; o.min = o.lv[0]; o.max = o.lv[o.lv.length - 1]; delete o.lv; }

const kinds = {};
for (const s of segments) for (const q of s.quests) kinds[q.kind] = (kinds[q.kind] || 0) + 1;
const result = { generatedAt: new Date().toISOString(), played: PLAY ? { characters: PLAY.characters.length, main: MAIN >= 0 } : null, replay: REPLAY, scheduled: !!SETIDS, source: { questieDB: (fs.readFileSync(A + 'QuestieDB/QuestieDB_Forever.toc', 'utf8').match(/## Version: (.+)/) || [])[1] || null },
  race: 'human',
  params: { START_LEVEL, LEVEL_AHEAD, TRAVEL_K, KILL: KILL_ALL ?? KILL_BY_KIND.kill, KILL_TALK: KILL_ALL ?? KILL_BY_KIND.talk, KILL_OBJECT: KILL_ALL ?? KILL_BY_KIND.object, MIN_VISIT, DENS: +(process.env.DENS || 0.7), CLVL: +(process.env.CLVL || 6), ITEM_RATE, ITEM_RATE_LOW, OBJ_SPAWNS, DUNGEON_LV },
  travel: (() => { let steps = 0, moves = 0, pv = null; for (const sg of segments) { if (!sg.hub) continue; if (pv !== null && pv !== sg.hub) { steps += geo.dist(pv, sg.hub); moves++; } pv = sg.hub; } return { steps, moves }; })(),
  excludedZones: [...EXCLUDE_ZONE].map(id => ZN[id]),
  noDataZones: [...NODATA_ZONE].map(id => ZN[id]).filter(Boolean),
  dungeons,
  filtered, supplement, kinds,
  finalLevel: L, finalPct: L >= 60 ? 100 : Math.round(100 * into / XPN[L]), totalXP: total, segments, extras, overview,
  estimatedCount: C.filter(q => q.xpEstimated).length, candidateCount: C.length };
fs.writeFileSync(process.env.OUT || path.join(__dirname, '..', 'data', 'route.json'), JSON.stringify(result, null, 1));
console.log('final', L, result.finalPct + '%', 'segments', segments.length, 'cand', C.length, 'est', result.estimatedCount);
for (const s of segments) console.log(`${s.startL}(${s.startPct}%) -> ${s.endL}(${s.endPct}%)  ${s.name}  ${s.quests.length}q  ${s.xp}xp`);
console.log('quest XP total', segments.reduce((a,s)=>a+(s.gap?0:s.xp),0), 'gap XP', segments.reduce((a,s)=>a+(s.gap?s.xp:0),0));
console.log('드랍률 자료 없는 지역', [...NODATA_ZONE].map(id => ZN[id] || id).join(', '), '| 보충으로 내린', JSON.stringify(supplement));
if (SELECT) {
  const ids = segments.flatMap(sg => sg.quests.map(q => q.id));
  // 던전 퀘스트는 기록 캐릭터가 한 것이면(한 번에 끝낼 수 있는 것) 모두 집합에 넣는다. 가는 레벨은 배치 단계에서 정한다.
  const have = new Set(ids);
  if (DUNGEON_QUESTS) for (const q of C) if (q.dungeon && !have.has(q.id)) ids.push(q.id);
  fs.writeFileSync(SET_FILE, JSON.stringify({ note: '동선에 들어갈 퀘스트 집합(선정 단계 SELECT=1 의 결과). plan.js 는 이 집합을 고정하고 수행 순서·시점만 다시 짠다.', ids }));
  console.log('선정 단계: 퀘스트', ids.length, '개를', SET_FILE, '에 저장');
}
console.log('quest kinds', JSON.stringify(kinds), 'filtered', JSON.stringify(filtered), 'tier2+ 구간', tier2Segments, 'tier3 구간', tier3Segments, 'tier2 퀘스트', segments.reduce((n, s) => n + s.quests.filter(q => q.sub).length, 0), '/ gap', segments.filter(s => s.gap).length);

if (process.env.DEBUG) {
  const rem = C.filter(q => !done.has(q.id) && !blocked.has(q.id));
  const why = {}; const add=(k,q)=>{(why[k]=why[k]||[]).push(q)};
  for (const q of rem) {
    if (q.elite) add('elite:'+q.elite,q); else if (q.req > L) add('req',q); else if (q.lvl > L+LEVEL_AHEAD) add('lvl',q); else if (!prereqOK(q)) add('prereq',q); else add('other',q);
  }
  for (const [k,v] of Object.entries(why)) console.log(k, v.length, v.slice(0,6).map(q=>q.name+'('+q.lvl+','+HUBNAME(q.hubKey)+')').join(', '));
}

if (DIAGZ.size) {
  const dead = new Set();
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
  for (const z of DIAGZ) {
    const list = Object.entries(REC).filter(([, r]) => r.zone === z);
    const cnt = {};
    for (const [id, r] of list) {
      let st = r.st;
      if (st.startsWith('후보')) {
        const q = byId[id];
        st = done.has(+id) ? '동선에 사용' : dead.has(+id) ? '선행 퀘스트가 빠져 받을 수 없음' : '후보인데 못 씀(' + st + ')';
      }
      cnt[st] = (cnt[st] || 0) + 1;
    }
    console.log('== 지역', z, ZN[z], '전체', list.length);
    for (const [k, v] of Object.entries(cnt).sort((a, b) => b[1] - a[1])) console.log('  ', String(v).padStart(4), k);
    const lv = {}; for (const [, r] of list) lv[r.lvl] = (lv[r.lvl] || 0) + 1; console.log('   레벨 분포', JSON.stringify(lv));
  }
}
// 디버그: DIAGQ=3702,3701 처럼 퀘스트 ID 를 주면 최종 상태를 보여 준다
if (process.env.DIAGQ) for (const id of process.env.DIAGQ.split(',').map(Number)) {
  const q = byId[id];
  console.log('DIAGQ', id, q ? `${q.en} hub=${q.hubKey} tier=${q.tier} elite=${q.elite} dungeon=${q.dungeon} alt=${q.alt} done=${done.has(id)} neverDoable=${neverDoable(q)} prereqOK=${prereqOK(q)} PREP=${Object.entries(PREP).filter(([, v]) => v.has(id)).map(([k]) => k)}` : `없음 REMOVED=${REMOVED.has(id)} dup=${DUPS.get(id)}`);
}
