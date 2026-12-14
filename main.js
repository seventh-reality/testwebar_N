import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.170.0/+esm';
import { OrbitControls } from 'https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/controls/OrbitControls.js/+esm';
import { GLTFLoader } from 'https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/loaders/GLTFLoader.js/+esm';

const container = document.getElementById('canvas-container');
const modeBadge = document.getElementById('mode-badge');
const animBadge = document.getElementById('anim-badge');
const toastEl = document.getElementById('toast');

const ui3d = document.getElementById('ui-3d');
const btn3dPlay = document.getElementById('btn-3d-play');
const btn3dNext = document.getElementById('btn-3d-next');
const btn3dReset = document.getElementById('btn-3d-reset');
const startArBtn = document.getElementById('start-ar-btn');
const iosArLink = document.getElementById('ios-ar-link');

const arOverlay = document.getElementById('ar-overlay');
const arInstruction = document.getElementById('ar-instruction');
const arAnimBtn = document.getElementById('ar-anim-btn');
const exitArBtn = document.getElementById('exit-ar-btn');

function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.style.display = 'block';
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => {
    toastEl.style.display = 'none';
  }, 3500);
}

const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
if (isIOS) {
  startArBtn.style.display = 'none';
  iosArLink.style.display = 'inline-flex';
}

const scene = new THREE.Scene();

const camera = new THREE.PerspectiveCamera(
  60,
  window.innerWidth / window.innerHeight,
  0.01,
  40
);
camera.position.set(0, 1.1, 2.4);

const renderer = new THREE.WebGLRenderer({
  antialias: true,
  alpha: true,
  powerPreference: 'high-performance'
});
renderer.setClearColor(0x000000, 0);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.xr.enabled = true;
container.appendChild(renderer.domElement);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.target.set(0, 0.4, 0);

const hemiLight = new THREE.HemisphereLight(0xffffff, 0x445566, 1.4);
hemiLight.position.set(0, 4, 0);
scene.add(hemiLight);

const dirLight = new THREE.DirectionalLight(0xffffff, 2.0);
dirLight.position.set(2, 5, 3);
scene.add(dirLight);

const reticleGeo = new THREE.RingGeometry(0.11, 0.14, 32).rotateX(-Math.PI / 2);
const reticleMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee, side: THREE.DoubleSide });
const reticle = new THREE.Mesh(reticleGeo, reticleMat);
reticle.matrixAutoUpdate = false;
reticle.visible = false;
scene.add(reticle);

let model = null;
let mixer = null;
let actions = [];
let currentActionIndex = 0;
let isPlaying = false;
let ballPlacedInAR = false;
const clock = new THREE.Clock();

function syncAnimUI() {
  if (!actions.length) {
    animBadge.textContent = 'Anim: None in GLB';
    arAnimBtn.textContent = 'No Animation';
    btn3dPlay.textContent = 'No Anim';
    return;
  }

  const clipName = actions[currentActionIndex].getClip().name || `Anim ${currentActionIndex + 1}`;
  animBadge.textContent = `Anim: ${clipName}`;

  if (isPlaying) {
    btn3dPlay.textContent = '⏸ Pause Anim';
    btn3dPlay.classList.add('active');
    arAnimBtn.textContent = '⏸ Pause Animation';
    arAnimBtn.classList.add('playing');
    if (renderer.xr.isPresenting && ballPlacedInAR) {
      arInstruction.textContent = '✨ Ball animating! Tap ball or button';
    }
  } else {
    btn3dPlay.textContent = '▶ Play Anim';
    btn3dPlay.classList.remove('active');
    arAnimBtn.textContent = '▶ Play Animation';
    arAnimBtn.classList.remove('playing');
    if (renderer.xr.isPresenting && ballPlacedInAR) {
      arInstruction.textContent = '👆 Click the button or touch the ball';
    }
  }
}

function setAnimationState(play, restart = false) {
  if (!actions.length || !mixer) return;

  actions.forEach((act, idx) => {
    if (idx !== currentActionIndex) {
      act.stop();
    }
  });

  const activeAction = actions[currentActionIndex];
  activeAction.enabled = true;
  activeAction.setLoop(THREE.LoopRepeat, Infinity);

  if (restart) {
    activeAction.reset();
  }

  if (play) {
    activeAction.paused = false;
    activeAction.play();
    isPlaying = true;
  } else {
    activeAction.paused = true;
    isPlaying = false;
  }

  syncAnimUI();
}

function toggleAnimation() {
  if (!actions.length) {
    showToast('ball.glb lo animation ledu');
    return;
  }
  setAnimationState(!isPlaying, !isPlaying);
}

const loader = new GLTFLoader();
loader.load(
  './assets/ball.glb',
  (gltf) => {
    model = gltf.scene;

    const box = new THREE.Box3().setFromObject(model);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    const maxDim = Math.max(size.x, size.y, size.z) || 1;
    const scaleFactor = 0.65 / maxDim;
    model.scale.setScalar(scaleFactor);

    model.position.set(
      -center.x * scaleFactor,
      -box.min.y * scaleFactor,
      -center.z * scaleFactor
    );

    scene.add(model);

    if (gltf.animations && gltf.animations.length > 0) {
      mixer = new THREE.AnimationMixer(model);
      actions = gltf.animations.map((clip) => mixer.clipAction(clip));
      currentActionIndex = 0;
    }

    setAnimationState(false, true);
    syncAnimUI();
  },
  undefined,
  (err) => {
    console.error(err);
    showToast('Failed to load ./assets/ball.glb');
  }
);

btn3dPlay.addEventListener('click', () => toggleAnimation());

btn3dNext.addEventListener('click', () => {
  if (!actions.length) return;
  currentActionIndex = (currentActionIndex + 1) % actions.length;
  setAnimationState(true, true);
});

btn3dReset.addEventListener('click', () => {
  if (!model) return;
  model.position.set(0, 0, 0);
  model.scale.setScalar(1);
  const box = new THREE.Box3().setFromObject(model);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);
  const maxDim = Math.max(size.x, size.y, size.z) || 1;
  const s = 0.65 / maxDim;
  model.scale.setScalar(s);
  model.position.set(-center.x * s, -box.min.y * s, -center.z * s);
  camera.position.set(0, 1.1, 2.4);
  controls.target.set(0, 0.4, 0);
  controls.update();
});

const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();

function hitTestBallAtScreenPoint(clientX, clientY) {
  if (!model) return false;
  const rect = renderer.domElement.getBoundingClientRect();
  pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;

  const activeCam = renderer.xr.isPresenting ? renderer.xr.getCamera() : camera;
  raycaster.setFromCamera(pointer, activeCam);
  const hits = raycaster.intersectObject(model, true);
  return hits.length > 0;
}

renderer.domElement.addEventListener('pointerdown', (e) => {
  if (!model) return;

  if (renderer.xr.isPresenting) {
    if (ballPlacedInAR && hitTestBallAtScreenPoint(e.clientX, e.clientY)) {
      toggleAnimation();
    }
    return;
  }

  if (hitTestBallAtScreenPoint(e.clientX, e.clientY)) {
    toggleAnimation();
  }
});

['click', 'pointerup'].forEach((evtName) => {
  arAnimBtn.addEventListener(evtName, (e) => {
    e.stopPropagation();
    e.preventDefault();
    if (!ballPlacedInAR && reticle.visible && model) {
      placeBallAtReticle();
    }
    toggleAnimation();
  });
});

arAnimBtn.addEventListener('beforexrselect', (e) => {
  e.preventDefault();
});

let currentSession = null;
let hitTestSource = null;
let hitTestSourceRequested = false;

function placeBallAtReticle() {
  if (!model || !reticle.visible) return;
  model.position.setFromMatrixPosition(reticle.matrix);
  model.quaternion.setFromRotationMatrix(reticle.matrix);
  model.scale.setScalar(0.35);
  model.visible = true;
  ballPlacedInAR = true;
  reticle.visible = false;
  arInstruction.textContent = '👆 Click the button or touch the ball';
}

const controller = renderer.xr.getController(0);
controller.addEventListener('select', () => {
  if (!renderer.xr.isPresenting || !model) return;

  if (!ballPlacedInAR && reticle.visible) {
    placeBallAtReticle();
  } else if (ballPlacedInAR) {
    toggleAnimation();
  }
});
scene.add(controller);

async function ensureCameraPermission() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return true;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
    stream.getTracks().forEach((t) => t.stop());
    return true;
  } catch (err) {
    console.warn('Camera permission check:', err);
    return false;
  }
}

startArBtn.addEventListener('click', async () => {
  if (!navigator.xr) {
    showToast('Ee browser lo WebXR ledu. Android Chrome try cheyyi.');
    return;
  }

  const supported = await navigator.xr.isSessionSupported('immersive-ar').catch(() => false);
  if (!supported) {
    showToast('Ee device lo WebXR immersive-ar support ledu.');
    return;
  }

  const camOk = await ensureCameraPermission();
  if (!camOk) {
    showToast('Camera permission allow cheyyi mama!');
    return;
  }

  try {
    const session = await navigator.xr.requestSession('immersive-ar', {
      requiredFeatures: ['hit-test'],
      optionalFeatures: ['dom-overlay'],
      domOverlay: { root: document.body }
    });

    currentSession = session;
    renderer.xr.setSession(session);

    document.documentElement.classList.add('xr-active');
    ui3d.classList.add('hidden');
    arOverlay.classList.add('active');
    modeBadge.textContent = 'AR Mode';

    ballPlacedInAR = false;
    hitTestSourceRequested = false;
    hitTestSource = null;
    reticle.visible = false;
    if (model) {
      model.visible = false;
    }
    setAnimationState(false, true);
    arInstruction.textContent = '🔍 Move phone to scan floor, then tap';

    session.addEventListener('end', () => {
      currentSession = null;
      hitTestSource = null;
      hitTestSourceRequested = false;
      reticle.visible = false;

      document.documentElement.classList.remove('xr-active');
      arOverlay.classList.remove('active');
      ui3d.classList.remove('hidden');
      modeBadge.textContent = '3D Mode';

      if (model) {
        model.visible = true;
        model.quaternion.identity();
        const box = new THREE.Box3().setFromObject(model);
        const size = new THREE.Vector3();
        const center = new THREE.Vector3();
        box.getSize(size);
        box.getCenter(center);
        const maxDim = Math.max(size.x, size.y, size.z) || 1;
        const s = 0.65 / maxDim;
        model.scale.setScalar(s);
        model.position.set(-center.x * s, -box.min.y * s, -center.z * s);
      }
      setAnimationState(false, true);
    });
  } catch (err) {
    console.error(err);
    document.documentElement.classList.remove('xr-active');
    showToast('AR session start avvaledhu.');
  }
});

exitArBtn.addEventListener('click', async (e) => {
  e.stopPropagation();
  if (currentSession) {
    await currentSession.end().catch(() => {});
  }
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

renderer.setAnimationLoop((timestamp, frame) => {
  const delta = clock.getDelta();
  if (mixer) {
    mixer.update(delta);
  }

  if (renderer.xr.isPresenting && frame) {
    const referenceSpace = renderer.xr.getReferenceSpace();
    const session = renderer.xr.getSession();

    if (!hitTestSourceRequested && session) {
      session.requestReferenceSpace('viewer').then((viewerSpace) => {
        session.requestHitTestSource({ space: viewerSpace }).then((source) => {
          hitTestSource = source;
        });
      });
      hitTestSourceRequested = true;
    }

    if (hitTestSource && !ballPlacedInAR) {
      const hitTestResults = frame.getHitTestResults(hitTestSource);
      if (hitTestResults.length > 0) {
        const hit = hitTestResults[0];
        const pose = hit.getPose(referenceSpace);
        if (pose) {
          reticle.visible = true;
          reticle.matrix.fromArray(pose.transform.matrix);
        }
      } else {
        reticle.visible = false;
      }
    }
  } else {
    controls.update();
  }

  renderer.render(scene, camera);
});
