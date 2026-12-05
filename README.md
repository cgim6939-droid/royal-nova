# 도박장 🎲

친구들과 함께 하는 3D 멀티플레이 카지노. **가상 칩만 쓰고 실제 돈은 쓰이지 않아요.**

## 실행

```bash
npm install
npm run dev        # 게임 서버(2567) + 클라이언트(5173, 사용 중이면 5174)
```

브라우저에서 클라이언트 주소를 열고 **회원가입**(아이디·비밀번호·닉네임) 하면 메뉴가 나와요.

- **방 만들기**: 방 이름, 최대 인원(2~8명), 비밀번호(선택)를 정해요.
- **열린 방 목록**: 실시간으로 바뀌고, 눌러서 입장해요. 🔒 방은 비밀번호를 물어봐요.
- **빠른 입장**: 자리가 있는 공개 방에 들어가고, 없으면 새 방을 만들어요.
- 게임 안 **초대 링크**를 친구에게 보내면 로그인 뒤 그 방으로 바로 들어와요. **나가기**를 누르면 메뉴로 돌아가요.

같은 와이파이면 터미널에 나오는 `Network` 주소로 휴대폰에서도 접속할 수 있어요.

| 명령 | 하는 일 |
|---|---|
| `npm test` | 계정(가입·로그인·세션), 로비(방 목록·정원·비밀방·빠른 입장·중복 접속·로그인 잠금), 식보 배당, 주사위 물리 |
| `npm run typecheck` | 클라이언트·서버 타입 검사 |
| `npm run build && npm start` | 배포용: 서버 하나가 화면·모델·WebSocket을 모두 제공 (`PORT`, `DB_FILE` 환경변수) |

## 조작

- **PC**: WASD 이동, Shift 달리기, 마우스 드래그로 둘러보기, 휠 확대, E로 게임 시작, Esc로 나가기, Enter 채팅
- **모바일**: 왼쪽 화면 드래그 = 조이스틱, 오른쪽 드래그 = 둘러보기, 두 손가락 = 확대
- **식보 던지기**: 던지기 버튼을 꾹 누르면 세기 게이지가 오르내리고, 누른 채 좌우로 끌면 조준, 떼는 순간 던져요 (PC는 스페이스 + ←/→)

## 구조

```
shared/   규칙·배당·홀 배치·메시지 형식 (클라이언트와 서버가 함께 씀)
server/   Node + ws. 계정(scrypt 해시·세션 토큰)·칩 저장(node:sqlite), 로비·방, 서버 권위 물리(Rapier)
client/   Vite + three.js. 3D 홀, 아바타, 카메라, 게임 패널
tools/blender/build_models.py   Blender로 3D 모델 생성 → client/public/models/*.glb
```

### 물리: 실력 + 운
1. 플레이어는 세기·조준만 보낸다.
2. 서버가 암호학적 난수로 작은 흔들림을 더해 Rapier로 시뮬레이션한다. 주사위가 기울어져 멈추면 실제 카지노처럼 다시 던진다.
3. 서버가 궤적(30fps)을 녹화해 방 전체에 보내고, 모든 화면이 같은 장면을 재생한다.
4. 칩 정산은 애니메이션이 끝난 뒤 서버에서만 하고, 화면에서도 주사위가 멈추기 전에는 결과를 보여주지 않는다.

### 카메라
- 걷기: 어깨 너머 3인칭. 벽에 막히면 즉시 당기고 천천히 돌아온다. 세로 화면은 시야각을 자동으로 넓힌다.
- 테이블: 던지는 사람 뒤에서 내려다보고, 굴러가는 주사위를 위에서 따라간다. 게임 패널이 가리는 만큼 화면 중심을 옮긴다.

## 3D 모델 다시 만들기

```bash
"C:/Program Files/Blender Foundation/Blender 5.2/blender.exe" -b --factory-startup --python tools/blender/build_models.py -- --preview
```

`client/public/models/manifest.json`에 등록된 모델은 게임이 자동으로 쓰고, 없는 모델은 코드로 만든 기본 모양을 써요. 주사위 면 배치와 식보 테이블 높이는 서버 물리와 맞아야 하니 `shared/dice.ts`와 함께 바꾸세요.

## 진행 상황

- [x] 1단계: 아이디/비밀번호 로그인, 메뉴(방 만들기·목록·빠른 입장), 3D 홀, 이동(PC·모바일), 채팅, 리액션, 칩 저장·순위표·선물
- [x] 식보 (물리 주사위)
- [ ] 크랩스, 룰렛, 슬롯, 플링코
- [ ] 블랙잭, 바카라, 텍사스 홀덤
- [ ] 하이로우, 크래시, 키노, 마인스, 경마
- [ ] 배포

## 배포

> 게임 서버는 Render 무료 플랜이라 재시작하면 파일이 지워져요. 그래서 계정 DB를 Upstash Redis(`royalnova:casino.db` 키)에 30초마다·종료 직전에 백업하고, 켜질 때 복원해요. Render 환경변수 `KV_REST_API_URL`, `KV_REST_API_TOKEN`이 필요해요.

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/cgim6939-droid/royal-nova)

- **게임 화면 (Vercel)**: 프로젝트 `royal-nova` → https://royal-nova.vercel.app
  - `vercel.json` 이 `client` 만 빌드해서 `client/dist` 를 올린다. `.vercelignore` 로 계정 DB·도구는 제외.
  - 미리보기 배포: `vercel deploy` / 본 배포: `vercel deploy --prod`
- **게임 서버**: WebSocket 방 상태를 메모리에, 계정을 SQLite 파일에 두므로 Vercel 함수가 아니라 계속 켜져 있는 호스트(Render·Railway·Fly.io 등)에 `npm start` 로 올린다. 디스크(볼륨)를 붙이고 `DB_FILE` 을 그 경로로.
- **연결**: 서버 주소가 정해지면 Vercel 환경변수 `VITE_SERVER_URL=wss://<서버주소>/ws` 를 넣고 다시 배포한다.
