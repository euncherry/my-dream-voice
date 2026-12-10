/**
 * report/ReportPage.tsx — 보호자 리포트 PDF (A4 세로 2쪽)
 *
 * 문구는 전부 shared/report.ts에서 온다 — 여기에 글을 쓰지 않는다.
 * 모양은 styles/report.css — 2026-12-08 받은 디자인 개선안(진행방법 배너 디자인 — 흰 카드 + 남색 번호 · 하늘 머리띠 · 직업별 마무리 장면)을 옮겼다.
 *   색 · 글꼴 · 여백  → report.css 맨 위 토큰
 *   블록 하나의 모양  → 아래 블록 컴포넌트 하나 + report.css의 같은 이름 칸
 *   그림              → assets/report/ — 투명 그림은 <이름>.jpg + <이름>-mask.webp(투명도) 둘로 나눠 넣는다 (scripts/split-report-art.py)
 * 블록을 더하거나 글을 키우면 40가지가 모두 2쪽인지 다시 본다 (D-01 · MDV_REPORT_SAMPLES · npm run report:gallery).
 */

import type { CSSProperties, ReactNode } from 'react'
import { REPORT_BRAND, type Jamo, type ReportContent, type ReportFront } from '@shared/report'
import type { JobId, MarkedPart, TargetSound } from '@shared/types'
import police from '../assets/report/police.jpg'
import policeMask from '../assets/report/police-mask.webp?inline'
import singer from '../assets/report/singer.jpg'
import singerMask from '../assets/report/singer-mask.webp?inline'
import astronaut from '../assets/report/astronaut.jpg'
import astronautMask from '../assets/report/astronaut-mask.webp?inline'
import creator from '../assets/report/creator.jpg'
import creatorMask from '../assets/report/creator-mask.webp?inline'
import policeCard from '../assets/report/cards/police.jpg'
import singerCard from '../assets/report/cards/singer.jpg'
import astronautCard from '../assets/report/cards/astronaut.jpg'
import creatorCard from '../assets/report/cards/creator.jpg'
import pinkCloud0 from '../assets/report/sky/pink-cloud-0.jpg'
import pinkCloud0Mask from '../assets/report/sky/pink-cloud-0-mask.webp?inline'
import pinkCloud1 from '../assets/report/sky/pink-cloud-1.jpg'
import pinkCloud1Mask from '../assets/report/sky/pink-cloud-1-mask.webp?inline'
import pinkCloud2 from '../assets/report/sky/pink-cloud-2.jpg'
import pinkCloud2Mask from '../assets/report/sky/pink-cloud-2-mask.webp?inline'
import cloudLeft from '../assets/report/sky/cloud-left.jpg'
import cloudLeftMask from '../assets/report/sky/cloud-left-mask.webp?inline'
import cloudRight from '../assets/report/sky/cloud-right.jpg'
import cloudRightMask from '../assets/report/sky/cloud-right-mask.webp?inline'
import cloudAsym from '../assets/report/sky/cloud-asym.svg?inline'
import girlBust from '../assets/report/girl-bust.jpg'
import girlBustMask from '../assets/report/girl-bust-mask.webp?inline'
import policeBg from '../assets/report/closing/police-bg.jpg'
import policeBoy from '../assets/report/closing/police-boy.jpg'
import policeBoyMask from '../assets/report/closing/police-boy-mask.webp?inline'
import policeGirl from '../assets/report/closing/police-girl.jpg'
import policeGirlMask from '../assets/report/closing/police-girl-mask.webp?inline'
import policeCar from '../assets/report/closing/police-car.jpg'
import policeCarMask from '../assets/report/closing/police-car-mask.webp?inline'
import policeBadge from '../assets/report/closing/police-badge.jpg'
import policeBadgeMask from '../assets/report/closing/police-badge-mask.webp?inline'
import astronautBg from '../assets/report/closing/astronaut-bg.jpg'
import astronautBoy from '../assets/report/closing/astronaut-boy.jpg'
import astronautBoyMask from '../assets/report/closing/astronaut-boy-mask.webp?inline'
import astronautGirl from '../assets/report/closing/astronaut-girl.jpg'
import astronautGirlMask from '../assets/report/closing/astronaut-girl-mask.webp?inline'
import astronautRocket from '../assets/report/closing/astronaut-rocket.jpg'
import astronautRocketMask from '../assets/report/closing/astronaut-rocket-mask.webp?inline'
import astronautStar from '../assets/report/closing/astronaut-star.jpg'
import astronautStarMask from '../assets/report/closing/astronaut-star-mask.webp?inline'
import astronautBadge from '../assets/report/closing/astronaut-badge.jpg'
import astronautBadgeMask from '../assets/report/closing/astronaut-badge-mask.webp?inline'
import singerBg from '../assets/report/closing/singer-bg.jpg'
import singerBoy from '../assets/report/closing/singer-boy.jpg'
import singerBoyMask from '../assets/report/closing/singer-boy-mask.webp?inline'
import singerGirl from '../assets/report/closing/singer-girl.jpg'
import singerGirlMask from '../assets/report/closing/singer-girl-mask.webp?inline'
import singerBadge from '../assets/report/closing/singer-badge.jpg'
import singerBadgeMask from '../assets/report/closing/singer-badge-mask.webp?inline'
import creatorBg from '../assets/report/closing/creator-bg.jpg'
import creatorBoy from '../assets/report/closing/creator-boy.jpg'
import creatorBoyMask from '../assets/report/closing/creator-boy-mask.webp?inline'
import creatorGirl from '../assets/report/closing/creator-girl.jpg'
import creatorGirlMask from '../assets/report/closing/creator-girl-mask.webp?inline'
import creatorHeart from '../assets/report/closing/creator-heart.jpg'
import creatorHeartMask from '../assets/report/closing/creator-heart-mask.webp?inline'

/** 투명 그림을 PDF에 그대로 넣으면 1장에 0.9MB가 된다 — JPEG + 가림판(투명도)으로 나눠 넣는다. 가림판은 file:// 에서 막히지 않게 data: 로 싣는다 */
interface Art {
  src: string
  mask: string
}

const ART: Record<JobId, Art> = {
  police: { src: police, mask: policeMask },
  singer: { src: singer, mask: singerMask },
  astronaut: { src: astronaut, mask: astronautMask },
  creator: { src: creator, mask: creatorMask },
}

/** 직업 카드 (① 오늘 참여한 직업 옆 · 세로 3:4 · 사용자가 준 그림 — 바깥 둥근 모서리는 흰색으로 칠해 JPEG 600 × 800) */
const CARD: Record<JobId, string> = {
  police: policeCard,
  singer: singerCard,
  astronaut: astronautCard,
  creator: creatorCard,
}

const SKY = {
  pink0: { src: pinkCloud0, mask: pinkCloud0Mask },
  pink1: { src: pinkCloud1, mask: pinkCloud1Mask },
  pink2: { src: pinkCloud2, mask: pinkCloud2Mask },
  left: { src: cloudLeft, mask: cloudLeftMask },
  right: { src: cloudRight, mask: cloudRightMask },
} satisfies Record<string, Art>

const GIRL_BUST: Art = { src: girlBust, mask: girlBustMask }

/**
 * 2쪽 마무리 장면 — 배경 + 아이 둘 + 말풍선을 따로 겹쳐, 카드 높이에 맞춰 크기가 바뀐다.
 * 아이 · 탈것 그림의 그림자는 그림 안에 미리 그려 두었다 (CSS 그림자는 PDF에서 그림을 비트맵으로 굳힌다).
 * 말풍선 글은 report.ts의 마무리 문장을 "되어"에서 나눠 쓴다 —
 *   bubble: 둥근 말풍선 3줄 (되어까지 · 가운데(노란 띠) · 끝 낱말 lastWords개)
 *   cloud : 구름 말풍선 2줄 (되어까지 — 직업 이름을 알약으로 · 나머지 양옆에 deco)
 */
interface Scene {
  bg: string
  boy: Art
  girl: Art
  badge: Art
  car?: Art
  fly?: Art
  bubble: { kind: 'bubble'; lastWords: number } | { kind: 'cloud'; deco: Art }
}

const STAR_ART: Art = { src: astronautStar, mask: astronautStarMask }
const HEART_ART: Art = { src: creatorHeart, mask: creatorHeartMask }

const SCENE: Record<JobId, Scene> = {
  police: {
    bg: policeBg,
    boy: { src: policeBoy, mask: policeBoyMask },
    girl: { src: policeGirl, mask: policeGirlMask },
    car: { src: policeCar, mask: policeCarMask },
    badge: { src: policeBadge, mask: policeBadgeMask },
    bubble: { kind: 'bubble', lastWords: 1 },
  },
  astronaut: {
    bg: astronautBg,
    boy: { src: astronautBoy, mask: astronautBoyMask },
    girl: { src: astronautGirl, mask: astronautGirlMask },
    car: { src: astronautRocket, mask: astronautRocketMask },
    fly: STAR_ART,
    badge: { src: astronautBadge, mask: astronautBadgeMask },
    bubble: { kind: 'bubble', lastWords: 2 },
  },
  singer: {
    bg: singerBg,
    boy: { src: singerBoy, mask: singerBoyMask },
    girl: { src: singerGirl, mask: singerGirlMask },
    badge: { src: singerBadge, mask: singerBadgeMask },
    bubble: { kind: 'cloud', deco: STAR_ART },
  },
  creator: {
    bg: creatorBg,
    boy: { src: creatorBoy, mask: creatorBoyMask },
    girl: { src: creatorGirl, mask: creatorGirlMask },
    badge: HEART_ART,
    bubble: { kind: 'cloud', deco: HEART_ART },
  },
}

const tone = (sound: TargetSound): string => (sound === 'ㄹ' ? 'r' : 's')

// ── 여러 블록이 같이 쓰는 것 ────────────────────────────────

/** 살펴본 소리의 글자 표시 — 색만으로 나누지 않는다 (ㄹ 실선 · ㅅ·ㅆ 점선 밑줄) */
function Marked({ parts }: { parts: MarkedPart[] }): ReactNode {
  return parts.map((p, i) =>
    p.sound ? (
      <mark key={i} data-tone={tone(p.sound)}>
        {p.text}
      </mark>
    ) : (
      p.text
    ),
  )
}

function Cutout({ art, className, style }: { art: Art; className: string; style?: CSSProperties }): ReactNode {
  return <img className={`cutout ${className}`} src={art.src} style={{ ...style, maskImage: `url("${art.mask}")` }} alt="" />
}

/** 제목에서 한 낱말에 분홍 형광펜 — 그 낱말이 제목에 없으면 그냥 쓴다 */
function Highlight({ title, word }: { title: string; word?: string }): ReactNode {
  const at = word ? title.indexOf(word) : -1
  if (!word || at < 0) return <span>{title}</span>
  return (
    <span>
      {title.slice(0, at)}
      <span className="hl">{word}</span>
      {title.slice(at + word.length)}
    </span>
  )
}

/** 흰 카드 — 1쪽은 왼쪽 위 남색 번호, 2쪽은 코랄 하트 */
function Card({ name, num, title, hl, children }: { name: string; num?: number; title: string; hl?: string; children: ReactNode }): ReactNode {
  return (
    <section className={`card ${name}`}>
      {num ? <span className="num">{num}</span> : <HeartIcon />}
      <h2>
        <Highlight title={title} word={hl} />
      </h2>
      {children}
    </section>
  )
}

function Sentences({ lines }: { lines: MarkedPart[][] }): ReactNode {
  return (
    <div className="sentences">
      {lines.map((line, i) => (
        <p key={i} className="sentence">
          <span>
            “<Marked parts={line} />”
          </span>
        </p>
      ))}
    </div>
  )
}

function SoundTile({ sound }: { sound: TargetSound }): ReactNode {
  return (
    <span className="tile" data-tone={tone(sound)}>
      {sound}
    </span>
  )
}

/** 낱자 묶음 — 자음은 칠한 칸 · 모음은 테두리 칸 (색 · 칠하기 두 가지로 나눠 흑백으로 찍어도 구분된다) */
function Letters({ jamo, className = '' }: { jamo: Jamo[]; className?: string }): ReactNode {
  return (
    <span className={`letters ${className}`}>
      {jamo.map((j, i) => (
        <span key={i} className="letter" data-role={j.role}>
          {j.text}
        </span>
      ))}
    </span>
  )
}

// ── 작은 그림 (SVG — 인쇄해도 또렷하다) ───────────────────────

const STAR_PATH =
  'M12 2.6c.5 0 .9.3 1.1.7l2.2 4.6 5 .7c1 .1 1.3 1.3.6 2l-3.6 3.5.9 5c.2.9-.8 1.6-1.6 1.2L12 18l-4.6 2.3c-.8.4-1.8-.3-1.6-1.2l.9-5-3.6-3.5c-.7-.7-.3-1.9.6-2l5-.7 2.2-4.6c.2-.4.6-.7 1.1-.7z'

/** 노란 별 색 — 쪽마다 한 번 두고 별들이 같이 쓴다 */
function StarDefs(): ReactNode {
  return (
    <svg className="defs" aria-hidden="true">
      <defs>
        <radialGradient id="mdv-star" cx="38%" cy="30%" r="75%">
          <stop offset="0" stopColor="#fff3a6" />
          <stop offset=".45" stopColor="#ffd23f" />
          <stop offset="1" stopColor="#f5a800" />
        </radialGradient>
      </defs>
    </svg>
  )
}

function Star({ style }: { style: CSSProperties }): ReactNode {
  return (
    <svg className="star" style={style} viewBox="0 0 24 24" aria-hidden="true">
      <path d={STAR_PATH} fill="url(#mdv-star)" />
    </svg>
  )
}

/** 잘 인식된 소리 옆 — 체크 별 */
function ResultStar(): ReactNode {
  return (
    <svg className="result__star" viewBox="0 0 24 24" aria-hidden="true">
      <path d={STAR_PATH} fill="url(#mdv-star)" />
      <path d="M8.3 11.5l2.6 2.6 4.9-5.1" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function WhiteCloud({ style }: { style: CSSProperties }): ReactNode {
  return (
    <svg className="white-cloud" style={style} viewBox="0 0 60 30" aria-hidden="true">
      <path d="M14 28a9 9 0 0 1-1.5-17.9A12 12 0 0 1 35 6.5 10 10 0 0 1 48.5 15 7 7 0 0 1 47 28z" />
    </svg>
  )
}

function HeartIcon(): ReactNode {
  return (
    <svg className="icon-h2" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 20.5s-8-4.9-8-10.6A4.5 4.5 0 0 1 12 7a4.5 4.5 0 0 1 8 2.9c0 5.7-8 10.6-8 10.6z" fill="#fe6a4e" />
    </svg>
  )
}

function BulbIcon(): ReactNode {
  return (
    <svg className="memo__icon" viewBox="0 0 32 32" aria-hidden="true">
      <circle cx="16" cy="16" r="16" fill="#e4d8ff" />
      <path
        d="M16 8.5a5.6 5.6 0 0 0-3.3 10.1c.6.5 1 1.2 1 2v.6h4.6v-.6c0-.8.4-1.5 1-2A5.6 5.6 0 0 0 16 8.5z"
        fill="#fff"
        stroke="#5b46b5"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path d="M14 24h4" stroke="#5b46b5" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  )
}

function MicIcon(): ReactNode {
  return (
    <svg className="why__icon" viewBox="0 0 40 40" aria-hidden="true">
      <circle cx="20" cy="20" r="20" fill="#d6ecff" />
      <rect x="15.5" y="9" width="9" height="15" rx="4.5" fill="#fff" stroke="#1d5fc9" strokeWidth="1.8" />
      <path d="M12 20.5a8 8 0 0 0 16 0M20 28.5V32" fill="none" stroke="#1d5fc9" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  )
}

function SmileIcon(): ReactNode {
  return (
    <svg className="why__icon" viewBox="0 0 40 40" aria-hidden="true">
      <circle cx="20" cy="20" r="20" fill="#ffe0e9" />
      <circle cx="20" cy="20" r="10" fill="#fff" stroke="#d9466f" strokeWidth="1.8" />
      <circle cx="16.4" cy="18" r="1.3" fill="#d9466f" />
      <circle cx="23.6" cy="18" r="1.3" fill="#d9466f" />
      <path d="M15.8 22.2a5 5 0 0 0 8.4 0" fill="none" stroke="#d9466f" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  )
}

function BookIcon(): ReactNode {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M3 5.5c2.8-1 5.8-.8 9 1v12.5c-3.2-1.8-6.2-2-9-1z M21 5.5c-2.8-1-5.8-.8-9 1v12.5c3.2-1.8 6.2-2 9-1z"
        fill="#eaf4ff"
        stroke="#1d5fc9"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function HeadphoneIcon(): ReactNode {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 14v-2a8 8 0 0 1 16 0v2" fill="none" stroke="#5a6780" strokeWidth="1.8" />
      <rect x="3" y="13" width="4.4" height="7" rx="2" fill="#5a6780" />
      <rect x="16.6" y="13" width="4.4" height="7" rx="2" fill="#5a6780" />
    </svg>
  )
}

function InfoIcon(): ReactNode {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="11" fill="#1d5fc9" />
      <path d="M12 10.5v6.2" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" />
      <circle cx="12" cy="7.3" r="1.4" fill="#fff" />
    </svg>
  )
}

function CalendarIcon(): ReactNode {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="3.5" y="5" width="17" height="15" rx="4" fill="#ffe0e9" stroke="#e05a86" strokeWidth="1.6" />
      <path d="M3.5 10h17M8.5 3v4M15.5 3v4" stroke="#e05a86" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  )
}

/** 머리띠 아래 구름: 뒤 분홍 3개 → 가운데 흰 구름 → 양 끝 흰 구름 → 바닥을 바탕색으로 흐리게 */
function HeadClouds(): ReactNode {
  return (
    <>
      <Cutout art={SKY.pink0} className="c3d" style={{ left: '-8mm', width: '58mm', bottom: '9mm', opacity: 0.95, zIndex: 1 }} />
      <Cutout art={SKY.pink1} className="c3d" style={{ left: '68mm', width: '52mm', bottom: '3mm', opacity: 0.85, zIndex: 1 }} />
      <Cutout art={SKY.pink2} className="c3d" style={{ right: '-10mm', width: '62mm', bottom: '10mm', opacity: 0.95, zIndex: 1 }} />
      <img className="c3d" src={cloudAsym} style={{ left: '56mm', width: '106mm', height: '27mm', bottom: '-1mm', zIndex: 2 }} alt="" />
      <Cutout art={SKY.right} className="c3d" style={{ left: '118mm', width: '54mm', bottom: '-12mm', zIndex: 2 }} />
      <Cutout art={SKY.left} className="c3d" style={{ left: '-6mm', width: '92mm', bottom: '-3mm', zIndex: 2 }} />
      <Cutout art={SKY.right} className="c3d" style={{ right: '-6mm', width: '84mm', bottom: '-3mm', zIndex: 2 }} />
      <div className="fadeout" />
    </>
  )
}

/** 2쪽 머리띠 아래 구름 — 1쪽과 같은 구성을 낮은 띠에 맞게 작게 */
function BandClouds(): ReactNode {
  return (
    <>
      <Cutout art={SKY.pink0} className="c3d" style={{ left: '-10mm', width: '44mm', bottom: '6mm', opacity: 0.95, zIndex: 1 }} />
      <Cutout art={SKY.pink1} className="c3d" style={{ left: '70mm', width: '40mm', bottom: '3mm', opacity: 0.85, zIndex: 1 }} />
      <Cutout art={SKY.pink2} className="c3d" style={{ right: '24mm', width: '44mm', bottom: '5mm', opacity: 0.9, zIndex: 1 }} />
      <img className="c3d" src={cloudAsym} style={{ left: '52mm', width: '88mm', height: '20mm', bottom: '-1mm', zIndex: 2 }} alt="" />
      <Cutout art={SKY.left} className="c3d" style={{ left: '-6mm', width: '70mm', bottom: '-3mm', zIndex: 2 }} />
      <Cutout art={SKY.right} className="c3d" style={{ right: '-6mm', width: '64mm', bottom: '-3mm', zIndex: 2 }} />
      <div className="fadeout" />
    </>
  )
}

// ── 1쪽 ───────────────────────────────────────────────────

function Head({ c }: { c: Pick<ReportContent, 'title' | 'brand' | 'subtitle' | 'job'> }): ReactNode {
  const [first = '', second = '', ...rest] = c.title.split(' ')
  const brand = c.brand.split(' ')
  return (
    <header className="head">
      <WhiteCloud style={{ left: '92mm', top: '6mm', width: '20mm' }} />
      <WhiteCloud style={{ left: '150mm', top: '3mm', width: '14mm', opacity: 0.7 }} />
      <Star style={{ left: '118mm', top: '27mm', width: '8mm', transform: 'rotate(-12deg)' }} />
      <Star style={{ right: '7mm', top: '9mm', width: '6mm', transform: 'rotate(14deg)' }} />
      {/* 가운데 낱말만 파랑 (MY DREAM VOICE) */}
      <p className="brand">
        {brand.map((w, i) => (i === 1 ? <b key={i}>{w} </b> : `${w} `))}
      </p>
      <h1>
        {first} <span className="hl">{second}</span> {rest.join(' ')}
      </h1>
      <p className="head__sub">
        <CalendarIcon />
        <span>{c.subtitle}</span>
      </p>
      <div className="head__halo" />
      <Cutout art={ART[c.job]} className="head__art" />
      <HeadClouds />
    </header>
  )
}

/** ① 오늘 참여한 직업 + 말한 문장 — 왼쪽에 기운 직업 카드 */
function Record({ job, record }: { job: JobId; record: ReportContent['record'] }): ReactNode {
  const [name, scene] = record.jobLine.split(' — ')
  return (
    <Card name="record-card" num={1} title={record.jobTitle} hl="직업">
      <div className="record">
        <div className="record__card-wrap">
          <div className="record__blob" />
          <img className="record__card" src={CARD[job]} alt="" />
        </div>
        <div className="record__text">
          <p className="job__line">
            <span className="badge">{name}</span>
            <span>{scene}</span>
          </p>
          <div>
            <p className="sub-title">{record.spokenTitle}</p>
            <Sentences lines={record.lines} />
            <p className="legend">
              {record.legend.map((l) => (
                <mark key={l.sound} data-tone={tone(l.sound)}>
                  {l.name}
                </mark>
              ))}
              <span>{record.legendNote}</span>
            </p>
          </div>
        </div>
      </div>
    </Card>
  )
}

/** ② 오늘 살펴본 소리 */
/** memo = 「왜 이 소리를 살펴봤나요?」 — PDF에만 둔다 (P-07 미리보기는 false · 2026-12-04 T-16) */
function Sounds({ sounds, memo = true }: { sounds: ReportContent['sounds']; memo?: boolean }): ReactNode {
  return (
    <Card name="sounds" num={2} title={sounds.title} hl="소리">
      <div className="pair">
        {sounds.items.map((item) => (
          <div key={item.sound} className="sound" data-tone={tone(item.sound)}>
            <div className="sound__head">
              <SoundTile sound={item.sound} />
              <div>
                <h3>{item.name}</h3>
                <p>{item.desc}</p>
                <Letters jamo={item.pattern} className="letters--key" />
              </div>
            </div>
            <div className="words">
              {item.words.map((word, i) => (
                <div key={i} className="word">
                  <span className="word__text">
                    <Marked parts={word} />
                  </span>
                  <span className="word__jamo">
                    {item.jamo[i].map((group, j) => (
                      <Letters key={j} jamo={group} />
                    ))}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
      {memo && (
        <div className="memo">
          <BulbIcon />
          <div>
            <h3>{sounds.whyTitle}</h3>
            <p>{sounds.why}</p>
          </div>
        </div>
      )}
    </Card>
  )
}

/** ③ 오늘의 관찰 결과 — 잘 인식된 소리는 노란 바탕 + 체크 별 */
function Observation({ observation }: { observation: ReportContent['observation'] }): ReactNode {
  return (
    <Card name="observation" num={3} title={observation.title} hl="관찰 결과">
      <div className="pair">
        {observation.items.map((o) => (
          <div key={o.sound} className={o.well ? 'result result--well' : 'result'}>
            <SoundTile sound={o.sound} />
            <div className="result__text">
              <strong>{o.text}</strong>
              <span>{o.caption}</span>
            </div>
            {o.well && <ResultStar />}
          </div>
        ))}
      </div>
      <p className="fine">{observation.scope}</p>
    </Card>
  )
}

// ── 2쪽 ───────────────────────────────────────────────────

function Band({ title }: { title: string }): ReactNode {
  return (
    <header className="band">
      <Star style={{ left: '68mm', top: '6mm', width: '6.5mm', transform: 'rotate(-10deg)' }} />
      <h1>
        <span className="hl">{title}</span>
      </h1>
      <Cutout art={GIRL_BUST} className="band__art" />
      <BandClouds />
    </header>
  )
}

function Reason({ reason }: { reason: NonNullable<ReportContent['reason']> }): ReactNode {
  const icons = [<MicIcon key="mic" />, <SmileIcon key="smile" />]
  return (
    <Card name="reason" title={reason.title}>
      <div className="whys">
        {reason.items.map((r, i) => (
          <div key={r.label} className="why">
            {icons[i]}
            <div>
              <h3>{r.label}</h3>
              <p>{r.text}</p>
            </div>
          </div>
        ))}
      </div>
      <p className="reason__note">{reason.note}</p>
    </Card>
  )
}

function Practice({ practice }: { practice: NonNullable<ReportContent['practice']> }): ReactNode {
  return (
    <Card name="practice" title={practice.title} hl="들어 보세요">
      <p>{practice.body}</p>
      <p className="read-bubble">
        <BookIcon />
        <span>{practice.readAloud}</span>
      </p>
      <Sentences lines={practice.sentences} />
      <div className="memo">
        <BulbIcon />
        <div>
          <h3>{practice.tipTitle}</h3>
          <p>{practice.tip}</p>
        </div>
      </div>
    </Card>
  )
}

function Hearing({ hearing }: { hearing: ReportContent['hearing'] }): ReactNode {
  return (
    <Card name="hearing" title={hearing.title}>
      <p>{hearing.body}</p>
      <p className="chips hearing__files">
        <span className="label">
          <HeadphoneIcon />
          {hearing.filesLabel}
        </span>
        {hearing.files.map((f) => (
          <span key={f} className="chip">
            {f}
          </span>
        ))}
      </p>
      <h3>{hearing.ifTitle}</h3>
      <ol>
        {hearing.steps.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
      <p className="hearing__caution">
        <InfoIcon />
        <span>{hearing.caution}</span>
      </p>
    </Card>
  )
}

/** 구름 말풍선 외곽선 (200×100 기준 — 말풍선 크기에 맞춰 늘어난다) */
const CLOUD_D =
  'M16,34 A20,20 0 0,1 52,15 A26,24 0 0,1 100,7 A26,24 0 0,1 148,14 A20,20 0 0,1 184,34 A16,20 0 0,1 184,72 A20,18 0 0,1 148,91 A30,22 0 0,1 100,95 A30,22 0 0,1 52,91 A20,18 0 0,1 16,72 A16,20 0 0,1 16,34 Z'

/** 마무리 문장을 "되어"에서 나눈다 — "오늘 든든한 경찰관이 되어 | 모두의 안전을 지켰어요!" */
function splitClosing(text: string): { first: string; rest: string } {
  const at = text.indexOf('되어 ')
  return at < 0 ? { first: '', rest: text } : { first: text.slice(0, at + 2), rest: text.slice(at + 3) }
}

function BubbleLines({ text, lastWords }: { text: string; lastWords: number }): ReactNode {
  const { first, rest } = splitClosing(text.replace(/!$/, ''))
  const words = rest.split(' ')
  const cut = Math.max(0, words.length - lastWords)
  const mid = words.slice(0, cut).join(' ')
  const last = `${words.slice(cut).join(' ')}!`
  return (
    <>
      {first && <span className="cl-l1">{first}</span>}
      {mid && (
        <span className="cl-l2">
          <b>{mid}</b>
        </span>
      )}
      <span className="cl-l3">{last}</span>
    </>
  )
}

/** 구름 말풍선 2줄 — 첫 줄은 "되어" 앞 낱말(직업 이름)을 알약으로, 둘째 줄은 양옆에 장식 */
function CloudLines({ text, deco }: { text: string; deco: Art }): ReactNode {
  const { first, rest } = splitClosing(text)
  if (!first) return <span className="cl-row">{text}</span>
  const words = first.split(' ') // [..., '아이돌이', '되어']
  const job = words[words.length - 2] ?? ''
  const name = /[이가]$/.test(job) ? job.slice(0, -1) : job
  const before = words.slice(0, -2).join(' ')
  return (
    <>
      <span className="cl-row">
        {before}
        <b className="cl-pill">{name}</b>
        {job.slice(name.length)} 되어
      </span>
      <span className="cl-row">
        <Cutout art={deco} className="cl-st" />
        {rest}
        <Cutout art={deco} className="cl-st" />
      </span>
    </>
  )
}

/** 남은 자리를 다 채운다 — 잘 인식된 리포트는 자리가 넓어 장면이 커진다 (report.css .page--roomy) */
function Closing({ c }: { c: Pick<ReportContent, 'job' | 'closing'> }): ReactNode {
  const s = SCENE[c.job]
  const cloud = s.bubble.kind === 'cloud'
  return (
    <section className={`closing closing--${c.job}`}>
      <img className="cl-bg" src={s.bg} alt="" />
      <Cutout art={s.girl} className="cl-kid cl-girl" />
      <Cutout art={s.boy} className="cl-kid cl-boy" />
      {s.fly && <Cutout art={s.fly} className="cl-fly" />}
      {s.car && <Cutout art={s.car} className="cl-car" />}
      <div className={cloud ? 'cl-bubble cl-bubble--cloud' : 'cl-bubble'}>
        <span className="cl-badge-wrap">
          <i className="cl-ray r1" />
          <i className="cl-ray r2" />
          <i className="cl-ray r3" />
          <i className="cl-ray r4" />
          <Cutout art={s.badge} className="cl-badge" />
        </span>
        {cloud && (
          <svg className="cl-cloud" viewBox="0 0 200 100" preserveAspectRatio="none" aria-hidden="true">
            <path className="o" d={CLOUD_D} />
            <path className="i" d={CLOUD_D} />
          </svg>
        )}
        {s.bubble.kind === 'cloud' ? (
          <CloudLines text={c.closing} deco={s.bubble.deco} />
        ) : (
          <BubbleLines text={c.closing} lastWords={s.bubble.lastWords} />
        )}
        <i className="cl-line" />
      </div>
    </section>
  )
}

/**
 * P-07 A모드 — 마무리 장면만 작게 (2026-12-09 사용자 "보고서 마지막 영역을 작은 버전으로 · 직업별로")
 * 높이는 report.css .page--closing이 고정한다 — PDF처럼 남은 자리를 채우지 않는다
 */
export function ClosingOnlyPage({ job, closing }: Pick<ReportContent, 'job' | 'closing'>): ReactNode {
  return (
    <div className="page page--2 page--closing">
      <main>
        <Closing c={{ job, closing }} />
      </main>
    </div>
  )
}

function Foot({ page, children }: { page: number; children?: ReactNode }): ReactNode {
  return (
    <footer className="foot">
      <p>{children}</p>
      <span>{page} / 2</span>
    </footer>
  )
}

export function ReportPage({ content: c }: { content: ReportContent }): ReactNode {
  return (
    <>
      <StarDefs />
      <div className="page page--1">
        <Head c={c} />
        <main>
          <Record job={c.job} record={c.record} />
          <Sounds sounds={c.sounds} />
          <Observation observation={c.observation} />
        </main>
        <Foot page={1} />
      </div>

      <div className={c.reason ? 'page page--2' : 'page page--2 page--roomy'}>
        <Band title={c.guardianTitle} />
        <main>
          {c.reason && <Reason reason={c.reason} />}
          {c.practice && <Practice practice={c.practice} />}
          <Hearing hearing={c.hearing} />
          <Closing c={c} />
        </main>
        <Foot page={2}>{c.disclaimer}</Foot>
      </div>
    </>
  )
}

// ── P-07 리포트 미리보기 (2026-12-09) ─────────────────────────

/**
 * ③ 자리의 빈 카드 — P-07 미리보기에서 흐림 밑에 깐다. **글자가 없다.**
 * 칸 수(2) · 크기는 고정이다 — 나이 · 결과에 따라 모양이 달라지면 그것도 노출이다 (CLAUDE.md 금지사항 7).
 */
function GhostCard(): ReactNode {
  return (
    <section className="card ghost" aria-hidden="true">
      <span className="num">3</span>
      <div className="ghost__title" />
      <div className="pair">
        {/* 흐림 밑에서도 "칸이 있구나"가 보이게 색 칸 + 막대만 — 소리 · 결과와 무관하게 늘 파랑 하나 · 산호 하나 */}
        <div className="ghost__row" data-tone="r">
          <i className="ghost__tile" />
          <i className="ghost__bar" />
        </div>
        <div className="ghost__row" data-tone="s">
          <i className="ghost__tile" />
          <i className="ghost__bar" />
        </div>
      </div>
      <div className="ghost__line" />
    </section>
  )
}

/**
 * P-07 [분석 및 프린트] 오른쪽의 리포트 미리보기 — PDF 1쪽과 **같은 틀**의 머리 · ① · ②만 그린다.
 * 관찰 결과를 받지 않는다(buildReportFront — 나이 · 직업 · 날짜만). ③은 글자 없는 빈 카드, 2쪽은 없다.
 * ② 아래쪽부터는 P-07이 흐리게 덮는다. 「왜 이 소리를 살펴봤나요?」 메모는 그리지 않는다 — PDF에만 둔다 (2026-12-04 · T-16).
 * 그래서 ③ 빈 카드가 ② 바로 밑, 간유리 판 아래에 온다 (흐린 것이 보이게 — 2026-12-09 사용자 "티 나게").
 */
export function ReportFrontPage({ front }: { front: ReportFront }): ReactNode {
  return (
    <>
      <StarDefs />
      <div className="page page--1 page--preview">
        <Head c={{ ...front, brand: REPORT_BRAND }} />
        <main>
          <Record job={front.job} record={front.record} />
          <Sounds sounds={front.sounds} memo={false} />
          <GhostCard />
        </main>
      </div>
    </>
  )
}
