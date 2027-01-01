import { CRT_DEFAULTS, sourceRect, topVisible, type CrtParams } from './crt.ts';
import { HYLLIAN_UNIFORMS, HYLLIAN_VERTEX, hyllianFragment } from './hyllian.ts';

const VERTEX = `#version 300 es
void main() {
  float x = float((gl_VertexID << 1) & 2);
  float y = float(gl_VertexID & 2);
  gl_Position = vec4(x * 2.0 - 1.0, y * 2.0 - 1.0, 0.0, 1.0);
}
`;

const FRAGMENT = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform sampler2D uTex;
uniform vec2 uSource;
uniform vec2 uOutput;
uniform vec4 uRect;
uniform float uScan;
uniform float uMask;
uniform float uCurve;
uniform float uVignette;
uniform float uBright;
uniform float uSharp;
uniform float uBloom;
out vec4 outColor;

vec3 texel(vec2 cell) {
  ivec2 size = ivec2(uSource);
  ivec2 at = clamp(ivec2(cell), ivec2(0), size - ivec2(1));
  return pow(texelFetch(uTex, at, 0).rgb, vec3(2.2));
}

void main() {
  vec2 p = vec2(gl_FragCoord.x / uOutput.x, 1.0 - gl_FragCoord.y / uOutput.y);
  vec2 c = p * 2.0 - 1.0;
  vec2 b = c * (1.0 + uCurve * c.yx * c.yx);
  if (abs(b.x) > 1.0 || abs(b.y) > 1.0) {
    outColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }
  vec2 q = b * 0.5 + 0.5;
  vec2 s = (q - uRect.xy) / uRect.zw;
  if (s.x < 0.0 || s.x > 1.0 || s.y < 0.0 || s.y > 1.0) {
    outColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }
  vec2 t = s * uSource;
  vec2 base = floor(t);
  vec2 f = t - base;
  float dx = f.x - 0.5;
  vec2 next = base + vec2(dx < 0.0 ? -1.0 : 1.0, 0.0);
  float wn = 0.5 * clamp((abs(dx) * 2.0 - uSharp) / (1.0 - uSharp + 0.0001), 0.0, 1.0);
  vec3 col = mix(texel(base), texel(next), wn);
  vec3 glow = texel(base + vec2(-1.0, 0.0)) + texel(base + vec2(1.0, 0.0)) + texel(base + vec2(0.0, -1.0)) + texel(base + vec2(0.0, 1.0));
  col += glow * 0.25 * uBloom;
  float dy = abs(f.y - 0.5) * 2.0;
  float scan = 1.0 - uScan * dy * dy;
  float i = mod(floor(gl_FragCoord.x), 3.0);
  vec3 tri = vec3(1.0 - step(0.5, i), step(0.5, i) * (1.0 - step(1.5, i)), step(1.5, i));
  vec3 mask = mix(vec3(1.0), tri * 3.0, uMask);
  float vig = max(0.0, 1.0 - uVignette * dot(c, c) * 0.5);
  col = col * scan * mask * vig * uBright;
  outColor = vec4(pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
}
`;

const UNIFORMS = ['uTex', 'uSource', 'uOutput', 'uRect', 'uScan', 'uMask', 'uCurve', 'uVignette', 'uBright', 'uSharp', 'uBloom'] as const;

interface Program {
  vertex: string;
  fragment: () => string;
  uniforms: readonly string[];
}

const PROGRAMS: Record<string, Program> = {
  crt: { vertex: VERTEX, fragment: () => FRAGMENT, uniforms: UNIFORMS },
  hyllian: { vertex: HYLLIAN_VERTEX, fragment: () => hyllianFragment(), uniforms: HYLLIAN_UNIFORMS },
};

export interface CrtHooks {
  failed(message: string): void;
}

export interface CrtView {
  repaint(): void;
  enable(id?: string): void;
  disable(): void;
  dispose(): void;
}

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('The screen filter could not create a shader.');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) ?? '';
    gl.deleteShader(shader);
    throw new Error(`The screen filter shader did not compile. ${log}`.trim());
  }
  return shader;
}

interface Resources {
  id: string;
  program: WebGLProgram;
  texture: WebGLTexture;
  uniforms: Record<string, WebGLUniformLocation | null>;
  textureWidth: number;
  textureHeight: number;
}

function build(gl: WebGL2RenderingContext, id: string): Resources {
  const choice = PROGRAMS[id];
  if (!choice) throw new Error('That screen filter is not known.');
  const vertex = compile(gl, gl.VERTEX_SHADER, choice.vertex);
  const fragment = compile(gl, gl.FRAGMENT_SHADER, choice.fragment());
  const program = gl.createProgram();
  if (!program) throw new Error('The screen filter could not create a program.');
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program) ?? '';
    gl.deleteProgram(program);
    throw new Error(`The screen filter shader did not link. ${log}`.trim());
  }
  const texture = gl.createTexture();
  if (!texture) throw new Error('The screen filter could not create a texture.');
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const uniforms: Record<string, WebGLUniformLocation | null> = {};
  for (const name of choice.uniforms) uniforms[name] = gl.getUniformLocation(program, name);
  return { id, program, texture, uniforms, textureWidth: 0, textureHeight: 0 };
}

export function createCrtView(
  stage: HTMLElement,
  sources: HTMLCanvasElement[],
  hooks: CrtHooks,
  params: CrtParams = CRT_DEFAULTS,
): CrtView {
  let enabled = false;
  let failed = false;
  let active = 'crt';
  let lost = false;
  let dirty = false;
  let connectedOnce = false;
  let frame: number | undefined;
  let glCanvas: HTMLCanvasElement | undefined;
  let gl: WebGL2RenderingContext | undefined;
  let resources: Resources | undefined;
  let observer: MutationObserver | undefined;

  const showing = (on: boolean) => stage.classList.toggle('crt-on', on);

  const dispose = () => {
    if (frame !== undefined && typeof cancelAnimationFrame !== 'undefined') cancelAnimationFrame(frame);
    frame = undefined;
    observer?.disconnect();
    observer = undefined;
    try {
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
    } catch {
      gl = undefined;
    }
    glCanvas?.remove();
    glCanvas = undefined;
    gl = undefined;
    resources = undefined;
    showing(false);
  };

  const fail = (error: unknown) => {
    failed = true;
    enabled = false;
    dispose();
    hooks.failed(error instanceof Error ? error.message : 'The screen filter is not available.');
  };

  const visibleSource = (): HTMLCanvasElement | undefined => {
    return sources[topVisible(sources)];
  };

  const draw = (source: HTMLCanvasElement) => {
    if (!gl || !glCanvas || !resources) return;
    const ratio = window.devicePixelRatio || 1;
    const width = Math.max(1, Math.round(stage.clientWidth * ratio));
    const height = Math.max(1, Math.round(stage.clientHeight * ratio));
    if (glCanvas.width !== width || glCanvas.height !== height) {
      glCanvas.width = width;
      glCanvas.height = height;
    }
    gl.viewport(0, 0, width, height);
    gl.useProgram(resources.program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, resources.texture);
    if (resources.textureWidth === source.width && resources.textureHeight === source.height) {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, source);
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      resources.textureWidth = source.width;
      resources.textureHeight = source.height;
    }
    const fit = source.classList.contains('frame') ? 'fill' : 'contain';
    const rect = sourceRect(source.width, source.height, width, height, fit);
    const at = (name: string) => resources?.uniforms[name] ?? null;
    gl.uniform1i(at('uTex'), 0);
    gl.uniform2f(at('uSource'), source.width, source.height);
    gl.uniform2f(at('uOutput'), width, height);
    gl.uniform4f(at('uRect'), rect.x, rect.y, rect.width, rect.height);
    if (resources.id === 'crt') {
      gl.uniform1f(at('uScan'), params.scanlines);
      gl.uniform1f(at('uMask'), params.mask);
      gl.uniform1f(at('uCurve'), params.curvature);
      gl.uniform1f(at('uVignette'), params.vignette);
      gl.uniform1f(at('uBright'), params.brightness);
      gl.uniform1f(at('uSharp'), params.sharpness);
      gl.uniform1f(at('uBloom'), params.bloom);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (!gl.isContextLost() && gl.getError() !== gl.NO_ERROR) throw new Error('The screen filter reported a graphics error.');
  };

  const render = () => {
    frame = undefined;
    if (!dirty || !enabled || failed || lost || !glCanvas) return;
    if (!stage.isConnected) {
      if (connectedOnce) dispose();
      return;
    }
    connectedOnce = true;
    if (stage.clientWidth === 0 || stage.clientHeight === 0) return;
    dirty = false;
    const source = visibleSource();
    if (!source) {
      glCanvas.hidden = true;
      showing(false);
      return;
    }
    try {
      glCanvas.hidden = false;
      draw(source);
      showing(true);
    } catch (error) {
      fail(error);
    }
  };

  const repaint = () => {
    if (!enabled || failed) return;
    dirty = true;
    if (frame === undefined && typeof requestAnimationFrame !== 'undefined') frame = requestAnimationFrame(render);
  };

  const open = () => {
    const canvas = document.createElement('canvas');
    canvas.className = 'crt';
    canvas.hidden = true;
    canvas.setAttribute('aria-hidden', 'true');
    const context = canvas.getContext('webgl2', { alpha: false, antialias: false, failIfMajorPerformanceCaveat: false });
    if (!context) throw new Error('WebGL2 is not available.');
    resources = build(context, active);
    canvas.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      lost = true;
      showing(false);
    });
    canvas.addEventListener('webglcontextrestored', () => {
      try {
        resources = build(context, active);
        lost = false;
        repaint();
      } catch (error) {
        fail(error);
      }
    });
    stage.append(canvas);
    glCanvas = canvas;
    gl = context;
    if (typeof MutationObserver !== 'undefined') {
      observer = new MutationObserver(repaint);
      for (const source of sources) observer.observe(source, { attributes: true, attributeFilter: ['hidden'] });
    }
  };

  const enable = (id = active) => {
    failed = false;
    if (id !== active) {
      active = id;
      if (glCanvas) dispose();
    }
    enabled = true;
    if (!glCanvas) {
      try {
        open();
      } catch (error) {
        fail(error);
        return;
      }
    }
    repaint();
  };

  const disable = () => {
    enabled = false;
    dirty = false;
    if (glCanvas) glCanvas.hidden = true;
    showing(false);
  };

  return { repaint, enable, disable, dispose };
}
