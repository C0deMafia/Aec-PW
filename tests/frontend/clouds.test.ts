// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountClouds } from '../../public/js/landing/clouds.js';
import type { CloudWindow, MountOptions } from '../../public/js/landing/clouds.js';

/** How the fake WebGL context misbehaves; every step succeeds by default. */
interface GlBehaviour {
  createShader?: boolean;
  compiles?: (type: number) => boolean;
  createProgram?: boolean;
  links?: boolean;
}

const VERTEX_SHADER = 0x8b31;
const FRAGMENT_SHADER = 0x8b30;

/** A WebGL 1 context whose every call is a spy; uniform locations are their names. */
function fakeGl({ createShader = true, compiles = () => true, createProgram = true, links = true }: GlBehaviour = {}) {
  return {
    VERTEX_SHADER,
    FRAGMENT_SHADER,
    COMPILE_STATUS: 0x8b81,
    LINK_STATUS: 0x8b82,
    ARRAY_BUFFER: 0x8892,
    STATIC_DRAW: 0x88e4,
    FLOAT: 0x1406,
    TRIANGLES: 0x0004,
    createShader: vi.fn((type: number) => (createShader ? { type } : null)),
    shaderSource: vi.fn(),
    compileShader: vi.fn(),
    getShaderParameter: vi.fn((shader: { type: number }) => compiles(shader.type)),
    deleteShader: vi.fn(),
    createProgram: vi.fn(() => (createProgram ? { program: true } : null)),
    attachShader: vi.fn(),
    bindAttribLocation: vi.fn(),
    linkProgram: vi.fn(),
    getProgramParameter: vi.fn(() => links),
    useProgram: vi.fn(),
    createBuffer: vi.fn(() => ({ buffer: true })),
    bindBuffer: vi.fn(),
    bufferData: vi.fn(),
    enableVertexAttribArray: vi.fn(),
    vertexAttribPointer: vi.fn(),
    getUniformLocation: vi.fn((_program: unknown, name: string) => name),
    uniform1f: vi.fn(),
    uniform2f: vi.fn(),
    uniform3fv: vi.fn(),
    viewport: vi.fn(),
    drawArrays: vi.fn(),
    deleteBuffer: vi.fn(),
    deleteProgram: vi.fn(),
  };
}
type FakeGl = ReturnType<typeof fakeGl>;

/** A canvas of the given CSS size whose `getContext` returns `context` (or throws it, if an Error). */
function makeCanvas(context: FakeGl | Error | null, width = 800, height = 400) {
  const canvas = document.createElement('canvas');
  Object.defineProperty(canvas, 'clientWidth', { value: width, configurable: true });
  Object.defineProperty(canvas, 'clientHeight', { value: height, configurable: true });
  const getContext = vi.fn(() => {
    if (context instanceof Error) {
      throw context;
    }
    return context;
  });
  Object.defineProperty(canvas, 'getContext', { value: getContext });
  return { canvas, getContext };
}

type Callback = (...args: never[]) => void;
/** Records what an observer watches and lets the test fire its callback. */
class FakeObserver<T extends Callback> {
  observe = vi.fn();
  disconnect = vi.fn();
  constructor(readonly callback: T) {}
}

/** A window with a steppable animation-frame queue and fake observers, plus a document with `hidden`. */
function fakeEnvironment(devicePixelRatio = 2) {
  const frames = new Map<number, FrameRequestCallback>();
  let nextId = 1;
  let now = 1000;
  const resizers: FakeObserver<() => void>[] = [];
  const viewports: FakeObserver<(entries: { isIntersecting: boolean }[]) => void>[] = [];
  const win = {
    devicePixelRatio,
    performance: { now: () => now },
    requestAnimationFrame: vi.fn((fn: FrameRequestCallback) => {
      frames.set(nextId, fn);
      return nextId++;
    }),
    cancelAnimationFrame: vi.fn((id: number) => frames.delete(id)),
    ResizeObserver: class extends FakeObserver<() => void> {
      constructor(fn: () => void) {
        super(fn);
        resizers.push(this);
      }
    },
    IntersectionObserver: class extends FakeObserver<(entries: { isIntersecting: boolean }[]) => void> {
      constructor(fn: (entries: { isIntersecting: boolean }[]) => void) {
        super(fn);
        viewports.push(this);
      }
    },
  };
  const doc = Object.assign(new EventTarget(), { hidden: false });
  return {
    win,
    doc,
    frames,
    /** Advances the clock by `ms` and runs the frames queued so far. */
    step(ms: number) {
      now += ms;
      const due = [...frames.values()];
      frames.clear();
      due.forEach((fn) => {
        fn(now);
      });
    },
    /** Fires the IntersectionObserver with one entry per flag. */
    intersect(...visible: boolean[]) {
      viewports[0]?.callback(visible.map((isIntersecting) => ({ isIntersecting })));
    },
    resize: () => resizers[0]?.callback(),
    resizers,
    viewports,
    /** Mount options wired to this environment. */
    options: (extra: MountOptions = {}): MountOptions => ({
      win: win as unknown as CloudWindow,
      doc: doc as unknown as Document,
      ...extra,
    }),
  };
}

/** The values a `uniform1f` spy received for one uniform. */
const uniform1 = (gl: FakeGl, name: string) =>
  gl.uniform1f.mock.calls.filter(([loc]) => loc === name).map(([, value]) => value as number);

afterEach(() => vi.unstubAllGlobals());

describe('mountClouds: rendering', () => {
  it('renders the sky at half resolution with its colours and a capped device pixel ratio', () => {
    const gl = fakeGl();
    const { canvas, getContext } = makeCanvas(gl);
    const env = fakeEnvironment(2);
    mountClouds(canvas, env.options({ scene: 'sky', cloudColor: '#fff' }));

    expect(getContext).toHaveBeenCalledWith('webgl', expect.objectContaining({ alpha: false, antialias: false }));
    expect(gl.bindAttribLocation).toHaveBeenCalledWith({ program: true }, 0, 'a_pos');
    expect(gl.useProgram).toHaveBeenCalledWith({ program: true });
    expect(gl.bufferData).toHaveBeenCalledWith(gl.ARRAY_BUFFER, expect.any(Float32Array), gl.STATIC_DRAW);
    expect(gl.uniform3fv).toHaveBeenCalledWith('u_cloud', [1, 1, 1]);
    expect(gl.uniform3fv).toHaveBeenCalledWith('u_skyTop', [127 / 255, 176 / 255, 220 / 255]);
    expect(gl.uniform3fv).toHaveBeenCalledWith('u_skyBottom', [223 / 255, 234 / 255, 243 / 255]);
    // min(dpr 2, cap 1.5) × half resolution = 0.75.
    expect([canvas.width, canvas.height]).toEqual([600, 300]);
    expect(gl.viewport).toHaveBeenCalledWith(0, 0, 600, 300);
    expect(gl.uniform2f).toHaveBeenCalledWith('u_res', 600, 300);
    expect(uniform1(gl, 'u_dpr')).toEqual([0.75]);
    expect(uniform1(gl, 'u_time')).toEqual([24]);
    expect(gl.drawArrays).toHaveBeenCalledWith(gl.TRIANGLES, 0, 3);
    expect(canvas.classList.contains('is-live')).toBe(true);
    expect(env.win.requestAnimationFrame).toHaveBeenCalledTimes(1);
  });

  it.each(['hill', 'rock'])(
    'renders the %s on a transparent canvas at full resolution without sky colours',
    (scene) => {
      const gl = fakeGl();
      const { canvas, getContext } = makeCanvas(gl, 0, 0);
      const env = fakeEnvironment(0);
      mountClouds(canvas, env.options({ scene }));
      expect(getContext).toHaveBeenCalledWith('webgl', expect.objectContaining({ alpha: true }));
      expect(gl.uniform3fv).not.toHaveBeenCalled();
      // No devicePixelRatio counts as 1; a zero-sized canvas still gets a 1×1 buffer.
      expect([canvas.width, canvas.height]).toEqual([1, 1]);
      expect(uniform1(gl, 'u_dpr')).toEqual([1]);
    },
  );

  it('treats an unknown scene as the sky', () => {
    const gl = fakeGl();
    const { canvas, getContext } = makeCanvas(gl);
    mountClouds(canvas, fakeEnvironment().options({ scene: 'ocean' }));
    expect(getContext).toHaveBeenCalledWith('webgl', expect.objectContaining({ alpha: false }));
    expect(gl.uniform3fv).toHaveBeenCalledTimes(3);
  });

  it('only touches the canvas size when the layout size changes', () => {
    const gl = fakeGl();
    const { canvas } = makeCanvas(gl, 400, 200);
    const env = fakeEnvironment(1);
    mountClouds(canvas, env.options({ scene: 'hill' }));
    const setWidth = vi.spyOn(canvas, 'width', 'set');
    env.resize();
    expect(setWidth).not.toHaveBeenCalled();
    expect(gl.viewport).toHaveBeenCalledTimes(2);
    Object.defineProperty(canvas, 'clientHeight', { value: 300 });
    env.resize();
    expect(setWidth).toHaveBeenCalledWith(400);
    expect(canvas.height).toBe(300);
  });
});

describe('mountClouds: frame loop', () => {
  it('caps the frame rate, clamps long gaps and scales time by speed', () => {
    const gl = fakeGl();
    const { canvas } = makeCanvas(gl);
    const env = fakeEnvironment();
    mountClouds(canvas, env.options({ fps: 30, speed: 2, timeOffset: 0 }));
    env.step(10); // below 1000 / 30 - 2 ms: skipped, but the loop keeps going
    expect(uniform1(gl, 'u_time')).toEqual([0]);
    env.step(30); // 40 ms since the last drawn frame
    env.step(5000); // a background tab: clamped to 100 ms
    const [, first, second] = uniform1(gl, 'u_time');
    expect(first).toBeCloseTo(0.08, 6);
    expect(second).toBeCloseTo(0.28, 6);
    expect(env.frames.size).toBe(1);
  });

  it('draws one still frame under reduced motion', () => {
    const gl = fakeGl();
    const { canvas } = makeCanvas(gl);
    const env = fakeEnvironment();
    mountClouds(canvas, env.options({ reducedMotion: true }));
    expect(gl.drawArrays).toHaveBeenCalledTimes(1);
    expect(env.win.requestAnimationFrame).not.toHaveBeenCalled();
    env.intersect(true);
    env.doc.dispatchEvent(new Event('visibilitychange'));
    expect(env.win.requestAnimationFrame).not.toHaveBeenCalled();
  });

  it('pauses off screen and resumes when any entry scrolls back into view', () => {
    const gl = fakeGl();
    const { canvas } = makeCanvas(gl);
    const env = fakeEnvironment();
    mountClouds(canvas, env.options());
    expect(env.viewports[0]?.observe).toHaveBeenCalledWith(canvas);
    env.intersect(false);
    env.step(50);
    expect(env.frames.size).toBe(0);
    expect(gl.drawArrays).toHaveBeenCalledTimes(1);
    env.intersect(false, true);
    expect(env.frames.size).toBe(1);
    env.intersect(true); // already running: no second loop
    expect(env.win.requestAnimationFrame).toHaveBeenCalledTimes(2);
    env.step(50);
    expect(gl.drawArrays).toHaveBeenCalledTimes(2);
  });

  it('pauses while the tab is hidden and resumes on visibilitychange', () => {
    const gl = fakeGl();
    const { canvas } = makeCanvas(gl);
    const env = fakeEnvironment();
    mountClouds(canvas, env.options());
    env.doc.hidden = true;
    env.step(50);
    expect(env.frames.size).toBe(0);
    env.doc.dispatchEvent(new Event('visibilitychange'));
    expect(env.frames.size).toBe(0);
    env.doc.hidden = false;
    env.doc.dispatchEvent(new Event('visibilitychange'));
    expect(env.frames.size).toBe(1);
  });

  it('stops and falls back to the CSS background when the context is lost', () => {
    const gl = fakeGl();
    const { canvas } = makeCanvas(gl);
    const env = fakeEnvironment();
    mountClouds(canvas, env.options());
    const event = new Event('webglcontextlost', { cancelable: true });
    canvas.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(env.win.cancelAnimationFrame).toHaveBeenCalledWith(1);
    expect(env.frames.size).toBe(0);
    expect(canvas.classList.contains('is-fallback')).toBe(true);
  });
});

describe('mountClouds: destroy()', () => {
  it('stops the loop, disconnects every observer and listener and frees the GPU objects', () => {
    const gl = fakeGl();
    const { canvas } = makeCanvas(gl);
    const env = fakeEnvironment();
    const destroy = mountClouds(canvas, env.options());
    destroy();

    expect(env.frames.size).toBe(0);
    expect(env.resizers[0]?.disconnect).toHaveBeenCalled();
    expect(env.viewports[0]?.disconnect).toHaveBeenCalled();
    expect(gl.deleteBuffer).toHaveBeenCalledWith({ buffer: true });
    expect(gl.deleteProgram).toHaveBeenCalledWith({ program: true });
    expect(gl.deleteShader).toHaveBeenCalledTimes(2);

    env.doc.dispatchEvent(new Event('visibilitychange'));
    const lost = new Event('webglcontextlost', { cancelable: true });
    canvas.dispatchEvent(lost);
    expect(env.frames.size).toBe(0);
    expect(lost.defaultPrevented).toBe(false);
    expect(canvas.classList.contains('is-fallback')).toBe(false);
  });
});

describe('mountClouds: fallback without WebGL', () => {
  it.each<[string, FakeGl | Error | null]>([
    ['no WebGL context', null],
    ['getContext throws', new Error('blocked')],
    ['createShader fails', fakeGl({ createShader: false })],
    ['the vertex shader does not compile', fakeGl({ compiles: (type) => type !== VERTEX_SHADER })],
    ['the fragment shader does not compile', fakeGl({ compiles: (type) => type !== FRAGMENT_SHADER })],
    ['createProgram fails', fakeGl({ createProgram: false })],
    ['the program does not link', fakeGl({ links: false })],
  ])('%s: marks the canvas is-fallback and returns a no-op destroy', (_name, context) => {
    const { canvas } = makeCanvas(context);
    const env = fakeEnvironment();
    const destroy = mountClouds(canvas, env.options());
    expect(canvas.classList.contains('is-fallback')).toBe(true);
    expect(canvas.classList.contains('is-live')).toBe(false);
    expect(env.win.requestAnimationFrame).not.toHaveBeenCalled();
    expect(env.resizers).toHaveLength(0);
    expect(() => {
      destroy();
    }).not.toThrow();
  });

  it('deletes a shader that failed to compile', () => {
    const gl = fakeGl({ compiles: () => false });
    mountClouds(makeCanvas(gl).canvas, fakeEnvironment().options());
    expect(gl.deleteShader).toHaveBeenCalledWith({ type: VERTEX_SHADER });
    expect(gl.createProgram).not.toHaveBeenCalled();
  });
});

describe('mountClouds: defaults', () => {
  it('uses the global window and the canvas document when none are given', () => {
    const env = fakeEnvironment();
    vi.stubGlobal('ResizeObserver', env.win.ResizeObserver);
    vi.stubGlobal('IntersectionObserver', env.win.IntersectionObserver);
    vi.stubGlobal('requestAnimationFrame', env.win.requestAnimationFrame);
    vi.stubGlobal('cancelAnimationFrame', env.win.cancelAnimationFrame);
    const listen = vi.spyOn(document, 'addEventListener');
    const unlisten = vi.spyOn(document, 'removeEventListener');
    const gl = fakeGl();
    const { canvas } = makeCanvas(gl);

    const destroy = mountClouds(canvas);
    expect(listen).toHaveBeenCalledWith('visibilitychange', expect.any(Function));
    expect(env.resizers).toHaveLength(1);
    expect(env.win.requestAnimationFrame).toHaveBeenCalledTimes(1);
    expect(uniform1(gl, 'u_time')).toEqual([24]);
    destroy();
    expect(unlisten).toHaveBeenCalledWith('visibilitychange', expect.any(Function));
    expect(env.win.cancelAnimationFrame).toHaveBeenCalledWith(1);
  });
});
