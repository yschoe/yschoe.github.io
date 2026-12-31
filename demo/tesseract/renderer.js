import { add, createSliceSampler, cross, dot, neighborSliceOffsets, scale, subtract, unit } from './geometry.js';

export const cellHighlightColor = [1, .76, .38];

const vertexSource = `
  attribute vec3 aPosition;
  attribute vec3 aColor;
  attribute float aMaterial;

  uniform float uFocus;
  uniform float uAspect;
  uniform float uEyeShift;
  uniform vec3 uOrigin;
  uniform mat3 uFrame;

  varying vec3 vWorld;
  varying vec3 vColor;
  varying float vMaterial;
  varying float vDepth;

  void main() {
    float near = 0.08;
    float far = 220.0;
    gl_Position = vec4(
      uFocus * (aPosition.x + uEyeShift * aPosition.z) / uAspect,
      uFocus * aPosition.y,
      ((far + near) * aPosition.z - 2.0 * far * near) / (far - near),
      aPosition.z
    );
    vWorld = uOrigin + uFrame * aPosition;
    vColor = aColor;
    vMaterial = aMaterial;
    vDepth = aPosition.z;
  }
`;

const fragmentSource = `
  precision mediump float;

  uniform vec3 uFog;

  varying vec3 vWorld;
  varying vec3 vColor;
  varying float vMaterial;
  varying float vDepth;

  void main() {
    vec3 color = vColor;
    if (vMaterial > 0.5) {
      vec2 grid = abs(fract(vWorld.xz / 5.0 + 0.5) - 0.5) * 5.0;
      float line = 1.0 - smoothstep(0.02, 0.065, min(grid.x, grid.y));
      float fade = 1.0 - smoothstep(14.0, 65.0, vDepth);
      float variation = sin(vWorld.x * 0.33) * sin(vWorld.z * 0.38);
      color *= 1.0 + 0.045 * variation + line * fade * 0.13;
    }
    float fog = smoothstep(27.0, 126.0, vDepth) * 0.94;
    gl_FragColor = vec4(mix(color, uFog, fog), 1.0);
  }
`;

const compositeVertexSource = `
  attribute vec2 aPosition;
  varying vec2 vUV;

  void main() {
    vUV = aPosition * 0.5 + 0.5;
    gl_Position = vec4(aPosition, 0.0, 1.0);
  }
`;

const compositeFragmentSource = `
  #ifdef GL_FRAGMENT_PRECISION_HIGH
  precision highp float;
  #else
  precision mediump float;
  #endif

  uniform sampler2D uReference;
  uniform sampler2D uImage;
  uniform bool uResolve;
  uniform float uWeight;
  uniform float uSaturation;
  uniform float uOpacityLimit;
  varying vec2 vUV;

  void main() {
    vec4 reference = texture2D(uReference, vUV);
    vec4 image = texture2D(uImage, vUV);
    if (uResolve) {
      image *= min(1.0, uOpacityLimit / max(image.a, 0.001));
      float referenceOpacity = reference.a * (1.0 - image.a);
      gl_FragColor = vec4(reference.rgb * referenceOpacity, referenceOpacity) + image;
      return;
    }

    // Keep coincident surfaces from fading just because several planes intersect them.
    float difference = smoothstep(0.02, 0.08, length(image.rgb - reference.rgb));
    float opacity = uWeight * image.a * mix(1.0, difference, reference.a);
    float luminance = dot(image.rgb, vec3(0.2126, 0.7152, 0.0722));
    vec3 color = mix(vec3(luminance), image.rgb, uSaturation);
    gl_FragColor = vec4(color * opacity, opacity);
  }
`;

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const error = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(error);
  }
  return shader;
}

function createProgram(gl, vertexSource, fragmentSource) {
  const vertex = compile(gl, gl.VERTEX_SHADER, vertexSource);
  const fragment = compile(gl, gl.FRAGMENT_SHADER, fragmentSource);
  const program = gl.createProgram();
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  return program;
}

function createSliceCompositor(gl) {
  const program = createProgram(gl, compositeVertexSource, compositeFragmentSource);
  const position = gl.getAttribLocation(program, 'aPosition');
  const uniforms = Object.fromEntries(['uReference', 'uImage', 'uResolve', 'uWeight', 'uSaturation', 'uOpacityLimit'].map(name => {
    return [name, gl.getUniformLocation(program, name)];
  }));
  const triangle = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, triangle);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);

  const framebuffer = gl.createFramebuffer();
  const depth = gl.createRenderbuffer();
  const reference = gl.createTexture();
  const neighbor = gl.createTexture();
  const overlay = gl.createTexture();
  let textureWidth = 0;
  let textureHeight = 0;

  function resize(width, height) {
    if (textureWidth === width && textureHeight === height) return;
    textureWidth = width;
    textureHeight = height;

    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_STENCIL, width, height);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_STENCIL_ATTACHMENT, gl.RENDERBUFFER, depth);
    gl.activeTexture(gl.TEXTURE0);
    for (const texture of [reference, neighbor, overlay]) {
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    }
  }

  function target(texture) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, texture ? framebuffer : null);
    if (texture) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  }

  function paint(image, { resolve = false, weight = 0, saturation = 0, opacityLimit = 1 } = {}) {
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, triangle);
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, reference);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, image);
    gl.uniform1i(uniforms.uReference, 0);
    gl.uniform1i(uniforms.uImage, 1);
    gl.uniform1i(uniforms.uResolve, Number(resolve));
    gl.uniform1f(uniforms.uWeight, weight);
    gl.uniform1f(uniforms.uSaturation, saturation);
    gl.uniform1f(uniforms.uOpacityLimit, opacityLimit);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disableVertexAttribArray(position);
  }

  function accumulate(weight, saturation) {
    target(overlay);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    paint(neighbor, { weight, saturation });
    gl.disable(gl.BLEND);
  }

  function resolve(opacityLimit) {
    target(null);
    paint(overlay, { resolve: true, opacityLimit });
  }

  return { resize, target, reference, neighbor, overlay, accumulate, resolve };
}

function sphereMesh(rings, sectors) {
  const vertices = [[0, 1, 0]];
  const faces = [];
  const edges = [];

  for (let ring = 1; ring < rings; ring++) {
    const latitude = Math.PI * ring / rings;
    for (let sector = 0; sector < sectors; sector++) {
      const longitude = 2 * Math.PI * (sector + (ring % 2) * .5) / sectors;
      vertices.push([
        Math.sin(latitude) * Math.cos(longitude),
        Math.cos(latitude),
        Math.sin(latitude) * Math.sin(longitude),
      ]);
    }
  }
  const south = vertices.push([0, -1, 0]) - 1;

  for (let ring = 0; ring < rings - 1; ring++) {
    for (let sector = 0; sector < sectors; sector++) {
      const next = (sector + 1) % sectors;
      const a = 1 + ring * sectors + sector;
      const b = 1 + ring * sectors + next;
      edges.push([a, b]);
      if (ring === 0) {
        faces.push([0, a, b]);
        edges.push([0, a]);
      }
      if (ring === rings - 2) {
        faces.push([south, b, a]);
        edges.push([south, a]);
        continue;
      }
      const c = a + sectors;
      const d = b + sectors;
      edges.push([a, c]);
      if (ring % 2 === 1) {
        faces.push([a, b, c], [b, d, c]);
        edges.push([b, c]);
      } else {
        faces.push([a, b, d], [a, d, c]);
        edges.push([a, d]);
      }
    }
  }

  const shadedFaces = faces.map(indices => {
    const [a, b, c] = indices.map(index => vertices[index]);
    const normal = unit(cross(subtract(b, a), subtract(c, a)));
    return { indices, normal: dot(normal, a) > 0 ? normal : scale(normal, -1) };
  });
  return { vertices, faces: shadedFaces, edges };
}

const orbMesh = sphereMesh(9, 16);
const sunlight = unit([-.55, .86, -.43, .14]);

function litColor(color, normal, light) {
  const intensity = .61 + .46 * Math.max(0, dot(normal, light));
  return color.map(channel => Math.min(1, channel * intensity + .025));
}

function brightColor(color) {
  return color.map(channel => .14 + .86 * channel);
}

function appendVertex(buffer, point, color, material = 0) {
  buffer.push(...point, ...color, material);
}

function appendBox(triangles, lines, shape, faces, light, wireframe) {
  if (!faces.length) return;
  const seenEdges = new Map();
  const edgeColor = brightColor(shape.color);
  for (const { vertices, normal, facet, highlights } of faces) {
    if (!wireframe || shape.material === 1) {
      const faceColor = highlights?.every(Boolean) ? cellHighlightColor : shape.facetColors?.[facet] ?? shape.color;
      const color = wireframe ? [.105, .17, .153] : litColor(faceColor, normal, light);
      for (let i = 1; i < vertices.length - 1; i++) {
        for (const point of [vertices[0], vertices[i], vertices[i + 1]]) {
          appendVertex(triangles, point, color, shape.material);
        }
      }
    }

    if (wireframe && shape.material !== 1) {
      for (const [i, a] of vertices.entries()) {
        const next = (i + 1) % vertices.length;
        const b = vertices[next];
        if (seenEdges.get(b)?.has(a) || seenEdges.get(a)?.has(b)) continue;
        if (!seenEdges.has(a)) seenEdges.set(a, new Set());
        seenEdges.get(a).add(b);
        const color = highlights?.[i] && highlights[next] ? cellHighlightColor : edgeColor;
        appendVertex(lines, a, color);
        appendVertex(lines, b, color);
      }
    }
  }
}

function appendSphere(triangles, lines, shape, section, light, wireframe) {
  if (!section) return;
  const points = orbMesh.vertices.map(vertex => add(section.center, scale(vertex, section.radius)));

  if (wireframe) {
    const color = brightColor(shape.color);
    for (const [a, b] of orbMesh.edges) {
      appendVertex(lines, points[a], color);
      appendVertex(lines, points[b], color);
    }
    return;
  }

  for (const { indices, normal } of orbMesh.faces) {
    const color = litColor(shape.color, normal, light);
    for (const index of indices) appendVertex(triangles, points[index], color);
  }
}

export function resizeCanvas(canvas) {
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  const width = Math.max(1, Math.round(canvas.clientWidth * ratio));
  const height = Math.max(1, Math.round(canvas.clientHeight * ratio));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  return [width, height];
}

export function createRenderer(canvas, {
  fog, wireframeSaturationBoost = 0, wireframeOverlayGain = 1, stereoTarget = [0, 0, 0, 0],
} = {}) {
  const gl = canvas.getContext('webgl', { antialias: true });
  if (!gl) throw new Error('WebGL is unavailable.');

  const program = createProgram(gl, vertexSource, fragmentSource);
  const compositor = createSliceCompositor(gl);
  const buffer = gl.createBuffer();
  const attributes = ['aPosition', 'aColor', 'aMaterial'].map(name => gl.getAttribLocation(program, name));
  const uniforms = Object.fromEntries(['uFocus', 'uAspect', 'uEyeShift', 'uOrigin', 'uFrame', 'uFog'].map(name => {
    return [name, gl.getUniformLocation(program, name)];
  }));

  gl.depthFunc(gl.LEQUAL);

  function draw(bufferData, type) {
    if (!bufferData.length) return;
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(bufferData), gl.DYNAMIC_DRAW);
    gl.drawArrays(type, 0, bufferData.length / 7);
  }

  function paintSlice(samples, frame, light, wireframe, selectedFacet, offset, target) {
    const triangles = [];
    const lines = [];

    for (const { shape, sample } of samples) {
      const section = sample(offset, selectedFacet);
      if (shape.kind === 'sphere') appendSphere(triangles, lines, shape, section, light, wireframe);
      else appendBox(triangles, lines, shape, section, light, wireframe);
    }

    if (offset && !triangles.length && !lines.length) return false;
    compositor.target(target);
    gl.enable(gl.DEPTH_TEST);
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    for (const [index, attribute] of attributes.entries()) {
      gl.enableVertexAttribArray(attribute);
      gl.vertexAttribPointer(attribute, index === 2 ? 1 : 3, gl.FLOAT, false, 28, index * 12);
    }
    if (target) gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const origin = add(frame.position, scale(frame.basis[3], offset));
    gl.uniform3fv(uniforms.uOrigin, origin.slice(0, 3));
    draw(triangles, gl.TRIANGLES);
    draw(lines, gl.LINES);
    for (const attribute of attributes) gl.disableVertexAttribArray(attribute);
    return true;
  }

  function paintView(shapes, frame, wireframe, { range = 0, layersPerSide = 2, opacity = .46, selectedFacet }, view) {
    const { x, width, height, eyeShift = 0 } = view;
    const axes = frame.basis.slice(0, 3);
    const light = axes.map(axis => dot(axis, sunlight));
    const samples = shapes.map(shape => ({ shape, sample: createSliceSampler(shape, frame) }));

    gl.useProgram(program);
    gl.uniform1f(uniforms.uFocus, 1 / Math.tan(frame.fov * Math.PI / 360));
    gl.uniform1f(uniforms.uAspect, width / height);
    gl.uniform1f(uniforms.uEyeShift, eyeShift);
    gl.uniformMatrix3fv(uniforms.uFrame, false, axes.flatMap(axis => axis.slice(0, 3)));
    gl.uniform3fv(uniforms.uFog, fog ?? (wireframe ? [.12, .20, .20] : [.62, .74, .65]));

    const offsets = neighborSliceOffsets(range, layersPerSide, opacity);
    if (!offsets.length) {
      gl.viewport(x, 0, width, height);
      paintSlice(samples, frame, light, wireframe, selectedFacet, 0);
      return;
    }

    const weights = offsets.map(offset => 1 - .72 * offset / range);
    const overlayGain = wireframe ? wireframeOverlayGain : 1;
    const weightScale = opacity * overlayGain / (2 * weights.reduce((sum, weight) => sum + weight, 0));
    const saturationBoost = wireframe ? wireframeSaturationBoost : 0;

    gl.viewport(0, 0, width, height);
    compositor.resize(width, height);
    paintSlice(samples, frame, light, wireframe, selectedFacet, 0, compositor.reference);
    compositor.target(compositor.overlay);
    gl.clear(gl.COLOR_BUFFER_BIT);
    // Reuse one depth-tested layer and sum its contribution. The buffer count stays fixed.
    for (const [index, offset] of offsets.entries()) {
      const weight = weights[index] * weightScale;
      const fadedSaturation = .85 - .60 * offset / range;
      const saturation = fadedSaturation + (1 - fadedSaturation) * saturationBoost;
      for (const sign of [-1, 1]) {
        if (paintSlice(samples, frame, light, wireframe, selectedFacet, sign * offset, compositor.neighbor)) {
          compositor.accumulate(weight, saturation);
        }
      }
    }
    gl.viewport(x, 0, width, height);
    compositor.resolve(overlayGain > 1 ? opacity : 1);
  }

  return (shapes, frame, wireframe, options = {}) => {
    const [width, height] = resizeCanvas(canvas);
    compositor.target(null);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    const { stereo } = options;
    if (stereo !== 'parallel' && stereo !== 'crossed') {
      paintView(shapes, frame, wireframe, options, { x: 0, width, height });
      return;
    }

    const gap = Math.round(10 * width / Math.max(1, canvas.clientWidth));
    const eyeWidth = Math.floor((width - gap) / 2);
    if (eyeWidth < 1) return;

    const convergence = Math.max(4, dot(subtract(stereoTarget, frame.position), frame.basis[2]));
    const halfSeparation = Math.min(.4, convergence * .025);
    const leftOffset = stereo === 'parallel' ? -halfSeparation : halfSeparation;
    for (const [x, offset] of [[0, leftOffset], [width - eyeWidth, -leftOffset]]) {
      // Translate along the camera's horizontal axis and shift the frustum to match at the convergence plane.
      const position = add(frame.position, scale(frame.basis[0], offset));
      paintView(shapes, { ...frame, position }, wireframe, options, {
        x, width: eyeWidth, height, eyeShift: offset / convergence,
      });
    }
  };
}
