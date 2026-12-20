// Scene, drone model, obstacles and the gate courses.

import * as THREE from 'three';

export function buildScene(renderer) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x87b8e8);
  scene.fog = new THREE.Fog(0x87b8e8, 60, 220);

  const hemi = new THREE.HemisphereLight(0xcfe6ff, 0x4a5a3a, 1.1);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xffffff, 1.5);
  sun.position.set(28, 44, 18);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const d = 60;
  sun.shadow.camera.left = -d; sun.shadow.camera.right = d;
  sun.shadow.camera.top = d; sun.shadow.camera.bottom = -d;
  sun.shadow.camera.far = 140;
  scene.add(sun);

  // ground
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(400, 400),
    new THREE.MeshStandardMaterial({ color: 0x6b8f4a, roughness: 1 })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  // field markings
  const grid = new THREE.GridHelper(200, 100, 0x88aa66, 0x7b9c5c);
  grid.position.y = 0.01;
  grid.material.opacity = 0.45;
  grid.material.transparent = true;
  scene.add(grid);

  // landing pad
  const pad = new THREE.Mesh(
    new THREE.CircleGeometry(2.2, 48),
    new THREE.MeshStandardMaterial({ color: 0x2b2f36, roughness: 0.8 })
  );
  pad.rotation.x = -Math.PI / 2;
  pad.position.y = 0.02;
  pad.receiveShadow = true;
  scene.add(pad);
  const padRing = new THREE.Mesh(
    new THREE.RingGeometry(1.75, 2.0, 48),
    new THREE.MeshBasicMaterial({ color: 0xffd34d, side: THREE.DoubleSide })
  );
  padRing.rotation.x = -Math.PI / 2;
  padRing.position.y = 0.03;
  scene.add(padRing);

  return { scene, sun };
}

export function buildDrone() {
  const group = new THREE.Group();

  const frameMat = new THREE.MeshStandardMaterial({ color: 0x23262d, roughness: 0.5, metalness: 0.3 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.1, 0.34), frameMat);
  body.castShadow = true;
  group.add(body);

  // the nose, so it is obvious which way the drone faces
  const nose = new THREE.Mesh(
    new THREE.ConeGeometry(0.07, 0.22, 12),
    new THREE.MeshStandardMaterial({ color: 0xff4d4d, roughness: 0.4 })
  );
  nose.rotation.x = Math.PI / 2;
  nose.position.set(0, 0.01, -0.26);
  nose.castShadow = true;
  group.add(nose);

  const armMat = new THREE.MeshStandardMaterial({ color: 0x2e3340, roughness: 0.6 });
  const rotors = [];
  const arms = [
    [ 0.30, -0.30, 0x4da3ff],
    [-0.30, -0.30, 0x4da3ff],
    [ 0.30,  0.30, 0xcfd6e4],
    [-0.30,  0.30, 0xcfd6e4],
  ];
  for (const [x, z, color] of arms) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.035, 0.05), armMat);
    arm.scale.set(1, 1, 1);
    const len = Math.hypot(x, z);
    const armBeam = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.03, len), armMat);
    armBeam.position.set(x / 2, 0, z / 2);
    armBeam.lookAt(new THREE.Vector3(x, 0, z));
    armBeam.castShadow = true;
    group.add(armBeam);

    const motor = new THREE.Mesh(
      new THREE.CylinderGeometry(0.045, 0.045, 0.07, 14),
      new THREE.MeshStandardMaterial({ color: 0x51596b, metalness: 0.6, roughness: 0.35 })
    );
    motor.position.set(x, 0.035, z);
    motor.castShadow = true;
    group.add(motor);

    const blade = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, 0.006, 0.035),
      new THREE.MeshStandardMaterial({ color, transparent: true, opacity: 0.85 })
    );
    blade.position.set(x, 0.08, z);
    const blade2 = blade.clone();
    blade2.rotation.y = Math.PI / 2;
    const rotorGroup = new THREE.Group();
    rotorGroup.position.set(x, 0.08, z);
    blade.position.set(0, 0, 0);
    blade2.position.set(0, 0, 0);
    rotorGroup.add(blade, blade2);
    group.add(rotorGroup);
    rotors.push({ group: rotorGroup, dir: (x * z) > 0 ? 1 : -1 });

    arm.position.set(x, 0, z);
  }

  group.userData.rotors = rotors;
  group.userData.radius = 0.42;   // collision radius
  return group;
}

/** A gate: a torus the pilot has to fly through. */
function makeGate(x, y, z, rotY = 0, radius = 1.6) {
  const g = new THREE.Group();
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(radius, 0.09, 12, 48),
    new THREE.MeshStandardMaterial({ color: 0xff8a3d, roughness: 0.5, emissive: 0x4a2000 })
  );
  ring.castShadow = true;
  g.add(ring);
  if (y - radius > 0.2) {
    const post = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.06, y - radius, 10),
      new THREE.MeshStandardMaterial({ color: 0x9aa3b2 })
    );
    post.position.y = -(y - radius) / 2 - radius + 0.0;
    post.castShadow = true;
    g.add(post);
  }
  g.position.set(x, y, z);
  g.rotation.y = rotY;
  g.userData = { type: 'gate', radius, passed: false };
  return g;
}

function makeBox(x, y, z, w, h, d, color = 0xb5603f) {
  const m = new THREE.Mesh(
    new THREE.BoxGeometry(w, h, d),
    new THREE.MeshStandardMaterial({ color, roughness: 0.85 })
  );
  m.position.set(x, y + h / 2, z);
  m.castShadow = true; m.receiveShadow = true;
  m.userData = { type: 'obstacle', half: new THREE.Vector3(w / 2, h / 2, d / 2) };
  return m;
}

function makeTree(x, z, h = 5) {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16, 0.22, h, 10),
    new THREE.MeshStandardMaterial({ color: 0x6b4a2f, roughness: 1 })
  );
  trunk.position.y = h / 2;
  trunk.castShadow = true;
  const crown = new THREE.Mesh(
    new THREE.IcosahedronGeometry(h * 0.42, 1),
    new THREE.MeshStandardMaterial({ color: 0x3e7a35, flatShading: true, roughness: 1 })
  );
  crown.position.y = h * 0.95;
  crown.castShadow = true;
  g.add(trunk, crown);
  g.position.set(x, 0, z);
  // collisions use a cylinder for the trunk plus a sphere for the crown
  g.userData = { type: 'tree', trunkR: 0.25, h, crownR: h * 0.42, crownY: h * 0.95 };
  return g;
}

export const COURSES = {
  free: {
    name: 'Free flight',
    hint: 'An open field, no tasks. Get used to throttle and tilt: take off, hover, land in the circle.',
    build: () => {
      const objects = [];
      objects.push(makeBox(-9, 0, -7, 3, 2.2, 3, 0x9a6a4a));
      objects.push(makeBox(9, 0, -12, 4, 4.5, 4, 0x8a7f6a));
      objects.push(makeTree(-14, 6, 6));
      objects.push(makeTree(13, 8, 4.5));
      objects.push(makeTree(-6, 18, 5.5));
      return { objects, gates: [] };
    },
  },
  slalom: {
    name: 'Slalom',
    hint: 'Five gates in a zigzag. Hold your altitude and enter each ring level, without roll.',
    build: () => {
      const gates = [
        makeGate(0, 2.2, -8, 0),
        makeGate(-6, 2.6, -16, 0.4),
        makeGate(6, 2.2, -24, -0.4),
        makeGate(-4, 3.4, -32, 0.2),
        makeGate(0, 2.2, -40, 0),
      ];
      const objects = [
        makeTree(-11, -12, 6), makeTree(11, -20, 5),
        makeTree(-10, -30, 5.5), makeTree(9, -36, 6),
        makeBox(4, 0, -12, 2, 3, 2), makeBox(-5, 0, -22, 2, 3.5, 2),
      ];
      return { objects, gates };
    },
  },
  canyon: {
    name: 'Corridor',
    hint: 'A narrow gap between walls, with gates at different heights. Roll has to be precise.',
    build: () => {
      const objects = [];
      for (let i = 0; i < 8; i++) {
        objects.push(makeBox(-4.5, 0, -6 - i * 5, 2, 6 + (i % 3) * 2, 4, 0x8d8477));
        objects.push(makeBox(4.5, 0, -8 - i * 5, 2, 5 + ((i + 1) % 3) * 2, 4, 0x8d8477));
      }
      const gates = [
        makeGate(0, 2.0, -10, 0, 1.4),
        makeGate(0, 4.2, -20, 0, 1.3),
        makeGate(0, 1.8, -30, 0, 1.3),
        makeGate(0, 3.6, -40, 0, 1.4),
      ];
      return { objects, gates };
    },
  },
  landing: {
    name: 'Spot landing',
    hint: 'Fly the gates, come back and touch down inside the yellow circle below 1 m/s.',
    build: () => {
      const gates = [
        makeGate(0, 3.0, -12, 0),
        makeGate(10, 3.0, -20, -1.1),
        makeGate(0, 3.0, -28, 0),
      ];
      const objects = [
        makeBox(-8, 0, -18, 5, 7, 5, 0x7f7a72),
        makeTree(8, -6, 6.5), makeTree(-12, -28, 5),
      ];
      return { objects, gates, requireLanding: true };
    },
  },
};

export class Course {
  constructor(scene, key) {
    this.scene = scene;
    this.key = key;
    this.root = new THREE.Group();
    scene.add(this.root);
    const def = COURSES[key];
    const built = def.build();
    this.objects = built.objects;
    this.gates = built.gates;
    this.requireLanding = !!built.requireLanding;
    for (const o of [...this.objects, ...this.gates]) this.root.add(o);
    this.nextGate = 0;
    this.finished = false;
    this.highlightNext();
  }

  dispose() {
    this.scene.remove(this.root);
    this.root.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose());
    });
  }

  highlightNext() {
    this.gates.forEach((g, i) => {
      const ring = g.children[0];
      if (i < this.nextGate) ring.material.color.set(0x4caf50);
      else if (i === this.nextGate) ring.material.color.set(0xffd34d);
      else ring.material.color.set(0xff8a3d);
    });
  }

  /** @returns {null|'gate'|'finish'} the event, if any */
  checkGates(prevPos, pos) {
    if (this.nextGate >= this.gates.length) return null;
    const gate = this.gates[this.nextGate];
    const n = new THREE.Vector3(0, 0, 1).applyEuler(gate.rotation);
    const toPrev = prevPos.clone().sub(gate.position).dot(n);
    const toCur = pos.clone().sub(gate.position).dot(n);
    if (Math.sign(toPrev) === Math.sign(toCur)) return null;  // the plane was not crossed
    // crossing point
    const t = toPrev / (toPrev - toCur);
    const hit = prevPos.clone().lerp(pos, t);
    const planar = hit.clone().sub(gate.position);
    planar.addScaledVector(n, -planar.dot(n));
    if (planar.length() > gate.userData.radius) return null;   // outside the ring
    gate.userData.passed = true;
    this.nextGate++;
    this.highlightNext();
    if (this.nextGate >= this.gates.length && !this.requireLanding) {
      this.finished = true;
      return 'finish';
    }
    return 'gate';
  }

  /** @returns {null|string} what was hit, if anything */
  checkCollision(pos, radius) {
    for (const o of this.objects) {
      const u = o.userData;
      if (u.type === 'obstacle') {
        const p = pos.clone().sub(o.position);
        const h = u.half;
        const dx = Math.max(Math.abs(p.x) - h.x, 0);
        const dy = Math.max(Math.abs(p.y) - h.y, 0);
        const dz = Math.max(Math.abs(p.z) - h.z, 0);
        if (Math.hypot(dx, dy, dz) < radius) return 'hit a building';
      } else if (u.type === 'tree') {
        const dxz = Math.hypot(pos.x - o.position.x, pos.z - o.position.z);
        if (pos.y < u.h && dxz < u.trunkR + radius) return 'hit a tree trunk';
        const dCrown = pos.distanceTo(new THREE.Vector3(o.position.x, u.crownY, o.position.z));
        if (dCrown < u.crownR * 0.8 + radius) return 'caught in the branches';
      }
    }
    for (const g of this.gates) {
      // hitting the ring itself: near its plane, but not through the opening
      const n = new THREE.Vector3(0, 0, 1).applyEuler(g.rotation);
      const p = pos.clone().sub(g.position);
      const along = Math.abs(p.dot(n));
      if (along > 0.2 + radius) continue;
      const planar = p.clone().addScaledVector(n, -p.dot(n)).length();
      const R = g.userData.radius;
      if (Math.abs(planar - R) < 0.12 + radius) return 'clipped a gate';
    }
    return null;
  }
}
