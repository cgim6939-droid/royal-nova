// 📲 홈 화면에 추가: 크롬·엣지·삼성 인터넷은 설치 창을 바로 띄우고,
// 아이폰 사파리처럼 설치 창이 없는 브라우저는 따라 하는 방법을 보여 준다. 이미 앱으로 열었으면 버튼을 숨긴다.

interface InstallPrompt extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferred: InstallPrompt | null = null;
const buttons: HTMLElement[] = [];

const standalone = () =>
  matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;

function refresh() {
  for (const b of buttons) b.classList.toggle('hidden', standalone());
}

function guide() {
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (ua.includes('Macintosh') && navigator.maxTouchPoints > 1);
  const steps = ios
    ? /CriOS|FxiOS|EdgiOS/.test(ua)
      ? ['주소창 오른쪽의 <b>공유 버튼(⬆️)</b>을 눌러요', '<b>홈 화면에 추가</b>를 골라요', '오른쪽 위 <b>추가</b>를 눌러요']
      : ['아래(또는 위) 막대의 <b>공유 버튼(⬆️)</b>을 눌러요', '목록을 내려 <b>홈 화면에 추가</b>를 골라요', '오른쪽 위 <b>추가</b>를 눌러요']
    : /Android/.test(ua)
      ? ['브라우저 오른쪽 위 <b>메뉴(⋮)</b>를 눌러요', '<b>홈 화면에 추가</b> 또는 <b>앱 설치</b>를 골라요', '<b>추가</b>(설치)를 눌러요']
      : ['주소창 오른쪽 끝의 <b>설치 아이콘(⊕)</b>을 눌러요', '없으면 브라우저 메뉴(⋮)에서 <b>앱 설치</b>를 골라요', '<b>설치</b>를 누르면 바탕화면·시작 메뉴에 생겨요'];
  const el = document.createElement('div');
  el.className = 'install-guide';
  el.innerHTML = `<div class="card"><h3>📲 홈 화면에 추가</h3><p>앱처럼 아이콘을 눌러 바로 들어오고, 주소창 없이 꽉 찬 화면으로 즐길 수 있어요.</p>
    <ol>${steps.map((s) => `<li>${s}</li>`).join('')}</ol><button class="primary">알겠어요</button></div>`;
  el.addEventListener('click', (e) => {
    if (e.target === el || (e.target as HTMLElement).tagName === 'BUTTON') el.remove();
  });
  document.body.appendChild(el);
}

async function install() {
  if (!deferred) return guide();
  const p = deferred;
  deferred = null;
  await p.prompt();
  await p.userChoice.catch(() => null);
  refresh();
}

/** 앱 시작 때 한 번: 서비스 워커 등록과 설치 창 기다리기 */
export function setupInstall() {
  addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as InstallPrompt;
  });
  addEventListener('appinstalled', () => {
    deferred = null;
    refresh();
  });
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('/sw.js').catch(() => {});
}

/** 버튼에 설치 동작을 붙인다 (이미 앱이면 숨긴다) */
export function bindInstallButton(b: HTMLElement) {
  buttons.push(b);
  b.onclick = (e) => {
    e.preventDefault();
    void install();
  };
  refresh();
}
