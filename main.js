import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.170.0/+esm';
import { OrbitControls } from 'https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/controls/OrbitControls.js/+esm';
import { GLTFLoader } from 'https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/loaders/GLTFLoader.js/+esm';

const xrRoot = document.getElementById('xr-root');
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
  if (!toastEl) return;
  toastEl.textContent = msg;
  toastEl.style.display = 'block';
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => {
    toastEl.style.display = 'none';
  }, 3600);
}

// iOS AR Quick Look setup + banner tap listener
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
if (isIOS && iosArLink) {
  if (startArBtn) startArBtn.style.display = 'none';
  iosArLink.style.display = 'inline-flex';

  const quickLookHref =
    './assets/ball.usdz' +
    '#callToAction=' + encodeURIComponent('Toggle Animation') +
    '&checkoutTitle=' + encodeURIComponent('3D Ball WebAR') +
    '&checkoutSubtitle=' + encodeURIComponent('Tap banner for action');

  iosArLink.setAttribute('href', quickLookHref);

  iosArLink.addEventListener('message', (event) => {
    if (event.data === '_apple_ar_quicklook_button_tapped') {
      toggleAnimation();
      showToast('AR Quick Look banner tapped!');
    }
  });
}

// Scene, Camera, Renderer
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
renderer.xr.setReferenceSpaceType('local-floor');
container.appendChild(renderer.domElement);

// 3D Orbit Controls
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.target.set(0, 0.4, 0);

// Lighting
const hemiLight = new THREE.HemisphereLight(0xffffff, 0x445566, 1.4);
hemiLight.position.set(0, 4, 0);
scene.add(hemiLight);

const dirLight = new THREE.DirectionalLight(0xffffff, 2.0);
dirLight.position.set(2, 5, 3);
scene.add(dirLight);

// Surface Tracking (Hit-Test) Reticle
const reticleGeo = new THREE.RingGeometry(0.11, 0.14, 32).rotateX(-Math.PI / 2);
const reticleMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee, side: THREE.DoubleSide });
const reticle = new THREE.Mesh(reticleGeo, reticleMat);
reticle.matrixAutoUpdate = false;
reticle.visible = false;
scene.add(reticle);

// Model & Animation State
let model = null;
let mixer = null;
let actions = [];
let currentActionIndex = 0;
let isPlaying = false;
let ballPlacedInAR = false;
let lastToggleTime = 0;
const clock = new THREE.Clock();

function fitModelFor3D() {
  if (!model) return;
  model.visible = true;
  model.quaternion.identity();
  model.scale.setScalar(1);
  model.position.set(0, 0, 0);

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

function syncAnimUI() {
  if (!actions.length) {
    if (animBadge) animBadge.textContent = 'Anim: None in GLB';
    if (arAnimBtn) arAnimBtn.textContent = 'No Animation';
    if (btn3dPlay) btn3dPlay.textContent = 'No Anim';
    return;
  }

  const clipName = actions[currentActionIndex].getClip().name || `Anim ${currentActionIndex + 1}`;
  if (animBadge) animBadge.textContent = `Anim: ${clipName}`;

  if (isPlaying) {
    if (btn3dPlay) {
      btn3dPlay.textContent = '⏸ Pause Anim';
      btn3dPlay.classList.add('active');
    }
    if (arAnimBtn) {
      arAnimBtn.textContent = '⏸ Pause Animation';
      arAnimBtn.classList.add('playing');
    }
    if (renderer.xr.isPresenting && ballPlacedInAR && arInstruction) {
      arInstruction.textContent = '✨ Ball animating! Tap ball or button';
    }
  } else {
    if (btn3dPlay) {
      btn3dPlay.textContent = '▶ Play Anim';
      btn3dPlay.classList.remove('active');
    }
    if (arAnimBtn) {
      arAnimBtn.textContent = '▶ Play Animation';
      arAnimBtn.classList.remove('playing');
    }
    if (renderer.xr.isPresenting && ballPlacedInAR && arInstruction) {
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
  const now = Date.now();
  if (now - lastToggleTime < 200) return;
  lastToggleTime = now;

  if (!actions.length) {
    showToast('ball.glb lo animation ledu');
    return;
  }
  setAnimationState(!isPlaying, !isPlaying);
}

// Load ./assets/ball.glb
const loader = new GLTFLoader();
loader.load(
  './assets/ball.glb',
  (gltf) => {
    model = gltf.scene;
    scene.add(model);
    fitModelFor3D();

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
    console.error('GLB load error:', err);
    showToast('Failed to load ./assets/ball.glb');
  }
);

// 3D Controls
if (btn3dPlay) {
  btn3dPlay.addEventListener('click', () => toggleAnimation());
}

if (btn3dNext) {
  btn3dNext.addEventListener('click', () => {
    if (!actions.length) return;
    currentActionIndex = (currentActionIndex + 1) % actions.length;
    setAnimationState(true, true);
  });
}

if (btn3dReset) {
  btn3dReset.addEventListener('click', () => {
    fitModelFor3D();
    camera.position.set(0, 1.1, 2.4);
    controls.target.set(0, 0.4, 0);
    controls.update();
  });
}

// Raycast tap/click on ball in 3D or WebXR AR
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();

function hitTestBallAtScreenPoint(clientX, clientY) {
  if (!model || !model.visible) return false;
  const rect = renderer.domElement.getBoundingClientRect();
  if (!rect.width || !rect.height) return false;

  pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;

  let activeCam = camera;
  if (renderer.xr.isPresenting) {
    const xrCam = renderer.xr.getCamera();
    activeCam = Array.isArray(xrCam.cameras) && xrCam.cameras.length > 0 ? xrCam.cameras[0] : xrCam;
  }

  raycaster.setFromCamera(pointer, activeCam);
  return raycaster.intersectObject(model, true).length > 0;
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

// AR Play/Pause Button inside DOM Overlay
if (arAnimBtn) {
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
}

// WebXR Session & Surface Tracking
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
  if (arInstruction) {
    arInstruction.textContent = '👆 Click the button or touch the ball';
  }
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

function cleanupHitTest() {
  if (hitTestSource && typeof hitTestSource.cancel === 'function') {
    hitTestSource.cancel();
  }
  hitTestSource = null;
  hitTestSourceRequested = false;
}

if (startArBtn) {
  startArBtn.addEventListener('click', async () => {
    if (!navigator.xr) {
      showToast('WebXR available kadhu. Android Chrome lo open cheyyi.');
      return;
    }

    const supported = await navigator.xr.isSessionSupported('immersive-ar').catch(() => false);
    if (!supported) {
      showToast('Ee device/browser lo WebXR immersive-ar support ledu.');
      return;
    }

    try {
      const sessionOptions = {
        requiredFeatures: ['hit-test'],
        optionalFeatures: ['dom-overlay', 'local-floor']
      };
      if (xrRoot) {
        sessionOptions.domOverlay = { root: xrRoot };
      }

      const session = await navigator.xr.requestSession('immersive-ar', sessionOptions);

      currentSession = session;
      controls.enabled = false;
      await renderer.xr.setSession(session);

      document.documentElement.classList.add('xr-running');
      if (ui3d) ui3d.classList.add('hidden');
      if (arOverlay) arOverlay.classList.add('active');
      if (modeBadge) modeBadge.textContent = 'AR Mode';

      ballPlacedInAR = false;
      cleanupHitTest();
      reticle.visible = false;
      if (model) {
        model.visible = false;
      }
      setAnimationState(false, true);
      if (arInstruction) {
        arInstruction.textContent = '🔍 Move phone to scan floor, then tap';
      }

      session.addEventListener('end', () => {
        currentSession = null;
        cleanupHitTest();
        reticle.visible = false;

        document.documentElement.classList.remove('xr-running');
        if (arOverlay) arOverlay.classList.remove('active');
        if (ui3d) ui3d.classList.remove('hidden');
        if (modeBadge) modeBadge.textContent = '3D Mode';
        controls.enabled = true;

        fitModelFor3D();
        setAnimationState(false, true);
      });
    } catch (err) {
      console.error('XR start error:', err);
      controls.enabled = true;
      document.documentElement.classList.remove('xr-running');
      showToast(`AR start error: ${err?.message || 'failed'}`);
    }
  });
}

if (exitArBtn) {
  exitArBtn.addEventListener('click', async (e) => {
    e.stopPropagation();
    if (currentSession) {
      await currentSession.end().catch(() => {});
    }
  });
}

// Responsive Resize
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  if (!renderer.xr.isPresenting) {
    renderer.setSize(window.innerWidth, window.innerHeight);
  }
});

// Main Loop
renderer.setAnimationLoop((timestamp, frame) => {
  const delta = Math.min(clock.getDelta(), 0.1);
  if (mixer) {
    mixer.update(delta);
  }

  if (renderer.xr.isPresenting && frame) {
    const referenceSpace = renderer.xr.getReferenceSpace();
    const session = renderer.xr.getSession();

    if (!hitTestSourceRequested && session) {
      hitTestSourceRequested = true;
      session.requestReferenceSpace('viewer')
        .then((viewerSpace) => session.requestHitTestSource({ space: viewerSpace }))
        .then((source) => {
          hitTestSource = source;
        })
        .catch((err) => {
          console.warn('Hit-test setup warning:', err);
        });
    }

    if (hitTestSource && !ballPlacedInAR && referenceSpace) {
      const hitTestResults = frame.getHitTestResults(hitTestSource);
      if (hitTestResults.length > 0) {
        const pose = hitTestResults[0].getPose(referenceSpace);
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
