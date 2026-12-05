// 로딩 화면: 맵 사진 슬라이드쇼(켄 번스), 팁, 진행 막대. 실제 단계(접속·월드 생성 등)에 맞춰 setLoading 으로 목표치를 올리고,
// 그 사이엔 막대가 목표 쪽으로 천천히 기어간다.

const $ = (id: string) => document.getElementById(id)!;

const TIPS = [
  '💡 Shift를 누르면 달려요',
  '💡 테이블 앞에서 E를 누르면 게임을 시작해요',
  '💡 폰(P)에서 온라인 사업을 사면 10초마다 칩이 들어와요',
  '💡 홀덤은 사람이 부족하면 🤖 봇을 앉힐 수 있어요',
  '💡 식보·크랩스는 꾹 눌러서 주사위를 직접 던져요',
  '💡 크래시는 자동 캐시아웃을 정해 두면 안전해요',
  '💡 메뉴의 🏆 랭킹에서 친구들과 칩 순위를 겨뤄 보세요',
  '💡 꾸미기에서 모자·안경·정장으로 캐릭터를 바꿔요',
  '💡 채팅창 옆 😀로 리액션을 하면 캐릭터가 움직여요',
];

let target = 0;
let shown = 0;
let started = false;

export function setLoading(progress: number, text?: string) {
  target = Math.max(target, Math.min(1, progress));
  if (text) $('loading-text').textContent = text;
}

export function startLoadingScreen() {
  if (started) return;
  started = true;
  const slides = [...document.querySelectorAll<HTMLElement>('.ld-slide')];
  let slide = 0;
  let tip = Math.floor(Math.random() * TIPS.length);
  $('ld-tip').textContent = TIPS[tip];
  setInterval(() => {
    if ($('loading').classList.contains('hidden')) return;
    slides[slide].classList.remove('on');
    slide = (slide + 1) % slides.length;
    slides[slide].classList.add('on');
    $('ld-caption').textContent = slides[slide].dataset.cap ?? '';
  }, 5000);
  setInterval(() => {
    if ($('loading').classList.contains('hidden')) return;
    const el = $('ld-tip');
    el.style.opacity = '0';
    setTimeout(() => {
      tip = (tip + 1) % TIPS.length;
      el.textContent = TIPS[tip];
      el.style.opacity = '1';
    }, 400);
  }, 4500);
  const tick = () => {
    requestAnimationFrame(tick);
    if ($('loading').classList.contains('hidden')) return;
    // 목표까지 따라가되, 목표에 닿으면 다음 단계 쪽으로 아주 조금씩 기어간다
    const goal = Math.min(0.98, target + 0.08);
    shown += ((shown < target ? target : goal) - shown) * (shown < target ? 0.12 : 0.004);
    const pct = `${(shown * 100).toFixed(1)}%`;
    $('loading-fill').style.width = pct;
    $('loading-chip').style.left = pct;
  };
  tick();
}
