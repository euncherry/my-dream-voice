#!/usr/bin/env node
/**
 * build-data.mjs — 저장소의 P-05 장면 그림을 피그마 플러그인이 읽을 JSON 한 파일로 묶는다.
 *
 *   node tools/figma-asset-organizer/build-data.mjs            → tools/figma-asset-organizer/out/p05-assets.json
 *   node tools/figma-asset-organizer/build-data.mjs --all      → 그림이 하나도 없는 직업도 장면 보드(임시 판)로 넣는다
 *
 * 읽는 것 (저장소 안 — 고치지 않는다)
 *   kiosk/src/renderer/assets/p05/layers/<직업>/*.webp|png   레이어 그림 (배경 · 인물 · 둘 · 소품)
 *   kiosk/src/renderer/assets/p05/scenes/<직업>/*            완성 장면 그림
 *   kiosk/src/renderer/p05/script.ts                         SCRIPTS — 장면 설명(scenes) · 레이어 장면(layered)
 *   kiosk/src/shared/jobs.ts                                 직업 이름 (아이돌 = singer)
 *   docs/P05_SCENARIO.md                                     장면마다 대사 (표의 "대사" 칸)
 *
 * script.ts는 esbuild(kiosk/node_modules — 앱 빌드에 이미 있는 것)로 묶어 그대로 실행해 읽는다 — 계산된 값(YARD_PROPS.map 등)도 앱과 똑같다.
 * 그림은 webp 그대로 base64로 넣는다. 피그마는 webp를 못 받아서, 플러그인 창(크로미움)이 png로 바꿔 넘긴다.
 */

import { createRequire } from 'node:module'
import { readFileSync, readdirSync, existsSync, mkdirSync, writeFileSync, statSync } from 'node:fs'
import { dirname, join, extname, basename, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO = join(HERE, '..', '..')
const KIOSK = join(REPO, 'kiosk')
const P05 = join(KIOSK, 'src', 'renderer', 'assets', 'p05')
const OUT_DIR = join(HERE, 'out')
const OUT = join(OUT_DIR, 'p05-assets.json')
const ALL = process.argv.includes('--all')

const IMAGE_EXT = new Set(['.webp', '.png', '.jpg', '.jpeg'])
const MIME = { '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' }

// ── script.ts · jobs.ts 읽기 (esbuild로 묶어 실행) ─────────────────────────────
const requireFromKiosk = createRequire(join(KIOSK, 'package.json'))
let esbuild
try {
  esbuild = requireFromKiosk('esbuild')
} catch {
  console.error('esbuild를 찾지 못했습니다 — kiosk 폴더에서 먼저 `npm install`을 해 주세요.')
  process.exit(1)
}

const entry = `
export { SCRIPTS } from ${JSON.stringify(join(KIOSK, 'src/renderer/p05/script.ts').replace(/\\/g, '/'))}
export { JOBS } from ${JSON.stringify(join(KIOSK, 'src/shared/jobs.ts').replace(/\\/g, '/'))}
`
const bundled = await esbuild.build({
  stdin: { contents: entry, resolveDir: KIOSK, loader: 'ts' },
  bundle: true,
  format: 'esm',
  platform: 'node',
  write: false,
  logLevel: 'silent',
  alias: { '@shared': join(KIOSK, 'src/shared'), '@renderer': join(KIOSK, 'src/renderer') },
})
const code = bundled.outputFiles[0].text
const { SCRIPTS, JOBS } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'))

// ── 시나리오 문서에서 장면마다 대사 ─────────────────────────────────────────────
/** "| **S-04-2** | 언제 · 누가 | 대사 | 장면 |" 줄에서 대사 칸 — 지운 글(~~ ~~)은 빼고 따옴표 안 말만 */
function readDialogue() {
  const file = join(REPO, 'docs', 'P05_SCENARIO.md')
  const map = {}
  if (!existsSync(file)) return map
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\|\s*\*\*([A-Z]-\d{2}[0-9a-z-]*)\*\*\s*\|/)
    if (!m) continue
    const cells = line.split(/(?<!\\)\|/).map((c) => c.trim())
    // ["", "**S-01**", 언제 · 누가, 대사, 장면, ""]
    const who = clean(cells[2] ?? '')
    const raw = (cells[3] ?? '').replace(/~~[\s\S]*?~~/g, '')
    // 괄호 안(고친 날 · 메모)은 빼고 — 안쪽 괄호부터 지운다
    let spoken = raw
    for (let prev = ''; prev !== spoken; ) {
      prev = spoken
      spoken = spoken.replace(/\([^()]*\)/g, '')
    }
    const quoted = [...spoken.matchAll(/"([^"]+)"/g)].map((q) => q[1].replace(/\*\*/g, '').trim())
    map[m[1]] = { who, lines: [...new Set(quoted)], raw: clean(raw) }
  }
  return map
}

function clean(s) {
  return s
    .replace(/~~[\s\S]*?~~/g, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/\*\*/g, '')
    .replace(/`/g, '')
    .replace(/\n{2,}/g, '\n')
    .trim()
}

// ── 그림 파일 ─────────────────────────────────────────────────────────────────
function listImages(dir) {
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((f) => IMAGE_EXT.has(extname(f).toLowerCase()) && statSync(join(dir, f)).isFile())
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
}

function categoryOf(name) {
  if (name.startsWith('bg-')) return 'bg'
  if (name.startsWith('girl-')) return 'girl'
  if (name.startsWith('boy-')) return 'boy'
  if (name.startsWith('pair-')) return 'pair'
  if (name.startsWith('prop-')) return 'prop'
  return 'etc'
}

function readImage(dir, file) {
  const ext = extname(file).toLowerCase()
  return {
    name: basename(file, extname(file)),
    file: relative(REPO, join(dir, file)).replace(/\\/g, '/'),
    mime: MIME[ext],
    data: readFileSync(join(dir, file)).toString('base64'),
  }
}

// ── 장면이 쓰는 그림 이름 (앱이 따로 찾는 그림까지 — P05Speak.tsx) ──────────────
function usedImages(def) {
  const names = new Set()
  if (!def) return names
  names.add(def.bg)
  for (const k of ['girl', 'boy', 'pair']) if (def[k]) names.add(def[k])
  for (const p of def.props ?? []) {
    const img = p.img ?? p.name
    names.add(img)
    if (p.fx === 'mic') names.add(`${img}-glow`)
  }
  if (def.burst) names.add('prop-sparkle')
  const rocket = ['prop-launch-rocket', 'prop-launch-kids', 'prop-launch-flame-1', 'prop-launch-flame-2']
  if (def.launch) for (const n of [...rocket, 'prop-launch-smoke', 'prop-launch-puff']) names.add(n)
  if (def.flight) {
    names.add('prop-space-tile')
    if (def.flight.ship) for (const n of rocket) names.add(n)
    if (def.flight.star) names.add('prop-star-rainbow')
  }
  return names
}

const sceneOrder = (a, b) => a.localeCompare(b, 'en', { numeric: true })

// ── 직업마다 묶기 ─────────────────────────────────────────────────────────────
const dialogue = readDialogue()
const jobs = []

for (const jobDef of JOBS) {
  const id = jobDef.id
  const script = SCRIPTS[id]
  if (!script) continue
  const layerDir = join(P05, 'layers', id)
  const sceneDir = join(P05, 'scenes', id)
  const layerFiles = listImages(layerDir)
  const sceneFiles = listImages(sceneDir)
  if (!ALL && layerFiles.length === 0 && sceneFiles.length === 0) continue

  const assets = layerFiles.map((f) => ({ ...readImage(layerDir, f), category: categoryOf(basename(f, extname(f))) }))
  const pictures = sceneFiles.map((f) => readImage(sceneDir, f))
  const have = new Set(assets.map((a) => a.name))
  const prefix = script.prefix
  const layered = script.layered ?? {}

  // 장면 키 = 장면 설명 · 레이어 장면 · 완성 그림 파일 이름을 다 모은 것 (00 · 04-2 · 06-1 · 10b …)
  const keys = new Set([...Object.keys(script.scenes ?? {}), ...Object.keys(layered)])
  for (const p of pictures) if (p.name.startsWith(prefix + '-')) keys.add(p.name.slice(prefix.length + 1))

  const usage = {}
  const scenes = [...keys].sort(sceneOrder).map((key) => {
    const sceneId = `${prefix}-${key}`
    const def = layered[key] ?? null
    const used = usedImages(def)
    for (const n of used) (usage[n] ??= []).push(sceneId)
    const picture = pictures.find((p) => p.name === sceneId)?.name ?? null
    return {
      key,
      id: sceneId,
      desc: script.scenes?.[key] ?? '',
      dialogue: dialogue[sceneId] ?? null,
      layered: def,
      picture,
      uses: [...used],
      missing: [...used].filter((n) => !have.has(n)),
    }
  })

  jobs.push({
    id,
    label: jobDef.label,
    prefix,
    lead: script.lead,
    title: script.title,
    assets: assets.map((a) => ({ ...a, usedIn: usage[a.name] ?? [] })),
    pictures,
    scenes,
  })
}

// 화면 틀 그림 (P05Speak.tsx — 하늘 배경 · 영문 로고 · 노란 별) — 전체 화면을 피그마에 다시 그릴 때 쓴다
const ASSETS = join(KIOSK, 'src', 'renderer', 'assets')
const ui = {}
for (const [key, rel] of Object.entries({ sky: 'bg/sky.webp', logo: 'brand/logo-en.png', star: 'deco/star-yellow.png' })) {
  const file = join(ASSETS, rel)
  if (existsSync(file)) ui[key] = readImage(dirname(file), basename(file))
}

// ── 유저플로우 화면별 (docs/user-flow/index.html — v2 화면 흐름도) ───────────────
//   화면마다: 코드 · 이름 · 표시(A·B 공통 · 바뀜 …) · 설명 · 그림(앱 캡처 jpg · 구성 스케치 svg)과 캡션 · "이렇게 하면 → 다음 화면" 표
//   쓰인 에셋 = 그 화면 코드(kiosk/src/renderer/screens/<코드>*.tsx)가 import 하는 assets/ 그림 (P-05 장면 그림은 직업별 페이지에)
function decodeEntities(s) {
  return s
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&middot;/g, '·')
    .replace(/&amp;/g, '&')
}
function stripHtml(s) {
  return decodeEntities(s.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ''))
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .trim()
}

function readFlow() {
  const dir = join(REPO, 'docs', 'user-flow')
  const index = join(dir, 'index.html')
  if (!existsSync(index)) return null
  const html = readFileSync(index, 'utf8')
  const screensDir = join(KIOSK, 'src', 'renderer', 'screens')
  const screenFiles = existsSync(screensDir) ? readdirSync(screensDir).filter((f) => f.endsWith('.tsx')) : []
  const ASSET_DIRS = ['bg', 'brand', 'characters', 'ages', 'deco']

  const images = {}
  const usage = {}
  const screens = []
  const addImage = (src) => {
    const file = join(dir, src)
    if (existsSync(file) && !images[src]) {
      const ext = extname(file).toLowerCase()
      images[src] = {
        file: relative(REPO, file).replace(/\\/g, '/'),
        mime: ext === '.svg' ? 'image/svg+xml' : MIME[ext],
        data: readFileSync(file).toString('base64'),
      }
    }
    return existsSync(file)
  }
  for (const m of html.matchAll(/<section class="scr" id="([^"]+)">([\s\S]*?)<\/section>/g)) {
    const body = m[2]
    // 화면 번호가 없는 칸(보호자 메일)은 이름을 번호 자리에 쓴다
    const codeHtml = body.match(/<span class="mono code">([\s\S]*?)<\/span>/)?.[1]
    const h3 = stripHtml(body.match(/<h3>([\s\S]*?)<\/h3>/)?.[1] ?? '')
    const code = codeHtml ? stripHtml(codeHtml) : h3 || m[1].toUpperCase()
    const title = codeHtml ? h3 : ''
    const head = body.match(/<header class="scr-head">([\s\S]*?)<\/header>/)?.[1] ?? ''
    const chips = [...head.matchAll(/<span class="chip[^"]*">([\s\S]*?)<\/span>/g)].map((c) => stripHtml(c[1]))
    const status = [...head.matchAll(/<span class="st[^"]*">([\s\S]*?)<\/span>/g)].map((c) => stripHtml(c[1]))
    const desc = [...body.matchAll(/<p class="desc">([\s\S]*?)<\/p>/g)].map((d) => stripHtml(d[1])).join('\n')

    const figures = []
    for (const f of body.matchAll(/<figure class="fig">([\s\S]*?)<\/figure>/g)) {
      const src = f[1].match(/data-src="([^"]+)"/)?.[1] ?? f[1].match(/<img src="([^"]+)"/)?.[1]
      if (!src) continue
      const caption = stripHtml(f[1].match(/<figcaption>([\s\S]*?)<\/figcaption>/)?.[1] ?? '')
      const kind = src.startsWith('wf/') ? 'sketch' : 'capture'
      figures.push({ src, caption, kind })
    }
    // P-05는 장면 그림이 수십 장이라 피그마에는 3장만 — 나머지는 "P-05 장면 · 에셋" 페이지 (2026-12-10 사용자)
    let figuresMore = 0
    if (m[1] === 'p-05' && figures.length > 3) {
      const pick = ['v2-p05-creator-hello', 'v2-p05-creator-rec', 'v2-p05-creator-outro'].map((k) => figures.find((x) => x.src.includes(k))).filter(Boolean)
      const keep = pick.length === 3 ? pick : figures.slice(0, 3)
      figuresMore = figures.length - keep.length
      figures.splice(0, figures.length, ...keep)
    }
    for (const x of figures) x.exists = addImage(x.src)

    const rows = []
    const tbody = body.match(/<tbody>([\s\S]*?)<\/tbody>/)?.[1] ?? ''
    for (const r of tbody.matchAll(/<tr>([\s\S]*?)<\/tr>/g)) rows.push([...r[1].matchAll(/<td>([\s\S]*?)<\/td>/g)].map((c) => stripHtml(c[1])))

    // 화면 코드 파일 — "P-02a" → P02a + 대문자로 시작하는 이름 (P02Consent와 P02aGuardianLink를 가른다)
    const stem = code.replace('-', '')
    const tsx = screenFiles.find((f) => f.startsWith(stem) && /[A-Z]/.test(f.charAt(stem.length)))
    const assets = []
    if (tsx) {
      const src = readFileSync(join(screensDir, tsx), 'utf8')
      for (const im of src.matchAll(/import\s+\w+\s+from\s+'\.\.\/assets\/([^']+)'/g)) {
        if (im[1].startsWith('p05/')) continue
        assets.push(im[1])
        ;(usage[im[1]] ??= []).push(code)
      }
    }
    screens.push({ id: m[1], code, title, chips, status, desc, figures, figuresMore, rows, tsx: tsx ? `kiosk/src/renderer/screens/${tsx}` : null, assets })
  }

  // 흐름별 (사진만 · 분석까지 · 100장 넘은 날) — <section class="path …" id="flow-…">
  const paths = []
  for (const m of html.matchAll(/<section class="path ([^"]+)" id="([^"]+)">([\s\S]*?)<\/section>/g)) {
    const body = m[3]
    const steps = []
    for (const li of body.matchAll(/<li class="step">([\s\S]*?)<\/li>/g)) {
      const src = li[1].match(/data-src="([^"]+)"/)?.[1]
      const nameHtml = li[1].match(/class="go step-name"[^>]*>([\s\S]*?)<\/a>/)?.[1] ?? ''
      const code = stripHtml(nameHtml.match(/<span class="mono">([\s\S]*?)<\/span>/)?.[1] ?? '')
      const name = stripHtml(nameHtml.replace(/<span class="mono">[\s\S]*?<\/span>/, ''))
      const note = stripHtml(li[1].match(/<span class="step-note">([\s\S]*?)<\/span>/)?.[1] ?? '')
      if (src) addImage(src)
      steps.push({ src, code, name, note, kind: src && src.startsWith('wf/') ? 'sketch' : 'capture' })
    }
    const branchHtml = body.match(/<ul class="path-branch">([\s\S]*?)<\/ul>/)?.[1] ?? ''
    paths.push({
      id: m[2],
      tone: m[1].replace('path-', ''),
      title: stripHtml(body.match(/<h3>([\s\S]*?)<\/h3>/)?.[1] ?? ''),
      desc: stripHtml(body.match(/<p class="path-desc">([\s\S]*?)<\/p>/)?.[1] ?? ''),
      steps,
      branches: [...branchHtml.matchAll(/<li>([\s\S]*?)<\/li>/g)].map((x) => stripHtml(x[1])),
    })
  }

  // 화면 공통 에셋 (assets/bg · brand · characters · ages · deco)
  const assets = []
  for (const folder of ASSET_DIRS) {
    for (const f of listImages(join(ASSETS, folder))) {
      const rel = `${folder}/${f}`
      assets.push({ ...readImage(join(ASSETS, folder), f), rel, folder, usedIn: usage[rel] ?? [] })
    }
  }
  return { screens, paths, images, assets }
}
const flow = readFlow()

mkdirSync(OUT_DIR, { recursive: true })
const out = { kind: 'mdv-p05-assets', version: 2, generatedAt: new Date().toISOString(), ui, jobs, flow }
writeFileSync(OUT, JSON.stringify(out))

const mb = (statSync(OUT).size / 1024 / 1024).toFixed(1)
console.log(`만들었습니다: ${relative(process.cwd(), OUT)} (${mb} MB)`)
if (flow) {
  const unusedUi = flow.assets.filter((a) => !a.usedIn.length).map((a) => a.rel)
  console.log(
    `  유저플로우 — 흐름 ${flow.paths.length}개 (${flow.paths.map((p) => p.title + ' ' + p.steps.length + '단계').join(' · ')}) · 화면 ${flow.screens.length}개 (${flow.screens.map((s) => s.code).join(' · ')}) · 그림 ${Object.keys(flow.images).length}장 · 화면 에셋 ${flow.assets.length}장` +
      (unusedUi.length ? `\n    아직 안 쓰는 화면 에셋: ${unusedUi.join(', ')}` : ''),
  )
}
for (const j of jobs) {
  const layeredN = j.scenes.filter((s) => s.layered).length
  const missing = [...new Set(j.scenes.flatMap((s) => s.missing))]
  const unused = j.assets.filter((a) => a.usedIn.length === 0).map((a) => a.name)
  console.log(
    `  ${j.label} (${j.id}) — 그림 ${j.assets.length}장 · 완성 그림 ${j.pictures.length}장 · 장면 ${j.scenes.length}개 (레이어 ${layeredN})` +
      (missing.length ? `\n    빠진 그림: ${missing.join(', ')}` : '') +
      (unused.length ? `\n    아직 안 쓰는 그림: ${unused.join(', ')}` : ''),
  )
}
