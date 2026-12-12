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
const rangeControl = document.querySelector('#slice-range');
const rangeValue = document.querySelector('#slice-distance');

const world = createNeighborhood();
const player = createPose();
const drawMinimap = createMinimap(mapCanvas, world);
const held = new Set();
const movementKeys = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD']);
let renderScene;
let freeView;
let wireframe = false;
let sceneDirty = true;
let navigationDirty = true;
let shiftHeld = false;
let wasLocked = false;
let drag;
let dragged = false;

function initializeRenderer() {
  try {
    renderScene = createRenderer(scene);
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
  viewMode.textContent = freeView ? 'Free view' : 'First person';
  viewMode.parentElement.classList.toggle('free', Boolean(freeView));
  sceneDirty = true;
}

function controlPose(shift) {
  if (!shift) return player;
  if (!freeView) setView(copyPose(player));
  return freeView;
}

function poseChanged(pose) {
  if (pose === player) navigationDirty = true;
  if (pose === (freeView ?? player)) sceneDirty = true;
}

function look(deltaX, deltaY, shift) {
  if (!deltaX && !deltaY) return;
  const pose = controlPose(shift);
  turnPose(pose, deltaX * .0025, -deltaY * .0025, 0);
  poseChanged(pose);
}

function move(seconds) {
  const forward = Number(held.has('KeyW')) - Number(held.has('KeyS'));
  const strafe = Number(held.has('KeyD')) - Number(held.has('KeyA'));
  if (!seconds || (!forward && !strafe)) return;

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
  for (const [index, coordinate] of coordinates.entries()) {
    coordinate.textContent = coordinateLabel(player.position[index]);
  }
  layer.textContent = `W ${coordinateLabel(player.position[3])}`;

  const heading = Math.max(-1, Math.min(1, player.basis[2][3]));
  const percent = Math.round(heading * 100);
  headingMeter.value = heading;
  headingMeter.style.setProperty('--heading', `${(heading + 1) * 50}%`);
  headingValue.textContent = `${percent > 0 ? '+' : ''}${percent}%`.replace('-', '−');
  drawMinimap(player);
}

function useDragPrompt() {
  if (renderScene && document.pointerLockElement !== scene) captureButton.textContent = 'Drag the scene to look around';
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
  if (locked) captureButton.textContent = 'Click to look around';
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
  const turn = Math.max(-.35, Math.min(.35, -event.deltaY * multiplier * .0024));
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

for (const button of renderButtons) {
  button.addEventListener('click', () => {
    wireframe = button.dataset.mode === 'wireframe';
    for (const option of renderButtons) option.setAttribute('aria-pressed', String(option === button));
    viewport.classList.toggle('wireframe', wireframe);
    sceneDirty = true;
  });
}

rangeControl.addEventListener('input', () => {
  const range = rangeControl.valueAsNumber;
  rangeValue.textContent = range ? `±${range.toFixed(1)}` : 'Single';
  rangeControl.setAttribute('aria-valuetext', range ? `${range} units on either side of the reference slice` : 'Single slice');
  sceneDirty = true;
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
resizeObserver.observe(viewport);
resizeObserver.observe(mapCanvas);

initializeRenderer();
let previousTime;
function frame(time) {
  move(previousTime === undefined ? 0 : Math.min((time - previousTime) / 1000, .15));
  previousTime = time;
  if (sceneDirty && renderScene) {
    renderScene(world.shapes, cameraFrame(freeView ?? player), wireframe, rangeControl.valueAsNumber);
    sceneDirty = false;
  }
  if (navigationDirty) {
    updateNavigation();
    navigationDirty = false;
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
