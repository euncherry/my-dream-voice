/**
 * report/ReportPage.tsx — 보호자 리포트 PDF (A4 세로 2쪽)
 *
 * 문구는 전부 shared/report.ts에서 온다 — 여기에 글을 쓰지 않는다.
 * 모양은 styles/report.css — 디자인을 바꿀 때 보는 곳:
 *   색 · 글꼴 · 여백  → report.css 맨 위 토큰
 *   블록 하나의 모양  → 아래 블록 컴포넌트 하나 + report.css의 같은 번호 칸 (①~⑨ = 기획 명세의 블록 번호)
 *   그림              → assets/report/<직업>.jpg(하늘색 바탕) + <직업>-mask.webp(투명도) — 크기가 같아야 한다
 * 블록을 더하거나 글을 키우면 40가지가 모두 2쪽인지 다시 본다 (D-01 · MDV_REPORT_SAMPLES).
 */

import type { ReactNode } from 'react'
import type { Jamo, ReportContent } from '@shared/report'
import type { JobId, MarkedPart, TargetSound } from '@shared/types'
import logo from '../assets/report/logo.jpg'
import logoMask from '../assets/report/logo-mask.webp?inline'
import police from '../assets/report/police.jpg'
import policeMask from '../assets/report/police-mask.webp?inline'
import singer from '../assets/report/singer.jpg'
import singerMask from '../assets/report/singer-mask.webp?inline'
import astronaut from '../assets/report/astronaut.jpg'
import astronautMask from '../assets/report/astronaut-mask.webp?inline'
import creator from '../assets/report/creator.jpg'
import creatorMask from '../assets/report/creator-mask.webp?inline'
import policeCard from '../assets/report/cards/police.jpg'

/** 투명 그림을 PDF에 그대로 넣으면 1장에 0.9MB가 된다 — JPEG + 가림판(투명도)으로 나눠 넣는다. 가림판은 file:// 에서 막히지 않게 data: 로 싣는다 */
interface Art {
  src: string
  mask: string
}

const LOGO: Art = { src: logo, mask: logoMask }
const ART: Record<JobId, Art> = {
  police: { src: police, mask: policeMask },
  singer: { src: singer, mask: singerMask },
  astronaut: { src: astronaut, mask: astronautMask },
  creator: { src: creator, mask: creatorMask },
}

/**
 * 직업 카드 (② 오늘 참여한 직업 옆 · 세로 3:4 · 2026-12-04 사용자가 준 그림 — 받은 원본의 바깥 검은 모서리는 흰색으로 칠해 넣었다).
 * ⚠️ 지금은 경찰관 카드만 받았다 — 다른 직업도 경찰관 카드를 쓴다. 받으면 cards/<직업>.jpg 를 넣고 여기만 바꾼다
 */
const CARD: Record<JobId, string> = {
  police: policeCard,
  singer: policeCard,
  astronaut: policeCard,
  creator: policeCard,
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

function Cutout({ art, className }: { art: Art; className: string }): ReactNode {
  return <img className={`cutout ${className}`} src={art.src} style={{ maskImage: `url("${art.mask}")` }} alt="" />
}

function Block({ title, name, children }: { title: string; name: string; children: ReactNode }): ReactNode {
  return (
    <section className={`block ${name}`}>
      <h2>{title}</h2>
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

/** 구름 가장자리 — 그림 파일 대신 선으로 그려 인쇄해도 또렷하다 */
function Clouds(): ReactNode {
  return (
    <svg className="clouds" viewBox="0 0 210 18" preserveAspectRatio="none" aria-hidden="true">
      <path
        className="clouds__back"
        d="M0 18V9c6-5 15-4 19 1 4-8 19-9 24-1 6-5 16-4 20 2 5-7 17-8 23-1 5-6 17-6 22 0 5-7 18-8 24 0 5-6 16-6 21 0 5-7 18-7 23 0 4-5 12-5 16-1 5-4 13-4 18 0v9z"
      />
      <path
        className="clouds__front"
        d="M0 18v-5c8-4 17-3 21 1 6-6 20-6 26 0 6-5 19-5 25 0 7-6 21-6 27 0 6-5 18-5 24 0 7-6 20-6 26 0 6-5 18-5 23 0 6-5 17-5 22 0 5-3 11-3 16-1v5z"
      />
    </svg>
  )
}

function Check(): ReactNode {
  return (
    <svg className="check" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="12" />
      <path d="M6.8 12.4l3.6 3.6 6.9-7.6" />
    </svg>
  )
}

// ── 블록 ①~⑨ ──────────────────────────────────────────────

function Head({ c }: { c: ReportContent }): ReactNode {
  return (
    <header className="head">
      <div className="head__text">
        <Cutout art={LOGO} className="head__logo" />
        <h1>
          {c.title.split(' ').map((word, i) => (
            <span key={i}>{word} </span>
          ))}
        </h1>
        <p className="head__sub">{c.subtitle}</p>
      </div>
      <Cutout art={ART[c.job]} className="head__art" />
      <Clouds />
    </header>
  )
}

/** 오늘 참여한 직업 + 말한 문장 — 왼쪽에 직업 카드(세로), 오른쪽에 두 블록 */
function Record({ job, record }: { job: JobId; record: ReportContent['record'] }): ReactNode {
  return (
    <div className="record">
      <img className="record__card" src={CARD[job]} alt="" />
      <div className="record__text">
        <Block title={record.jobTitle} name="job">
          <p className="job__line">{record.jobLine}</p>
        </Block>
        <Block title={record.spokenTitle} name="spoken">
          <Sentences lines={record.lines} />
          <p className="legend">
            {record.legend.map((l) => (
              <mark key={l.sound} data-tone={tone(l.sound)}>
                {l.name}
              </mark>
            ))}
            <span>{record.legendNote}</span>
          </p>
        </Block>
      </div>
    </div>
  )
}

function Sounds({ sounds }: { sounds: ReportContent['sounds'] }): ReactNode {
  return (
    <Block title={sounds.title} name="sounds">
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
      <div className="memo">
        <h3>{sounds.whyTitle}</h3>
        <p>{sounds.why}</p>
      </div>
    </Block>
  )
}

function Observation({ observation }: { observation: ReportContent['observation'] }): ReactNode {
  return (
    <Block title={observation.title} name="observation">
      <div className="pair">
        {observation.items.map((o) => (
          <div key={o.sound} className="result">
            <SoundTile sound={o.sound} />
            <div className="result__text">
              <strong>{o.text}</strong>
              <span>{o.caption}</span>
            </div>
            {o.well && <Check />}
          </div>
        ))}
      </div>
      <p className="fine">{observation.scope}</p>
    </Block>
  )
}

function Reason({ reason }: { reason: NonNullable<ReportContent['reason']> }): ReactNode {
  return (
    <Block title={reason.title} name="reason">
      <div className="pair">
        {reason.items.map((r) => (
          <div key={r.label} className="why">
            <h3>{r.label}</h3>
            <p>{r.text}</p>
          </div>
        ))}
      </div>
      <p className="reason__note">{reason.note}</p>
    </Block>
  )
}

function Practice({ practice }: { practice: NonNullable<ReportContent['practice']> }): ReactNode {
  return (
    <Block title={practice.title} name="practice">
      <p>{practice.body}</p>
      <Sentences lines={practice.sentences} />
      <div className="memo">
        <h3>{practice.tipTitle}</h3>
        <p>{practice.tip}</p>
      </div>
    </Block>
  )
}

function Hearing({ hearing }: { hearing: ReportContent['hearing'] }): ReactNode {
  return (
    <Block title={hearing.title} name="hearing">
      <p>{hearing.body}</p>
      <p className="chips hearing__files">
        <span>{hearing.filesLabel}</span>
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
      <p className="hearing__caution">{hearing.caution}</p>
    </Block>
  )
}

/** 남은 자리를 다 채운다 — 잘 인식된 리포트는 자리가 넓어 그림이 커지고 글이 위로 간다 (report.css .page--roomy) */
function Closing({ c }: { c: ReportContent }): ReactNode {
  return (
    <section className="closing">
      <p>{c.closing}</p>
      <Cutout art={ART[c.job]} className="closing__art" />
      <Clouds />
    </section>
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
