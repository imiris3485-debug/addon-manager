// 레벨링 동선: docs/leveling-route/data/route.json 의 구조와 화면에서 쓰는 계산.
// 데이터는 QuestieDB 에서 뽑은 정적 파일이다(생성 방법은 docs/leveling-route/README.md). 서버 API·DB 는 쓰지 않는다.

export interface RouteQuest {
  /** 게임 퀘스트 ID */
  id: number
  name: string
  lvl: number
  req: number
  /** 그 시점 레벨 기준으로 실제 받는 보상(회색 감소 반영) */
  xp: number
  /** true = 경험치 데이터가 없어 같은 레벨 퀘스트의 중간값으로 추정한 값 */
  est: boolean
  /** 이 퀘스트를 끝낼 때 예상 레벨 */
  at: number
  /** 퀘스트 성격: 처치 / 수집(몹 드랍) / 오브젝트 / 전달·대화 */
  kind?: QuestKind
  /** 수집 퀘스트의 퀘스트 아이템 최고 드랍률(%). 없으면 오브젝트에서 줍는 수집 등 */
  drop?: number
  /** 보충 퀘스트: 빠른 퀘스트만으로는 동선이 끊겨서 넣은 것(드랍률이 보통이거나 대안 지역의 퀘스트) */
  sub?: boolean
  /** 드랍률이 낮아 느릴 수 있는 퀘스트: 사냥으로 메우는 것보다 낫다고 보고 마지막에 넣은 것 */
  slow?: boolean
  /** 기록 캐릭터 중 이 퀘스트를 끝낸 수(0 이면 기록에는 없고 경험치가 모자라 채운 퀘스트) */
  played?: number
  /** 목표가 다른 지역에 있어서 그 지역에 갔을 때 하는 퀘스트의, 퀘스트를 받는 지역 이름 */
  giver?: string
  /** 던전 구간에서, 던전에 들어가기 전에 밖에서 끝내야 하는 선행 퀘스트의 지역 이름 */
  prep?: string
  /** 한 번만 들어가서 끝낼 수 있는 던전 퀘스트 */
  dungeon?: boolean
  /** 정예 퀘스트(현상 수배 등): 혼자 하기 어려울 수 있다 */
  elite?: boolean
}

export type QuestKind = 'kill' | 'item' | 'object' | 'talk'

export interface RouteSegment {
  hub?: string
  /** 대륙: E 동부 왕국, K 칼림도어. 던전/사냥 구간(gap)에는 없다. */
  cont?: 'E' | 'K'
  name: string
  /** 구간 안내(하이잘 산 입성 순서 등) */
  note?: string
  gap?: boolean
  startL: number
  startPct: number
  endL: number
  endPct: number
  xp: number
  quests: RouteQuest[]
}

export interface ExtraQuest {
  id: number
  name: string
  lvl: number
  xp: number
  est: boolean
}

/** 던전 추천: 몇 레벨에 어디로 가면 좋은지(동선에는 넣지 않는다) */
export interface RouteDungeon {
  name: string
  /** 추천 레벨. recommended 가 false 면 그 던전 퀘스트 레벨의 중간값으로 정한 추정 */
  level: number
  recommended: boolean
  /** 던전 입구가 있는 지역 */
  area: string | null
  n: number
  xp: number
  min: number
  max: number
}

/** 동선에서 뺀 퀘스트 묶음. 키는 던전 이름 또는 "지역 이름 (정예)". */
export interface RouteExtra {
  kind: 'dungeon' | 'zone'
  n: number
  xp: number
  min: number
  max: number
  quests: ExtraQuest[]
}

export interface RouteOverview {
  n: number
  xp: number
  p10: number
  p90: number
  min: number
  max: number
}

export interface RouteData {
  generatedAt: string
  /** 계산 기준 종족 */
  race?: string
  /** 내 캐릭터 기록을 기준으로 만들었으면 기록한 캐릭터 수 */
  played?: { characters: number; main?: boolean } | null
  /** true = 퀘스트 집합을 고정하고 수행 시점만 적정 레벨에 맞춰 다시 짠 결과 */
  scheduled?: boolean
  /** true = 기준 캐릭터가 실제로 한 지역 순서를 그대로 옮긴 동선 */
  replay?: boolean
  /** 던전 추천 표(동선에는 넣지 않음) */
  dungeons?: RouteDungeon[]
  /** 지역 이동: steps 걸은 지역 경계 수, moves 지역 옮긴 횟수(걸어서) */
  travel?: { steps: number; moves: number }
  /** 처음부터 뺀 지역 이름 */
  excludedZones?: string[]
  /** 거른 퀘스트 수: 비선호 지역(지역 이름별)과 이유별 개수 */
  filtered?: { zone: Record<string, number>; escort: number }
  /** 드랍률 자료가 없는 지역 이름(거르지 않고 전부 사용) */
  noDataZones?: string[]
  source: { questieDB: string }
  params: Record<string, number>
  finalLevel: number
  finalPct: number
  totalXP: number
  candidateCount: number
  estimatedCount: number
  segments: RouteSegment[]
  extras: Record<string, RouteExtra>
  overview: Record<string, RouteOverview>
}

/** 막대·칩 색을 정하는 구분: 동부 왕국(E), 칼림도어(K), 던전/사냥(G) */
export type SegmentKind = 'E' | 'K' | 'G'

export const segmentKind = (s: RouteSegment): SegmentKind => (s.gap ? 'G' : s.cont ?? 'E')

export const CONTINENT_LABEL: Record<SegmentKind, string> = { E: '동부 왕국', K: '칼림도어', G: '던전/사냥' }

/** 레벨 표시는 `레벨.진행률` (36 레벨 70% → 36.7). 60 이상은 그냥 60. */
export function levelLabel(level: number, pct: number): string {
  if (level >= 60) return '60'
  return (level + Math.min(pct, 99) / 100).toFixed(1)
}

/** 구간의 범위 표시: `34.0 → 34.4` */
export function rangeLabel(s: RouteSegment): string {
  return `${levelLabel(s.startL, s.startPct)} → ${levelLabel(s.endL, s.endPct)}`
}

/** 레벨 축(start~end) 위의 위치(0~1) */
export function axisPosition(level: number, pct: number, start: number, end: number): number {
  return (level + pct / 100 - start) / (end - start)
}

/** 퀘스트 링크. 숫자 ID 로만 만든다(데이터가 이상해도 다른 주소로 가지 않게). */
export function wowheadUrl(id: number): string | null {
  return Number.isSafeInteger(id) && id > 0 ? `https://www.wowhead.com/forever/ko/quest=${id}` : null
}

/**
 * 던전/사냥 구간에서 추천할 던전: 그 레벨에 맞는(min ≤ 레벨+1, 레벨 ≤ max) 던전 중 퀘스트 보상 합계가 큰 순서로 몇 개.
 */
export function dungeonsFor(extras: Record<string, RouteExtra>, level: number, limit = 5): (RouteExtra & { name: string })[] {
  return Object.entries(extras)
    .filter(([, e]) => e.kind === 'dungeon' && e.min <= level + 1 && e.max >= level && e.xp > 0)
    .map(([name, e]) => ({ name, ...e }))
    .sort((a, b) => b.xp - a.xp)
    .slice(0, limit)
}

/** 지역의 정예 퀘스트 수(extras 의 "지역 이름 (정예)" 묶음) */
export function eliteCount(extras: Record<string, RouteExtra>, zone: string): number {
  return extras[`${zone} (정예)`]?.n ?? 0
}

// ---------------------------------------------------------------------------------------------
// "완료" 표시: 퀘스트 ID 를 이 브라우저(앱)에만 저장한다. 저장소를 쓸 수 없어도(프라이빗 창 등) 화면은 정상이다.

const DONE_KEY = 'addon-manager:leveling-done'

export function loadDone(): Set<number> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(DONE_KEY) ?? '[]')
    return new Set(Array.isArray(parsed) ? parsed.filter((n): n is number => Number.isSafeInteger(n)) : [])
  } catch {
    return new Set()
  }
}

export function saveDone(done: Set<number>) {
  try {
    localStorage.setItem(DONE_KEY, JSON.stringify([...done]))
  } catch {
    /* 저장하지 못해도 화면에서는 계속 쓸 수 있다 */
  }
}
