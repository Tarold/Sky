import * as THREE from 'three';

const SKY_VERT = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKY_FRAG = /* glsl */ `
  uniform vec3 uSunDir;
  uniform vec3 uZenithColor;
  uniform vec3 uMidColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uSunColor;

  varying vec3 vDir;

  void main() {
    vec3 dir = normalize(vDir);
    float h = clamp(dir.y, 0.0, 1.0);

    vec3 col = mix(uHorizonColor, uMidColor, smoothstep(0.0, 0.28, h));
    col = mix(col, uZenithColor, smoothstep(0.22, 0.85, h));

    // Subtle below-horizon blend matching ocean mist
    if (dir.y < 0.0) {
      col = mix(uHorizonColor, vec3(0.45, 0.72, 0.88), clamp(-dir.y * 4.0, 0.0, 1.0));
    }

    // Stylized sun glow & crisp disc
    float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
    col += uSunColor * pow(sunDot, 12.0) * 0.26;
    float sunDisc = smoothstep(0.9965, 0.9985, sunDot);
    col = mix(col, vec3(1.0, 0.98, 0.90), sunDisc);

    gl_FragColor = vec4(col, 1.0);
  }
`;

function seededRandom(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export class SkyAndClouds {
  public readonly skyMesh: THREE.Mesh;
  public readonly cloudGroup: THREE.Group;
  private readonly cloudMaterial: THREE.MeshToonMaterial;
  private readonly clouds: { mesh: THREE.Group; baseX: number; baseZ: number; speed: number }[] = [];

  constructor(sunDir: THREE.Vector3) {
    const skyGeom = new THREE.SphereGeometry(9000, 32, 20);
    const skyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uSunDir: { value: sunDir.clone().normalize() },
        uZenithColor: { value: new THREE.Color('#1d6fd6') },
        uMidColor: { value: new THREE.Color('#5fb2f0') },
        uHorizonColor: { value: new THREE.Color('#c9ecff') },
        uSunColor: { value: new THREE.Color('#ffe5a8') },
      },
    });

    this.skyMesh = new THREE.Mesh(skyGeom, skyMat);
    this.skyMesh.frustumCulled = false;

    this.cloudGroup = new THREE.Group();
    this.cloudMaterial = new THREE.MeshToonMaterial({
      color: '#f8fcff',
      emissive: '#cce4f5',
      emissiveIntensity: 0.25,
    });

    const rng = seededRandom(777);
    const puffGeom = new THREE.IcosahedronGeometry(1, 1);

    for (let i = 0; i < 48; i++) {
      const cluster = new THREE.Group();
      const puffCount = 3 + Math.floor(rng() * 4);
      for (let p = 0; p < puffCount; p++) {
        const puff = new THREE.Mesh(puffGeom, this.cloudMaterial);
        const sx = 24 + rng() * 34;
        const sy = 10 + rng() * 14;
        const sz = 20 + rng() * 28;
        puff.scale.set(sx, sy, sz);
        puff.position.set(
          (p - puffCount / 2) * (18 + rng() * 14),
          (rng() - 0.3) * 12,
          (rng() - 0.5) * 26
        );
        cluster.add(puff);
      }
      const x = (rng() - 0.5) * 6500;
      const y = 260 + rng() * 380;
      const z = (rng() - 0.5) * 6500;
      cluster.position.set(x, y, z);
      this.cloudGroup.add(cluster);
      this.clouds.push({
        mesh: cluster,
        baseX: x,
        baseZ: z,
        speed: 3 + rng() * 4.5,
      });
    }
  }

  public update(cameraLocalPos: THREE.Vector3, dt: number): void {
    this.skyMesh.position.copy(cameraLocalPos);
    for (const c of this.clouds) {
      c.mesh.position.x += c.speed * dt;
      // Wrap clouds gently inside a box around the camera
      const dx = c.mesh.position.x - cameraLocalPos.x;
      if (dx > 3400) c.mesh.position.x -= 6800;
      if (dx < -3400) c.mesh.position.x += 6800;
      const dz = c.mesh.position.z - cameraLocalPos.z;
      if (dz > 3400) c.mesh.position.z -= 6800;
      if (dz < -3400) c.mesh.position.z += 6800;
    }
  }

  public dispose(): void {
    this.skyMesh.geometry.dispose();
    (this.skyMesh.material as THREE.Material).dispose();
    this.cloudMaterial.dispose();
    this.cloudGroup.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
      }
    });
  }
}
