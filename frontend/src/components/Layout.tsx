import { NavLink, Outlet } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { api } from '../lib/api'
import { useAuth } from '../lib/AuthContext'
import { EnvProvider, useEnv } from '../lib/EnvContext'
import { useEffect, useState } from 'react'
import { checkAppUpdate, getAppVersion, installAppUpdate, isDesktop } from '../lib/nativeFs'

const navCls = ({ isActive }: { isActive: boolean }) =>
  `rounded-t px-4 py-2 text-sm font-medium transition ${
    isActive ? 'bg-[#e9d8b0] font-bold text-[#3b2412] shadow-[inset_0_2px_0_#fff3cf]' : 'text-slate-300 hover:text-white'
  }`

/** 앱 버전과 업데이트 확인(앱에서만). 옛 앱은 버전 조회가 없어서 그 사실을 알려 준다. */
function AppVersion() {
  const [version, setVersion] = useState<string | null | undefined>(undefined)   // undefined: 확인 중
  const [text, setText] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    getAppVersion().then(setVersion).catch(() => setVersion(null))
  }, [])

  const check = async () => {
    setBusy(true)
    setText(null)
    try {
      const r = await checkAppUpdate()
      if (!r) setText('이 앱은 업데이트 확인 기능이 없는 옛 버전입니다. 새 설치 파일로 다시 설치해 주세요.')
      else if (r.state === 'dev') setText('개발 실행 중이라 확인하지 않습니다.')
      else if (r.state === 'error') setText(`확인하지 못했습니다: ${r.message ?? '알 수 없는 오류'}`)
      else if (r.state === 'latest') setText(`최신 버전입니다.${r.latest ? ` (서버 ${r.latest})` : ''}`)
      else { setText(`새 버전 ${r.latest}을(를) 받았습니다.`); setReady(true) }
    } catch (e) {
      setText((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex items-center gap-2 text-sm text-slate-400">
      <span title="설치된 데스크톱 앱의 버전">{version === undefined ? '앱 확인 중...' : version ? `앱 v${version}` : '앱 버전 확인 불가(옛 버전)'}</span>
      <button className="btn !px-2 !py-0.5 text-xs" disabled={busy} onClick={check}>{busy ? '확인 중...' : '업데이트 확인'}</button>
      {ready && <button className="btn btn-primary !px-2 !py-0.5 text-xs" onClick={() => installAppUpdate()}>재시작해서 적용</button>}
      {text && <span className="text-xs text-amber-300">{text}</span>}
    </div>
  )
}

function Header() {
  const { info, isAdmin, logout } = useAuth()
  const { status, current, changeFolder } = useEnv()
  const desktop = isDesktop()
  // 안 읽은 편지 개수(새 편지를 알아채도록 메뉴에 표시한다)
  const { data: setups } = useQuery({ queryKey: ['setups'], queryFn: api.setups })
  const receivedCount = setups?.received.filter((s) => !s.read).length ?? 0
  // 앱에서는 와우 폴더 연결이 끝나기 전에 애드온 메뉴를 보여 주지 않는다
  const ready = status === 'ready'

  const onChangeFolder = () => changeFolder().catch((e) => alert((e as Error).message))

  return (
    <header className="border-b-2 border-[#9a7430] bg-gradient-to-b from-[#241709] to-[#170f06] shadow-[0_4px_14px_rgba(0,0,0,0.5)]">
      <div className="mx-auto flex max-w-6xl flex-wrap items-end gap-3 px-4 pt-3">
        <span className="mb-2 mr-3 flex items-center gap-2 font-[family-name:var(--font-logo)] text-lg font-bold uppercase tracking-[0.15em] text-indigo-400 [text-shadow:0_1px_0_#000,0_0_12px_rgba(230,192,104,0.35)]">
          <svg width="22" height="24" viewBox="0 0 28 30" aria-hidden="true"><path d="M14 2 L25 8 V16 C25 22 20 26 14 28 C8 26 3 22 3 16 V8 Z" fill="none" stroke="#e6c068" strokeWidth="2" /><path d="M14 8 L18 14 L14 20 L10 14 Z" fill="#e6c068" /></svg>
          Addon Manager
        </span>
        <nav className="flex flex-wrap gap-1">
          {(!desktop || ready) && <NavLink to="/library" className={navCls}>자료실</NavLink>}
          {(!desktop || ready) && (
            <NavLink to="/mailbox" className={navCls}>
              우편함{receivedCount > 0 && <span className="ml-1.5 rounded-full bg-[#8a1c1c] px-1.5 py-0.5 text-xs font-bold text-[#ffe9bf]">{receivedCount}</span>}
            </NavLink>
          )}
          {(!desktop || ready) && <NavLink to="/vault" className={navCls}>보관함</NavLink>}
          <NavLink to="/leveling" className={navCls}>레벨링 동선</NavLink>
          {!desktop && <NavLink to="/download" className={navCls}>앱 다운로드</NavLink>}
          {isAdmin && <NavLink to="/admin/library" className={navCls}>자료실 관리</NavLink>}
          {isAdmin && <NavLink to="/admin/release" className={navCls}>앱 배포</NavLink>}
          {isAdmin && <NavLink to="/admin" end className={navCls}>계정 승인</NavLink>}
        </nav>
        <div className="ml-auto flex items-center gap-3 pb-2">
          {desktop && current && (
            <>
              <span className="text-sm text-slate-400">게임 버전 {current.gameVersion}</span>
              <button className="btn" onClick={onChangeFolder} title="다른 와우 설치 폴더로 바꿉니다">폴더 변경</button>
            </>
          )}
          {desktop && <AppVersion />}
          <span className="text-sm text-slate-400">{info?.loginId}</span>
          <button className="btn" onClick={logout}>로그아웃</button>
        </div>
      </div>
    </header>
  )
}

/**
 * 서버에 새 화면이 배포됐는지 가끔 확인한다. 앱(과 켜 둔 브라우저)은 처음 받은 화면을 계속 쓰므로 알려 주지 않으면
 * 배포한 뒤에도 옛 화면이 남는다. 지금 실행 중인 번들 이름과 서버의 index.html 이 가리키는 번들 이름을 비교한다.
 */
function useNewVersion(): boolean {
  const [stale, setStale] = useState(false)
  useEffect(() => {
    const running = document.querySelector('script[type="module"][src*="/assets/"]')?.getAttribute('src')
    if (!running) return          // 개발 서버(vite)에서는 번들 이름이 없어 확인하지 않는다
    const check = async () => {
      try {
        const res = await fetch('/index.html', { cache: 'no-store' })
        if (!res.ok) return
        const latest = /<script[^>]+type="module"[^>]+src="([^"]*\/assets\/[^"]+)"/.exec(await res.text())?.[1]
        if (latest && latest !== running) setStale(true)
      } catch {
        /* 네트워크 오류는 다음 확인 때 다시 본다 */
      }
    }
    const timer = setInterval(check, 5 * 60 * 1000)
    window.addEventListener('focus', check)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', check)
    }
  }, [])
  return stale
}

export default function Layout() {
  const stale = useNewVersion()
  return (
    <EnvProvider>
      <div className="min-h-full">
        {stale && (
          <div className="flex flex-wrap items-center justify-center gap-3 bg-indigo-600 px-4 py-2 text-sm text-white">
            새 버전의 화면이 배포되었습니다.
            <button className="btn !bg-white !px-2 !py-0.5 text-xs !text-indigo-700" onClick={() => window.location.reload()}>지금 새로고침</button>
          </div>
        )}
        <Header />
        <main className="mx-auto max-w-6xl px-4 py-6">
          <Outlet />
        </main>
      </div>
    </EnvProvider>
  )
}
