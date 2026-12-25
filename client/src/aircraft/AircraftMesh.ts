import * as THREE from 'three';
import {
  DEFAULT_AIRCRAFT_DESIGN,
  cloneAircraftDesign,
  computeGearSpecs,
  computeWingtipPositions,
  sanitizeAircraftDesign,
  type AircraftDesign,
  type ControlSurfaceState,
  type CustomAircraftPart,
  type PartColorSlot,
  type PlayerTransformState,
} from '@sky/shared';
import { loadGltfAircraft } from './GltfAircraftLoader';

const TRAIL_POINTS = 28;
const DEG2RAD = Math.PI / 180;

interface PropRef {
  group: THREE.Group;
  disc: THREE.Mesh;
}

interface RuddervatorRef {
  hinge: THREE.Object3D;
  side: -1 | 1;
}

/**
 * Parametric low-poly aircraft mesh supporting multiple wing, tail, and engine layouts,
 * custom livery colors, user-placed 3D parts, hinged control surfaces, spinning propellers,
 * jet afterburner glow, and wingtip contrails.
 * Local frame matches physics: forward = -Z, right = +X, up = +Y.
 */
export class AircraftMesh {
  public readonly root = new THREE.Group();
  public readonly trailGroup = new THREE.Group();

  private design: AircraftDesign;
  private accentMaterials: THREE.MeshStandardMaterial[] = [];
  private rebuildGeneration = 0;
  private disposed = false;
  private isGltfVisual = false;

  private propRefs: PropRef[] = [];
  private gltfPropellers: THREE.Object3D[] = [];
  private afterburnerCones: THREE.Mesh[] = [];
  private leftAilerons: THREE.Object3D[] = [];
  private rightAilerons: THREE.Object3D[] = [];
  private leftFlaps: THREE.Object3D[] = [];
  private rightFlaps: THREE.Object3D[] = [];
  private elevators: THREE.Object3D[] = [];
  private rudders: THREE.Object3D[] = [];
  private ruddervators: RuddervatorRef[] = [];

  private leftTipLocal = new THREE.Vector3(-5.8, 0.78, 0.55);
  private rightTipLocal = new THREE.Vector3(5.8, 0.78, 0.55);

  private readonly leftTrailGeo: THREE.BufferGeometry;
  private readonly rightTrailGeo: THREE.BufferGeometry;
  private readonly leftTrailPositions = new Float32Array(TRAIL_POINTS * 3);
  private readonly rightTrailPositions = new Float32Array(TRAIL_POINTS * 3);
  private readonly leftTrailMat: THREE.LineBasicMaterial;
  private readonly rightTrailMat: THREE.LineBasicMaterial;
  private trailInitialized = false;

  constructor(designOrColor: AircraftDesign | string = DEFAULT_AIRCRAFT_DESIGN) {
    if (typeof designOrColor === 'string') {
      const base = cloneAircraftDesign(DEFAULT_AIRCRAFT_DESIGN);
      base.colors.accent = designOrColor;
      this.design = sanitizeAircraftDesign(base);
    } else {
      this.design = sanitizeAircraftDesign(designOrColor);
    }

    // Wingtip contrails live in scene space so origin shifts apply cleanly without double-shifting
    this.leftTrailGeo = new THREE.BufferGeometry();
    this.leftTrailGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(this.leftTrailPositions, 3)
    );
    this.leftTrailMat = new THREE.LineBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0,
    });
    this.trailGroup.add(new THREE.Line(this.leftTrailGeo, this.leftTrailMat));

    this.rightTrailGeo = new THREE.BufferGeometry();
    this.rightTrailGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(this.rightTrailPositions, 3)
    );
    this.rightTrailMat = new THREE.LineBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0,
    });
    this.trailGroup.add(new THREE.Line(this.rightTrailGeo, this.rightTrailMat));

    this.rebuild(this.design);
  }

  public getDesign(): AircraftDesign {
    return this.design;
  }

  public rebuild(design: AircraftDesign): void {
    this.design = sanitizeAircraftDesign(design);
    const generation = ++this.rebuildGeneration;
    this.clearRootMeshes();
    this.isGltfVisual = false;

    this.propRefs = [];
    this.gltfPropellers = [];
    this.afterburnerCones = [];
    this.leftAilerons = [];
    this.rightAilerons = [];
    this.leftFlaps = [];
    this.rightFlaps = [];
    this.elevators = [];
    this.rudders = [];
    this.ruddervators = [];
    this.accentMaterials = [];

    const tips = computeWingtipPositions(this.design);
    this.leftTipLocal.set(tips.left.x, tips.left.y, tips.left.z);
    this.rightTipLocal.set(tips.right.x, tips.right.y, tips.right.z);

    // Always build procedural geometry immediately (instant fallback while a GLTF loads or fails)
    this.buildProceduralMesh();

    if (this.design.visual?.type === 'gltf' && this.design.visual.modelUrl) {
      const targetAccent = this.design.colors.accent;
      loadGltfAircraft(this.design.visual)
        .then((loaded) => {
          if (this.disposed || generation !== this.rebuildGeneration) {
            this.disposeObjectMaterials(loaded.group);
            return;
          }
          this.clearRootMeshes();
          this.isGltfVisual = true;
          this.propRefs = [];
          this.ruddervators = [];
          this.gltfPropellers = loaded.bindings.propellers;
          this.leftAilerons = loaded.bindings.leftAilerons;
          this.rightAilerons = loaded.bindings.rightAilerons;
          this.leftFlaps = loaded.bindings.leftFlaps;
          this.rightFlaps = loaded.bindings.rightFlaps;
          this.elevators = loaded.bindings.elevators;
          this.rudders = loaded.bindings.rudders;
          this.afterburnerCones = loaded.bindings.afterburners;
          this.accentMaterials = loaded.bindings.accentMaterials;
          for (const mat of this.accentMaterials) {
            mat.color.set(targetAccent);
          }
          this.root.add(loaded.group);
        })
        .catch((err) => {
          if (!this.disposed && generation === this.rebuildGeneration) {
            console.warn(
              `[AircraftMesh] Failed to load GLTF model "${this.design.visual?.type === 'gltf' ? this.design.visual.modelUrl : ''}", keeping procedural fallback.`,
              err
            );
          }
        });
    }
  }

  private buildProceduralMesh(): void {
    const { airframe, colors, flight } = this.design;
    const isJet = airframe.engineType === 'jet_single' || airframe.engineType === 'jet_twin';

    const bodyMat = new THREE.MeshStandardMaterial({
      color: colors.body,
      flatShading: true,
      roughness: 0.45,
      metalness: 0.12,
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: colors.accent,
      flatShading: true,
      roughness: 0.38,
      metalness: 0.18,
    });
    this.accentMaterials = [accentMat];

    const secondaryMat = new THREE.MeshStandardMaterial({
      color: colors.secondary,
      flatShading: true,
      roughness: 0.45,
      metalness: 0.18,
    });
    const glassMat = new THREE.MeshStandardMaterial({
      color: colors.glass,
      emissive: '#0369a1',
      emissiveIntensity: 0.25,
      roughness: 0.1,
      metalness: 0.5,
      transparent: true,
      opacity: 0.82,
    });
    const darkMat = new THREE.MeshStandardMaterial({
      color: '#1f2937',
      flatShading: true,
      roughness: 0.85,
    });

    const materials = { body: bodyMat, accent: accentMat, secondary: secondaryMat, glass: glassMat, dark: darkMat };

    const fLen = airframe.fuselageLength;
    const fW = airframe.fuselageWidth;
    const fH = airframe.fuselageHeight;
    const noseLen = isJet ? fLen * 0.28 : fLen * 0.18;
    const cabinLen = isJet ? fLen * 0.34 : fLen * 0.32;
    const rearLen = fLen - noseLen - cabinLen;

    const frontZ = -fLen * 0.44;
    const noseCenterZ = frontZ + noseLen * 0.5;
    const cabinCenterZ = frontZ + noseLen + cabinLen * 0.5;
    const rearCenterZ = frontZ + noseLen + cabinLen + rearLen * 0.5;
    const tailZ = frontZ + fLen;

    // ─── Fuselage ───
    if (isJet) {
      const noseCone = new THREE.Mesh(
        new THREE.ConeGeometry(Math.max(fW, fH) * 0.46, noseLen, 8),
        accentMat
      );
      noseCone.rotation.x = -Math.PI / 2;
      noseCone.scale.set(fW / Math.max(fW, fH), 1, fH / Math.max(fW, fH));
      noseCone.position.set(0, 0.02, noseCenterZ);
      noseCone.castShadow = true;
      this.root.add(noseCone);

      const cabin = new THREE.Mesh(new THREE.BoxGeometry(fW, fH, cabinLen), bodyMat);
      cabin.position.set(0, 0.05, cabinCenterZ);
      cabin.castShadow = true;
      this.root.add(cabin);

      const canopy = new THREE.Mesh(
        new THREE.BoxGeometry(fW * 0.72, fH * 0.5, cabinLen * 0.92),
        glassMat
      );
      canopy.position.set(0, fH * 0.56, cabinCenterZ - cabinLen * 0.1);
      canopy.rotation.x = 0.18;
      this.root.add(canopy);

      // Side intakes
      for (const side of [-1, 1]) {
        const intake = new THREE.Mesh(
          new THREE.BoxGeometry(fW * 0.28, fH * 0.56, cabinLen * 0.72),
          secondaryMat
        );
        intake.position.set(side * (fW * 0.6), -fH * 0.04, cabinCenterZ - cabinLen * 0.05);
        intake.castShadow = true;
        this.root.add(intake);
      }

      const rearGeom = new THREE.CylinderGeometry(
        fW * (airframe.engineType === 'jet_twin' ? 0.42 : 0.3),
        Math.max(fW, fH) * 0.52,
        rearLen,
        8
      );
      rearGeom.rotateX(Math.PI / 2);
      const rear = new THREE.Mesh(rearGeom, bodyMat);
      rear.position.set(0, 0.06, rearCenterZ);
      rear.castShadow = true;
      this.root.add(rear);
    } else {
      const nose = new THREE.Mesh(new THREE.BoxGeometry(fW * 0.9, fH * 0.82, noseLen), accentMat);
      nose.position.set(0, 0.02, noseCenterZ);
      nose.castShadow = true;
      this.root.add(nose);

      const cabin = new THREE.Mesh(new THREE.BoxGeometry(fW, fH, cabinLen), bodyMat);
      cabin.position.set(0, 0.08, cabinCenterZ);
      cabin.castShadow = true;
      this.root.add(cabin);

      const rearGeom = new THREE.CylinderGeometry(
        Math.min(fW, fH) * 0.24,
        Math.max(fW, fH) * 0.53,
        rearLen,
        6
      );
      rearGeom.rotateX(Math.PI / 2);
      const rear = new THREE.Mesh(rearGeom, bodyMat);
      rear.position.set(0, 0.14, rearCenterZ);
      rear.castShadow = true;
      this.root.add(rear);

      const windshield = new THREE.Mesh(
        new THREE.BoxGeometry(fW * 0.92, fH * 0.43, Math.max(0.7, cabinLen * 0.38)),
        glassMat
      );
      windshield.position.set(0, fH * 0.5, cabinCenterZ - cabinLen * 0.28);
      windshield.rotation.x = 0.45;
      this.root.add(windshield);

      const sideGlass = new THREE.Mesh(
        new THREE.BoxGeometry(fW * 1.03, fH * 0.34, cabinLen * 0.48),
        glassMat
      );
      sideGlass.position.set(0, fH * 0.33, cabinCenterZ + cabinLen * 0.04);
      this.root.add(sideGlass);
    }

    // Racing stripe
    const stripe = new THREE.Mesh(
      new THREE.BoxGeometry(fW * 1.04, Math.max(0.12, fH * 0.16), cabinLen * 1.15),
      secondaryMat
    );
    stripe.position.set(0, -fH * 0.04, cabinCenterZ);
    this.root.add(stripe);

    // ─── Wings ───
    const wingZ = cabinCenterZ + (isJet ? cabinLen * 0.32 : cabinLen * 0.08);
    const wingY =
      airframe.wingLayout === 'high'
        ? fH * 0.64
        : airframe.wingLayout === 'low' || airframe.wingLayout === 'delta'
        ? -fH * 0.22
        : airframe.wingLayout === 'biplane'
        ? fH * 0.78
        : fH * 0.18;

    const halfSpan = airframe.wingspan * 0.5;
    const sweepRad = airframe.wingSweepDeg * DEG2RAD;
    const dihedralRad = airframe.wingDihedralDeg * DEG2RAD;

    const buildWingPair = (
      yLevel: number,
      zAnchor: number,
      spanHalf: number,
      chord: number,
      thickness: number,
      withStrutsToBody: boolean,
      isPrimaryTips: boolean,
      sweepAngleRad: number,
      dihedralAngleRad: number
    ) => {
      const tipX = spanHalf;
      const tipZ = zAnchor + Math.sin(sweepAngleRad) * spanHalf;
      const tipY = yLevel + Math.sin(dihedralAngleRad) * spanHalf;

      for (const side of [-1, 1] as const) {
        const wingPivot = new THREE.Group();
        wingPivot.position.set(0, yLevel, zAnchor);
        wingPivot.rotation.order = 'YXZ';
        wingPivot.rotation.y = side * -sweepAngleRad;
        wingPivot.rotation.z = side * dihedralAngleRad;

        if (airframe.wingLayout === 'delta') {
          // Swept triangular delta panel
          const shape = new THREE.Shape();
          shape.moveTo(0, -chord * 1.05);
          shape.lineTo(side * spanHalf, chord * 0.42);
          shape.lineTo(side * spanHalf, chord * 0.62);
          shape.lineTo(0, chord * 0.62);
          shape.closePath();

          const geo = new THREE.ExtrudeGeometry(shape, {
            depth: thickness,
            bevelEnabled: false,
          });
          geo.rotateX(Math.PI / 2);
          const panel = new THREE.Mesh(geo, bodyMat);
          panel.position.y = thickness * 0.5;
          panel.castShadow = true;
          panel.receiveShadow = true;
          wingPivot.add(panel);
        } else {
          const panel = new THREE.Mesh(
            new THREE.BoxGeometry(spanHalf, thickness, chord),
            bodyMat
          );
          panel.position.set(side * spanHalf * 0.5, 0, 0);
          panel.castShadow = true;
          panel.receiveShadow = true;
          wingPivot.add(panel);
        }

        // Wingtip fairing
        const tipFairing = new THREE.Mesh(
          new THREE.BoxGeometry(Math.max(0.45, spanHalf * 0.12), thickness * 1.18, chord * (airframe.wingLayout === 'delta' ? 0.35 : 1.02)),
          accentMat
        );
        tipFairing.position.set(
          side * (spanHalf - Math.max(0.22, spanHalf * 0.05)),
          0.02,
          airframe.wingLayout === 'delta' ? chord * 0.45 : 0
        );
        tipFairing.castShadow = true;
        wingPivot.add(tipFairing);

        // Hinged aileron & flap on each half-wing
        const ailW = Math.max(0.9, spanHalf * 0.34);
        const ailD = Math.max(0.22, chord * 0.22);
        const ailX = side * spanHalf * 0.72;
        const ailZ = airframe.wingLayout === 'delta' ? chord * 0.62 : chord * 0.5;
        const aileron = this.makeHingeMesh(ailW, thickness * 0.55, ailD, accentMat, ailX, 0, ailZ, wingPivot);
        if (side < 0) this.leftAilerons.push(aileron);
        else this.rightAilerons.push(aileron);

        const flapW = Math.max(0.7, spanHalf * 0.28);
        const flapX = side * spanHalf * 0.34;
        const flap = this.makeHingeMesh(flapW, thickness * 0.55, ailD, secondaryMat, flapX, 0, ailZ, wingPivot);
        if (side < 0) this.leftFlaps.push(flap);
        else this.rightFlaps.push(flap);

        // Navigation light at tip
        const nav = new THREE.Mesh(
          new THREE.SphereGeometry(0.08, 6, 6),
          new THREE.MeshBasicMaterial({ color: side < 0 ? '#ef4444' : '#22c55e' })
        );
        nav.position.set(
          side * (spanHalf + 0.06),
          0.03,
          airframe.wingLayout === 'delta' ? chord * 0.5 : 0
        );
        wingPivot.add(nav);

        if (withStrutsToBody) {
          const strutLen = Math.hypot(spanHalf * 0.28, Math.abs(yLevel) + fH * 0.25);
          const strut = new THREE.Mesh(
            new THREE.BoxGeometry(0.08, strutLen, 0.1),
            secondaryMat
          );
          strut.position.set(side * (fW * 0.45 + spanHalf * 0.14), -yLevel * 0.55, 0);
          strut.rotation.z = side * Math.atan2(spanHalf * 0.26, Math.abs(yLevel) + fH * 0.2);
          this.root.add(strut);
        }

        this.root.add(wingPivot);
      }

      if (isPrimaryTips && !this.design.attachments?.wingtipLeft && !this.design.attachments?.wingtipRight) {
        const trailZ = tipZ + chord * 0.42;
        this.leftTipLocal.set(-tipX, tipY + 0.03, trailZ);
        this.rightTipLocal.set(tipX, tipY + 0.03, trailZ);
      }
    };

    const wingThick = Math.max(0.14, Math.min(0.26, airframe.wingChord * 0.12));
    buildWingPair(
      wingY,
      wingZ,
      halfSpan,
      airframe.wingChord,
      wingThick,
      airframe.wingLayout === 'high',
      true,
      sweepRad,
      dihedralRad
    );

    if (airframe.wingLayout === 'biplane') {
      const lowerY = -fH * 0.34;
      buildWingPair(
        lowerY,
        wingZ + airframe.wingChord * 0.18,
        halfSpan * 0.92,
        airframe.wingChord * 0.92,
        wingThick * 0.92,
        false,
        false,
        sweepRad * 0.6,
        dihedralRad * 0.8
      );
      // Interplane struts
      for (const side of [-1, 1]) {
        for (const frac of [0.38, 0.72]) {
          const sx = side * halfSpan * frac * 0.92;
          const strutH = wingY - lowerY;
          const strut = new THREE.Mesh(
            new THREE.BoxGeometry(0.08, strutH, 0.09),
            secondaryMat
          );
          strut.position.set(sx, (wingY + lowerY) * 0.5, wingZ + airframe.wingChord * 0.09);
          this.root.add(strut);
        }
      }
    }

    // ─── Tail ───
    const tSpan = airframe.tailSpan;
    const tH = airframe.tailHeight;
    const tailAnchorZ = tailZ - Math.max(0.55, rearLen * 0.22);
    const tailBaseY = isJet ? 0.18 : 0.28;
    const hChord = Math.max(0.58, airframe.wingChord * 0.48);
    const vChord = Math.max(0.75, tH * 0.65);

    if (airframe.tailLayout === 'conventional') {
      const hStab = new THREE.Mesh(new THREE.BoxGeometry(tSpan, 0.12, hChord), bodyMat);
      hStab.position.set(0, tailBaseY, tailAnchorZ);
      hStab.castShadow = true;
      this.root.add(hStab);
      this.elevators.push(
        this.makeHingeMesh(tSpan * 0.96, 0.08, hChord * 0.38, accentMat, 0, tailBaseY, tailAnchorZ + hChord * 0.5, this.root)
      );

      const vFin = new THREE.Mesh(new THREE.BoxGeometry(0.16, tH, vChord), accentMat);
      vFin.position.set(0, tailBaseY + tH * 0.46, tailAnchorZ - 0.04);
      vFin.castShadow = true;
      this.root.add(vFin);
      this.rudders.push(
        this.makeHingeMesh(0.12, tH * 0.94, vChord * 0.36, secondaryMat, 0, tailBaseY + tH * 0.46, tailAnchorZ - 0.04 + vChord * 0.5, this.root)
      );
    } else if (airframe.tailLayout === 't-tail') {
      const vFin = new THREE.Mesh(new THREE.BoxGeometry(0.18, tH, vChord), accentMat);
      vFin.position.set(0, tailBaseY + tH * 0.48, tailAnchorZ - 0.04);
      vFin.castShadow = true;
      this.root.add(vFin);
      this.rudders.push(
        this.makeHingeMesh(0.13, tH * 0.92, vChord * 0.36, secondaryMat, 0, tailBaseY + tH * 0.48, tailAnchorZ - 0.04 + vChord * 0.5, this.root)
      );

      const topY = tailBaseY + tH * 0.94;
      const hStab = new THREE.Mesh(new THREE.BoxGeometry(tSpan, 0.12, hChord), bodyMat);
      hStab.position.set(0, topY, tailAnchorZ + 0.08);
      hStab.castShadow = true;
      this.root.add(hStab);
      this.elevators.push(
        this.makeHingeMesh(tSpan * 0.96, 0.08, hChord * 0.38, accentMat, 0, topY, tailAnchorZ + 0.08 + hChord * 0.5, this.root)
      );
    } else if (airframe.tailLayout === 'v-tail') {
      const vAngle = 36 * DEG2RAD;
      const halfTSpan = tSpan * 0.56;
      for (const side of [-1, 1] as const) {
        const pivot = new THREE.Group();
        pivot.position.set(0, tailBaseY + 0.12, tailAnchorZ);
        pivot.rotation.z = side * vAngle;
        const fin = new THREE.Mesh(new THREE.BoxGeometry(halfTSpan, 0.12, hChord * 1.1), accentMat);
        fin.position.x = side * halfTSpan * 0.5;
        fin.castShadow = true;
        pivot.add(fin);

        const rv = this.makeHingeMesh(
          halfTSpan * 0.94,
          0.08,
          hChord * 0.4,
          secondaryMat,
          side * halfTSpan * 0.5,
          0,
          hChord * 0.55,
          pivot
        );
        this.ruddervators.push({ hinge: rv, side });
        this.root.add(pivot);
      }
    } else if (airframe.tailLayout === 'twin') {
      const hStab = new THREE.Mesh(new THREE.BoxGeometry(tSpan, 0.12, hChord), bodyMat);
      hStab.position.set(0, tailBaseY, tailAnchorZ);
      hStab.castShadow = true;
      this.root.add(hStab);
      this.elevators.push(
        this.makeHingeMesh(tSpan * 0.94, 0.08, hChord * 0.36, accentMat, 0, tailBaseY, tailAnchorZ + hChord * 0.5, this.root)
      );

      for (const side of [-1, 1] as const) {
        const finX = side * tSpan * 0.48;
        const vFin = new THREE.Mesh(new THREE.BoxGeometry(0.14, tH * 0.92, vChord * 0.95), accentMat);
        vFin.position.set(finX, tailBaseY + tH * 0.44, tailAnchorZ - 0.04);
        vFin.rotation.z = -side * 0.14;
        vFin.castShadow = true;
        this.root.add(vFin);

        const rPivot = new THREE.Group();
        rPivot.position.set(finX, tailBaseY + tH * 0.44, tailAnchorZ - 0.04);
        rPivot.rotation.z = -side * 0.14;
        const rud = this.makeHingeMesh(0.11, tH * 0.86, vChord * 0.34, secondaryMat, 0, 0, vChord * 0.48, rPivot);
        this.rudders.push(rud);
        this.root.add(rPivot);
      }
    }

    // ─── Propulsion ───
    const addPropeller = (x: number, y: number, z: number, radius: number) => {
      const propGroup = new THREE.Group();
      propGroup.position.set(x, y, z);

      const spinner = new THREE.Mesh(new THREE.ConeGeometry(radius * 0.22, radius * 0.42, 8), secondaryMat);
      spinner.rotation.x = -Math.PI / 2;
      spinner.position.z = -radius * 0.14;
      propGroup.add(spinner);

      const blade = new THREE.Mesh(new THREE.BoxGeometry(radius * 2, radius * 0.15, 0.045), darkMat);
      propGroup.add(blade);
      this.root.add(propGroup);

      const disc = new THREE.Mesh(
        new THREE.CircleGeometry(radius, 20),
        new THREE.MeshBasicMaterial({
          color: '#e2e8f0',
          transparent: true,
          opacity: 0.16,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      disc.position.set(x, y, z - 0.02);
      this.root.add(disc);

      this.propRefs.push({ group: propGroup, disc });
    };

    const addJetNozzle = (x: number, y: number, z: number, radius: number) => {
      const nozzleGeom = new THREE.CylinderGeometry(radius * 0.78, radius, 0.55, 10);
      nozzleGeom.rotateX(Math.PI / 2);
      const nozzle = new THREE.Mesh(nozzleGeom, darkMat);
      nozzle.position.set(x, y, z);
      this.root.add(nozzle);

      const flameGeom = new THREE.ConeGeometry(radius * 0.65, radius * 3.8, 10);
      flameGeom.rotateX(Math.PI / 2);
      flameGeom.translate(0, 0, radius * 1.9);
      const flameMat = new THREE.MeshBasicMaterial({
        color: '#38bdf8',
        transparent: true,
        opacity: 0.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const flame = new THREE.Mesh(flameGeom, flameMat);
      flame.position.set(x, y, z + 0.25);
      this.root.add(flame);
      this.afterburnerCones.push(flame);
    };

    if (airframe.engineType === 'prop_nose') {
      const propR = Math.max(0.95, Math.min(1.4, fH * 0.94));
      addPropeller(0, 0.02, frontZ - 0.08, propR);
    } else if (airframe.engineType === 'twin_prop') {
      const engX = Math.max(fW * 0.9 + 0.8, halfSpan * 0.34);
      const engY = wingY + Math.sin(dihedralRad) * engX - 0.08;
      const engZ = wingZ + Math.sin(sweepRad) * engX - airframe.wingChord * 0.35;
      const propR = Math.max(0.85, Math.min(1.25, airframe.wingChord * 0.62));
      for (const side of [-1, 1]) {
        const nacelle = new THREE.Mesh(
          new THREE.BoxGeometry(0.62, 0.58, Math.max(1.4, airframe.wingChord * 0.95)),
          secondaryMat
        );
        nacelle.position.set(side * engX, engY, engZ + airframe.wingChord * 0.28);
        nacelle.castShadow = true;
        this.root.add(nacelle);
        addPropeller(side * engX, engY, engZ - Math.max(0.32, airframe.wingChord * 0.22), propR);
      }
    } else if (airframe.engineType === 'jet_single') {
      addJetNozzle(0, 0.06, tailZ + 0.05, Math.max(0.3, Math.min(0.55, fW * 0.3)));
    } else if (airframe.engineType === 'jet_twin') {
      const sep = fW * 0.26;
      const r = Math.max(0.24, Math.min(0.42, fW * 0.22));
      addJetNozzle(-sep, 0.06, tailZ + 0.05, r);
      addJetNozzle(sep, 0.06, tailZ + 0.05, r);
    }

    // ─── Landing Gear (matches physics gearSpecs) ───
    const gearSpecs = computeGearSpecs(airframe, flight.mass);
    for (const gear of gearSpecs) {
      const wheelY = gear.localAttach.y - gear.restLength;
      const strutLen = Math.max(0.3, gear.restLength + 0.12);
      const strut = new THREE.Mesh(
        new THREE.CylinderGeometry(0.055, 0.055, strutLen, 6),
        darkMat
      );
      strut.position.set(
        gear.localAttach.x,
        wheelY + strutLen * 0.5,
        gear.localAttach.z
      );
      this.root.add(strut);

      const tireGeom = new THREE.CylinderGeometry(gear.wheelRadius, gear.wheelRadius, 0.22, 10);
      tireGeom.rotateZ(Math.PI / 2);
      const tire = new THREE.Mesh(tireGeom, darkMat);
      tire.position.set(gear.localAttach.x, wheelY, gear.localAttach.z);
      tire.castShadow = true;
      this.root.add(tire);
    }

    // ─── Custom User Parts ───
    for (const part of this.design.customParts) {
      this.addCustomPart(part, materials);
    }

    this.trailInitialized = false;
  }

  private addCustomPart(
    part: CustomAircraftPart,
    materials: Record<Exclude<PartColorSlot, 'custom'>, THREE.MeshStandardMaterial>
  ): void {
    const createGeo = () => {
      switch (part.shape) {
        case 'cylinder':
          return new THREE.CylinderGeometry(0.5, 0.5, 1, 12);
        case 'cone':
          return new THREE.ConeGeometry(0.5, 1, 12);
        case 'sphere':
          return new THREE.SphereGeometry(0.5, 12, 10);
        case 'box':
        default:
          return new THREE.BoxGeometry(1, 1, 1);
      }
    };

    const getMat = (): THREE.MeshStandardMaterial => {
      if (part.colorSlot === 'custom') {
        return new THREE.MeshStandardMaterial({
          color: part.customColor ?? '#f59e0b',
          flatShading: true,
          roughness: 0.42,
          metalness: 0.15,
        });
      }
      return materials[part.colorSlot];
    };

    const mat = getMat();
    const spawnOne = (mirror: boolean) => {
      const sign = mirror ? -1 : 1;
      const mesh = new THREE.Mesh(createGeo(), mat);
      mesh.position.set(part.position.x * sign, part.position.y, part.position.z);
      mesh.rotation.set(
        part.rotationDeg.x * DEG2RAD,
        part.rotationDeg.y * DEG2RAD * sign,
        part.rotationDeg.z * DEG2RAD * sign
      );
      mesh.scale.set(part.scale.x, part.scale.y, part.scale.z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.root.add(mesh);
    };

    spawnOne(false);
    if (part.mirrorX && Math.abs(part.position.x) > 0.001) {
      spawnOne(true);
    }
  }

  private makeHingeMesh(
    w: number,
    h: number,
    d: number,
    mat: THREE.Material,
    x: number,
    y: number,
    z: number,
    parent: THREE.Object3D
  ): THREE.Object3D {
    const hinge = new THREE.Group();
    hinge.position.set(x, y, z);
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.z = d * 0.5;
    hinge.add(mesh);
    parent.add(hinge);
    return hinge;
  }

  public setAccentColor(hex: string): void {
    this.design = {
      ...this.design,
      colors: { ...this.design.colors, accent: hex },
    };
    for (const mat of this.accentMaterials) {
      mat.color.set(hex);
    }
  }

  public shiftTrails(dx: number, dz: number): void {
    for (let i = 0; i < TRAIL_POINTS; i++) {
      this.leftTrailPositions[i * 3] -= dx;
      this.leftTrailPositions[i * 3 + 2] -= dz;
      this.rightTrailPositions[i * 3] -= dx;
      this.rightTrailPositions[i * 3 + 2] -= dz;
    }
    this.leftTrailGeo.attributes.position.needsUpdate = true;
    this.rightTrailGeo.attributes.position.needsUpdate = true;
  }

  public resetTrails(): void {
    this.trailInitialized = false;
    this.leftTrailMat.opacity = 0;
    this.rightTrailMat.opacity = 0;
  }

  public updateVisuals(
    state: PlayerTransformState,
    surfaces: ControlSurfaceState,
    propAngle: number,
    airspeedMs: number
  ): void {
    this.root.position.set(state.position.x, state.position.y, state.position.z);
    this.root.quaternion.set(
      state.quaternion.x,
      state.quaternion.y,
      state.quaternion.z,
      state.quaternion.w
    );

    // Control surface deflections (preserve GLTF base rotations if present)
    const ailAngle = surfaces.aileron * 0.42;
    for (const a of this.leftAilerons) {
      const base = a.userData.baseRotation?.x ?? 0;
      a.rotation.x = base + ailAngle;
    }
    for (const a of this.rightAilerons) {
      const base = a.userData.baseRotation?.x ?? 0;
      a.rotation.x = base - ailAngle;
    }

    const flapAngle = -surfaces.flaps * 0.58;
    for (const f of this.leftFlaps) {
      const base = f.userData.baseRotation?.x ?? 0;
      f.rotation.x = base + flapAngle;
    }
    for (const f of this.rightFlaps) {
      const base = f.userData.baseRotation?.x ?? 0;
      f.rotation.x = base + flapAngle;
    }

    for (const e of this.elevators) {
      const base = e.userData.baseRotation?.x ?? 0;
      e.rotation.x = base - surfaces.elevator * 0.42;
    }
    for (const r of this.rudders) {
      const base = r.userData.baseRotation?.y ?? 0;
      r.rotation.y = base + surfaces.rudder * 0.45;
    }
    for (const rv of this.ruddervators) {
      rv.hinge.rotation.x = -surfaces.elevator * 0.36 + rv.side * surfaces.rudder * 0.32;
    }

    // Propeller spin & blur disc opacity
    const discOpacity = Math.min(0.32, Math.max(0.05, (surfaces.propRpm - 500) / 3800));
    for (const prop of this.propRefs) {
      prop.group.rotation.z = propAngle;
      (prop.disc.material as THREE.MeshBasicMaterial).opacity = discOpacity;
    }
    for (const prop of this.gltfPropellers) {
      const base = prop.userData.baseRotation?.z ?? 0;
      prop.rotation.z = base + propAngle;
    }

    // Jet afterburner glow scaling with throttle
    const thr = Math.max(0, Math.min(1, state.throttle));
    for (const flame of this.afterburnerCones) {
      const mat = flame.material as THREE.MeshBasicMaterial;
      if (thr > 0.12) {
        const flicker = 0.92 + Math.sin(propAngle * 3.1) * 0.08;
        flame.visible = true;
        flame.scale.set(0.75 + thr * 0.35, 0.75 + thr * 0.35, (0.35 + thr * 1.15) * flicker);
        mat.opacity = Math.min(0.78, (thr - 0.1) * 0.88);
        mat.color.set(thr > 0.8 ? '#f59e0b' : '#38bdf8');
      } else {
        flame.visible = false;
        mat.opacity = 0;
      }
    }

    // Wingtip trails fade in above 45 m/s
    const trailOpacity = Math.min(0.45, Math.max(0, (airspeedMs - 45) / 40));
    this.leftTrailMat.opacity = trailOpacity;
    this.rightTrailMat.opacity = trailOpacity;

    const lTip = this.leftTipLocal.clone().applyQuaternion(this.root.quaternion).add(this.root.position);
    const rTip = this.rightTipLocal.clone().applyQuaternion(this.root.quaternion).add(this.root.position);

    if (!this.trailInitialized) {
      for (let i = 0; i < TRAIL_POINTS; i++) {
        this.leftTrailPositions[i * 3] = lTip.x;
        this.leftTrailPositions[i * 3 + 1] = lTip.y;
        this.leftTrailPositions[i * 3 + 2] = lTip.z;
        this.rightTrailPositions[i * 3] = rTip.x;
        this.rightTrailPositions[i * 3 + 1] = rTip.y;
        this.rightTrailPositions[i * 3 + 2] = rTip.z;
      }
      this.trailInitialized = true;
    } else {
      for (let i = TRAIL_POINTS - 1; i > 0; i--) {
        this.leftTrailPositions[i * 3] = this.leftTrailPositions[(i - 1) * 3];
        this.leftTrailPositions[i * 3 + 1] = this.leftTrailPositions[(i - 1) * 3 + 1];
        this.leftTrailPositions[i * 3 + 2] = this.leftTrailPositions[(i - 1) * 3 + 2];
        this.rightTrailPositions[i * 3] = this.rightTrailPositions[(i - 1) * 3];
        this.rightTrailPositions[i * 3 + 1] = this.rightTrailPositions[(i - 1) * 3 + 1];
        this.rightTrailPositions[i * 3 + 2] = this.rightTrailPositions[(i - 1) * 3 + 2];
      }
      this.leftTrailPositions[0] = lTip.x;
      this.leftTrailPositions[1] = lTip.y;
      this.leftTrailPositions[2] = lTip.z;
      this.rightTrailPositions[0] = rTip.x;
      this.rightTrailPositions[1] = rTip.y;
      this.rightTrailPositions[2] = rTip.z;
    }
    this.leftTrailGeo.attributes.position.needsUpdate = true;
    this.rightTrailGeo.attributes.position.needsUpdate = true;
  }

  private disposeObjectMaterials(object: THREE.Object3D): void {
    const mats = new Set<THREE.Material>();
    object.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        if (Array.isArray(obj.material)) obj.material.forEach((m) => mats.add(m));
        else if (obj.material) mats.add(obj.material);
      }
    });
    mats.forEach((m) => m.dispose());
  }

  private clearRootMeshes(): void {
    const geos = new Set<THREE.BufferGeometry>();
    const mats = new Set<THREE.Material>();

    this.root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        if (!this.isGltfVisual) {
          geos.add(obj.geometry);
        }
        if (Array.isArray(obj.material)) obj.material.forEach((m) => mats.add(m));
        else if (obj.material) mats.add(obj.material);
      }
    });

    while (this.root.children.length > 0) {
      this.root.remove(this.root.children[0]);
    }
    geos.forEach((g) => g.dispose());
    mats.forEach((m) => m.dispose());
  }

  public dispose(): void {
    this.disposed = true;
    this.rebuildGeneration++;
    this.leftTrailGeo.dispose();
    this.rightTrailGeo.dispose();
    this.leftTrailMat.dispose();
    this.rightTrailMat.dispose();
    this.clearRootMeshes();
  }
}
