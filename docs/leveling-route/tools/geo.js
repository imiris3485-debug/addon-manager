// 지역(허브) 사이의 이동 거리를 센다. 거리 1 = 맞닿은 지역으로 걸어서 넘어가기.
// 그리핀(비행 경로)과 배는 기본으로 탄다: 같은 대륙에서 얼라이언스 비행 조련사가 있는 지역끼리는 FLIGHT_COST, 배는 BOAT 로 잇는다(기다림 포함).
// 비행 경로는 그 지역을 한 번 들러 발견해야 하는데, 동선이 그 지역을 지나가므로 처음부터 발견한 것으로 본다.
// 지역 옮긴 횟수와 거리의 가중치는 plan.js 의 TRAVELW·HOP.
// ※ 인접 관계와 던전 입구 지역은 클래식 지도를 보고 정리한 값이다. 틀린 곳이 있으면 EDGES / DUNGEON_HOST 만 고치면 된다.

// 지역 ID 는 plan.js 의 ZN 과 같다. 가시덤불 골짜기는 33N(북부)·33S(남부)로 나눠 쓴다.
const EDGES = [
  // 동부 왕국
  [9, 12, 1], [12, 40, 1], [12, 44, 1], [12, 10, 1], [40, 10, 1], [10, 44, 1],
  [10, '33S', 1], [10, '33N', 1], ['33S', '33N', 1],
  [10, 8, 2],                                  // 어둠숲 → (저승바람 고개) → 슬픔의 늪
  [44, 46, 1], [46, 51, 1], [51, 3, 1], [3, 38, 1], [38, 1537, 1], [38, 11, 1],
  [3, 8, 3],                                   // 황야의 땅 → 저주받은 땅 → 슬픔의 늪
  [11, 45, 1], [45, 267, 1], [45, 47, 1], [267, 36, 1], [267, 'TIR', 3], [36, 'TIR', 3],
  // 칼림도어
  [15, 400, 2], [400, 440, 1], [440, 490, 1], [440, 15, 3], [400, 357, 1], [357, 16651, 1], [357, 405, 1],
  [405, 406, 1], [406, 331, 1], [331, 361, 1], [331, 16, 1], [361, 618, 1], [618, 616, 1], [361, 616, 2],
  [148, 331, 1], [148, 1657, 3],
  // 대륙 사이: 배(기다림 포함)
  [12, 1657, 5], [11, 148, 5], [11, 15, 5], ['33S', 400, 6],
];
// 얼라이언스 비행 조련사가 있는 지역(같은 대륙 안에서는 서로 그리핀으로 갈 수 있다). 황야의 땅·슬픔의 늪·알터랙 등은 얼라이언스 조련사가 없다.
const FLIGHT_COST = 3;
const FLIGHT_EK = [12, 1537, 11, 10, 44, 40, '33S', 38, 51, 46, 47, 45, 267, 28, 139];
const FLIGHT_K = [148, 331, 406, 357, 15, 440, 490, 361, 618, 16, 405, 400, 1657];
for (const list of [FLIGHT_EK, FLIGHT_K]) for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) EDGES.push([list[i], list[j], FLIGHT_COST]);
// 던전 입구가 있는 지역. 던전 퀘스트의 시작·완료 NPC 가 가장 많은 지역을 기준으로 정했다.
const DUNGEON_HOST = {
  '영주의 전당': 1537, '놈리건': 1537, '죽음의 폐광': 40, '스톰윈드 지하감옥': 12, '붉은십자군 수도원': 'TIR', '울다만': 3, '검은바위 나락': 46,
  '가라앉은 사원': 8, '가라앉은 도시': '33S', '발굴 현장: 저습지': 11, '달라란': 267, '크롤도크 보루': 16591, '알카즈 감옥': 15,
  '마라우돈': 405, '줄파락': 440, '와일링 동굴': 15, '검은심연의 나락': 331, '검은바위 첨탑': 46, '혈투의 전장': 357,
  '스칼로맨스': 28, '스트라솔름': 139, '검은아귀 요새': 331,
};
// 16591(강물터)·16651(셴드랄라스)처럼 포에버 새 지역은 가까운 지역 옆에 붙인다
EDGES.push([16591, 38, 2], [16591, 11, 2], [16591, 267, 3]);

const nodes = new Set(['x']);
for (const [a, b] of EDGES) { nodes.add(String(a)); nodes.add(String(b)); }
const idx = [...nodes]; const N = idx.length; const pos = Object.fromEntries(idx.map((k, i) => [k, i]));
const D = Array.from({ length: N }, () => Array(N).fill(1e9));
for (let i = 0; i < N; i++) D[i][i] = 0;
for (const [a, b, c] of EDGES) { const i = pos[String(a)], j = pos[String(b)]; D[i][j] = Math.min(D[i][j], c); D[j][i] = Math.min(D[j][i], c); }
for (let k = 0; k < N; k++) for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) if (D[i][k] + D[k][j] < D[i][j]) D[i][j] = D[i][k] + D[k][j];

const UNKNOWN = 6;      // 그래프에 없는 지역끼리는 멀다고 본다
/** 허브 키('12', '33N', 'D:데드마인')를 (그래프 노드, 입구까지 추가 거리)로 바꾼다 */
function resolve(h) {
  h = String(h);
  if (h.startsWith('D:')) { const host = DUNGEON_HOST[h.slice(2)]; return host === undefined ? [null, 1] : [String(host), 1]; }
  return [h, 0];
}
function dist(a, b) {
  if (a === null || a === undefined || a === b) return 0;
  const [na, ea] = resolve(a), [nb, eb] = resolve(b);
  if (na === null || nb === null || pos[na] === undefined || pos[nb] === undefined) return UNKNOWN;
  // 같은 입구 지역의 던전끼리·던전과 그 지역 사이는 입구에서 입구로 걷는 정도
  const d = na === nb ? 0 : D[pos[na]][pos[nb]];
  return d + ea + eb;
}
module.exports = { dist, EDGES, DUNGEON_HOST };
