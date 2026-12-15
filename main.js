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
const arScaleBar = document.getElementById('ar-scale-bar');
const arScaleDown = document.getElementById('ar-scale-down');
const arScaleUp = document.getElementById('ar-scale-up');
const arScaleReset = document.getElementById('ar-scale-reset');
const arScaleLabel = document.getElementById('ar-scale-label');
const arAnimBtn = document.getElementById('ar-anim-btn');
const arMoveBtn = document.getElementById('ar-move-btn');
const exitArBtn = document.getElementById('exit-ar-btn');

function showToast(msg) {
  if (!toastEl) return;
  toastEl.textContent = msg;
  toastEl.style.display = 'block';
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => {
    toastEl.style.display = 'none';
  }, 3500);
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
  const hemi = new THREE.HemisphereLight(0xffffff, 0x334155, 1.5);
  hemi.position.set(0, 4, 0);
  targetScene.add(hemi);

  const dir = new THREE.DirectionalLight(0xffffff, 2.1);
  dir.position.set(2.5, 5, 3);
  targetScene.add(dir);

  const fill = new THREE.DirectionalLight(0x93c5fd, 0.65);
  fill.position.set(-2.5, 2, -2);
  targetScene.add(fill);
}
addLights(previewScene);

// Shared GLB Model & Animation Controller
let loadedGltf = null;
let previewModel = null;
let arGroup = null;
let arModel = null;
let arShadowDisc = null;
let previewMixer = null;
let arMixer = null;
let clipNames = [];
let currentAnimIndex = 0;
let isPlaying = false;
let isInAR = false;
let isBallEnabledInAR = false;
let hasSurfaceHit = false;
let lastToggleTime = 0;
let tapBounceUntil = 0;

const BASE_AR_MODEL_SCALE = 0.32;
let arScaleMultiplier = 1.0;

const clock = new THREE.Clock();

function createContactShadow() {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const grad = ctx.createRadialGradient(size / 2, size / 2, 6, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.45)');
  grad.addColorStop(0.6, 'rgba(0, 0, 0, 0.16)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const geo = new THREE.CircleGeometry(0.24, 32);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    depthWrite: false
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = 0.002;
  return mesh;
}

function applyArScale() {
  const now = performance.now();
  const bounce = now < tapBounceUntil ? 1 + Math.sin(((tapBounceUntil - now) / 180) * Math.PI) * 0.08 : 1;
  if (arModel) {
    arModel.scale.setScalar(BASE_AR_MODEL_SCALE * arScaleMultiplier * bounce);
  }
  if (arShadowDisc) {
    arShadowDisc.scale.setScalar(arScaleMultiplier * bounce);
  }
  if (arScaleLabel) {
    arScaleLabel.textContent = `Size: ${arScaleMultiplier.toFixed(1)}x`;
  }
}

function setArScaleMultiplier(nextVal) {
  arScaleMultiplier = Math.min(3.5, Math.max(0.25, Number(nextVal.toFixed(2))));
  applyArScale();
}

function triggerTapBounce() {
  tapBounceUntil = performance.now() + 180;
  applyArScale();
}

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
  const placedInAR = Boolean(isInAR && isBallEnabledInAR);
  if (arScaleBar) {
    arScaleBar.classList.toggle('visible', placedInAR);
  }
  if (arMoveBtn) {
    arMoveBtn.classList.toggle('visible', placedInAR);
  }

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
        ? '✨ Animating • Pinch or + − to scale'
        : '🎯 Tap reticle on surface to place ball';
    }
  } else {
    btn3dPlay.textContent = '▶ Play Anim';
    btn3dPlay.classList.remove('active');
    arAnimBtn.textContent = '▶ Play Animation';
    arAnimBtn.classList.remove('playing');
    if (isInAR) {
      if (isBallEnabledInAR) {
        arInstruction.textContent = '👆 Tap ball/button • Pinch or + − to scale';
      } else {
        arInstruction.textContent = hasSurfaceHit
          ? '✅ Surface locked! Tap reticle to place ball'
          : '🔍 Aim camera at floor/table & tap reticle';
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
  triggerTapBounce();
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

arScaleDown.addEventListener('click', (e) => {
  e.stopPropagation();
  setArScaleMultiplier(arScaleMultiplier - 0.15);
});

arScaleUp.addEventListener('click', (e) => {
  e.stopPropagation();
  setArScaleMultiplier(arScaleMultiplier + 0.15);
});

arScaleReset.addEventListener('click', (e) => {
  e.stopPropagation();
  setArScaleMultiplier(1.0);
});

arMoveBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  if (!isInAR) return;
  isBallEnabledInAR = false;
  setPlayingState(false, true);
  if (arGroup) arGroup.visible = false;
  if (reticleObj) {
    reticleObj.group.visible = true;
    reticleObj.group.position.copy(currentReticlePos);
  }
  syncUI();
  showToast('Reticle scan mode: tap surface to place ball');
});

['click', 'pointerup'].forEach((evtName) => {
  arAnimBtn.addEventListener(evtName, (e) => {
    e.stopPropagation();
    e.preventDefault();
    if (!isBallEnabledInAR) {
      showToast('Mundhu surface reticle meedha tap chesi ball place cheyyi.');
      return;
    }
    toggleAnimation();
  });
});

function createSurfaceReticle() {
  const group = new THREE.Group();

  const flatPlane = new THREE.Group();
  flatPlane.rotation.x = -Math.PI / 2;

  const outerGeo = new THREE.RingGeometry(0.085, 0.11, 48);
  const outerMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.95,
    depthTest: false
  });
  const outerRing = new THREE.Mesh(outerGeo, outerMat);
  outerRing.renderOrder = 10;
  flatPlane.add(outerRing);

  const innerGeo = new THREE.CircleGeometry(0.022, 28);
  const innerMat = new THREE.MeshBasicMaterial({
    color: 0x22d3ee,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.92,
    depthTest: false
  });
  const innerDot = new THREE.Mesh(innerGeo, innerMat);
  innerDot.renderOrder = 11;
  flatPlane.add(innerDot);

  group.add(flatPlane);
  group.visible = true;
  return { group, flatPlane, outerRing, innerDot, outerMat };
}

let xrStarted = false;
let xrSceneRef = null;
let reticleObj = null;
let lockedFloorY = null;

const currentReticlePos = new THREE.Vector3(0, -0.75, -1.4);
const targetReticlePos = new THREE.Vector3(0, -0.75, -1.4);
const flatGroundQuat = new THREE.Quaternion();
const rayOriginTmp = new THREE.Vector3();
const rayDirTmp = new THREE.Vector3();
const floorPlaneTmp = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0.75);
const planeIntersectTmp = new THREE.Vector3();

function querySurfaceHit(normX, normY) {
  if (!window.XR8 || !window.XR8.XrController || typeof window.XR8.XrController.hitTest !== 'function') {
    return null;
  }
  try {
    const hits = window.XR8.XrController.hitTest(normX, normY, [
      'DETECTED_SURFACE',
      'ESTIMATED_SURFACE',
      'FEATURE_POINT'
    ]);
    if (hits && hits.length > 0 && hits[0].position) {
      return hits[0];
    }
  } catch (_) {
    // Ignore before SLAM initializes
  }
  return null;
}

function projectRayToHorizontalPlane(camera, planeY, outVec) {
  rayOriginTmp.copy(camera.position);
  rayDirTmp.set(0, 0, -1).applyQuaternion(camera.quaternion).normalize();

  if (rayDirTmp.y >= -0.05) {
    rayDirTmp.y = -0.35;
    rayDirTmp.normalize();
  }

  floorPlaneTmp.set(new THREE.Vector3(0, 1, 0), -planeY);
  const ray = new THREE.Ray(rayOriginTmp, rayDirTmp);
  const hitPt = ray.intersectPlane(floorPlaneTmp, planeIntersectTmp);
  if (hitPt) {
    const dist = Math.min(Math.max(rayOriginTmp.distanceTo(hitPt), 0.65), 3.5);
    outVec.copy(rayOriginTmp).addScaledVector(rayDirTmp, dist);
    outVec.y = planeY;
    return true;
  }
  return false;
}

function updateReticleFromSLAM(camera) {
  if (!reticleObj || !camera) return;

  const hit = querySurfaceHit(0.5, 0.5);
  const prevHitState = hasSurfaceHit;

  if (hit) {
    const p = hit.position;
    targetReticlePos.set(p.x, p.y, p.z);
    lockedFloorY = p.y;
    hasSurfaceHit = true;
    reticleObj.outerMat.color.setHex(0x10b981);
  } else {
    hasSurfaceHit = false;
    reticleObj.outerMat.color.setHex(0x38bdf8);

    const floorY = lockedFloorY !== null ? lockedFloorY : camera.position.y - 0.75;
    const projected = projectRayToHorizontalPlane(camera, floorY, targetReticlePos);
    if (!projected) {
      const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
      forward.y = 0;
      if (forward.lengthSq() < 0.0001) forward.set(0, 0, -1);
      forward.normalize();
      targetReticlePos.copy(camera.position).addScaledVector(forward, 1.35);
      targetReticlePos.y = floorY;
    }
  }

  reticleObj.group.quaternion.slerp(flatGroundQuat, 0.3);
  currentReticlePos.lerp(targetReticlePos, 0.25);
  reticleObj.group.position.copy(currentReticlePos);

  const pulse = 1 + Math.sin(performance.now() * 0.006) * 0.07;
  reticleObj.outerRing.scale.setScalar(pulse);

  if (prevHitState !== hasSurfaceHit) {
    syncUI();
  }
}

function enableBallAtReticle(camera, clientX, clientY, domEl) {
  if (!arGroup || !arModel) return;

  let placed = false;
  if (domEl && typeof clientX === 'number' && typeof clientY === 'number') {
    const rect = domEl.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      const nx = Math.min(Math.max((clientX - rect.left) / rect.width, 0), 1);
      const ny = Math.min(Math.max((clientY - rect.top) / rect.height, 0), 1);
      const tapHit = querySurfaceHit(nx, ny);
      if (tapHit && tapHit.position) {
        arGroup.position.set(tapHit.position.x, tapHit.position.y, tapHit.position.z);
        placed = true;
      }
    }
  }

  if (!placed) {
    arGroup.position.copy(reticleObj ? reticleObj.group.position : currentReticlePos);
  }

  arGroup.quaternion.identity();
  if (camera) {
    const dx = camera.position.x - arGroup.position.x;
    const dz = camera.position.z - arGroup.position.z;
    arGroup.rotation.y = Math.atan2(dx, dz);
  }

  arScaleMultiplier = 1.0;
  triggerTapBounce();
  arGroup.visible = true;
  arModel.visible = true;
  isBallEnabledInAR = true;

  if (reticleObj) {
    reticleObj.group.visible = false;
  }

  setPlayingState(false, true);
  syncUI();
}

function attachPinchToScale(canvas) {
  let pinchStartDist = 0;
  let pinchStartScale = 1.0;
  let isPinching = false;

  const getTouchDist = (t1, t2) => Math.hypot(t1.clientX - t2.clientX, t1.clientY - t2.clientY);

  const onTouchStart = (e) => {
    if (!isInAR || !isBallEnabledInAR) return;
    if (e.touches.length === 2) {
      e.preventDefault();
      isPinching = true;
      pinchStartDist = getTouchDist(e.touches[0], e.touches[1]);
      pinchStartScale = arScaleMultiplier;
    }
  };

  const onTouchMove = (e) => {
    if (!isInAR || !isBallEnabledInAR || !isPinching || e.touches.length !== 2) return;
    e.preventDefault();
    const dist = getTouchDist(e.touches[0], e.touches[1]);
    if (pinchStartDist > 10) {
      const ratio = dist / pinchStartDist;
      setArScaleMultiplier(pinchStartScale * ratio);
    }
  };

  const onTouchEnd = (e) => {
    if (e.touches.length < 2) {
      isPinching = false;
    }
  };

  canvas.addEventListener('touchstart', onTouchStart, { passive: false });
  canvas.addEventListener('touchmove', onTouchMove, { passive: false });
  canvas.addEventListener('touchend', onTouchEnd, { passive: true });

  return () => {
    canvas.removeEventListener('touchstart', onTouchStart);
    canvas.removeEventListener('touchmove', onTouchMove);
    canvas.removeEventListener('touchend', onTouchEnd);
  };
}

function setInitialXrCanvasStyle(canvas) {
  if (!canvas) return;
  canvas.style.position = 'fixed';
  canvas.style.inset = '0';
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.style.display = 'block';
  canvas.style.zIndex = '1';
  canvas.style.touchAction = 'none';
}

function configureTextureRendererCover() {
  if (window.XR8 && window.XR8.GlTextureRenderer && typeof window.XR8.GlTextureRenderer.configure === 'function') {
    try {
      window.XR8.GlTextureRenderer.configure({ cover: true });
    } catch (_) {
      // Ignore if configure options differ
    }
  }
}

function buildBallScenePipelineModule() {
  return {
    name: 'ball-slam-module',
    onStart: ({ canvas }) => {
      setInitialXrCanvasStyle(canvas);
      configureTextureRendererCover();

      const { scene, camera, renderer } = window.XR8.Threejs.xrScene();
      xrSceneRef = { scene, camera, renderer, canvas };

      if (renderer) {
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      }

      addLights(scene);

      lockedFloorY = null;
      reticleObj = createSurfaceReticle();
      reticleObj.group.position.copy(currentReticlePos);
      scene.add(reticleObj.group);

      arGroup = new THREE.Group();
      arGroup.visible = false;
      scene.add(arGroup);

      arShadowDisc = createContactShadow();
      arGroup.add(arShadowDisc);

      if (loadedGltf && loadedGltf.scene) {
        arModel = loadedGltf.scene.clone(true);
        arModel.visible = false;
        arGroup.add(arModel);
        arMixer = createMixerForModel(arModel);
      }

      arScaleMultiplier = 1.0;
      applyArScale();
      isBallEnabledInAR = false;
      hasSurfaceHit = false;
      setPlayingState(false, true);
      syncUI();

      let singleTapStart = null;
      const onArPointerDown = (e) => {
        if (!isInAR || !xrSceneRef) return;
        if (e.isPrimary === false) return;
        singleTapStart = { x: e.clientX, y: e.clientY, time: Date.now() };
      };

      const onArPointerUp = (e) => {
        if (!isInAR || !xrSceneRef || !singleTapStart) return;
        if (e.isPrimary === false) return;

        const movedDist = Math.hypot(e.clientX - singleTapStart.x, e.clientY - singleTapStart.y);
        const dtMs = Date.now() - singleTapStart.time;
        singleTapStart = null;

        if (movedDist > 16 || dtMs > 600) return;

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

      const cleanupPinch = attachPinchToScale(canvas);
      canvas.addEventListener('pointerdown', onArPointerDown);
      canvas.addEventListener('pointerup', onArPointerUp);

      buildBallScenePipelineModule._cleanup = () => {
        cleanupPinch();
        canvas.removeEventListener('pointerdown', onArPointerDown);
        canvas.removeEventListener('pointerup', onArPointerUp);
      };
    },
    onCameraStatusChange: () => {
      configureTextureRendererCover();
    },
    onCanvasSizeChange: () => {
      configureTextureRendererCover();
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

      if (isBallEnabledInAR && performance.now() < tapBounceUntil) {
        applyArScale();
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
      arGroup = null;
      arModel = null;
      arShadowDisc = null;
      arMixer = null;
      isBallEnabledInAR = false;
      hasSurfaceHit = false;
      lockedFloorY = null;
    }
  };
}

function enterARUI() {
  isInAR = true;
  isBallEnabledInAR = false;
  hasSurfaceHit = false;
  arScaleMultiplier = 1.0;
  applyArScale();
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
  arScaleMultiplier = 1.0;
  applyArScale();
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
    setInitialXrCanvasStyle(xrCanvas);
    container.appendChild(xrCanvas);

    try {
      configureTextureRendererCover();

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

      if (window.XR8.XrConfig && typeof window.XR8.XrConfig.canvas === 'function') {
        const canvasCfg = window.XR8.XrConfig.canvas();
        if (canvasCfg && canvasCfg.FILL_VIEWPORT) {
          runConfig.canvasConfig = { canvas: xrCanvas, fillMode: canvasCfg.FILL_VIEWPORT };
        }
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

function handleViewportResize() {
  if (!isInAR) {
    previewCamera.aspect = window.innerWidth / window.innerHeight;
    previewCamera.updateProjectionMatrix();
    previewRenderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    previewRenderer.setSize(window.innerWidth, window.innerHeight);
  }
}

window.addEventListener('resize', handleViewportResize);
if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', handleViewportResize);
}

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
