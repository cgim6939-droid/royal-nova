// 금액 짧게 쓰기: 한국식 만·억 단위. 9,999 까지는 그대로, 1만부터 "2.5만", "300만", "1.2억".

const trim = (v: number, digits: number) => String(+v.toFixed(digits));

export function won(n: number): string {
  const sign = n < 0 ? '-' : '';
  const a = Math.abs(Math.round(n));
  if (a < 10_000) return sign + a.toLocaleString('ko-KR');
  if (a < 100_000_000) {
    const man = a / 10_000;
    return `${sign}${trim(man, man < 10 ? 1 : 0)}만`;
  }
  const eok = a / 100_000_000;
  return `${sign}${trim(eok, eok < 10 ? 1 : 0)}억`;
}
