import { YutGame } from './games/yut.ts';
import { celebrate, onWin, reactToToast } from './ui/fx.ts';
import { bindProgress, claimable, playProgressEvents, progressHtml } from './ui/progressUi.ts';
import { openTutorial, tutorialSeen } from './ui/tutorial.ts';
import { WinFx3D } from './scene/fx3d.ts';
import { setLoading } from './ui/loading.ts';
import * as THREE from 'three';
import { CSS2DRenderer } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import { DEALER_GAMES, INTERACT_DISTANCE, TABLES, type GameId, type TableSpot, SALON } from '../../shared/world.ts';
import type { ClientMsg, PlayerInfo, ServerMsg } from '../../shared/protocol.ts';
import { Net } from './net.ts';
import { createWorld, isMobile } from './scene/world.ts';
import { Minimap } from './ui/minimap.ts';
import { PoliceLight } from './scene/policeLight.ts';
import { AutoQuality, loadPref, savePref, type QualityLevel, type QualityPref } from './scene/quality.ts';
import { ClientPhysics } from './scene/physics.ts';
import { CameraRig } from './scene/camera.ts';
import { Avatar, lerpAngle } from './scene/avatar.ts';
import { Input } from './scene/input.ts';
import { Hud } from './ui/hud.ts';
import { SicBoGame } from './games/sicbo.ts';
import { GamePanel, type ClientGame, type GameCtx } from './games/kit.ts';
import { BlackjackGame, HiloGame, KenoGame, MinesGame, PlinkoGame, SlotsGame, TowerGame, VideoPokerGame } from './games/solo.ts';
import { BaccaratGame, CrapsGame, CrashGame, DragonGame, HorseGame, RouletteGame, WheelGame } from './games/rounds.ts';
import { HoldemGame } from './games/holdem.ts';
import { RULES } from './games/rules.ts';
import type { Phone } from './ui/phone.ts';
import { profile } from './ui/profile.ts';
import { won } from '../../shared/format.ts';
import { sfx } from './ui/sound.ts';
import { GAME_UNLOCK } from '../../shared/limits.ts';
import { DuelUi } from './ui/duel.ts';
import { RaceUi } from './ui/race.ts';
import { JackpotTicker } from './ui/jackpot.ts';
import { Ghost } from './scene/ghost.ts';
import { GoldRushView } from './scene/goldRush.ts';
import { FeverView } from './scene/fever.ts';
import { LottoUi } from './ui/lotto.ts';
import { TableChips } from './scene/tableChips.ts';
import { BarMenu } from './ui/bar.ts';
import { barDistance, nearBar } from '../../shared/drinks.ts';
import { Ambience } from './ui/ambience.ts';
import { preloadCars } from './scene/carGlb.ts';
import { TRACK_HALF, trackNearest } from '../../shared/track.ts';
import { RACE_LAPS } from '../../shared/cars.ts';
import { freeSlotSeat, updateSlotScreens } from './scene/slotScreens.ts';
import { BOOST_MS, BOOST_PADS, BOOST_X, CIRCUIT_LENGTH, CIRCUIT_ZONE, DRIFT_BOOST_MS, DRIFT_COMBO_MAX, DRIFT_COMBO_MS, CARS, RENTAL, carOf, onPad, onTrack } from '../../shared/cars.ts';
import { HALL as HALL_BOX, FACADE_DEPTH } from '../../shared/world.ts';

const WALK_SPEED = 3.2;
const RUN_SPEED = 5.6;
const SEND_HZ = 12;

const $ = (id: string) => document.getElementById(id)!;

/** 방에 들어가면 3D 카지노를 연다. 방을 나가면 페이지를 새로 불러 메뉴로 돌아간다. */
export async function startGame(net: Net, welcome: Extract<ServerMsg, { t: 'welcome' }>, buffered: ServerMsg[], phone: Phone) {
  $('menu').classList.add('hidden');
  $('loading').classList.remove('hidden');

  const container = $('app');
  setLoading(0.55, '카지노 짓는 중… 🏗️');
  // 화질: 저장된 값, 없으면 자동 (PC는 높음, 폰은 보통에서 시작)
  let gfxPref = loadPref();
  const levelOf = (p: QualityPref): QualityLevel => (p === 'high' ? 0 : p === 'medium' ? 1 : p === 'low' ? 2 : isMobile ? 1 : 0);
  // 서킷: 차 모델(합쳐 1MB 남짓)을 맵 짓는 동안 같이 받는다
  const carsLoad = welcome.room.kind === 'circuit' ? preloadCars([RENTAL, ...Object.values(CARS)].flatMap((c) => (c.model ? [c.model] : []))) : null;
  const world = await createWorld(container, levelOf(gfxPref), welcome.room.kind === 'circuit' ? 'circuit' : 'casino');
  await carsLoad;
  const autoQ = new AutoQuality(levelOf(gfxPref), (l) => world.setQuality(l));
  const setGraphics = (p: QualityPref) => {
    gfxPref = p;
    savePref(p);
    if (p !== 'auto') world.setQuality((autoQ.level = levelOf(p)));
  };
  setLoading(0.85, '딜러 부르는 중… 🤵');
  const physics = new ClientPhysics();
  const meInfo = welcome.players.find((p) => p.id === welcome.you)!;
  await physics.init(meInfo.x, meInfo.z);
  const rig = new CameraRig(physics);

  const labels = new CSS2DRenderer();
  Object.assign(labels.domElement.style, { position: 'absolute', inset: '0', pointerEvents: 'none' });
  container.appendChild(labels.domElement);

  const hud = new Hud(net, welcome.you, welcome.room);
  const duel = new DuelUi(net, welcome.you, (t, k) => hud.toast(t, k));
  const race = new RaceUi(net, welcome.you, (t, k) => hud.toast(t, k), () => players.get(welcome.you)?.info.level ?? 1);
  hud.onDuel = (p) => duel.ask(p);
  hud.onLeave = () => net.send({ t: 'room:leave' });

  // ───────── 플레이어 ─────────
  const players = new Map<string, { info: PlayerInfo; avatar: Avatar }>();
  const addPlayer = (p: PlayerInfo) => {
    players.get(p.id)?.avatar.dispose();
    const avatar = new Avatar(p.nickname, p.look, p.id === welcome.you, p.level ?? 1);
    avatar.setPhone(p.phone);
    if (p.drive) avatar.setDrive(true);
    else if (welcome.room.kind === 'circuit') avatar.prepareCar(); // 나중에 탈 때 안 끊기게 미리
    avatar.root.position.set(p.x, 0, p.z);
    avatar.root.rotation.y = p.rotY;
    avatar.target = { x: p.x, z: p.z, rotY: p.rotY };
    world.scene.add(avatar.root);
    players.set(p.id, { info: p, avatar });
  };
  welcome.players.forEach(addPlayer);
  const me = players.get(welcome.you)!;
  const refreshHud = () => hud.setPlayers([...players.values()].map((p) => p.info));
  refreshHud();

  // ───────── 게임 ─────────
  const sicbo = new SicBoGame(world.tables.get('sicbo')!, {
    net,
    me: () => welcome.you,
    player: (id) => players.get(id)?.info,
    toast: (t, k) => {
      hud.toast(t, k);
      reactToToast(t, k);
    },
    setFocus: (p) => rig.setFocus(p),
  }, world.models.get('die'));
  sicbo.handle(welcome);

  // 나머지 12개 게임: 공통 패널에 붙인다
  const panel = new GamePanel();
  const games = new Map<GameId, ClientGame>();
  const ctxFor = (id: GameId): GameCtx => ({
    net,
    me: () => welcome.you,
    player: (pid) => players.get(pid)?.info,
    chips: () => me.info.chips,
    toast: (t, k) => {
      hud.toast(t, k);
      reactToToast(t, k);
    },
    setFocus: (p) => atTable?.game === id && rig.setFocus(p),
    table: world.tables.get(id)!,
    models: world.models,
  });
  const makers: [GameId, (c: GameCtx) => ClientGame][] = [
    ['slots', (c) => new SlotsGame(c)], ['plinko', (c) => new PlinkoGame(c)], ['mines', (c) => new MinesGame(c)],
    ['keno', (c) => new KenoGame(c)], ['hilo', (c) => new HiloGame(c)], ['blackjack', (c) => new BlackjackGame(c)],
    ['roulette', (c) => new RouletteGame(c)], ['baccarat', (c) => new BaccaratGame(c)], ['craps', (c) => new CrapsGame(c)],
    ['crash', (c) => new CrashGame(c)], ['horse', (c) => new HorseGame(c)], ['holdem', (c) => new HoldemGame(c)],
    ['wheel', (c) => new WheelGame(c)],
    ['dragon', (c) => new DragonGame(c)], ['vpoker', (c) => new VideoPokerGame(c)], ['tower', (c) => new TowerGame(c)],
    ['yut', (c) => new YutGame(c)],
  ];
  for (const [id, make] of makers) {
    const g = make(ctxFor(id));
    games.set(id, g);
    panel.add(g);
  }
  for (const [id, st] of Object.entries(welcome.games ?? {})) games.get(id as GameId)?.handle(st, undefined);

  // ───────── 테이블 입장/퇴장 ─────────
  let atTable: TableSpot | null = null;
  // 3D 승리 연출: 앉은 테이블 위 (없으면 내 발밑)에서 터진다
  const winFx = new WinFx3D(world.scene);
  onWin((_amount, tier) => {
    const at = atTable && atTable.game !== 'crash' && atTable.game !== 'slots' && atTable.game !== 'plinko' && atTable.game !== 'wheel'
      ? new THREE.Vector3(atTable.x, 0.97, atTable.z)
      : me.avatar.root.position.clone().setY(0.02);
    winFx.burst(at, tier);
    // 딜러가 축하하고 근처 손님이 박수
    if (atTable) {
      const lines = tier >= 2 ? ['대박!!! 축하드립니다 💰', '오늘의 주인공이시네요! 👑', '엄청난데요?! 🔥'] : ['축하드립니다! 🎉', '나이스! 👏', '운이 좋으시네요 😎', '한 판 더 가시죠? 🍀'];
      world.dealerSay(atTable.game, lines[Math.floor(Math.random() * lines.length)], 'clap');
    }
    if (tier >= 1) world.cheer(at.x, at.z, tier >= 2);
  });
  const myLevel = () => profile.account?.progress.level ?? 1;
  // 테이블 이름표에 자물쇠: 레벨이 오르면 바로 풀린다
  let signKey = '';
  const paintLocks = () => {
    const lv = myLevel();
    const signs = document.querySelectorAll<HTMLElement>('.sign[data-game]');
    // 이름표는 첫 렌더 때 DOM 에 붙는다: 레벨이나 이름표 수가 바뀌면 다시 칠한다
    const key = `${lv}|${signs.length}`;
    if (key === signKey) return;
    signKey = key;
    for (const el of signs) {
      const need = GAME_UNLOCK[el.dataset.game as GameId];
      const small = el.querySelector('small');
      const locked = lv < need;
      el.classList.toggle('locked', locked);
      if (small && el.classList.contains('open')) small.textContent = locked ? `🔒 Lv.${need}` : 'E · 플레이';
    }
  };
  profile.on(paintLocks);
  profile.onProgress(paintLocks);
  document.addEventListener('casino:toast', (e) => hud.toast(String((e as CustomEvent).detail), 'bad'));
  setTimeout(paintLocks, 0);
  const enterTable = (spot: TableSpot) => {
    if (!spot.open || atTable) return;
    if (myLevel() < GAME_UNLOCK[spot.game]) {
      hud.toast(`🔒 ${spot.name}은(는) Lv.${GAME_UNLOCK[spot.game]}부터 할 수 있어요`, 'bad');
      sfx.lose();
      return;
    }
    atTable = spot;
    world.dealerSay(spot.game, greeting(spot, me.info.nickname), 'wave');
    input.enabled = false;
    input.releaseAll();
    document.body.classList.add('at-table');
    const table = world.tables.get(spot.game)!;
    const game = games.get(spot.game);
    // 식보·크랩스는 던지는 사람 뒤(테이블 로컬 -x)에서 본다: 주사위가 화면 안쪽으로 날아간다. 나머지는 앞(+z)에서.
    const [sx, sz] = game ? game.view.side ?? [0, 1] : [-1, 0];
    const side = new THREE.Vector3(sx, 0, sz).applyQuaternion(table.quaternion);
    rig.setTable({ center: table.position.clone(), side, focus: null, dist: game?.view.dist, lift: game?.view.lift });
    if (game) panel.show(game);
    else sicbo.setOpen(true);
    updateSafeArea();
    hud.setPrompt(null);
  };
  const leaveTable = () => {
    if (!atTable) return;
    if (Math.random() < 0.6) world.dealerSay(atTable.game, ['또 오세요! 👋', '좋은 밤 되세요 ✨', '행운을 빌어요 🍀'][Math.floor(Math.random() * 3)], 'wave');
    atTable = null;
    input.enabled = true;
    document.body.classList.remove('at-table');
    sicbo.setOpen(false);
    panel.show(null);
    rig.setSafeArea(0, 0);
    rig.setTable(null);
  };
  $('sicbo-exit').onclick = leaveTable;
  $('sicbo-rules').innerHTML = `<h4>식보 하는 법</h4>${RULES.sicbo}`;
  $('sicbo-help').onclick = () => {
    $('sicbo-rules').classList.toggle('hidden');
    $('sicbo-help').classList.toggle('on');
  };
  panel.onExit = leaveTable;

  const updateSafeArea = () => {
    if (!atTable) return;
    const r = (atTable.game === 'sicbo' ? $('sicbo-panel') : panel.el).getBoundingClientRect();
    const bottomSheet = r.width > innerWidth * 0.9;
    rig.setSafeArea(bottomSheet ? 0 : innerWidth - r.left, bottomSheet ? innerHeight - r.top : 0);
  };

  let nearest: TableSpot | null = null;
  /** 바 앞에 서 있나 (E 로 음료 주문) */
  let atBar = false;
  const barMenu = new BarMenu(net, () => players.size, (t, k) => hud.toast(t, k), () => {
    const p = me.avatar.root.position;
    net.send({ t: 'move', x: round(p.x), z: round(p.z), rotY: round(me.avatar.root.rotation.y), moving: false, drive: false });
  });
  const input = new Input(world.renderer.domElement, $('joystick'), {
    look: (dx, dy) => rig.rotate(dx, dy),
    zoom: (d) => rig.zoom(d),
    interact: () => (nearest ? enterTable(nearest) : atBar && !barMenu.isOpen && barMenu.open()),
    escape: () => leaveTable(),
  });
  hud.onPrompt = () => (nearest ? enterTable(nearest) : atBar ? barMenu.open() : canDriveHere() && toggleDrive());

  // ───────── 자동차 ─────────
  // 차는 메뉴의 노바 서킷 방에서만 탄다 (도박장 방은 도박만). 서킷 트랙 밖 잔디는 느리게.
  const circuitMode = welcome.room.kind === 'circuit';
  // 도박장 방: 위쪽에 전체 잭팟 전광판, 내가 터뜨리면 폭죽
  if (!circuitMode) new JackpotTicker();
  // 서킷 방: 맵이 커서 위치를 알 수 있게 미니맵
  const minimap = circuitMode ? new Minimap(isMobile) : null;
  // 술래잡기: 술래 차 위 경광등
  const police = circuitMode ? new PoliceLight(world.scene) : null;
  // 배경 소리·엔진음·발소리
  const amb = new Ambience(circuitMode ? 'circuit' : 'casino');
  let stepDist = 0;
  let chatterIn = 15;
  // 황금 칩 러시 (도박장 방): 칩 줍는 연출은 내 자리에서 터진다
  const gold = new GoldRushView(world.scene, welcome.you, (t, k) => hud.toast(t, k), (pos, lv) => winFx.burst(pos, lv), circuitMode);
  const fever = new FeverView(world.scene, (t, k) => hud.toast(t, k));
  const lotto = new LottoUi(net, (t, k) => hud.toast(t, k));
  // 테이블 위 칩 더미와 딜러 손동작 (도박장만)
  const tableChips = circuitMode ? null : new TableChips(world.scene, (id) => players.get(id)?.avatar.root.position ?? null, (g) => world.dealerAct(g));
  /** 게임 진행(카드·결과)마다 딜러 손동작, 너무 잦지 않게 테이블마다 1.6초에 한 번 */
  const lastDeal = new Map<GameId, number>();
  const dealerMove = (g: GameId) => {
    const now = performance.now();
    if (now - (lastDeal.get(g) ?? 0) < 1600) return;
    lastDeal.set(g, now);
    world.dealerAct(g);
  };
  profile.onJackpotWin((_n, amount, you) => you && celebrate(amount, 3));
  $('help').textContent = circuitMode
    ? 'W·S 가속/브레이크 · A·D 핸들 · Shift+핸들 드리프트 · ⚡패드 부스트 · C 타기/내리기 · 드래그 시점 · 휠 확대 · P 폰(차고) · H 도움말'
    : 'WASD 이동 · Shift 달리기 · 드래그 시점 · 휠 확대 · E 게임 · P 폰 · I 가방 · M 미션 · H 도움말';
  let driving = false;
  let carSpeed = 0;
  // 부스트 패드·드리프트
  let boostUntil = 0;
  let slip = 0; // 차체가 진행 방향보다 더 돌아간 각도 (드리프트)
  let driftT = 0, driftScore = 0;
  // 콤보: 드리프트를 끝내고 곧바로 다음 드리프트를 이어 가면 배율이 오른다
  let combo = 0, comboUntil = 0;
  const comboEl = document.createElement('div');
  comboEl.className = 'combo-pop hidden';
  document.body.appendChild(comboEl);
  /** 1초 넘게 이어 간 드리프트가 끝났을 때: 짧은 부스트 + 점수(콤보 배율) */
  const finishDrift = (tnow: number) => {
    boostUntil = Math.max(boostUntil, tnow + DRIFT_BOOST_MS);
    combo = tnow < comboUntil ? Math.min(DRIFT_COMBO_MAX, combo + 1) : 1;
    comboUntil = tnow + DRIFT_COMBO_MS;
    const pts = Math.round(driftScore * combo);
    const best = pts > bestDrift;
    if (best) {
      bestDrift = pts;
      localStorage.setItem('casino.drift.best', String(pts));
    }
    if (race.driftBattle) net.send({ t: 'race:drift', pts });
    // 점수는 화면 가운데 크게, 알림은 개인 최고일 때만 (드리프트마다 알림이 쌓이면 화면을 가린다)
    if (best && pts > 300) hud.toast(`💨 드리프트 개인 최고 ${pts.toLocaleString()}점!`, 'big');
    comboPop(combo, pts);
    sfx.coin();
    if (combo >= 3) sfx.win(1);
  };
  const comboPop = (x: number, pts: number) => {
    comboEl.innerHTML = `<b>+${pts.toLocaleString()}</b>${x > 1 ? `<span>×${x} COMBO${x >= DRIFT_COMBO_MAX ? ' MAX' : ''}!</span>` : ''}`;
    comboEl.className = `combo-pop x${x}`;
    void comboEl.offsetWidth;
    comboEl.classList.add('pop');
    clearTimeout(Number(comboEl.dataset.t));
    comboEl.dataset.t = String(window.setTimeout(() => comboEl.classList.add('hidden'), 1100));
  };
  let bestDrift = Number(localStorage.getItem('casino.drift.best') ?? 0);
  /** 레이스에서 다 돈 바퀴 수 */
  let raceLap = 0;
  // 랩: 트랙 1/3·2/3 지점(w·e)을 다 지나고 출발선(진행 거리 0)을 앞으로 넘으면 한 바퀴. prevS = 지난 프레임 진행 거리
  const lap = { start: 0, w: false, e: false, prevS: -1, best: 0 };
  const ghost = new Ghost(world.scene);
  const myCar = () => carOf(profile.account?.look.equipped.car).id;
  const plazaZ = HALL_BOX.maxZ + FACADE_DEPTH + 1.2;
  const canDriveHere = () => circuitMode && !atTable;
  const driveHud = document.createElement('div');
  driveHud.className = 'drive-hud hidden';
  document.body.appendChild(driveHud);
  const toggleDrive = (on = !driving) => {
    if (!on && race.locked) return; // 카운트다운 중에는 못 내린다
    if (on && !canDriveHere()) return hud.toast('차는 메뉴의 🏎️ 노바 서킷에서 탈 수 있어요', 'bad');
    driving = on;
    carSpeed = 0;
    lap.start = 0;
    ghost.stop();
    me.avatar.setDrive(on);
    rig.setDriving(on);
    driveHud.classList.toggle('hidden', !on);
    if (on) {
      sfx.chip();
      hud.toast(`🚗 ${carOf(profile.account?.look.equipped.car).name} 탑승! W·S 가속/브레이크, A·D 핸들, C 내리기`, 'big');
      net.send({ t: 'lap:top' });
    }
  };
  addEventListener('keydown', (e) => {
    const el = document.activeElement;
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || e.repeat || hud.typing) return;
    if (e.code === 'KeyC') toggleDrive();
  });
  if (circuitMode) net.send({ t: 'lap:top' }); // 서킷 기록판 채우기
  if (isMobile) $('help').classList.add('hidden');

  // ───────── 폰 · 가방 · 꾸미기 ─────────
  phone.onOpenChange = (open) => {
    net.send({ t: 'phone', open });
    me.avatar.setPhone(open);
    $('act-phone').classList.toggle('on', open);
    if (open) input.releaseAll();
  };
  if (phone.open) phone.onOpenChange(true);
  $('act-phone').onclick = () => phone.toggle('home');
  $('act-bag').onclick = () => phone.toggle('bag');
  $('act-style').onclick = () => phone.toggle('style');
  // ───────── 성장 (레벨·출석·미션) ─────────
  const progModal = $('prog-modal');
  const progBody = $('prog-body');
  bindProgress(progBody, (m) => net.send(m));
  const openProg = (open = progModal.classList.contains('hidden')) => {
    progModal.classList.toggle('hidden', !open);
    $('act-mission').classList.toggle('on', open);
    if (open) input.releaseAll();
  };
  $('act-mission').onclick = () => openProg();
  $('prog-close').onclick = () => openProg(false);
  progModal.addEventListener('click', (e) => e.target === progModal && openProg(false));
  profile.onProgress((p, events) => {
    progBody.innerHTML = progressHtml(p);
    const lv = $('hud-lv-n');
    lv.textContent = `Lv.${p.level} ${p.title.name}`;
    lv.style.color = p.title.color;
    $('hud-xp').style.width = `${Math.min(100, (p.cur / p.need) * 100)}%`;
    const n = claimable(p);
    const dot = $('mission-dot');
    dot.textContent = String(n);
    dot.classList.toggle('hidden', n === 0);
    playProgressEvents(events, (t, k) => hud.toast(t, k), () => {
      winFx.burst(me.avatar.root.position.clone().setY(0.02), 2);
      net.send({ t: 'react', emoji: '🎉' });
    });
  });

  // ───────── 도움말 · 화질 ─────────
  const GFX: [QualityPref, string][] = [['auto', '자동'], ['high', '높음'], ['medium', '보통'], ['low', '낮음']];
  const openHelp = () => {
    input.releaseAll();
    openTutorial({
      settings: {
        html: `<div class="gfx-row"><span>🖥️ 화질</span>${GFX.map(([k, n]) => `<button class="small ${k === gfxPref ? 'on' : ''}" data-gfx="${k}">${n}</button>`).join('')}</div>
          <small class="gfx-note">렉이 걸리면 <b>낮음</b>을 골라 보세요. <b>자동</b>은 프레임을 보고 알아서 바꿔요.</small>`,
        bind: (root) => {
          for (const b of root.querySelectorAll<HTMLButtonElement>('[data-gfx]')) {
            b.onclick = () => {
              setGraphics(b.dataset.gfx as QualityPref);
              for (const x of root.querySelectorAll('[data-gfx]')) x.classList.toggle('on', x === b);
            };
          }
        },
      },
    });
  };
  $('act-help').onclick = openHelp;
  if (!tutorialSeen()) setTimeout(openHelp, 900);
  addEventListener('keydown', (e) => {
    const el = document.activeElement;
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || e.repeat) return;
    if (e.code === 'KeyM') openProg();
    else if (e.code === 'KeyH') openHelp();
    else if (e.code === 'Escape' && !progModal.classList.contains('hidden')) openProg(false);
  });

  const pop = $('income-pop');
  profile.onIncome((amount, offline) => {
    const el = document.createElement('div');
    el.className = 'pop';
    el.textContent = `+${amount.toLocaleString()}${offline ? ' 💤' : ' 📱'}`;
    el.style.left = `${Math.random() * 30}px`;
    pop.appendChild(el);
    setTimeout(() => el.remove(), 1700);
    sfx.coin();
    if (offline) hud.toast(`💤 자리 비운 동안 사업으로 ${amount.toLocaleString()}칩 벌었어요`, 'big');
  });

  // ───────── 서버 메시지 ─────────
  const handle = (msg: ServerMsg) => {
    if (duel.handle(msg)) return;
    if (gold.handle(msg) || fever.handle(msg) || lotto.handle(msg) || barMenu.handle(msg)) return;
    switch (msg.t) {
      case 'race':
        race.stamp();
        race.setView(msg.race);
        break;
      case 'race:grid': {
        // 출발 그리드로 순간 이동해서 차에 태운다
        if (atTable) leaveTable();
        physics.teleport(msg.x, msg.z);
        me.avatar.root.position.set(msg.x, 0, msg.z);
        facing = msg.rotY;
        rig.yaw = msg.rotY;
        if (!driving) toggleDrive(true);
        carSpeed = 0;
        raceLap = 0;
        lap.start = 0;
        lap.w = lap.e = false;
        lap.prevS = -1;
        ghost.stop();
        break;
      }
      case 'race:result':
        race.showResult(msg.results, msg.fee);
        break;
      case 'race:betResult':
        if (msg.refund) hud.toast(`💸 배팅 ${won(msg.bet)}칩을 돌려받았어요`);
        else if (msg.won) {
          hud.toast(`🎯 배팅 적중! ${won(msg.won)}칩 받았어요 (순이익 +${won(msg.won - msg.bet)}칩)`, 'big');
          sfx.win(2);
        } else hud.toast(`💸 아쉽게 빗나갔어요 (-${won(msg.bet)}칩)`, 'bad');
        break;
      case 'laps':
        world.circuit.setBoard(msg.top);
        lap.best = msg.best;
        if (msg.last) hud.toast(`🏁 랩 ${(msg.last / 1000).toFixed(2)}초${msg.record ? ' · 개인 최고 기록!' : ''}`, msg.record ? 'big' : undefined);
        if (msg.record) sfx.win(2);
        break;
      case 'slot:spin':
        // 내 것은 슬롯 화면이 따로 알린다
        if (msg.id !== welcome.you) dispatchEvent(new CustomEvent('casino:slot3d', { detail: { grid: msg.grid, won: msg.won, who: msg.id } }));
        break;
      case 'playerJoined':
        addPlayer(msg.player);
        refreshHud();
        break;
      case 'playerLeft':
        players.get(msg.id)?.avatar.dispose();
        players.delete(msg.id);
        freeSlotSeat(msg.id);
        refreshHud();
        break;
      case 'moved': {
        const p = players.get(msg.id);
        if (!p || msg.id === welcome.you) break;
        p.avatar.pushSnapshot(msg.x, msg.z, msg.rotY);
        p.avatar.moving = msg.moving;
        p.avatar.setDrive(!!msg.drive);
        p.info.x = msg.x;
        p.info.z = msg.z;
        break;
      }
      case 'chips': {
        const p = players.get(msg.id);
        if (p) p.info.chips = msg.chips;
        if (msg.id === welcome.you) profile.setChips(msg.chips);
        refreshHud();
        break;
      }
      case 'look': {
        const p = players.get(msg.id);
        if (p) {
          p.info.look = msg.look;
          p.avatar.setLook(msg.look);
        }
        break;
      }
      case 'phone':
        players.get(msg.id)?.avatar.setPhone(msg.open);
        break;
      case 'drink':
        for (const id of msg.ids) players.get(id)?.avatar.setDrink(msg.drink, msg.ms);
        if (msg.ids.length > 1) sfx.clink(0.05);
        break;
      case 'level': {
        const p = players.get(msg.id);
        if (p) {
          p.info.level = msg.level;
          p.avatar.setLevel(msg.level);
          if (msg.id !== welcome.you) winFx.burst(p.avatar.root.position.clone().setY(0.02), 1);
        }
        break;
      }
      case 'chat': {
        const p = players.get(msg.id);
        hud.chat(msg.nickname, p?.info.color ?? '#333', msg.text);
        p?.avatar.say(msg.text);
        break;
      }
      case 'react':
        players.get(msg.id)?.avatar.emote(msg.emoji);
        break;
      case 'system': {
        // 다른 사람의 대박 알림이면 그 사람 자리에서 3D 연출
        const m = msg.text.match(/^\S+\s(.+?)님 .*\+([\d,]+)칩/);
        if (m) {
          const who = [...players.values()].find((p) => p.info.nickname === m[1] && p.info.id !== welcome.you);
          const amount = Number(m[2].replace(/,/g, ''));
          if (who) {
            winFx.burst(who.avatar.root.position.clone().setY(0.02), amount >= 50_000 ? 2 : 1);
            world.cheer(who.avatar.root.position.x, who.avatar.root.position.z, amount >= 50_000);
          }
        }
      }
        hud.system(msg.text);
        break;
      case 'error':
        hud.toast(msg.message, 'bad');
        break;
      case 'room:left':
        // 메뉴로: 주소의 ?room= 을 지우고 새로 불러온다 (자동 로그인됨)
        location.href = location.pathname;
        break;
      case 'kicked':
        showDisconnected(msg.message);
        break;
      case 'game':
        games.get(msg.game)?.handle(msg.s, msg.e);
        if (msg.e && DEALER_GAMES.includes(msg.game)) dealerMove(msg.game);
        break;
      case 'tchip':
        if (msg.win) tableChips?.win(msg.id, msg.game, msg.amount);
        else tableChips?.bet(msg.id, msg.game, msg.amount);
        break;
      default:
        sicbo.handle(msg);
    }
  };
  buffered.forEach(handle);
  net.on(handle);
  net.onClose = (reason, code) => {
    // 4000: 다른 곳에서 로그인함 → 다시 붙지 않는다
    if (code === 4000) return showDisconnected(reason);
    showDisconnected('잠깐 끊겼어요. 다시 연결하는 중…', true);
    void Net.connectRetry(() => {}).then((n) => {
      n.close();
      // 자동 로그인 + 같은 방으로 (방이 없어졌으면 메뉴로)
      location.href = `${location.pathname}?room=${welcome.room.code}&rejoin=1`;
    });
  };

  // ───────── 크기 ─────────
  const resize = () => {
    world.resize(innerWidth, innerHeight);
    labels.setSize(innerWidth, innerHeight);
    rig.resize(innerWidth, innerHeight);
    updateSafeArea();
  };
  addEventListener('resize', resize);
  resize();

  // ───────── 루프 ─────────
  const timer = new THREE.Timer();
  timer.connect(document);
  const fwd = new THREE.Vector3();
  let sendTimer = 0;
  let lastSent = { x: NaN, z: NaN, rotY: NaN, moving: false, drive: false };
  let facing = me.info.rotY;

  // 셰이더를 로딩 화면에서 미리 만들어 둔다 (처음 보는 물체가 화면에 들어올 때 뚝 끊기는 것 방지)
  setLoading(0.95, '조명 켜는 중… 💡');
  rig.update(0, me.avatar.root.position);
  // 서킷: 내 차와 고스트 차도 미리 만들어 같이 컴파일 (차에 탈 때 끊김 방지)
  // 사람 몸도 같이 보이게 해서 컴파일 (서킷은 차에 탄 채 시작해서 몸이 숨어 있다)
  const wasDriving = me.avatar.driving;
  if (wasDriving) me.avatar.setDrive(false);
  const warm: THREE.Object3D[] = circuitMode ? [me.avatar.prepareCar(), ghost.prepare(myCar())] : [];
  for (const o of warm) o.visible = true;
  try {
    await world.warmup(rig.camera);
  } catch {
    // 지원 안 하면 첫 프레임에 만든다
  }
  // 서킷은 차에 탄 채로 시작하니 내 차는 그대로 보이게 둔다
  for (const o of warm) o.visible = false;
  if (wasDriving) me.avatar.setDrive(true);
  setLoading(1, '입장! ✨');
  $('loading').classList.add('hidden');
  // 테스트·디버그용: 콘솔에서 내 위치 확인
  (window as unknown as { __casino: unknown }).__casino = { me: () => ({ x: me.info.x, z: me.info.z }), players: () => players.size, avatar: () => me.avatar, rig: () => rig, renderer: () => world.renderer, scene: () => world.scene, world: () => world, fx: (a: number, t: 0 | 1 | 2 | 3) => celebrate(a, t), enter: (g: GameId) => { leaveTable(); enterTable(TABLES.find((t) => t.game === g)!); }, send: (m: ClientMsg) => net.send(m), race: () => race.view, fever: () => fever.hot, room: () => welcome.room.code, drift: (pts: number) => { driftScore = pts; finishDrift(performance.now()); driftScore = 0; }, tp: (x: number, z: number, yaw: number) => { physics.teleport(x, z); facing = yaw; rig.yaw = yaw; } };

  // 서킷 방은 주차장에서 차에 탄 채로 시작한다
  if (circuitMode) {
    rig.yaw = facing;
    toggleDrive(true);
  }

  world.renderer.setAnimationLoop((now) => {
    timer.update(now);
    const rawDt = timer.getDelta();
    const dt = Math.min(Math.max(rawDt, 0), 0.1); // 프레임이 떨어져도 너무 느려지지 않게
    if (gfxPref === 'auto') autoQ.tick(rawDt);

    // 내 아바타 이동: 카메라가 보는 방향 기준
    const mv = hud.typing ? { x: 0, y: 0, run: false } : input.poll();
    const prevX = me.avatar.root.position.x, prevZ = me.avatar.root.position.z;
    let pos: { x: number; y: number; z: number };
    let moving: boolean;
    if (driving) {
      const car = carOf(profile.account?.look.equipped.car);
      const inZone = prevX > CIRCUIT_ZONE.minX;
      let vmax = car.speed;
      if (!inZone) vmax = Math.min(vmax, 9);
      else if (!onTrack(prevX, prevZ)) vmax *= 0.45;
      // 부스트 패드를 밟으면 잠깐 최고 속도가 오른다
      const tnow = performance.now();
      if (inZone && !race.locked) {
        for (const p of BOOST_PADS) {
          if (onPad(p, prevX, prevZ)) {
            if (tnow > boostUntil) {
              sfx.boom();
              hud.toast('⚡ 부스트!', 'big');
            }
            boostUntil = tnow + BOOST_MS;
            carSpeed = Math.max(carSpeed, car.speed);
          }
        }
      }
      const boosting = tnow < boostUntil;
      if (boosting) {
        vmax *= BOOST_X;
        carSpeed += car.accel * 1.2 * dt;
      }
      // 카운트다운 중에는 출발선에 묶여 있다
      const thr = race.locked ? 0 : mv.y;
      if (race.locked) carSpeed = 0;
      if (thr > 0.05) carSpeed += car.accel * thr * dt;
      else if (thr < -0.05) carSpeed += (carSpeed > 0.5 ? -car.accel * 2.2 : -car.accel * 0.6) * -thr * dt;
      else carSpeed -= Math.sign(carSpeed) * Math.min(Math.abs(carSpeed), 3 * dt);
      if (carSpeed > vmax) carSpeed = Math.max(vmax, carSpeed - 14 * dt);
      carSpeed = Math.max(carSpeed, -5);
      // 핸들: 빠를수록 덜 꺾이고, 후진하면 반대로
      const grip = Math.min(1, Math.abs(carSpeed) / 5) * (1.9 - Math.min(0.8, Math.abs(carSpeed) / 40));
      // 드리프트: Shift(폰은 스틱 끝까지) + 핸들 + 빠를 때. 더 날카롭게 돌고, 차 꼬리가 밖으로 미끄러진다
      const drifting = mv.run && Math.abs(mv.x) > 0.3 && carSpeed > 9 && inZone && !race.locked;
      facing -= mv.x * grip * (drifting ? 1.45 : 1) * Math.sign(carSpeed) * dt;
      slip += ((drifting ? -mv.x * 0.5 : 0) - slip) * (1 - Math.exp(-(drifting ? 5 : 8) * dt));
      if (drifting) {
        carSpeed -= 2.2 * dt;
        driftT += dt;
        driftScore += carSpeed * Math.abs(slip) * dt * 10;
      } else if (driftT > 0) {
        // 1초 넘게 이어 가면 끝날 때 짧은 부스트 + 점수
        if (driftT > 1) finishDrift(tnow);
        driftT = 0;
        driftScore = 0;
      }
      let dx = -Math.sin(facing) * carSpeed * dt, dz = -Math.cos(facing) * carSpeed * dt;
      const want = Math.hypot(dx, dz);
      // 차로는 건물 안에 못 들어간다
      if (prevX + dx < CIRCUIT_ZONE.minX && prevZ + dz < plazaZ) dz = Math.max(dz, plazaZ - prevZ);
      pos = physics.move(dx, dz, dt);
      const got = Math.hypot(pos.x - prevX, pos.z - prevZ);
      if (want > 0.02 && got < want * 0.6) carSpeed *= 0.4; // 쾅
      me.avatar.root.position.set(pos.x, Math.max(0, pos.y), pos.z);
      me.avatar.root.rotation.y = facing + slip;
      me.avatar.animate(dt, 0);
      rig.chase(facing, dt);
      // 부스트 중엔 시야가 넓어져 더 빨라 보인다
      const fovGoal = boosting ? 1.12 : 1;
      rig.fovKick += (fovGoal - rig.fovKick) * (1 - Math.exp(-6 * dt));
      moving = Math.abs(carSpeed) > 0.3;
      // 랩: 트랙 1/3·2/3 지점을 다 지나고 출발선을 앞으로 넘으면 한 바퀴
      const near = trackNearest(pos.x, pos.z);
      const ns = ((near.s % CIRCUIT_LENGTH) + CIRCUIT_LENGTH) % CIRCUIT_LENGTH;
      const onRoad = Math.abs(near.off) < TRACK_HALF + 3;
      if (onRoad) {
        if (ns > CIRCUIT_LENGTH * 0.3 && ns < CIRCUIT_LENGTH * 0.4) lap.w = true;
        if (ns > CIRCUIT_LENGTH * 0.6 && ns < CIRCUIT_LENGTH * 0.7) lap.e = true;
      }
      const crossed = onRoad && lap.prevS > CIRCUIT_LENGTH * 0.9 && ns < CIRCUIT_LENGTH * 0.1;
      lap.prevS = onRoad ? ns : -1;
      if (crossed) {
        const t = performance.now();
        if (lap.start && lap.w && lap.e) {
          net.send({ t: 'lap', ms: Math.round(t - lap.start) });
          if (!race.racing && ghost.lapDone(Math.round(t - lap.start))) hud.toast(`👻 새 고스트 기록! ${((t - lap.start) / 1000).toFixed(2)}초 · 다음 바퀴부터 이 기록과 달려요`, 'big');
          if (race.racing && race.view?.mode === 'race') {
            raceLap++;
            if (raceLap < RACE_LAPS) net.send({ t: 'race:lap', lap: raceLap });
            else net.send({ t: 'race:finish', ms: Math.round(t - race.goAt) });
          }
        }
        lap.start = t;
        lap.w = lap.e = false;
        // 혼자 달릴 때만 고스트와 함께 (레이스 중엔 친구가 상대)
        if (race.racing) ghost.stop();
        else ghost.begin(t, myCar());
      }
      ghost.update(performance.now(), pos.x, pos.z, facing);
      const kmh = Math.round(Math.abs(carSpeed) * 3.6);
      const cur = race.tagBattle ? (race.itId === welcome.you ? `🚓 내가 술래! 부딪혀서 넘기세요 · ${Math.ceil(race.leftMs / 1000)}초` : `🏃 도망가요! · ${Math.ceil(race.leftMs / 1000)}초`) : race.driftBattle ? `배틀 ${Math.ceil(race.leftMs / 1000)}초 · 내 점수 ${race.myScore.toLocaleString()}` : race.racing ? `레이스 ${((performance.now() - race.goAt) / 1000).toFixed(1)}초` : lap.start ? ((performance.now() - lap.start) / 1000).toFixed(1) + '초' : '출발선을 지나면 시작';
      const gh = ghost.target && lap.start && !race.racing ? `<div class="ghost-line">👻 고스트 ${(ghost.target / 1000).toFixed(2)}초</div>` : '';
      // 지금 이어 가면 받을 배율 (콤보 시간이 남아 있으면 +1)
      const nextX = tnow < comboUntil ? Math.min(DRIFT_COMBO_MAX, combo + 1) : 1;
      const dr = driftT > 0.3
        ? `<div class="drift-line">💨 드리프트 ${Math.round(driftScore * nextX).toLocaleString()}${nextX > 1 ? ` <i class="combo x${nextX}">×${nextX}</i>` : ''}</div>`
        : tnow < comboUntil && combo > 0
          ? `<div class="drift-line wait">🔥 콤보 ×${combo} · ${((comboUntil - tnow) / 1000).toFixed(1)}초 안에 다시 드리프트!</div>`
          : '';
      driveHud.classList.toggle('boost', boosting);
      driveHud.innerHTML = `<b>${kmh}</b><small>km/h${boosting ? ' ⚡' : ''}</small><div>🏁 ${cur}${lap.best ? ` · 최고 ${(lap.best / 1000).toFixed(2)}초` : ''}</div>${gh}${dr}`;
    } else {
      rig.forward(fwd);
      const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
      const dir = new THREE.Vector3().addScaledVector(right, mv.x).addScaledVector(fwd, mv.y);
      const mag = Math.min(1, dir.length());
      const speed = (mv.run ? RUN_SPEED : WALK_SPEED) * mag;
      if (mag > 0.01) dir.normalize();
      pos = physics.move(dir.x * speed * dt, dir.z * speed * dt, dt);
      moving = speed > 0.1;
      if (moving) facing = lerpAngle(facing, Math.atan2(-dir.x, -dir.z), 1 - Math.exp(-12 * dt));
      me.avatar.root.position.set(pos.x, Math.max(0, pos.y), pos.z);
      // 벽에 막히면 실제로 간 만큼만 걷는다
      const actualSpeed = dt > 0 ? Math.min(speed, Math.hypot(pos.x - prevX, pos.z - prevZ) / dt) : 0;
      me.avatar.root.rotation.y = facing;
      me.avatar.animate(dt, actualSpeed);
    }
    me.info.x = pos.x;
    me.info.z = pos.z;

    sendTimer += dt;
    if (sendTimer >= 1 / SEND_HZ) {
      sendTimer = 0;
      const changed = Math.abs(pos.x - lastSent.x) > 0.01 || Math.abs(pos.z - lastSent.z) > 0.01 || Math.abs(facing - lastSent.rotY) > 0.02 || moving !== lastSent.moving || driving !== lastSent.drive;
      if (changed) {
        lastSent = { x: pos.x, z: pos.z, rotY: facing, moving, drive: driving };
        net.send({ t: 'move', x: round(pos.x), z: round(pos.z), rotY: round(me.avatar.root.rotation.y), moving, drive: driving });
      }
    }

    for (const [id, p] of players) if (id !== welcome.you) p.avatar.follow(dt);
    if (minimap) {
      const others: { x: number; z: number; racing?: boolean }[] = [];
      for (const [id, p] of players) if (id !== welcome.you) others.push({ x: p.avatar.root.position.x, z: p.avatar.root.position.z, racing: race.itId === id });
      minimap.update(dt, { x: pos.x, z: pos.z, rot: me.avatar.root.rotation.y }, others, gold.spots());
    }

    // 가까운 테이블 안내
    if (!atTable) {
      nearest = null;
      atBar = false;
      if (driving) {
        hud.setPrompt(`${isMobile ? '탭해서' : 'C ·'} 차에서 내리기`);
      } else {
        let best = INTERACT_DISTANCE;
        for (const t of TABLES) {
          const d = distanceToTable(t, pos.x, pos.z);
          if (d < best) { best = d; nearest = t; }
        }
        // 바와 테이블이 둘 다 가까우면 더 가까운 쪽 (식보 테이블이 바 옆에 있다)
        if (nearest && !circuitMode && nearBar(pos.x, pos.z) && barDistance(pos.x) < best) nearest = null;
        if (nearest) {
          const need = GAME_UNLOCK[nearest.game];
          const locked = myLevel() < need;
          hud.setPrompt(
            locked ? `🔒 ${nearest.name} · Lv.${need}부터` : nearest.open ? `${isMobile ? '탭해서' : 'E ·'} ${nearest.name} 하기` : `${nearest.name} · 곧 오픈`,
            !nearest.open || locked,
          );
        } else if (!circuitMode && nearBar(pos.x, pos.z)) {
          atBar = true;
          hud.setPrompt(`${isMobile ? '탭해서' : 'E ·'} 🍸 바에서 한 잔`);
        } else if (canDriveHere()) hud.setPrompt(`${isMobile ? '탭해서' : 'C ·'} 🚗 차 타기`);
        else hud.setPrompt(null);
      }
    }

    race.setNear(circuitMode && !atTable);
    race.update();
    rig.update(dt, me.avatar.root.position);
    world.follow(me.avatar.root.position);
    world.update(dt, [...players.values()].map((p) => p.avatar.root.position));
    me.avatar.setOpacity(rig.avatarOpacity);
    sicbo.update(Math.min(Math.max(rawDt, 0), 1));
    // 게임 연출(룰렛·주사위·경마)은 실제 시간으로 흘러가야 서버 결과와 박자가 맞는다.
    // 프레임이 떨어진 폰에서 dt 를 0.1초로 자르면 7초짜리 회전이 1분 넘게 걸려 '안 돈다'처럼 보였다.
    const gameDt = Math.min(Math.max(rawDt, 0), 1);
    for (const g of games.values()) g.update(gameDt);
    winFx.update(dt);
    {
      const p = me.avatar.root.position;
      amb.update(dt, { x: p.x, z: p.z, car: driving ? { speed: carSpeed, slip: Math.abs(slip), boost: performance.now() < boostUntil } : null });
      // 발소리: 걸은 거리만큼 (달리면 보폭이 길다)
      if (!driving && !atTable) {
        stepDist += Math.hypot(p.x - prevX, p.z - prevZ);
        const stride = mv.run ? 1.15 : 0.8;
        if (stepDist > stride) {
          stepDist = 0;
          sfx.step(p.z < HALL_BOX.maxZ + FACADE_DEPTH);
        }
      }
      // 가끔 근처 딜러가 한마디 (앉아 있는 테이블 말고)
      chatterIn -= dt;
      if (chatterIn <= 0 && !circuitMode) {
        chatterIn = 18 + Math.random() * 20;
        const near = TABLES.filter((t) => t !== atTable && Math.hypot(t.x - p.x, t.z - p.z) < 10);
        if (near.length) {
          const t = near[Math.floor(Math.random() * near.length)];
          world.dealerSay(t.game, CHATTER[Math.floor(Math.random() * CHATTER.length)]);
        }
      }
    }
    gold.update(dt, me.avatar.root.position, rig.camera);
    fever.update(dt);
    lotto.update();
    tableChips?.update(dt);
    if (police) {
      const it = race.itId;
      police.update(dt, it ? players.get(it)?.avatar.root ?? null : null, 1.9);
    }

    // 먼 테이블 간판은 흐리게, 살롱 칸막이 너머 간판은 숨긴다 (아치 근처에서는 보이게)
    const camZ = rig.camera.position.z;
    const camX = rig.camera.position.x;
    for (const [, g] of world.tables) {
      const d = g.position.distanceTo(rig.camera.position);
      const sign = g.children.find((c) => (c as { element?: HTMLElement }).element) as { element: HTMLElement } | undefined;
      if (!sign) continue;
      const across = (camZ < SALON.wallZ) !== (g.position.z < SALON.wallZ);
      const throughArch = Math.abs(camX) < SALON.doorW / 2 + 1 && Math.abs(camZ - SALON.wallZ) < 9;
      // 값이 바뀔 때만 DOM 을 건드린다 (매 프레임 스타일을 쓰면 브라우저가 다시 계산해서 느려짐)
      const op = !g.visible || (across && !throughArch) ? '0' : (Math.round(THREE.MathUtils.clamp(1.6 - d / 16, 0, 1) * 20) / 20).toString();
      if (sign.element.dataset.op !== op) {
        sign.element.dataset.op = op;
        sign.element.style.opacity = op;
        sign.element.style.visibility = op === '0' ? 'hidden' : '';
      }
    }

    world.render(rig.camera);
    labels.render(world.scene, rig.camera);
    paintLocks();
    updateSlotScreens(gameDt);
  });
}

const CHATTER = ['자, 베팅하세요~ 🎲', '좋은 밤입니다 ✨', '이 테이블 오늘 잘 터져요 😉', '한 판 하고 가세요!', '행운의 여신이 와 있어요 🍀', '칩 바꿔 드릴까요? 🪙'];

/** 테이블에 앉으면 딜러 인사 */
function greeting(spot: TableSpot, nick: string): string {
  const by: Partial<Record<GameId, string>> = {
    roulette: `어서 오세요, ${nick}님! 숫자를 골라 보세요 🎡`,
    blackjack: `환영합니다, ${nick}님. 21을 노려 보시죠 🃏`,
    baccarat: `${nick}님, 플레이어? 뱅커? 🂡`,
    holdem: `${nick}님, 자리 준비됐습니다 ♠️`,
    craps: `주사위 던질 준비 되셨나요, ${nick}님? 🎲`,
    sicbo: `${nick}님, 주사위 세 개의 운을 믿어 보세요 🎲`,
    dragon: `용이냐 호랑이냐, ${nick}님! 🐉🐯`,
    hilo: `높을까요 낮을까요? ${nick}님 🔼🔽`,
    keno: `${nick}님, 행운의 숫자를 찍어 보세요 🔢`,
    mines: `${nick}님, 지뢰 조심하세요 💣`,
  };
  return by[spot.game] ?? `어서 오세요, ${nick}님! 행운을 빌어요 🍀`;
}

/** 테이블 가장자리까지 거리 (회전 고려) */
function distanceToTable(t: TableSpot, x: number, z: number): number {
  const c = Math.cos(-t.rotY), s = Math.sin(-t.rotY);
  const lx = (x - t.x) * c - (z - t.z) * s;
  const lz = (x - t.x) * s + (z - t.z) * c;
  const dx = Math.max(0, Math.abs(lx) - t.w / 2);
  const dz = Math.max(0, Math.abs(lz) - t.d / 2);
  return Math.hypot(dx, dz);
}

const round = (n: number) => Math.round(n * 100) / 100;


function showDisconnected(reason: string, retrying = false) {
  $('disconnected-retry').classList.toggle('hidden', !retrying);
  $('hud').classList.add('hidden');
  $('sicbo-panel').classList.add('hidden');
  $('game-panel').classList.add('hidden');
  $('disconnected-text').textContent = reason;
  $('disconnected').classList.remove('hidden');
}
