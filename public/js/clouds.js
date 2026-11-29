// @ts-check
/**
 * Procedural sky backdrop for the landing page (WebGL 1, no dependencies).
 * Renders one of the scenes in landing/shaders.js into a canvas: the sky behind the page,
 * or a grassy hill / rock drawn on transparent canvases in front of the page content.
 */
import { SOURCES, VERT } from './landing/shaders.js';

/** @typedef {import('./landing/shaders.js').Scene} Scene */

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

/**
 * Parses `#rgb` or `#rrggbb` into 0..1 floats.
 * @param {string} hex
 * @returns {number[]}
 */
function parseColor(hex) {
  const v = hex.length === 4 ? hex.slice(1).replace(/./g, '$&$&') : hex.slice(1, 7);
  return [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16) / 255);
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
function buildProgram(gl, scene) {
  const vert = compile(gl, gl.VERTEX_SHADER, VERT);
  const frag = compile(gl, gl.FRAGMENT_SHADER, SOURCES[scene]);
  const program = vert && frag ? gl.createProgram() : null;
  if (!vert || !frag || !program) return null;
  gl.attachShader(program, vert);
  gl.attachShader(program, frag);
  gl.bindAttribLocation(program, 0, 'a_pos');
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  return { program, vert, frag };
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
  /** @type {CloudOptions} */
  const opts = {
    speed: 1,
    cloudColor: '#fbfbf8',
    skyTopColor: '#7fb0dc',
    skyBottomColor: '#dfeaf3',
    reducedMotion: false,
    maxDpr: 1.5,
    resolution: scene === 'sky' ? 0.5 : 1,
    fps: 30,
    timeOffset: 24,
    ...options,
  };
  const fail = () => {
    canvas.classList.add('is-fallback');
    return () => {};
  };

  const gl = getContext(canvas, scene);
  if (!gl) return fail();
  const built = buildProgram(gl, scene);
  if (!built) return fail();
  const { program, vert, frag } = built;
  gl.useProgram(program);

  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, FULLSCREEN_TRIANGLE, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  /** @param {string} name */
  const loc = (name) => gl.getUniformLocation(program, name);
  const uRes = loc('u_res');
  const uTime = loc('u_time');
  const uDpr = loc('u_dpr');
  if (scene === 'sky') {
    gl.uniform3fv(loc('u_cloud'), parseColor(opts.cloudColor));
    gl.uniform3fv(loc('u_skyTop'), parseColor(opts.skyTopColor));
    gl.uniform3fv(loc('u_skyBottom'), parseColor(opts.skyBottomColor));
  }

  let elapsed = opts.timeOffset;
  let frame = 0;
  let last = 0;
  let visible = true;

  const draw = () => {
    gl.uniform1f(uTime, elapsed);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, opts.maxDpr) * opts.resolution;
    const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    gl.viewport(0, 0, w, h);
    gl.uniform2f(uRes, w, h);
    gl.uniform1f(uDpr, w / Math.max(1, canvas.clientWidth));
    draw();
  };

  const canRun = () => visible && !document.hidden && !opts.reducedMotion;
  /** @param {number} now */
  const tick = (now) => {
    frame = 0;
    if (!canRun()) return;
    const dt = Math.min(now - last, MAX_FRAME_STEP_MS);
    if (dt >= MS_PER_SECOND / opts.fps - FRAME_SLACK_MS) {
      elapsed += (dt / MS_PER_SECOND) * opts.speed;
      last = now;
      draw();
    }
    frame = requestAnimationFrame(tick);
  };
  const start = () => {
    if (frame || !canRun()) return;
    last = performance.now();
    frame = requestAnimationFrame(tick);
  };

  const resizer = new ResizeObserver(resize);
  resizer.observe(canvas);
  const viewport = new IntersectionObserver((entries) => {
    visible = entries.some((entry) => entry.isIntersecting);
    start();
  });
  viewport.observe(canvas);
  const onVisibility = () => start();
  document.addEventListener('visibilitychange', onVisibility);
  /** @param {Event} event */
  const onLost = (event) => {
    event.preventDefault();
    cancelAnimationFrame(frame);
    frame = 0;
    canvas.classList.add('is-fallback');
  };
  canvas.addEventListener('webglcontextlost', onLost);

  resize();
  canvas.classList.add('is-live');
  start();

  return () => {
    cancelAnimationFrame(frame);
    frame = 0;
    visible = false;
    resizer.disconnect();
    viewport.disconnect();
    document.removeEventListener('visibilitychange', onVisibility);
    canvas.removeEventListener('webglcontextlost', onLost);
    gl.deleteBuffer(buffer);
    gl.deleteProgram(program);
    gl.deleteShader(vert);
    gl.deleteShader(frag);
  };
}
