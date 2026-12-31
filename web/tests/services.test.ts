import { describe, expect, it } from 'vitest';
import { activeServices, type ServiceState } from '../src/ui/services.ts';

const at = { map: 2, x: 5, y: 7 };
const base: ServiceState = { goods: [], at };

describe('activeServices', () => {
  it('shows nothing without a shop or without a party position', () => {
    expect(activeServices(undefined, at)).toEqual([]);
    expect(activeServices({ ...base, market: true }, undefined)).toEqual([]);
  });

  it('shows nothing once the party stands on another square', () => {
    const shop = { ...base, market: true };
    expect(activeServices(shop, { ...at, x: 6 })).toEqual([]);
    expect(activeServices(shop, { ...at, y: 8 })).toEqual([]);
    expect(activeServices(shop, { ...at, map: 3 })).toEqual([]);
  });

  it('names each service the square offers', () => {
    expect(activeServices({ ...base, goods: [4, 9] }, at)).toEqual(['shop']);
    expect(activeServices({ ...base, changer: true }, at)).toEqual(['changer']);
    expect(activeServices({ ...base, market: true }, at)).toEqual(['market']);
    expect(activeServices({ ...base, alchemist: true }, at)).toEqual(['alchemist']);
    expect(activeServices({ ...base, training: true }, at)).toEqual(['training']);
    expect(activeServices({ ...base, wizard: true }, at)).toEqual(['wizard']);
    expect(activeServices({ ...base, caravan: true }, at)).toEqual(['caravan']);
    expect(activeServices({ ...base, thugs: true }, at)).toEqual(['thugs']);
    expect(activeServices({ ...base, door: true }, at)).toEqual(['door']);
    expect(activeServices({ ...base, tale: ['a'] }, at)).toEqual(['tale']);
  });

  it('treats gate 0 as a gate and an empty goods list as no shop', () => {
    expect(activeServices({ ...base, gate: 0 }, at)).toEqual(['gate']);
    expect(activeServices(base, at)).toEqual([]);
  });
});
