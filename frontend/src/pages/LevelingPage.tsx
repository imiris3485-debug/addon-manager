import { useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  axisPosition, CONTINENT_LABEL, dungeonsFor, eliteCount, loadDone, rangeLabel, saveDone, segmentKind, wowheadUrl,
  type QuestKind, type RouteData, type RouteQuest, type RouteSegment, type SegmentKind,
} from '../lib/leveling'

const fmt = (n: number) => n.toLocaleString('ko-KR')

/** 대륙·구간 종류별 색(칩). 던전/사냥 구간은 보라색. */
const CHIP: Record<SegmentKind, string> = {
  E: 'bg-sky-500/15 text-sky-300',
  K: 'bg-amber-500/15 text-amber-300',
  G: 'bg-purple-500/20 text-purple-300',
}
/** 레벨 막대의 조각 색. 던전/사냥 구간은 빗금. */
const BAR: Record<SegmentKind, string> = {
  E: '#4a86c8',
  K: '#c8863a',
  G: 'repeating-linear-gradient(135deg, #8a5cc0 0 6px, #3a2a4d 6px 10px)',
}

const WOWHEAD = 'text-slate-100 underline decoration-slate-600 underline-offset-4 hover:decoration-indigo-300'

function WowheadLink({ id, name }: { id: number; name: string }) {
  const url = wowheadUrl(id)
  return url ? <a className={WOWHEAD} href={url} target="_blank" rel="noopener noreferrer">{name}</a> : <span>{name}</span>
}

/**
 * 레벨링 동선: 얼라이언스 34→60 레벨업 동선. 데이터는 QuestieDB 에서 미리 계산해 둔 정적 파일(route.json)이며
 * 서버 API 를 쓰지 않는다. 로그인한 사용자가 웹과 앱에서 모두 볼 수 있고, 퀘스트 "완료" 표시는 이 PC 의 브라우저(앱)에만 저장한다.
 */
export default function LevelingPage() {
  // 데이터(약 150KB)는 이 화면을 열 때만 내려받도록 따로 불러온다
  const { data: route, isLoading, error } = useQuery({
    queryKey: ['leveling-route'],
    queryFn: async () => (await import('../data/leveling-route.json')).default as unknown as RouteData,
    staleTime: Infinity,
  })
  const [done, setDone] = useState<Set<number>>(() => loadDone())
  const detailRefs = useRef<(HTMLDetailsElement | null)[]>([])

  const toggleDone = (id: number) => {
    setDone((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      saveDone(next)
      return next
    })
  }

  /** 막대 조각을 누르면 목록의 그 구간을 열고 이동한다 */
  const jumpTo = (index: number) => {
    const el = detailRefs.current[index]
    if (!el) return
    el.open = true
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' })
  }

  if (isLoading) return <p className="text-slate-400">불러오는 중...</p>
  if (error || !route) return <p className="text-sm text-rose-400">레벨링 동선 데이터를 불러오지 못했습니다. 새로고침해 보세요.</p>

  const startLevel = route.params.START_LEVEL ?? 34
  const endLevel = Math.max(route.finalLevel, startLevel + 1)
  const routeSegments = route.segments.filter((s) => !s.gap)
  const questIds = new Set(routeSegments.flatMap((s) => s.quests.map((q) => q.id)))
  const doneCount = [...questIds].filter((id) => done.has(id)).length
  const rewardXp = routeSegments.reduce((n, s) => n + s.xp, 0)
  const gapXp = route.segments.filter((s) => s.gap).reduce((n, s) => n + s.xp, 0)
  const gapPct = route.totalXP > 0 ? Math.round((gapXp / route.totalXP) * 100) : 0
  const dgInfo = Object.fromEntries((route.dungeons ?? []).map((d) => [d.name, d]))
  const dungeons = Object.entries(route.extras)
    .filter(([, e]) => e.kind === 'dungeon' && e.max >= startLevel - 1)
    .sort(([an, a], [bn, b]) => (dgInfo[an]?.level ?? a.min) - (dgInfo[bn]?.level ?? b.min) || an.localeCompare(bn))
  const zones = Object.entries(route.overview)
    .filter(([, o]) => o.n >= 4)
    .sort(([an, a], [bn, b]) => a.p10 - b.p10 || an.localeCompare(bn))

  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <header className="space-y-1">
        <h1 className="text-3xl font-bold text-indigo-300">레벨링 동선</h1>
        <p className="text-sm text-slate-400">와우 포에버 얼라이언스 {route.race === 'human' ? '인간' : ''} {startLevel} → {route.finalLevel} 레벨. 빠르게 끝나는 퀘스트 위주로 골랐고, 위에서 아래로 진행하세요.</p>
      </header>

      {/* 요약 */}
      <section className="card space-y-3" aria-label="요약">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-4">
          <Stat label="레벨" value={`${startLevel} → ${route.finalLevel}`} />
          <Stat label="구간" value={`지역 ${routeSegments.length}개 + 던전/사냥 ${route.segments.length - routeSegments.length}개`} />
          {route.travel && <Stat label="지역 이동" value={`${route.travel.moves}번`} />}
          <Stat label="동선의 퀘스트" value={`${fmt(questIds.size)}개`} />
          <Stat label="퀘스트 보상 합계" value={`${fmt(rewardXp)} XP`} />
        </dl>
        <div>
          <div className="mb-1 flex justify-between text-xs text-slate-400">
            <span>내 진행 상황(체크한 퀘스트)</span>
            <span>{doneCount} / {questIds.size}</span>
          </div>
          <div className="h-2 overflow-hidden rounded bg-slate-800" role="progressbar" aria-valuemin={0} aria-valuemax={questIds.size} aria-valuenow={doneCount} aria-label="체크한 퀘스트">
            <div className="h-full bg-indigo-400" style={{ width: `${questIds.size ? (doneCount / questIds.size) * 100 : 0}%` }} />
          </div>
        </div>
        <ul className="space-y-0.5 text-xs text-slate-400">
          {route.played && !route.replay && <li>기준: 내 캐릭터 {route.played.characters}개가 실제로 끝낸 퀘스트의 기록(Questie)입니다. 1~10레벨은 노스샤이어와 엘윈 숲 퀘스트로 채웠고, 57레벨부터는 하이잘 산입니다.</li>}
          <li>데이터: QuestieDB v{route.source.questieDB} · {new Date(route.generatedAt).toLocaleDateString('ko-KR')} 생성 · 후보 퀘스트 {fmt(route.candidateCount)}개</li>
          <li>가정: 퀘스트를 하며 잡는 몹 경험치는 처치·수집 퀘스트 보상의 {Math.round((route.params.KILL ?? 0.8) * 100)}%, 전달 퀘스트는 {Math.round((route.params.KILL_TALK ?? 0.15) * 100)}%, 내 레벨 +{route.params.LEVEL_AHEAD ?? 2}레벨 퀘스트까지 혼자 진행</li>
          {route.excludedZones && route.excludedZones.length > 0 && <li>뺀 지역: {route.excludedZones.join(', ')} (사람들이 잘 하지 않는 곳)</li>}
          {route.noDataZones && route.noDataZones.length > 0 && <li>{route.noDataZones.join(', ')}: 드랍률 자료가 없는 새 지역이라 퀘스트를 거르지 않고 이어지는 순서대로 모두 넣었습니다.</li>}
          {gapPct > 0 && <li>퀘스트로 채워지지 않아 던전·사냥으로 메워야 하는 경험치가 전체의 약 {gapPct}%입니다. 보라색 구간을 보세요.</li>}
        </ul>
      </section>

      {/* 레벨 막대 */}
      <section className="space-y-2" aria-label="레벨 구간 막대">
        <h2 className="text-xl font-bold text-slate-100">한눈에 보기</h2>
        <div className="flex h-9 overflow-hidden rounded border border-slate-700 bg-slate-800">
          {route.segments.map((s, i) => {
            const kind = segmentKind(s)
            const width = Math.max(0, axisPosition(s.endL, s.endPct, startLevel, endLevel) - axisPosition(s.startL, s.startPct, startLevel, endLevel)) * 100
            return (
              <button
                key={i}
                type="button"
                className="h-full min-w-[3px] border-r border-slate-950 transition hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-indigo-300"
                style={{ width: `${width}%`, background: BAR[kind] }}
                title={`${s.name} ${rangeLabel(s)}`}
                aria-label={`${s.name} ${rangeLabel(s)} 구간으로 이동`}
                onClick={() => jumpTo(i)}
              />
            )
          })}
        </div>
        <div className="relative h-4 text-[11px] text-slate-400" aria-hidden="true">
          {tickLevels(startLevel, endLevel).map((l) => (
            <b key={l} className="absolute -translate-x-1/2 font-normal tabular-nums" style={{ left: `${axisPosition(l, 0, startLevel, endLevel) * 100}%` }}>{l}</b>
          ))}
        </div>
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-400">
          {(['E', 'K', 'G'] as const).map((k) => (
            <li key={k} className="flex items-center gap-1.5">
              <i className="inline-block h-3 w-3 rounded-sm" style={{ background: BAR[k] }} aria-hidden="true" />
              {k === 'G' ? '퀘스트 부족 → 던전/사냥' : CONTINENT_LABEL[k]}
            </li>
          ))}
        </ul>
      </section>

      {/* 구간 목록 */}
      <section className="space-y-2">
        <h2 className="text-xl font-bold text-slate-100">동선</h2>
        <p className="text-sm text-slate-400">
          줄을 누르면 그 구간에서 할 퀘스트가 레벨 순으로 펼쳐집니다. 레벨 표시는 "레벨.진행률"(36.7 = 36레벨 70%)입니다.
          같은 지역이 여러 번 나오는 것은 높은 레벨 퀘스트가 처음에는 빨간색이라 나중에 다시 가기 때문입니다.
        </p>
        <div className="divide-y divide-slate-800 border-y border-slate-800">
          {route.segments.map((s, i) => (
            <SegmentRow
              key={i}
              segment={s}
              done={done}
              onToggle={toggleDone}
              route={route}
              detailRef={(el) => { detailRefs.current[i] = el }}
            />
          ))}
        </div>
      </section>

      {/* 던전 퀘스트 */}
      <section className="space-y-2">
        <h2 className="text-xl font-bold text-slate-100">던전 추천</h2>
        <p className="text-sm text-slate-400">던전은 동선에 넣지 않았습니다(던전을 가지 않는다고 보고 동선을 짰고, 던전을 돌며 얻는 몹·퀘스트 경험치는 계산하지 않았습니다). 아래는 몇 레벨에 어디로 가면 좋은지 추천이고, 그 레벨에 맞춰 가면 동선보다 레벨이 더 빨리 오릅니다. 던전에 가면 이 퀘스트들을 같이 받아 가세요. 경험치는 퀘스트 보상 기준(처치 경험치 제외)입니다.</p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[28rem] border-collapse text-sm">
            <thead>
              <tr className="text-left text-xs text-slate-400">
                <th className="px-2 py-1.5 text-right font-medium">추천 레벨</th>
                <th className="px-2 py-1.5 font-medium">던전</th>
                <th className="px-2 py-1.5 font-medium">입구 지역</th>
                <th className="px-2 py-1.5 font-medium">퀘스트 레벨</th>
                <th className="px-2 py-1.5 text-right font-medium">퀘스트</th>
                <th className="px-2 py-1.5 text-right font-medium">보상 합계</th>
              </tr>
            </thead>
            <tbody>
              {dungeons.map(([name, d]) => (
                <tr key={name} className="border-t border-slate-800 align-top">
                  <td className="px-2 py-1.5 text-right tabular-nums" title={dgInfo[name]?.recommended ? '' : '정해진 추천 레벨이 없어 퀘스트 레벨 중간값으로 잡았습니다'}>{dgInfo[name] ? `${dgInfo[name].level}${dgInfo[name].recommended ? '' : '~'}` : '-'}</td>
                  <td className="px-2 py-1.5">
                    <details>
                      <summary className="cursor-pointer text-slate-100">{name}</summary>
                      <ul className="space-y-0.5 pt-1.5 text-[13px] text-slate-400">
                        {d.quests.map((q) => (
                          <li key={q.id}><WowheadLink id={q.id} name={q.name} /> <span className="tabular-nums">({q.lvl})</span></li>
                        ))}
                      </ul>
                    </details>
                  </td>
                  <td className="px-2 py-1.5 text-slate-300">{dgInfo[name]?.area ?? '-'}</td>
                  <td className="px-2 py-1.5 tabular-nums">{d.min}-{d.max}</td>
                  <td className="px-2 py-1.5 text-right tabular-nums">{d.n}</td>
                  <td className="px-2 py-1.5 text-right tabular-nums">{fmt(d.xp)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* 지역 현황 */}
      <section className="space-y-2">
        <h2 className="text-xl font-bold text-slate-100">지역별 퀘스트 현황</h2>
        <p className="text-sm text-slate-400">
          얼라이언스가 혼자 할 수 있는 퀘스트만 셌습니다(던전·직업·전문기술·반복 제외). 레벨대는 퀘스트 레벨의 하위 10%~상위 10%이고, 정예 퀘는 그중 정예 표시가 붙은 개수입니다.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[28rem] border-collapse text-sm">
            <thead>
              <tr className="text-left text-xs text-slate-400">
                <th className="px-2 py-1.5 font-medium">지역</th>
                <th className="px-2 py-1.5 font-medium">퀘스트 레벨대</th>
                <th className="px-2 py-1.5 text-right font-medium">퀘스트</th>
                <th className="px-2 py-1.5 text-right font-medium">보상 합계 XP</th>
                <th className="px-2 py-1.5 text-right font-medium">정예 퀘</th>
              </tr>
            </thead>
            <tbody>
              {zones.map(([name, o]) => (
                <tr key={name} className="border-t border-slate-800">
                  <td className="px-2 py-1.5">{name}</td>
                  <td className="px-2 py-1.5 tabular-nums">{o.p10}~{o.p90}</td>
                  <td className="px-2 py-1.5 text-right tabular-nums">{o.n}</td>
                  <td className="px-2 py-1.5 text-right tabular-nums">{fmt(o.xp)}</td>
                  <td className="px-2 py-1.5 text-right tabular-nums">{eliteCount(route.extras, name) || '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* 계산 방법·한계·출처 */}
      <section className="space-y-2">
        <h2 className="text-xl font-bold text-slate-100">계산 방법과 한계</h2>
        <ul className="list-disc space-y-1.5 pl-5 text-sm text-slate-400">
          <li>PC 에 설치된 포에버용 QuestieDB 에서 퀘스트 레벨·최소 레벨·진영·종족·선행 퀘스트·NPC 위치를 읽었습니다. 경험치는 QuestieTrace 가 실제 플레이에서 모은 값을 우선 쓰고, 없으면 클래식 값, 그것도 없으면 같은 레벨 퀘스트의 중간값으로 추정했습니다(추정 {fmt(route.estimatedCount)}개, 표에 "추정"으로 표시).</li>
          {route.scheduled && <li><b className="text-slate-300">지역 수행 레벨</b>: 게임 지도에 표시된 지역별 수행 레벨(예: 그늘숲 18-30, 저습지 20-30) 안에서만 그 지역을 합니다. 순서는 내 흑마법사가 실제로 지역을 시작한 레벨을 따르고, 지역에 들어가면 더 할 수 없을 때까지 합니다(내 레벨 +4 퀘스트까지, 정예 퀘스트는 그 지역을 마무리할 때). 그리핀·배로 이동하니 재방문은 막지 않고, 던전으로 레벨이 올라 회색이 된 퀘스트도 목록에 넣었습니다(할지는 선택). 목표가 다른 지역에 있는 퀘스트("받는 곳" 표시)는 그 지역에 갔을 때 합니다. 던전은 동선에 넣지 않았고, 아래 "던전 추천" 표에 레벨만 적었습니다. 그리핀과 배는 타는 것으로 봤습니다.</li>}
          {route.played && !route.replay && <li><b className="text-slate-300">내 기록 기준</b>: 내 캐릭터 {route.played.characters}개가 실제로 한 퀘스트 중에서 인간이 받을 수 있는 것만 후보로 썼습니다. 57레벨까지는 두 번째로 키운 캐릭터의 기록을 기준으로 했습니다(먼저 키운 캐릭터는 동선이 어수선해서). 그 캐릭터가 한 퀘스트를 우선하고, 다른 캐릭터만 한 퀘스트는 그다음 순서이며, 그 캐릭터가 거치지 않은 낮은 레벨은 다른 캐릭터의 기록으로 이었습니다. 방문하는 지역과 레벨대도 같은 기준으로 기록에서 읽었습니다. 기록에 없는 퀘스트는 기록만으로 경험치가 모자랄 때만 "채움" 표시를 달고 넣었습니다. 기록은 PC 에서 한 번 읽어 퀘스트 번호별 개수만 남겼고, 캐릭터 이름 등은 이 화면에 없습니다.</li>}
          {route.played && <li><b className="text-slate-300">하이잘 산(57레벨~)</b>: 여명의 설원에서 넘어가 동굴 입구에서 시작해 영원의 정상까지 이동하며 퀘스트를 받고 수행하는 순서입니다. 순서는 내 캐릭터가 실제로 이동한 순서를 따랐고, 기록에 없는 퀘스트는 가장 가까운 퀘스트 자리에, 영원의 정상 근처는 맨 마지막에 넣었습니다.</li>}
          {route.replay && <li><b className="text-slate-300">내 흑마법사가 한 순서 그대로</b>: 16레벨부터 56레벨까지는 내 흑마법사가 실제로 퀘스트를 끝낸 순서와 지역, 그때 레벨을 그대로 옮겼습니다(1~3개짜리 끼어들기는 같은 지역의 큰 방문에 합침). 1~10레벨은 노스샤이어·엘윈 숲 전체, 기록 시작 전에 끝낸 퀘스트는 지역별로 묶었고, 57레벨부터는 하이잘 산을 이동 순서대로 전부 넣었습니다. 던전·직업·전문기술 퀘스트는 뺐습니다. 받을 XP 는 그때 레벨 기준입니다.</li>}
          <li><b className="text-slate-300">인간 기준</b>으로 노스샤이어 계곡 1레벨에서 시작합니다. 인간이 받을 수 있는 퀘스트만 넣었고, 다른 종족의 시작 지역(던 모로, 텔드랏실 등)은 뺐습니다.</li>
          {!route.replay && <li><b className="text-slate-300">빠른 퀘스트부터 씁니다.</b> 처치·전달 퀘스트와 드랍률이 높은 수집 퀘스트({route.params.ITEM_RATE ?? 35}% 이상)를 먼저 넣고, 그것만으로 동선이 끊길 때만 아래 순서로 보충합니다. 호위 퀘스트는 뺐습니다. 던전 퀘스트는 동선에 넣지 않았습니다(던전을 돌며 덤으로 얻는 경험치).</li>}
          <li><b className="text-slate-300">정예</b> 표시가 붙은 퀘스트는 필드의 정예 퀘스트입니다(현상 수배처럼 혼자 할 수 있는 것도 있고, 파티가 필요한 것도 있습니다). 모두 넣었으니 어려우면 건너뛰세요.</li>
          {!route.replay && <li><b className="text-slate-300">보충</b> 표시가 붙은 퀘스트는 빠른 퀘스트만으로는 동선이 끊길 때만 넣은 것입니다(드랍률 {route.params.ITEM_RATE_LOW ?? 20}~{route.params.ITEM_RATE ?? 35}%, 지도에 적은 오브젝트, 돌발톱 산맥·아즈샤라 같은 대안 지역). 건너뛰어도 됩니다. <b className="text-slate-300">느림</b> 표시는 드랍률이 낮거나 정예 몹만 떨어뜨리는 수집 퀘스트인데, 던전·사냥으로 경험치를 메우는 것보다 낫다고 보고 마지막에 넣었습니다.</li>}
          <li><b className="text-slate-300">뺀 지역</b>: 실리더스와 저주받은 땅 등. 와우 포에버 레벨링 가이드(games.gg, ExpCarry, SCUF, Warcraft Tavern)를 비교했을 때 주 동선에서 빠지거나, 버프 퀘스트·그룹 퀘스트 때만 들르는 곳이었습니다. 어느 가이드도 "가지 말라"고 직접 쓰지는 않아서 이 판단은 비교한 결과입니다. 지역마다 가이드가 권장하는 레벨 구간 안에서만 방문합니다.</li>
          <li>회색 퀘스트는 포에버 규칙으로 계산했습니다. 내 레벨보다 6 낮으면 80%, 7 낮으면 60%, 8 이상 낮으면 50%입니다. 레벨업에 필요한 경험치는 클래식 표를 썼습니다.</li>
          <li>처치 경험치는 가정입니다. 몹을 많이 잡는 처치·수집 퀘스트는 보상의 {Math.round((route.params.KILL ?? 0.8) * 100)}%, 전달 퀘스트는 {Math.round((route.params.KILL_TALK ?? 0.15) * 100)}%로 봤습니다. 직업·사냥 습관에 따라 달라서, 몹을 더 많이 잡는 편이면 던전/사냥 구간이 줄어듭니다.</li>
          <li>퀘스트로 채울 수 없는 경험치만 보라색 던전/사냥 구간으로 둡니다(있다면). 이동 거리는 지역 단위로만 반영했고 지역 안 동선·비행 경로·배 시간은 반영하지 않았습니다.</li>
        </ul>
        <p className="border-t border-slate-800 pt-3 text-xs text-slate-500">
          출처: 이 화면의 퀘스트 데이터는 <a className="underline hover:text-slate-300" href="https://github.com/Questie/Questie" target="_blank" rel="noopener noreferrer">Questie / QuestieDB</a>(GPL-3.0)에서 뽑아 계산한 것입니다.
        </p>
      </section>
    </div>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-slate-400">{label}</dt>
      <dd className="font-medium tabular-nums text-slate-100">{value}</dd>
    </div>
  )
}

/** 축의 눈금: 시작 레벨, 10 단위, 끝 레벨 */
function tickLevels(start: number, end: number): number[] {
  const out = [start]
  for (let l = Math.ceil((start + 1) / 10) * 10; l < end; l += 10) out.push(l)
  out.push(end)
  return out
}

/** 퀘스트 성격 표시: 처치 퀘스트가 중심이고, 수집은 드랍률을 함께 보여 준다 */
const KIND_LABEL: Record<QuestKind, { label: string; cls: string }> = {
  kill: { label: '처치', cls: 'bg-rose-500/15 text-rose-300' },
  item: { label: '수집', cls: 'bg-amber-500/15 text-amber-300' },
  object: { label: '사용', cls: 'bg-teal-500/15 text-teal-300' },
  talk: { label: '전달', cls: 'bg-slate-500/25 text-slate-300' },
}

function KindTag({ quest }: { quest: RouteQuest }) {
  const k = quest.kind ? KIND_LABEL[quest.kind] : null
  if (!k) return null
  return (
    <>
      <span className={`mr-1.5 rounded px-1.5 py-px text-[11px] ${k.cls}`}>
        {k.label}{quest.kind === 'item' && quest.drop !== undefined ? ` ${quest.drop}%` : ''}
      </span>
      {quest.played === 0 && (
        <span className="mr-1.5 rounded border border-slate-600 px-1 py-px text-[11px] text-slate-400" title="내 캐릭터 기록에는 없는 퀘스트입니다. 기록한 퀘스트만으로는 경험치가 모자라서 채워 넣었습니다.">채움</span>
      )}
      {quest.giver && (
        <span className="mr-1.5 rounded border border-violet-700 px-1 py-px text-[11px] text-violet-300" title={`퀘스트는 ${quest.giver}에서 받지만 목표가 이 지역에 있어서 여기서 합니다.`}>받는 곳 · {quest.giver}</span>
      )}
      {quest.prep && (
        <span className="mr-1.5 rounded border border-sky-700 px-1 py-px text-[11px] text-sky-300" title={`던전에 들어가기 전에 먼저 끝내는 선행 퀘스트입니다(${quest.prep}).`}>준비 · {quest.prep}</span>
      )}
      {quest.elite && (
        <span className="mr-1.5 rounded bg-rose-500/15 px-1.5 py-px text-[11px] text-rose-300" title="필드 정예 퀘스트입니다(현상 수배 등). 혼자 어려우면 건너뛰어도 됩니다.">정예</span>
      )}
      {quest.slow && (
        <span className="mr-1.5 rounded border border-amber-700 px-1 py-px text-[11px] text-amber-400" title="드랍률이 낮거나 정예 몹만 떨어뜨리는 수집 퀘스트입니다. 사냥으로 메우는 것보다 낫다고 보고 마지막에 넣었습니다.">느림</span>
      )}
      {quest.sub && !quest.slow && (
        <span className="mr-1.5 rounded border border-slate-600 px-1 py-px text-[11px] text-slate-400" title="빠른 퀘스트만으로는 동선이 끊겨서 넣은 보충 퀘스트입니다(드랍률이 보통이거나 대안 지역의 퀘스트). 건너뛰어도 됩니다.">보충</span>
      )}
    </>
  )
}

function SegmentRow({ segment: s, done, onToggle, route, detailRef }: {
  segment: RouteSegment
  done: Set<number>
  onToggle: (id: number) => void
  route: RouteData
  detailRef: (el: HTMLDetailsElement | null) => void
}) {
  const kind = segmentKind(s)
  const doneHere = s.quests.filter((q) => done.has(q.id)).length

  return (
    <details ref={detailRef} className={`group scroll-mt-4 ${s.gap ? 'bg-purple-500/10' : ''}`}>
      <summary className="flex cursor-pointer list-none flex-wrap items-baseline gap-x-3 gap-y-1 px-1 py-2.5 hover:bg-slate-800/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-300 [&::-webkit-details-marker]:hidden">
        <span className="w-full shrink-0 text-[13px] tabular-nums text-slate-400 sm:w-28">{rangeLabel(s)}</span>
        <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 gap-y-1 font-bold text-slate-100">
          {s.gap ? '던전 / 사냥' : s.name}
          {s.hub?.startsWith('D:') && <span className="rounded border border-rose-700 px-1.5 py-px text-[11px] font-medium text-rose-300" title="던전 구간입니다. 한 번 들어가서 이 던전의 퀘스트를 한꺼번에 끝내세요.">던전</span>}
          <span className={`rounded-full px-2 py-px text-[11px] font-medium ${CHIP[kind]}`}>{s.gap ? '퀘스트 부족' : CONTINENT_LABEL[kind]}</span>
        </span>
        <span className="ml-auto flex items-baseline gap-2 whitespace-nowrap text-[13px] text-slate-400">
          {s.gap ? (
            <span><span className="tabular-nums">{fmt(s.xp)}</span> XP 필요</span>
          ) : (
            <>
              {doneHere > 0 && <span className="text-indigo-300">완료 {doneHere}/{s.quests.length}</span>}
              <span>퀘 <span className="tabular-nums">{s.quests.length}</span> · <span className="tabular-nums">{fmt(s.xp)}</span> XP</span>
            </>
          )}
          <span className="inline-block text-[11px] transition-transform group-open:rotate-90 motion-reduce:transition-none" aria-hidden="true">▶</span>
        </span>
      </summary>
      <div className="space-y-2 px-1 pb-4">
        {s.note && <p className="rounded bg-slate-800/60 px-2 py-1.5 text-xs text-slate-300">{s.note}</p>}
        {s.gap ? <GapBody segment={s} route={route} /> : s.quests.length === 0 ? null : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[22rem] border-collapse text-sm">
              <thead>
                <tr className="text-left text-xs text-slate-400">
                  <th className="w-8 px-2 py-1 font-medium"><span className="sr-only">완료</span></th>
                  <th className="px-2 py-1 font-medium">Lv</th>
                  <th className="px-2 py-1 font-medium">퀘스트</th>
                  <th className="px-2 py-1 text-right font-medium">받을 XP</th>
                </tr>
              </thead>
              <tbody>
                {s.quests.map((q) => (
                  <tr key={q.id} className={`border-t border-slate-800 align-top ${done.has(q.id) ? 'opacity-50' : ''}`}>
                    <td className="px-2 py-1">
                      <input type="checkbox" checked={done.has(q.id)} onChange={() => onToggle(q.id)} aria-label={`${q.name} 완료`} />
                    </td>
                    <td className="px-2 py-1 tabular-nums">{q.lvl}</td>
                    <td className={`px-2 py-1 ${done.has(q.id) ? 'line-through' : ''}`}><KindTag quest={q} /><WowheadLink id={q.id} name={q.name} /></td>
                    <td className="px-2 py-1 text-right tabular-nums">
                      {fmt(q.xp)}
                      {q.est && <span className="ml-1 text-[11px] text-slate-400" title="경험치 데이터가 없어 같은 레벨 퀘스트의 중간값으로 추정">추정</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </details>
  )
}

/** 던전/사냥 구간: 이 레벨대에 맞는 던전을 보상이 큰 순서로 추천한다 */
function GapBody({ segment: s, route }: { segment: RouteSegment; route: RouteData }) {
  const recommended = dungeonsFor(route.extras, s.startL)
  return (
    <>
      <p className="text-sm text-slate-400">
        이 레벨대에는 빨리 끝나는 퀘스트가 남지 않았습니다. 아래 던전을 퀘스트와 함께 돌거나, 지금 있는 지역에서 사냥으로 채우세요. 던전 퀘스트 상세는 아래 "던전 퀘스트" 표에 있습니다.
      </p>
      {recommended.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {recommended.map((d) => (
            <li key={d.name} className="rounded border border-slate-700 bg-slate-900/60 px-2 py-0.5 text-[13px]">
              {d.name} <span className="tabular-nums text-slate-400">{d.min}-{d.max}</span> · 퀘 {d.n}개
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

