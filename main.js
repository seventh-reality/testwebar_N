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
  }, 4000);
}

const previewScene = new THREE.Scene();
const previewCamera = new THREE.PerspectiveCamera(
  60,
  window.innerWidth / window.innerHeight,
  0.01,
  40
);
previewCamera.position.set(0, 1.1, 2.4);

const previewRenderer = new THREE.WebGLRenderer({
  antialias: true,
  alpha: true
});
previewRenderer.setClearColor(0x000000, 0);
previewRenderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
previewRenderer.setSize(window.innerWidth, window.innerHeight);
previewRenderer.outputColorSpace = THREE.SRGBColorSpace;
container.appendChild(previewRenderer.domElement);

const controls = new OrbitControls(previewCamera, previewRenderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.target.set(0, 0.4, 0);

function addLights(targetScene) {
  const hemi = new THREE.HemisphereLight(0xffffff, 0x445566, 1.4);
  hemi.position.set(0, 4, 0);
  targetScene.add(hemi);

  const dir = new THREE.DirectionalLight(0xffffff, 2.0);
  dir.position.set(2, 5, 3);
  targetScene.add(dir);
}
addLights(previewScene);

let loadedGltf = null;
let previewModel = null;
let arModel = null;
let previewMixer = null;
let arMixer = null;
let clipNames = [];
let currentAnimIndex = 0;
let isPlaying = false;
let isInAR = false;
let lastToggleTime = 0;
const clock = new THREE.Clock();

function fitModelOnGround(obj, targetScaleSize = 0.65) {
  if (!obj) return;
  obj.quaternion.identity();
  obj.scale.setScalar(1);
  obj.position.set(0, 0, 0);

  const box = new THREE.Box3().setFromObject(obj);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const maxDim = Math.max(size.x, size.y, size.z) || 1;
  const s = targetScaleSize / maxDim;
  obj.scale.setScalar(s);
  obj.position.set(-center.x * s, -box.min.y * s, -center.z * s);
}

function createMixerForModel(obj) {
  if (!obj || !loadedGltf || !loadedGltf.animations || !loadedGltf.animations.length) {
    return null;
  }
  return new THREE.AnimationMixer(obj);
}

function applyAnimationToMixer(m, play, restart = false) {
  if (!m || !loadedGltf || !loadedGltf.animations || !loadedGltf.animations.length) return;
  m.stopAllAction();
  const clip = loadedGltf.animations[currentAnimIndex];
  const action = m.clipAction(clip);
  action.enabled = true;
  action.setLoop(THREE.LoopRepeat, Infinity);
  if (restart) action.reset();
  if (play) {
    action.paused = false;
    action.play();
  } else {
    action.paused = true;
  }
}

function syncUI() {
  if (!clipNames.length) {
    animBadge.textContent = 'Anim: None in GLB';
    arAnimBtn.textContent = 'No Animation';
    btn3dPlay.textContent = 'No Anim';
    return;
  }

  animBadge.textContent = `Anim: ${clipNames[currentAnimIndex]}`;

  if (isPlaying) {
    btn3dPlay.textContent = '⏸ Pause Anim';
    btn3dPlay.classList.add('active');
    arAnimBtn.textContent = '⏸ Pause Animation';
    arAnimBtn.classList.add('playing');
    if (isInAR) {
      arInstruction.textContent = '✨ Ball animating! Tap ball or button';
    }
  } else {
    btn3dPlay.textContent = '▶ Play Anim';
    btn3dPlay.classList.remove('active');
    arAnimBtn.textContent = '▶ Play Animation';
    arAnimBtn.classList.remove('playing');
    if (isInAR) {
      arInstruction.textContent = '👆 Click the button or touch the ball';
    }
  }
}

function setPlayingState(play, restart = false) {
  if (!clipNames.length) return;
  isPlaying = play;
  if (previewMixer) applyAnimationToMixer(previewMixer, isPlaying, restart);
  if (arMixer) applyAnimationToMixer(arMixer, isPlaying, restart);
  syncUI();
}

function toggleAnimation() {
  const now = Date.now();
  if (now - lastToggleTime < 200) return;
  lastToggleTime = now;

  if (!clipNames.length) {
    showToast('ball.glb lo animation ledu');
    return;
  }
  setPlayingState(!isPlaying, !isPlaying);
}

const loader = new GLTFLoader();
loader.load(
  './assets/ball.glb',
  (gltf) => {
    loadedGltf = gltf;
    clipNames = (gltf.animations || []).map((c, idx) => c.name || `Anim ${idx + 1}`);

    previewModel = gltf.scene;
    previewScene.add(previewModel);
    fitModelOnGround(previewModel, 0.65);

    previewMixer = createMixerForModel(previewModel);
    setPlayingState(false, true);
    syncUI();
  },
  undefined,
  (err) => {
    console.error('GLB load error:', err);
    showToast('Failed to load ./assets/ball.glb');
  }
);

btn3dPlay.addEventListener('click', () => toggleAnimation());

btn3dNext.addEventListener('click', () => {
  if (!clipNames.length) return;
  currentAnimIndex = (currentAnimIndex + 1) % clipNames.length;
  setPlayingState(true, true);
});

btn3dReset.addEventListener('click', () => {
  fitModelOnGround(previewModel, 0.65);
  previewCamera.position.set(0, 1.1, 2.4);
  controls.target.set(0, 0.4, 0);
  controls.update();
});

const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();

function hitTestObjectAtScreenPoint(targetObj, cam, clientX, clientY, domEl) {
  if (!targetObj || !targetObj.visible || !cam || !domEl) return false;
  const rect = domEl.getBoundingClientRect();
  if (!rect.width || !rect.height) return false;

  pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;

  raycaster.setFromCamera(pointer, cam);
  return raycaster.intersectObject(targetObj, true).length > 0;
}

previewRenderer.domElement.addEventListener('pointerdown', (e) => {
  if (isInAR) return;
  if (hitTestObjectAtScreenPoint(previewModel, previewCamera, e.clientX, e.clientY, previewRenderer.domElement)) {
    toggleAnimation();
  }
});

['click', 'pointerup'].forEach((evtName) => {
  arAnimBtn.addEventListener(evtName, (e) => {
    e.stopPropagation();
    e.preventDefault();
    toggleAnimation();
  });
});

let xrStarted = false;
let xrSceneRef = null;

async function checkRearCameraAccess() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    return { ok: false, reason: 'Camera API support ledu.' };
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' } },
      audio: false
    });
    stream.getTracks().forEach((track) => track.stop());
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      reason: err?.name === 'NotAllowedError'
        ? 'Camera permission deny ayyindhi. Browser settings lo Allow cheyyi.'
        : `Camera error: ${err?.message || err?.name || 'unavailable'}`
    };
  }
}

function buildBallScenePipelineModule() {
  return {
    name: 'ball-slam-module',
    onStart: ({ canvas }) => {
      const { scene, camera } = window.XR8.Threejs.xrScene();
      xrSceneRef = { scene, camera, canvas };

      addLights(scene);

      if (loadedGltf && loadedGltf.scene) {
        arModel = loadedGltf.scene.clone(true);
        arModel.scale.setScalar(0.35);
        arModel.position.set(0, 0, -1.5);
        scene.add(arModel);
        arMixer = createMixerForModel(arModel);
        setPlayingState(false, true);
      }

      const onArPointerDown = (e) => {
        if (!isInAR || !arModel || !xrSceneRef) return;
        const hit = hitTestObjectAtScreenPoint(
          arModel,
          xrSceneRef.camera,
          e.clientX,
          e.clientY,
          xrSceneRef.canvas
        );
        if (hit) {
          toggleAnimation();
        }
      };

      canvas.addEventListener('pointerdown', onArPointerDown);
      buildBallScenePipelineModule._cleanup = () => {
        canvas.removeEventListener('pointerdown', onArPointerDown);
      };
    },
    onUpdate: () => {
      if (arMixer && isInAR) {
        const dt = Math.min(clock.getDelta(), 0.1);
        arMixer.update(dt);
      }
    },
    onException: (err) => {
      console.error('XR8 exception:', err);
      showToast(`XR8 error: ${err?.message || 'camera failed'}`);
    },
    onDetach: () => {
      if (buildBallScenePipelineModule._cleanup) {
        buildBallScenePipelineModule._cleanup();
      }
      xrSceneRef = null;
    }
  };
}

function enterARUI() {
  isInAR = true;
  ui3d.classList.add('hidden');
  arOverlay.classList.add('active');
  modeBadge.textContent = 'AR SLAM Mode';
  setPlayingState(false, true);
  syncUI();
}

function exitARUI() {
  isInAR = false;
  arOverlay.classList.remove('active');
  ui3d.classList.remove('hidden');
  modeBadge.textContent = '3D Mode';
  setPlayingState(false, true);
  syncUI();
}

startArBtn.addEventListener('click', async () => {
  if (window.__xrScriptError || !window.XR8 || !window.XR8.Threejs || !window.XR8.XrController) {
    showToast('XR8 engine load avvaledhu. ./xr.js and files check cheyyi.');
    return;
  }

  const camCheck = await checkRearCameraAccess();
  if (!camCheck.ok) {
    showToast(camCheck.reason);
    return;
  }

  enterARUI();

  if (!xrStarted) {
    xrStarted = true;
    previewRenderer.domElement.style.display = 'none';

    const xrCanvas = document.createElement('canvas');
    xrCanvas.id = 'xr-camera-canvas';
    xrCanvas.style.width = '100%';
    xrCanvas.style.height = '100%';
    xrCanvas.style.display = 'block';
    container.appendChild(xrCanvas);

    try {
      window.XR8.addCameraPipelineModules([
        window.XR8.GlTextureRenderer.pipelineModule(),
        window.XR8.Threejs.pipelineModule(),
        window.XR8.XrController.pipelineModule(),
        buildBallScenePipelineModule()
      ]);

      window.XR8.XrController.configure({ enableWorldPoints: false });

      window.XR8.run({
        canvas: xrCanvas,
        allowedDevices: window.XR8.XrConfig.device().ANY
      });
    } catch (err) {
      console.error('XR8.run failed:', err);
      xrStarted = false;
      xrCanvas.remove();
      previewRenderer.domElement.style.display = 'block';
      exitARUI();
      showToast(`AR start error: ${err?.message || 'failed'}`);
    }
  }
});

exitArBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  try {
    if (window.XR8 && typeof window.XR8.stop === 'function') {
      window.XR8.stop();
    }
  } catch (err) {
    console.warn(err);
  }
  const xrCanvas = document.getElementById('xr-camera-canvas');
  if (xrCanvas) xrCanvas.remove();
  previewRenderer.domElement.style.display = 'block';
  xrStarted = false;
  exitARUI();
});

window.addEventListener('resize', () => {
  previewCamera.aspect = window.innerWidth / window.innerHeight;
  previewCamera.updateProjectionMatrix();
  previewRenderer.setSize(window.innerWidth, window.innerHeight);
});

function animatePreview() {
  requestAnimationFrame(animatePreview);
  const delta = Math.min(clock.getDelta(), 0.1);
  if (!isInAR && previewMixer) {
    previewMixer.update(delta);
  }
  if (!isInAR) {
    controls.update();
    previewRenderer.render(previewScene, previewCamera);
  }
}
animatePreview();
