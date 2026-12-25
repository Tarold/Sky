import * as THREE from 'three';
import { HANGAR_SLOTS, ZANBANI_CONFIG, type Quat, type Vec3 } from '@sky/shared';

interface ApproachLightRef {
  mat: THREE.MeshStandardMaterial;
  phase: number;
}

/**
 * Simplified low-poly flying mothership inspired by "The Zanbani" (Bounen no Xamdou).
 * Local frame matches physics: forward = -Z (nose at z = -72), rear open hangar = +Z (z = +16..+62),
 * right = +X, up = +Y.
 */
export class MothershipMesh {
  public readonly root = new THREE.Group();

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly turbineRotors: THREE.Group[] = [];
  private readonly approachLights: ApproachLightRef[] = [];
  private strobeMatRed!: THREE.MeshStandardMaterial;
  private strobeMatGreen!: THREE.MeshStandardMaterial;
  private strobeMatWhite!: THREE.MeshStandardMaterial;
  private animTime = 0;

  constructor() {
    this.build();
  }

  private trackGeo<T extends THREE.BufferGeometry>(geo: T): T {
    this.geometries.push(geo);
    return geo;
  }

  private trackMat<T extends THREE.Material>(mat: T): T {
    this.materials.push(mat);
    return mat;
  }

  private makeMesh(
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    castShadow = true,
    receiveShadow = true
  ): THREE.Mesh {
    const mesh = new THREE.Mesh(this.trackGeo(geo), mat);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    return mesh;
  }

  private build(): void {
    const crimson = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#b83a32',
        roughness: 0.62,
        metalness: 0.14,
        flatShading: true,
      })
    );
    const crimsonDark = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#7a231e',
        roughness: 0.68,
        metalness: 0.18,
        flatShading: true,
      })
    );
    const cream = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#e3dac6',
        roughness: 0.65,
        metalness: 0.08,
        flatShading: true,
      })
    );
    const bridgeGold = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#d6a34a',
        emissive: '#784c12',
        emissiveIntensity: 0.45,
        roughness: 0.35,
        metalness: 0.25,
        flatShading: true,
      })
    );
    const gunmetal = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#2b333d',
        roughness: 0.52,
        metalness: 0.42,
        flatShading: true,
      })
    );
    const hangarDeckMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#333b45',
        roughness: 0.85,
        metalness: 0.12,
      })
    );
    const hangarWallMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#434b56',
        roughness: 0.8,
        metalness: 0.15,
      })
    );
    const amberPaint = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#f59e0b',
        emissive: '#92400e',
        emissiveIntensity: 0.35,
        roughness: 0.5,
      })
    );
    const ceilingStripMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#fff4d4',
        emissive: '#ffd68a',
        emissiveIntensity: 1.2,
        roughness: 0.2,
      })
    );
    const coreGlowMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#a5f3fc',
        emissive: '#38bdf8',
        emissiveIntensity: 1.15,
        roughness: 0.2,
      })
    );
    const exhaustGlowMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#fcd34d',
        emissive: '#d97706',
        emissiveIntensity: 0.85,
        roughness: 0.35,
      })
    );

    this.strobeMatRed = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#ff4d4d',
        emissive: '#ef4444',
        emissiveIntensity: 1.4,
      })
    );
    this.strobeMatGreen = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#4ade80',
        emissive: '#22c55e',
        emissiveIntensity: 1.4,
      })
    );
    this.strobeMatWhite = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        emissive: '#f8fafc',
        emissiveIntensity: 1.6,
      })
    );

    // -----------------------------------------------------------------------
    // 1. Forward Nose Prow & Mid-Body (solid exterior, z = -72 .. +18)
    // -----------------------------------------------------------------------
    const noseCone = this.makeMesh(new THREE.ConeGeometry(16.5, 50, 8), crimson);
    noseCone.rotation.x = -Math.PI / 2;
    noseCone.rotation.y = Math.PI / 8;
    noseCone.scale.set(1.02, 1.0, 0.56);
    noseCone.position.set(0, -1.2, -47);
    this.root.add(noseCone);

    // Rounded cream nose tip cap
    const noseTip = this.makeMesh(new THREE.SphereGeometry(4.2, 8, 6), cream);
    noseTip.scale.set(1.15, 0.55, 1.8);
    noseTip.position.set(0, -3.5, -70);
    this.root.add(noseTip);

    // Small forward mast/sensor fin on top of nose
    const noseMast = this.makeMesh(new THREE.BoxGeometry(0.9, 4.2, 3.2), cream);
    noseMast.rotation.x = -0.35;
    noseMast.position.set(0, 3.6, -54);
    this.root.add(noseMast);

    // Forward nose brow / jaw trim
    const noseJaw = this.makeMesh(new THREE.BoxGeometry(10.5, 2.2, 18), cream);
    noseJaw.rotation.x = 0.08;
    noseJaw.position.set(0, -5.2, -55);
    this.root.add(noseJaw);

    // Faceted crimson mid-body (z = -24 .. +18)
    const midBody = this.makeMesh(new THREE.BoxGeometry(31, 14.5, 42), crimson);
    midBody.position.set(0, -0.5, -3);
    this.root.add(midBody);

    // Tapered upper hull shoulder over forward bulkhead
    const upperShoulder = this.makeMesh(new THREE.BoxGeometry(27, 6.2, 36), crimsonDark);
    upperShoulder.position.set(0, 7.6, 0);
    this.root.add(upperShoulder);

    // Rounded side cheek armor flanking mid-body
    for (const side of [-1, 1]) {
      const cheek = this.makeMesh(new THREE.CylinderGeometry(7.2, 8.6, 38, 7), crimson);
      cheek.rotation.x = Math.PI / 2;
      cheek.scale.set(0.68, 1.0, 0.9);
      cheek.position.set(side * 15.8, -1.6, -2);
      this.root.add(cheek);

      // Side scoop intake
      const scoop = this.makeMesh(new THREE.BoxGeometry(4.5, 4.8, 11), crimsonDark);
      scoop.position.set(side * 17.6, 0.8, -13);
      this.root.add(scoop);

      const scoopOpening = this.makeMesh(new THREE.BoxGeometry(3.2, 3.0, 1.2), gunmetal);
      scoopOpening.position.set(side * 17.6, 0.8, -18.5);
      this.root.add(scoopOpening);

      // Small dark nose porthole dots for Zanbani silhouette flavor
      const port = this.makeMesh(new THREE.BoxGeometry(1.4, 1.8, 2.2), gunmetal, false, false);
      port.position.set(side * 6.2, -0.4, -46);
      this.root.add(port);
    }

    // Continuous cream belly keel running beneath nose and mid-hull
    const bellyForward = this.makeMesh(new THREE.BoxGeometry(15, 3.4, 58), cream);
    bellyForward.position.set(0, -8.8, -24);
    this.root.add(bellyForward);

    const bellyAft = this.makeMesh(new THREE.BoxGeometry(22, 2.4, 48), cream);
    bellyAft.position.set(0, -10.2, 30);
    this.root.add(bellyAft);

    // Ventral keel fin underneath
    const ventralFin = this.makeMesh(new THREE.BoxGeometry(1.8, 7.2, 18), cream);
    ventralFin.rotation.x = 0.25;
    ventralFin.position.set(0, -13.2, 22);
    this.root.add(ventralFin);

    // -----------------------------------------------------------------------
    // 2. Sloped Golden Ribbed Bridge Canopy (z = -38 .. -20, y = +5 .. +12)
    // -----------------------------------------------------------------------
    const bridgeGroup = new THREE.Group();
    bridgeGroup.position.set(0, 6.6, -28);

    const bridgeBase = this.makeMesh(new THREE.BoxGeometry(14.6, 4.6, 17), crimsonDark);
    bridgeGroup.add(bridgeBase);

    const bridgeGlass = this.makeMesh(new THREE.BoxGeometry(12.2, 5.2, 14), bridgeGold, false, false);
    bridgeGlass.rotation.x = 0.36;
    bridgeGlass.position.set(0, 1.3, -1.2);
    bridgeGroup.add(bridgeGlass);

    // Dark frame ribs across the golden bridge windows
    for (let i = -2; i <= 2; i++) {
      const rib = this.makeMesh(new THREE.BoxGeometry(0.45, 5.6, 14.6), gunmetal, false, false);
      rib.rotation.x = 0.36;
      rib.position.set(i * 2.5, 1.35, -1.2);
      bridgeGroup.add(rib);
    }
    this.root.add(bridgeGroup);

    // -----------------------------------------------------------------------
    // 3. Four Iconic Dorsal Lift Turbine Pods (two mirrored pairs)
    // -----------------------------------------------------------------------
    const podZPositions = [-6, 16];
    for (const pz of podZPositions) {
      // Cross dorsal beam tying left & right pods to spine
      const spineBeam = this.makeMesh(new THREE.CylinderGeometry(3.2, 3.2, 33, 8), crimson);
      spineBeam.rotation.z = Math.PI / 2;
      spineBeam.position.set(0, 12.2, pz);
      this.root.add(spineBeam);

      // Central knuckle cap on spine
      const knuckle = this.makeMesh(new THREE.BoxGeometry(8.5, 4.6, 7.6), crimsonDark);
      knuckle.position.set(0, 12.2, pz);
      this.root.add(knuckle);

      for (const side of [-1, 1]) {
        const pod = new THREE.Group();
        pod.position.set(side * 17.5, 12.5, pz);
        // Angle slightly outward/downward like Zanbani's hovering nacelles
        pod.rotation.z = side * -0.22;

        // Arm strut joining beam to nacelle
        const arm = this.makeMesh(new THREE.CylinderGeometry(2.6, 3.1, 7.5, 8), gunmetal);
        arm.rotation.z = Math.PI / 2;
        arm.position.set(-side * 3.6, 0, 0);
        pod.add(arm);

        // Dark cylindrical turbine shroud ring
        const shroud = this.makeMesh(new THREE.CylinderGeometry(6.8, 7.6, 5.4, 12), gunmetal);
        pod.add(shroud);

        // Armored cream lower cowling lip
        const cowling = this.makeMesh(new THREE.CylinderGeometry(7.2, 6.2, 2.8, 10), cream);
        cowling.position.set(0, -2.5, 0);
        pod.add(cowling);

        // Crimson upper collar band
        const collar = this.makeMesh(new THREE.CylinderGeometry(5.6, 6.9, 1.4, 10), crimson);
        collar.position.set(0, 3.0, 0);
        pod.add(collar);

        // Inner glowing lift core disc
        const core = this.makeMesh(
          new THREE.CylinderGeometry(4.4, 4.4, 0.8, 10),
          coreGlowMat,
          false,
          false
        );
        core.position.set(0, 1.8, 0);
        pod.add(core);

        // Spinning rotor blades
        const rotor = new THREE.Group();
        rotor.position.set(0, 2.6, 0);
        const hub = this.makeMesh(new THREE.CylinderGeometry(1.4, 1.6, 1.2, 8), cream, false, false);
        rotor.add(hub);
        for (let b = 0; b < 4; b++) {
          const blade = this.makeMesh(new THREE.BoxGeometry(10.6, 0.35, 1.2), gunmetal, false, false);
          blade.rotation.y = (b * Math.PI) / 4;
          rotor.add(blade);
        }
        pod.add(rotor);
        this.turbineRotors.push(rotor);

        this.root.add(pod);
      }
    }

    // -----------------------------------------------------------------------
    // 4. Swept-Back Dorsal Tail Fin & Aft Exhaust Sponsons
    // -----------------------------------------------------------------------
    const finGroup = new THREE.Group();
    finGroup.position.set(0, 16.5, 42);

    const dorsalFin = this.makeMesh(new THREE.BoxGeometry(2.8, 19, 18), crimson);
    dorsalFin.rotation.x = -0.52;
    finGroup.add(dorsalFin);

    const finStripe = this.makeMesh(new THREE.BoxGeometry(3.05, 3.2, 11.5), cream, false, false);
    finStripe.rotation.x = -0.52;
    finStripe.position.set(0, 4.2, 1.5);
    finGroup.add(finStripe);

    const finTipBeacon = this.makeMesh(new THREE.SphereGeometry(0.8, 8, 6), this.strobeMatWhite, false, false);
    finTipBeacon.position.set(0, 9.2, 7.6);
    finGroup.add(finTipBeacon);
    this.root.add(finGroup);

    // Twin rounded aft sponson exhaust pods flanking the open rear hangar
    for (const side of [-1, 1]) {
      const sponson = this.makeMesh(new THREE.CylinderGeometry(6.8, 5.4, 24, 9), crimson);
      sponson.rotation.x = Math.PI / 2;
      sponson.position.set(side * 19.2, -1.5, 46);
      this.root.add(sponson);

      const sponsonCap = this.makeMesh(new THREE.CylinderGeometry(5.6, 5.6, 3.2, 9), crimsonDark);
      sponsonCap.rotation.x = Math.PI / 2;
      sponsonCap.position.set(side * 19.2, -1.5, 58.2);
      this.root.add(sponsonCap);

      const nozzle = this.makeMesh(new THREE.CylinderGeometry(4.0, 4.6, 2.2, 9), exhaustGlowMat, false, false);
      nozzle.rotation.x = Math.PI / 2;
      nozzle.position.set(side * 19.2, -1.5, 59.6);
      this.root.add(nozzle);

      // Wingtip nav strobe on outer sponson flank
      const navMat = side < 0 ? this.strobeMatRed : this.strobeMatGreen;
      const navLight = this.makeMesh(new THREE.SphereGeometry(0.75, 8, 6), navMat, false, false);
      navLight.position.set(side * 25.8, -1.5, 48);
      this.root.add(navLight);
    }

    // -----------------------------------------------------------------------
    // 5. Open Hollow Rear Hangar Bay (z = +16 .. +62, completely open at +Z)
    //    Interior matches physics: x in [-13, +13], y in [-5.5, +5.5]
    // -----------------------------------------------------------------------
    const h = ZANBANI_CONFIG.hangar;
    const bayLen = h.zMax - h.zMin; // 46
    const bayCenterZ = (h.zMin + h.zMax) * 0.5; // 39

    // Floor deck slab (top surface strictly at y = h.deckY = -5.5)
    const deckFloor = this.makeMesh(new THREE.BoxGeometry(36, 4.0, bayLen + 2), hangarDeckMat);
    deckFloor.position.set(0, h.deckY - 2.0, bayCenterZ + 1);
    this.root.add(deckFloor);

    // Flared rear entry ramp lip (z = +62 .. +66.5)
    const rearRamp = this.makeMesh(new THREE.BoxGeometry(27, 1.0, 5.2), crimsonDark);
    rearRamp.rotation.x = 0.22;
    rearRamp.position.set(0, h.deckY - 0.9, h.zMax + 2.2);
    this.root.add(rearRamp);

    // Ceiling roof slab (bottom surface strictly at y = h.deckY + h.heightM = +5.5)
    const roofTop = h.deckY + h.heightM;
    const roofSlab = this.makeMesh(new THREE.BoxGeometry(36, 6.0, bayLen), crimson);
    roofSlab.position.set(0, roofTop + 3.0, bayCenterZ);
    this.root.add(roofSlab);

    // Hangar interior ceiling lining
    const roofInner = this.makeMesh(new THREE.BoxGeometry(26, 0.3, bayLen), hangarWallMat, false, true);
    roofInner.position.set(0, roofTop + 0.05, bayCenterZ);
    this.root.add(roofInner);

    // Left & Right solid hangar side walls (inner faces at x = ±13)
    for (const side of [-1, 1]) {
      const wall = this.makeMesh(new THREE.BoxGeometry(7.0, 12.0, bayLen), crimson);
      wall.position.set(side * 16.5, 0, bayCenterZ);
      this.root.add(wall);

      // Interior wall panel trim
      const innerPanel = this.makeMesh(new THREE.BoxGeometry(0.35, 11.0, bayLen - 0.5), hangarWallMat, false, true);
      innerPanel.position.set(side * 13.02, 0, bayCenterZ);
      this.root.add(innerPanel);

      // Structural dark ribs framing the interior bay walls
      for (let z = h.zMin + 6; z <= h.zMax - 2; z += 9) {
        const rib = this.makeMesh(new THREE.BoxGeometry(0.8, h.heightM - 0.2, 1.2), gunmetal, false, false);
        rib.position.set(side * 12.6, h.deckY + h.heightM * 0.5, z);
        this.root.add(rib);
      }

      // Cream armor stripe framing the rear hangar portal sides
      const portalEdge = this.makeMesh(new THREE.BoxGeometry(2.8, 12.8, 1.4), cream);
      portalEdge.position.set(side * 14.2, 0, h.zMax + 0.2);
      this.root.add(portalEdge);
    }

    // Cream lintel beam above the open rear hangar doorway
    const portalHeader = this.makeMesh(new THREE.BoxGeometry(31, 2.4, 2.2), cream);
    portalHeader.position.set(0, roofTop + 1.1, h.zMax + 0.2);
    this.root.add(portalHeader);

    // Forward hangar bulkhead closing z = +16
    const bulkhead = this.makeMesh(new THREE.BoxGeometry(28, 12.5, 2.0), hangarWallMat);
    bulkhead.position.set(0, 0, h.zMin - 0.8);
    this.root.add(bulkhead);

    // Amber warning stripes on forward bulkhead
    const bulkheadStripe = this.makeMesh(new THREE.BoxGeometry(24, 1.1, 0.25), amberPaint, false, false);
    bulkheadStripe.position.set(0, h.deckY + 2.2, h.zMin + 0.35);
    this.root.add(bulkheadStripe);

    // Hangar deck centerline & inward-pointing guide chevrons
    const centerline = this.makeMesh(new THREE.BoxGeometry(0.6, 0.08, bayLen - 2), amberPaint, false, false);
    centerline.position.set(0, h.deckY + 0.04, bayCenterZ);
    this.root.add(centerline);

    for (let z = 32; z <= 58; z += 8.5) {
      for (const side of [-1, 1]) {
        const chev = this.makeMesh(new THREE.BoxGeometry(0.45, 0.08, 3.6), amberPaint, false, false);
        chev.position.set(side * 1.3, h.deckY + 0.05, z);
        chev.rotation.y = side * 0.65;
        this.root.add(chev);
      }
    }

    // Painted rectangular bay pad outlines matching HANGAR_SLOTS
    for (const slot of HANGAR_SLOTS) {
      const padGroup = new THREE.Group();
      padGroup.position.set(slot.x, h.deckY + 0.05, slot.z);
      const pw = 6.8;
      const pl = 8.4;
      const borderMat = amberPaint;
      const leftBar = this.makeMesh(new THREE.BoxGeometry(0.28, 0.06, pl), borderMat, false, false);
      leftBar.position.set(-pw * 0.5, 0, 0);
      const rightBar = this.makeMesh(new THREE.BoxGeometry(0.28, 0.06, pl), borderMat, false, false);
      rightBar.position.set(pw * 0.5, 0, 0);
      const frontBar = this.makeMesh(new THREE.BoxGeometry(pw, 0.06, 0.28), borderMat, false, false);
      frontBar.position.set(0, 0, -pl * 0.5);
      const backBar = this.makeMesh(new THREE.BoxGeometry(pw, 0.06, 0.28), borderMat, false, false);
      backBar.position.set(0, 0, pl * 0.5);
      padGroup.add(leftBar, rightBar, frontBar, backBar);
      this.root.add(padGroup);
    }

    // Overhead ceiling light strips
    for (let z = 22; z <= 58; z += 9) {
      for (const side of [-1, 1]) {
        const strip = this.makeMesh(new THREE.BoxGeometry(0.7, 0.18, 5.2), ceilingStripMat, false, false);
        strip.position.set(side * 5.8, roofTop - 0.15, z);
        this.root.add(strip);
      }
    }

    // Warm interior hangar point lights (no shadows for performance)
    const lightFore = new THREE.PointLight('#ffd6a0', 22, 48, 1.3);
    lightFore.position.set(0, 3.2, 28);
    this.root.add(lightFore);

    const lightAft = new THREE.PointLight('#ffd6a0', 22, 48, 1.3);
    lightAft.position.set(0, 3.2, 50);
    this.root.add(lightAft);

    // Chasing approach guide lights along both rear hangar edges (z = +44 .. +64)
    const lightGeo = this.trackGeo(new THREE.SphereGeometry(0.55, 8, 6));
    const guideZValues = [64, 60, 56, 52, 48, 44];
    guideZValues.forEach((z, idx) => {
      for (const side of [-1, 1]) {
        const mat = this.trackMat(
          new THREE.MeshStandardMaterial({
            color: '#6ee7b7',
            emissive: '#10b981',
            emissiveIntensity: 1.0,
            roughness: 0.25,
          })
        );
        const bulb = new THREE.Mesh(lightGeo, mat);
        bulb.position.set(side * 12.1, h.deckY + 1.2, z);
        this.root.add(bulb);
        this.approachLights.push({ mat, phase: idx * 0.55 });

        // Upper guide bulb too for clear vertical framing from behind
        const topBulb = new THREE.Mesh(lightGeo, mat);
        topBulb.position.set(side * 12.1, roofTop - 1.1, z);
        this.root.add(topBulb);
      }
    });
  }

  public update(localPos: Vec3, quat: Quat, dt: number): void {
    this.animTime += dt;
    this.root.position.set(localPos.x, localPos.y, localPos.z);
    this.root.quaternion.set(quat.x, quat.y, quat.z, quat.w);

    // Spin the 4 dorsal lift turbine rotors
    for (let i = 0; i < this.turbineRotors.length; i++) {
      const dir = i % 2 === 0 ? 1 : -1;
      this.turbineRotors[i].rotation.y += dir * dt * 11.5;
    }

    // Chasing emerald-to-amber wave leading players into the open rear hangar
    for (const light of this.approachLights) {
      const wave = 0.5 + 0.5 * Math.sin(this.animTime * 4.8 - light.phase);
      light.mat.emissiveIntensity = 0.35 + wave * 2.2;
      if (wave > 0.72) {
        light.mat.emissive.setHex(0xfbbf24);
      } else {
        light.mat.emissive.setHex(0x10b981);
      }
    }

    // Subtle nav strobe pulse
    const strobe = Math.sin(this.animTime * 5.2) > 0.78 ? 2.8 : 0.45;
    this.strobeMatWhite.emissiveIntensity = strobe;
    this.strobeMatRed.emissiveIntensity = 0.8 + 0.6 * (0.5 + 0.5 * Math.sin(this.animTime * 3.1));
    this.strobeMatGreen.emissiveIntensity = 0.8 + 0.6 * (0.5 + 0.5 * Math.sin(this.animTime * 3.1 + Math.PI));
  }

  public dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    this.geometries.length = 0;
    this.materials.length = 0;
    this.turbineRotors.length = 0;
    this.approachLights.length = 0;
  }
}
