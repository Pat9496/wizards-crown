import { describe, expect, it } from 'vitest';
import { engineStatus, type EngineCounts, type EngineStatusInput } from '../src/ui/liveStatus.ts';

const counts = (over: Partial<EngineCounts> = {}): EngineCounts => ({ ran: 3, pending: false, declined: {}, installed: true, ...over });
const input = (over: Partial<EngineStatusInput> = {}): EngineStatusInput => ({
  routines: undefined,
  routinesOn: false,
  quick: undefined,
  quickOn: false,
  board: undefined,
  boardOn: false,
  ...over,
});

describe('engineStatus', () => {
  it('is hidden and empty when nothing is attached', () => {
    expect(engineStatus(input({ routinesOn: true, quickOn: true, boardOn: true }))).toEqual({ hidden: true, text: '' });
  });

  it('is hidden when the engines are attached but switched off', () => {
    expect(engineStatus(input({ routines: counts(), quick: counts(), board: counts() })).hidden).toBe(true);
  });

  it('reports square routines without needing an installed flag', () => {
    const status = engineStatus(input({ routines: { ran: 3, pending: false, declined: {} }, routinesOn: true }));
    expect(status).toEqual({ hidden: false, text: 'Square routines in the engine: 3 run.' });
  });

  it('needs the installed flag for quick combat and board fights', () => {
    const status = engineStatus(
      input({ quick: counts({ installed: false }), quickOn: true, board: counts({ installed: false }), boardOn: true }),
    );
    expect(status).toEqual({ hidden: true, text: '' });
  });

  it('adds the waiting and declined parts and joins the sentences', () => {
    const status = engineStatus(
      input({
        routines: counts({ pending: true, declined: { a: 1, b: 2 } }),
        routinesOn: true,
        quick: counts({ ran: 0 }),
        quickOn: true,
        board: counts({ ran: 5, declined: { x: 4 } }),
        boardOn: true,
      }),
    );
    expect(status).toEqual({
      hidden: false,
      text: 'Square routines in the engine: 3 run, waiting for a key, 3 left to the DOS program. Quick combat in the engine: 0 played. Board fights in the engine: 5 played, 4 left to the DOS program.',
    });
  });
});
