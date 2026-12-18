// VitePress 기본 테마가 그린 DOM의 접근성 빈틈을 한 곳에서 메운다.
// 컴포넌트를 복사해 바꾸면(vite alias) 업그레이드마다 원본을 따라가야 해서, 그려진 결과에 속성만 고친다.
// Vue가 다시 그려 속성이 바뀌면 MutationObserver가 다음 프레임에 다시 고친다.
// ponytail: 선택자와 영어 문구는 VitePress 1.6.4 기준이다. 업그레이드 뒤 바뀌면 고쳐지지 않을 뿐 깨지지는 않는다.
import { linkImages } from './doc-images'
import { prepareTables } from './doc-tables'

const ko = () => document.documentElement.lang === 'ko'

// 기본 테마가 영어로 고정한 이름(aria-label). 대상 + 동작으로 쓴다
const LABELS: Record<string, [ko: string, en: string]> = {
  // 문서 상단의 사이드바 버튼이 이미 '메뉴'라 상단 바의 햄버거는 '사이트 메뉴'다
  'mobile navigation': ['사이트 메뉴', 'Site menu'],
  'extra navigation': ['더 보기', 'More'],
  'toggle section': ['섹션 펼치기', 'Toggle section'],
}
// aria-labelledby가 가리키는 숨은 글자. 한국어 페이지만 바꾼다
const HIDDEN_TEXT: Record<string, string> = {
  'Main Navigation': '주 메뉴',
  'Sidebar Navigation': '문서 목록',
  Pager: '이전·다음 문서',
}

let status: HTMLElement | undefined
let statusTimer: ReturnType<typeof setTimeout> | undefined
// 항상 있는 role=status 하나에 글자만 바꾼다(코드 복사, 검색 결과 수)
export function announce(msg: string) {
  if (!status) return
  status.textContent = ''
  clearTimeout(statusTimer)
  statusTimer = setTimeout(() => (status!.textContent = msg), 100)
}

function set(el: Element, name: string, value: string | null) {
  if (value === null) {
    if (el.hasAttribute(name)) el.removeAttribute(name)
  } else if (el.getAttribute(name) !== value) el.setAttribute(name, value)
}

function labels() {
  const lang = ko() ? 0 : 1
  for (const el of document.querySelectorAll('[aria-label]')) {
    const l = LABELS[el.getAttribute('aria-label')!]
    if (l) el.setAttribute('aria-label', l[lang])
  }
  // 상단 바 메뉴는 두 벌(index.ts가 검색 앞에 다시 그린 것과 숨긴 원본)이라 같은 id가 둘이었다.
  // aria-labelledby 대신 aria-label로 이름을 주고 숨은 글자의 id를 지운다
  for (const nav of document.querySelectorAll('nav.VPNavBarMenu')) {
    set(nav, 'aria-labelledby', null)
    set(nav, 'aria-label', ko() ? '주 메뉴' : 'Main')
    const span = nav.querySelector(':scope > .visually-hidden')
    if (span) {
      set(span, 'id', null)
      set(span, 'aria-hidden', 'true')
    }
  }
  if (ko()) {
    for (const span of document.querySelectorAll('.visually-hidden')) {
      const t = HIDDEN_TEXT[span.textContent!.trim()]
      if (t) span.textContent = t
    }
  }
}

// 새 탭으로 여는 링크: 화살표 아이콘만으로는 낭독되지 않는다. 설명 하나를 공유한다
function newTabLinks() {
  for (const a of document.querySelectorAll('a[target="_blank"]')) set(a, 'aria-describedby', 'docs-newtab')
}

// 현재 위치: 사이드바·상단 메뉴의 현재 페이지가 글자색으로만 달랐다
function current() {
  const now = new Set([
    ...document.querySelectorAll('.VPSidebarItem.is-active > .item > .link'),
    ...document.querySelectorAll('.VPNavBarMenuLink.active'),
  ])
  for (const a of document.querySelectorAll('[aria-current="page"]')) if (!now.has(a)) a.removeAttribute('aria-current')
  for (const a of now) set(a, 'aria-current', 'page')
}

function sidebar() {
  // 접히지 않는 그룹 제목은 누를 수 없는데 role=button 탭 정지였고, 페이지 h1보다 먼저 h2로 읽혔다
  for (const item of document.querySelectorAll('.VPSidebarItem.level-0:not(.collapsible) > .item')) {
    set(item, 'role', null)
    set(item, 'tabindex', null)
    const text = item.querySelector(':scope > .text')
    if (text && /^H\d$/.test(text.tagName)) set(text, 'role', 'none')
  }
}

function toggles() {
  // 펼침 상태를 낭독기에 알린다
  const outline = document.querySelector('.VPLocalNavOutlineDropdown > button')
  if (outline) set(outline, 'aria-expanded', String(!!document.querySelector('.VPLocalNavOutlineDropdown > .items')))
  const trans = document.querySelector('.VPNavScreenTranslations')
  if (trans) set(trans.querySelector('.title')!, 'aria-expanded', String(trans.classList.contains('open')))
  // 검색 창은 버튼이 아니라 모달 대화 상자다
  const search = document.querySelector('.VPLocalSearchBox')
  if (search) {
    set(search, 'role', 'dialog')
    set(search, 'aria-modal', 'true')
    set(search, 'aria-label', ko() ? '검색' : 'Search')
    for (const a of ['aria-expanded', 'aria-haspopup', 'aria-labelledby']) set(search, a, null)
    const details = search.querySelector('.toggle-layout-button')
    if (details) set(details, 'aria-pressed', String(details.classList.contains('detailed-list')))
  }
  // 홈에는 main 랜드마크가 없었다
  const home = document.querySelector('.VPHome')
  if (home) set(home, 'role', 'main')
}

// 오른쪽 목차(.aside)가 DOM에서 본문(.content)보다 앞이라, 건너뛰기 링크 뒤에도 Tab이 목차 링크를 다 돈 뒤에야 본문에 닿았다.
// 보이는 자리는 CSS order가 정하므로 노드만 본문 뒤로 옮긴다. Vue는 이 자식들을 제자리에서 고치므로 순서를 되돌리지 않고,
// 목차가 다시 생기면(aside가 없는 페이지를 거친 뒤) 다음 프레임에 다시 옮긴다
function asideOrder() {
  const aside = document.querySelector('.VPDoc > .container > .aside')
  if (aside?.nextElementSibling?.classList.contains('content')) aside.nextElementSibling.after(aside)
}

// 휴대폰 메뉴(nav screen)와 사이드바 서랍이 열려 있으면 나머지를 inert로 막는다: 초점이 뒤의 본문으로 빠졌다
const INERT_NAV = '.VPContent, .VPFooter, .VPLocalNav, .VPSidebar, .VPNavBar .title, .VPNavBar .content-body > :not(.hamburger)'
const INERT_SIDEBAR = '.VPContent, .VPFooter, .VPLocalNav, .VPNav'
function inert(off = false) {
  const sel = off
    ? ''
    : document.getElementById('VPNavScreen')
      ? INERT_NAV
      : document.querySelector('.VPSidebar.open')
        ? INERT_SIDEBAR
        : ''
  const want = new Set(sel ? document.querySelectorAll(sel) : [])
  for (const el of document.querySelectorAll('[data-docs-inert]')) {
    if (!want.has(el)) {
      el.removeAttribute('inert')
      el.removeAttribute('data-docs-inert')
    }
  }
  for (const el of want) {
    if (!el.hasAttribute('inert')) {
      el.setAttribute('inert', '')
      el.setAttribute('data-docs-inert', '')
    }
  }
}

function apply() {
  labels()
  newTabLinks()
  current()
  sidebar()
  toggles()
  asideOrder()
  inert()
  prepareTables()
  linkImages()
}

// 검색 결과 수: 결과가 바뀌고 잠시 멈췄을 때 한 번 알린다
let resultsTimer: ReturnType<typeof setTimeout> | undefined
let lastResults = ''
function searchResults() {
  const box = document.querySelector('.VPLocalSearchBox')
  if (!box) return (lastResults = '')
  const q = (box.querySelector('input') as HTMLInputElement | null)?.value.trim()
  if (!q) return
  clearTimeout(resultsTimer)
  resultsTimer = setTimeout(() => {
    const n = box.querySelectorAll('.results > li:not(.no-results)').length
    const msg = n ? (ko() ? `결과 ${n}개` : `${n} results`) : ko() ? '결과가 없습니다' : 'No results'
    if (msg !== lastResults) announce((lastResults = msg))
  }, 600)
}

// 터치: VPFlyout은 mouseenter로 열리고 click으로 토글된다. 탭하면 둘이 연달아 와서 열렸다 바로 닫혔고,
// 남은 :hover 때문에 메뉴는 보이는데 aria-expanded는 false였다. 터치에서 온 mouseenter·mouseleave는 막는다
let lastPointer = ''
function gateTouchHover(e: Event) {
  const t = e.target as Element
  if (lastPointer !== 'mouse' && t instanceof Element && t.classList.contains('VPFlyout')) e.stopImmediatePropagation()
}

// Escape로 닫은 뒤 초점이 body로 떨어지면(검색 창, 목차 펼침, 메뉴) 마지막으로 초점이 있던 바깥 자리로 돌려 놓는다
const OVERLAY = '.VPLocalSearchBox, .VPLocalNavOutlineDropdown .items, .VPFlyout .menu, #VPNavScreen'
let lastOutside: HTMLElement | null = null
function onKey(e: KeyboardEvent) {
  if (e.key !== 'Escape') return
  // 사이드바는 VitePress가 keyup에서 닫고 메뉴 버튼에 초점을 준다. 그 버튼이 inert면 초점이 가지 않으므로 먼저 푼다
  inert(true)
  const hamburger = document.querySelector<HTMLElement>('.VPNavBarHamburger[aria-expanded="true"]')
  if (hamburger) {
    hamburger.click()
    hamburger.focus()
    return
  }
  const flyout = document.querySelector<HTMLElement>('.VPFlyout .button[aria-expanded="true"]')
  if (flyout) {
    flyout.click()
    if (flyout.parentElement!.contains(document.activeElement)) flyout.focus()
  }
  setTimeout(() => {
    if ((!document.activeElement || document.activeElement === document.body) && lastOutside?.isConnected) lastOutside.focus()
  }, 50)
}

export function setupA11y() {
  status = document.createElement('div')
  status.className = 'visually-hidden'
  status.setAttribute('role', 'status')
  const newTab = document.createElement('span')
  newTab.id = 'docs-newtab'
  newTab.hidden = true
  newTab.textContent = ko() ? '새 탭에서 열림' : 'Opens in a new tab'
  document.body.append(status, newTab)

  let frame = 0
  new MutationObserver(() => {
    searchResults()
    if (frame) return
    frame = requestAnimationFrame(() => {
      frame = 0
      // 같은 글자라도 다시 넣으면 변경 기록이 생겨 이 관찰자가 매 프레임 다시 돈다. 언어가 바뀔 때만 바꾼다
      const desc = ko() ? '새 탭에서 열림' : 'Opens in a new tab'
      if (newTab.textContent !== desc) newTab.textContent = desc
      apply()
    })
  }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'aria-expanded'] })
  apply()

  document.addEventListener('pointerover', (e) => (lastPointer = e.pointerType), true)
  document.addEventListener('mouseenter', gateTouchHover, true)
  document.addEventListener('mouseleave', gateTouchHover, true)
  document.addEventListener('keydown', onKey, true)
  document.addEventListener('focusin', (e) => {
    const t = e.target as HTMLElement
    if (!t.closest(OVERLAY)) lastOutside = t
  })
  // 코드 블록 복사 결과를 알린다(VitePress는 아이콘만 바꾼다)
  document.addEventListener('click', (e) => {
    const b = (e.target as Element).closest?.('div[class*="language-"] > button.copy')
    if (b) setTimeout(() => b.classList.contains('copied') && announce(ko() ? '코드를 복사했습니다' : 'Code copied'), 100)
  })
}
