// 앱 흐름: 접속 → (자동)로그인 / 회원가입 → 메뉴(방 목록·방 만들기) → 방 입장 → 3D 카지노

import type { AccountInfo, RoomSummary, ServerMsg } from '../../shared/protocol.ts';
import { MAX_PLAYERS } from '../../shared/protocol.ts';
import { Net } from './net.ts';
import { startGame } from './game.ts';
import { bindProgress, playProgressEvents, progressHtml } from './ui/progressUi.ts';
import { openTutorial } from './ui/tutorial.ts';
import { profile } from './ui/profile.ts';
import { preview } from './ui/preview.ts';
import { Phone } from './ui/phone.ts';
import { installRipples } from './ui/fx.ts';
import { bindInstallButton, setupInstall } from './ui/install.ts';
import { setLoading, startLoadingScreen } from './ui/loading.ts';
import { showroom } from './ui/showroom.ts';
import { showJackpotWin } from './ui/jackpot.ts';
import { CAR_PAINTS, carOf, paintOf } from '../../shared/cars.ts';
import { renderGamesStrip, renderRanking, renderTier, setupRanking, startMenuBackground } from './ui/menuDecor.ts';

const TOKEN_KEY = 'casino.session';
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const show = (id: string, on: boolean) => $(id).classList.toggle('hidden', !on);

/** 초대 링크(?room=ABCD)로 들어왔으면 로그인 뒤 그 방으로 바로 들어간다 */
let inviteCode = new URLSearchParams(location.search).get('room')?.toUpperCase() ?? null;
/** 끊겼다가 돌아온 경우 (game.ts 가 ?rejoin=1 을 붙인다) */
const rejoining = new URLSearchParams(location.search).has('rejoin');
const REJOIN_KEY = 'casino.rejoin';
const PW_KEY = 'casino.lastpw';
let account: AccountInfo | null = null;
let rooms: RoomSummary[] = [];
let pendingJoin: { code: string; name: string } | null = null;
let inGame = false;

installRipples();
setupInstall();
// 서버에 닿기 전에도 (깨어나는 중에도) 버튼이 보이게 먼저 붙인다
bindInstallButton($('menu-install'));
bindInstallButton($('auth-install'));
startLoadingScreen();
setLoading(0.08, '접속 중…');
main();

async function main() {
  // 서버가 자고 있으면 깨는 동안 계속 다시 시도한다
  const net = await Net.connectRetry((tries) => {
    setLoading(Math.min(0.3, 0.08 + tries * 0.012), tries < 3 ? '접속 중…' : `서버를 깨우는 중… (처음엔 최대 1분 걸릴 수 있어요)`);
  });

  setLoading(0.35, '로그인 중…');
  const phone = new Phone(net);
  const buffered: ServerMsg[] = [];
  net.on((msg) => {
    // 계정·사업·인벤토리는 메뉴와 게임 어디서나 profile 이 처리
    if (profile.handle(msg)) return;
    if (inGame) return; // 게임 화면이 직접 처리
    if (msg.t === 'welcome') {
      // 끊기면 같은 방(이름·인원·비번)으로 돌아올 수 있게 기억해 둔다
      sessionStorage.setItem(REJOIN_KEY, JSON.stringify({ code: msg.room.code, name: msg.room.name, maxPlayers: msg.room.maxPlayers, kind: msg.room.kind, pw: sessionStorage.getItem(PW_KEY) ?? '' }));
      history.replaceState(null, '', location.pathname);
      inGame = true;
      show('menu', false);
      show('pw-modal', false);
      show('create-modal', false);
      show('loading', true);
      setLoading(0.5, '카지노 여는 중…');
      void startGame(net, msg, buffered, phone);
      return;
    }
    handleMenu(net, msg);
  });
  net.onClose = (reason, code) => {
    if (inGame) return;
    show('auth', false);
    show('menu', false);
    show('loading', false);
    show('disconnected', true);
    if (code === 4000) {
      $('disconnected-text').textContent = reason;
      return;
    }
    // 메뉴에서 끊기면 다시 붙는 대로 새로고침 (자동 로그인)
    $('disconnected-text').textContent = '잠깐 끊겼어요. 다시 연결하는 중…';
    show('disconnected-retry', true);
    void Net.connectRetry(() => {}).then((n) => {
      n.close();
      location.reload();
    });
  };

  setupAuth(net);
  setupMenu(net, phone);
  startMenuBackground();
  renderGamesStrip();
  setupRanking(() => net.send({ t: 'lobby:ranking' }));
  menuNet = net;
  // 시즌 보상 같은 알림: 메뉴든 게임 안이든 위에 크게 띄운다
  profile.onNotice((text) => setTimeout(() => flash(text, false), 600));
  // 전체 잭팟: 메뉴 카지노 카드에 판돈, 누가 터뜨리면 어디서나 축하 화면
  profile.onJackpot(() => ($('casino-art').dataset.pool = `💎 잭팟 ${profile.jackpot.toLocaleString()}칩`));
  profile.onJackpotWin((name, amount, you) => showJackpotWin(name, amount, you));
  profile.on((a) => {
    account = a;
    if (!inGame) renderMe();
  });
  const menuProg = $('menu-progress');
  bindProgress(menuProg, (m) => net.send(m));
  profile.onProgress((p, events) => {
    if (inGame) return;
    menuProg.innerHTML = progressHtml(p);
    playProgressEvents(events, (t, k) => flash(t, k === 'bad'));
  });
  $('menu-help').onclick = () => openTutorial();
  profile.onIncome((amount, offline) => {
    if (!inGame && offline) flash(`💤 자리 비운 동안 사업으로 ${amount.toLocaleString()}칩 벌었어요`, false);
  });

  const saved = localStorage.getItem(TOKEN_KEY);
  if (saved) net.send({ t: 'auth:resume', token: saved });
  else showAuth();
}

function handleMenu(net: Net, msg: ServerMsg) {
  switch (msg.t) {
    case 'auth:ok':
      localStorage.setItem(TOKEN_KEY, msg.token);
      account = msg.account;
      showMenu();
      if (inviteCode) {
        pendingJoin = { code: inviteCode, name: `${inviteCode} 방` };
        const saved = JSON.parse(sessionStorage.getItem(REJOIN_KEY) ?? 'null') as { code: string; name: string; maxPlayers: number; kind?: 'casino' | 'circuit'; pw: string } | null;
        if (rejoining && saved?.code === inviteCode) {
          sessionStorage.setItem(PW_KEY, saved.pw);
          net.send({ t: 'lobby:join', code: inviteCode, password: saved.pw || undefined, rejoin: { name: saved.name, maxPlayers: saved.maxPlayers, kind: saved.kind } });
        } else net.send({ t: 'lobby:join', code: inviteCode });
        inviteCode = null;
      }
      break;
    case 'auth:error':
      if (!msg.message) localStorage.removeItem(TOKEN_KEY); // 저장된 로그인이 만료됨
      showAuth(msg.message);
      break;
    case 'auth:loggedOut':
      localStorage.removeItem(TOKEN_KEY);
      account = null;
      showAuth();
      break;
    case 'kicked':
      localStorage.removeItem(TOKEN_KEY);
      showAuth(msg.message);
      break;
    case 'lobby:rooms':
      rooms = msg.rooms;
      renderRooms(net);
      break;
    case 'ranking':
      renderRanking(msg.ranking);
      break;
    case 'lobby:error':
      if (msg.needPassword && pendingJoin) {
        openPassword(pendingJoin, msg.message);
      } else {
        show('pw-modal', false);
        flash(msg.message);
        history.replaceState(null, '', location.pathname);
      }
      break;
  }
}

// ───────── 로그인 / 회원가입 ─────────

let mode: 'login' | 'register' = 'login';

function setupAuth(net: Net) {
  for (const b of $('auth-tabs').querySelectorAll('button')) {
    b.addEventListener('click', () => setMode(b.dataset.mode as typeof mode));
  }
  $('auth-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const username = $<HTMLInputElement>('auth-id').value.trim().toLowerCase();
    const password = $<HTMLInputElement>('auth-pw').value;
    const err = $('auth-error');
    if (!username || !password) return void (err.textContent = '아이디와 비밀번호를 입력하세요');
    if (mode === 'register') {
      const nickname = $<HTMLInputElement>('auth-nick').value.trim();
      if (password !== $<HTMLInputElement>('auth-pw2').value) return void (err.textContent = '비밀번호가 서로 달라요');
      if (!nickname) return void (err.textContent = '닉네임을 입력하세요');
      net.send({ t: 'auth:register', username, password, nickname });
    } else {
      net.send({ t: 'auth:login', username, password });
    }
    err.textContent = '';
    $<HTMLButtonElement>('auth-submit').disabled = true;
  });
}

function setMode(m: typeof mode) {
  mode = m;
  for (const b of $('auth-tabs').querySelectorAll('button')) b.classList.toggle('on', b.dataset.mode === m);
  for (const el of document.querySelectorAll('.register-only')) el.classList.toggle('hidden', m !== 'register');
  $('auth-submit').textContent = m === 'register' ? '가입하고 시작하기' : '로그인';
  $<HTMLInputElement>('auth-pw').autocomplete = m === 'register' ? 'new-password' : 'current-password';
  $('auth-error').textContent = '';
}

function showAuth(error = '') {
  show('loading', false);
  show('menu', false);
  show('auth', true);
  $('auth-error').textContent = error;
  $<HTMLButtonElement>('auth-submit').disabled = false;
  $<HTMLInputElement>('auth-id').focus();
}

// ───────── 메뉴 ─────────

function setupMenu(net: Net, phone: Phone) {
  $('logout').onclick = () => net.send({ t: 'auth:logout' });
  $('menu-phone').onclick = () => phone.setOpen(true, 'home');
  $('menu-style').onclick = () => phone.setOpen(true, 'style');
  // 폰을 닫으면 미리보기 캔버스를 메뉴 카드로 돌려놓는다
  phone.onOpenChange = (open) => {
    if (!open && !inGame && account) preview.mount($('hero-stage'), account.look);
  };
  $('quick-join').onclick = () => {
    sessionStorage.setItem(PW_KEY, '');
    net.send({ t: 'lobby:quick' });
  };
  $('garage-open').onclick = () => phone.setOpen(true, 'garage');
  $('circuit-join').onclick = () => {
    sessionStorage.setItem(PW_KEY, '');
    net.send({ t: 'lobby:circuit' });
  };

  // 방 만들기
  const seg = $('create-max');
  let maxPlayers = MAX_PLAYERS;
  for (let n = 2; n <= MAX_PLAYERS; n++) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = String(n);
    b.onclick = () => {
      maxPlayers = n;
      for (const x of seg.children) x.classList.toggle('on', x === b);
    };
    if (n === MAX_PLAYERS) b.classList.add('on');
    seg.appendChild(b);
  }
  $('open-create').onclick = () => {
    $<HTMLInputElement>('create-name').value = '';
    $<HTMLInputElement>('create-name').placeholder = `${account?.nickname ?? ''}의 카지노`;
    $<HTMLInputElement>('create-pw').value = '';
    $('create-error').textContent = '';
    show('create-modal', true);
    $<HTMLInputElement>('create-name').focus();
  };
  $('create-cancel').onclick = () => show('create-modal', false);
  $('create-form').addEventListener('submit', (e) => {
    e.preventDefault();
    sessionStorage.setItem(PW_KEY, $<HTMLInputElement>('create-pw').value);
    net.send({
      t: 'lobby:create',
      options: { name: $<HTMLInputElement>('create-name').value.trim(), maxPlayers, password: $<HTMLInputElement>('create-pw').value },
    });
  });

  // 비밀방
  $('pw-cancel').onclick = () => {
    pendingJoin = null;
    show('pw-modal', false);
  };
  $('pw-form').addEventListener('submit', (e) => {
    e.preventDefault();
    if (!pendingJoin) return;
    sessionStorage.setItem(PW_KEY, $<HTMLInputElement>('pw-input').value);
    net.send({ t: 'lobby:join', code: pendingJoin.code, password: $<HTMLInputElement>('pw-input').value });
  });

  // 메뉴에서 Esc 로 모달 닫기
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !inGame) {
      show('create-modal', false);
      show('pw-modal', false);
    }
  });
}

let menuNet: Net | null = null;

function showMenu() {
  show('loading', false);
  show('auth', false);
  show('disconnected', false);
  show('menu', true);
  renderMe();
  menuNet?.send({ t: 'lobby:ranking' });
}

function renderMe() {
  if (!account) return;
  const nick = $('menu-nick');
  nick.textContent = account.nickname;
  const uname = document.createElement('span');
  uname.className = 'uname';
  uname.textContent = ` @${account.username}`;
  nick.appendChild(uname);
  $('menu-chips').textContent = account.chips.toLocaleString();
  const h = new Date().getHours();
  const when = h < 6 ? '늦은 밤이네요' : h < 12 ? '좋은 아침이에요' : h < 18 ? '좋은 오후예요' : '좋은 저녁이에요';
  $('play-greet').textContent = `${when}, ${account.nickname}님`;
  renderTier(account);
  $('menu-income').textContent = account.income > 0 ? `📱 사업 수익 10초마다 +${account.income.toLocaleString()}` : '📱 폰에서 온라인 사업을 시작해 보세요';
  const stage = $('hero-stage');
  // 폰이 열려 있으면 미리보기는 폰의 꾸미기 앱이 쓰는 중
  if (document.getElementById('phone')!.classList.contains('hidden')) preview.mount(stage, account.look);
  // 노바 서킷 카드: 내 차 쇼룸
  const car = carOf(account.look.equipped.car);
  const paintIdx = account.look.paint?.[car.id] ?? 0;
  showroom.mount($('showroom'), car, paintOf(car, account.look.paint));
  $('mc-circuit-sub').textContent = `내 차 ${car.name} · 최고 ${Math.round(car.speed * 3.6)}km/h${paintIdx ? ` · ${CAR_PAINTS[paintIdx].name}` : ''}`;
}

function renderRooms(net: Net) {
  const list = $('room-list');
  $('room-count').textContent = rooms.length ? `${rooms.length}개` : '';
  const people = rooms.reduce((n, r) => n + r.players, 0);
  const casinoPeople = rooms.filter((r) => r.kind !== 'circuit').reduce((n, r) => n + r.players, 0);
  const circuitPeople = rooms.filter((r) => r.kind === 'circuit').reduce((n, r) => n + r.players, 0);
  $('mc-casino-sub').textContent = casinoPeople ? `지금 ${casinoPeople}명이 테이블에 · 18가지 게임` : '18가지 게임 · 친구와 같은 테이블에서';
  $('showroom').dataset.live = circuitPeople ? `🏁 지금 ${circuitPeople}명 주행 중` : '';
  $('play-sub').textContent = rooms.length ? `지금 ${rooms.length}개 방에서 ${people}명이 놀고 있어요. 바로 합류해요.` : '열린 방이 없으면 새 방을 만들어 바로 시작해요.';
  list.innerHTML = '';
  if (rooms.length === 0) {
    list.innerHTML = `<div class="empty">아직 열린 방이 없어요.<br />방을 만들고 친구에게 초대 링크를 보내보세요.</div>`;
    return;
  }
  for (const r of rooms) {
    const full = r.players >= r.maxPlayers;
    const card = document.createElement('button');
    card.className = 'card room-card' + (full ? ' full' : '');
    card.innerHTML = `
      <div class="title"></div>
      <div class="meta"><span class="host"></span><span>${r.players} / ${r.maxPlayers}명</span></div>
      <div class="seats">${Array.from({ length: r.maxPlayers }, (_, i) => `<i class="${i < r.players ? 'on' : ''}"></i>`).join('')}</div>`;
    (card.querySelector('.title') as HTMLElement).textContent = `${r.locked ? '🔒 ' : ''}${r.kind === 'circuit' ? '🏎️ ' : '🎰 '}${r.name}`;
    if (r.kind === 'circuit') card.classList.add('circuit');
    (card.querySelector('.host') as HTMLElement).textContent = `방장 ${r.host}`;
    card.disabled = full;
    card.onclick = () => {
      pendingJoin = r;
      if (r.locked) openPassword(r, '');
      else {
        sessionStorage.setItem(PW_KEY, '');
        net.send({ t: 'lobby:join', code: r.code });
      }
    };
    list.appendChild(card);
  }
}

function openPassword(r: { code: string; name: string }, error: string) {
  pendingJoin = r;
  $('pw-title').textContent = `🔒 ${r.name}`;
  $('pw-error').textContent = error === '비밀번호를 입력하세요' ? '' : error;
  const input = $<HTMLInputElement>('pw-input');
  if (!error) input.value = '';
  show('pw-modal', true);
  input.focus();
  input.select();
}

function flash(text: string, bad = true) {
  const t = document.createElement('div');
  t.className = 'toast' + (bad ? ' bad' : ' big');
  t.textContent = text;
  Object.assign(t.style, { position: 'fixed', top: '20px', left: '50%', transform: 'translateX(-50%)', zIndex: '100' });
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 2700);
}
