export const HYLLIAN_NOTICE = `Hyllian's CRT Shader

Copyright (C) 2011-2020 Hyllian - sergiogdb@gmail.com

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.`;

export interface HyllianParams {
  beamMinWidth: number;
  beamMaxWidth: number;
  scanlines: number;
  colourBoost: number;
  sharpness: number;
  layout: number;
  mask: number;
  antiRinging: number;
  inputGamma: number;
  outputGamma: number;
}

export const HYLLIAN_DEFAULTS: Readonly<HyllianParams> = {
  beamMinWidth: 0.86,
  beamMaxWidth: 1,
  scanlines: 0.6,
  colourBoost: 1.6,
  sharpness: 0.9,
  layout: 1,
  mask: 0.5,
  antiRinging: 1,
  inputGamma: 2.4,
  outputGamma: 2.5,
};

export const HYLLIAN_LAYOUTS: readonly number[] = [0, 1, 2, 4, 5];

export const HYLLIAN_UNIFORMS = ['uTex', 'uSource', 'uOutput', 'uRect'] as const;

export const HYLLIAN_VERTEX = `#version 300 es
void main() {
  float x = float((gl_VertexID << 1) & 2);
  float y = float(gl_VertexID & 2);
  gl_Position = vec4(x * 2.0 - 1.0, y * 2.0 - 1.0, 0.0, 1.0);
}
`;

function glsl(value: number): string {
  if (!Number.isFinite(value)) throw new Error('A shader parameter is not a number.');
  return Number.isInteger(value) ? `${value}.0` : String(value);
}

export function hyllianFragment(params: HyllianParams = HYLLIAN_DEFAULTS): string {
  if (!HYLLIAN_LAYOUTS.includes(params.layout)) throw new Error('That phosphor layout is not part of this port.');
  return `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

uniform sampler2D uTex;
uniform vec2 uSource;
uniform vec2 uOutput;
uniform vec4 uRect;
out vec4 outColor;

#define BEAM_MIN_WIDTH ${glsl(params.beamMinWidth)}
#define BEAM_MAX_WIDTH ${glsl(params.beamMaxWidth)}
#define SCANLINES_STRENGTH ${glsl(params.scanlines)}
#define COLOR_BOOST ${glsl(params.colourBoost)}
#define HFILTER_SHARPNESS ${glsl(params.sharpness)}
#define PHOSPHOR_LAYOUT ${glsl(params.layout)}
#define MASK_INTENSITY ${glsl(params.mask)}
#define CRT_ANTI_RINGING ${glsl(params.antiRinging)}
#define InputGamma ${glsl(params.inputGamma)}
#define OutputGamma ${glsl(params.outputGamma)}

#define GAMMA_IN(color) pow(color, vec4(InputGamma))
#define GAMMA_OUT(color) pow(color, vec4(1.0 / OutputGamma))

vec3 mask_weights(vec2 coord, float mask_intensity, int phosphor_layout) {
  float on = 1.0;
  float off = 1.0 - mask_intensity;
  vec3 green = vec3(off, on, off);
  vec3 blue = vec3(off, off, on);
  vec3 magenta = vec3(on, off, on);
  vec3 yellow = vec3(on, on, off);
  vec3 aperture_weights = mix(magenta, green, floor(mod(coord.x, 2.0)));
  if (phosphor_layout == 1) return aperture_weights;
  if (phosphor_layout == 2) {
    vec3 inverse_aperture = mix(green, magenta, floor(mod(coord.x, 2.0)));
    return mix(aperture_weights, inverse_aperture, floor(mod(coord.y, 2.0)));
  }
  if (phosphor_layout == 4) return mix(yellow, blue, floor(mod(coord.x, 2.0)));
  if (phosphor_layout == 5) {
    vec3 inverse_aperture = mix(blue, yellow, floor(mod(coord.x, 2.0)));
    return mix(mix(yellow, blue, floor(mod(coord.x, 2.0))), inverse_aperture, floor(mod(coord.y, 2.0)));
  }
  return vec3(1.0);
}

const float B = 1.0 - HFILTER_SHARPNESS;
const float C = HFILTER_SHARPNESS * 0.5;

const mat4 invX = mat4(
  (-B - 6.0 * C) / 6.0, (12.0 - 9.0 * B - 6.0 * C) / 6.0, -(12.0 - 9.0 * B - 6.0 * C) / 6.0, (B + 6.0 * C) / 6.0,
  (3.0 * B + 12.0 * C) / 6.0, (-18.0 + 12.0 * B + 6.0 * C) / 6.0, (18.0 - 15.0 * B - 12.0 * C) / 6.0, -C,
  (-3.0 * B - 6.0 * C) / 6.0, 0.0, (3.0 * B + 6.0 * C) / 6.0, 0.0,
  B / 6.0, (6.0 - 2.0 * B) / 6.0, B / 6.0, 0.0
);

void main() {
  vec2 p = vec2(gl_FragCoord.x / uOutput.x, 1.0 - gl_FragCoord.y / uOutput.y);
  vec2 s = (p - uRect.xy) / uRect.zw;
  if (s.x < 0.0 || s.x > 1.0 || s.y < 0.0 || s.y > 1.0) {
    outColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }
  vec4 profile = vec4(SCANLINES_STRENGTH, BEAM_MIN_WIDTH, BEAM_MAX_WIDTH, COLOR_BOOST);
  float scanlines_strength = 4.0 * profile.x;
  float beam_min_width = profile.y;
  float beam_max_width = profile.z;
  float color_boost = profile.w;

  vec2 dx = vec2(1.0 / uSource.x, 0.0);
  vec2 dy = vec2(0.0, 1.0 / uSource.y);
  vec2 pix_coord = s * uSource + vec2(-0.5, 0.5);
  vec2 tc = (floor(pix_coord) + vec2(0.5, 0.5)) / uSource;
  vec2 fp = fract(pix_coord);

  vec4 c00 = GAMMA_IN(texture(uTex, tc - dx - dy));
  vec4 c01 = GAMMA_IN(texture(uTex, tc - dy));
  vec4 c02 = GAMMA_IN(texture(uTex, tc + dx - dy));
  vec4 c03 = GAMMA_IN(texture(uTex, tc + 2.0 * dx - dy));
  vec4 c10 = GAMMA_IN(texture(uTex, tc - dx));
  vec4 c11 = GAMMA_IN(texture(uTex, tc));
  vec4 c12 = GAMMA_IN(texture(uTex, tc + dx));
  vec4 c13 = GAMMA_IN(texture(uTex, tc + 2.0 * dx));

  mat4 color_matrix0 = mat4(c00, c01, c02, c03);
  mat4 color_matrix1 = mat4(c10, c11, c12, c13);

  vec4 lobes = vec4(fp.x * fp.x * fp.x, fp.x * fp.x, fp.x, 1.0);
  vec4 invX_Px = invX * lobes;
  vec4 color0 = color_matrix0 * invX_Px;
  vec4 color1 = color_matrix1 * invX_Px;

  vec4 min_sample0 = min(c01, c02);
  vec4 max_sample0 = max(c01, c02);
  vec4 min_sample1 = min(c11, c12);
  vec4 max_sample1 = max(c11, c12);

  vec4 aux = color0;
  color0 = clamp(color0, min_sample0, max_sample0);
  color0 = mix(aux, color0, CRT_ANTI_RINGING);
  aux = color1;
  color1 = clamp(color1, min_sample1, max_sample1);
  color1 = mix(aux, color1, CRT_ANTI_RINGING);

  float pos0 = fp.y;
  float pos1 = 1.0 - fp.y;

  vec4 lum0 = mix(vec4(beam_min_width), vec4(beam_max_width), color0);
  vec4 lum1 = mix(vec4(beam_min_width), vec4(beam_max_width), color1);

  vec4 d0 = scanlines_strength * pos0 / (lum0 + 0.0000001);
  vec4 d1 = scanlines_strength * pos1 / (lum1 + 0.0000001);

  d0 = exp(-d0 * d0);
  d1 = exp(-d1 * d1);

  vec4 color = color_boost * (color0 * d0 + color1 * d1);
  color.rgb *= mask_weights(gl_FragCoord.xy, MASK_INTENSITY, int(PHOSPHOR_LAYOUT));
  color = GAMMA_OUT(max(color, vec4(0.0)));
  outColor = vec4(clamp(color.rgb, 0.0, 1.0), 1.0);
}
`;
}
