import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.170.0/+esm';
import { OrbitControls } from 'https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/controls/OrbitControls.js/+esm';
import { GLTFLoader } from 'https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/loaders/GLTFLoader.js/+esm';

window.THREE = THREE;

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

// 3D Preview Scene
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
  alpha: true,
  powerPreference: 'high-performance'
});
previewRenderer.setClearColor(0x000000, 0);
previewRenderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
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

// Shared GLB Model & Animation Controller
let loadedGltf = null;
let previewModel = null;
let arModel = null;
let previewMixer = null;
let arMixer = null;
let clipNames = [];
let currentAnimIndex = 0;
let isPlaying = false;
let isInAR = false;
let isBallEnabledInAR = false;
let hasSurfaceHit = false;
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
      arInstruction.textContent = isBallEnabledInAR
        ? '✨ Ball animating! Tap ball or button'
        : '🎯 Tap reticle on surface to enable ball';
    }
  } else {
    btn3dPlay.textContent = '▶ Play Anim';
    btn3dPlay.classList.remove('active');
    arAnimBtn.textContent = '▶ Play Animation';
    arAnimBtn.classList.remove('playing');
    if (isInAR) {
      if (isBallEnabledInAR) {
        arInstruction.textContent = '👆 Click the button or touch the ball';
      } else {
        arInstruction.textContent = hasSurfaceHit
          ? '✅ Surface locked! Tap reticle to enable ball'
          : '🔍 Move phone slowly over floor/table & tap reticle';
      }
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
    if (!isBallEnabledInAR) {
      showToast('Mundhu surface reticle meedha tap chesi ball enable cheyyi.');
      return;
    }
    toggleAnimation();
  });
});

// Compact Surface Reticle for AR SLAM
function createSurfaceReticle() {
  const group = new THREE.Group();

  const outerGeo = new THREE.RingGeometry(0.09, 0.115, 40);
  outerGeo.rotateX(-Math.PI / 2);
  const outerMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.95
  });
  const outerRing = new THREE.Mesh(outerGeo, outerMat);
  group.add(outerRing);

  const innerGeo = new THREE.CircleGeometry(0.025, 24);
  innerGeo.rotateX(-Math.PI / 2);
  const innerMat = new THREE.MeshBasicMaterial({
    color: 0x22d3ee,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.9
  });
  const innerDot = new THREE.Mesh(innerGeo, innerMat);
  group.add(innerDot);

  group.visible = true;
  return { group, outerRing, innerDot, outerMat };
}

let xrStarted = false;
let xrSceneRef = null;
let reticleObj = null;
const currentReticlePos = new THREE.Vector3(0, -0.85, -1.45);
const targetReticlePos = new THREE.Vector3(0, -0.85, -1.45);
const upVec = new THREE.Vector3(0, 1, 0);
const normalVec = new THREE.Vector3(0, 1, 0);
const targetQuat = new THREE.Quaternion();
const hitQuat = new THREE.Quaternion();

function querySurfaceHit(normX, normY) {
  if (!window.XR8 || !window.XR8.XrController || typeof window.XR8.XrController.hitTest !== 'function') {
    return null;
  }
  try {
    const hits = window.XR8.XrController.hitTest(normX, normY, ['DETECTED_SURFACE', 'ESTIMATED_SURFACE']);
    if (hits && hits.length > 0 && hits[0].position) {
      return hits[0];
    }
  } catch (_) {
    // Ignore if hitTest is not yet ready
  }
  return null;
}

function updateReticleFromSLAM(camera) {
  if (!reticleObj || !camera) return;

  const hit = querySurfaceHit(0.5, 0.5);
  const prevHitState = hasSurfaceHit;

  if (hit) {
    const p = hit.position;
    targetReticlePos.set(p.x, p.y, p.z);
    if (hit.rotation && typeof hit.rotation.x === 'number') {
      hitQuat.set(hit.rotation.x, hit.rotation.y, hit.rotation.z, hit.rotation.w);
      reticleObj.group.quaternion.slerp(hitQuat, 0.3);
    } else if (hit.normal) {
      normalVec.set(hit.normal.x, hit.normal.y, hit.normal.z).normalize();
      targetQuat.setFromUnitVectors(upVec, normalVec);
      reticleObj.group.quaternion.slerp(targetQuat, 0.3);
    }
    hasSurfaceHit = true;
    reticleObj.outerMat.color.setHex(0x10b981);
  } else {
    hasSurfaceHit = false;
    reticleObj.outerMat.color.setHex(0x38bdf8);

    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    forward.y = 0;
    if (forward.lengthSq() < 0.0001) forward.set(0, 0, -1);
    forward.normalize();

    targetReticlePos
      .copy(camera.position)
      .addScaledVector(forward, 1.45);
    targetReticlePos.y = camera.position.y - 0.85;
    reticleObj.group.quaternion.slerp(new THREE.Quaternion(), 0.25);
  }

  currentReticlePos.lerp(targetReticlePos, 0.25);
  reticleObj.group.position.copy(currentReticlePos);

  const pulse = 1 + Math.sin(performance.now() * 0.006) * 0.07;
  reticleObj.outerRing.scale.setScalar(pulse);

  if (prevHitState !== hasSurfaceHit) {
    syncUI();
  }
}

function enableBallAtReticle(camera, clientX, clientY, domEl) {
  if (!arModel) return;

  let placed = false;
  if (domEl && typeof clientX === 'number' && typeof clientY === 'number') {
    const rect = domEl.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      const nx = Math.min(Math.max((clientX - rect.left) / rect.width, 0), 1);
      const ny = Math.min(Math.max((clientY - rect.top) / rect.height, 0), 1);
      const tapHit = querySurfaceHit(nx, ny);
      if (tapHit && tapHit.position) {
        arModel.position.set(tapHit.position.x, tapHit.position.y, tapHit.position.z);
        placed = true;
      }
    }
  }

  if (!placed) {
    arModel.position.copy(reticleObj ? reticleObj.group.position : currentReticlePos);
  }

  arModel.quaternion.identity();
  arModel.scale.setScalar(0.32);

  if (camera) {
    const dx = camera.position.x - arModel.position.x;
    const dz = camera.position.z - arModel.position.z;
    arModel.rotation.y = Math.atan2(dx, dz);
  }

  arModel.visible = true;
  isBallEnabledInAR = true;

  if (reticleObj) {
    reticleObj.group.visible = false;
  }

  setPlayingState(false, true);
  syncUI();
}

function buildBallScenePipelineModule() {
  return {
    name: 'ball-slam-module',
    onStart: ({ canvas }) => {
      const { scene, camera, renderer } = window.XR8.Threejs.xrScene();
      xrSceneRef = { scene, camera, renderer, canvas };

      if (renderer) {
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      }

      addLights(scene);

      reticleObj = createSurfaceReticle();
      reticleObj.group.position.copy(currentReticlePos);
      scene.add(reticleObj.group);

      if (loadedGltf && loadedGltf.scene) {
        arModel = loadedGltf.scene.clone(true);
        arModel.scale.setScalar(0.32);
        arModel.position.copy(currentReticlePos);
        arModel.visible = false;
        scene.add(arModel);
        arMixer = createMixerForModel(arModel);
      }

      isBallEnabledInAR = false;
      hasSurfaceHit = false;
      setPlayingState(false, true);
      syncUI();

      const onArPointerDown = (e) => {
        if (!isInAR || !xrSceneRef) return;

        if (!isBallEnabledInAR) {
          enableBallAtReticle(xrSceneRef.camera, e.clientX, e.clientY, xrSceneRef.canvas);
          return;
        }

        if (
          arModel &&
          hitTestObjectAtScreenPoint(arModel, xrSceneRef.camera, e.clientX, e.clientY, xrSceneRef.canvas)
        ) {
          toggleAnimation();
        }
      };

      canvas.addEventListener('pointerdown', onArPointerDown);
      buildBallScenePipelineModule._cleanup = () => {
        canvas.removeEventListener('pointerdown', onArPointerDown);
      };
    },
    onCanvasSizeChange: () => {
      if (xrSceneRef && xrSceneRef.renderer) {
        xrSceneRef.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      }
    },
    onUpdate: () => {
      const dt = Math.min(clock.getDelta(), 0.1);
      if (!isInAR) return;

      if (!isBallEnabledInAR && xrSceneRef && xrSceneRef.camera) {
        updateReticleFromSLAM(xrSceneRef.camera);
      }

      if (arMixer && isBallEnabledInAR) {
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
      reticleObj = null;
      arModel = null;
      arMixer = null;
      isBallEnabledInAR = false;
      hasSurfaceHit = false;
    }
  };
}

function enterARUI() {
  isInAR = true;
  isBallEnabledInAR = false;
  hasSurfaceHit = false;
  document.documentElement.style.background = 'transparent';
  document.body.style.background = 'transparent';
  ui3d.classList.add('hidden');
  arOverlay.classList.add('active');
  modeBadge.textContent = 'AR SLAM Mode';
  setPlayingState(false, true);
  syncUI();
}

function exitARUI() {
  isInAR = false;
  isBallEnabledInAR = false;
  hasSurfaceHit = false;
  document.documentElement.style.background = '';
  document.body.style.background = '';
  arOverlay.classList.remove('active');
  ui3d.classList.remove('hidden');
  modeBadge.textContent = '3D Mode';
  setPlayingState(false, true);
  syncUI();
}

startArBtn.addEventListener('click', () => {
  if (window.__xrScriptError || !window.XR8 || !window.XR8.Threejs || !window.XR8.XrController) {
    showToast('XR8 engine load avvaledhu. ./xr.js and files check cheyyi.');
    return;
  }

  enterARUI();

  if (!xrStarted) {
    xrStarted = true;
    previewRenderer.domElement.style.display = 'none';

    const xrCanvas = document.createElement('canvas');
    xrCanvas.id = 'xr-camera-canvas';
    xrCanvas.style.position = 'fixed';
    xrCanvas.style.inset = '0';
    xrCanvas.style.width = '100%';
    xrCanvas.style.height = '100%';
    xrCanvas.style.display = 'block';
    xrCanvas.style.zIndex = '1';
    container.appendChild(xrCanvas);

    try {
      window.XR8.addCameraPipelineModules([
        window.XR8.GlTextureRenderer.pipelineModule(),
        window.XR8.Threejs.pipelineModule(),
        window.XR8.XrController.pipelineModule(),
        buildBallScenePipelineModule()
      ]);

      window.XR8.XrController.configure({ enableWorldPoints: true });

      const runConfig = {
        canvas: xrCanvas,
        allowedDevices: window.XR8.XrConfig.device().ANY
      };

      if (window.XR8.XrConfig && typeof window.XR8.XrConfig.camera === 'function') {
        runConfig.cameraConfig = { direction: window.XR8.XrConfig.camera().BACK };
      }

      window.XR8.run(runConfig);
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
  if (!isInAR) {
    previewCamera.aspect = window.innerWidth / window.innerHeight;
    previewCamera.updateProjectionMatrix();
    previewRenderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    previewRenderer.setSize(window.innerWidth, window.innerHeight);
  }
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
