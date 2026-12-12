import { add, createSliceSampler, cross, dot, scale, subtract, unit } from './geometry.js';

const vertexSource = `
  attribute vec3 aPosition;
  attribute vec3 aColor;
  attribute float aMaterial;

  uniform float uFocus;
  uniform float uAspect;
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
      uFocus * aPosition.x / uAspect,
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

const sliceOffsets = [0, -.5, .5, -1, 1];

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

  uniform sampler2D uSlices[5];
  varying vec2 vUV;

  vec4 contribution(vec4 sampleColor, vec4 reference, float weight, float saturation) {
    // Keep coincident surfaces from fading just because several planes intersect them.
    float difference = smoothstep(0.02, 0.08, length(sampleColor.rgb - reference.rgb));
    float opacity = weight * sampleColor.a * mix(1.0, difference, reference.a);
    float luminance = dot(sampleColor.rgb, vec3(0.2126, 0.7152, 0.0722));
    vec3 color = mix(vec3(luminance), sampleColor.rgb, saturation);
    return vec4(color * opacity, opacity);
  }

  void main() {
    vec4 reference = texture2D(uSlices[0], vUV);
    vec4 neighbors = contribution(texture2D(uSlices[1], vUV), reference, 0.16, 0.55)
                   + contribution(texture2D(uSlices[2], vUV), reference, 0.16, 0.55)
                   + contribution(texture2D(uSlices[3], vUV), reference, 0.07, 0.25)
                   + contribution(texture2D(uSlices[4], vUV), reference, 0.07, 0.25);
    float referenceOpacity = reference.a * (1.0 - neighbors.a);
    gl_FragColor = vec4(reference.rgb * referenceOpacity, referenceOpacity) + neighbors;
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
  const samplers = gl.getUniformLocation(program, 'uSlices[0]');
  const triangle = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, triangle);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);

  const framebuffer = gl.createFramebuffer();
  const depth = gl.createRenderbuffer();
  const textures = sliceOffsets.map(() => gl.createTexture());
  let textureWidth = 0;
  let textureHeight = 0;

  function bind(width, height) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    if (textureWidth === width && textureHeight === height) return;
    textureWidth = width;
    textureHeight = height;

    gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_STENCIL, width, height);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_STENCIL_ATTACHMENT, gl.RENDERBUFFER, depth);
    gl.activeTexture(gl.TEXTURE0);
    for (const texture of textures) {
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    }
  }

  function selectLayer(index) {
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, textures[index], 0);
  }

  function paint() {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, triangle);
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

    for (const [index, texture] of textures.entries()) {
      gl.activeTexture(gl.TEXTURE0 + index);
      gl.bindTexture(gl.TEXTURE_2D, texture);
    }
    gl.uniform1iv(samplers, sliceOffsets.map((_, index) => index));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disableVertexAttribArray(position);
  }

  return { bind, selectLayer, paint };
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
  for (const { vertices, normal } of faces) {
    if (!wireframe || shape.material === 1) {
      const color = wireframe ? [.105, .17, .153] : litColor(shape.color, normal, light);
      for (let i = 1; i < vertices.length - 1; i++) {
        for (const point of [vertices[0], vertices[i], vertices[i + 1]]) {
          appendVertex(triangles, point, color, shape.material);
        }
      }
    }

    if (wireframe && shape.material !== 1) {
      for (const [i, a] of vertices.entries()) {
        const b = vertices[(i + 1) % vertices.length];
        if (seenEdges.get(b)?.has(a) || seenEdges.get(a)?.has(b)) continue;
        if (!seenEdges.has(a)) seenEdges.set(a, new Set());
        seenEdges.get(a).add(b);
        appendVertex(lines, a, edgeColor);
        appendVertex(lines, b, edgeColor);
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

export function createRenderer(canvas) {
  const gl = canvas.getContext('webgl', { antialias: true });
  if (!gl) throw new Error('WebGL is unavailable.');

  const program = createProgram(gl, vertexSource, fragmentSource);
  const compositor = createSliceCompositor(gl);
  const buffer = gl.createBuffer();
  const attributes = ['aPosition', 'aColor', 'aMaterial'].map(name => gl.getAttribLocation(program, name));
  const uniforms = Object.fromEntries(['uFocus', 'uAspect', 'uOrigin', 'uFrame', 'uFog'].map(name => {
    return [name, gl.getUniformLocation(program, name)];
  }));

  gl.depthFunc(gl.LEQUAL);

  function draw(bufferData, type) {
    if (!bufferData.length) return;
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(bufferData), gl.DYNAMIC_DRAW);
    gl.drawArrays(type, 0, bufferData.length / 7);
  }

  function paintSlice(samples, frame, light, wireframe, offset) {
    const triangles = [];
    const lines = [];

    for (const { shape, sample } of samples) {
      const section = sample(offset);
      if (shape.kind === 'sphere') appendSphere(triangles, lines, shape, section, light, wireframe);
      else appendBox(triangles, lines, shape, section, light, wireframe);
    }

    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const origin = add(frame.position, scale(frame.basis[3], offset));
    gl.uniform3fv(uniforms.uOrigin, origin.slice(0, 3));
    draw(triangles, gl.TRIANGLES);
    draw(lines, gl.LINES);
  }

  return (shapes, frame, wireframe, range = 0) => {
    const [width, height] = resizeCanvas(canvas);
    const axes = frame.basis.slice(0, 3);
    const light = axes.map(axis => dot(axis, sunlight));
    const samples = shapes.map(shape => ({ shape, sample: createSliceSampler(shape, frame) }));

    gl.viewport(0, 0, width, height);
    gl.enable(gl.DEPTH_TEST);
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    for (const [index, attribute] of attributes.entries()) {
      gl.enableVertexAttribArray(attribute);
      gl.vertexAttribPointer(attribute, index === 2 ? 1 : 3, gl.FLOAT, false, 28, index * 12);
    }
    gl.uniform1f(uniforms.uFocus, 1 / Math.tan(frame.fov * Math.PI / 360));
    gl.uniform1f(uniforms.uAspect, width / height);
    gl.uniformMatrix3fv(uniforms.uFrame, false, axes.flatMap(axis => axis.slice(0, 3)));
    gl.uniform3fv(uniforms.uFog, wireframe ? [.12, .20, .20] : [.62, .74, .65]);

    if (!range) {
      paintSlice(samples, frame, light, wireframe, 0);
      return;
    }

    compositor.bind(width, height);
    for (const [index, offset] of sliceOffsets.entries()) {
      compositor.selectLayer(index);
      paintSlice(samples, frame, light, wireframe, offset * range);
    }
    for (const attribute of attributes) gl.disableVertexAttribArray(attribute);
    compositor.paint();
  };
}
