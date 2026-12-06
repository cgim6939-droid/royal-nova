// 모서리가 칼같이 선 상자는 장난감처럼 보인다. 실제 가구·벽처럼 모서리를 살짝 굴린 상자를 쓴다.
// 같은 치수는 한 번만 만든다.

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

const cache = new Map<string, THREE.BufferGeometry>();

/** THREE.BoxGeometry 대신 쓰는 둥근 모서리 상자. 아주 얇은 판은 그냥 상자로 둔다 */
export function softBox(w = 1, h = 1, d = 1): THREE.BufferGeometry {
  const key = `${w}|${h}|${d}`;
  let g = cache.get(key);
  if (g) return g;
  const min = Math.min(w, h, d);
  if (min < 0.012) g = new THREE.BoxGeometry(w, h, d);
  else g = new RoundedBoxGeometry(w, h, d, min < 0.06 ? 1 : 2, Math.min(0.045, min * 0.18));
  cache.set(key, g);
  return g;
}
