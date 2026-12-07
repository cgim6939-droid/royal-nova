# ROYAL NOVA 🎲

친구들과 함께 하는 3D 멀티플레이 카지노. **가상 칩만 쓰고 실제 돈은 쓰이지 않아요.**

- 플레이: https://royal-nova.vercel.app
- 📲 홈 화면에 추가: 로그인 화면과 메뉴 위쪽 버튼으로 앱처럼 설치해요 (크롬·엣지·삼성 인터넷은 설치 창, 아이폰 사파리는 따라 하는 방법 안내). `client/public/manifest.webmanifest`, `client/public/sw.js`(저장 없이 설치만), `client/src/ui/install.ts`
- 게임 18종 (메인 홀 14 + VIP 살롱 3 + 윷놀이), 몇 분마다 황금 칩이 쏟아지는 🪙 러시 이벤트, 테이블 하나가 1분 동안 당첨금 +25%가 되는 🔥 피버 타임, 몇 분마다 열리는 🎟️ 행운 추첨, 음료를 들고 다니고 한 턴 쏠 수 있는 🍸 로열 바(콤프 무료 음료), 아바타 꾸미기 아이템 53개, 온라인 사업 8단계, 레벨·출석·미션
- 레벨 제한 (게임·베팅 한도·사업·상품), 랜덤 박스와 온라인 장터·도감
- 일일 무료 뽑기, 친구와 칩 내기 대결, 주간 시즌 랭킹 보상, 업적 22개
- 탈 수 있는 자동차 7종(SUV, 사이버 픽업, 스포츠카 5대 · 브랜드 없음, Blender glb 모델)과 메뉴에서 들어가는 노바 서킷 방(곡선 657m 트랙, 미니맵, 트랙 위 황금 칩 러시, 랩 기록판, 친구끼리 3바퀴 레이스, 60초 드리프트 배틀(콤보 ×5), 90초 술래잡기(경광등), 구경꾼 우승자 배팅, 고스트 레이스), 폰 차고(도장·레이스 전적), 레벨별 줄로 나뉜 홀

## 바로 시작

```bash
npm install
npm run dev        # 게임 서버(2567) + 화면(5173, 사용 중이면 5174)
```

브라우저에서 화면 주소를 열고 **회원가입**(아이디·비밀번호·닉네임)을 하면 메뉴가 나와요. 맨 위의 **▶ 바로 플레이**를 누르면 열린 방에 들어가고, 없으면 새 방을 만들어 줘요.

- **방 만들기**: 방 이름, 최대 인원(2~8명), 비밀번호(선택)를 정해요.
- 게임 안 **초대 링크**를 친구에게 보내면, 친구가 로그인한 뒤 그 방으로 바로 들어와요.

## 조작

- **PC**: WASD 이동, Shift 달리기, 마우스 드래그로 둘러보기, 휠로 확대, E로 게임 시작, Esc로 나가기, Enter로 채팅, P 폰, I 가방, M 미션, H 도움말
- **모바일**: 왼쪽 화면을 끌면 조이스틱, 오른쪽을 끌면 둘러보기, 두 손가락으로 확대
- **식보·크랩스 던지기**: 던지기 버튼을 꾹 누르면 세기 게이지가 오르내려요. 누른 채 좌우로 끌어 조준하고, 떼는 순간 던져요. PC는 스페이스와 ←/→를 써요.

## 문서

| 문서 | 내용 |
|---|---|
| [docs/games.md](docs/games.md) | 게임 18종 규칙·배당·하우스 몫, VIP 살롱, 게임 추가하는 법 |
| [docs/economy.md](docs/economy.md) | 칩이 들어오는 길, 출석·미션·레벨, 사업, 상점 53개 |
| [docs/architecture.md](docs/architecture.md) | 폴더 구조, 서버 권위, DB와 백업, 렉 줄이는 방법, 캐릭터 |
| [docs/deploy.md](docs/deploy.md) | Vercel·Render·Upstash 배포, 환경변수, 문제 해결, 개발 명령 |

## 명령

| 명령 | 하는 일 |
|---|---|
| `npm test` | 서버 테스트 48개: 계정·세션, 로비, 게임 규칙과 무작위 플레이(칩 총합 확인), 경제, 성장, 백업 |
| `npm run typecheck` | 화면·서버 타입 검사 |
| `npm run build && npm start` | 배포용 빌드. 서버 하나가 화면과 WebSocket을 함께 제공해요 (`PORT`, `DB_FILE`) |

## 폴더

```
shared/   규칙·배당·홀 배치·메시지 형식·경제 숫자 (화면과 서버가 같이 씀)
server/   Node + ws. 계정·칩(node:sqlite), 로비·방, 게임 진행, 주사위 물리(Rapier), Upstash 백업
client/   Vite + three.js. 3D 홀, 캐릭터, 카메라, 게임 패널, 폰, 메뉴
tools/    Blender 모델 생성 (tools/blender/build_models.py → client/public/models/*.glb)
docs/     문서
```

## 3D 모델 다시 만들기

```bash
"C:/Program Files/Blender Foundation/Blender 5.2/blender.exe" -b --factory-startup --python tools/blender/build_models.py -- --preview
```

`client/public/models/manifest.json`에 등록된 모델은 게임이 자동으로 쓰고, 없는 모델은 코드로 만든 기본 모양을 써요. 주사위 면 배치와 테이블 높이는 서버 물리와 맞아야 해서 `shared/dice.ts`와 함께 바꿔야 해요.
