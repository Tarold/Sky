/**
 * Zero-dependency glTF 2.0 binary (.glb) generator for Horizon Sky's modular world prop assets.
 * Run: node scripts/generate-sample-world-glbs.mjs
 * Outputs 10 stylized low-poly binary .glb files into client/public/world/models/.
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
      addQuad(p00, p01, p11, p10);

      if (capTop && r1 > 0.001) {
        addTri([cx, y1, cz], p01, p11);
      }
      if (capBottom && r0 > 0.001) {
        addTri([cx, y0, cz], p10, p00);
      }
    }
  }

  /** Horizontal cylinder/cone extending along +Z from z0 to z1 at (cx, cy) */
  function addHorizontalCylinderZ(cx, cy, z0, z1, r0, r1, sides, capEnds = true) {
    for (let i = 0; i < sides; i++) {
      const a0 = (i / sides) * Math.PI * 2;
      const a1 = ((i + 1) / sides) * Math.PI * 2;
      const p00 = [cx + Math.cos(a0) * r0, cy + Math.sin(a0) * r0, z0];
      const p10 = [cx + Math.cos(a1) * r0, cy + Math.sin(a1) * r0, z0];
      const p11 = [cx + Math.cos(a1) * r1, cy + Math.sin(a1) * r1, z1];
      const p01 = [cx + Math.cos(a0) * r1, cy + Math.sin(a0) * r1, z1];
      addQuad(p00, p10, p11, p01);

      if (capEnds && r0 > 0.001) {
        addTri([cx, cy, z0], p10, p00);
      }
      if (capEnds && r1 > 0.001) {
        addTri([cx, cy, z1], p01, p11);
      }
    }
  }

  /** Horizontal frustum/cone extending toward +Z from z0 to z1 at height cy */
  function addHorizontalConeZ(cy, z0, z1, r0, r1, sides) {
    addHorizontalCylinderZ(0, cy, z0, z1, r0, r1, sides, false);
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
      addQuad([x0, y0, z1], [x0, y0, z0], [x1, y1, z0], [x1, y1, z1]);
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
    addHorizontalCylinderZ,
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
      componentType: 5126,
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
      componentType: 5125,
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
      ...(part.emissive ? { emissiveFactor: part.emissive } : {}),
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
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(totalLen, 8);

  const jsonChunkHdr = Buffer.alloc(8);
  jsonChunkHdr.writeUInt32LE(jsonBuf.length, 0);
  jsonChunkHdr.writeUInt32LE(0x4e4f534a, 4);

  const binChunkHdr = Buffer.alloc(8);
  binChunkHdr.writeUInt32LE(binBuffer.length, 0);
  binChunkHdr.writeUInt32LE(0x004e4942, 4);

  return Buffer.concat([header, jsonChunkHdr, jsonBuf, binChunkHdr, binBuffer]);
}

function generateAirportTerminal() {
  const walls = createMeshBuilder();
  walls.addBox(0, 3.8, 0, 34, 7.6, 15);
  walls.addBox(0, 1.8, 9.2, 16, 3.6, 3.5);

  const glass = createMeshBuilder();
  glass.addBox(0, 4.4, 7.65, 29, 3.6, 0.4);
  glass.addBox(0, 4.4, -7.65, 29, 3.6, 0.4);
  glass.addBox(17.1, 4.4, 0, 0.4, 3.6, 10);
  glass.addBox(-17.1, 4.4, 0, 0.4, 3.6, 10);

  const roof = createMeshBuilder();
  roof.addBox(0, 8.2, 0.8, 37, 1.2, 19);
  roof.addBox(0, 4.0, 9.6, 19, 0.7, 5.2);

  const accent = createMeshBuilder();
  accent.addBox(0, 9.0, 1.0, 14, 0.9, 10);

  const col = createMeshBuilder();
  col.addBox(0, 4.6, 0.8, 36, 9.2, 18.5);

  return buildGlb([
    { name: 'Terminal_Walls', builder: walls, color: [0.89, 0.91, 0.94, 1], roughness: 0.88 },
    { name: 'Terminal_Glass', builder: glass, color: [0.22, 0.74, 0.97, 1], roughness: 0.25, metallic: 0.35, emissive: [0.05, 0.2, 0.32] },
    { name: 'Terminal_Roof', builder: roof, color: [0.02, 0.52, 0.78, 1], roughness: 0.74, metallic: 0.1 },
    { name: 'Terminal_Accent', builder: accent, color: [0.97, 0.45, 0.09, 1], roughness: 0.75 },
    { name: 'Terminal_collider', builder: col, color: [0.2, 1.0, 0.2, 0.5], roughness: 1.0 },
  ]);
}

function generateControlTower() {
  const shaft = createMeshBuilder();
  shaft.addBox(0, 13, 0, 11, 26, 11);
  shaft.addFrustum(33, 36, 0.35, 0.25, 5);

  const cab = createMeshBuilder();
  cab.addFrustum(25.5, 31.5, 6.2, 8.5, 8);

  const roof = createMeshBuilder();
  roof.addFrustum(31.5, 33.1, 8.8, 9.6, 8);

  const beacon = createMeshBuilder();
  beacon.addFrustum(36, 37.8, 1.1, 0.1, 8);

  const col = createMeshBuilder();
  col.addBox(0, 16.5, 0, 12, 33, 12);

  return buildGlb([
    { name: 'Tower_Shaft', builder: shaft, color: [0.88, 0.9, 0.94, 1], roughness: 0.88 },
    { name: 'Tower_Cab', builder: cab, color: [0.22, 0.74, 0.97, 1], roughness: 0.28, metallic: 0.3, emissive: [0.06, 0.22, 0.34] },
    { name: 'Tower_Roof', builder: roof, color: [0.02, 0.52, 0.78, 1], roughness: 0.75, metallic: 0.12 },
    { name: 'Tower_Beacon', builder: beacon, color: [0.98, 0.45, 0.09, 1], roughness: 0.45, emissive: [0.65, 0.2, 0.02] },
    { name: 'Tower_collider', builder: col, color: [0.2, 1.0, 0.2, 0.5], roughness: 1.0 },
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

function generateFuelDepot() {
  const pad = createMeshBuilder();
  pad.addBox(0, 0.35, 0, 16, 0.7, 12);
  pad.addBox(-4.8, 1.5, 0, 3.2, 1.6, 7);
  pad.addBox(0.8, 1.5, 0, 3.2, 1.6, 7);

  const tanks = createMeshBuilder();
  tanks.addHorizontalCylinderZ(-4.8, 3.6, -4.4, 4.4, 2.0, 2.0, 10);
  tanks.addHorizontalCylinderZ(0.8, 3.6, -4.4, 4.4, 2.0, 2.0, 10);

  const stripes = createMeshBuilder();
  stripes.addHorizontalCylinderZ(-4.8, 3.6, -1.2, 1.2, 2.08, 2.08, 10, false);
  stripes.addHorizontalCylinderZ(0.8, 3.6, -1.2, 1.2, 2.08, 2.08, 10, false);

  const shed = createMeshBuilder();
  shed.addBox(5.6, 2.2, 0, 3.2, 3.4, 5.2);

  const col = createMeshBuilder();
  col.addBox(0, 2.8, 0, 16, 5.6, 12);

  return buildGlb([
    { name: 'Fuel_Pad', builder: pad, color: [0.42, 0.45, 0.49, 1], roughness: 0.92 },
    { name: 'Fuel_Tanks', builder: tanks, color: [0.95, 0.96, 0.98, 1], roughness: 0.65, metallic: 0.18 },
    { name: 'Fuel_Stripes', builder: stripes, color: [0.96, 0.62, 0.05, 1], roughness: 0.72 },
    { name: 'Fuel_Shed', builder: shed, color: [0.16, 0.29, 0.42, 1], roughness: 0.85 },
    { name: 'Fuel_collider', builder: col, color: [0.2, 1.0, 0.2, 0.5], roughness: 1.0 },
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

function generateLighthouse() {
  const whiteSegs = createMeshBuilder();
  const redSegs = createMeshBuilder();
  for (let i = 0; i < 4; i++) {
    const rBot = 6.2 - i * 0.85;
    const rTop = rBot - 0.85;
    const y0 = i * 9;
    const y1 = y0 + 9;
    if (i % 2 === 0) whiteSegs.addFrustum(y0, y1, rBot, rTop, 10);
    else redSegs.addFrustum(y0, y1, rBot, rTop, 10);
  }
  redSegs.addFrustum(40.4, 44.6, 3.8, 0.0, 10);

  const lamp = createMeshBuilder();
  lamp.addFrustum(36.0, 40.4, 2.8, 2.8, 10);

  const col = createMeshBuilder();
  col.addFrustum(0, 44.0, 6.2, 3.2, 8);

  return buildGlb([
    { name: 'Lighthouse_White', builder: whiteSegs, color: [0.97, 0.98, 0.99, 1], roughness: 0.84 },
    { name: 'Lighthouse_Red', builder: redSegs, color: [0.86, 0.15, 0.15, 1], roughness: 0.8 },
    { name: 'Lighthouse_Lamp', builder: lamp, color: [0.99, 0.94, 0.54, 1], roughness: 0.35, emissive: [0.85, 0.78, 0.3] },
    { name: 'Lighthouse_collider', builder: col, color: [0.2, 1.0, 0.2, 0.5], roughness: 1.0 },
  ]);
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

function generateRadarDish() {
  const base = createMeshBuilder();
  base.addBox(0, 1.0, 0, 6.4, 2.0, 6.4);
  base.addFrustum(2.0, 12.0, 2.2, 1.1, 8);

  const dish = createMeshBuilder();
  dish.addHorizontalCylinderZ(0, 14.2, -0.8, 2.0, 4.8, 1.2, 10);

  const hub = createMeshBuilder();
  hub.addHorizontalCylinderZ(0, 14.2, 2.0, 3.6, 0.35, 0.15, 6);

  const col = createMeshBuilder();
  col.addBox(0, 8.5, 0, 7.0, 17.0, 7.0);

  return buildGlb([
    { name: 'Radar_Tower', builder: base, color: [0.34, 0.41, 0.49, 1], roughness: 0.82, metallic: 0.2 },
    { name: 'Radar_Dish', builder: dish, color: [0.95, 0.97, 0.99, 1], roughness: 0.65, metallic: 0.12 },
    { name: 'Radar_Feed', builder: hub, color: [0.96, 0.42, 0.1, 1], roughness: 0.7 },
    { name: 'Radar_collider', builder: col, color: [0.2, 1.0, 0.2, 0.5], roughness: 1.0 },
  ]);
}

function generateRacePylon() {
  const base = createMeshBuilder();
  base.addFrustum(0, 1.8, 3.6, 2.8, 8);

  const red = createMeshBuilder();
  red.addFrustum(1.8, 7.5, 2.4, 1.9, 8);
  red.addFrustum(13.5, 19.5, 1.4, 0.85, 8);

  const white = createMeshBuilder();
  white.addFrustum(7.5, 13.5, 1.9, 1.4, 8);
  white.addFrustum(19.5, 25.0, 0.85, 0.0, 8);

  const col = createMeshBuilder();
  col.addFrustum(0, 24.5, 2.8, 0.7, 6);

  return buildGlb([
    { name: 'RacePylon_Base', builder: base, color: [0.18, 0.22, 0.28, 1], roughness: 0.9 },
    { name: 'RacePylon_Red', builder: red, color: [0.94, 0.24, 0.24, 1], roughness: 0.75 },
    { name: 'RacePylon_White', builder: white, color: [0.97, 0.98, 0.99, 1], roughness: 0.78 },
    { name: 'RacePylon_collider', builder: col, color: [0.2, 1.0, 0.2, 0.5], roughness: 1.0 },
  ]);
}

function generateDockPier() {
  const deck = createMeshBuilder();
  deck.addBox(0, 1.8, 0, 6.2, 0.45, 24);

  const pilings = createMeshBuilder();
  for (const x of [-2.6, 2.6]) {
    for (const z of [-10, -4, 2, 8, 11]) {
      pilings.addFrustum(-2.0, 2.5, 0.35, 0.32, 6, x, z);
    }
  }

  const cleats = createMeshBuilder();
  cleats.addBox(0, 2.5, 11.4, 5.4, 0.9, 0.6);

  const col = createMeshBuilder();
  col.addBox(0, 1.2, 0, 6.4, 2.6, 24.2);

  return buildGlb([
    { name: 'Pier_Deck', builder: deck, color: [0.58, 0.41, 0.26, 1], roughness: 0.92 },
    { name: 'Pier_Pilings', builder: pilings, color: [0.36, 0.25, 0.16, 1], roughness: 0.94 },
    { name: 'Pier_Bollard', builder: cleats, color: [0.95, 0.55, 0.12, 1], roughness: 0.8 },
    { name: 'Pier_collider', builder: col, color: [0.2, 1.0, 0.2, 0.5], roughness: 1.0 },
  ]);
}

fs.mkdirSync(OUT_DIR, { recursive: true });
const assets = [
  ['airport-terminal.glb', generateAirportTerminal()],
  ['control-tower.glb', generateControlTower()],
  ['hangar-arch.glb', generateHangarArch()],
  ['fuel-depot.glb', generateFuelDepot()],
  ['windsock.glb', generateWindsock()],
  ['lighthouse.glb', generateLighthouse()],
  ['beacon-pylon.glb', generateBeaconPylon()],
  ['radar-dish.glb', generateRadarDish()],
  ['race-pylon.glb', generateRacePylon()],
  ['dock-pier.glb', generateDockPier()],
];
for (const [filename, buf] of assets) {
  const target = path.join(OUT_DIR, filename);
  fs.writeFileSync(target, buf);
  console.log(`Generated ${path.relative(process.cwd(), target)} (${buf.length} bytes)`);
}
