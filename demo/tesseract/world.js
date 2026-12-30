import { box, createPose, rotateBox } from '../geometry.js';

const bindings = {
  depth: { axis: 2, plane: [0, 1], moveRate: 8, rotationRate: 1.35 },
  vertical: { axis: 1, plane: [1, 2], moveRate: .025, rotationRate: .004 },
  horizontal: { axis: 0, plane: [0, 2], moveRate: .025, rotationRate: .004 },
  fourth: { axis: 3, plane: [2, 3], moveRate: .0025, rotationRate: .00045 },
};

export function createTesseractWorld() {
  const player = createPose();
  player.position = [0, .7, -19, 0];
  player.fov = 55;

  const tesseract = box([0, 0, 0, 0], [4.4, 4.4, 4.4, 4.4], 'a6c6ff', {
    turns: [[0, 2, .45], [1, 2, -.23], [0, 3, .58], [1, 3, .45], [2, 3, .31]],
    facetColors: ['83adff', '83adff', '95ecc4', '95ecc4', 'aa93f0', 'aa93f0', 'f1bd85', 'f1bd85'],
  });

  const world = { shapes: [tesseract] };
  const controls = {
    apply(mode, input, amount) {
      const { axis, plane, moveRate, rotationRate } = bindings[input];
      if (mode === 'move') {
        player.position[axis] += amount * moveRate;
        return;
      }
      world.shapes[0] = rotateBox(world.shapes[0], ...plane, amount * rotationRate);
    },
    reset() {
      world.shapes[0] = tesseract;
    },
  };

  return {
    world,
    player,
    controls,
    rendererOptions: {
      fog: [.09, .12, .19], wireframeSaturationBoost: .5, wireframeOverlayGain: 1.65, stereoTarget: tesseract.center,
    },
  };
}
