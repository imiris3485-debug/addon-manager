// 레벨링 동선 데이터 사본을 맞춘다: docs/leveling-route/data/route.json → frontend/src/data/leveling-route.json
//
// 원본은 docs 에 있지만 Docker 이미지는 frontend/ 만 복사해 빌드하므로, 화면은 frontend/src/data 의 사본을 읽는다.
// 개발·빌드를 시작할 때(predev, prebuild) 원본이 있으면 자동으로 덮어써서 둘이 어긋나지 않게 한다.
// 원본이 없으면(Docker 빌드) 커밋된 사본을 그대로 쓴다. 원본을 새로 만들었다면 이 스크립트가 돌 때 사본도 함께 커밋한다.
import { copyFileSync, existsSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const source = fileURLToPath(new URL('../../docs/leveling-route/data/route.json', import.meta.url))
const target = fileURLToPath(new URL('../src/data/leveling-route.json', import.meta.url))

if (existsSync(source)) {
  mkdirSync(dirname(target), { recursive: true })
  copyFileSync(source, target)
  console.log('레벨링 동선 데이터를 원본(docs/leveling-route/data/route.json)에서 복사했습니다.')
} else {
  console.log('레벨링 동선 원본이 없어 커밋된 사본(src/data/leveling-route.json)을 그대로 씁니다.')
}
