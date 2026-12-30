const EPSILON = 1e-7;

export const dot = (a, b) => a.reduce((sum, component, i) => sum + component * b[i], 0);
export const add = (a, b) => a.map((component, i) => component + b[i]);
export const subtract = (a, b) => a.map((component, i) => component - b[i]);
export const scale = (vector, factor) => vector.map(component => component * factor);
export const mix = (a, b, t) => a.map((component, i) => component + (b[i] - component) * t);

export function cross(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

export function unit(vector) {
  const length = Math.hypot(...vector);
  return length > EPSILON ? scale(vector, 1 / length) : vector;
}

const axes = Array.from({ length: 4 }, (_, axis) => Array.from({ length: 4 }, (_, i) => Number(i === axis)));

function rotatePair(basis, first, second, angle) {
  const a = basis[first];
  const b = basis[second];
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  basis[first] = add(scale(a, c), scale(b, s));
  basis[second] = add(scale(b, c), scale(a, -s));
}

export function createPose() {
  return { position: [0, 2.6, -14, 0], basis: [...axes], yaw: 0, pitch: -0.075, fourth: 0, fov: 61 };
}

export function copyPose(pose) {
  return { ...pose, position: [...pose.position], basis: [...pose.basis] };
}

export function turnPose(pose, yaw, pitch, fourth) {
  if (yaw || fourth) {
    pose.yaw = (pose.yaw + yaw) % (2 * Math.PI);
    pose.fourth = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, pose.fourth + fourth));
    pose.basis = [...axes];
    rotatePair(pose.basis, 2, 0, pose.yaw);
    rotatePair(pose.basis, 2, 3, pose.fourth);
  }
  pose.pitch = Math.max(-1.5, Math.min(1.5, pose.pitch + pitch));
}

export function cameraFrame(pose) {
  const basis = [...pose.basis];
  rotatePair(basis, 2, 1, pose.pitch);
  return { position: pose.position, basis, fov: pose.fov };
}

function cameraPoint(point, frame) {
  const relative = subtract(point, frame.position);
  return frame.basis.map(axis => dot(axis, relative));
}

const corners = Array.from({ length: 16 }, (_, index) => Array.from({ length: 4 }, (_, axis) => (index >> axis & 1) * 2 - 1));
const cornerFacets = corners.map(corner => corner.map((sign, axis) => axis * 2 + Number(sign > 0)));
const edges = corners.flatMap((corner, i) => corner.flatMap((sign, axis) => {
  if (sign > 0) return [];
  return [[i, i | (1 << axis), cornerFacets[i].filter(facet => facet >> 1 !== axis)]];
}));

function rgb(hex) {
  return hex.match(/../g).map(channel => parseInt(channel, 16) / 255);
}

function boxVertices(center, halfSize, basis) {
  return corners.map(corner => basis.reduce((point, axis, i) => {
    return add(point, scale(axis, corner[i] * halfSize[i]));
  }, center));
}

export function box(center, halfSize, hex, { turns = [], material = 0, facetColors } = {}) {
  const basis = [...axes];
  for (const [first, second, angle] of turns) rotatePair(basis, first, second, angle);

  const vertices = boxVertices(center, halfSize, basis);
  return { kind: 'box', center, halfSize, basis, vertices, color: rgb(hex), material, facetColors: facetColors?.map(rgb) };
}

export function rotateBox(shape, first, second, angle) {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const basis = shape.basis.map(direction => {
    const rotated = [...direction];
    rotated[first] = direction[first] * c - direction[second] * s;
    rotated[second] = direction[first] * s + direction[second] * c;
    return rotated;
  });
  return { ...shape, basis, vertices: boxVertices(shape.center, shape.halfSize, basis) };
}

export function sphere(center, radius, hex) {
  return { kind: 'sphere', center, radius, color: rgb(hex), material: 0 };
}

export function boxFacetVertices(shape, facet) {
  return shape.vertices.filter((_, index) => cornerFacets[index].includes(facet));
}

export function neighborSliceOffsets(range, layersPerSide, opacity) {
  if (!range || !layersPerSide || !opacity) return [];
  return Array.from({ length: layersPerSide }, (_, index) => range * (index + 1) / layersPerSide);
}

function sliceBox(points, normals, offset, selectedFacet) {
  const facets = Array.from({ length: 8 }, () => []);
  function addPoint(vertex, membership) {
    const point = vertex.slice(0, 3);
    for (const facet of membership) facets[facet].push(point);
  }

  for (const [index, point] of points.entries()) {
    if (Math.abs(point[3] - offset) <= EPSILON) addPoint(point, cornerFacets[index]);
  }

  for (const [a, b, membership] of edges) {
    const start = points[a];
    const end = points[b];
    const d0 = start[3] - offset;
    const d1 = end[3] - offset;
    if (Math.abs(d0) <= EPSILON || Math.abs(d1) <= EPSILON || d0 * d1 >= 0) continue;
    addPoint(mix(start, end, d0 / (d0 - d1)), membership);
  }

  const selectedPoints = facets[selectedFacet];
  const faces = [];
  for (const [index, vertices] of facets.entries()) {
    if (vertices.length < 3) continue;
    const sign = index % 2 ? 1 : -1;
    const axis = normals[index >> 1];
    if (Math.hypot(...axis) <= EPSILON) continue;

    const normal = scale(axis, sign);
    // A plane can contain a facet of the slice along two coincident box facets.
    if (faces.some(face => face.vertices.length === vertices.length && vertices.every(vertex => face.vertices.includes(vertex)))) continue;
    const center = scale(vertices.reduce(add), 1 / vertices.length);
    const u = unit(subtract(vertices[0], center));
    if (Math.hypot(...u) <= EPSILON) continue;
    const v = cross(normal, u);
    const angle = point => Math.atan2(dot(subtract(point, center), v), dot(subtract(point, center), u));
    vertices.sort((a, b) => angle(a) - angle(b));
    const highlights = selectedPoints?.length ? vertices.map(vertex => selectedPoints.includes(vertex)) : undefined;
    faces.push({ vertices, normal, facet: index, highlights });
  }
  return faces;
}

export function createSliceSampler(shape, frame) {
  // Parallel planes differ only in their fourth camera coordinate.
  if (shape.kind === 'sphere') {
    const [x, y, z, distance] = cameraPoint(shape.center, frame);
    const center = [x, y, z];
    return offset => {
      const radiusSquared = shape.radius ** 2 - (distance - offset) ** 2;
      return radiusSquared > EPSILON ? { center, radius: Math.sqrt(radiusSquared) } : null;
    };
  }

  const points = shape.vertices.map(vertex => cameraPoint(vertex, frame));
  const distances = points.map(point => point[3]);
  const min = Math.min(...distances) - EPSILON;
  const max = Math.max(...distances) + EPSILON;
  const spatialAxes = frame.basis.slice(0, 3);
  const normals = shape.basis.map(axis => unit(spatialAxes.map(direction => dot(axis, direction))));
  return (offset, selectedFacet) => offset < min || offset > max ? [] : sliceBox(points, normals, offset, selectedFacet);
}

export function createNeighborhood() {
  const shapes = [];
  const roads = [];
  const landmarks = [];

  function slab(x0, x1, z0, z1, w0, w1, bottom, top, hex, material = 0) {
    const low = [x0, bottom, z0, w0];
    const high = [x1, top, z1, w1];
    shapes.push(box(mix(low, high, .5), scale(subtract(high, low), .5), hex, { material }));
  }

  function road(x0, x1, z0, z1, w0, w1) {
    roads.push({ x0, x1, z0, z1, w0, w1 });
    slab(x0 - .38, x1 + .38, z0 - .38, z1 + .38, w0 - .3, w1 + .3, -.07, .018, '9ba29b');
    slab(x0, x1, z0, z1, w0, w1, -.05, .044, '657277');
  }

  function marker(shape, name, hex, extent) {
    const [x, , z, w] = shape.center;
    shapes.push(shape);
    landmarks.push({ name, x, z, w, extent, color: `#${hex}` });
  }

  function orb(name, center, radius, hex) {
    marker(sphere(center, radius, hex), name, hex, radius);
  }

  function block(name, center, halfSize, hex, turns = []) {
    const shape = box(center, halfSize, hex, { turns });
    const extent = Math.max(...shape.vertices.map(vertex => Math.abs(vertex[3] - center[3])));
    marker(shape, name, hex, extent);
  }

  slab(-155, 155, -155, 155, -120, 120, -.6, 0, '638452', 1);

  road(-3.8, 3.8, -52, 57, -5.2, 5.2);
  road(-36, 36, 18, 24, -7, 7);
  road(-28, 29, -28, -22, -5.5, 5.5);
  road(-28, -23, -25, 21, -5.7, 5.7);
  road(24, 29, -25, 21, -5.7, 5.7);

  road(-4.6, 4.6, 18, 24, -22, 22);
  road(-16, 26, 18, 24, 10, 23);
  road(10, 16, -29, 21, 10, 23);
  road(-27, 14, 18, 24, -23, -10);
  road(-17, -11, -31, 21, -23, -10);

  for (let z = -48; z < 55; z += 4) {
    if ((z > -30 && z < -22) || (z > 16 && z < 24)) continue;
    slab(-.084, .084, z, z + 1.95, -5.15, 5.15, .041, .048, 'd3d7c4');
  }

  block('Violet', [-7.3, 2.6, .8, 0], [2.4, 2.5, 2.4, 3.1], '9e78ef', [[0, 2, .62], [0, 3, .25]]);
  orb('Ember', [7.2, 2.65, 3, 0], 2.6, 'ff9b53');
  block('Spire', [-8.7, 4.1, 13.8, 0], [1.45, 4.1, 1.45, 2.5], '57d6cf', [[0, 2, -.28], [2, 3, .38]]);
  orb('Rose', [10.3, 2.1, 15.5, 3.7], 3.3, 'f571a0');
  block('Aster', [11, 3, 31, 0], [3, 3, 3, 3], 'e7d161', [[0, 2, .40], [1, 3, .28]]);
  orb('Azure', [-15, 2.1, 28, 0], 2.1, '6ca8ff');
  block('Clover', [-16, 1.4, -12, 0], [1.4, 1.4, 2, 2], 'b6de67', [[0, 2, -.2]]);
  block('Coral', [17.5, 2.1, -13, 0], [2.1, 2.1, 2.1, 2.1], 'e97574', [[0, 2, .5]]);

  orb('Halo', [8.4, 3.0, -13, 14], 3.4, 'ffe17c');
  block('Mint', [18, 3.5, 8, 16], [2, 3.5, 2, 3], '7decab', [[2, 3, .45]]);
  orb('Indigo', [21, 2.4, 27, 16], 2.4, '8f9bff');
  block('Magenta', [-9.4, 2.7, 6, -14], [2.6, 2.6, 2.6, 3.1], 'f181cc', [[0, 2, .35], [0, 3, .4]]);
  orb('Glacier', [-13, 2.5, -14, -16], 2.5, '82dcf1');
  block('Ochre', [-19, 2.2, 28, -16], [2.2, 2.2, 2.2, 2.2], 'dfaa67', [[0, 2, -.2]]);

  return { shapes, roads, landmarks };
}
