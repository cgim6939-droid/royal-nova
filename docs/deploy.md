# 배포와 운영

`main` 브랜치에 푸시하면 화면과 서버가 **둘 다 자동으로** 다시 배포돼요.

| | 어디 | 주소 |
|---|---|---|
| 게임 화면 | Vercel 프로젝트 `royal-nova` | https://royal-nova.vercel.app |
| 게임 서버 | Render 무료 웹 서비스 `royal-nova-server` | wss://royal-nova-server.onrender.com/ws |
| 계정 DB 백업 | Upstash Redis | 키 `royalnova:casino.db` |

## 화면 (Vercel)
- `vercel.json`이 `client`만 빌드해서 `client/dist`를 올려요. `.vercelignore`로 DB와 도구는 빼요.
- 서버 주소는 Vercel 환경변수 `VITE_SERVER_URL`에 있어요.

## 서버 (Render)
- `render.yaml` 블루프린트로 만들었어요. Node 24, `npm install`, `npm start`.
- 상태 확인: `https://royal-nova-server.onrender.com/health`
- 무료 플랜이라 15분 동안 아무도 없으면 잠들어요. 첫 접속이 30초쯤 걸릴 수 있어요. 메모리는 512MB예요.
- 재시작하는 동안에는 응답 헤더에 `x-render-routing: no-deploy`가 보여요.

### 환경변수 (Render 화면에서 입력, 저장소에는 넣지 않음)
| 이름 | 뜻 |
|---|---|
| `KV_REST_API_URL` | Upstash REST 주소 |
| `KV_REST_API_TOKEN` | Upstash 토큰 (비밀) |
| `BACKUP_KEY` | 백업 키 이름을 바꾸고 싶을 때만 (기본 `royalnova:casino.db`) |

`UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` 이름도 받아요. 둘 다 없으면 백업 없이 로컬 파일만 써요(개발·테스트용).

## 지켜야 할 것
- **커밋 금지**: `server/data/`, `*.db`, `.env*`, `.claude/` 설정, 토큰이 든 파일. 저장소가 공개라서 한 번 올라가면 되돌릴 수 없어요.
- Upstash 토큰은 다른 프로젝트와 같이 쓰고 있어요. 시간이 될 때 이 게임 전용 데이터베이스를 따로 만들고 토큰을 새로 발급받는 게 좋아요.

## 문제가 생기면
| 증상 | 먼저 볼 곳 |
|---|---|
| "서버에 연결할 수 없어요"가 계속 뜸 | `/health`가 응답하는지. 서버가 막 깨는 중이면 30초 기다려요 |
| 서버가 계속 재시작함 | Render 로그에서 메모리 초과(heap out of memory)인지. 백업 코드가 원인이었던 적이 있어요([architecture.md](architecture.md#저장)) |
| 칩이 예전으로 돌아감 | 로그에 `💾 백업에서 DB 복원`이 찍혔는지, `⚠️ Upstash 환경변수가 없어서` 경고가 없는지 |
| 화면이 까맣게 나옴 | 브라우저 콘솔. 대부분 3D 값에 NaN이 들어간 경우예요 |

## 개발
```bash
npm install
npm run dev          # 서버(2567) + 화면(5173, 사용 중이면 5174)
npm test             # 서버 테스트 37개: 계정, 로비, 게임 규칙·무작위 플레이, 경제, 성장, 백업
npm run typecheck
npm run build
```
- 같은 와이파이라면 터미널에 나오는 `Network` 주소로 휴대폰에서도 접속할 수 있어요.
- `http://localhost:5174/chars.html`: 캐릭터·아이템 미리보기(개발용, 빌드에는 안 들어가요).
