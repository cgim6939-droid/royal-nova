import { test } from 'node:test';
import assert from 'node:assert/strict';
import { payout, isValidBet } from '../../shared/sicbo.ts';
import { topFace } from '../../shared/dice.ts';
import { rollDice } from '../src/physics/dice.ts';
import { AccountStore } from '../src/db.ts';

test('식보 배당', () => {
  assert.equal(payout({ type: 'small', amount: 10 }, [1, 2, 3]), 20);
  assert.equal(payout({ type: 'small', amount: 10 }, [2, 2, 2]), 0, '트리플이면 스몰도 짐');
  assert.equal(payout({ type: 'big', amount: 10 }, [6, 5, 4]), 20);
  assert.equal(payout({ type: 'odd', amount: 10 }, [1, 1, 3]), 20);
  assert.equal(payout({ type: 'even', amount: 10 }, [1, 1, 3]), 0);
  assert.equal(payout({ type: 'total', value: 4, amount: 10 }, [1, 1, 2]), 510);
  assert.equal(payout({ type: 'single', value: 5, amount: 10 }, [5, 5, 1]), 30);
  assert.equal(payout({ type: 'single', value: 5, amount: 10 }, [5, 5, 5]), 40);
  assert.equal(payout({ type: 'single', value: 6, amount: 10 }, [5, 5, 5]), 0);
  assert.equal(payout({ type: 'double', value: 3, amount: 10 }, [3, 3, 1]), 110);
  assert.equal(payout({ type: 'triple', value: 3, amount: 10 }, [3, 3, 3]), 1810);
  assert.equal(payout({ type: 'anyTriple', amount: 10 }, [4, 4, 4]), 310);
});

test('베팅 검증', () => {
  assert.ok(isValidBet({ type: 'total', value: 10, amount: 5 }));
  assert.ok(!isValidBet({ type: 'total', value: 3, amount: 5 }));
  assert.ok(!isValidBet({ type: 'big', amount: 0 }));
  assert.ok(!isValidBet({ type: 'big', amount: 1.5 }));
  assert.ok(!isValidBet({ type: 'single', value: 7, amount: 5 }));
});

test('주사위 윗면 판정', () => {
  assert.deepEqual(topFace({ x: 0, y: 0, z: 0, w: 1 }).value, 1);
  // x축으로 180도 → 6이 위
  assert.deepEqual(topFace({ x: 1, y: 0, z: 0, w: 0 }).value, 6);
  // z축으로 +90도 → +X 면이 위가 아니라 -X... 회전 후 +Y를 향하는 면 확인
  const s = Math.SQRT1_2;
  assert.equal(topFace({ x: 0, y: 0, z: s, w: s }).value, 2); // +X 축이 +Y로
});

test('물리 주사위: 결과가 1~6이고 평평하게 멈춤', async () => {
  for (let i = 0; i < 20; i++) {
    const r = await rollDice(3, { power: i / 19, aim: Math.sin(i) });
    assert.equal(r.dice.length, 3);
    for (const d of r.dice) assert.ok(d >= 1 && d <= 6);
    const last = r.frames.at(-1)!;
    last.forEach(([x, y, z, qx, qy, qz, qw], idx) => {
      assert.ok(Math.abs(x) < 0.7 && Math.abs(z) < 0.45, `트레이 안에 있어야 함: ${x},${z}`);
      assert.ok(y > 0 && y < 0.2, `바닥 위에 있어야 함: ${y}`);
      assert.equal(topFace({ x: qx, y: qy, z: qz, w: qw }).value, r.dice[idx], '녹화된 마지막 자세와 결과가 같아야 함');
    });
    // 세기가 결과 장면에 영향을 주는지: 멈춘 시간이 너무 짧으면 안 됨
    assert.ok(r.frames.length > 15, `너무 빨리 멈춤: ${r.frames.length}프레임`);
  }
});

test('물리 주사위: 분포가 대체로 고름', async () => {
  const counts = [0, 0, 0, 0, 0, 0];
  const N = 200;
  for (let i = 0; i < N; i++) {
    const r = await rollDice(3, { power: Math.random(), aim: Math.random() * 2 - 1 });
    for (const d of r.dice) counts[d - 1]++;
  }
  const expected = (N * 3) / 6;
  for (const c of counts) assert.ok(c > expected * 0.6 && c < expected * 1.4, `분포 치우침: ${counts}`);
});

test('계정: 가입·로그인·세션·칩', () => {
  const store = new AccountStore(':memory:');
  const a = store.register('Chulsoo', 'pass1234', '철수');
  assert.ok(typeof a !== 'string');
  assert.equal(a.username, 'chulsoo', '아이디는 소문자로 저장');
  assert.equal(a.chips, 1000);
  assert.equal(store.register('chulsoo', 'xxxx', '가짜'), '이미 있는 아이디예요');
  assert.equal(typeof store.register('a', 'pass', '짧음'), 'string', '너무 짧은 아이디 거부');
  assert.equal(typeof store.register('good_id', '123', '짧은비번'), 'string', '너무 짧은 비밀번호 거부');

  assert.equal(typeof store.login('chulsoo', 'wrong'), 'string', '틀린 비밀번호 거부');
  assert.equal(typeof store.login('nobody', 'pass1234'), 'string', '없는 아이디 거부');
  const again = store.login('CHULSOO', 'pass1234');
  assert.ok(typeof again !== 'string' && again.id === a.id, '대소문자 무시하고 로그인');

  const token = store.createSession(a.id);
  assert.equal(store.resume(token)?.id, a.id);
  store.endSession(token);
  assert.equal(store.resume(token), null, '로그아웃한 토큰은 무효');

  assert.equal(store.spend(a.id, 300), 700);
  assert.equal(store.spend(a.id, 800), null, '잔액보다 많이 못 씀');
  assert.equal(store.credit(a.id, 50), 750);
});
