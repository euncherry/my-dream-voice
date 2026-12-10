/**
 * MDV P-05 에셋 정리 — 피그마 플러그인 본체 (피그마 문서 쪽)
 *
 * ui.html이 p05-assets.json(build-data.mjs가 만든 것)을 읽어 그림을 png로 바꾸고 재서(판 · 몸 테두리) 직업 하나씩 넘기면,
 * 직업마다 섹션 넷을 만든다 (한 페이지에 직업마다 세로 한 줄 — 또는 직업마다 페이지 하나):
 *
 *   1. 한눈에 보기       — 장면 S-01, S-02 … 의 전체 화면(1920×1080)을 작게 흐름 순서대로 + 요약(레이어 · 그림 없음 · 빠진 그림)
 *   2. 발화 시나리오별   — 장면마다 한 줄: 전체 화면(실제 크기 컴포넌트) | 대사 · 장면 설명 · 쓰인 에셋 카드 · 빠진 그림 · 구성 값
 *   3. 에셋 목록         — 배경 / 여자아이 / 남자아이 / 둘이 같이 / 소품 / 완성 그림 — 카드마다 파일 이름 · 크기 · 쓰는 장면
 *   4. 원본 컴포넌트     — 그림마다 원래 크기 컴포넌트 (위 섹션들의 그림은 모두 이 컴포넌트의 인스턴스)
 *
 * 전체 화면은 앱의 P-05 화면(P05Speak.tsx · styles/p05.css — 1920×1080 도화지 좌표)을 그대로 옮겨 그린 것:
 *   하늘 배경 · 로고 · 별 · 제목 · 안내 한 줄 · 흰 카드(직업 알약 · 진행 점 · 그림 칸 · 진행 바 · 말풍선 · 큰 글씨) · 마이크 알약.
 *   그림 칸 안의 장면은 앱과 같은 계산으로 겹친다 (판 폭 · 머리 가운데 · 발끝 · cast · scale · 소품 cx/cy/w).
 *
 * 다시 돌리면 같은 섹션(옮겨 둔 자리 그대로)을 찾아 안을 새로 채운다. 컴포넌트(그림 · 전체 화면)는 지우지 않고 안만 바꿔
 * 다른 곳에 놓아 둔 인스턴스도 같이 바뀐다. 저장소에서 없어진 것은 "원본 컴포넌트"의 "저장소에 없는 것" 줄로 옮긴다.
 */

figma.showUI(__html__, { width: 440, height: 640, themeColors: true })

// ── 앱과 같은 숫자 (kiosk/src/renderer/screens/P05Speak.tsx · styles/p05.css) ───────
const FRAME_W = 1526 // 그림 칸 폭
const FRAME_H = 584 // 그림 칸 높이 (큰 글씨가 나오면 491)
const FRAME_H_BIG = 491
const POP = 138 // 그림 칸 위로 보이는 높이 (튀어나온 머리 · 로켓 끝)
const CAST_CX = { girl: 0.36, boy: 0.595, pair: 0.5 }
const BODY_H = 1.085
const FEET = 0.965
const SUBTITLE_LONG_CHARS = 36
const WHO_COLOR = { girl: '#FF4E6D', boy: '#3B8FE0', both: '#8A63D2' }
const NAVY = '#0E2755'

// ── 보기 ─────────────────────────────────────────────────────────────────────
const COLUMN_GAP = 6000 // 한 페이지에 모을 때 직업 사이 가로 간격
const MINI = 0.25 // 한눈에 보기의 화면 크기 (1920 → 480)
const OVERVIEW_W = 480 * 6 + 32 * 5
const DETAIL_W = 1416 // 쓰인 에셋 카드 320 × 4 + 간격
const LIB_W = 2600
const COMP_W = 4200

const CATEGORIES = [
  { id: 'bg', label: '배경', box: [600, 280] },
  { id: 'girl', label: '여자아이', box: [240, 320] },
  { id: 'boy', label: '남자아이', box: [240, 320] },
  { id: 'pair', label: '둘이 같이', box: [360, 320] },
  { id: 'prop', label: '소품', box: [240, 240] },
  { id: 'etc', label: '기타', box: [240, 240] },
]
const PICTURES = { id: 'picture', label: '완성 장면 그림', box: [600, 240] }
const CAT_LABEL = { bg: '배경', girl: '여자아이', boy: '남자아이', pair: '둘이 같이', prop: '소품', etc: '기타' }

const C = {
  ink: '#111827',
  sub: '#4B5563',
  faint: '#9CA3AF',
  line: '#E5E7EB',
  thumb: '#F3F4F6',
  white: '#FFFFFF',
  green: ['#DCFCE7', '#166534'],
  blue: ['#DBEAFE', '#1E40AF'],
  gray: ['#F3F4F6', '#4B5563'],
  red: ['#FEE2E2', '#B91C1C'],
  orange: ['#FFEDD5', '#9A3412'],
  violet: '#8B5CF6',
}

let FONT = { regular: { family: 'Inter', style: 'Regular' }, bold: { family: 'Inter', style: 'Bold' } }
let FONT_UI = null // 앱 글꼴 (SchoolSafetyRoundedSmile) — 없으면 FONT.bold
let FONT_DISPLAY = null // 앱 글꼴 (TMoneyDungunbaram) — 없으면 FONT.bold

// ── 사용자가 넣은 것 지키기 ──────────────────────────────────────────────────
// 플러그인이 만든 노드에는 자기 id를 적어 둔다. 적힌 id가 다르면(복사본) · 없으면(사람이 넣은 것) 우리 것이 아니다 — 절대 지우지 않는다
function own(n) {
  n.setPluginData('mdvGen', n.id)
  return n
}
function isOurs(n) {
  return n.getPluginData('mdvGen') === n.id
}
/** 표시가 없던 예전 판이 만든 컴포넌트 안 — 이름으로만 알아본다 */
const LEGACY_SCREEN = ['로고', '별', '제목', '카드', '마이크 알약', '먼저 듣고, 따라 말해 봐요']
let kept = [] // 지키느라 밖으로 꺼낸 것 (이번 실행)

/** 자리(절대 좌표)를 지켜 페이지 바로 밑으로 꺼낸다 */
function keepOnPage(page, n) {
  const m = n.absoluteTransform
  const x = m[0][2]
  const y = m[1][2]
  page.appendChild(n)
  n.x = x
  n.y = y
  kept.push(n.name)
}

/** 우리 것만 지운다 — 안에 사람이 넣은 것이 있으면 먼저 꺼낸다. 컴포넌트는 지우지 않는다. 인스턴스 안은 볼 것이 없다 */
function removeOurs(page, n) {
  if (!isOurs(n) || n.type === 'COMPONENT') {
    keepOnPage(page, n)
    return
  }
  if (n.children && n.type !== 'INSTANCE') for (const c of n.children.slice()) removeForeign(page, c)
  n.remove()
}
function removeForeign(page, n) {
  if (!isOurs(n) || n.type === 'COMPONENT') return keepOnPage(page, n)
  if (n.children && n.type !== 'INSTANCE') for (const c of n.children.slice()) removeForeign(page, c)
}

/** 컴포넌트가 우리 섹션 안(또는 이름표 없는 페이지 바로 밑)에 있나 — 사람이 다른 데로 옮겼으면 그 자리에 둔다 */
function inOurSection(n) {
  for (let p = n.parent; p && p.type !== 'PAGE'; p = p.parent) if (p.type === 'SECTION' && p.getPluginData('mdvRole')) return true
  return false
}
/** 같은 이름표의 컴포넌트가 여럿(복사본)이면 먼저 만든 것을 쓴다. 복사본은 건드리지 않는다 */
function collectComps(page, prefix) {
  const existing = new Map()
  const stray = new Set()
  for (const c of page.findAllWithCriteria({ types: ['COMPONENT'] })) {
    const key = c.getPluginData('mdvAsset')
    if (!key || key.indexOf(prefix) !== 0) continue
    const prev = existing.get(key)
    if (prev && (isOurs(prev) || !isOurs(c))) continue
    existing.set(key, c)
  }
  for (const c of existing.values()) if (!inOurSection(c)) stray.add(c)
  for (const c of existing.values()) if (!stray.has(c)) page.appendChild(c)
  return { existing, stray }
}
/** 컴포넌트 안을 비운다 — 사람이 넣은 것은 페이지로 꺼낸다 */
function emptyComp(page, comp) {
  for (const c of comp.children.slice()) {
    if (isOurs(c)) removeOurs(page, c)
    else if (!isOurs(comp) && LEGACY_SCREEN.indexOf(c.name) >= 0) c.remove()
    else keepOnPage(page, c)
  }
}
/** 컴포넌트를 제자리에 — 사람이 다른 데로 옮겨 둔 것은 두고 인스턴스를 놓는다 */
let strayNow = new Set()
function place(parent, comp) {
  parent.appendChild(strayNow.has(comp) ? own(comp.createInstance()) : comp)
}

// ── 작은 도우미 ───────────────────────────────────────────────────────────────
function rgb(hex) {
  const n = parseInt(hex.slice(1), 16)
  return { r: ((n >> 16) & 255) / 255, g: ((n >> 8) & 255) / 255, b: (n & 255) / 255 }
}
function solid(hex, opacity) {
  return { type: 'SOLID', color: rgb(hex), opacity: opacity === undefined ? 1 : opacity }
}
function shadow(y, blur, hex, a) {
  const c = rgb(hex)
  return { type: 'DROP_SHADOW', color: { r: c.r, g: c.g, b: c.b, a: a }, offset: { x: 0, y: y }, radius: blur, spread: 0, visible: true, blendMode: 'NORMAL' }
}

async function pickFonts() {
  const list = await figma.listAvailableFontsAsync()
  const styles = (family) => list.filter((f) => f.fontName.family === family).map((f) => f.fontName.style)
  const candidates = ['Pretendard', 'Pretendard Variable', 'Noto Sans KR', 'Spoqa Han Sans Neo', 'Malgun Gothic', 'Apple SD Gothic Neo', 'Inter']
  for (const family of candidates) {
    const st = styles(family)
    if (st.indexOf('Regular') >= 0 && st.indexOf('Bold') >= 0) {
      FONT = { regular: { family, style: 'Regular' }, bold: { family, style: 'Bold' } }
      break
    }
  }
  await figma.loadFontAsync(FONT.regular)
  await figma.loadFontAsync(FONT.bold)
  const appFont = async (families) => {
    for (const family of families) {
      const st = styles(family)
      if (!st.length) continue
      const style = st.indexOf('Bold') >= 0 ? 'Bold' : st.indexOf('Regular') >= 0 ? 'Regular' : st[0]
      const f = { family, style }
      await figma.loadFontAsync(f)
      return f
    }
    return FONT.bold
  }
  FONT_UI = await appFont(['SchoolSafetyRoundedSmile', '학교안심 둥근미소', 'School Safety Rounded Smile'])
  FONT_DISPLAY = await appFont(['TMoneyDungunbaram', '티머니 둥근바람', 'TmoneyRoundWind'])
}

function text(str, opt) {
  const o = opt || {}
  const t = own(figma.createText())
  t.fontName = o.font || (o.bold ? FONT.bold : FONT.regular)
  t.fontSize = o.size || 14
  t.characters = str
  t.fills = [solid(o.color || C.ink)]
  if (o.lineHeight) t.lineHeight = { value: o.lineHeight, unit: 'PERCENT' }
  if (o.lineHeightPx) t.lineHeight = { value: o.lineHeightPx, unit: 'PIXELS' }
  if (o.align) t.textAlignHorizontal = o.align
  if (o.name) t.name = o.name
  return t
}

/** 부모(오토 레이아웃)에 넣고 폭을 부모에 맞춘다 — 글이 길면 줄이 바뀐다 */
function appendFill(parent, node) {
  parent.appendChild(node)
  node.layoutSizingHorizontal = 'FILL'
  if (node.type === 'TEXT') node.textAutoResize = 'HEIGHT'
  return node
}

/** 오토 레이아웃 프레임. width를 주면 그 폭으로 고정(높이는 내용대로) · wrap이면 가로로 넘치면 다음 줄 */
function stack(name, dir, opt) {
  const o = opt || {}
  const f = own(figma.createFrame())
  f.name = name
  f.layoutMode = dir
  f.itemSpacing = o.gap || 0
  const p = o.pad === undefined ? 0 : o.pad
  const pp = Array.isArray(p) ? p : [p, p, p, p]
  f.paddingTop = pp[0]
  f.paddingRight = pp[1]
  f.paddingBottom = pp[2]
  f.paddingLeft = pp[3]
  f.fills = o.fill ? [solid(o.fill)] : []
  if (o.radius) f.cornerRadius = o.radius
  if (o.stroke) {
    f.strokes = [solid(o.stroke)]
    f.strokeWeight = o.strokeWeight || 1
    if (o.dashed) f.dashPattern = [10, 8]
  }
  if (o.wrap) {
    f.layoutWrap = 'WRAP'
    f.counterAxisSpacing = o.rowGap === undefined ? f.itemSpacing : o.rowGap
  }
  if (o.width) {
    f.resize(o.width, 10)
    if (dir === 'HORIZONTAL') {
      f.primaryAxisSizingMode = 'FIXED'
      f.counterAxisSizingMode = 'AUTO'
    } else {
      f.counterAxisSizingMode = 'FIXED'
      f.primaryAxisSizingMode = 'AUTO'
    }
  } else {
    f.primaryAxisSizingMode = 'AUTO'
    f.counterAxisSizingMode = 'AUTO'
  }
  if (o.align) f.counterAxisAlignItems = o.align
  f.clipsContent = false
  return f
}

function chip(label, colors, size) {
  const s = size || 13
  const f = stack('chip · ' + label, 'HORIZONTAL', { pad: [s * 0.3, s * 0.8, s * 0.3, s * 0.8], fill: colors[0], radius: 999 })
  f.appendChild(text(label, { size: s, bold: true, color: colors[1] }))
  return f
}

function imageRect(name, img, w, h) {
  const r = own(figma.createRectangle())
  r.name = name
  r.resize(w, h)
  r.fills = [{ type: 'IMAGE', imageHash: img.hash, scaleMode: 'FILL' }]
  return r
}

/** 컴포넌트를 box 안에 맞춰 가운데 놓은 썸네일 (인스턴스) */
function thumb(comp, boxW, boxH) {
  const f = own(figma.createFrame())
  f.name = '썸네일'
  f.resize(boxW, boxH)
  f.fills = [solid(C.thumb)]
  f.cornerRadius = 12
  f.clipsContent = true
  const inst = own(comp.createInstance())
  const s = Math.min((boxW - 20) / comp.width, (boxH - 20) / comp.height, 1)
  inst.rescale(Math.max(s, 0.01))
  inst.x = Math.round((boxW - inst.width) / 2)
  inst.y = Math.round((boxH - inst.height) / 2)
  f.appendChild(inst)
  return f
}

function missingBox(name, w, h) {
  const r = own(figma.createFrame())
  r.name = '빠진 그림 · ' + name
  r.resize(Math.max(w, 60), Math.max(h, 40))
  r.fills = [solid(C.red[0], 0.7)]
  r.strokes = [solid(C.red[1])]
  r.strokeWeight = 2
  r.dashPattern = [8, 6]
  r.cornerRadius = 8
  const t = text('없음\n' + name, { size: Math.max(12, Math.min(28, w / 10)), bold: true, color: C.red[1] })
  t.x = 6
  t.y = 6
  r.appendChild(t)
  return r
}

function shorten(str, n) {
  const s = (str || '').replace(/\s+/g, ' ').trim()
  return s.length > n ? s.slice(0, n) + '…' : s
}

// ── 장면 정보 ─────────────────────────────────────────────────────────────────
function sceneStatus(s) {
  if (s.layered) return 'layered'
  if (s.picture) return 'picture'
  return 'none'
}
const STATUS = {
  layered: { label: '레이어 장면', colors: C.green },
  picture: { label: '완성 그림', colors: C.blue },
  none: { label: '그림 없음 · 임시 판', colors: C.gray },
}

/** 대사 칸의 "언제 · 누가"에서 처음 말하는 아이 — 여 · 남 · 둘 */
function firstSpeaker(s) {
  const who = (s.dialogue && s.dialogue.who) || ''
  const after = who.indexOf('·') >= 0 ? who.slice(who.indexOf('·') + 1) : who
  const m = after.match(/[여남둘]/)
  if (!m) return null
  return m[0] === '여' ? 'girl' : m[0] === '남' ? 'boy' : 'both'
}

/** 따라 말할 문장이 큰 글씨로 나오는 장면 (문장 시범 10 · 13 — 마지막 따옴표가 만 5세 문장) */
function bigLineOf(s) {
  if (!/^(10|13)b?$/.test(s.key)) return null
  const lines = (s.dialogue && s.dialogue.lines) || []
  return lines.length > 1 ? lines[lines.length - 1] : null
}

/** 진행 — 09까지 연습 · 10 ~ 12 문장 1 · 13부터 문장 2 */
function progressOf(s) {
  const n = parseInt(s.key, 10)
  if (n >= 13) return 2
  if (n >= 10) return 1
  return 0
}

// ── 페이지 · 섹션 ─────────────────────────────────────────────────────────────
async function findPage(job, opts) {
  const key = opts.onePage ? 'all' : job.id
  const name = opts.onePage ? 'P-05 장면 · 에셋' : 'P-05 · ' + job.label
  let page = figma.root.children.find((p) => p.getPluginData('mdvPage') === key)
  if (!page) page = figma.root.children.find((p) => p.name === name)
  if (!page) {
    // 첫 페이지(페이지 1)는 건드리지 않고 그 바로 뒤부터 — 이미 만든 정리 페이지가 있으면 그 뒤에
    page = figma.createPage()
    page.name = name
    const pages = figma.root.children
    let at = 1
    for (let i = 1; i < pages.length; i++) if (pages[i] !== page && pages[i].getPluginData('mdvPage')) at = i + 1
    figma.root.insertChild(Math.min(at, pages.length - 1), page)
  }
  page.setPluginData('mdvPage', key)
  await page.loadAsync()
  return page
}

const LEGACY_ROOTS = /^(한눈에 보기|발화 시나리오별|에셋 목록|원본 컴포넌트|화면별|화면 공통 에셋)/
let backupPage = null
let backupX = 0
function toBackup(node, label) {
  if (!backupPage) throw new Error('백업 페이지가 준비되지 않았습니다')
  backupPage.appendChild(node)
  node.name = '[이전] ' + label
  node.x = backupX
  node.y = 0
  backupX += Math.ceil(node.width) + 300
}
/** 예전 판 덩어리가 하나라도 있으면 백업 페이지를 (맨 뒤에) 준비한다 */
async function prepareBackup(page) {
  const need = page.children.some((sec) => sec.type === 'SECTION' && sec.getPluginData('mdvRole') && sec.children.some((c) => !isOurs(c) && c.type === 'FRAME' && LEGACY_ROOTS.test(c.name)))
  if (!need || backupPage) return
  backupPage = figma.createPage()
  backupPage.name = '이전 정리본 (백업)'
  backupX = 0
}

/** 플러그인이 만든 섹션 — 있으면 우리 것만 비우고(자리는 그대로) · 없으면 새로 */
function takeSection(page, job, role, name) {
  const key = job.id + ':' + role
  let sec = page.children.find((n) => n.getPluginData('mdvRole') === key)
  const isNew = !sec
  if (!sec) {
    sec = figma.createSection()
    page.appendChild(sec)
    sec.setPluginData('mdvRole', key)
  }
  sec.name = name
  for (const child of sec.children.slice()) {
    if (isOurs(child)) removeOurs(page, child)
    // 표시가 없던 예전 판이 그린 덩어리 — 사람이 섞어 넣은 것을 가려낼 수 없어 지우지 않고 통째로 백업 페이지로
    else if (child.type === 'FRAME' && LEGACY_ROOTS.test(child.name)) toBackup(child, sec.name)
    else keepOnPage(page, child)
  }
  return { sec, isNew }
}

function fitSection(sec, content) {
  content.x = 100
  content.y = 120
  sec.resizeWithoutConstraints(Math.ceil(content.width + 200), Math.ceil(content.height + 220))
}

/**
 * 섹션을 위에서 아래로 놓는다 — 다시 돌려 내용이 길어지면 아래 섹션을 밀어 겹치지 않게.
 * 사람이 옮겨 둔 섹션(마지막으로 놓은 자리와 다름)은 그 자리 그대로. 자리 기록이 없는 예전 섹션은 같은 줄(x)에 있으면 안 옮긴 것으로 본다
 */
function placeSections(sections, x0) {
  const pos = (sec) => Math.round(sec.x) + ',' + Math.round(sec.y)
  const auto = sections.filter((it) => {
    const last = it.sec.getPluginData('mdvPos')
    return it.isNew || (last ? last === pos(it.sec) : Math.round(it.sec.x) === x0)
  })
  if (!auto.length) return
  // 전에 놓은 줄이 있으면 그 줄(x)을 그대로 쓴다 — 직업을 골라서 돌리면 순서(x0)가 달라진다
  const placed = auto.find((it) => !it.isNew && it.sec.getPluginData('mdvPos'))
  let x = placed ? Math.round(placed.sec.x) : x0
  // 이 줄이 다른 것과 겹치면 페이지 오른쪽 빈 곳으로 비킨다.
  //   새로 놓는 줄은 무엇과도 · 이미 있던 줄은 다른 직업의 섹션하고만 견준다 (옆에 붙여 둔 메모 때문에 줄째 옮겨 다니지 않게)
  const mine = new Set(sections.map((it) => it.sec))
  const others = auto[0].sec.parent.children.filter((n) => !mine.has(n) && n.visible !== false)
  const anyNew = auto.some((it) => it.isNew)
  const w = Math.max(...auto.map((it) => it.sec.width))
  const h = auto.reduce((sum, it) => sum + Math.ceil(it.sec.height) + 300, 0)
  const hit = (n) => n.x < x + w && n.x + n.width > x && n.y < h && n.y + n.height > 0
  if (others.some((n) => (anyNew || n.getPluginData('mdvRole')) && hit(n))) {
    x = Math.ceil(others.reduce((m, n) => Math.max(m, n.x + n.width), 0)) + 1000
  }
  let y = 0
  for (const { sec } of auto) {
    sec.x = x
    sec.y = y
    sec.setPluginData('mdvPos', pos(sec))
    y += Math.ceil(sec.height) + 300
  }
}

// ── 직업 하나 ─────────────────────────────────────────────────────────────────
async function buildJob(msg) {
  const job = msg.job
  // 그림은 먼저 'image' 메시지로 하나씩 받아 STORE에 넣어 두었다 (한 번에 넘기면 수십 MB라)
  const images = {} // 그림 이름 → { hash, w, h, panel?, box? }
  for (const a of job.assets) if (STORE[job.id + '/' + a.name]) images[a.name] = STORE[job.id + '/' + a.name]
  const pictures = {} // 장면 번호 → { hash, w, h, panel? }
  for (const p of job.pictures) if (STORE[job.id + '/scene/' + p.name]) pictures[p.name] = STORE[job.id + '/scene/' + p.name]
  const ui = {} // sky · logo · star → { hash, w, h }
  for (const k of ['sky', 'logo', 'star']) if (STORE['ui/' + k]) ui[k] = STORE['ui/' + k]
  const opts = msg.opts
  const stamp = msg.stamp

  const page = await findPage(job, opts)

  // 1) 컴포넌트 — 있던 것은 안만 바꿔 다시 쓴다 (다른 곳의 인스턴스가 끊기지 않게). 섹션을 비우기 전에 페이지로 빼 둔다
  await prepareBackup(page)
  const { existing, stray } = collectComps(page, job.id + '/')
  strayNow = stray

  const used = new Set()
  const takeComp = (key, name) => {
    let comp = existing.get(key)
    if (!comp) {
      comp = figma.createComponent()
      comp.setPluginData('mdvAsset', key)
    }
    used.add(key)
    comp.name = name
    emptyComp(page, comp)
    own(comp)
    return comp
  }
  const imageComp = (key, name, img, description) => {
    const comp = takeComp(key, name)
    comp.resizeWithoutConstraints(img.w, img.h)
    comp.fills = [{ type: 'IMAGE', imageHash: img.hash, scaleMode: 'FILL' }]
    comp.clipsContent = false
    comp.description = description
    return comp
  }

  const comps = {} // 그림 이름 → 컴포넌트
  for (const a of job.assets) {
    const img = images[a.name]
    if (!img) continue
    comps[a.name] = imageComp(job.id + '/' + a.name, a.name, img, a.file + '\n' + (a.usedIn.length ? '쓰는 장면: ' + a.usedIn.join(' · ') : '아직 안 쓰는 그림'))
  }
  const picComps = {}
  for (const p of job.pictures) {
    const img = pictures[p.name]
    if (!img) continue
    picComps[p.name] = imageComp(job.id + '/scene/' + p.name, p.name, img, p.file + '\n완성 장면 그림')
  }

  // 2) 전체 화면 (장면마다 1920×1080 컴포넌트)
  const screens = {}
  if (opts.overview || opts.scenarios) {
    for (const s of job.scenes) {
      const comp = takeComp(job.id + '/screen/' + s.key, s.id + ' 전체 화면')
      buildScreen(comp, job, s, comps, picComps, images, pictures, ui)
      screens[s.key] = comp
    }
  }
  const orphans = [...existing.entries()].filter((e) => !used.has(e[0]) && !stray.has(e[1])).map((e) => e[1])

  // 3) 섹션
  const sections = []
  let stats = null
  if (opts.overview) {
    const r = buildOverview(page, job, screens, stamp)
    stats = r.stats
    sections.push(r.section)
  }
  if (opts.scenarios) sections.push(buildScenarios(page, job, screens, comps, images))
  if (opts.library) sections.push(buildLibrary(page, job, comps, picComps, images, pictures, stamp))
  sections.push(buildComponents(page, job, comps, picComps, opts.scenarios ? [] : Object.values(screens), orphans))

  // 새 섹션은 그 직업 줄에서 위에서 아래로 (옮겨 둔 섹션은 그 자리 그대로)
  placeSections(sections, opts.onePage ? msg.index * COLUMN_GAP : 0)

  if (!stats) {
    stats = { layered: 0, picture: 0, none: 0, missing: 0 }
    for (const s of job.scenes) {
      stats[sceneStatus(s)]++
      if (s.missing.length) stats.missing++
    }
  }
  return { page, sections: sections.map((s) => s.sec), stats, orphans: orphans.length }
}

// ── 전체 화면 (P-05 화면을 1920×1080 그대로) ───────────────────────────────────
function buildScreen(comp, job, s, comps, picComps, images, pictures, ui) {
  comp.resizeWithoutConstraints(1920, 1080)
  comp.clipsContent = true
  comp.fills = ui.sky
    ? [solid('#6ED2FE'), { type: 'IMAGE', imageHash: ui.sky.hash, scaleMode: 'FILL' }]
    : [solid('#6ED2FE')]
  comp.description = s.id + ' — ' + (s.desc || '') + '\n앱의 P-05 화면(P05Speak.tsx · p05.css)을 옮겨 그린 것 · 움직임 · [← 뒤로] 버튼은 빠져 있다'

  // 로고 · 별
  if (ui.logo) {
    const w = 340
    const r = imageRect('로고', ui.logo, w, (w * ui.logo.h) / ui.logo.w)
    r.x = 790
    r.y = -27
    comp.appendChild(r)
  }
  if (ui.star) {
    const w = 78
    const r = imageRect('별', ui.star, w, (w * ui.star.h) / ui.star.w)
    r.x = 1791
    r.y = 255
    r.rotation = 14 // 피그마 회전은 반시계가 + — CSS rotate(-14deg)와 같은 쪽
    comp.appendChild(r)
  }

  // 제목 (강조 낱말 밑에 분홍 붓질) · 안내 한 줄
  const title = stack('제목', 'HORIZONTAL', { align: 'MAX' })
  const tOpt = { size: 80, font: FONT_UI, color: NAVY, lineHeightPx: 96 }
  if (job.title.before) title.appendChild(text(job.title.before, tOpt))
  const em = own(figma.createFrame())
  em.name = '강조'
  em.fills = []
  em.clipsContent = false
  const emText = text(job.title.em, tOpt)
  const mark = own(figma.createRectangle())
  mark.name = '분홍 붓질'
  mark.resize(emText.width + 52, 44)
  mark.x = -26
  mark.y = 57
  mark.cornerRadius = 22
  mark.fills = [solid('#FDBED4')]
  em.resize(emText.width, emText.height)
  em.appendChild(mark)
  em.appendChild(emText)
  title.appendChild(em)
  if (job.title.after) title.appendChild(text(job.title.after, tOpt))
  comp.appendChild(title)
  title.x = Math.round((1920 - title.width) / 2)
  title.y = 50

  const sub = text('먼저 듣고, 따라 말해 봐요', { size: 36, font: FONT_DISPLAY, color: NAVY, lineHeightPx: 44 })
  comp.appendChild(sub)
  sub.x = Math.round((1920 - sub.width) / 2)
  sub.y = 150

  // 흰 카드
  const big = bigLineOf(s)
  const fh = big ? FRAME_H_BIG : FRAME_H
  const card = own(figma.createFrame())
  card.name = '카드'
  card.resize(1610, 706)
  card.x = 155
  card.y = 214
  card.cornerRadius = 46
  card.fills = [solid(C.white)]
  card.effects = [shadow(10, 34, '#25A0FF', 0.28)]
  card.clipsContent = false
  comp.appendChild(card)

  // 그림 칸 (+ 위로 138px — 튀어나온 머리 · 로켓 끝) — 양옆 · 아래에서 자른다 (아래 모서리 둥글게)
  const art = own(figma.createFrame())
  art.name = '그림 칸 · ' + s.id
  art.resize(FRAME_W, fh + POP)
  art.x = 42
  art.y = 84 - POP
  art.fills = []
  art.clipsContent = true
  art.bottomLeftRadius = 30
  art.bottomRightRadius = 30
  card.appendChild(art)
  fillArt(art, s, comps, picComps, images, pictures, fh)

  // 직업 알약 · 진행
  const pill = stack('직업', 'HORIZONTAL', { pad: [0, 34, 0, 34], fill: '#CDB3FC', radius: 32 })
  pill.primaryAxisAlignItems = 'CENTER'
  pill.counterAxisAlignItems = 'CENTER'
  pill.appendChild(text(job.label, { size: 36, font: FONT_UI, color: NAVY }))
  pill.counterAxisSizingMode = 'FIXED'
  pill.resize(Math.max(289, pill.width), 64)
  pill.minWidth = 289
  card.appendChild(pill)
  pill.x = 67
  pill.y = 12

  const prog = progressOf(s)
  const progress = stack('진행', 'HORIZONTAL', { gap: 50, align: 'CENTER' })
  const dots = stack('점', 'HORIZONTAL', { gap: 14 })
  for (let i = 1; i <= 2; i++) {
    const d = own(figma.createEllipse())
    d.resize(27, 27)
    d.fills = [solid(prog >= i ? '#0477F8' : '#D9DDE5')]
    dots.appendChild(d)
  }
  progress.appendChild(dots)
  progress.appendChild(text(prog === 0 ? '연습' : '문장 ' + prog + ' / 2', { size: 38, font: FONT_UI, color: NAVY }))
  card.appendChild(progress)
  progress.x = 1610 - 69 - progress.width
  progress.y = 20 + (48 - progress.height) / 2

  // 진행 바 (칸 아래쪽 · 칸 일곱)
  const bar = stack('진행 바', 'HORIZONTAL', { gap: 10, width: FRAME_W - 88 })
  for (let i = 0; i < 7; i++) {
    const seg = own(figma.createRectangle())
    seg.resize(10, 12)
    seg.cornerRadius = 6
    seg.fills = [solid('#E8DEFC', 0.85)]
    bar.appendChild(seg)
    seg.layoutGrow = 1
  }
  card.appendChild(bar)
  bar.x = 42 + 44
  bar.y = 84 + fh - 18 - 12

  // 말풍선 (첫 대사) — 테두리 색 · 꼬리 = 말하는 아이
  const lines = (s.dialogue && s.dialogue.lines) || []
  if (lines.length) {
    const line = lines[0]
    const who = firstSpeaker(s)
    const color = who ? WHO_COLOR[who] : C.white
    const long = line.replace(/\s/g, '').length > SUBTITLE_LONG_CHARS
    const maxW = long ? 1290 : 1240
    const bubble = stack('말풍선', 'HORIZONTAL', { pad: long ? [10, 40, 12, 40] : [13, 56, 15, 56], fill: C.white, radius: long ? 40 : 48 })
    bubble.primaryAxisAlignItems = 'CENTER'
    bubble.strokes = [solid(color)]
    bubble.strokeWeight = 4
    bubble.strokeAlign = 'INSIDE'
    bubble.effects = [shadow(6, 18, '#1E1450', 0.25)]
    const t = text(line, { size: long ? 38 : 48, font: FONT_UI, color: NAVY, lineHeightPx: long ? 50 : 62, align: 'CENTER' })
    bubble.appendChild(t)
    const padX = long ? 80 : 112
    if (bubble.width > maxW) {
      t.textAutoResize = 'HEIGHT'
      t.resize(maxW - padX, t.height)
      t.textAutoResize = 'HEIGHT'
    }
    const bx = 42 + (FRAME_W - bubble.width) / 2
    const by = 84 + fh - 4 - bubble.height
    // 꼬리 — 말하는 아이의 머리 쪽 (둘이 같이면 꼬리 없이 보라 테두리만)
    const def = s.layered
    if (who === 'girl' || who === 'boy') {
      const cx = def && def.cast && def.cast[who] !== undefined ? def.cast[who] : CAST_CX[who]
      const tail = own(figma.createPolygon())
      tail.name = '꼬리'
      tail.pointCount = 3
      tail.resize(70, 50)
      tail.fills = [solid(C.white)]
      tail.strokes = [solid(color)]
      tail.strokeWeight = 4
      tail.x = Math.min(bx + bubble.width - 110, Math.max(bx + 40, 42 + cx * FRAME_W - 35))
      tail.y = by - 46
      card.appendChild(tail)
    }
    card.appendChild(bubble)
    bubble.x = bx
    bubble.y = by
  }

  // 큰 글씨 — 따라 말할 문장 (문장 시범)
  if (big) {
    const t = text(big, { size: 82, font: FONT_UI, color: NAVY, align: 'CENTER' })
    card.appendChild(t)
    t.x = (1610 - t.width) / 2
    t.y = 575 + (112 - t.height) / 2
  }

  // 마이크 알약 (누르지 않는 상태 표시)
  const child = /^06/.test(s.key)
  const mic = own(figma.createFrame())
  mic.name = '마이크 알약'
  mic.resize(652, 122)
  mic.x = 634
  mic.y = 935
  mic.cornerRadius = 61
  mic.fills = [
    {
      type: 'GRADIENT_LINEAR',
      gradientTransform: [[0, 1, 0], [-1, 0, 1]],
      gradientStops: [
        { position: 0, color: { r: 1, g: 1, b: 1, a: 1 } },
        { position: 0.45, color: { r: 1, g: 1, b: 1, a: 1 } },
        { position: 1, color: { r: 0.886, g: 0.929, b: 0.984, a: 1 } },
      ],
    },
  ]
  mic.effects = [shadow(8, 22, '#25A0FF', 0.35)]
  mic.opacity = child ? 1 : 0.86
  comp.appendChild(mic)
  const micText = text(child ? '지금 말해요!' : '먼저 들어 봐요', { size: child ? 60 : 52, font: FONT_UI, color: child ? NAVY : '#5B6A8A' })
  mic.appendChild(micText)
  micText.x = 70
  micText.y = (122 - micText.height) / 2
  const icon = own(figma.createEllipse())
  icon.name = '마이크'
  icon.resize(100, 100)
  icon.x = 652 - 24 - 100
  icon.y = 11
  icon.fills = [solid(child ? '#F6575A' : '#B8C3D9')]
  mic.appendChild(icon)
}

/** 그림 칸 채우기 — 레이어 장면(겹침) · 완성 그림 · 임시 판 */
function fillArt(art, s, comps, picComps, images, pictures, fh) {
  if (s.layered) return composeLayered(art, s.layered, comps, images)
  if (s.picture && picComps[s.picture]) {
    const comp = picComps[s.picture]
    const pic = pictures[s.picture]
    const inst = own(comp.createInstance())
    if (pic.panel) {
      // 튀어나오는 그림 — 판을 칸 폭에 맞추고 판 위 끝을 칸 위 끝에
      const k = FRAME_W / (pic.panel.right - pic.panel.left)
      inst.rescale(k)
      inst.x = -pic.panel.left * k
      inst.y = POP - pic.panel.top * k
    } else {
      // 꽉 찬 그림 — 칸을 덮고 가운데보다 살짝 위 기준
      const k = Math.max(FRAME_W / comp.width, fh / comp.height)
      inst.rescale(k)
      inst.x = (FRAME_W - inst.width) / 2
      inst.y = POP + (fh - inst.height) * 0.4
    }
    art.appendChild(inst)
    return
  }
  // 임시 판
  const ph = own(figma.createFrame())
  ph.name = '임시 판'
  ph.resize(FRAME_W, fh)
  ph.y = POP
  ph.fills = [solid('#E9EDF5')]
  ph.bottomLeftRadius = 30
  ph.bottomRightRadius = 30
  art.appendChild(ph)
  const id = text(s.id, { size: 64, bold: true, color: '#8C97AD' })
  const desc = text(s.desc || '', { size: 30, color: '#8C97AD', lineHeight: 140, align: 'CENTER' })
  const tag = text('임시 판 · 그림이 오면 바뀝니다', { size: 24, bold: true, color: '#AAB3C5' })
  ph.appendChild(id)
  ph.appendChild(desc)
  desc.textAutoResize = 'HEIGHT'
  desc.resize(FRAME_W - 240, desc.height)
  desc.textAutoResize = 'HEIGHT'
  ph.appendChild(tag)
  id.x = (FRAME_W - id.width) / 2
  id.y = 90
  desc.x = 120
  desc.y = 190
  tag.x = (FRAME_W - tag.width) / 2
  tag.y = fh - 110
}

/**
 * 레이어 장면을 앱과 같은 계산으로 겹친다 (P05Speak.tsx LayeredArt · Sprite · Props).
 *   판 왼쪽 위 = 그림 칸 왼쪽 위 · 판 폭 = 칸 폭(1526)
 *   인물: 키 = BODY_H × scale × 판 높이 · 머리 가운데 = cast × 칸 폭 · 발끝 = FEET × 판 높이
 *   소품: 배경 그림 픽셀 기준 가운데(cx · cy) · 폭(w)
 */
function composeLayered(art, def, comps, images) {
  const bg = images[def.bg]
  const panel = bg && bg.panel
  if (!bg || !comps[def.bg] || !panel) {
    const m = missingBox(def.bg, 400, 120)
    m.x = 40
    m.y = POP + 40
    art.appendChild(m)
    return
  }
  const k = FRAME_W / (panel.right - panel.left)
  const panelH = (panel.bottom - panel.top) * k
  const items = [] // { name, comp, x, y, w, h, opacity } — 판 왼쪽 위 기준

  const propItem = (p) => {
    const img = p.img || p.name
    const comp = comps[img]
    const w = p.w * k
    const h = comp ? (w * comp.height) / comp.width : w * 0.6
    return { name: img, comp, x: (p.cx - panel.left) * k - w / 2, y: (p.cy - panel.top) * k - h / 2, w, h }
  }
  const spriteItem = (who) => {
    const name = def[who]
    if (!name) return null
    const comp = comps[name]
    const box = images[name] && images[name].box
    const cx = (def.cast && def.cast[who] !== undefined ? def.cast[who] : CAST_CX[who]) * FRAME_W
    const scale = def.scale && def.scale[who] !== undefined ? def.scale[who] : 1
    if (!comp || !box) return { name, comp: null, x: cx - 120, y: (FEET - BODY_H) * panelH, w: 240, h: BODY_H * panelH }
    const sc = (BODY_H * scale * panelH) / (box.bottom - box.top)
    return { name, comp, x: cx - box.headCx * sc, y: FEET * panelH - box.bottom * sc, w: box.width * sc, h: box.height * sc }
  }

  // 배경 → 인물 뒤 소품 → 인물 → 인물 앞 소품 (마이크 · 창 · 띵 · front · from — p05.css의 쌓는 순서)
  items.push({ name: def.bg, comp: comps[def.bg], x: -panel.left * k, y: -panel.top * k, w: bg.w * k, h: bg.h * k })
  const props = def.props || []
  const front = (p) => p.fx === 'mic' || p.fx === 'window' || p.fx === 'ding' || p.front || p.from
  for (const p of props) if (!front(p)) items.push(propItem(p))
  for (const who of ['girl', 'boy', 'pair']) {
    const it = spriteItem(who)
    if (it) items.push(it)
  }
  if (def.launch) items.push(propItem({ name: 'prop-launch-rocket', cx: def.launch.cx, cy: def.launch.cy, w: def.launch.w }))
  if (def.burst) items.push(propItem({ name: 'prop-sparkle', cx: def.burst.cx, cy: def.burst.cy - def.burst.w * 0.45, w: def.burst.w * 0.28 }))
  for (const p of props) {
    if (!front(p)) continue
    const it = propItem(p.fx === 'mic' && def.micOn ? Object.assign({}, p, { img: (p.img || p.name) + '-glow' }) : p)
    if (p.fx === 'ding') it.opacity = 0.5 // 띵 때만 보이는 글자
    items.push(it)
  }

  for (const it of items) {
    let node
    if (it.comp) {
      node = own(it.comp.createInstance())
      node.rescale(Math.max(it.w / it.comp.width, 0.01))
    } else {
      node = missingBox(it.name, it.w, it.h)
    }
    node.x = it.x
    node.y = it.y + POP
    if (it.opacity !== undefined) node.opacity = it.opacity
    art.appendChild(node)
  }

  // 목소리 게이지 (앱이 그린다 — 자리 · 찬 정도만)
  if (def.gauge !== undefined) {
    const g = def.gaugeBox
    const gx = g ? (g.cx - g.w / 2 - panel.left) * k : FRAME_W - 130
    const gy = g ? (g.top - panel.top) * k : panelH * 0.08
    const gw = g ? g.w * k : 90
    const gh = g ? (g.bottom - g.top) * k : panelH * 0.8
    const tube = own(figma.createRectangle())
    tube.name = '목소리 게이지 (앱이 그림)'
    tube.resize(gw, gh)
    tube.x = gx
    tube.y = gy + POP
    tube.cornerRadius = gw / 2
    tube.fills = [solid(C.white, 0.7)]
    tube.strokes = [solid(def.gaugeShine ? '#F59E0B' : C.violet)]
    tube.strokeWeight = def.gaugeShine ? 6 : 4
    art.appendChild(tube)
    if (def.gauge > 0) {
      const fillH = Math.max(gh * def.gauge, gw)
      const lvl = own(figma.createRectangle())
      lvl.name = '게이지 찬 정도 ' + def.gauge
      lvl.resize(gw, fillH)
      lvl.x = gx
      lvl.y = gy + gh - fillH + POP
      lvl.cornerRadius = gw / 2
      lvl.fills = [solid('#A78BFA')]
      art.appendChild(lvl)
    }
  }
}

// ── 1. 한눈에 보기 ────────────────────────────────────────────────────────────
function buildOverview(page, job, screens, stamp) {
  const { sec, isNew } = takeSection(page, job, 'overview', '① 한눈에 보기 · ' + job.label)
  const root = stack('한눈에 보기 · ' + job.label, 'VERTICAL', { gap: 40, width: OVERVIEW_W })

  const stats = { layered: 0, picture: 0, none: 0, missing: 0 }
  for (const s of job.scenes) {
    stats[sceneStatus(s)]++
    if (s.missing.length) stats.missing++
  }
  appendFill(root, text('P-05 [발화] · ' + job.label + ' (' + job.id + ')', { size: 64, bold: true }))
  const legend = stack('요약', 'HORIZONTAL', { gap: 12, align: 'CENTER' })
  legend.appendChild(chip('장면 ' + job.scenes.length, C.gray, 20))
  legend.appendChild(chip('레이어 장면 ' + stats.layered, C.green, 20))
  if (stats.picture) legend.appendChild(chip('완성 그림 ' + stats.picture, C.blue, 20))
  legend.appendChild(chip('그림 없음 ' + stats.none, C.gray, 20))
  if (stats.missing) legend.appendChild(chip('빠진 그림이 있는 장면 ' + stats.missing, C.red, 20))
  const unused = job.assets.filter((a) => !a.usedIn.length).length
  legend.appendChild(chip('에셋 ' + job.assets.length + (unused ? ' · 아직 안 씀 ' + unused : ''), unused ? C.orange : C.gray, 20))
  root.appendChild(legend)
  appendFill(
    root,
    text(
      stamp + ' 저장소에서 가져옴 · 장면 구성 kiosk/src/renderer/p05/script.ts · 대사 docs/P05_SCENARIO.md · 그림 kiosk/src/renderer/assets/p05/\n' +
        '흐름 순서대로 장면마다 전체 화면(1920×1080)을 작게 — 크게 보려면 아래 ② 발화 시나리오별. 테두리: 초록 = 레이어 장면 · 회색 점선 = 그림 없음(앱은 임시 판) · 빨강 = 빠진 그림.',
      { size: 22, color: C.sub, lineHeight: 150 },
    ),
  )

  const grid = stack('흐름', 'HORIZONTAL', { gap: 32, rowGap: 40, wrap: true, width: OVERVIEW_W })
  for (const s of job.scenes) {
    const status = sceneStatus(s)
    const card = stack(s.id, 'VERTICAL', { gap: 10, width: 480 })
    const screen = screens[s.key]
    if (screen) {
      const frame = own(figma.createFrame())
      frame.name = '화면'
      frame.resize(480, 270)
      frame.cornerRadius = 10
      frame.clipsContent = true
      frame.strokes = [solid(s.missing.length ? C.red[1] : status === 'layered' ? '#22C55E' : C.faint)]
      frame.strokeWeight = s.missing.length || status === 'layered' ? 4 : 3
      if (status === 'none' && !s.missing.length) frame.dashPattern = [10, 8]
      frame.strokeAlign = 'INSIDE'
      const inst = own(screen.createInstance())
      inst.rescale(MINI)
      frame.appendChild(inst)
      card.appendChild(frame)
    }
    const head = stack('제목', 'HORIZONTAL', { gap: 8, align: 'CENTER' })
    head.appendChild(text(s.id, { size: 24, bold: true }))
    head.appendChild(chip(STATUS[status].label, STATUS[status].colors, 13))
    if (s.missing.length) head.appendChild(chip('빠짐 ' + s.missing.length, C.red, 13))
    card.appendChild(head)
    const first = s.dialogue && s.dialogue.lines.length ? '“' + s.dialogue.lines[0] + '”' : shorten(s.desc, 40)
    appendFill(card, text(shorten(first, 46), { size: 16, color: C.sub }))
    grid.appendChild(card)
  }
  root.appendChild(grid)
  sec.appendChild(root)
  fitSection(sec, root)
  return { section: { sec, isNew }, stats }
}

// ── 2. 발화 시나리오별 ────────────────────────────────────────────────────────
function buildScenarios(page, job, screens, comps, images) {
  const { sec, isNew } = takeSection(page, job, 'scenarios', '② 발화 시나리오별 · ' + job.label)
  const W = 1920 + 60 + DETAIL_W + 80
  const root = stack('발화 시나리오별 · ' + job.label, 'VERTICAL', { gap: 60, width: W })
  appendFill(root, text('발화 시나리오별 — 전체 화면 · 대사 · 쓰인 에셋 (' + job.label + ')', { size: 56, bold: true }))
  appendFill(
    root,
    text(
      '왼쪽 = 그 장면의 키오스크 전체 화면 (앱 화면을 옮겨 그린 컴포넌트 · 말풍선은 첫 대사 · 움직임은 빠짐 · "띵!" 글자는 반투명) · 오른쪽 = 대사 · 장면 설명 · 그 장면에 쓰인 에셋 · 구성 값(script.ts layered).',
      { size: 22, color: C.sub, lineHeight: 150 },
    ),
  )

  for (const s of job.scenes) {
    const status = sceneStatus(s)
    const row = stack(s.id, 'HORIZONTAL', {
      gap: 60,
      pad: 40,
      fill: C.white,
      radius: 28,
      stroke: s.missing.length ? C.red[1] : C.line,
      strokeWeight: s.missing.length ? 3 : 1,
    })
    if (screens[s.key]) place(row, screens[s.key])

    // 오른쪽 설명 — 왼쪽 전체 화면(1920×1080)과 같은 눈높이로 보이게 글씨 · 썸네일을 크게
    const detail = stack('설명', 'VERTICAL', { gap: 28, width: DETAIL_W })
    const head = stack('제목', 'HORIZONTAL', { gap: 18, align: 'CENTER' })
    head.appendChild(text(s.id, { size: 104, bold: true }))
    head.appendChild(chip(STATUS[status].label, STATUS[status].colors, 30))
    if (s.layered && s.picture) head.appendChild(chip('완성 그림도 있음', C.blue, 30))
    if (s.missing.length) head.appendChild(chip('빠진 그림 ' + s.missing.length, C.red, 30))
    detail.appendChild(head)

    const label = (str) => appendFill(detail, text(str, { size: 26, bold: true, color: C.faint }))
    const d = s.dialogue
    if (d && (d.lines.length || d.who)) {
      label('대사 · ' + d.who)
      appendFill(detail, text(d.lines.length ? d.lines.map((l) => '“' + l + '”').join('\n') : shorten(d.raw, 200), { size: 46, lineHeight: 135 }))
    }
    if (s.desc) {
      label('장면')
      appendFill(detail, text(s.desc, { size: 32, color: C.sub, lineHeight: 145 }))
    }

    const uses = s.uses || []
    label('쓰인 에셋 ' + uses.length + (uses.length ? '' : ' — 레이어 장면이 아님'))
    if (uses.length) {
      const wrap = stack('쓰인 에셋', 'HORIZONTAL', { gap: 24, rowGap: 28, wrap: true, width: DETAIL_W })
      for (const name of uses) {
        const card = stack(name, 'VERTICAL', { gap: 6, width: 320 })
        if (comps[name]) card.appendChild(thumb(comps[name], 320, 300))
        else card.appendChild(missingBox(name, 320, 300))
        appendFill(card, text(name, { size: 24, bold: true, color: comps[name] ? C.ink : C.red[1] }))
        const cat = CAT_LABEL[catOf(name)]
        appendFill(card, text(comps[name] ? cat + ' · ' + images[name].w + '×' + images[name].h : cat + ' · 아직 없음', { size: 18, color: C.faint }))
        wrap.appendChild(card)
      }
      detail.appendChild(wrap)
    }
    if (s.layered) {
      label('구성 값')
      appendFill(detail, text(recipe(s.layered).join('\n'), { size: 24, color: C.sub, lineHeight: 150 }))
    }
    row.appendChild(detail)
    root.appendChild(row)
  }
  sec.appendChild(root)
  fitSection(sec, root)
  return { sec, isNew }
}

function catOf(name) {
  if (name.indexOf('bg-') === 0) return 'bg'
  if (name.indexOf('girl-') === 0) return 'girl'
  if (name.indexOf('boy-') === 0) return 'boy'
  if (name.indexOf('pair-') === 0) return 'pair'
  if (name.indexOf('prop-') === 0) return 'prop'
  return 'etc'
}

function recipe(def) {
  const out = ['배경  ' + def.bg]
  const cast = def.cast || {}
  const scale = def.scale || {}
  const who = (k, label) => {
    if (!def[k]) return
    let line = label + '  ' + def[k] + '  · 자리 ' + (cast[k] !== undefined ? cast[k] : CAST_CX[k])
    if (scale[k] !== undefined && scale[k] !== 1) line += ' · ×' + scale[k]
    out.push(line)
  }
  who('girl', '여자아이')
  who('boy', '남자아이')
  who('pair', '둘이 같이')
  if (def.props && def.props.length) {
    out.push(
      '소품  ' +
        def.props
          .map((p) => {
            const img = p.img || p.name
            const tags = [p.fx, p.shine && 'shine', p.still && 'still', p.from && 'from', p.front && 'front'].filter(Boolean)
            return (img !== p.name ? p.name + '(' + img + ')' : img) + ' ' + p.cx + '·' + p.cy + ' w' + p.w + (tags.length ? ' [' + tags.join(' ') + ']' : '')
          })
          .join('\n      '),
    )
  }
  if (def.gauge !== undefined) out.push('목소리 게이지  ' + def.gauge + (def.gaugeShine ? ' · 반짝반짝' : ''))
  const fx = []
  if (def.micOn) fx.push('마이크 빛남')
  if (def.burst) fx.push('하이파이브 별')
  if (def.launch) fx.push('로켓 발사')
  if (def.flight) fx.push('우주 비행' + (def.flight.ship ? ' · 눕힌 로켓' : '') + (def.flight.star ? ' · 무지개 별' : ''))
  if (def.hold) fx.push('머무는 시간 ' + def.hold + 'ms')
  if (fx.length) out.push('움직임  ' + fx.join(' · ') + ' (화면 그림에는 빠짐)')
  return out
}

// ── 3. 에셋 목록 ──────────────────────────────────────────────────────────────
function buildLibrary(page, job, comps, picComps, images, pictures, stamp) {
  const { sec, isNew } = takeSection(page, job, 'library', '③ 에셋 목록 · ' + job.label)
  const root = stack('에셋 목록 · ' + job.label, 'VERTICAL', { gap: 56, width: LIB_W })
  appendFill(root, text('에셋 목록 — ' + job.label + ' (' + job.id + ')', { size: 56, bold: true }))
  appendFill(
    root,
    text(
      'kiosk/src/renderer/assets/p05/layers/' + job.id + '/ · 그림 ' + job.assets.length + '장 · ' + stamp + ' 저장소에서 가져옴\n' +
        '카드 이름 = 저장소 파일 이름 · 초록 = 쓰는 장면 · 주황 = 아직 안 쓰는 그림 · 그림은 ④ 원본 컴포넌트의 인스턴스',
      { size: 22, color: C.sub, lineHeight: 150 },
    ),
  )
  for (const cat of CATEGORIES) {
    const items = job.assets.filter((a) => a.category === cat.id && comps[a.name])
    if (!items.length) continue
    root.appendChild(categoryBlock(cat, items.map((a) => assetCard(cat, comps[a.name], images[a.name], a.name, a.usedIn))))
  }
  const pics = job.pictures.filter((p) => picComps[p.name])
  if (pics.length) {
    root.appendChild(
      categoryBlock(PICTURES, pics.map((p) => assetCard(PICTURES, picComps[p.name], pictures[p.name], p.name, null)), 'kiosk/src/renderer/assets/p05/scenes/' + job.id + '/'),
    )
  }
  sec.appendChild(root)
  fitSection(sec, root)
  return { sec, isNew }
}

function categoryBlock(cat, cards, note) {
  const block = stack(cat.label, 'VERTICAL', { gap: 20, width: LIB_W })
  const head = stack('제목', 'HORIZONTAL', { gap: 12, align: 'CENTER' })
  head.appendChild(text(cat.label, { size: 32, bold: true }))
  head.appendChild(text(cards.length + '장' + (note ? ' · ' + note : ''), { size: 20, color: C.faint }))
  block.appendChild(head)
  const row = stack('그림', 'HORIZONTAL', { gap: 24, rowGap: 32, wrap: true, width: LIB_W })
  for (const c of cards) row.appendChild(c)
  block.appendChild(row)
  return block
}

function assetCard(cat, comp, img, name, usedIn) {
  const bw = cat.box[0]
  const bh = cat.box[1]
  const card = stack(name, 'VERTICAL', { gap: 6, width: bw })
  card.appendChild(thumb(comp, bw, bh))
  appendFill(card, text(name, { size: 16, bold: true }))
  appendFill(card, text(img.w + ' × ' + img.h, { size: 12, color: C.faint }))
  if (usedIn) {
    if (usedIn.length) appendFill(card, text((cat.usedLabel || '쓰는 장면') + ' ' + usedIn.join(' · '), { size: 13, color: C.green[1] }))
    else appendFill(card, text('아직 안 쓰는 그림', { size: 13, bold: true, color: C.orange[1] }))
  }
  return card
}

// ── 4. 원본 컴포넌트 ──────────────────────────────────────────────────────────
function buildComponents(page, job, comps, picComps, looseScreens, orphans) {
  const { sec, isNew } = takeSection(page, job, 'components', '④ 원본 컴포넌트 · ' + job.label)
  const root = stack('원본 컴포넌트 · ' + job.label, 'VERTICAL', { gap: 80, width: COMP_W })
  appendFill(root, text('원본 컴포넌트 — ' + job.label + ' (그림 원래 크기 · 이름 = 파일 이름)', { size: 56, bold: true }))
  appendFill(
    root,
    text('①②③의 그림은 모두 여기 컴포넌트의 인스턴스입니다. 플러그인을 다시 돌리면 그림만 새로 바뀌고 컴포넌트는 그대로라, 다른 파일 · 페이지에 놓아 둔 인스턴스도 같이 바뀝니다.', {
      size: 22,
      color: C.sub,
    }),
  )
  const row = (label, list) => {
    if (!list.length) return
    const block = stack(label, 'VERTICAL', { gap: 24, width: COMP_W })
    block.appendChild(text(label + ' · ' + list.length, { size: 32, bold: true }))
    const wrap = stack('컴포넌트', 'HORIZONTAL', { gap: 60, rowGap: 60, wrap: true, width: COMP_W })
    for (const c of list) place(wrap, c)
    block.appendChild(wrap)
    root.appendChild(block)
  }
  for (const cat of CATEGORIES) row(cat.label, job.assets.filter((a) => a.category === cat.id && comps[a.name]).map((a) => comps[a.name]))
  row(PICTURES.label, job.pictures.filter((p) => picComps[p.name]).map((p) => picComps[p.name]))
  row('전체 화면', looseScreens)
  row('저장소에 없는 것 (예전에 가져온 그림 · 장면 — 안 쓰면 지워도 됨)', orphans)
  sec.appendChild(root)
  fitSection(sec, root)
  return { sec, isNew }
}

// ── 유저플로우 화면별 (docs/user-flow/index.html) ─────────────────────────────
// 페이지 "유저플로우 · 화면별" — 페이지 1 바로 뒤. 섹션: ① 한눈에 보기 · ② 화면별(설명 · 이동 표 · 쓰인 에셋 | 캡처 · 스케치) · ③ 화면 공통 에셋 · ④ 원본 컴포넌트
const FLOW = { id: 'flow' }
const FLOW_FOLDERS = [
  { id: 'bg', label: '배경' },
  { id: 'brand', label: '로고 · 글자' },
  { id: 'characters', label: '캐릭터' },
  { id: 'ages', label: '연령 숫자' },
  { id: 'deco', label: '꾸밈 (별 · 구름)' },
]

async function findFlowPage() {
  const name = '유저플로우 · 화면별'
  let page = figma.root.children.find((p) => p.getPluginData('mdvPage') === 'flow')
  if (!page) page = figma.root.children.find((p) => p.name === name)
  if (!page) {
    page = figma.createPage()
    page.name = name
    // 페이지 1은 그대로 — 그 바로 뒤에 (P-05 페이지보다 앞 · 화면 흐름 순서)
    figma.root.insertChild(Math.min(1, figma.root.children.length - 1), page)
  }
  page.setPluginData('mdvPage', 'flow')
  await page.loadAsync()
  return page
}

async function buildFlow(msg) {
  const flow = msg.flow // screens · assets (그림 데이터 없이)
  const stamp = msg.stamp
  const page = await findFlowPage()

  // 컴포넌트 (화면 공통 에셋) — 있던 것은 그림만 바꿔 다시 쓴다
  await prepareBackup(page)
  const { existing, stray } = collectComps(page, 'flow/')
  strayNow = stray
  const used = new Set()
  const comps = {} // 'characters/police-boy.webp' → 컴포넌트
  for (const a of flow.assets) {
    const img = STORE['flow/asset/' + a.rel]
    if (!img) continue
    const key = 'flow/' + a.rel
    let comp = existing.get(key)
    if (!comp) {
      comp = figma.createComponent()
      comp.setPluginData('mdvAsset', key)
    }
    used.add(key)
    comp.name = a.name
    emptyComp(page, comp)
    own(comp)
    comp.resizeWithoutConstraints(img.w, img.h)
    comp.fills = [{ type: 'IMAGE', imageHash: img.hash, scaleMode: 'FILL' }]
    comp.description = a.file + '\n' + (a.usedIn.length ? '쓰는 화면: ' + a.usedIn.join(' · ') : '아직 안 쓰는 그림')
    comps[a.rel] = comp
  }
  const orphans = [...existing.entries()].filter((e) => !used.has(e[0]) && !stray.has(e[1])).map((e) => e[1])
  const figImage = (src) => STORE['flow/fig/' + src]

  const sections = []
  // ① 흐름별 — 사진만 · 분석까지 · 100장 넘은 날 (2026-12-10 사용자) — 한 줄에 7단계씩 꺾어서
  if (flow.paths && flow.paths.length) {
    const { sec, isNew } = takeSection(page, FLOW, 'paths', '① 흐름별 · 사진만 / 분석까지 / 100장 넘은 날')
    const CARD_W = 720
    const CARD_H = 405
    const ARROW_W = 120
    const PER_ROW = 7
    const W = CARD_W * PER_ROW + ARROW_W * (PER_ROW - 1)
    const TONE = { a: { bar: '#F97316', chip: C.orange }, b: { bar: '#2563EB', chip: C.blue }, limit: { bar: '#CA8A04', chip: ['#FEF9C3', '#854D0E'] } }
    const root = stack('흐름별', 'VERTICAL', { gap: 80, width: W + 160 })
    appendFill(root, text('흐름별 — 손님 한 명이 처음부터 끝까지 보는 화면', { size: 64, bold: true }))
    appendFill(root, text(stamp + ' · docs/user-flow/index.html "흐름별로 보기" · 모두 앱 캡처 (P-05 · P-06은 크리에이터 예시) · 화면마다 자세한 설명은 아래 ③ 화면별', { size: 24, color: C.sub }))
    for (const p of flow.paths) {
      const tone = TONE[p.tone] || TONE.b
      const box = stack(p.title, 'VERTICAL', { gap: 36, pad: [56, 80, 64, 80], fill: C.white, radius: 32, stroke: C.line, width: W + 160 })
      box.strokeWeight = 3
      const bar = own(figma.createRectangle())
      bar.name = '색 띠'
      bar.resize(W, 16)
      bar.cornerRadius = 8
      bar.fills = [solid(tone.bar)]
      box.appendChild(bar)
      const head = stack('제목', 'HORIZONTAL', { gap: 24, align: 'CENTER' })
      head.appendChild(text(p.title, { size: 80, bold: true }))
      head.appendChild(chip(p.steps.length + '단계', tone.chip, 32))
      box.appendChild(head)
      if (p.desc) appendFill(box, text(p.desc, { size: 32, color: C.sub, lineHeight: 150 }))
      for (let i = 0; i < p.steps.length; i += PER_ROW) {
        const line = stack('줄 ' + (i / PER_ROW + 1), 'HORIZONTAL', { gap: 0, align: 'MIN' })
        p.steps.slice(i, i + PER_ROW).forEach((st, j) => {
          if (j > 0 || i > 0) {
            const arrow = stack('→', 'HORIZONTAL', { width: ARROW_W, align: 'CENTER' })
            arrow.primaryAxisAlignItems = 'CENTER'
            arrow.resize(ARROW_W, CARD_H)
            arrow.counterAxisSizingMode = 'FIXED'
            arrow.appendChild(text(j === 0 ? '↳' : '→', { size: 72, bold: true, color: tone.bar }))
            line.appendChild(arrow)
          }
          const card = stack((st.code ? st.code + ' ' : '') + st.name, 'VERTICAL', { gap: 14, width: CARD_W })
          const img = st.src ? figImage(st.src) : null
          const pic = own(figma.createRectangle())
          pic.name = st.src || '그림 없음'
          pic.resize(CARD_W, CARD_H)
          pic.cornerRadius = 14
          pic.fills = img ? [solid(C.thumb), { type: 'IMAGE', imageHash: img.hash, scaleMode: st.kind === 'sketch' ? 'FIT' : 'FILL' }] : [solid(C.thumb)]
          pic.strokes = [solid(C.line)]
          pic.strokeWeight = 2
          card.appendChild(pic)
          const nm = stack('이름', 'HORIZONTAL', { gap: 12, align: 'CENTER' })
          nm.appendChild(text(String(i + j + 1), { size: 28, bold: true, color: tone.bar }))
          if (st.code) nm.appendChild(text(st.code, { size: 34, bold: true }))
          nm.appendChild(text(st.name, { size: 34, bold: true, color: C.sub }))
          card.appendChild(nm)
          if (st.note) appendFill(card, text(st.note, { size: 26, color: C.sub, lineHeight: 140 }))
          if (st.kind === 'sketch') card.appendChild(chip('구성 스케치', C.gray, 20))
          line.appendChild(card)
        })
        box.appendChild(line)
      }
      if (p.branches.length) {
        const br = stack('갈림 · 예외', 'VERTICAL', { gap: 12, pad: [28, 36, 28, 36], fill: '#F9FAFB', radius: 18 })
        br.appendChild(text('이럴 때는', { size: 26, bold: true, color: C.faint }))
        for (const b of p.branches) appendFill(br, text('• ' + b, { size: 28, color: C.ink, lineHeight: 145 }))
        appendFill(box, br)
      }
      root.appendChild(box)
    }
    sec.appendChild(root)
    fitSection(sec, root)
    sections.push({ sec, isNew })
  }

  // ② 한눈에 보기
  {
    const { sec, isNew } = takeSection(page, FLOW, 'overview', '② 한눈에 보기 · 유저플로우')
    const W = 480 * 6 + 32 * 5
    const root = stack('한눈에 보기 · 유저플로우', 'VERTICAL', { gap: 40, width: W })
    appendFill(root, text('유저플로우 — 화면별 (v2)', { size: 64, bold: true }))
    appendFill(
      root,
      text(
        stamp + ' 저장소에서 가져옴 · 화면 설명 · 그림 docs/user-flow/index.html · 쓰인 에셋 = 화면 코드(kiosk/src/renderer/screens)가 쓰는 그림\n' +
          '앱 캡처는 흐름도를 만든 때의 모습입니다 (흐름도 shots/ 를 다시 찍으면 바뀜) · P-05 장면은 "P-05 장면 · 에셋" 페이지에 직업별로.',
        { size: 22, color: C.sub, lineHeight: 150 },
      ),
    )
    const grid = stack('흐름', 'HORIZONTAL', { gap: 32, rowGap: 40, wrap: true, width: W })
    for (const s of flow.screens) {
      const card = stack(s.code, 'VERTICAL', { gap: 10, width: 480 })
      const first = s.figures.find((f) => figImage(f.src))
      const box = own(figma.createFrame())
      box.name = '화면'
      box.resize(480, 270)
      box.cornerRadius = 10
      box.clipsContent = true
      box.fills = first
        ? [solid(C.thumb), { type: 'IMAGE', imageHash: figImage(first.src).hash, scaleMode: 'FIT' }]
        : [solid(C.thumb)]
      box.strokes = [solid(C.line)]
      card.appendChild(box)
      const head = stack('제목', 'HORIZONTAL', { gap: 8, align: 'CENTER' })
      head.appendChild(text(s.code, { size: 24, bold: true }))
      if (s.title) head.appendChild(text(s.title, { size: 22, bold: true, color: C.sub }))
      for (const c of s.chips) head.appendChild(chip(c, C.blue, 13))
      card.appendChild(head)
      appendFill(card, text(s.figures.length + '컷 · 쓰인 에셋 ' + s.assets.length, { size: 16, color: C.faint }))
      grid.appendChild(card)
    }
    root.appendChild(grid)
    sec.appendChild(root)
    fitSection(sec, root)
    sections.push({ sec, isNew })
  }

  // ② 화면별 — 왼쪽 설명(고정 폭) · 오른쪽 캡처 · 스케치 (실제 크기)
  {
    const { sec, isNew } = takeSection(page, FLOW, 'screens', '③ 화면별 · 유저플로우')
    const root = stack('화면별 · 유저플로우', 'VERTICAL', { gap: 60 })
    root.appendChild(text('화면별 — 설명 · 이동 · 쓰인 에셋 | 화면 그림', { size: 56, bold: true }))
    for (const s of flow.screens) {
      const row = stack(s.code, 'HORIZONTAL', { gap: 60, pad: 40, fill: C.white, radius: 28, stroke: C.line })
      const detail = stack('설명', 'VERTICAL', { gap: 28, width: DETAIL_W })
      const head = stack('제목', 'HORIZONTAL', { gap: 18, align: 'CENTER' })
      head.appendChild(text(s.code, { size: 104, bold: true }))
      if (s.title) head.appendChild(text(s.title, { size: 64, bold: true, color: C.sub }))
      detail.appendChild(head)
      const tags = stack('표시', 'HORIZONTAL', { gap: 12 })
      for (const c of s.chips) tags.appendChild(chip(c, C.blue, 26))
      for (const c of s.status) tags.appendChild(chip(c, c === '새 화면' ? C.green : c === '그대로' ? C.gray : C.orange, 26))
      detail.appendChild(tags)
      const label = (str) => appendFill(detail, text(str, { size: 26, bold: true, color: C.faint }))
      if (s.desc) appendFill(detail, text(s.desc, { size: 30, color: C.ink, lineHeight: 150 }))

      if (s.rows.length) {
        label('이렇게 하면 → 이렇게 됩니다 → 다음 화면')
        const table = stack('이동 표', 'VERTICAL', { gap: 0, width: DETAIL_W, stroke: C.line, radius: 12 })
        table.clipsContent = true
        const widths = [420, 620, DETAIL_W - 420 - 620]
        s.rows.forEach((r, i) => {
          const tr = stack('줄', 'HORIZONTAL', { gap: 0, width: DETAIL_W, fill: i % 2 ? '#F9FAFB' : C.white })
          r.forEach((cell, j) => {
            const td = stack('칸', 'VERTICAL', { pad: [14, 18, 14, 18], width: widths[j] || 300 })
            appendFill(td, text(cell, { size: 22, bold: j === 2, color: j === 2 ? C.blue[1] : C.ink, lineHeight: 140 }))
            tr.appendChild(td)
          })
          table.appendChild(tr)
        })
        appendFill(detail, table)
      }

      label('쓰인 에셋 ' + s.assets.length + (s.tsx ? ' · ' + s.tsx : '') + (s.code === 'P-05' ? ' · 직업별 장면 그림은 "P-05 장면 · 에셋" 페이지' : ''))
      if (s.assets.length) {
        const wrap = stack('쓰인 에셋', 'HORIZONTAL', { gap: 24, rowGap: 28, wrap: true, width: DETAIL_W })
        for (const rel of s.assets) {
          const card = stack(rel, 'VERTICAL', { gap: 6, width: 320 })
          if (comps[rel]) card.appendChild(thumb(comps[rel], 320, 300))
          else card.appendChild(missingBox(rel, 320, 300))
          appendFill(card, text(rel.split('/').pop().replace(/\.[a-z]+$/, ''), { size: 24, bold: true }))
          appendFill(card, text('assets/' + rel, { size: 16, color: C.faint }))
          wrap.appendChild(card)
        }
        detail.appendChild(wrap)
      }
      row.appendChild(detail)

      const figs = stack('화면 그림', 'HORIZONTAL', { gap: 60 })
      for (const f of s.figures) {
        const img = figImage(f.src)
        const w = img ? img.w : 1920
        const h = img ? img.h : 1080
        const fig = stack(f.src, 'VERTICAL', { gap: 16, width: w })
        const pic = own(figma.createRectangle())
        pic.name = f.src
        pic.resize(w, h)
        pic.cornerRadius = 16
        pic.fills = img ? [{ type: 'IMAGE', imageHash: img.hash, scaleMode: 'FILL' }] : [solid(C.thumb)]
        pic.strokes = [solid(C.line)]
        fig.appendChild(pic)
        const capHead = stack('캡션', 'HORIZONTAL', { gap: 12, align: 'CENTER' })
        capHead.appendChild(chip(f.kind === 'sketch' ? '구성 스케치' : '앱 캡처', f.kind === 'sketch' ? C.gray : C.green, 24))
        capHead.appendChild(text(f.src, { size: 22, color: C.faint }))
        fig.appendChild(capHead)
        if (f.caption) appendFill(fig, text(f.caption, { size: 30, color: C.sub, lineHeight: 145 }))
        figs.appendChild(fig)
      }
      if (s.figuresMore) {
        const more = stack('나머지 장면', 'VERTICAL', { gap: 20, pad: 60, width: 900, fill: '#F9FAFB', radius: 24, stroke: C.line, dashed: true })
        more.minHeight = 1080
        more.primaryAxisAlignItems = 'CENTER'
        appendFill(more, text('+ ' + s.figuresMore + '장 더', { size: 72, bold: true, color: C.sub }))
        appendFill(more, text('장면 전체(직업별 · 대사 · 쓰인 에셋)는\n"P-05 장면 · 에셋" 페이지를 보세요', { size: 40, color: C.sub, lineHeight: 150 }))
        figs.appendChild(more)
      }
      row.appendChild(figs)
      root.appendChild(row)
    }
    sec.appendChild(root)
    fitSection(sec, root)
    sections.push({ sec, isNew })
  }

  // ③ 화면 공통 에셋
  {
    const { sec, isNew } = takeSection(page, FLOW, 'library', '④ 화면 공통 에셋')
    const root = stack('화면 공통 에셋', 'VERTICAL', { gap: 56, width: LIB_W })
    appendFill(root, text('화면 공통 에셋 — kiosk/src/renderer/assets/', { size: 56, bold: true }))
    appendFill(root, text('카드 이름 = 파일 이름 · 초록 = 쓰는 화면 · 주황 = 아직 안 쓰는 그림 · 그림은 ④ 원본 컴포넌트의 인스턴스', { size: 22, color: C.sub }))
    for (const folder of FLOW_FOLDERS) {
      const items = flow.assets.filter((a) => a.folder === folder.id && comps[a.rel])
      if (!items.length) continue
      const cat = { label: folder.label, box: folder.id === 'bg' ? [600, 340] : [280, 280], usedLabel: '쓰는 화면' }
      root.appendChild(
        categoryBlock(cat, items.map((a) => assetCard(cat, comps[a.rel], STORE['flow/asset/' + a.rel], a.name, a.usedIn)), 'assets/' + folder.id + '/'),
      )
    }
    sec.appendChild(root)
    fitSection(sec, root)
    sections.push({ sec, isNew })
  }

  // ④ 원본 컴포넌트
  {
    const { sec, isNew } = takeSection(page, FLOW, 'components', '⑤ 원본 컴포넌트 · 화면 공통')
    const root = stack('원본 컴포넌트 · 화면 공통', 'VERTICAL', { gap: 80, width: COMP_W })
    appendFill(root, text('원본 컴포넌트 — 화면 공통 에셋 (그림 원래 크기 · 이름 = 파일 이름)', { size: 56, bold: true }))
    const row = (label, list) => {
      if (!list.length) return
      const block = stack(label, 'VERTICAL', { gap: 24, width: COMP_W })
      block.appendChild(text(label + ' · ' + list.length, { size: 32, bold: true }))
      const wrap = stack('컴포넌트', 'HORIZONTAL', { gap: 60, rowGap: 60, wrap: true, width: COMP_W })
      for (const c of list) place(wrap, c)
      block.appendChild(wrap)
      root.appendChild(block)
    }
    for (const folder of FLOW_FOLDERS) row(folder.label, flow.assets.filter((a) => a.folder === folder.id && comps[a.rel]).map((a) => comps[a.rel]))
    row('저장소에 없는 것 (예전에 가져온 그림 — 안 쓰면 지워도 됨)', orphans)
    sec.appendChild(root)
    fitSection(sec, root)
    sections.push({ sec, isNew })
  }

  // 새 섹션은 위에서 아래로
  placeSections(sections, 0)
  return { page, sections: sections.map((s) => s.sec), screens: flow.screens.length, orphans: orphans.length }
}

// ── 메시지 ───────────────────────────────────────────────────────────────────
let fontsReady = null
let firstPage = null
let allSections = []
const STORE = {} // 'singer/girl-wave' · 'singer/scene/S-01' · 'ui/sky' → { hash, w, h, panel?, box? }

figma.ui.onmessage = async (msg) => {
  try {
    if (msg.type === 'image') {
      STORE[msg.key] = { hash: figma.createImage(msg.png).hash, w: msg.w, h: msg.h, panel: msg.panel || null, box: msg.box || null }
      figma.ui.postMessage({ type: 'image-ok', key: msg.key })
    } else if (msg.type === 'build-job') {
      if (!fontsReady) fontsReady = pickFonts()
      await fontsReady
      const r = await buildJob(msg)
      if (!firstPage) firstPage = r.page
      if (r.page === firstPage) allSections = allSections.concat(r.sections)
      figma.ui.postMessage({
        type: 'job-done',
        id: msg.job.id,
        stats: r.stats,
        orphans: r.orphans,
        font: FONT.regular.family,
        fontUi: FONT_UI.family,
      })
    } else if (msg.type === 'build-flow') {
      if (!fontsReady) fontsReady = pickFonts()
      await fontsReady
      const r = await buildFlow(msg)
      if (!firstPage) {
        firstPage = r.page
        allSections = r.sections
      }
      figma.ui.postMessage({ type: 'flow-done', screens: r.screens, orphans: r.orphans })
    } else if (msg.type === 'finish') {
      if (firstPage) {
        await figma.setCurrentPageAsync(firstPage)
        figma.viewport.scrollAndZoomIntoView(allSections)
      }
      firstPage = null
      allSections = []
      figma.notify('P-05 에셋 정리 끝')
      figma.ui.postMessage({ type: 'finish-ok', kept: kept.length, backup: !!backupPage })
      kept = []
      backupPage = null
    } else if (msg.type === 'close') {
      figma.closePlugin()
    }
  } catch (e) {
    console.error(e)
    figma.ui.postMessage({ type: 'error', message: String((e && e.message) || e) })
  }
}
