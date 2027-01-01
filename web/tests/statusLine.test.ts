import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { timeWord } from '../src/game/dungeon/camp.ts';
import { installDungeonTexts } from '../src/game/dungeon/texts.ts';
import { clockStatus } from '../src/ui/statusLine.ts';

const dos = findImages().dos;

const words = (hours: number): string => ['', 'Dawn', 'Morning'][hours === 0 ? 1 : hours < 8 ? 2 : 0];

describe('clockStatus', () => {
  it('shows the epoch and the day as year and day', () => {
    expect(clockStatus({ minutes: 0, hours: 0, day: 0, epoch: 10 }, words).number).toBe('10/0');
    expect(clockStatus({ minutes: 5, hours: 3, day: 16, epoch: 10 }, words).number).toBe('10/16');
    expect(clockStatus({ minutes: 0, hours: 0, day: 199, epoch: 255 }, words).number).toBe('255/199');
  });

  it('prints the time word in capitals', () => {
    expect(clockStatus({ minutes: 0, hours: 0, day: 0, epoch: 10 }, words).time).toBe('DAWN');
    expect(clockStatus({ minutes: 0, hours: 3, day: 0, epoch: 10 }, words).time).toBe('MORNING');
  });

  it('leaves the word out when the game text is not loaded', () => {
    expect(clockStatus({ minutes: 0, hours: 9, day: 0, epoch: 10 }, words).time).toBeUndefined();
    expect(clockStatus({ minutes: 0, hours: 0, day: 0, epoch: 10 }, () => '  ').time).toBeUndefined();
  });

  it('leaves the word out for an hour the clock cannot have', () => {
    expect(clockStatus({ minutes: 0, hours: 24, day: 0, epoch: 10 }, () => 'Error').time).toBeUndefined();
    expect(clockStatus({ minutes: 0, hours: -1, day: 0, epoch: 10 }, () => 'Error').time).toBeUndefined();
  });

  it('asks for the word of the current hour', () => {
    const asked: number[] = [];
    clockStatus({ minutes: 0, hours: 15, day: 0, epoch: 10 }, (hours) => {
      asked.push(hours);
      return 'Dusk';
    });
    expect(asked).toEqual([15]);
  });
});

describe.skipIf(!dos)('clockStatus with the DOS program', () => {
  it('reads the time words of the game for each time of day', () => {
    installDungeonTexts((dos as NonNullable<typeof dos>).read('wc.exe'));
    const hours = [0, 1, 8, 9, 15, 16];
    const words = hours.map((h) => clockStatus({ minutes: 0, hours: h, day: 0, epoch: 10 }, timeWord).time);
    expect(words.every((word) => typeof word === 'string' && word.length > 0 && word === word.toUpperCase())).toBe(true);
    expect(new Set(words).size).toBe(6);
    expect(clockStatus({ minutes: 0, hours: 24, day: 0, epoch: 10 }, timeWord).time).toBeUndefined();
  });
});
