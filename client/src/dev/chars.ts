// 개발용 캐릭터 갤러리: 옷·아이템 조합을 한 줄로 세워 본다. (빌드에는 들어가지 않는다)
// http://localhost:5174/chars.html

import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Figure } from '../scene/figure.ts';
import type { Look } from '../../../shared/look.ts';

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color('#15121c');
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
const key = new THREE.DirectionalLight('#fff1dc', 2.2);
key.position.set(3, 6, -5);
key.castShadow = true;
scene.add(key, new THREE.HemisphereLight('#bcc6ff', '#2a1a10', 0.6));
const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 20), new THREE.MeshStandardMaterial({ color: '#2a2530', roughness: 0.6 }));
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);

const looks: Look[] = [
  { appearance: { body: 'm', skin: 1, hair: 'short', hairColor: 0, top: 0, bottom: 2 }, equipped: {} },
  { appearance: { body: 'f', skin: 0, hair: 'long', hairColor: 2, top: 7, bottom: 1 }, equipped: { glasses: 'clear', neck: 'pearl' } },
  { appearance: { body: 'm', skin: 3, hair: 'curly', hairColor: 0, top: 1, bottom: 1 }, equipped: { outfit: 'hoodie', hat: 'beanie', back: 'backpack' } },
  { appearance: { body: 'f', skin: 2, hair: 'ponytail', hairColor: 4, top: 0, bottom: 1 }, equipped: { outfit: 'denim', hat: 'bucket', glasses: 'round' } },
  { appearance: { body: 'm', skin: 4, hair: 'buzz', hairColor: 0, top: 0, bottom: 1 }, equipped: { outfit: 'track', hat: 'headphones', neck: 'cuban', watch: 'smart_watch' } },
  { appearance: { body: 'm', skin: 1, hair: 'slick', hairColor: 1, top: 0, bottom: 1 }, equipped: { outfit: 'leather', glasses: 'shades', neck: 'dogtag', back: 'guitar' } },
  { appearance: { body: 'f', skin: 1, hair: 'short', hairColor: 6, top: 0, bottom: 1 }, equipped: { outfit: 'varsity', hat: 'cap' } },
  { appearance: { body: 'm', skin: 2, hair: 'slick', hairColor: 0, top: 0, bottom: 1 }, equipped: { outfit: 'trench', hat: 'fedora', neck: 'scarf' } },
  { appearance: { body: 'm', skin: 0, hair: 'short', hairColor: 3, top: 0, bottom: 1 }, equipped: { outfit: 'suit', watch: 'silver_watch', glasses: 'monocle' } },
  { appearance: { body: 'f', skin: 3, hair: 'long', hairColor: 0, top: 0, bottom: 1 }, equipped: { outfit: 'tux', hat: 'top_hat', neck: 'diamond' } },
  { appearance: { body: 'm', skin: 5, hair: 'buzz', hairColor: 0, top: 0, bottom: 1 }, equipped: { outfit: 'white_suit', hat: 'panama', glasses: 'aviator', watch: 'gold_watch' } },
  { appearance: { body: 'm', skin: 1, hair: 'slick', hairColor: 0, top: 0, bottom: 1 }, equipped: { outfit: 'velvet', back: 'cape', hat: 'beret' } },
  { appearance: { body: 'f', skin: 0, hair: 'ponytail', hairColor: 4, top: 0, bottom: 1 }, equipped: { outfit: 'gold_suit', hat: 'crown', back: 'wings', glasses: 'visor', watch: 'diamond_watch' } },
  { appearance: { body: 'm', skin: 2, hair: 'curly', hairColor: 7, top: 5, bottom: 8 }, equipped: { hat: 'bandana', watch: 'sport_watch' } },
];
const figs: Figure[] = [];
looks.forEach((l, i) => {
  const f = new Figure(l);
  f.root.position.set((i - (looks.length - 1) / 2) * 0.9, 0, 0);
  f.root.rotation.y = Math.PI;
  scene.add(f.root);
  figs.push(f);
});
const camera = new THREE.PerspectiveCamera(32, innerWidth / innerHeight, 0.1, 100);
camera.position.set(0, 1.4, 14);
camera.lookAt(0, 0.95, 0);
let t = 0;
const loop = () => {
  t += 1 / 60;
  for (const f of figs) f.update(1 / 60, 0);
  renderer.render(scene, camera);
  requestAnimationFrame(loop);
};
loop();
const w = window as unknown as Record<string, unknown>;
w.__ready = true;
w.__turn = (a: number) => figs.forEach((f) => (f.root.rotation.y = Math.PI + a));
w.__close = () => {
  camera.position.set(-4.4, 1.6, 3.2);
  camera.lookAt(-4.4, 1.3, 0);
  figs.forEach((f) => (f.root.rotation.y = Math.PI));
};
/** 음료 들기 확인용 */
w.__drink = async () => {
  const { drinkProp } = await import('../scene/drinkProp.ts');
  const ids = ['beer', 'highball', 'mojito', 'martini', 'champagne'];
  figs.forEach((f, i) => f.setHeld(drinkProp(ids[i % ids.length])));
};
w.__sip = () => figs.forEach((f) => f.sip());
void t;
