// 블렌더로 만든 차 glb(예전 CAR 게임 public/models)를 카지노용으로 가볍게: 몸체·바퀴 폴리곤 줄이기 + meshopt 압축.
// 사용: 빈 임시 폴더에서 npm i @gltf-transform/core@4 @gltf-transform/functions@4 @gltf-transform/extensions@4 meshoptimizer
//       node shrink.mjs <원본.glb> <client/public/cars/이름.glb> [몸체 목표 삼각형=14000] [바퀴 비율=0.3]
// 결과 파일 이름은 브랜드 없이 일반 이름으로 (hatch, offroad, pickup, wedge, gt_coupe, legend_v8, v10, concept).
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { weld, simplify, dedup, prune, quantize, reorder } from '@gltf-transform/functions';
import { MeshoptSimplifier, MeshoptEncoder } from 'meshoptimizer';
const [, , src, dst, bodyTarget = '14000', wheelRatio = '0.3'] = process.argv;
await MeshoptSimplifier.ready; await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(src);
const tris = (m) => m.listPrimitives().reduce((t, p) => t + (p.getIndices()?.getCount() ?? 0) / 3, 0);
await doc.transform(weld(), dedup());
for (const mesh of doc.getRoot().listMeshes()) {
  const before = tris(mesh);
  const isBody = /^Body/.test(mesh.getName());
  const ratio = isBody ? Math.min(1, Number(bodyTarget) / before) : Number(wheelRatio);
  if (ratio >= 0.98) continue;
  // 메시 하나만 줄이기: 임시 문서 없이 simplify 를 그 메시 프리미티브에만 적용
  const { simplifyPrimitive } = await import('@gltf-transform/functions');
  for (const p of mesh.listPrimitives()) simplifyPrimitive(p, { simplifier: MeshoptSimplifier, ratio, error: isBody ? 0.0015 : 0.004 });
  console.log(mesh.getName(), before, '→', tris(mesh));
}
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
await doc.transform(prune(), reorder({ encoder: MeshoptEncoder }), quantize());
await io.write(dst, doc);
