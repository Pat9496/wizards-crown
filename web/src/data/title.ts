import { AtariStDisk } from './atariSt.ts';
import { enhancePicture } from './enhance.ts';
import type { GameImages } from './images.ts';
import { PICTURE_WIDTH, atariPicture, type Picture } from './picture.ts';

export interface TitlePicture {
  label: string;
  picture: Picture;
}

export function titlePictures(images: GameImages): TitlePicture[] {
  if (!images.program) return [];
  try {
    const picture = atariPicture(new AtariStDisk(images.program).read('WIZARD.DAT/WIZPIC.DAT'));
    return [
      { label: 'Atari ST (enhanced)', picture: enhancePicture(picture, PICTURE_WIDTH) },
      { label: 'Atari ST', picture },
    ];
  } catch {
    return [];
  }
}
