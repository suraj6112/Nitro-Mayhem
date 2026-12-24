import * as THREE from 'three';

// Victory animations: the winning kart shows off on the results screen (and in the
// garage preview). They move the model's rig, so the simulated kart stays put.

const smooth = (t) => t * t * (3 - 2 * t);
const tmpQuat = new THREE.Quaternion();
const pivotPoint = new THREE.Vector3();
const rotated = new THREE.Vector3();

/** Turns the rig about a point in the kart's frame (a wheel contact, an axle). */
function rotateAbout(rig, x, y, z) {
  pivotPoint.set(x, y, z);
  tmpQuat.setFromEuler(rig.rotation);
  rotated.copy(pivotPoint).applyQuaternion(tmpQuat);
  rig.position.x += pivotPoint.x - rotated.x;
  rig.position.y += pivotPoint.y - rotated.y;
  rig.position.z += pivotPoint.z - rotated.z;
}

const STYLES = {
  spin(rig, t) {
    const p = t % 2.4;
    if (p < 1) {
      const u = p;
      rig.position.y = Math.sin(Math.PI * u) * 1.2;
      rig.rotation.y = smooth(u) * Math.PI * 2;
    }
  },
  wheelie(rig, t, cfg) {
    const rise = smooth(Math.min(1, t / 0.5));
    rig.rotation.x = rise * 0.42 + Math.sin(t * 7) * 0.035 * rise;
    rotateAbout(rig, 0, cfg.wheels.y - cfg.suspension.restLength * 0.6 - cfg.wheels.radius, cfg.wheels.zRear);
  },
  bounce(rig, t) {
    rig.position.y = Math.abs(Math.sin(t * 4.2)) * 0.32;
    rig.rotation.z = Math.sin(t * 2.1) * 0.17;
    rig.rotation.x = Math.cos(t * 2.1) * 0.1;
  },
  donut(rig, t, cfg) {
    const rise = smooth(Math.min(1, t / 0.6));
    rig.rotation.y = t * 3.8 * rise;
    rig.rotation.z = 0.05 * rise;
    rotateAbout(rig, 0, 0, cfg.wheels.zFront);
  },
  flip(rig, t) {
    const p = t % 2.8;
    if (p < 1.15) {
      const u = p / 1.15;
      rig.position.y = Math.sin(Math.PI * u) * 1.5;
      rig.rotation.x = smooth(u) * Math.PI * 2;
    }
  },
};

/** Poses the rig for a victory style at time t (seconds since it started). */
export function poseVictory(rig, style, t, cfg) {
  rig.position.set(0, 0, 0);
  rig.rotation.set(0, 0, 0);
  const fn = STYLES[style];
  if (fn) fn(rig, t, cfg);
}

export function resetRig(rig) {
  rig.position.set(0, 0, 0);
  rig.rotation.set(0, 0, 0);
}
