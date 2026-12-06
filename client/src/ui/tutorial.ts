// 처음 온 사람을 위한 안내 (몇 장짜리 카드). 도움말 버튼으로 언제든 다시 볼 수 있고, 마지막에 화질 설정도 있다.

const SEEN_KEY = 'casino.tutorial.v1';
const touch = matchMedia('(pointer: coarse)').matches;

interface Step {
  icon: string;
  title: string;
  body: string;
}

const STEPS: Step[] = [
  {
    icon: '👋',
    title: 'ROYAL NOVA에 온 걸 환영해요',
    body: `<p>친구들과 <b>가상 칩</b>으로 노는 3D 카지노예요. 진짜 돈은 전혀 쓰지 않아요.</p>
      <ul><li>처음엔 <b>1,000칩</b>으로 시작해요.</li><li>17가지 게임에서 칩을 불리고, 레벨을 올리고, 랭킹 1등을 노려 보세요.</li>
      <li>칩을 다 잃어도 괜찮아요. 10칩 미만이 되면 왼쪽 위 <b>칩 리필</b>로 300칩을 받아요 (20분에 한 번).</li></ul>`,
  },
  {
    icon: '🕹️',
    title: '움직이기',
    body: touch
      ? `<ul><li><b>왼쪽 아래 조이스틱</b>을 끌어서 걸어요. 끝까지 밀면 달려요.</li><li>화면 아무 데나 <b>끌면</b> 둘러봐요.</li><li><b>두 손가락</b>으로 벌리면 확대해요.</li></ul>`
      : `<ul><li><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> (또는 방향키)로 걸어요. <kbd>Shift</kbd>를 누르면 달려요.</li>
         <li>마우스를 <b>끌면</b> 둘러보고, <b>휠</b>로 확대·축소해요.</li><li>밖의 광장에서 시작해요. 레드카펫을 따라 정문으로 들어가세요!</li></ul>`,
  },
  {
    icon: '🎰',
    title: '게임하기',
    body: `<ol><li>테이블 가까이 가면 화면 아래에 <b>"${touch ? '탭해서' : 'E ·'} 게임 하기"</b>가 떠요. ${touch ? '탭' : '<kbd>E</kbd>'}하면 앉아요.</li>
      <li>칩 크기(금액)를 고르고, 걸고 싶은 곳을 눌러 베팅해요.</li>
      <li>게임마다 패널 위 <b>❓ 규칙</b>을 누르면 하는 법·배당·팁이 자세히 나와요. 처음 앉는 게임은 자동으로 펼쳐져요.</li></ol>
      <div class="tut-games"><span>쉬움 🙂 블랙잭 · 바카라 · 룰렛 · 식보 · 드래곤 타이거</span><span>짜릿함 ⚡ 크래시 · 마인스 · 하이로우 · 플링코 · 머니 휠 · 타워</span><span>머리 쓰기 🧠 비디오 포커</span><span>운빨 🍀 슬롯 · 키노 · 경마 · 크랩스</span><span>친구와 대결 ♠️ 텍사스 홀덤</span></div>`,
  },
  {
    icon: '📱',
    title: '칩 꾸준히 벌기: 폰 사업',
    body: `<ul><li>${touch ? '오른쪽 아래 <b>📱 폰</b>' : '<kbd>P</kbd> 또는 오른쪽 아래 <b>📱 폰</b>'} → <b>온라인 사업</b>을 사면 <b>10초마다</b> 칩이 들어와요.</li>
      <li>사업은 레벨을 올릴수록 수익이 커지고, 게임을 꺼 둬도 <b>최대 2시간치의 30%</b>를 받아요. 빨리 부자가 되긴 어렵지만 꾸준히 키우면 커져요.</li>
      <li>번 칩으로 <b>🎒 가방 · 👔 꾸미기</b>에서 옷과 액세서리를 살 수 있어요.</li></ul>`,
  },
  {
    icon: '⭐',
    title: '성장하기: 레벨 · 출석 · 미션',
    body: `<ul><li>칩을 <b>걸 때</b>와 <b>당첨될 때</b> 경험치가 쌓여요. 레벨이 오르면 <b>칩 보상</b>, 특정 레벨엔 <b>칭호</b>가 생겨요.</li>
      <li><b>출석 보상</b>: 매일 한 번, 7일 연속이면 7일째에 큰 상자 🎁</li>
      <li><b>오늘의 미션</b> 3개를 끝내고 보상을 받으세요. 3개 다 하면 보너스까지!</li>
      <li>${touch ? '<b>📋 미션</b> 버튼' : '<kbd>M</kbd> 또는 <b>📋 미션</b> 버튼'}에서 확인해요. 받을 보상이 있으면 빨간 점이 떠요.</li></ul>`,
  },
  {
    icon: '👥',
    title: '친구와 같이 놀기',
    body: `<ul><li>왼쪽 위 <b>초대 링크</b>를 복사해서 보내면 친구가 바로 이 방으로 와요.</li>
      <li>${touch ? '아래 채팅 칸' : '<kbd>Enter</kbd>'}로 채팅, 😀 버튼으로 리액션(캐릭터가 움직여요).</li>
      <li>오른쪽 위 순위표에서 이름을 누르면 <b>칩을 선물</b>할 수 있어요.</li>
      <li>누가 크게 따면 그 사람 자리에서 금화가 터져요 🎉</li></ul>`,
  },
];

export function tutorialSeen() {
  return localStorage.getItem(SEEN_KEY) === '1';
}

/** settings: 마지막 장 아래에 붙일 설정 HTML과 연결 함수 (게임 안에서만) */
export function openTutorial(opts: { start?: number; settings?: { html: string; bind: (root: HTMLElement) => void } } = {}) {
  document.getElementById('tutorial')?.remove();
  const root = document.createElement('div');
  root.id = 'tutorial';
  root.className = 'screen tut';
  let i = Math.max(0, Math.min(STEPS.length - 1, opts.start ?? 0));
  const close = () => {
    localStorage.setItem(SEEN_KEY, '1');
    root.remove();
    removeEventListener('keydown', onKey, true);
  };
  const render = () => {
    const s = STEPS[i];
    const last = i === STEPS.length - 1;
    root.innerHTML = `<div class="card tut-card">
      <button class="tut-x small ghost" data-act="close" aria-label="닫기">✕</button>
      <div class="tut-ic">${s.icon}</div>
      <div class="tut-step">${i + 1} / ${STEPS.length}</div>
      <h3>${s.title}</h3>
      <div class="tut-body">${s.body}</div>
      ${opts.settings ? `<div class="tut-settings">${opts.settings.html}</div>` : ''}
      <div class="tut-dots">${STEPS.map((_, k) => `<i class="${k === i ? 'on' : ''}" data-go="${k}"></i>`).join('')}</div>
      <div class="tut-nav">
        <button class="ghost" data-act="prev" ${i === 0 ? 'disabled' : ''}>이전</button>
        <button class="primary" data-act="${last ? 'close' : 'next'}">${last ? '시작하기 🎲' : '다음'}</button>
      </div>
    </div>`;
    if (opts.settings) opts.settings.bind(root.querySelector('.tut-settings')!);
  };
  root.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t === root) return close();
    const act = t.closest<HTMLElement>('[data-act]')?.dataset.act;
    const go = t.dataset.go;
    if (act === 'close') close();
    else if (act === 'next' && i < STEPS.length - 1) (i++, render());
    else if (act === 'prev' && i > 0) (i--, render());
    else if (go !== undefined) ((i = Number(go)), render());
  });
  const onKey = (e: KeyboardEvent) => {
    // 안내가 떠 있는 동안 게임 조작(이동 키 등)은 막는다
    e.stopPropagation();
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowRight' || e.key === 'Enter') i < STEPS.length - 1 ? (i++, render()) : close();
    else if (e.key === 'ArrowLeft' && i > 0) (i--, render());
  };
  addEventListener('keydown', onKey, true);
  render();
  document.body.appendChild(root);
}
