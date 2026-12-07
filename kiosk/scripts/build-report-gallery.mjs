/**
 * scripts/build-report-gallery.mjs — 보호자 리포트 40가지 점검 페이지를 **HTML 한 파일**로 뽑는다 (2026-12-07)
 *
 *   npm run report:gallery  →  report-gallery/보호자-리포트-모든-경우.html (kiosk 폴더 안 · git에 안 올림)
 *
 * 더블클릭해 아무 브라우저로 열면 된다 — 서버 · 인터넷이 필요 없다 (글꼴 · 그림 · 코드가 전부 파일 안에 들어간다).
 * 리포트에 쓰는 글꼴(Pretendard · 학교안심 둥근미소)만 넣는다 — 키오스크 화면용 글꼴(티머니 둥근바람 · 주아)은 리포트에 안 쓰여 뺀다.
 * 앱 빌드(electron-vite)와 따로다. ⚠️ out/ 에 두지 않는다 — 설치판이 out 폴더를 통째로 넣는다(package.json build.files).
 */

import { build } from 'vite'
import react from '@vitejs/plugin-react'
import { readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const KIOSK = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const RENDERER = join(KIOSK, 'src', 'renderer')
const OUT = join(KIOSK, 'report-gallery')
const PAGE = 'report-gallery.html'
const FINAL = '보호자-리포트-모든-경우.html'
/**
 * 리포트에 안 쓰는 글꼴 — 한 파일에 넣지 않는다 (@font-face도 지운다) · 파일 이름만 본다.
 * 학교안심 둥근미소 Regular도 뺀다 — 리포트 · 갤러리의 제목 글꼴(--title)은 늘 700(Bold)으로만 쓴다 (2026-12-07)
 */
const SKIP = /^(Tmoney|Jua|HakgyoansimDunggeunmisoTTF-R)/i

await build({
  configFile: false,
  root: RENDERER,
  base: './',
  publicDir: false, // 키오스크 화면용 public/(장면 · 소리)은 리포트에 안 쓴다
  logLevel: 'warn',
  resolve: {
    alias: {
      '@shared': join(KIOSK, 'src', 'shared'),
      '@renderer': RENDERER,
    },
  },
  plugins: [react()],
  build: {
    outDir: OUT,
    emptyOutDir: true,
    assetsInlineLimit: (file) => !SKIP.test(basename(file)),
    cssCodeSplit: false,
    modulePreload: false,
    chunkSizeWarningLimit: 4096, // 한 파일로 합치므로 큰 것이 맞다
    rollupOptions: { input: join(RENDERER, PAGE), output: { inlineDynamicImports: true } },
  },
})

// 만든 JS · CSS를 HTML 안으로 옮긴다
let html = await readFile(join(OUT, PAGE), 'utf8')
const scripts = [...html.matchAll(/<script type="module" crossorigin src="\.\/([^"]+)"><\/script>/g)]
const styles = [...html.matchAll(/<link rel="stylesheet" crossorigin href="\.\/([^"]+)">/g)]
if (scripts.length !== 1 || styles.length !== 1) throw new Error(`스크립트 ${scripts.length}개 · 스타일 ${styles.length}개 — 1개씩이어야 한다`)

const js = (await readFile(join(OUT, scripts[0][1]), 'utf8')).replace(/<\/script/gi, '<\\/script')
const css = (await readFile(join(OUT, styles[0][1]), 'utf8'))
  .replace(/<\/style/gi, '<\\/style')
  // 빼기로 한 글꼴의 @font-face도 지운다 — 남겨 두면 브라우저가 없는 파일을 받으러 가다 CSP에 막혀 경고를 남긴다
  .replace(/@font-face\s*\{[^}]*\}/g, (rule) => ([...rule.matchAll(/url\(\s*['"]?([^'")]+)/g)].some((m) => SKIP.test(basename(m[1]))) ? '' : rule))
html = html.replace(styles[0][0], () => `<style>\n${css}\n</style>`)
html = html.replace(scripts[0][0], () => '')
// 모듈 스크립트는 문서를 다 읽은 뒤 돈다 — #root 뒤에 둔다
html = html.replace('</body>', () => `<script type="module">\n${js}\n</script>\n</body>`)
// 이 파일 안의 것만 쓴다 — 받은 사람이 열어도 바깥으로 아무것도 받으러 가지 않는다
const CSP = "default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'"
html = html.replace('<meta charset="UTF-8" />', () => `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`)
if (!html.includes(CSP)) throw new Error('CSP를 넣지 못했다')
// 한 파일에 못 넣은 그림 · 글꼴이 남았는지 — 아래에서 나머지 파일을 지우므로 남으면 빈칸이 된다.
//   CSS의 url()은 CSS 파일 기준(./이름-해시.확장자)으로 · JS의 그림은 new URL(...)로 남는다 — 빼기로 한 글꼴만 봐준다
const left = [...css.matchAll(/url\(\s*['"]?(?!data:)([^'")]+)/g)].map((m) => m[1]).filter((u) => !SKIP.test(basename(u)))
if (left.length > 0 || /new URL\(/.test(js)) throw new Error(`한 파일에 못 넣은 그림 · 글꼴이 남았다: ${left.join(' ') || 'new URL(...)'}`)

// 한 파일만 남긴다
for (const name of await readdir(OUT)) await rm(join(OUT, name), { recursive: true, force: true })
await writeFile(join(OUT, FINAL), html)

// 작게 줄인다 — Claude 앱의 HTML 보기는 약 500KB가 넘으면 열지 못한다 (4.6MB였을 때 빈 화면 · 2026-12-07)
//   글꼴은 쓰는 글자만 · 그림은 보이는 크기로 · 코드는 gzip. 파이썬 + fonttools · brotli · Pillow가 필요하다:
//   python -m venv .venv-gallery && .venv-gallery\Scripts\python -m pip install fonttools brotli pillow
//   (다른 파이썬을 쓰려면 MDV_GALLERY_PYTHON=경로)
const venvPy = join(KIOSK, '.venv-gallery', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python')
const py = process.env.MDV_GALLERY_PYTHON || (existsSync(venvPy) ? venvPy : 'python')
const shrink = spawnSync(py, ['-I', join(KIOSK, 'scripts', 'shrink-report-gallery.py'), join(OUT, FINAL)], {
  stdio: 'inherit',
  env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
})
if (shrink.status !== 0) throw new Error(`줄이기 실패 (${py}) — 위 안내대로 .venv-gallery를 만들었는지 확인`)
const size = (await stat(join(OUT, FINAL))).size
console.log(`[report-gallery] ${join(OUT, FINAL)} (${Math.round(size / 1024)}KB)`)
if (size > 500 * 1024) console.warn('[report-gallery] ⚠️ 500KB를 넘는다 — Claude 앱 안에서는 안 열릴 수 있다 (브라우저로는 열린다)')
