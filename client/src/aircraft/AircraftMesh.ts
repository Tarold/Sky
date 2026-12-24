import * as THREE from 'three';
import type { ControlSurfaceState, PlayerTransformState } from '@sky/shared';

const TRAIL_POINTS = 28;

/**
 * Stylized low-poly bush/trainer monoplane with hinged control surfaces,
 * spinning propeller + blurred prop disc, and subtle wingtip contrails.
 * Local frame matches physics: forward = -Z, right = +X, up = +Y.
 */
export class AircraftMesh {
  public readonly root = new THREE.Group();
  public readonly trailGroup = new THREE.Group();

  private readonly accentMat: THREE.MeshStandardMaterial;
  private readonly propellerGroup = new THREE.Group();
  private readonly propDisc: THREE.Mesh;
  private readonly leftAileron: THREE.Object3D;
  private readonly rightAileron: THREE.Object3D;
  private readonly leftFlap: THREE.Object3D;
  private readonly rightFlap: THREE.Object3D;
  private readonly elevator: THREE.Object3D;
  private readonly rudder: THREE.Object3D;

  private readonly leftTrailGeo: THREE.BufferGeometry;
  private readonly rightTrailGeo: THREE.BufferGeometry;
  private readonly leftTrailPositions = new Float32Array(TRAIL_POINTS * 3);
  private readonly rightTrailPositions = new Float32Array(TRAIL_POINTS * 3);
  private readonly leftTrailMat: THREE.LineBasicMaterial;
  private readonly rightTrailMat: THREE.LineBasicMaterial;
  private trailInitialized = false;

  constructor(accentColor = '#f97316') {
    const bodyMat = new THREE.MeshStandardMaterial({
      color: '#f8fafc',
      flatShading: true,
      roughness: 0.45,
      metalness: 0.12,
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: accentColor, // livery accent color
      flatShading: true,
      roughness: 0.4,
      metalness: 0.15,
    });
    this.accentMat = accentMat;
    const navyMat = new THREE.MeshStandardMaterial({
      color: '#1e3a5f',
      flatShading: true,
      roughness: 0.45,
      metalness: 0.15,
    });
    const glassMat = new THREE.MeshStandardMaterial({
      color: '#7dd3fc',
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

    // Fuselage nose (-Z)
    const nose = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.92, 1.35), accentMat);
    nose.position.set(0, 0.02, -2.15);
    nose.castShadow = true;
    this.root.add(nose);

    // Main cabin fuselage
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.18, 1.12, 2.3), bodyMat);
    cabin.position.set(0, 0.08, -0.45);
    cabin.castShadow = true;
    this.root.add(cabin);

    // Rear tapered fuselage
    const rearGeom = new THREE.CylinderGeometry(0.28, 0.62, 3.3, 6);
    rearGeom.rotateX(Math.PI / 2);
    const rear = new THREE.Mesh(rearGeom, bodyMat);
    rear.position.set(0, 0.18, 2.25);
    rear.castShadow = true;
    this.root.add(rear);

    // Navy racing stripe along fuselage sides
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.18, 2.5), navyMat);
    stripe.position.set(0, -0.05, -0.45);
    this.root.add(stripe);

    // Cockpit windshield & windows
    const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.48, 0.95), glassMat);
    windshield.position.set(0, 0.56, -1.05);
    windshield.rotation.x = 0.45;
    this.root.add(windshield);

    const sideGlass = new THREE.Mesh(new THREE.BoxGeometry(1.21, 0.38, 1.1), glassMat);
    sideGlass.position.set(0, 0.38, -0.35);
    this.root.add(sideGlass);

    // High main wing
    const wing = new THREE.Mesh(new THREE.BoxGeometry(11.0, 0.19, 1.48), bodyMat);
    wing.position.set(0, 0.72, -0.2);
    wing.castShadow = true;
    wing.receiveShadow = true;
    this.root.add(wing);

    // Coral wingtip fairings
    for (const side of [-1, 1]) {
      const tip = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.22, 1.5), accentMat);
      tip.position.set(side * 5.45, 0.75, -0.2);
      tip.castShadow = true;
      this.root.add(tip);

      // Wing support struts
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.85, 0.1), navyMat);
      strut.position.set(side * 1.45, 0.12, -0.1);
      strut.rotation.z = side * 0.96;
      this.root.add(strut);
    }

    // Hinged ailerons & flaps
    this.leftAileron = this.makeHingeMesh(1.9, 0.1, 0.32, accentMat, -3.95, 0.72, 0.54);
    this.rightAileron = this.makeHingeMesh(1.9, 0.1, 0.32, accentMat, 3.95, 0.72, 0.54);
    this.leftFlap = this.makeHingeMesh(1.6, 0.1, 0.34, navyMat, -1.9, 0.72, 0.54);
    this.rightFlap = this.makeHingeMesh(1.6, 0.1, 0.34, navyMat, 1.9, 0.72, 0.54);

    // Horizontal stabilizer & elevator
    const hStab = new THREE.Mesh(new THREE.BoxGeometry(3.5, 0.12, 0.72), bodyMat);
    hStab.position.set(0, 0.34, 3.55);
    hStab.castShadow = true;
    this.root.add(hStab);
    this.elevator = this.makeHingeMesh(3.4, 0.08, 0.28, accentMat, 0, 0.34, 3.92);

    // Vertical tail fin & rudder
    const vFin = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.45, 0.95), accentMat);
    vFin.position.set(0, 1.0, 3.52);
    vFin.castShadow = true;
    this.root.add(vFin);
    this.rudder = this.makeHingeMesh(0.12, 1.38, 0.34, navyMat, 0, 1.0, 4.02);

    // Tricycle landing gear
    const addGear = (x: number, y: number, z: number, wheelR: number) => {
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.95, 6), darkMat);
      strut.position.set(x, y + 0.45, z);
      this.root.add(strut);

      const tireGeom = new THREE.CylinderGeometry(wheelR, wheelR, 0.22, 10);
      tireGeom.rotateZ(Math.PI / 2);
      const tire = new THREE.Mesh(tireGeom, darkMat);
      tire.position.set(x, y, z);
      tire.castShadow = true;
      this.root.add(tire);
    };
    addGear(0, -0.92, -2.05, 0.24);
    addGear(-1.35, -0.88, 0.45, 0.30);
    addGear(1.35, -0.88, 0.45, 0.30);

    // Spinning propeller & blurred prop disc
    this.propellerGroup.position.set(0, 0.02, -2.92);
    const spinner = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.45, 8), navyMat);
    spinner.rotation.x = -Math.PI / 2;
    spinner.position.z = -0.14;
    this.propellerGroup.add(spinner);

    const blade = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.16, 0.045), darkMat);
    this.propellerGroup.add(blade);
    this.root.add(this.propellerGroup);

    const discGeom = new THREE.CircleGeometry(1.05, 20);
    const discMat = new THREE.MeshBasicMaterial({
      color: '#e2e8f0',
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.propDisc = new THREE.Mesh(discGeom, discMat);
    this.propDisc.position.set(0, 0.02, -2.94);
    this.root.add(this.propDisc);

    // Navigation lights (red left, green right)
    const navGeom = new THREE.SphereGeometry(0.08, 6, 6);
    const leftNav = new THREE.Mesh(navGeom, new THREE.MeshBasicMaterial({ color: '#ef4444' }));
    leftNav.position.set(-5.85, 0.78, -0.2);
    this.root.add(leftNav);
    const rightNav = new THREE.Mesh(navGeom, new THREE.MeshBasicMaterial({ color: '#22c55e' }));
    rightNav.position.set(5.85, 0.78, -0.2);
    this.root.add(rightNav);

    // Subtle wingtip air trails (live in worldRoot so origin shifts apply cleanly)
    this.leftTrailGeo = new THREE.BufferGeometry();
    this.leftTrailGeo.setAttribute('position', new THREE.BufferAttribute(this.leftTrailPositions, 3));
    this.leftTrailMat = new THREE.LineBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0,
    });
    this.trailGroup.add(new THREE.Line(this.leftTrailGeo, this.leftTrailMat));

    this.rightTrailGeo = new THREE.BufferGeometry();
    this.rightTrailGeo.setAttribute('position', new THREE.BufferAttribute(this.rightTrailPositions, 3));
    this.rightTrailMat = new THREE.LineBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0,
    });
    this.trailGroup.add(new THREE.Line(this.rightTrailGeo, this.rightTrailMat));
  }

  private makeHingeMesh(
    w: number,
    h: number,
    d: number,
    mat: THREE.Material,
    x: number,
    y: number,
    z: number
  ): THREE.Object3D {
    const hinge = new THREE.Group();
    hinge.position.set(x, y, z);
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.z = d * 0.5;
    hinge.add(mesh);
    this.root.add(hinge);
    return hinge;
  }

  public setAccentColor(hex: string): void {
    this.accentMat.color.set(hex);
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

    // Control surface deflections
    const ailAngle = surfaces.aileron * 0.42;
    this.leftAileron.rotation.x = ailAngle;
    this.rightAileron.rotation.x = -ailAngle;
    const flapAngle = -surfaces.flaps * 0.58;
    this.leftFlap.rotation.x = flapAngle;
    this.rightFlap.rotation.x = flapAngle;
    this.elevator.rotation.x = -surfaces.elevator * 0.42;
    this.rudder.rotation.y = surfaces.rudder * 0.45;

    // Propeller spin & blur disc opacity
    this.propellerGroup.rotation.z = propAngle;
    const discMat = this.propDisc.material as THREE.MeshBasicMaterial;
    discMat.opacity = Math.min(0.32, Math.max(0.05, (surfaces.propRpm - 500) / 3800));

    // Wingtip trails fade in above 45 m/s
    const trailOpacity = Math.min(0.45, Math.max(0, (airspeedMs - 45) / 40));
    this.leftTrailMat.opacity = trailOpacity;
    this.rightTrailMat.opacity = trailOpacity;

    const lTip = new THREE.Vector3(-5.8, 0.78, 0.55).applyQuaternion(this.root.quaternion).add(this.root.position);
    const rTip = new THREE.Vector3(5.8, 0.78, 0.55).applyQuaternion(this.root.quaternion).add(this.root.position);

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

  public dispose(): void {
    this.leftTrailGeo.dispose();
    this.rightTrailGeo.dispose();
    this.leftTrailMat.dispose();
    this.rightTrailMat.dispose();
    this.root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
        else obj.material.dispose();
      }
    });
  }
}
