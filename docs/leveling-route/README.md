# 레벨링 동선 (와우 포에버, 얼라이언스 34→60)

와우 포에버용 QuestieDB 를 읽어서 계산한 레벨업 동선 데이터와 그 생성 도구다.
이 폴더의 목적은 **웹사이트(frontend/)에 "레벨링 동선" 메뉴를 만드는 것**이다. 아래 "개발 작업 지시" 를 따라 진행한다.

```
docs/leveling-route/
├─ README.md          ← 이 문서 (데이터 구조, 계산 방법, 화면 요구사항)
├─ prototype.html     ← 화면 시안. 브라우저로 열면 완성된 모습을 볼 수 있다 (데이터 내장)
├─ data/route.json    ← 화면이 읽을 데이터 (생성물이지만 커밋한다)
└─ tools/             ← route.json 생성 스크립트 (Node.js, 외부 패키지 없음)
   ├─ qdb.js          ← QuestieDB "baked" TOC 메타데이터 읽기 (base64 + zlib + CBOR)
   ├─ extract.js      ← 퀘스트·NPC 추출 → tools/build/*.json (커밋 안 함)
   └─ plan.js         ← 동선 계산 → data/route.json
```

## 데이터 다시 만들기

와우 포에버와 Questie(QuestieDB 포함)가 설치된 PC 에서 실행한다. 서버에서 돌리는 것이 아니다.

```bash
cd docs/leveling-route
node tools/extract.js
node tools/plan.js
```

- AddOns 경로가 기본값(`C:/Program Files (x86)/World of Warcraft/_forever_/Interface/AddOns`)과 다르면 `ADDONS` 환경 변수로 지정한다.
- `plan.js` 옵션(환경 변수): `START`(시작 레벨, 34), `KILL`(처치 경험치 비율, 0.4), `AHEAD`(내 레벨보다 몇 높은 퀘까지 할지, 2), `MINV`(한 번 방문에 최소 퀘 수, 7), `DENS`(효율 허용 비율, 0.7), `CLVL`(대륙 이동 벌점, 퀘스트 레벨 환산 6), `TRAVEL`(지역 이동 벌점, 퀘 6개 환산). 실제로 쓴 값은 `route.json` 의 `params` 에 남는다.
- 같은 입력이면 같은 결과가 나온다(난수 없음).

## route.json 구조

```jsonc
{
  "generatedAt": "2026-12-14T07:04:43.703Z",
  "source": { "questieDB": "1.1.13" },          // QuestieDB_Forever.toc 의 Version
  "params": { "START_LEVEL": 34, "KILL": 0.4, ... },
  "finalLevel": 60, "finalPct": 100,
  "totalXP": 3427315,                            // 34→60 에 쓴 전체 경험치 (퀘 보상 + 처치 추정 + 던전/사냥 구간)
  "candidateCount": 1372,                        // 분석 대상 퀘스트 수
  "estimatedCount": 112,                         // 경험치 데이터가 없어 추정한 퀘스트 수

  // 동선. 배열 순서 = 진행 순서
  "segments": [
    {
      "hub": "267",            // 지역 키. 숫자 = 지역 ID, "33N"/"33S" = 가시덤불 북부/남부
      "cont": "E",             // 대륙: "E" 동부 왕국, "K" 칼림도어
      "name": "힐스브래드 구릉지",
      "startL": 34, "startPct": 0,   // 시작 레벨과 그 레벨 진행률(%)
      "endL": 34,   "endPct": 42,    // 끝 레벨과 진행률
      "xp": 18995,                   // 이 구간 퀘스트 보상 합계(처치 경험치 제외)
      "quests": [
        { "id": 536, "name": "해안의 위협", "lvl": 30, "req": 25,
          "xp": 1850,          // 그 시점 레벨 기준으로 실제 받는 보상(회색 감소 반영)
          "est": false,        // true = 경험치 추정값
          "at": 34 }           // 이 퀘를 끝낼 때 예상 레벨
      ]
    },
    // 혼자 할 퀘스트가 부족한 구간. 던전/사냥으로 채운다
    { "gap": true, "name": "던전 / 사냥 구간", "startL": 44, "startPct": 87, "endL": 45, "endPct": 0, "xp": 14419, "quests": [] }
  ],

  // 동선에서 뺀 퀘스트 묶음. 키 = 던전 이름, 또는 "지역 이름 (정예)"
  "extras": {
    "울다만": { "kind": "dungeon", "n": 16, "xp": 49545, "min": 35, "max": 47,
               "quests": [{ "id": 17, "name": "울다만에서 재료 찾기", "lvl": 42, "xp": 3450, "est": false }] },
    "아라시 고원 (정예)": { "kind": "zone", ... }
  },

  // 지역별 혼자 할 수 있는 퀘스트 현황 (정예·던전 제외)
  "overview": {
    "타나리스": { "n": 49, "xp": 199545, "p10": 44, "p90": 60, "min": 38, "max": 60 }
  }
}
```

- `quests[].id` 는 게임 퀘스트 ID 다. Wowhead 링크는 `https://www.wowhead.com/forever/ko/quest={id}`.
- 레벨 표시는 시안처럼 `레벨.진행률` (예: 36 레벨 70% → `36.7`)로 보여 준다.
- `segments` 에는 같은 지역이 여러 번 나올 수 있다. 높은 퀘가 아직 빨간색이라 나중에 다시 가는 것이다.

## 계산 방법 (요약)

- **후보 퀘스트**: 얼라이언스(종족 마스크 0 또는 인간·드워프·나이트엘프·노움 포함), 퀘스트 레벨 28~60. 직업·전문기술·평판 조건, 반복, 이벤트·전장·공격대, 이름이 같은 종족별 중복은 뺀다. 30 레벨 이하 지역(그늘숲·저습지·붉은마루 등)은 끝낸 것으로 본다.
- **경험치**: `QuestieDB/support/Forever/QuestXP/xpDB-traces.lua`(QuestieTrace 가 실제 플레이에서 모은 포에버 값)를 우선, 없으면 `xpDB-classic.lua`, 그것도 없으면 같은 레벨 퀘스트 중간값.
- **회색 감소**: Questie 코드(`Questie/Database/QuestXP/QuestieXP.lua`)의 포에버 규칙. 배율 = clamp(2×(퀘레벨−내레벨)+20, 5, 10)/10 → 6 낮으면 80%, 7 낮으면 60%, 8 이상 낮으면 50%.
- **레벨업 필요 경험치**: 클래식 표를 썼다(포에버 값 미확인).
- **처치 경험치**: 퀘스트 보상의 `KILL` 배(기본 40%)를 더한다. 가정값이다.
- **정예 판정**: Questie `questTagInfoCorrections.lua` 의 정예/던전 태그, 또는 목표 몹이 정예(NPC rank ≥ 1).
- **지역 배정**: 퀘스트의 zoneOrSort, 도시면 완료 NPC 위치. 가시덤불 골짜기는 목표 몹 위치 y 좌표 50 기준으로 북부/남부.
- **동선 선택(욕심쟁이 방식)**: 지역마다 "지금 가서 할 수 있는 퀘를 다 하면" 을 모의 실행하고, 이동 벌점을 넣은 효율이 최고의 `DENS` 이상인 지역들 중 퀘스트 레벨이 가장 낮은 곳(회색이 되기 전에)을 고른다. 대륙을 옮기면 벌점. 갈 곳이 없으면 그 레벨을 "던전/사냥 구간" 으로 채운다.

### 알려진 한계
- 지역 안 이동 거리, 비행 경로, 배 시간은 반영하지 않는다.
- 몹 처치 경험치와 레벨업 표는 가정이다. 실제 결과와 다를 수 있다.
- 시작 상태(끝낸 퀘스트)는 고정 가정이다. 사용자별로 다르게 하려면 아래 "확장" 참고.

## 라이선스

QuestieDB 와 Questie 는 **GPL-3.0** 이다. `route.json` 은 그 데이터에서 뽑은 것이므로 사이트에 공개로 보여 줄 때는 출처(Questie / QuestieDB, GPL-3.0)를 화면에 표기하고, 라이선스 조건을 확인한다. 이 폴더의 `tools/` 는 QuestieDB 코드를 복사하지 않고 형식만 읽도록 새로 작성했다.

---

## 개발 작업 지시: "레벨링 동선" 메뉴

프로젝트 규칙은 루트 `CLAUDE.md` 를 따른다(React 19 + Vite + TS + Tailwind v4 + TanStack Query + React Router, UI 라이브러리 없이 `.btn/.input/.card`).

### 1단계 (먼저 할 것): 정적 데이터로 화면 만들기
- 데이터: `data/route.json` 을 프론트에서 정적 파일로 읽는다(예: `frontend/public/leveling/route.json` 으로 복사하는 빌드 단계, 또는 `import` 로 번들). 서버 API·DB 는 아직 만들지 않는다.
- 메뉴/라우트: `/leveling` (로그인 여부와 무관하게 볼 수 있는지는 기존 메뉴 정책에 맞춘다). 앱(데스크톱)과 웹 양쪽에서 보여야 한다.
- 화면 구성은 `prototype.html` 을 참고한다(그대로 베끼지 말고 사이트의 기존 스타일에 맞춘다).
  1. **요약**: 시작→끝 레벨, 구간 수, 데이터 출처·생성일·가정(처치 경험치 비율 등).
  2. **레벨 막대**: 34~60 축 위에 구간을 이어 붙인 막대. 대륙별 색(동부 왕국/칼림도어), 던전·사냥 구간은 빗금. 막대 조각을 누르면 아래 목록의 해당 구간으로 이동.
  3. **구간 목록**: 순서대로 `레벨 범위 · 지역 · 대륙 · 퀘 수 · XP`. 펼치면 퀘스트 표(레벨, 이름(Wowhead 링크), 받을 XP, 추정 표시). 던전·사냥 구간은 그 레벨에 맞는 던전(`extras` 중 kind=dungeon, min ≤ 레벨+1 ≤ … ≤ max)을 추천으로 보여 준다.
  4. **던전 퀘스트 표**: `extras` 의 던전들(레벨대, 퀘 수, 보상 합계, 펼치면 퀘 목록).
  5. **지역 현황 표**: `overview`(지역, 레벨대 p10~p90, 퀘 수, XP 합계, 정예 퀘 수).
  6. **출처 표기**: Questie/QuestieDB(GPL-3.0).
- 체크 기능(선택): 퀘스트 옆 체크박스로 "완료" 표시, `localStorage` 에 퀘스트 ID 로 저장. 구간별 진행률 표시. 저장 실패해도 화면은 정상이어야 한다.
- 다크 모드·모바일 폭(400px)에서 깨지지 않게 한다.
- 검증: `cd frontend && npm run build` 통과, 개발 서버에서 화면 확인.

### 2단계 (나중에, 선택): 앱에서 직접 계산
데스크톱 앱은 이미 사용자의 `Interface\AddOns` 폴더를 읽을 수 있다(`nativeFs`). 그러면 서버 없이 앱 안에서 바로 계산할 수 있다.
- `QuestieDB/QuestieDB_Forever.toc` 를 읽어 `tools/qdb.js` 와 같은 방식으로 해독(브라우저에서는 `DecompressionStream('deflate')` + 작은 CBOR 해독기)하고 `plan.js` 로직을 TS 로 옮긴다.
- 사용자가 시작 레벨, 끝낸 지역, 처치 경험치 비율을 고르면 다시 계산한다.
- Questie 의 저장 변수(`WTF/Account/.../SavedVariables/Questie.lua`)에서 완료 퀘스트를 읽으면 "내 진행 상황 기준 동선" 도 가능하지만, 이는 AddOns 밖 폴더 접근이라 앱의 경로 검사(`pathGuard`) 정책을 바꿔야 한다. CLAUDE.md 의 "앱은 화면을 믿지 않는다" 원칙을 약화시키지 않는 방법으로만 검토한다.
- 1단계 화면은 `route.json` 과 같은 구조를 받도록 만들어 두면 2단계에서 그대로 쓸 수 있다.
