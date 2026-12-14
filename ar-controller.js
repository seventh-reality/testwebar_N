// ar-controller.js
// Handles 3D view, WebXR AR session UI, ball touch/click, and animation playback

(function () {
  const viewer = document.getElementById('viewer');
  const mode3dUi = document.getElementById('mode-3d-ui');
  const arOverlay = document.getElementById('ar-overlay');
  const toggleAnim3dBtn = document.getElementById('toggle-anim-3d-btn');
  const nextAnim3dBtn = document.getElementById('next-anim-3d-btn');
  const resetCamBtn = document.getElementById('reset-cam-btn');
  const arPlayBtn = document.getElementById('ar-play-btn');
  const arPromptText = document.getElementById('ar-prompt-text');
  const animLabel = document.getElementById('anim-label');
  const statusMsg = document.getElementById('status-msg');

  if (!viewer) return;

  let isPlaying = false;
  let animations = [];
  let currentAnimIndex = 0;
  let isInAR = false;
  let lastActionTime = 0;

  function showToast(message) {
    if (!statusMsg) return;
    statusMsg.textContent = message;
    statusMsg.style.display = 'block';
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => {
      statusMsg.style.display = 'none';
    }, 3500);
  }

  function updateLabels() {
    if (isPlaying) {
      if (arPlayBtn) {
        arPlayBtn.textContent = '⏸ Pause Animation';
        arPlayBtn.classList.add('playing');
      }
      if (arPromptText) {
        arPromptText.textContent = '✨ Ball animating! Tap to pause';
      }
      if (toggleAnim3dBtn) {
        toggleAnim3dBtn.textContent = '⏸ Pause Anim';
        toggleAnim3dBtn.classList.add('active');
      }
    } else {
      if (arPlayBtn) {
        arPlayBtn.textContent = '▶ Play Animation';
        arPlayBtn.classList.remove('playing');
      }
      if (arPromptText) {
        arPromptText.textContent = '👆 Click the button or touch the ball';
      }
      if (toggleAnim3dBtn) {
        toggleAnim3dBtn.textContent = '▶ Play Anim';
        toggleAnim3dBtn.classList.remove('active');
      }
    }
  }

  function startAnimation(fromStart = true) {
    if (!animations.length) {
      showToast('ball.glb lo animation ledu!');
      return;
    }
    if (!viewer.animationName) {
      viewer.animationName = animations[currentAnimIndex];
    }
    if (fromStart) {
      viewer.currentTime = 0;
    }
    viewer.play();
    isPlaying = true;
    updateLabels();
  }

  function stopAnimation() {
    viewer.pause();
    isPlaying = false;
    updateLabels();
  }

  function toggleAnimation() {
    const now = Date.now();
    if (now - lastActionTime < 220) return;
    lastActionTime = now;

    if (!animations.length) {
      showToast('No animation found in ball.glb');
      return;
    }

    if (isPlaying) {
      stopAnimation();
    } else {
      startAnimation(true);
    }
  }

  // Load model animations
  viewer.addEventListener('load', () => {
    animations = viewer.availableAnimations || [];
    if (animations.length > 0) {
      currentAnimIndex = 0;
      viewer.animationName = animations[0];
      if (animLabel) animLabel.textContent = `Anim: ${animations[0]}`;
    } else {
      if (animLabel) animLabel.textContent = 'Anim: None in GLB';
      if (arPromptText) arPromptText.textContent = 'No animation found in ball.glb';
    }

    stopAnimation();
  });

  // Touch / Click on ball (3D or WebXR AR)
  viewer.addEventListener('click', () => {
    toggleAnimation();
  });

  viewer.addEventListener('pointerup', (e) => {
    if (isInAR && e.target === viewer) {
      toggleAnimation();
    }
  });

  // AR Play/Pause Button inside AR Overlay
  if (arPlayBtn) {
    ['click', 'pointerup'].forEach((evtName) => {
      arPlayBtn.addEventListener(evtName, (e) => {
        e.stopPropagation();
        e.preventDefault();
        toggleAnimation();
      });
    });

    arPlayBtn.addEventListener('beforexrselect', (e) => {
      e.preventDefault();
    });
  }

  // 3D Controls
  if (toggleAnim3dBtn) {
    toggleAnim3dBtn.addEventListener('click', () => toggleAnimation());
  }

  if (nextAnim3dBtn) {
    nextAnim3dBtn.addEventListener('click', () => {
      if (!animations.length) return;
      currentAnimIndex = (currentAnimIndex + 1) % animations.length;
      const name = animations[currentAnimIndex];
      viewer.animationName = name;
      if (animLabel) animLabel.textContent = `Anim: ${name}`;
      startAnimation(true);
    });
  }

  if (resetCamBtn) {
    resetCamBtn.addEventListener('click', () => {
      viewer.cameraOrbit = 'auto auto auto';
      viewer.fieldOfView = 'auto';
    });
  }

  // AR Session lifecycle
  function activateAROverlay() {
    isInAR = true;
    if (arOverlay) arOverlay.classList.add('active-ar');
    if (mode3dUi) mode3dUi.classList.add('hidden');
    stopAnimation();
    if (arPromptText) {
      arPromptText.textContent = animations.length
        ? '👆 Click the button or touch the ball'
        : 'No animation found in ball.glb';
    }
  }

  function deactivateAROverlay() {
    isInAR = false;
    if (arOverlay) arOverlay.classList.remove('active-ar');
    if (mode3dUi) mode3dUi.classList.remove('hidden');
  }

  viewer.addEventListener('ar-status', (event) => {
    const status = event.detail.status;
    if (status === 'session-started') {
      activateAROverlay();
    } else if (status === 'not-presenting') {
      deactivateAROverlay();
    } else if (status === 'failed') {
      deactivateAROverlay();
      showToast('WebXR AR failed on this device.');
    }
  });
})();
