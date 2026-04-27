/**
 * characters.js — Procedural low-poly character system
 * Teacher stands; all 8 peers are seated at desks with chairs.
 */

import * as THREE from 'three';

// ─── Peer roster ──────────────────────────────────────────────────────────
export const PEERS = [
  { name: 'Priya',  level: 'topper',    shirtColor: 0x3b82f6, state: 'ENGAGED',    col: 2, row: 2, gender: 'F' },
  { name: 'Arjun',  level: 'average',   shirtColor: 0x22c55e, state: 'ENGAGED',    col: 1, row: 0, gender: 'M' },
  { name: 'Zoe',    level: 'struggling', shirtColor: 0xef4444, state: 'DISTRACTED', col: 2, row: 0, gender: 'F' },
  { name: 'Raj',    level: 'topper',    shirtColor: 0x3b82f6, state: 'ENGAGED',    col: 0, row: 1, gender: 'M' },
  { name: 'Lena',   level: 'average',   shirtColor: 0xeab308, state: 'ENGAGED',    col: 1, row: 1, gender: 'F' },
  { name: 'Dev',    level: 'struggling', shirtColor: 0xef4444, state: 'SLEEPING',   col: 2, row: 1, gender: 'M' },
  { name: 'Sofia',  level: 'average',   shirtColor: 0xf97316, state: 'ENGAGED',    col: 0, row: 2, gender: 'F' },
  { name: 'Kai',    level: 'average',   shirtColor: 0xa855f7, state: 'DISTRACTED', col: 1, row: 2, gender: 'M' },
];

// Desk grid origin (must match room.js)
const DESK_START_X = -3;
const DESK_START_Z = -1;
const DESK_GAP_X   = 3;
const DESK_GAP_Z   = 2.8;

// seat height (chair seat surface) — desk top is at y = 0.75
const SY = 0.44;

// Colors
const SKIN  = 0xfcd5ae;
const HAIR  = [0x1a0a00, 0x3b1f00, 0x8b5e3c, 0x1c1c1c, 0x4a2c0a, 0xd4a017, 0x2b1810, 0x1a1a2e];
const PANTS = 0x1e293b;
const CHAIR = 0x7a5c38;
const LEG_M = 0x8899aa;

function m(color) { return new THREE.MeshLambertMaterial({ color, flatShading: true }); }

// ─── Standing humanoid (used only for teacher) ────────────────────────────
function buildHumanoid(shirtColor, hairColor, scene, x, y, z) {
  const group = new THREE.Group();

  // We shift all internal geometry down by 0.38 so the bottom of the legs is exactly at local Y = 0.
  // Then we scale it up by 1.6 so the total height is a realistic adult ~1.71m.

  // Torso
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.42, 0.2), m(shirtColor));
  torso.position.set(0, 0.95 - 0.38, 0);
  group.add(torso);

  // Head
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.26, 0.24), m(SKIN));
  head.position.set(0, 1.32 - 0.38, 0);
  group.add(head);

  // Hair
  const hair = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.1, 0.26), m(hairColor));
  hair.position.set(0, 1.47 - 0.38, 0);
  group.add(hair);

  // Left arm
  const leftArm = new THREE.Group();
  const leftArmMesh = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.35, 0.1), m(shirtColor));
  leftArmMesh.position.set(0, -0.175, 0);
  leftArm.add(leftArmMesh);
  leftArm.position.set(-0.22, 1.12 - 0.38, 0);
  group.add(leftArm);

  // Right arm
  const rightArm = new THREE.Group();
  const rightArmMesh = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.35, 0.1), m(shirtColor));
  rightArmMesh.position.set(0, -0.175, 0);
  rightArm.add(rightArmMesh);
  rightArm.position.set(0.22, 1.12 - 0.38, 0);
  group.add(rightArm);

  // Legs
  const leftLeg  = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.38, 0.13), m(PANTS));
  leftLeg.position.set(-0.09, 0.57 - 0.38, 0);
  group.add(leftLeg);

  const rightLeg = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.38, 0.13), m(PANTS));
  rightLeg.position.set(0.09, 0.57 - 0.38, 0);
  group.add(rightLeg);

  group.scale.set(1.6, 1.6, 1.6);
  group.position.set(x, y, z);
  scene.add(group);
  return { group, head, leftArm, rightArm, torso };
}

// ─── Seated humanoid (students) ──────────────────────────────────────────
/**
 * Builds a humanoid in sitting pose with chair.
 * Group placed at y=0 (floor level). Student faces teacher when
 * group.rotation.y = Math.PI is applied.
 * In that frame: local +z → world −z (toward teacher/desk).
 */
function buildSeatedHumanoid(shirtColor, hairColor, scene, x, z) {
  const group = new THREE.Group();

  // --- Body ---
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.42, 0.20), m(shirtColor));
  torso.position.set(0, SY + 0.21, 0);           // center = 0.65
  group.add(torso);

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.26, 0.24), m(SKIN));
  head.position.set(0, SY + 0.21 + 0.34, 0);    // 0.99
  group.add(head);

  const hair = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.10, 0.26), m(hairColor));
  hair.position.set(0, SY + 0.21 + 0.34 + 0.18, 0); // 1.17
  group.add(hair);

  // Arms — pivot at shoulder; animation angles the arm forward to rest on desk
  const leftArm = new THREE.Group();
  const lam = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.35, 0.10), m(shirtColor));
  lam.position.set(0, -0.175, 0);
  leftArm.add(lam);
  leftArm.position.set(-0.22, SY + 0.42, 0);    // shoulder y ≈ 0.86
  group.add(leftArm);

  const rightArm = new THREE.Group();
  const ram = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.35, 0.10), m(shirtColor));
  ram.position.set(0, -0.175, 0);
  rightArm.add(ram);
  rightArm.position.set(0.22, SY + 0.42, 0);
  group.add(rightArm);

  // Thighs — horizontal slab extending in local +z (toward desk/teacher in world)
  const leftThigh  = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.12, 0.36), m(PANTS));
  leftThigh.position.set(-0.09, SY - 0.06, 0.18);
  group.add(leftThigh);

  const rightThigh = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.12, 0.36), m(PANTS));
  rightThigh.position.set(0.09,  SY - 0.06, 0.18);
  group.add(rightThigh);

  // Lower legs — hanging vertically from knee
  const leftLowerLeg  = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.36, 0.13), m(PANTS));
  leftLowerLeg.position.set(-0.09, SY - 0.24, 0.35);
  group.add(leftLowerLeg);

  const rightLowerLeg = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.36, 0.13), m(PANTS));
  rightLowerLeg.position.set(0.09, SY - 0.24, 0.35);
  group.add(rightLowerLeg);

  // --- Chair ---
  // Seat pad
  const chairSeat = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.05, 0.46), m(CHAIR));
  chairSeat.position.set(0, SY - 0.02, -0.02);
  group.add(chairSeat);

  // Back rest
  const chairBack = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.40, 0.06), m(CHAIR));
  chairBack.position.set(0, SY + 0.18, -0.25);
  group.add(chairBack);

  // Four legs
  [[-0.22, 0.20], [0.22, 0.20], [-0.22, -0.22], [0.22, -0.22]].forEach(([cx, cz]) => {
    const cl = new THREE.Mesh(new THREE.BoxGeometry(0.05, SY - 0.01, 0.05), m(LEG_M));
    cl.position.set(cx, (SY - 0.01) / 2, cz);
    group.add(cl);
  });

  // Face teacher (−z world = +z local with rotation Math.PI)
  group.position.set(x, 0, z);
  group.rotation.y = Math.PI;
  scene.add(group);

  return { group, head, leftArm, rightArm, torso };
}

// ─── Build teacher ────────────────────────────────────────────────────────
export function buildTeacher(scene) {
  // Spawn the teacher at Z: -5.2 so they stand behind the teacher's desk (which is at -4.5)
  // Height is now 0 because we properly configured their internal geometry.
  const { group, head, leftArm, rightArm } = buildHumanoid(0x2d4a7a, 0x2c1810, scene, 0, 0, -5.2);
  group.name = 'teacher';

  // Jacket lapels
  const lapel = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.3, 0.22), m(0x0f2444));
  lapel.position.set(0, 0.95, 0.05);
  group.add(lapel);

  group.rotation.y = Math.PI;
  group.userData = { type: 'teacher', name: 'Professor Chen' };

  return { group, head, leftArm, rightArm, animState: 'IDLE', animTime: 0 };
}

// ─── Build peers (all seated) ─────────────────────────────────────────────
export function buildPeers(scene) {
  const peers = [];

  PEERS.forEach((p, i) => {
    const x = DESK_START_X + p.col * DESK_GAP_X;
    // Students sit BEHIND desk center (local +z = world −z when rotation.y = PI)
    // 0.55 behind desk center keeps thighs nicely under the desk top
    const z = DESK_START_Z + p.row * DESK_GAP_Z + 0.55;

    const { group, head, leftArm, rightArm, torso } = buildSeatedHumanoid(
      p.shirtColor, HAIR[i % HAIR.length], scene, x, z
    );

    group.name = `peer_${p.name}`;
    group.userData = { type: 'peer', name: p.name, level: p.level };

    peers.push({
      ...p,
      group, head, leftArm, rightArm, torso,
      animState: p.state,
      animTime:  Math.random() * Math.PI * 2,
      seated:    true,
    });
  });

  return peers;
}

// ─── Animation ────────────────────────────────────────────────────────────
export function animateCharacters(teacher, peers, t) {
  animateTeacher(teacher, t);
  peers.forEach(p => animatePeer(p, t));
}

function animateTeacher(tc, t) {
  const { group, head, leftArm, rightArm, animState } = tc;
  tc.animTime = (tc.animTime || 0) + 0.016;
  const s = tc.animTime;

  switch (animState) {
    case 'IDLE':
      group.position.y    = 0 + Math.sin(s * 1.2) * 0.008;
      head.rotation.y     = Math.sin(s * 0.5) * 0.08;
      leftArm.rotation.z  = 0;
      rightArm.rotation.z = 0;
      break;

    case 'TALKING':
      group.position.y    = 0 + Math.sin(s * 1.8) * 0.01;
      leftArm.rotation.z  = Math.sin(s * 2.5) * 0.22;
      rightArm.rotation.z = -Math.sin(s * 2.5 + 1) * 0.18;
      leftArm.rotation.x  = Math.sin(s * 1.8) * 0.12;
      head.rotation.y     = Math.sin(s * 0.8) * 0.12;
      break;

    case 'WRITING':
      group.rotation.y    = Math.PI * 0.5;
      rightArm.rotation.x = -0.6;
      rightArm.rotation.z = -0.3;
      leftArm.rotation.x  = 0;
      head.rotation.y     = 0;
      break;

    case 'POINTING':
      group.position.y    = 0 + Math.sin(s * 1.8) * 0.01;
      leftArm.rotation.x  = -0.1;
      leftArm.rotation.z  = 0.1;
      // Right arm pointing straight forward (local +z, which is world -z because rotation.y = PI)
      rightArm.rotation.x = -Math.PI / 2 + 0.2;
      rightArm.rotation.z = 0;
      head.rotation.y     = Math.sin(s * 1.2) * 0.15;
      break;

    default: break;
  }
}

// Arm tilt angle for forearms resting on desk in seated ENGAGED pose.
// Shoulder y ≈ SY + 0.42 = 0.86; desk top = 0.75; arm length = 0.35.
// cos(ARM_LEAN) = (0.86 − 0.75) / 0.35 ≈ 0.31 → angle ≈ 1.25 rad
const ARM_LEAN = 1.25;

function animatePeer(peer, t) {
  const { head, leftArm, rightArm, group, animState, seated } = peer;
  peer.animTime = (peer.animTime || 0) + 0.016;
  const s = peer.animTime;

  // Seated characters always face Math.PI (teacher direction)
  const baseGroupY = seated ? Math.PI : 0;
  const baseY      = 0; // group placed at y=0 for seated, y=0.75 for standing

  switch (animState) {
    case 'ENGAGED':
      group.rotation.x = 0;
      group.rotation.y = baseGroupY;
      head.rotation.x  = 0;
      head.rotation.y  = Math.sin(s * 0.3 + peer.animTime) * 0.04;
      group.position.y = baseY + Math.sin(s * 0.9) * (seated ? 0.002 : 0.005);
      
      // Reset vertical offsets if they were standing
      if (peer.torso) peer.torso.position.y = 0.32 + 0.32; // SY + 0.32
      head.position.y = 0.32 + 0.72; // SY + 0.72
      leftArm.position.y = 0.32 + 0.65; // SY + 0.65
      rightArm.position.y = 0.32 + 0.65; // SY + 0.65

      // Arms rest on desk in seated pose
      if (seated) {
        leftArm.rotation.x  = -ARM_LEAN;
        rightArm.rotation.x = -ARM_LEAN;
        leftArm.rotation.z  = 0;
        rightArm.rotation.z = 0;
      } else {
        leftArm.rotation.x  = 0;
        rightArm.rotation.x = 0;
      }
      break;

    case 'ANSWERING':
      group.rotation.x = 0;
      group.rotation.y = baseGroupY;
      head.rotation.x  = -0.1; // look up and forward slightly
      head.rotation.y  = Math.sin(s * 1.5) * 0.1;
      
      // Keep them fully seated so their upper body doesn't disconnect from their legs!
      if (peer.torso) peer.torso.position.y = 0.32 + 0.32; 
      head.position.y = 0.32 + 0.72; 
      leftArm.position.y = 0.32 + 0.65; 
      rightArm.position.y = 0.32 + 0.65;

      // Left arm rests on the desk
      leftArm.rotation.x  = -ARM_LEAN;
      leftArm.rotation.z  = 0;

      // Right arm shoots straight up in an eager hand raise!
      rightArm.rotation.x = Math.PI - 0.2; // roughly 160 degrees forward/up
      rightArm.rotation.z = Math.sin(s * 3) * 0.05; // slight eager waggle
      break;

    case 'DISTRACTED':
      head.rotation.y  = -0.55;
      head.rotation.x  = 0.05;
      group.rotation.x = seated ? 0 : 0.06;
      group.rotation.y = baseGroupY;
      if (seated) {
        leftArm.rotation.x  = -ARM_LEAN;
        rightArm.rotation.x = -ARM_LEAN;
      } else {
        leftArm.rotation.x  = 0;
        rightArm.rotation.x = 0;
      }
      leftArm.rotation.z  = 0;
      rightArm.rotation.z = 0;
      break;

    case 'SLEEPING':
      head.rotation.x  = 0.72;
      head.rotation.y  = 0.15;
      group.rotation.x = seated ? 0.10 : 0.15;
      group.rotation.y = baseGroupY;
      group.position.y = baseY + Math.sin(s * 0.5) * (seated ? 0.008 : 0.012);
      // Arms sprawled forward on desk when sleeping
      if (seated) {
        leftArm.rotation.x  = -ARM_LEAN - 0.18;
        rightArm.rotation.x = -ARM_LEAN - 0.18;
      } else {
        leftArm.rotation.x  = 0.4;
        rightArm.rotation.x = 0.4;
      }
      leftArm.rotation.z  = 0;
      rightArm.rotation.z = 0;
      break;

    case 'ANSWERING':
      head.rotation.x  = -0.12;
      head.rotation.y  = 0;
      group.rotation.x = seated ? 0 : -0.05;
      group.rotation.y = baseGroupY;
      group.position.y = baseY + Math.sin(s * 1.5) * (seated ? 0.003 : 0.006);
      // Left arm still on desk; right arm raised
      if (seated) {
        leftArm.rotation.x = -ARM_LEAN;
        leftArm.rotation.z = 0;
      }
      rightArm.rotation.z = -1.15;
      rightArm.rotation.x = seated ? 0.2 : -0.3;
      break;

    default: break;
  }
}

// ─── State setters ────────────────────────────────────────────────────────

export function setPeerState(peer, newState) {
  peer.head.rotation.set(0, 0, 0);
  // Preserve the facing direction for seated peers
  peer.group.rotation.set(0, peer.seated ? Math.PI : 0, 0);
  peer.leftArm.rotation.set(0, 0, 0);
  peer.rightArm.rotation.set(0, 0, 0);
  peer.animState = newState;
  peer.state     = newState;
}

export function setTeacherState(teacher, newState) {
  if (newState !== 'WRITING') {
    teacher.group.rotation.y = Math.PI;
  }
  teacher.animState = newState;
}
