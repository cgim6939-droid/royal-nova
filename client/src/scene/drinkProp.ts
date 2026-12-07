// 🍸 손에 드는 음료 모델 (생맥주·하이볼·모히토·마티니·샴페인). 크기는 실제 잔 크기(m).
// 재질과 모양은 한 번만 만들어 모든 사람이 같이 쓴다 (사람마다 새로 만들지 않아 렉 없음).

import * as THREE from 'three';

const glassMat = new THREE.MeshPhysicalMaterial({ color: '#dfefff', roughness: 0.05, metalness: 0, transparent: true, opacity: 0.32, depthWrite: false });
const liquid = (c: string, e = 0.15) => new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: e, roughness: 0.2, transparent: true, opacity: 0.88 });
const M = {
  beer: liquid('#e0a12a', 0.25),
  foam: new THREE.MeshStandardMaterial({ color: '#fff8e8', roughness: 0.9 }),
  whisky: liquid('#c77a22', 0.2),
  mojito: liquid('#cfe9a8', 0.15),
  leaf: new THREE.MeshStandardMaterial({ color: '#2f9a3c', roughness: 0.6 }),
  straw: new THREE.MeshStandardMaterial({ color: '#f2f2f2', roughness: 0.5 }),
  ice: new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.1, transparent: true, opacity: 0.55 }),
  martini: liquid('#e9f2d8', 0.1),
  olive: new THREE.MeshStandardMaterial({ color: '#6b8a2a', roughness: 0.5 }),
  pick: new THREE.MeshStandardMaterial({ color: '#c0392b', roughness: 0.5 }),
  champagne: liquid('#f3d36b', 0.35),
};

const cyl = (rt: number, rb: number, h: number, seg = 16, open = false) => new THREE.CylinderGeometry(rt, rb, h, seg, 1, open);
const mesh = (g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => {
  const o = new THREE.Mesh(g, m);
  o.position.set(x, y, z);
  o.castShadow = false;
  return o;
};

/** 잔 하나. 원점은 손으로 쥐는 자리 (잔 아래쪽 1/3쯤) */
function build(id: string): THREE.Group {
  const g = new THREE.Group();
  switch (id) {
    case 'beer':
      g.add(mesh(cyl(0.042, 0.04, 0.13), glassMat, 0, 0.035, 0));
      g.add(mesh(cyl(0.038, 0.036, 0.1), M.beer, 0, 0.022, 0));
      g.add(mesh(cyl(0.04, 0.039, 0.024), M.foam, 0, 0.083, 0));
      {
        const h = mesh(new THREE.TorusGeometry(0.03, 0.007, 6, 12, Math.PI), glassMat, 0.044, 0.035, 0);
        h.rotation.z = -Math.PI / 2;
        g.add(h);
      }
      break;
    case 'highball':
    case 'mojito': {
      const mint = id === 'mojito';
      g.add(mesh(cyl(0.032, 0.029, 0.14), glassMat, 0, 0.04, 0));
      g.add(mesh(cyl(0.029, 0.027, 0.11), mint ? M.mojito : M.whisky, 0, 0.027, 0));
      const cube = new THREE.BoxGeometry(0.022, 0.022, 0.022);
      for (const [x, y, z, r] of [[-0.008, 0.07, 0.004, 0.3], [0.009, 0.05, -0.006, 0.8], [0, 0.03, 0.01, 1.2]] as const) {
        const c = mesh(cube, M.ice, x, y, z);
        c.rotation.set(r, r * 0.7, 0);
        g.add(c);
      }
      if (mint) {
        const leaf = new THREE.SphereGeometry(0.012, 8, 6);
        for (const [x, z] of [[0.012, 0.01], [-0.01, 0.012], [0.004, -0.014]]) {
          const l = mesh(leaf, M.leaf, x, 0.088, z);
          l.scale.set(1, 0.35, 0.6);
          g.add(l);
        }
        const s = mesh(cyl(0.004, 0.004, 0.17, 6), M.straw, 0.012, 0.08, 0);
        s.rotation.z = -0.18;
        g.add(s);
      }
      break;
    }
    case 'martini': {
      const bowl = mesh(new THREE.ConeGeometry(0.058, 0.065, 20, 1, true), glassMat, 0, 0.09, 0);
      bowl.rotation.x = Math.PI;
      g.add(bowl);
      const drink = mesh(new THREE.ConeGeometry(0.046, 0.05, 20), M.martini, 0, 0.083, 0);
      drink.rotation.x = Math.PI;
      g.add(drink);
      g.add(mesh(cyl(0.004, 0.004, 0.07, 8), glassMat, 0, 0.022, 0));
      g.add(mesh(cyl(0.03, 0.032, 0.004, 20), glassMat, 0, -0.013, 0));
      g.add(mesh(new THREE.SphereGeometry(0.009, 10, 8), M.olive, 0.008, 0.09, 0));
      const pick = mesh(cyl(0.0015, 0.0015, 0.07, 4), M.pick, 0.012, 0.11, 0);
      pick.rotation.z = -0.5;
      g.add(pick);
      break;
    }
    default: {
      // 샴페인 플루트
      g.add(mesh(cyl(0.026, 0.02, 0.11, 16, true), glassMat, 0, 0.1, 0));
      g.add(mesh(cyl(0.023, 0.018, 0.085, 16), M.champagne, 0, 0.09, 0));
      g.add(mesh(cyl(0.0035, 0.0035, 0.06, 8), glassMat, 0, 0.018, 0));
      g.add(mesh(cyl(0.026, 0.028, 0.004, 20), glassMat, 0, -0.013, 0));
      break;
    }
  }
  g.name = 'drink';
  return g;
}

const cache = new Map<string, THREE.Group>();
/** 음료 모델 (모양·재질을 공유하는 복제본) */
export function drinkProp(id: string): THREE.Group {
  let base = cache.get(id);
  if (!base) cache.set(id, (base = build(id)));
  return base.clone();
}
