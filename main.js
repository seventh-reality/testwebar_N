const THREE = window.THREE;
const OrbitControls = THREE && THREE.OrbitControls;
const GLTFLoader = THREE && THREE.GLTFLoader;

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

if (!THREE || !OrbitControls || !GLTFLoader) {
  showToast('Three.js scripts load avvaledhu. index.html check cheyyi.');
  throw new Error('Missing global THREE / OrbitControls / GLTFLoader');
}

function getSafeDpr() {
  return Math.min(window.devicePixelRatio || 1, 2);
}

function syncRendererSize(renderer, camera, width, height) {
  if (!renderer || !width || !height) return;
  const dpr = getSafeDpr();
  renderer.setPixelRatio(dpr);
  renderer.setSize(width, height, false);
  if (camera && camera.isPerspectiveCamera) {
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }
}

// 3D Preview Scene (unchanged core behavior)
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
previewRenderer.outputColorSpace = THREE.SRGBColorSpace;
syncRendererSize(previewRenderer, previewCamera, window.innerWidth, window.innerHeight);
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
      arInstruction.textContent = isBallEnabledInAR
        ? '👆 Click the button or touch the ball'
        : '🎯 Scan surface & tap reticle to enable ball';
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

// Surface Reticle helper for AR SLAM
function createSurfaceReticle() {
  const group = new THREE.Group();

  const outerGeo = new THREE.RingGeometry(0.16, 0.2, 40);
  outerGeo.rotateX(-Math.PI / 2);
  const outerMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.95
  });
  const outerRing = new THREE.Mesh(outerGeo, outerMat);
  group.add(outerRing);

  const innerGeo = new THREE.CircleGeometry(0.045, 28);
  innerGeo.rotateX(-Math.PI / 2);
  const innerMat = new THREE.MeshBasicMaterial({
    color: 0x22d3ee,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.85
  });
  const innerDot = new THREE.Mesh(innerGeo, innerMat);
  group.add(innerDot);

  group.visible = true;
  return { group, outerRing, innerDot };
}

let xrStarted = false;
let xrSceneRef = null;
let reticleObj = null;
let currentReticlePos = new THREE.Vector3(0, -0.45, -1.4);

function updateReticleFromSLAM(camera) {
  if (!reticleObj || !camera) return;

  // Try 8th Wall XrController hitTest at screen center (0.5, 0.5) if supported
  let hitPlaced = false;
  if (window.XR8 && window.XR8.XrController && typeof window.XR8.XrController.hitTest === 'function') {
    try {
      const hits = window.XR8.XrController.hitTest(0.5, 0.5, ['DETECTED_SURFACE', 'ESTIMATED_SURFACE', 'FEATURE_POINT']);
      if (hits && hits.length > 0 && hits[0].position) {
        const p = hits[0].position;
        currentReticlePos.set(p.x, p.y, p.z);
        hitPlaced = true;
      }
    } catch (_) {
      // Fallback below
    }
  }

  if (!hitPlaced) {
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    forward.y = 0;
    if (forward.lengthSq() < 0.0001) forward.set(0, 0, -1);
    forward.normalize();

    currentReticlePos
      .copy(camera.position)
      .addScaledVector(forward, 1.35);
    currentReticlePos.y = camera.position.y - 0.55;
  }

  reticleObj.group.position.lerp(currentReticlePos, 0.22);
  const pulse = 1 + Math.sin(performance.now() * 0.006) * 0.06;
  reticleObj.outerRing.scale.setScalar(pulse);
}

function enableBallAtReticle(camera) {
  if (!arModel) return;
  arModel.position.copy(reticleObj ? reticleObj.group.position : currentReticlePos);
  arModel.quaternion.identity();
  arModel.scale.setScalar(0.35);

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
        syncRendererSize(renderer, camera, window.innerWidth, window.innerHeight);
      }

      addLights(scene);

      reticleObj = createSurfaceReticle();
      reticleObj.group.position.copy(currentReticlePos);
      scene.add(reticleObj.group);

      if (loadedGltf && loadedGltf.scene) {
        arModel = loadedGltf.scene.clone(true);
        arModel.scale.setScalar(0.35);
        arModel.position.copy(currentReticlePos);
        // Do NOT auto-enable ball until user taps reticle/surface
        arModel.visible = false;
        scene.add(arModel);
        arMixer = createMixerForModel(arModel);
      }

      isBallEnabledInAR = false;
      setPlayingState(false, true);
      syncUI();

      const onArPointerDown = (e) => {
        if (!isInAR || !xrSceneRef) return;

        // Step 1: Before ball is enabled, tapping reticle/surface enables & places the ball
        if (!isBallEnabledInAR) {
          enableBallAtReticle(xrSceneRef.camera);
          return;
        }

        // Step 2: Once ball is enabled, tapping the ball toggles animation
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
    onCanvasSizeChange: ({ canvasWidth, canvasHeight }) => {
      if (xrSceneRef && xrSceneRef.renderer) {
        const w = canvasWidth || window.innerWidth;
        const h = canvasHeight || window.innerHeight;
        syncRendererSize(xrSceneRef.renderer, xrSceneRef.camera, w, h);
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
    }
  };
}

function enterARUI() {
  isInAR = true;
  isBallEnabledInAR = false;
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
  syncRendererSize(previewRenderer, previewCamera, window.innerWidth, window.innerHeight);
  if (isInAR && xrSceneRef && xrSceneRef.renderer) {
    syncRendererSize(xrSceneRef.renderer, xrSceneRef.camera, window.innerWidth, window.innerHeight);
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
