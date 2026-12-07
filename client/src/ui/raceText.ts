// 서킷 대결(레이스·드리프트 배틀·술래잡기) 화면 문구: 모드 이름, 순위 정렬, 선수별 상태, 결과 기록.
// 대결 패널(race.ts)과 배팅 패널이 같이 쓴다.

import { RACE_LAPS, RACE_MODES, type RaceMode, type RaceRacer, type RaceResult, type RaceView } from '../../../shared/cars.ts';

export const modeTitle = (m: RaceMode) => `${RACE_MODES[m].icon} ${RACE_MODES[m].name}`;

/** 시간 제한이 있는 대결 (남은 시간을 보여 준다) */
export const timed = (m: RaceMode) => m !== 'race';

const sec = (ms: number) => `${(ms / 1000).toFixed(1)}초`;

/** 술래 시간: 지금 술래면 술래가 된 뒤 지난 시간까지 더한다 */
export function itTime(v: RaceView, r: RaceRacer) {
  return (r.score ?? 0) + (v.it === r.id ? v.itFor ?? 0 : 0);
}

/** 순위판 순서: 기권은 맨 아래 */
export function order(v: RaceView): RaceRacer[] {
  const dnf = (r: RaceRacer) => (r.lap < 0 ? 1 : 0);
  const list = [...v.racers];
  if (v.mode === 'drift') return list.sort((a, b) => dnf(a) - dnf(b) || (b.score ?? 0) - (a.score ?? 0));
  if (v.mode === 'tag') return list.sort((a, b) => dnf(a) - dnf(b) || itTime(v, a) - itTime(v, b));
  return list.sort((a, b) => (a.place ?? 99) - (b.place ?? 99) || b.lap - a.lap);
}

/** 선수 한 명의 상태 글자 */
export function stateOf(v: RaceView, r: RaceRacer, withTime = true): string {
  if (r.lap < 0) return '기권';
  if (v.mode === 'drift') return `${(r.score ?? 0).toLocaleString()}점`;
  if (v.mode === 'tag') return `${v.it === r.id ? '🚓 술래 · ' : ''}${sec(itTime(v, r))}`;
  if (r.place) return withTime ? `${r.place}위 · ${(r.ms! / 1000).toFixed(1)}초` : `${r.place}위`;
  return v.phase === 'racing' || withTime ? `${Math.max(0, r.lap)}/${RACE_LAPS}` : '';
}

/** 결과 시상대의 기록 */
export function resultRec(r: RaceResult): string {
  if (r.score !== undefined) return `${r.score.toLocaleString()}점`;
  if (r.it !== undefined) return `술래 ${sec(r.it)}`;
  return `${(r.ms / 1000).toFixed(2)}초`;
}
export function resultTitle(results: RaceResult[]): string {
  if (results.some((r) => r.score !== undefined)) return RACE_MODES.drift.name;
  if (results.some((r) => r.it !== undefined)) return RACE_MODES.tag.name;
  return RACE_MODES.race.name;
}
