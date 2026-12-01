/**
 * src/main/config.ts — 키오스크 런타임 설정
 *
 * exe 옆의 kiosk.config.json을 index.ts가 읽어 process.env에 넣는다.
 * 여기서는 항상 process.env를 직접 읽어 늦게 초기화된 값도 반영한다.
 *
 * kiosk.config.json 형식:
 *   { "kioskId": "kiosk1", "serverUrl": "http://192.168.1.100:8080" }
 */

/** 키오스크 식별자 — sessionId prefix · 리포트 kioskId */
export const kioskId = (): string => process.env['MDV_KIOSK_ID'] ?? 'kiosk1'

/** 백엔드 서버 주소 — 없으면 mock 모드 */
export const serverUrl = (): string | undefined => process.env['MDV_SERVER_URL']
