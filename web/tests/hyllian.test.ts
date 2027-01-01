import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FILTERS, loadFilter, parseFilter, storeFilter, type FilterStorage } from '../src/ui/crt.ts';
import { HYLLIAN_DEFAULTS, HYLLIAN_LAYOUTS, HYLLIAN_NOTICE, HYLLIAN_UNIFORMS, HYLLIAN_VERTEX, hyllianFragment } from '../src/ui/hyllian.ts';

const notices = readFileSync(new URL('../../THIRD-PARTY-NOTICES.md', import.meta.url), 'utf8');

describe('Hyllian fragment shader', () => {
  it('starts with the GLSL ES 3.00 version line', () => {
    expect(hyllianFragment().startsWith('#version 300 es\n')).toBe(true);
    expect(HYLLIAN_VERTEX.startsWith('#version 300 es\n')).toBe(true);
  });

  it('writes the default parameters as float literals', () => {
    const source = hyllianFragment();
    expect(source).toContain('#define BEAM_MIN_WIDTH 0.86\n');
    expect(source).toContain('#define BEAM_MAX_WIDTH 1.0\n');
    expect(source).toContain('#define SCANLINES_STRENGTH 0.6\n');
    expect(source).toContain('#define COLOR_BOOST 1.6\n');
    expect(source).toContain('#define HFILTER_SHARPNESS 0.9\n');
    expect(source).toContain('#define PHOSPHOR_LAYOUT 1.0\n');
    expect(source).toContain('#define MASK_INTENSITY 0.5\n');
    expect(source).toContain('#define CRT_ANTI_RINGING 1.0\n');
    expect(source).toContain('#define InputGamma 2.4\n');
    expect(source).toContain('#define OutputGamma 2.5\n');
  });

  it('substitutes the parameters it is given', () => {
    const source = hyllianFragment({ ...HYLLIAN_DEFAULTS, scanlines: 0.25, layout: 4, outputGamma: 3 });
    expect(source).toContain('#define SCANLINES_STRENGTH 0.25\n');
    expect(source).toContain('#define PHOSPHOR_LAYOUT 4.0\n');
    expect(source).toContain('#define OutputGamma 3.0\n');
  });

  it('leaves no template placeholder or non-finite literal behind', () => {
    const source = hyllianFragment();
    expect(source).not.toContain('${');
    expect(source).not.toMatch(/NaN|Infinity|undefined/);
  });

  it('declares exactly the uniforms the view sets', () => {
    const source = hyllianFragment();
    for (const name of HYLLIAN_UNIFORMS) expect(source).toMatch(new RegExp(`uniform \\w+ ${name};`));
    expect(source.match(/^uniform /gm)?.length).toBe(HYLLIAN_UNIFORMS.length);
  });

  it('rejects values that are not numbers', () => {
    expect(() => hyllianFragment({ ...HYLLIAN_DEFAULTS, scanlines: Number.NaN })).toThrow();
    expect(() => hyllianFragment({ ...HYLLIAN_DEFAULTS, inputGamma: Number.POSITIVE_INFINITY })).toThrow();
  });

  it('rejects phosphor layouts the port does not carry', () => {
    expect(() => hyllianFragment({ ...HYLLIAN_DEFAULTS, layout: 3 })).toThrow();
    for (const layout of HYLLIAN_LAYOUTS) expect(() => hyllianFragment({ ...HYLLIAN_DEFAULTS, layout })).not.toThrow();
  });
});

describe('Hyllian licence notice', () => {
  it('is the notice written in THIRD-PARTY-NOTICES.md', () => {
    expect(notices).toContain(HYLLIAN_NOTICE);
  });

  it('names the author, the year range and the permission text', () => {
    expect(HYLLIAN_NOTICE).toContain('Copyright (C) 2011-2020 Hyllian');
    expect(HYLLIAN_NOTICE).toContain('Permission is hereby granted, free of charge');
    expect(HYLLIAN_NOTICE).toContain('THE SOFTWARE IS PROVIDED "AS IS"');
  });

  it('says which file is the adapted port', () => {
    expect(notices).toContain('web/src/ui/hyllian.ts');
  });
});

describe('Hyllian filter choice', () => {
  const memory = (value: string | null): FilterStorage => ({ getItem: () => value, setItem: () => undefined });

  it('is listed after the bundled CRT filter and parses', () => {
    expect(FILTERS.map((filter) => filter.id)).toEqual(['crt', 'hyllian', 'none']);
    expect(parseFilter('hyllian')).toBe('hyllian');
  });

  it('round trips through storage', () => {
    let kept = '';
    storeFilter({ getItem: () => null, setItem: (_key, value) => (kept = value) }, 'hyllian');
    expect(kept).toBe('hyllian');
    expect(loadFilter(memory('hyllian'))).toBe('hyllian');
    expect(loadFilter(memory('hyllian2'))).toBe('crt');
  });
});
