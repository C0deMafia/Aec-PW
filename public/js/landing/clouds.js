// @ts-check
/**
 * Procedural sky backdrop for the landing page (WebGL 1, no dependencies).
 * Renders one of the scenes in landing/shaders.js into a canvas: the sky behind the page,
 * or a grassy hill / rock drawn on transparent canvases in front of the page content.
 */
import { SOURCES, VERT } from './shaders.js';

/** @typedef {import('./shaders.js').Scene} Scene */

/**
 * @typedef {object} CloudOptions
 * @property {number} speed Animation speed multiplier.
 * @property {string} cloudColor `#rgb` or `#rrggbb` (sky only).
 * @property {string} skyTopColor
 * @property {string} skyBottomColor
 * @property {boolean} reducedMotion Draw one still frame.
 * @property {number} maxDpr Device pixel ratio cap.
 * @property {number} resolution Render scale (the soft sky renders at half resolution).
 * @property {number} fps Frame rate cap.
 * @property {number} timeOffset Seconds into the animation of the first frame.
 *
 * @typedef {Partial<CloudOptions> & { scene?: string }} MountOptions
 */

/** Longest time step per frame, so a background tab does not jump the clouds forward. */
const MAX_FRAME_STEP_MS = 100;
/** Frames this close to the target interval are drawn, absorbing timer jitter. */
const FRAME_SLACK_MS = 2;
const MS_PER_SECOND = 1000;
/** One triangle that covers the whole viewport. */
const FULLSCREEN_TRIANGLE = new Float32Array([-1, -1, 3, -1, -1, 3]);
const VERTEX_COUNT = 3;
const COMPONENTS_PER_VERTEX = 2;
/** Attribute slot of `a_pos` in the vertex shader. */
const POSITION_ATTRIBUTE = 0;
/** The soft sky renders at half resolution; hill and rock at full resolution. */
const SKY_RESOLUTION = 0.5;
const HEX_RADIX = 16;
const CHANNEL_MAX = 255;
/** Length of `#rgb`. */
const SHORT_HEX_LENGTH = 4;
/** Hex digits per colour channel in `rrggbb`. */
const CHANNEL_DIGITS = 2;
/** Offsets of the red, green and blue pairs in `rrggbb`. */
const CHANNEL_OFFSETS = Object.freeze([0, CHANNEL_DIGITS, 2 * CHANNEL_DIGITS]);

/** @type {Readonly<Omit<CloudOptions, 'resolution'>>} */
const DEFAULTS = Object.freeze({
  speed: 1,
  cloudColor: '#fbfbf8',
  skyTopColor: '#7fb0dc',
  skyBottomColor: '#dfeaf3',
  reducedMotion: false,
  maxDpr: 1.5,
  fps: 30,
  timeOffset: 24,
});

/**
 * Parses `#rgb` or `#rrggbb` into 0..1 floats.
 * @param {string} hex
 * @returns {number[]}
 */
function parseColor(hex) {
  const v = hex.length === SHORT_HEX_LENGTH ? hex.slice(1).replace(/./g, '$&$&') : hex.slice(1);
  return CHANNEL_OFFSETS.map((i) => parseInt(v.slice(i, i + CHANNEL_DIGITS), HEX_RADIX) / CHANNEL_MAX);
}

/**
 * @param {WebGLRenderingContext} gl
 * @param {number} type `gl.VERTEX_SHADER` or `gl.FRAGMENT_SHADER`.
 * @param {string} source
 * @returns {WebGLShader | null} null when compilation fails.
 */
function compile(gl, type, source) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
  gl.deleteShader(shader);
  return null;
}

/**
 * WebGL context for a scene, or null when WebGL is unavailable.
 * @param {HTMLCanvasElement} canvas
 * @param {Scene} scene
 * @returns {WebGLRenderingContext | null}
 */
function getContext(canvas, scene) {
  try {
    return canvas.getContext('webgl', {
      alpha: scene !== 'sky',
      antialias: false,
      premultipliedAlpha: true,
      powerPreference: 'low-power',
    });
  } catch {
    return null;
  }
}

/**
 * Compiles and links the scene's program; null on any failure.
 * @param {WebGLRenderingContext} gl
 * @param {Scene} scene
 * @returns {{ program: WebGLProgram, vert: WebGLShader, frag: WebGLShader } | null}
 */
function compileProgram(gl, scene) {
  const vert = compile(gl, gl.VERTEX_SHADER, VERT);
  const frag = compile(gl, gl.FRAGMENT_SHADER, SOURCES[scene]);
  const program = vert && frag ? gl.createProgram() : null;
  if (!vert || !frag || !program) return null;
  gl.attachShader(program, vert);
  gl.attachShader(program, frag);
  gl.bindAttribLocation(program, POSITION_ATTRIBUTE, 'a_pos');
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  return { program, vert, frag };
}

/**
 * Uploads the fullscreen triangle and points the position attribute at it.
 * @param {WebGLRenderingContext} gl
 * @returns {WebGLBuffer | null}
 */
function uploadGeometry(gl) {
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, FULLSCREEN_TRIANGLE, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(POSITION_ATTRIBUTE);
  gl.vertexAttribPointer(POSITION_ATTRIBUTE, COMPONENTS_PER_VERTEX, gl.FLOAT, false, 0, 0);
  return buffer;
}

/**
 * Scene options with defaults filled in.
 * @param {Scene} scene
 * @param {MountOptions} options
 * @returns {CloudOptions}
 */
const withDefaults = (scene, options) => ({
  ...DEFAULTS,
  resolution: scene === 'sky' ? SKY_RESOLUTION : 1,
  ...options,
});

/**
 * Binds the uniforms; the sky's colours are set once, size and time on every resize and frame.
 * @param {WebGLRenderingContext} gl
 * @param {WebGLProgram} program
 * @param {Scene} scene
 * @param {CloudOptions} opts
 */
function bindUniforms(gl, program, scene, opts) {
  /** @param {string} name */
  const loc = (name) => gl.getUniformLocation(program, name);
  if (scene === 'sky') {
    gl.uniform3fv(loc('u_cloud'), parseColor(opts.cloudColor));
    gl.uniform3fv(loc('u_skyTop'), parseColor(opts.skyTopColor));
    gl.uniform3fv(loc('u_skyBottom'), parseColor(opts.skyBottomColor));
  }
  return { res: loc('u_res'), time: loc('u_time'), dpr: loc('u_dpr') };
}

/**
 * Draw and resize for one canvas; `draw(elapsed)` renders the frame at `elapsed` seconds.
 * @param {WebGLRenderingContext} gl
 * @param {HTMLCanvasElement} canvas
 * @param {ReturnType<typeof bindUniforms>} uniforms
 * @param {CloudOptions} opts
 */
function createRenderer(gl, canvas, uniforms, opts) {
  /** @param {number} elapsed */
  const draw = (elapsed) => {
    gl.uniform1f(uniforms.time, elapsed);
    gl.drawArrays(gl.TRIANGLES, 0, VERTEX_COUNT);
  };
  /** @param {number} elapsed */
  const resize = (elapsed) => {
    const dpr = Math.min(window.devicePixelRatio || 1, opts.maxDpr) * opts.resolution;
    const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    gl.viewport(0, 0, w, h);
    gl.uniform2f(uniforms.res, w, h);
    gl.uniform1f(uniforms.dpr, w / Math.max(1, canvas.clientWidth));
    draw(elapsed);
  };
  return { draw, resize };
}

/**
 * requestAnimationFrame loop capped at `opts.fps`; it only runs while `canRun()` is true.
 * @param {(elapsed: number) => void} draw
 * @param {CloudOptions} opts
 * @param {() => boolean} canRun
 */
function createFrameLoop(draw, opts, canRun) {
  let elapsed = opts.timeOffset;
  let frame = 0;
  let last = 0;
  /** @param {number} now */
  const tick = (now) => {
    frame = 0;
    if (!canRun()) return;
    const dt = Math.min(now - last, MAX_FRAME_STEP_MS);
    if (dt >= MS_PER_SECOND / opts.fps - FRAME_SLACK_MS) {
      elapsed += (dt / MS_PER_SECOND) * opts.speed;
      last = now;
      draw(elapsed);
    }
    frame = requestAnimationFrame(tick);
  };
  return {
    elapsed: () => elapsed,
    start() {
      if (frame || !canRun()) return;
      last = performance.now();
      frame = requestAnimationFrame(tick);
    },
    stop() {
      cancelAnimationFrame(frame);
      frame = 0;
    },
  };
}

/**
 * Watches size, viewport visibility, tab visibility and context loss. Returns `disconnect()`.
 * @param {HTMLCanvasElement} canvas
 * @param {{ onResize: () => void, onViewport: (visible: boolean) => void, onWake: () => void, onLost: () => void }} handlers
 * @returns {() => void}
 */
function observeVisibility(canvas, { onResize, onViewport, onWake, onLost }) {
  const resizer = new ResizeObserver(onResize);
  resizer.observe(canvas);
  const viewport = new IntersectionObserver((entries) => onViewport(entries.some((entry) => entry.isIntersecting)));
  viewport.observe(canvas);
  const onTabVisibility = () => onWake();
  document.addEventListener('visibilitychange', onTabVisibility);
  /** @param {Event} event */
  const onContextLost = (event) => {
    event.preventDefault();
    onLost();
  };
  canvas.addEventListener('webglcontextlost', onContextLost);
  return () => {
    resizer.disconnect();
    viewport.disconnect();
    document.removeEventListener('visibilitychange', onTabVisibility);
    canvas.removeEventListener('webglcontextlost', onContextLost);
  };
}

/**
 * Frees the GPU objects of a mounted scene.
 * @param {WebGLRenderingContext} gl
 * @param {{ program: WebGLProgram, vert: WebGLShader, frag: WebGLShader }} built
 * @param {WebGLBuffer | null} buffer
 */
function release(gl, { program, vert, frag }, buffer) {
  gl.deleteBuffer(buffer);
  gl.deleteProgram(program);
  gl.deleteShader(vert);
  gl.deleteShader(frag);
}

/**
 * Renders a scene into `canvas`. Returns `destroy()`. Falls back to the
 * element's CSS background (class `is-fallback`) when WebGL is unavailable.
 * @param {HTMLCanvasElement} canvas
 * @param {MountOptions} [options]
 * @returns {() => void}
 */
export function mountClouds(canvas, options = {}) {
  /** @type {Scene} */
  const scene = options.scene === 'hill' || options.scene === 'rock' ? options.scene : 'sky';
  const opts = withDefaults(scene, options);
  const gl = getContext(canvas, scene);
  const built = gl && compileProgram(gl, scene);
  if (!gl || !built) {
    canvas.classList.add('is-fallback');
    return () => {};
  }
  gl.useProgram(built.program);
  const buffer = uploadGeometry(gl);
  const renderer = createRenderer(gl, canvas, bindUniforms(gl, built.program, scene, opts), opts);
  let visible = true;
  const loop = createFrameLoop(renderer.draw, opts, () => visible && !document.hidden && !opts.reducedMotion);
  const disconnect = observeVisibility(canvas, {
    onResize: () => renderer.resize(loop.elapsed()),
    onViewport: (value) => {
      visible = value;
      loop.start();
    },
    onWake: () => loop.start(),
    onLost: () => {
      loop.stop();
      canvas.classList.add('is-fallback');
    },
  });

  renderer.resize(loop.elapsed());
  canvas.classList.add('is-live');
  loop.start();

  return () => {
    loop.stop();
    visible = false;
    disconnect();
    release(gl, built, buffer);
  };
}
