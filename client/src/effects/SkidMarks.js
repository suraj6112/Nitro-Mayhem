import * as THREE from 'three';

/**
 * Tyre marks as a ring buffer of quads in one mesh. The oldest marks are
 * overwritten once the buffer is full, so memory use is fixed.
 */
export class SkidMarks {
  constructor(scene, maxSegments, trackCount = 4) {
    this.max = maxSegments;
    this.next = 0;
    this.used = 0;
    this.positions = new Float32Array(maxSegments * 6 * 3);
    this.geometry = new THREE.BufferGeometry();
    this.attr = new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('position', this.attr);
    this.geometry.setDrawRange(0, 0);
    this.material = new THREE.MeshBasicMaterial({
      color: '#05060c', transparent: true, opacity: 0.55, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    });
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.name = 'skid-marks';
    scene.add(this.mesh);
    this.tracks = Array.from({ length: trackCount }, () => null);
    this.dir = new THREE.Vector3();
    this.side = new THREE.Vector3();
    this.p = new THREE.Vector3();
    this.n = new THREE.Vector3();
  }

  /** Extends the mark of one wheel. Pass active = false to lift the tyre and break the mark. */
  add(track, contact, normal, active, width = 0.3) {
    if (!active) {
      this.tracks[track] = null;
      return;
    }
    this.n.set(normal.x, normal.y, normal.z);
    this.p.set(contact.x, contact.y, contact.z).addScaledVector(this.n, 0.015);
    const last = this.tracks[track];
    if (!last) {
      this.tracks[track] = { p: this.p.clone(), left: null, right: null };
      return;
    }
    const dist = last.p.distanceTo(this.p);
    if (dist < 0.3) return;
    if (dist > 3) {
      // Teleport or a big jump: start a fresh mark
      this.tracks[track] = { p: this.p.clone(), left: null, right: null };
      return;
    }
    this.dir.copy(this.p).sub(last.p).normalize();
    this.side.crossVectors(this.dir, this.n).normalize().multiplyScalar(width / 2);
    const left = this.p.clone().sub(this.side);
    const right = this.p.clone().add(this.side);
    const lastLeft = last.left || last.p.clone().sub(this.side);
    const lastRight = last.right || last.p.clone().add(this.side);
    this.writeQuad(lastLeft, lastRight, right, left);
    this.tracks[track] = { p: this.p.clone(), left, right };
  }

  writeQuad(a, b, c, d) {
    const o = this.next * 18;
    const pts = [a, b, c, a, c, d];
    for (let i = 0; i < 6; i++) {
      this.positions[o + i * 3] = pts[i].x;
      this.positions[o + i * 3 + 1] = pts[i].y;
      this.positions[o + i * 3 + 2] = pts[i].z;
    }
    this.attr.addUpdateRange(o, 18);
    this.attr.needsUpdate = true;
    this.next = (this.next + 1) % this.max;
    this.used = Math.min(this.max, this.used + 1);
    this.geometry.setDrawRange(0, this.used * 6);
  }

  clear() {
    this.next = 0;
    this.used = 0;
    this.tracks.fill(null);
    this.geometry.setDrawRange(0, 0);
  }

  dispose() {
    this.mesh.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
  }
}
