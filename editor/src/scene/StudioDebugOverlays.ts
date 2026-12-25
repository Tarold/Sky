import * as THREE from 'three';
import {
  computeCockpitEyeOffset,
  computeGearSpecs,
  computeWingtipPositions,
  type AircraftDesign,
} from '@sky/shared';

export interface OverlayVisibility {
  axes: boolean;
  com: boolean;
  gear: boolean;
  anchors: boolean;
}

function makeTextSprite(text: string, color: string): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 160;
  canvas.height = 48;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.font = 'bold 24px ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(text, canvas.width / 2, canvas.height / 2);
  const texture = new THREE.CanvasTexture(canvas);
  const mat = new THREE.SpriteMaterial({ map: texture, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(2.2, 0.66, 1);
  sprite.renderOrder = 10;
  return sprite;
}

function disposeGroup(group: THREE.Group): void {
  const geos = new Set<THREE.BufferGeometry>();
  const mats = new Set<THREE.Material>();
  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.Line || obj instanceof THREE.LineSegments) {
      geos.add(obj.geometry);
      if (Array.isArray(obj.material)) obj.material.forEach((m) => mats.add(m));
      else if (obj.material) mats.add(obj.material);
    } else if (obj instanceof THREE.Sprite) {
      obj.material.map?.dispose();
      mats.add(obj.material);
    }
  });
  while (group.children.length > 0) group.remove(group.children[0]);
  geos.forEach((g) => g.dispose());
  mats.forEach((m) => m.dispose());
}

export class StudioDebugOverlays {
  public readonly root = new THREE.Group();
  private readonly axesGroup = new THREE.Group();
  private readonly comGroup = new THREE.Group();
  private readonly gearGroup = new THREE.Group();
  private readonly anchorsGroup = new THREE.Group();

  constructor() {
    this.buildAxes();
    this.root.add(this.axesGroup, this.comGroup, this.gearGroup, this.anchorsGroup);
  }

  private buildAxes(): void {
    const len = 5.5;
    // Forward = -Z (cyan/amber highlight)
    this.axesGroup.add(
      new THREE.ArrowHelper(new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 0, 0), len + 1.5, 0x38bdf8, 0.7, 0.35)
    );
    const fwdLabel = makeTextSprite('-Z FWD', '#38bdf8');
    fwdLabel.position.set(0, 0.35, -(len + 2.2));
    this.axesGroup.add(fwdLabel);

    // Right = +X (red)
    this.axesGroup.add(
      new THREE.ArrowHelper(new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, 0), len, 0xf87171, 0.6, 0.3)
    );
    const rightLabel = makeTextSprite('+X RIGHT', '#f87171');
    rightLabel.position.set(len + 0.8, 0.35, 0);
    this.axesGroup.add(rightLabel);

    // Up = +Y (green)
    this.axesGroup.add(
      new THREE.ArrowHelper(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 0), len * 0.7, 0x4ade80, 0.55, 0.28)
    );
    const upLabel = makeTextSprite('+Y UP', '#4ade80');
    upLabel.position.set(0, len * 0.7 + 0.65, 0);
    this.axesGroup.add(upLabel);
  }

  public updateForDesign(design: AircraftDesign): number {
    disposeGroup(this.comGroup);
    disposeGroup(this.gearGroup);
    disposeGroup(this.anchorsGroup);

    // Center of Mass marker & reference bounds
    const comSphere = new THREE.Mesh(
      new THREE.SphereGeometry(0.18, 12, 12),
      new THREE.MeshBasicMaterial({ color: '#facc15', depthTest: false })
    );
    comSphere.renderOrder = 12;
    this.comGroup.add(comSphere);

    const comRing = new THREE.Mesh(
      new THREE.RingGeometry(0.32, 0.38, 24),
      new THREE.MeshBasicMaterial({ color: '#facc15', side: THREE.DoubleSide, depthTest: false })
    );
    comRing.rotation.x = Math.PI / 2;
    comRing.renderOrder = 11;
    this.comGroup.add(comRing);

    const boundsBox = new THREE.Box3(
      new THREE.Vector3(
        -design.airframe.wingspan * 0.5,
        -design.airframe.fuselageHeight * 0.5,
        -design.airframe.fuselageLength * 0.44
      ),
      new THREE.Vector3(
        design.airframe.wingspan * 0.5,
        design.airframe.fuselageHeight * 0.8 + 0.4,
        design.airframe.fuselageLength * 0.56
      )
    );
    const boxHelper = new THREE.Box3Helper(boundsBox, 0xfacc15);
    (boxHelper.material as THREE.LineBasicMaterial).transparent = true;
    (boxHelper.material as THREE.LineBasicMaterial).opacity = 0.28;
    this.comGroup.add(boxHelper);

    // Landing gear contact points & rest struts
    const gears = computeGearSpecs(design.airframe, design.flight.mass);
    let lowestY = 0;
    for (const gear of gears) {
      const contactY = gear.localAttach.y - gear.restLength - gear.wheelRadius;
      lowestY = Math.min(lowestY, contactY);

      const attachDot = new THREE.Mesh(
        new THREE.SphereGeometry(0.08, 8, 8),
        new THREE.MeshBasicMaterial({ color: '#fb923c', depthTest: false })
      );
      attachDot.position.set(gear.localAttach.x, gear.localAttach.y, gear.localAttach.z);
      attachDot.renderOrder = 10;
      this.gearGroup.add(attachDot);

      const lineGeo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(gear.localAttach.x, gear.localAttach.y, gear.localAttach.z),
        new THREE.Vector3(gear.localAttach.x, contactY, gear.localAttach.z),
      ]);
      this.gearGroup.add(
        new THREE.Line(
          lineGeo,
          new THREE.LineBasicMaterial({ color: '#fb923c', depthTest: false })
        )
      );

      const contactRing = new THREE.Mesh(
        new THREE.RingGeometry(gear.wheelRadius * 0.65, gear.wheelRadius, 18),
        new THREE.MeshBasicMaterial({ color: '#22c55e', side: THREE.DoubleSide, depthTest: false })
      );
      contactRing.rotation.x = Math.PI / 2;
      contactRing.position.set(gear.localAttach.x, contactY + 0.015, gear.localAttach.z);
      contactRing.renderOrder = 10;
      this.gearGroup.add(contactRing);
    }

    // Anchors: wingtip trail anchors & cockpit eye offset
    const tips = computeWingtipPositions(design);
    for (const tip of [tips.left, tips.right]) {
      const m = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.16, 0),
        new THREE.MeshBasicMaterial({ color: '#e879f9', depthTest: false })
      );
      m.position.set(tip.x, tip.y, tip.z);
      m.renderOrder = 11;
      this.anchorsGroup.add(m);
    }

    const eye = computeCockpitEyeOffset(design);
    const eyeMarker = new THREE.Mesh(
      new THREE.SphereGeometry(0.14, 10, 10),
      new THREE.MeshBasicMaterial({ color: '#22d3ee', depthTest: false })
    );
    eyeMarker.position.set(eye.x, eye.y, eye.z);
    eyeMarker.renderOrder = 11;
    this.anchorsGroup.add(eyeMarker);
    const eyeLabel = makeTextSprite('EYE', '#22d3ee');
    eyeLabel.position.set(eye.x, eye.y + 0.48, eye.z);
    eyeLabel.scale.set(1.1, 0.34, 1);
    this.anchorsGroup.add(eyeLabel);

    return lowestY;
  }

  public setVisibility(v: OverlayVisibility): void {
    this.axesGroup.visible = v.axes;
    this.comGroup.visible = v.com;
    this.gearGroup.visible = v.gear;
    this.anchorsGroup.visible = v.anchors;
  }

  public dispose(): void {
    disposeGroup(this.axesGroup);
    disposeGroup(this.comGroup);
    disposeGroup(this.gearGroup);
    disposeGroup(this.anchorsGroup);
  }
}
