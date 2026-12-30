import { add, cameraFrame, copyPose, createNeighborhood, createPose, scale, turnPose } from './geometry.js';
import { createMinimap } from './minimap.js';
import { createRenderer } from './renderer.js';

const scene = document.querySelector('#scene');
const viewport = document.querySelector('#viewport');
const mapCanvas = document.querySelector('#minimap');
const captureButton = document.querySelector('#capture');
const sceneError = document.querySelector('#scene-error');
const viewMode = document.querySelector('#view-mode');
const layer = document.querySelector('#map-layer');
const headingMeter = document.querySelector('#heading-meter');
const headingValue = document.querySelector('#heading-value');
const coordinates = ['x', 'y', 'z', 'w'].map(axis => document.querySelector(`#position-${axis}`));
const renderButtons = document.querySelectorAll('[data-mode]');
const controlModeButtons = document.querySelectorAll('[data-control-mode]');
const controlLabels = document.querySelectorAll('[data-rotate][data-move]');
const rangeControl = document.querySelector('#slice-range');
const rangeValue = document.querySelector('#slice-distance');
const countControl = document.querySelector('#slice-count');
const countValue = document.querySelector('#slice-count-value');
const opacityControl = document.querySelector('#slice-opacity');
const opacityValue = document.querySelector('#slice-opacity-value');
const resetButton = document.querySelector('#reset-view');
const stereoControl = document.querySelector('#stereo-mode');
const stereoGuides = document.querySelector('#stereo-guides');
const stereoHint = document.querySelector('#stereo-hint');
const zwPanel = document.querySelector('#zw-panel');

const { world, player, controls, rendererOptions } = document.body.dataset.world === 'tesseract'
  ? (await import('./tesseract/world.js')).createTesseractWorld()
  : { world: createNeighborhood(), player: createPose() };
const drawMinimap = mapCanvas && createMinimap(mapCanvas, world);
const startPose = resetButton && copyPose(player);
const held = new Set();
const movementKeys = new Set(controls ? ['KeyW', 'KeyS'] : ['KeyW', 'KeyA', 'KeyS', 'KeyD']);
const captureLabel = captureButton.textContent;
let controlMode = 'rotate';
let renderScene;
let freeView;
let wireframe = false;
let sceneDirty = true;
let navigationDirty = true;
let shiftHeld = false;
let wasLocked = false;
let drag;
let dragged = false;

const zwDiagram = zwPanel && (await import('./tesseract/zw-diagram.js')).createZWDiagram(zwPanel, position => {
  player.position[3] = position;
  poseChanged(player);
}, () => { sceneDirty = true; });

function initializeRenderer() {
  try {
    renderScene = createRenderer(scene, rendererOptions);
    sceneError.hidden = true;
    captureButton.hidden = document.pointerLockElement === scene;
    sceneDirty = true;
  } catch (error) {
    console.error(error);
    captureButton.hidden = true;
    sceneError.textContent = 'The scene needs WebGL. Enable it in your browser to explore the neighborhood.';
    sceneError.hidden = false;
  }
}

function setView(view) {
  freeView = view;
  if (!controls) {
    viewMode.textContent = freeView ? 'Free view' : 'First person';
    viewMode.parentElement.classList.toggle('free', Boolean(freeView));
  }
  sceneDirty = true;
  navigationDirty = true;
}

function controlPose(shift) {
  if (!shift) return player;
  if (!freeView) setView(copyPose(player));
  return freeView;
}

function poseChanged(pose) {
  if (pose === player || !drawMinimap) navigationDirty = true;
  if (pose === (freeView ?? player)) sceneDirty = true;
}

function setControlMode(mode) {
  if (mode === controlMode) return;
  controlMode = mode;
  held.clear();
  viewMode.textContent = mode === 'rotate' ? 'Rotate mode' : 'Move mode';
  for (const button of controlModeButtons) button.setAttribute('aria-pressed', String(button.dataset.controlMode === mode));
  for (const label of controlLabels) label.textContent = label.dataset[mode];
}

function useTesseractControl(input, amount) {
  if (!amount) return;
  controls.apply(controlMode, input, amount);
  sceneDirty = true;
  if (controlMode === 'move') navigationDirty = true;
}

function look(deltaX, deltaY, shift) {
  if (!deltaX && !deltaY) return;
  if (controls) {
    useTesseractControl('vertical', -deltaY);
    useTesseractControl('horizontal', deltaX);
    return;
  }
  const pose = controlPose(shift);
  turnPose(pose, deltaX * .0025, -deltaY * .0025, 0);
  poseChanged(pose);
}

function move(seconds) {
  if (!seconds) return;
  const forward = Number(held.has('KeyW')) - Number(held.has('KeyS'));
  if (controls) {
    useTesseractControl('depth', forward * seconds);
    return;
  }
  const strafe = Number(held.has('KeyD')) - Number(held.has('KeyA'));
  if (!forward && !strafe) return;

  const pose = controlPose(shiftHeld);
  const basis = pose === player ? pose.basis : cameraFrame(pose).basis;
  const direction = add(scale(basis[2], forward), scale(basis[0], strafe));
  pose.position = add(pose.position, scale(direction, seconds * 8 / Math.hypot(forward, strafe)));
  poseChanged(pose);
}

function coordinateLabel(value) {
  const rounded = Math.round(value * 10) / 10;
  return rounded.toFixed(1).replace('-', '−');
}

function updateNavigation() {
  const pose = drawMinimap ? player : freeView ?? player;
  for (const [index, coordinate] of coordinates.entries()) {
    coordinate.textContent = coordinateLabel(pose.position[index]);
  }
  if (layer) layer.textContent = `W ${coordinateLabel(pose.position[3])}`;

  if (headingMeter) {
    const heading = Math.max(-1, Math.min(1, pose.basis[2][3]));
    const percent = Math.round(heading * 100);
    headingMeter.value = heading;
    headingMeter.style.setProperty('--heading', `${(heading + 1) * 50}%`);
    headingValue.textContent = `${percent > 0 ? '+' : ''}${percent}%`.replace('-', '−');
  }
  drawMinimap?.(player);
}

function useDragPrompt() {
  if (renderScene && document.pointerLockElement !== scene) {
    captureButton.textContent = controls ? 'Drag to rotate or move' : 'Drag the scene to look around';
  }
}

function captureMouse() {
  if (!renderScene || document.pointerLockElement === scene) return;
  if (!scene.requestPointerLock) {
    useDragPrompt();
    return;
  }
  try {
    scene.requestPointerLock()?.catch(useDragPrompt);
  } catch {
    useDragPrompt();
  }
}

captureButton.addEventListener('click', captureMouse);
scene.addEventListener('click', () => {
  if (!dragged) captureMouse();
});

document.addEventListener('pointerlockchange', () => {
  const locked = document.pointerLockElement === scene;
  captureButton.hidden = locked || !renderScene;
  if (locked) captureButton.textContent = captureLabel;
  if (wasLocked && !locked) {
    held.clear();
    shiftHeld = false;
    setView(undefined);
  }
  wasLocked = locked;
});

document.addEventListener('pointerlockerror', useDragPrompt);
document.addEventListener('mousemove', event => {
  if (document.pointerLockElement === scene) look(event.movementX, event.movementY, event.shiftKey);
});

scene.addEventListener('pointerdown', event => {
  if (event.button !== 0 || document.pointerLockElement === scene) return;
  dragged = false;
  drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
  scene.setPointerCapture(event.pointerId);
});

scene.addEventListener('pointermove', event => {
  if (!drag || drag.id !== event.pointerId || document.pointerLockElement === scene) return;
  const dx = event.clientX - drag.x;
  const dy = event.clientY - drag.y;
  if (!dragged && Math.hypot(dx, dy) < 4) return;
  dragged = true;
  drag.x = event.clientX;
  drag.y = event.clientY;
  look(dx, dy, event.shiftKey);
});

scene.addEventListener('lostpointercapture', () => { drag = undefined; });

viewport.addEventListener('wheel', event => {
  if (event.ctrlKey || event.deltaY === 0) return;
  event.preventDefault();
  const multiplier = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewport.clientHeight : 1;
  const pixels = -event.deltaY * multiplier;
  if (controls) {
    useTesseractControl('fourth', Math.max(-120, Math.min(120, pixels)));
    return;
  }
  const turn = Math.max(-.35, Math.min(.35, pixels * .0024));
  const pose = controlPose(event.shiftKey);
  turnPose(pose, 0, 0, turn);
  poseChanged(pose);
}, { passive: false });

window.addEventListener('keydown', event => {
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  shiftHeld = event.shiftKey;
  if (movementKeys.has(event.code)) {
    event.preventDefault();
    held.add(event.code);
  } else if (controls && event.code === 'KeyM' && !event.repeat) {
    event.preventDefault();
    setControlMode(controlMode === 'rotate' ? 'move' : 'rotate');
  } else if (event.key === '<' || event.key === '>') {
    event.preventDefault();
    const pose = freeView ?? player;
    pose.fov = Math.max(28, Math.min(100, pose.fov + (event.key === '<' ? -4 : 4)));
    sceneDirty = true;
  } else if (event.key === 'Escape') {
    held.clear();
    setView(undefined);
    if (document.pointerLockElement === scene) document.exitPointerLock();
  }
});

window.addEventListener('keyup', event => {
  shiftHeld = event.shiftKey;
  held.delete(event.code);
});

window.addEventListener('blur', () => {
  held.clear();
  shiftHeld = false;
});

for (const button of controlModeButtons) {
  button.addEventListener('click', () => setControlMode(button.dataset.controlMode));
}

for (const button of renderButtons) {
  button.addEventListener('click', () => {
    wireframe = button.dataset.mode === 'wireframe';
    for (const option of renderButtons) option.setAttribute('aria-pressed', String(option === button));
    viewport.classList.toggle('wireframe', wireframe);
    sceneDirty = true;
  });
}

function updateSliceControls() {
  const range = rangeControl.valueAsNumber;
  rangeValue.textContent = range ? `±${range.toFixed(1)}` : 'Single';
  rangeControl.setAttribute('aria-valuetext', range ? `${range} units on either side of the reference slice` : 'Single slice');
  if (countControl) {
    countValue.textContent = countControl.value;
    countControl.setAttribute('aria-valuetext', `${countControl.value} per side`);
  }
  if (opacityControl) {
    opacityValue.textContent = `${opacityControl.value}%`;
    opacityControl.setAttribute('aria-valuetext', `${opacityControl.value} percent`);
  }
  sceneDirty = true;
}

for (const control of [rangeControl, countControl, opacityControl]) control?.addEventListener('input', updateSliceControls);
updateSliceControls();

function updateStereoMode() {
  const mode = stereoControl.value;
  const isStereo = mode !== 'mono';
  if (isStereo) viewport.dataset.stereo = mode;
  else delete viewport.dataset.stereo;
  stereoGuides.hidden = !isStereo;
  stereoHint.hidden = !isStereo;
  stereoHint.textContent = {
    parallel: 'Look past the screen until the two dots merge.',
    crossed: 'Cross your eyes until the two dots merge.',
  }[mode] ?? '';
  sceneDirty = true;
}

if (stereoControl) {
  stereoControl.addEventListener('change', updateStereoMode);
  updateStereoMode();
}

resetButton?.addEventListener('click', () => {
  held.clear();
  Object.assign(player, copyPose(startPose));
  controls?.reset();
  setView(undefined);
});

scene.addEventListener('webglcontextlost', event => {
  event.preventDefault();
  renderScene = undefined;
  captureButton.hidden = true;
  sceneError.textContent = 'The graphics context was interrupted. Waiting for the browser to restore it.';
  sceneError.hidden = false;
});
scene.addEventListener('webglcontextrestored', initializeRenderer);

const resizeObserver = new ResizeObserver(() => {
  navigationDirty = true;
  sceneDirty = true;
});
resizeObserver.observe(scene);
if (mapCanvas) resizeObserver.observe(mapCanvas);
if (zwDiagram) resizeObserver.observe(zwDiagram.canvas);

initializeRenderer();
let previousTime;
function frame(time) {
  move(previousTime === undefined ? 0 : Math.min((time - previousTime) / 1000, .15));
  previousTime = time;
  if (sceneDirty) {
    const options = {
      range: rangeControl.valueAsNumber,
      layersPerSide: countControl?.valueAsNumber,
      opacity: opacityControl ? opacityControl.valueAsNumber / 100 : undefined,
      stereo: stereoControl?.value,
      selectedFacet: zwDiagram?.selectedFacet,
    };
    renderScene?.(world.shapes, cameraFrame(freeView ?? player), wireframe, options);
    zwDiagram?.draw(world.shapes[0], player.position[3], options);
    sceneDirty = false;
  }
  if (navigationDirty) {
    updateNavigation();
    navigationDirty = false;
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
