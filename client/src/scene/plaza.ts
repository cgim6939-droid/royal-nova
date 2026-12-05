// 광장 디테일: 벤치, 꽃 화단, 돌아가는 황금 칩 조형물, 발레 파킹 슈퍼카, 옆 건물 대형 전광판, 분수 물방울, 볼라드 조명.

import * as THREE from 'three';
import { BENCHES, FOUNTAINS, HALL, FACADE_DEPTH, PLANTERS, SCULPTURE, VALET, WORLD } from '../../../shared/world.ts';
import { glowTexture } from './textures.ts';
import { glow, gold } from './interior.ts';

function add<T extends THREE.Object3D>(parent: THREE.Object3D, o: T, x = 0, y = 0, z = 0): T {
  o.position.set(x, y, z);
  parent.add(o);
  return o;
}

const darkMetal = new THREE.MeshStandardMaterial({ color: '#1a1a20', roughness: 0.35, metalness: 0.85 });
const wood = new THREE.MeshStandardMaterial({ color: '#6a3f22', roughness: 0.55 });

export function buildPlaza(root: THREE.Group) {
  const front = HALL.maxZ + FACADE_DEPTH;
  const updates: ((dt: number, t: number) => void)[] = [];

  // ── 벤치 ──
  for (const [x, z, rot] of BENCHES) {
    const g = add(root, new THREE.Group(), x, 0, z);
    g.rotation.y = rot;
    for (let i = 0; i < 4; i++) add(g, new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.05, 0.11), wood), 0, 0.45, -0.2 + i * 0.13);
    for (let i = 0; i < 3; i++) {
      const slat = add(g, new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.1, 0.04), wood), 0, 0.62 + i * 0.13, 0.28 + i * 0.02);
      slat.rotation.x = -0.18;
    }
    for (const s of [-1, 1]) {
      // 주철 다리 + 팔걸이
      add(g, new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.45, 0.5), darkMetal), s * 0.82, 0.22, 0);
      add(g, new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.5, 0.06), darkMetal), s * 0.82, 0.7, 0.3);
      const arm = add(g, new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.5, 8), gold), s * 0.86, 0.66, 0.02);
      arm.rotation.x = Math.PI / 2;
    }
  }

  // ── 꽃 화단 (금테 두른 검은 화분 + 회양목 + 꽃) ──
  const flowerColors = ['#ff4f7a', '#ffd34f', '#ffffff', '#c45cff', '#ff7a3a'];
  const bush = new THREE.MeshStandardMaterial({ color: '#1f4d2a', roughness: 0.85 });
  for (const [x, z] of PLANTERS) {
    const g = add(root, new THREE.Group(), x, 0, z);
    add(g, new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.5, 0.8), new THREE.MeshPhysicalMaterial({ color: '#111116', roughness: 0.25, clearcoat: 1 })), 0, 0.25, 0);
    add(g, new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.05, 0.86), gold), 0, 0.5, 0);
    for (let i = 0; i < 5; i++) {
      const b = add(g, new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), bush), -0.56 + i * 0.28, 0.6, (i % 2) * 0.1 - 0.05);
      b.scale.y = 0.75;
    }
    const fl = new THREE.InstancedMesh(new THREE.SphereGeometry(0.045, 6, 5), new THREE.MeshStandardMaterial({ roughness: 0.5 }), 26);
    const m = new THREE.Matrix4();
    for (let i = 0; i < 26; i++) {
      fl.setMatrixAt(i, m.makeTranslation(-0.66 + Math.random() * 1.32, 0.68 + Math.random() * 0.12, -0.3 + Math.random() * 0.6));
      fl.setColorAt(i, new THREE.Color(flowerColors[(i + Math.round(x)) % flowerColors.length]));
    }
    g.add(fl);
  }

  // ── 황금 칩 조형물: 받침대 위에서 천천히 도는 거대 카지노 칩 ──
  {
    const g = add(root, new THREE.Group(), SCULPTURE.x, 0, SCULPTURE.z);
    const marble = new THREE.MeshPhysicalMaterial({ color: '#141218', roughness: 0.2, clearcoat: 1 });
    add(g, new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.35, 0.3, 40), marble), 0, 0.15, 0);
    add(g, new THREE.Mesh(new THREE.CylinderGeometry(0.85, 1.0, 0.7, 40), marble), 0, 0.65, 0);
    add(g, new THREE.Mesh(new THREE.TorusGeometry(1.0, 0.03, 6, 48), gold), 0, 0.31, 0).rotation.x = Math.PI / 2;
    add(g, new THREE.Mesh(new THREE.TorusGeometry(0.87, 0.025, 6, 48), gold), 0, 1.0, 0).rotation.x = Math.PI / 2;
    const chip = new THREE.Group();
    chip.position.y = 2.35;
    chip.userData.dynamic = true;
    g.add(chip);
    const face = chipTexture();
    const rim = new THREE.MeshPhysicalMaterial({ color: '#c9152e', roughness: 0.3, clearcoat: 1 });
    const faceMat = new THREE.MeshPhysicalMaterial({ map: face, roughness: 0.25, metalness: 0.3, clearcoat: 1 });
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 0.24, 64), [rim, faceMat, faceMat]);
    disc.rotation.x = Math.PI / 2;
    chip.add(disc);
    // 가장자리 흰 줄무늬
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const st = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.25, 0.08), new THREE.MeshPhysicalMaterial({ color: '#f6f2e8', roughness: 0.3, clearcoat: 1 }));
      st.position.set(Math.cos(a) * 1.08, Math.sin(a) * 1.08, 0);
      st.rotation.z = a + Math.PI / 2;
      chip.add(st);
    }
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: '#ffb84a', transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }));
    halo.scale.setScalar(4.2);
    halo.position.y = 2.35;
    g.add(halo);
    const up = new THREE.SpotLight('#ffd28a', 18, 7, 0.5, 0.6, 1.5);
    up.position.set(0, 0.05, 1.6);
    up.target.position.set(0, 2.4, 0);
    g.add(up, up.target);
    updates.push((_dt, t) => {
      chip.rotation.y = t * 0.6;
      chip.position.y = 2.35 + Math.sin(t * 1.3) * 0.06;
    });
  }

  // ── 발레 파킹: 슈퍼카 + 안내대 ──
  {
    const car = supercar('#e8b923');
    car.position.set(VALET.x, 0, VALET.z);
    car.rotation.y = -0.35;
    root.add(car);
    const spot = new THREE.Mesh(new THREE.CircleGeometry(3.4, 32), new THREE.MeshBasicMaterial({ map: glowTexture(), color: '#ffe0a0', transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false }));
    spot.rotation.x = -Math.PI / 2;
    spot.userData.noShadow = true;
    add(root, spot, VALET.x, 0.02, VALET.z);
    const pod = add(root, new THREE.Group(), VALET.podiumX, 0, VALET.podiumZ);
    add(pod, new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.0, 0.4), new THREE.MeshPhysicalMaterial({ color: '#16121a', roughness: 0.25, clearcoat: 1 })), 0, 0.5, 0);
    const top = add(pod, new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.05, 0.46), gold), 0, 1.02, 0);
    top.rotation.x = 0.2;
    const sign = add(pod, new THREE.Mesh(new THREE.PlaneGeometry(0.44, 0.16), new THREE.MeshBasicMaterial({ map: labelTexture('VALET', '#ffd36b'), transparent: true, toneMapped: false })), 0, 0.75, 0.205);
    sign.userData.noShadow = true;
  }

  // ── 옆 건물 대형 LED 전광판 (문구가 바뀌며 흐른다) ──
  const ads = [
    ['JACKPOT', '7️⃣ 7️⃣ 7️⃣', '#ffcf3a'],
    ['ROULETTE', '🎡 매일 밤 휠이 돈다', '#ff4f7a'],
    ["TEXAS HOLD'EM", '♠ 친구와 한 판', '#47d7ff'],
    ['CRASH', '🚀 터지기 전에!', '#9b6bff'],
    ['ROYAL NOVA', '★ OPEN 24H ★', '#ffcf3a'],
  ] as const;
  for (const s of [-1, 1]) {
    const cv = document.createElement('canvas');
    cv.width = 512;
    cv.height = 768;
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(8, 12), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, color: new THREE.Color(1.5, 1.5, 1.5) }));
    screen.rotation.y = -s * Math.PI / 2;
    screen.userData.dynamic = true;
    screen.userData.noShadow = true;
    add(root, screen, s * (WORLD.maxX + 1.9), 14, 24);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.3, 12.6, 8.6), darkMetal);
    add(root, frame, s * (WORLD.maxX + 2.06), 14, 24);
    let last = -1;
    const draw = (t: number) => {
      const c = cv.getContext('2d')!;
      const i = Math.floor(t / 4) % ads.length;
      const k = t % 4;
      const [title, sub, color] = ads[i];
      const g = c.createLinearGradient(0, 0, 0, 768);
      g.addColorStop(0, '#0a0614');
      g.addColorStop(1, '#1c0b24');
      c.fillStyle = g;
      c.fillRect(0, 0, 512, 768);
      // 반짝이는 점 배경
      for (let n = 0; n < 40; n++) {
        const x = (n * 97 + t * 30 * (n % 3 + 1)) % 512;
        const y = (n * 173) % 768;
        c.fillStyle = `rgba(255,255,255,${0.15 + 0.15 * Math.sin(t * 3 + n)})`;
        c.fillRect(x, y, 3, 3);
      }
      const slide = Math.min(1, k * 2);
      c.globalAlpha = slide;
      c.textAlign = 'center';
      c.shadowColor = color;
      c.shadowBlur = 30;
      c.fillStyle = color;
      c.font = '900 76px Georgia, serif';
      c.fillText(title, 256, 330 + (1 - slide) * 60, 480);
      c.shadowBlur = 0;
      c.fillStyle = '#ffffff';
      c.font = '700 40px sans-serif';
      c.fillText(sub, 256, 430, 470);
      c.globalAlpha = 1;
      // 아래 흐르는 띠
      c.fillStyle = color;
      c.fillRect(0, 640, 512, 70);
      c.fillStyle = '#0a0614';
      c.font = '800 40px sans-serif';
      c.textAlign = 'left';
      const ticker = '  ♦ BLACKJACK ♦ BACCARAT ♦ SLOTS ♦ PLINKO ♦ KENO ♦ HORSE RACING ♦ MINES ♦ SIC BO ♦ DRAGON TIGER ♦ VIDEO POKER ♦ TOWER ♦';
      const w = c.measureText(ticker).width;
      const off = (t * 120) % w;
      c.fillText(ticker, -off, 690);
      c.fillText(ticker, w - off, 690);
      // 테두리 LED
      c.strokeStyle = color;
      c.lineWidth = 10;
      c.strokeRect(5, 5, 502, 758);
      tex.needsUpdate = true;
    };
    updates.push((_dt, t) => {
      // 초당 15번만 다시 그린다
      const f = Math.floor(t * 15);
      if (f === last) return;
      last = f;
      draw(t + (s > 0 ? 2 : 0));
    });
  }

  // ── 분수 물방울 ──
  for (const [fx, fz] of FOUNTAINS) {
    const n = 220;
    const pos = new Float32Array(n * 3);
    const vel = new Float32Array(n * 3);
    const age = new Float32Array(n);
    const reset = (i: number) => {
      const a = Math.random() * Math.PI * 2;
      const r = 0.6 + Math.random() * 0.5;
      pos.set([fx, 3.3, fz], i * 3);
      vel.set([Math.cos(a) * r, 2.2 + Math.random() * 1.2, Math.sin(a) * r], i * 3);
      age[i] = 0;
    };
    for (let i = 0; i < n; i++) {
      reset(i);
      age[i] = Math.random() * 2;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const pts = new THREE.Points(g, new THREE.PointsMaterial({ color: '#bfe6ff', size: 0.07, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false }));
    pts.userData.dynamic = true;
    pts.userData.noShadow = true;
    pts.frustumCulled = false;
    root.add(pts);
    updates.push((dt) => {
      const d = Math.min(dt, 0.05);
      for (let i = 0; i < n; i++) {
        vel[i * 3 + 1] -= 9.8 * d;
        pos[i * 3] += vel[i * 3] * d;
        pos[i * 3 + 1] += vel[i * 3 + 1] * d;
        pos[i * 3 + 2] += vel[i * 3 + 2] * d;
        age[i] += d;
        if (pos[i * 3 + 1] < 0.6) reset(i);
      }
      g.attributes.position.needsUpdate = true;
    });
  }

  // ── 레드카펫 옆 빛나는 볼라드 ──
  for (const s of [-1, 1]) {
    for (let z = front + 1.2; z < front + 8; z += 2.2) {
      const x = s * 3.4;
      add(root, new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.7, 12), darkMetal), x, 0.35, z);
      add(root, new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.105, 0.08, 12), glow('#ffd88a', 3)), x, 0.62, z);
    }
  }

  return (dt: number, t: number) => {
    for (const u of updates) u(dt, t);
  };
}

function chipTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const x = c.getContext('2d')!;
  x.fillStyle = '#c9152e';
  x.fillRect(0, 0, 512, 512);
  x.beginPath();
  x.arc(256, 256, 200, 0, Math.PI * 2);
  x.fillStyle = '#f2c94c';
  x.fill();
  x.beginPath();
  x.arc(256, 256, 180, 0, Math.PI * 2);
  x.fillStyle = '#1a0f12';
  x.fill();
  x.setLineDash([18, 14]);
  x.lineWidth = 6;
  x.strokeStyle = '#f2c94c';
  x.beginPath();
  x.arc(256, 256, 160, 0, Math.PI * 2);
  x.stroke();
  x.fillStyle = '#f2c94c';
  x.textAlign = 'center';
  x.font = '900 150px Georgia, serif';
  x.fillText('♛', 256, 275);
  x.font = '800 44px Georgia, serif';
  x.fillText('ROYAL NOVA', 256, 355);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.center.set(0.5, 0.5);
  return t;
}

function labelTexture(text: string, color: string) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 96;
  const x = c.getContext('2d')!;
  x.fillStyle = '#0d0a10';
  x.fillRect(0, 0, 256, 96);
  x.fillStyle = color;
  x.textAlign = 'center';
  x.font = '800 54px Georgia, serif';
  x.fillText(text, 128, 66);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** 낮고 넓은 쐐기형 슈퍼카 (앞이 -z) */
function supercar(color: string): THREE.Group {
  const g = new THREE.Group();
  const paint = new THREE.MeshPhysicalMaterial({ color, roughness: 0.15, metalness: 0.7, clearcoat: 1, clearcoatRoughness: 0.03 });
  const glass = new THREE.MeshPhysicalMaterial({ color: '#06080d', roughness: 0.03, metalness: 0.6, clearcoat: 1 });
  const carbon = new THREE.MeshStandardMaterial({ color: '#0c0c0e', roughness: 0.4, metalness: 0.3 });
  // 몸체: 옆에서 본 쐐기 모양을 돌출
  const side = new THREE.Shape();
  side.moveTo(-2.2, 0.2);
  side.lineTo(2.2, 0.2);
  side.lineTo(2.25, 0.62);
  side.lineTo(1.6, 0.78);
  side.lineTo(-1.2, 0.72);
  side.lineTo(-2.25, 0.45);
  side.closePath();
  const bodyGeo = new THREE.ExtrudeGeometry(side, { depth: 1.9, bevelEnabled: true, bevelSize: 0.08, bevelThickness: 0.08, bevelSegments: 3 });
  bodyGeo.translate(0, 0, -0.95);
  bodyGeo.rotateY(Math.PI / 2);
  g.add(new THREE.Mesh(bodyGeo, paint));
  // 캐노피
  const cab = new THREE.Shape();
  cab.moveTo(-0.9, 0.74);
  cab.lineTo(1.1, 0.76);
  cab.lineTo(0.55, 1.15);
  cab.lineTo(-0.35, 1.15);
  cab.closePath();
  const cabGeo = new THREE.ExtrudeGeometry(cab, { depth: 1.4, bevelEnabled: true, bevelSize: 0.06, bevelThickness: 0.06, bevelSegments: 2 });
  cabGeo.translate(0, 0, -0.7);
  cabGeo.rotateY(Math.PI / 2);
  g.add(new THREE.Mesh(cabGeo, glass));
  // 리어 스포일러
  const wing = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.04, 0.3), carbon);
  wing.position.set(0, 1.08, 2.0);
  g.add(wing);
  for (const s of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.3, 0.12), carbon);
    post.position.set(s * 0.6, 0.92, 2.0);
    g.add(post);
  }
  // 바퀴 + 금색 휠
  const tire = new THREE.CylinderGeometry(0.36, 0.36, 0.3, 24);
  tire.rotateZ(Math.PI / 2);
  const rimG = new THREE.CylinderGeometry(0.24, 0.24, 0.31, 12);
  rimG.rotateZ(Math.PI / 2);
  for (const [x, z] of [[-1.0, -1.4], [1.0, -1.4], [-1.0, 1.45], [1.0, 1.45]]) {
    const w = new THREE.Mesh(tire, carbon);
    w.position.set(x, 0.36, z);
    g.add(w);
    const r = new THREE.Mesh(rimG, gold);
    r.position.set(x, 0.36, z);
    g.add(r);
  }
  // 라이트
  for (const s of [-1, 1]) {
    add(g, new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.05, 0.05), glow('#eaf4ff', 5)), s * 0.6, 0.6, -2.3);
    add(g, new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.05, 0.05), glow('#ff2030', 4)), s * 0.5, 0.66, 2.3);
  }
  add(g, new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.03, 4.3), glow('#ffb84a', 1.4)), 0, 0.12, 0); // 하부 조명
  return g;
}
