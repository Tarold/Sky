/**
 * Zero-dependency glTF 2.0 binary (.glb) generator for starter world prop assets.
 * Run: node scripts/generate-sample-world-glbs.mjs
 * Outputs:
 *   - client/public/world/models/beacon-pylon.glb  (includes Pylon_collider)
 *   - client/public/world/models/hangar-arch.glb   (includes Hangar_collider)
 *   - client/public/world/models/windsock.glb      (visual-only)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.resolve(__dirname, '../client/public/world/models');

function cross(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function sub(a, b) {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function normalize(v) {
  const len = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / len, v[1] / len, v[2] / len];
}

function createMeshBuilder() {
  const positions = [];
  const normals = [];
  const indices = [];

  function addTri(a, b, c) {
    const n = normalize(cross(sub(b, a), sub(c, a)));
    const base = positions.length / 3;
    positions.push(...a, ...b, ...c);
    normals.push(...n, ...n, ...n);
    indices.push(base, base + 1, base + 2);
  }

  function addQuad(a, b, c, d) {
    addTri(a, b, c);
    addTri(a, c, d);
  }

  function addBox(cx, cy, cz, w, h, d) {
    const x0 = cx - w / 2;
    const x1 = cx + w / 2;
    const y0 = cy - h / 2;
    const y1 = cy + h / 2;
    const z0 = cz - d / 2;
    const z1 = cz + d / 2;
    // +Z front
    addQuad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]);
    // -Z back
    addQuad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]);
    // +X right
    addQuad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]);
    // -X left
    addQuad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]);
    // +Y top
    addQuad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]);
    // -Y bottom
    addQuad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]);
  }

  /** Upright frustum/cylinder along +Y from y0 to y1 */
  function addFrustum(y0, y1, r0, r1, sides, cx = 0, cz = 0, capBottom = true, capTop = true) {
    for (let i = 0; i < sides; i++) {
      const a0 = (i / sides) * Math.PI * 2;
      const a1 = ((i + 1) / sides) * Math.PI * 2;
      const c0 = Math.cos(a0);
      const s0 = Math.sin(a0);
      const c1 = Math.cos(a1);
      const s1 = Math.sin(a1);

      const p00 = [cx + c0 * r0, y0, cz + s0 * r0];
      const p10 = [cx + c1 * r0, y0, cz + s1 * r0];
      const p11 = [cx + c1 * r1, y1, cz + s1 * r1];
      const p01 = [cx + c0 * r1, y1, cz + s0 * r1];
      // CCW outward winding
      addQuad(p00, p01, p11, p10);

      if (capTop && r1 > 0.001) {
        addTri([cx, y1, cz], p01, p11);
      }
      if (capBottom && r0 > 0.001) {
        addTri([cx, y0, cz], p10, p00);
      }
    }
  }

  /** Horizontal frustum/cone extending toward +Z from z0 to z1 at height cy */
  function addHorizontalConeZ(cy, z0, z1, r0, r1, sides) {
    for (let i = 0; i < sides; i++) {
      const a0 = (i / sides) * Math.PI * 2;
      const a1 = ((i + 1) / sides) * Math.PI * 2;
      const p00 = [Math.cos(a0) * r0, cy + Math.sin(a0) * r0, z0];
      const p10 = [Math.cos(a1) * r0, cy + Math.sin(a1) * r0, z0];
      const p11 = [Math.cos(a1) * r1, cy + Math.sin(a1) * r1, z1];
      const p01 = [Math.cos(a0) * r1, cy + Math.sin(a0) * r1, z1];
      addQuad(p00, p10, p11, p01);
    }
  }

  /** Arch roof extrusion along Z (centered at x=0, z=0) */
  function addHalfCylinderRoof(yBase, radius, length, segs) {
    const z0 = -length / 2;
    const z1 = length / 2;
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI;
      const a1 = ((i + 1) / segs) * Math.PI;
      const x0 = Math.cos(a0) * radius;
      const y0 = yBase + Math.sin(a0) * radius;
      const x1 = Math.cos(a1) * radius;
      const y1 = yBase + Math.sin(a1) * radius;
      // Outer shell (CCW outward)
      addQuad([x0, y0, z1], [x0, y0, z0], [x1, y1, z0], [x1, y1, z1]);
      // Front & back gable caps
      addTri([0, yBase, z1], [x0, y0, z1], [x1, y1, z1]);
      addTri([0, yBase, z0], [x1, y1, z0], [x0, y0, z0]);
    }
  }

  return {
    positions,
    normals,
    indices,
    addBox,
    addFrustum,
    addHorizontalConeZ,
    addHalfCylinderRoof,
  };
}

function align4(buf) {
  const rem = buf.length % 4;
  if (rem === 0) return buf;
  return Buffer.concat([buf, Buffer.alloc(4 - rem, 0)]);
}

function buildGlb(parts) {
  // parts: [{ name, builder, color: [r,g,b,a], roughness, metallic }]
  const binChunks = [];
  let binOffset = 0;

  const bufferViews = [];
  const accessors = [];
  const materials = [];
  const meshes = [];
  const nodes = [];

  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    const b = part.builder;

    const posArr = new Float32Array(b.positions);
    const normArr = new Float32Array(b.normals);
    const idxArr = new Uint32Array(b.indices);

    const minPos = [Infinity, Infinity, Infinity];
    const maxPos = [-Infinity, -Infinity, -Infinity];
    for (let v = 0; v < posArr.length; v += 3) {
      if (posArr[v] < minPos[0]) minPos[0] = posArr[v];
      if (posArr[v + 1] < minPos[1]) minPos[1] = posArr[v + 1];
      if (posArr[v + 2] < minPos[2]) minPos[2] = posArr[v + 2];
      if (posArr[v] > maxPos[0]) maxPos[0] = posArr[v];
      if (posArr[v + 1] > maxPos[1]) maxPos[1] = posArr[v + 1];
      if (posArr[v + 2] > maxPos[2]) maxPos[2] = posArr[v + 2];
    }

    const posBuf = align4(Buffer.from(posArr.buffer, posArr.byteOffset, posArr.byteLength));
    const posViewIdx = bufferViews.length;
    bufferViews.push({ buffer: 0, byteOffset: binOffset, byteLength: posArr.byteLength, target: 34962 });
    binChunks.push(posBuf);
    binOffset += posBuf.length;

    const normBuf = align4(Buffer.from(normArr.buffer, normArr.byteOffset, normArr.byteLength));
    const normViewIdx = bufferViews.length;
    bufferViews.push({ buffer: 0, byteOffset: binOffset, byteLength: normArr.byteLength, target: 34962 });
    binChunks.push(normBuf);
    binOffset += normBuf.length;

    const idxBuf = align4(Buffer.from(idxArr.buffer, idxArr.byteOffset, idxArr.byteLength));
    const idxViewIdx = bufferViews.length;
    bufferViews.push({ buffer: 0, byteOffset: binOffset, byteLength: idxArr.byteLength, target: 34963 });
    binChunks.push(idxBuf);
    binOffset += idxBuf.length;

    const posAccIdx = accessors.length;
    accessors.push({
      bufferView: posViewIdx,
      componentType: 5126, // FLOAT
      count: posArr.length / 3,
      type: 'VEC3',
      min: minPos,
      max: maxPos,
    });

    const normAccIdx = accessors.length;
    accessors.push({
      bufferView: normViewIdx,
      componentType: 5126,
      count: normArr.length / 3,
      type: 'VEC3',
    });

    const idxAccIdx = accessors.length;
    accessors.push({
      bufferView: idxViewIdx,
      componentType: 5125, // UNSIGNED_INT
      count: idxArr.length,
      type: 'SCALAR',
    });

    const matIdx = materials.length;
    materials.push({
      name: `${part.name}_Mat`,
      pbrMetallicRoughness: {
        baseColorFactor: part.color,
        metallicFactor: part.metallic ?? 0.05,
        roughnessFactor: part.roughness ?? 0.85,
      },
    });

    const meshIdx = meshes.length;
    meshes.push({
      name: part.name,
      primitives: [
        {
          attributes: { POSITION: posAccIdx, NORMAL: normAccIdx },
          indices: idxAccIdx,
          material: matIdx,
        },
      ],
    });

    nodes.push({
      name: part.name,
      mesh: meshIdx,
    });
  }

  const binBuffer = Buffer.concat(binChunks);
  const gltf = {
    asset: { version: '2.0', generator: 'Horizon Sky sample world GLB generator' },
    scene: 0,
    scenes: [{ name: 'Scene', nodes: nodes.map((_, i) => i) }],
    nodes,
    meshes,
    materials,
    accessors,
    bufferViews,
    buffers: [{ byteLength: binBuffer.length }],
  };

  let jsonBuf = Buffer.from(JSON.stringify(gltf), 'utf8');
  const jsonPad = (4 - (jsonBuf.length % 4)) % 4;
  if (jsonPad > 0) {
    jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc(jsonPad, 0x20)]);
  }

  const totalLen = 12 + 8 + jsonBuf.length + 8 + binBuffer.length;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0); // 'glTF'
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(totalLen, 8);

  const jsonChunkHdr = Buffer.alloc(8);
  jsonChunkHdr.writeUInt32LE(jsonBuf.length, 0);
  jsonChunkHdr.writeUInt32LE(0x4e4f534a, 4); // 'JSON'

  const binChunkHdr = Buffer.alloc(8);
  binChunkHdr.writeUInt32LE(binBuffer.length, 0);
  binChunkHdr.writeUInt32LE(0x004e4942, 4); // 'BIN\0'

  return Buffer.concat([header, jsonChunkHdr, jsonBuf, binChunkHdr, binBuffer]);
}

function generateBeaconPylon() {
  const base = createMeshBuilder();
  base.addBox(0, 1.0, 0, 5.2, 2.0, 5.2);

  const body = createMeshBuilder();
  body.addFrustum(2.0, 16.0, 2.1, 0.85, 6);

  const stripe = createMeshBuilder();
  stripe.addFrustum(7.2, 10.6, 1.68, 1.38, 6);

  const cap = createMeshBuilder();
  cap.addFrustum(16.0, 18.0, 1.05, 0.0, 8);

  const col = createMeshBuilder();
  col.addBox(0, 9.0, 0, 4.8, 18.0, 4.8);

  return buildGlb([
    { name: 'Pylon_Base', builder: base, color: [0.25, 0.29, 0.34, 1], roughness: 0.9 },
    { name: 'Pylon_Body', builder: body, color: [0.95, 0.96, 0.98, 1], roughness: 0.82 },
    { name: 'Pylon_Stripe', builder: stripe, color: [0.98, 0.42, 0.08, 1], roughness: 0.78 },
    { name: 'Pylon_Cap', builder: cap, color: [1.0, 0.82, 0.22, 1], roughness: 0.5 },
    { name: 'Pylon_collider', builder: col, color: [0.2, 1.0, 0.2, 0.5], roughness: 1.0 },
  ]);
}

function generateHangarArch() {
  const walls = createMeshBuilder();
  walls.addBox(0, 4.5, 0, 26, 9, 22);

  const roof = createMeshBuilder();
  roof.addHalfCylinderRoof(9, 13.4, 22.8, 10);

  const trim = createMeshBuilder();
  trim.addBox(0, 4.0, 11.1, 18, 7.6, 0.5);

  const col = createMeshBuilder();
  col.addBox(0, 10.5, 0, 26.8, 21.0, 22.8);

  return buildGlb([
    { name: 'Hangar_Walls', builder: walls, color: [0.88, 0.9, 0.93, 1], roughness: 0.88 },
    { name: 'Hangar_Roof', builder: roof, color: [0.07, 0.46, 0.74, 1], roughness: 0.72, metallic: 0.12 },
    { name: 'Hangar_Trim', builder: trim, color: [0.16, 0.21, 0.28, 1], roughness: 0.85 },
    { name: 'Hangar_collider', builder: col, color: [0.2, 1.0, 0.2, 0.5], roughness: 1.0 },
  ]);
}

function generateWindsock() {
  const pole = createMeshBuilder();
  pole.addFrustum(0, 6.5, 0.18, 0.12, 6);

  const sock = createMeshBuilder();
  sock.addHorizontalConeZ(6.2, 0.25, 3.2, 0.58, 0.26, 8);

  return buildGlb([
    { name: 'Windsock_Pole', builder: pole, color: [0.92, 0.94, 0.96, 1], roughness: 0.75, metallic: 0.15 },
    { name: 'Windsock_Cone', builder: sock, color: [0.98, 0.36, 0.08, 1], roughness: 0.88 },
  ]);
}

fs.mkdirSync(OUT_DIR, { recursive: true });
const assets = [
  ['beacon-pylon.glb', generateBeaconPylon()],
  ['hangar-arch.glb', generateHangarArch()],
  ['windsock.glb', generateWindsock()],
];
for (const [filename, buf] of assets) {
  const target = path.join(OUT_DIR, filename);
  fs.writeFileSync(target, buf);
  console.log(`Generated ${path.relative(process.cwd(), target)} (${buf.length} bytes)`);
}
