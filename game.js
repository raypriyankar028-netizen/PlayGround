import * as THREE from './vendor/three.module.js';

const canvas = document.querySelector('#world');
const minimap = document.querySelector('#minimap');
const ctx = minimap?.getContext('2d');
const errorPanel = document.querySelector('#errorPanel');

let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
} catch (error) {
  errorPanel.hidden = false;
  throw error;
}
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.8));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xa9c3c5);
scene.fog = new THREE.FogExp2(0xadc4c2, 0.00048);

const camera = new THREE.PerspectiveCamera(54, innerWidth / innerHeight, 0.1, 2600);

const hemi = new THREE.HemisphereLight(0xdaf1ff, 0x52623d, 2.1);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffe7bd, 3.2);
sun.position.set(-350, 540, -220);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -180; sun.shadow.camera.right = 180;
sun.shadow.camera.top = 180; sun.shadow.camera.bottom = -180;
sun.shadow.camera.near = 1; sun.shadow.camera.far = 1100;
sun.shadow.bias = -0.00018;
scene.add(sun);

const WORLD = 1600;
const SEA_LEVEL = -16;
const roadCurve = new THREE.CatmullRomCurve3([
  new THREE.Vector3(-650, 0, -420), new THREE.Vector3(-430, 0, -300),
  new THREE.Vector3(-240, 0, -390), new THREE.Vector3(-70, 0, -250),
  new THREE.Vector3(90, 0, -80), new THREE.Vector3(210, 0, 80),
  new THREE.Vector3(350, 0, 250), new THREE.Vector3(520, 0, 380)
]);

function terrainHeight(x, z) {
  const mountainBase = 120 * Math.exp(-((x + 610) ** 2 + (z - 160) ** 2) / 150000)
    + 95 * Math.exp(-((x - 430) ** 2 + (z + 440) ** 2) / 110000)
    + 55 * Math.exp(-((x - 180) ** 2 + (z - 520) ** 2) / 90000);
  const coast = -Math.max(0, x - 360) * 0.12;
  const roadX = roadCurve.getPointAt(THREE.MathUtils.clamp((z + 420) / 800, 0, 1)).x;
  const distRoad = Math.abs(x - roadX);
  const smoothing = THREE.MathUtils.smoothstep(distRoad, 18, 48);
  const detail = (Math.sin(x * 0.018) * Math.cos(z * 0.014) + Math.sin((x + z) * 0.038) * 0.35) * 5;
  return Math.max(SEA_LEVEL + 1, coast + mountainBase + detail * smoothing - 8);
}

const terrainGeo = new THREE.PlaneGeometry(WORLD, WORLD, 160, 160);
terrainGeo.rotateX(-Math.PI / 2);
const pos = terrainGeo.attributes.position;
for (let i = 0; i < pos.count; i++) {
  pos.setY(i, terrainHeight(pos.getX(i), pos.getZ(i)));
}
terrainGeo.computeVertexNormals();
const terrainMat = new THREE.MeshStandardMaterial({ color: 0x65764a, roughness: 0.94, metalness: 0 });
const terrain = new THREE.Mesh(terrainGeo, terrainMat);
terrain.receiveShadow = true;
scene.add(terrain);

// Sea / lake
const seaGeo = new THREE.CircleGeometry(650, 96);
seaGeo.rotateX(-Math.PI / 2);
const seaMat = new THREE.MeshPhysicalMaterial({ color: 0x668f96, roughness: 0.16, metalness: 0.08, transparent: true, opacity: 0.82, clearcoat: 0.5 });
const sea = new THREE.Mesh(seaGeo, seaMat);
sea.position.set(690, SEA_LEVEL, -180);
sea.receiveShadow = true;
scene.add(sea);

// River follows a winding valley
const riverPoints = [
  new THREE.Vector3(-90, 0, -650), new THREE.Vector3(-60, 0, -430),
  new THREE.Vector3(20, 0, -180), new THREE.Vector3(130, 0, 80),
  new THREE.Vector3(260, 0, 300), new THREE.Vector3(430, 0, 520)
];
const riverCurve = new THREE.CatmullRomCurve3(riverPoints);
const riverFrames = riverCurve.computeFrenetFrames(90, false);
const riverGeo = new THREE.BufferGeometry();
const riverVerts = [], riverUV = [], riverIndices = [];
for (let i = 0; i <= 90; i++) {
  const t = i / 90, p = riverCurve.getPointAt(t), side = riverFrames.normals[i];
  const width = 8 + 17 * t;
  for (const s of [-1, 1]) {
    const x = p.x + side.x * width * s, z = p.z + side.z * width * s;
    riverVerts.push(x, terrainHeight(x, z) + 1.2, z); riverUV.push(t, s * 0.5 + 0.5);
  }
  if (i < 90) {
    const n = i * 2; riverIndices.push(n, n + 1, n + 2, n + 1, n + 3, n + 2);
  }
}
riverGeo.setAttribute('position', new THREE.Float32BufferAttribute(riverVerts, 3));
riverGeo.setAttribute('uv', new THREE.Float32BufferAttribute(riverUV, 2));
riverGeo.setIndex(riverIndices); riverGeo.computeVertexNormals();
const river = new THREE.Mesh(riverGeo, new THREE.MeshPhysicalMaterial({ color: 0x568d91, roughness: 0.12, metalness: 0.12, transparent: true, opacity: 0.84 }));
scene.add(river);

// Road ribbon
function makeRibbon(curve, width, yOffset, material) {
  const segments = 180, verts = [], indices = [], uvs = [];
  const frames = curve.computeFrenetFrames(segments, false);
  for (let i = 0; i <= segments; i++) {
    const t = i / segments, p = curve.getPointAt(t), side = frames.normals[i];
    for (const s of [-1, 1]) {
      const x = p.x + side.x * width * s, z = p.z + side.z * width * s;
      verts.push(x, terrainHeight(x, z) + yOffset, z); uvs.push(t, s * 0.5 + 0.5);
    }
    if (i < segments) { const n = i * 2; indices.push(n, n + 1, n + 2, n + 1, n + 3, n + 2); }
  }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); geo.setIndex(indices); geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, material); mesh.receiveShadow = true; scene.add(mesh); return mesh;
}
makeRibbon(roadCurve, 9, 1.25, new THREE.MeshStandardMaterial({ color: 0x343936, roughness: 0.94 }));

// road markings
for (let i = 8; i < 170; i += 10) {
  const t = i / 180, p = roadCurve.getPointAt(t);
  const mark = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.12, 0.18), new THREE.MeshBasicMaterial({ color: 0xdedbc4 }));
  mark.position.set(p.x, terrainHeight(p.x, p.z) + 1.5, p.z); mark.rotation.y = roadCurve.getTangentAt(t).angleTo(new THREE.Vector3(0, 0, 1));
  scene.add(mark);
}

// Rocks and trees
const rockGeo = new THREE.IcosahedronGeometry(1, 1);
const rockMat = new THREE.MeshStandardMaterial({ color: 0x777963, roughness: 1 });
for (let i = 0; i < 90; i++) {
  const x = (Math.random() - 0.5) * 1450, z = (Math.random() - 0.5) * 1450;
  if (Math.abs(x - 690) < 500 && z < 500) continue;
  const rock = new THREE.Mesh(rockGeo, rockMat);
  const s = 2 + Math.random() * 8; rock.scale.set(s * 1.4, s * (0.5 + Math.random()), s); rock.position.set(x, terrainHeight(x, z) + s * 0.35, z); rock.rotation.set(Math.random(), Math.random(), Math.random()); rock.castShadow = true; rock.receiveShadow = true; scene.add(rock);
}

const trunkGeo = new THREE.CylinderGeometry(0.35, 0.55, 4.2, 7);
const crownGeo = new THREE.ConeGeometry(3.2, 8.5, 8);
const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4b3928, roughness: 1 });
const crownMat = new THREE.MeshStandardMaterial({ color: 0x31543a, roughness: 1 });
for (let i = 0; i < 260; i++) {
  const x = (Math.random() - 0.5) * 1450, z = (Math.random() - 0.5) * 1450;
  const y = terrainHeight(x, z);
  if (y < 0 || Math.abs(x - 690) < 520 || Math.abs(z) > 700) continue;
  const group = new THREE.Group();
  const trunk = new THREE.Mesh(trunkGeo, trunkMat); trunk.position.y = 2.1; trunk.castShadow = true;
  const crown = new THREE.Mesh(crownGeo, crownMat); crown.position.y = 6.2; crown.castShadow = true;
  group.add(trunk, crown); group.position.set(x, y, z);
  const s = 0.65 + Math.random() * 1.15; group.scale.setScalar(s); group.rotation.y = Math.random() * Math.PI; scene.add(group);
}

// Procedural car
const car = new THREE.Group();
const paint = new THREE.MeshPhysicalMaterial({ color: 0x1d5f78, metalness: 0.72, roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.12 });
const dark = new THREE.MeshStandardMaterial({ color: 0x111718, roughness: 0.32, metalness: 0.25 });
const glass = new THREE.MeshPhysicalMaterial({ color: 0x172b32, roughness: 0.08, metalness: 0.35, transparent: true, opacity: 0.82 });

function box(size, position, material) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(...size), material); m.position.set(...position); m.castShadow = true; m.receiveShadow = true; car.add(m); return m;
}
box([4.2, 0.75, 2.05], [0, 0.95, 0], paint);
box([2.15, 0.7, 1.92], [-0.15, 1.55, 0], paint);
box([1.25, 0.65, 1.82], [-1.05, 1.47, 0], glass);
box([1.15, 0.55, 1.82], [0.72, 1.48, 0], glass);
box([0.15, 0.18, 1.96], [2.13, 0.92, 0], new THREE.MeshStandardMaterial({ color: 0x161b1b, roughness: 0.3 }));
// lights
for (const z of [-0.72, 0.72]) {
  box([0.08, 0.16, 0.34], [2.14, 1.05, z], new THREE.MeshStandardMaterial({ color: 0xe8f0d1, emissive: 0xbdd6c5, emissiveIntensity: 1.5 }));
}

const wheels = [];
for (const x of [-1.35, 1.35]) for (const z of [-1.02, 1.02]) {
  const w = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.48, 0.28, 18), dark); w.rotation.x = Math.PI / 2; w.position.set(x, 0.48, z); w.castShadow = true; car.add(w); wheels.push(w);
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.295, 12), new THREE.MeshStandardMaterial({ color: 0x9ba09a, metalness: 0.8, roughness: 0.25 })); rim.rotation.x = Math.PI / 2; rim.position.copy(w.position); car.add(rim);
}
car.position.set(-390, 42, -310); car.rotation.y = Math.PI * 0.12; scene.add(car);

const state = { speed: 0, steering: 0, throttle: 0, brake: 0, handbrake: false, yaw: car.rotation.y, cameraMode: 0 };
const keys = {};
addEventListener('keydown', e => { keys[e.code] = true; if (e.code === 'KeyR') resetCar(); if (e.code === 'KeyC') state.cameraMode = (state.cameraMode + 1) % 3; });
addEventListener('keyup', e => { keys[e.code] = false; });

document.querySelectorAll('[data-control]').forEach(button => {
  const control = button.dataset.control;
  const on = e => { e.prevent.prevent(); keys[control] = true; };
  const off = e => { keys[control] = false; };
  button.addEventListener('pointerdown', on); button.addEventListener('pointerup', off); button.addEventListener('pointercancel', off);
});

document.querySelector('#resetBtn')?.addEventListener('click', resetCar);
const soundBtn = document.querySelector('#soundBtn');
let audioCtx, engineOsc, engineGain;
soundBtn?.addEventListener('click', () => {
  if (!audioCtx) {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    engineOsc = audioCtx.createOscillator(); engineGain = audioCtx.createGain(); engineOsc.type = 'sawtooth'; engineOsc.frequency.value = 55; engineGain.gain.value = 0.025; engineOsc.connect(engineGain).connect(audioCtx.destination); engineOsc.start();
  } else if (audioCtx.state === 'suspended') audioCtx.resume();
  else audioCtx.suspend();
});

function resetCar() {
  car.position.set(-390, terrainHeight(-390, -310) + 1.5, -310); car.rotation.set(0, Math.PI * 0.12, 0); state.speed = 0; state.yaw = car.rotation.y; showToast('Vehicle reset');
}

let toastTimer;
function showToast(text) { const toast = document.querySelector('#toast'); if (!toast) return; toast.innerHTML = text + ' <span>·</span> The whole map is yours'; toast.classList.remove('hide'); clearTimeout(toastTimer); toastTimer = setTimeout(() => toast.classList.add('hide'), 3200); }

function updatePhysics(dt) {
  const throttle = (keys.KeyW || keys.ArrowUp || keys.throttle) ? 1 : 0;
  const brake = (keys.KeyS || keys.ArrowDown || keys.brake) ? 1 : 0;
  const left = keys.KeyA || keys.ArrowLeft || keys.left;
  const right = keys.KeyD || keys.ArrowRight || keys.right;
  state.handbrake = !!keys.Space;
  const steerTarget = (right ? 1 : 0) - (left ? 1 : 0);
  state.steering = THREE.MathUtils.lerp(state.steering, steerTarget, Math.min(1, dt * 5));

  const speedMps = state.speed;
  if (throttle) state.speed += 18 * dt * (1 - Math.max(0, Math.abs(state.speed) - 28) / 55);
  if (brake) {
    if (state.speed > 1) state.speed -= 28 * dt;
    else state.speed -= 12 * dt;
  }
  if (!throttle && !brake) state.speed *= Math.pow(0.985, dt * 60);
  if (state.handbrake) state.speed *= Math.pow(0.965, dt * 60);
  state.speed = THREE.MathUtils.clamp(state.speed, -9, 38);

  const steerGrip = state.handbrake ? 0.018 : 0.032;
  state.yaw += state.steering * steerGrip * (speedMps / 8 + 1) * dt * 60;
  car.rotation.y = state.yaw;
  car.position.x += Math.sin(state.yaw) * state.speed * dt;
  car.position.z += Math.cos(state.yaw) * state.speed * dt;
  car.position.x = THREE.MathUtils.clamp(car.position.x, -760, 760);
  car.position.z = THREE.MathUtils.clamp(car.position.z, -760, 760);

  const ground = terrainHeight(car.position.x, car.position.z);
  car.position.y = THREE.MathUtils.lerp(car.position.y, ground + 0.75, Math.min(1, dt * 8));
  const front = new THREE.Vector3(Math.sin(state.yaw) * 2, 0, Math.cos(state.yaw) * 2).add(car.position);
  const rear = new THREE.Vector3(-Math.sin(state.yaw) * 2, 0, -Math.cos(state.yaw) * 2).add(car.position);
  const pitch = Math.atan2(terrainHeight(front.x, front.z) - terrainHeight(rear.x, rear.z), 4);
  car.rotation.x = THREE.MathUtils.lerp(car.rotation.x, pitch, Math.min(1, dt * 6));

  wheels.forEach((w, i) => { w.rotation.z -= state.speed * dt * 2; if (i < 2) w.rotation.y = state.steering * 0.32; });
  if (engineOsc) engineOsc.frequency.setTargetAtTime(55 + Math.abs(state.speed) * 4.2, audioCtx.currentTime, 0.08);

  const kmh = Math.round(Math.abs(state.speed) * 3.6);
  document.querySelector('#speed').textContent = String(kmh).padStart(3, '0');
  document.querySelector('#speedBar').style.width = `${Math.min(100, kmh / 1.38)}%`;
  document.querySelector('#gear').textContent = kmh < 8 ? '1' : kmh < 32 ? '2' : kmh < 58 ? '3' : kmh < 88 ? '4' : kmh < 118 ? '5' : '6';
  document.querySelector('#driveStatus').textContent = state.handbrake ? 'HANDBRAKE' : Math.abs(state.speed) > 1 ? 'DRIVING' : 'ENGINE READY';
}

let cameraLook = car.position.clone();
function updateCamera(dt) {
  let desired, look;
  if (state.cameraMode === 1) {
    desired = car.position.clone().add(new THREE.Vector3(0, 5, 0)); look = car.position.clone().add(new THREE.Vector3(Math.sin(state.yaw) * 30, 1, Math.cos(state.yaw) * 30));
  } else if (state.cameraMode === 2) {
    desired = car.position.clone().add(new THREE.Vector3(Math.sin(state.yaw) * 8, 3.2, Math.cos(state.yaw) * 8)); look = car.position.clone().add(new THREE.Vector3(Math.sin(state.yaw) * 18, 1.5, Math.cos(state.yaw) * 18));
  } else {
    desired = car.position.clone().add(new THREE.Vector3(-Math.sin(state.yaw) * 12, 5.5, -Math.cos(state.yaw) * 12)); look = car.position.clone().add(new THREE.Vector3(Math.sin(state.yaw) * 5, 1.2, Math.cos(state.yaw) * 5));
  }
  const ground = terrainHeight(desired.x, desired.z); if (desired.y < ground + 2) desired.y = ground + 2;
  camera.position.lerp(desired, 1 - Math.pow(0.002, dt)); cameraLook.lerp(look, 1 - Math.pow(0.001, dt)); camera.lookAt(cameraLook);
  sun.position.set(car.position.x - 350, car.position.y + 540, car.position.z - 220); sun.target.position.copy(car.position); scene.add(sun.target);
}

function drawMinimap() {
  if (!ctx) return;
  const w = minimap.width, h = minimap.height; ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(58,76,68,.78)'; ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = 'rgba(220,236,208,.35)'; ctx.lineWidth = 1;
  for (let i = 0; i < w; i += 30) { ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, h); ctx.stroke(); }
  ctx.strokeStyle = 'rgba(238,235,207,.7)'; ctx.lineWidth = 5; ctx.beginPath();
  roadCurve.getPoints(80).forEach((p, i) => { const x = (p.x + 800) / 1600 * w, y = (p.z + 800) / 1600 * h; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.stroke();
  ctx.fillStyle = '#d9f09e'; ctx.beginPath(); ctx.arc((car.position.x + 800) / 1600 * w, (car.position.z + 800) / 1600 * h, 3.5, 0, Math.PI * 2); ctx.fill();
}

addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); renderer.setPixelRatio(Math.min(devicePixelRatio, 1.8)); });

let last = performance.now();
function animate(now) {
  const dt = Math.min(0.033, (now - last) / 1000); last = now;
  updatePhysics(dt); updateCamera(dt); drawMinimap();
  sea.position.y = SEA_LEVEL + Math.sin(now * 0.001) * 0.12;
  river.material.opacity = 0.82 + Math.sin(now * 0.0015) * 0.03;
  renderer.render(scene, camera);
  requestAnimationFrame(animate);
}

resetCar();
requestAnimationFrame(animate);
setTimeout(() => showToast('Take the scenic route'), 600);
