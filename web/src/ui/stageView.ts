import { element, field } from './dom.ts';
import { loadStageMode, parseStageMode, stageSize, storeStageMode, type StageMode, type StageStorage } from './stage.ts';

const BELOW_STAGE = 48;

const LABELS: Record<StageMode, string> = {
  exact: 'Exact 4:3 (5 by 6 pixel steps)',
  stretch: 'Whole-number width, stretched to 4:3',
  fit: 'Fit the window at 4:3',
};

export interface StageView {
  element: HTMLElement;
  selector: HTMLLabelElement;
  refresh(): void;
}

export function createStageView(root: HTMLElement, screens: HTMLElement[], storage: StageStorage | undefined): StageView {
  const stage = element('div', '', { class: 'stage' });
  stage.append(...screens);
  let mode = loadStageMode(storage);
  const select = element('select');
  for (const [value, text] of Object.entries(LABELS)) select.append(element('option', text, { value }));
  select.value = mode;

  const refresh = () => {
    const style = getComputedStyle(root);
    const width = root.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const top = stage.getBoundingClientRect().top + window.scrollY;
    const size = stageSize(mode, width, window.innerHeight - top - BELOW_STAGE);
    stage.style.width = `${size.width}px`;
    stage.style.height = `${size.height}px`;
    stage.dataset['factor'] = String(size.factor);
    stage.dataset['mode'] = mode;
  };

  select.addEventListener('change', () => {
    mode = parseStageMode(select.value);
    storeStageMode(storage, mode);
    refresh();
  });
  const onResize = () => {
    if (stage.isConnected) refresh();
    else window.removeEventListener('resize', onResize);
  };
  window.addEventListener('resize', onResize);

  return { element: stage, selector: field('Screen', select), refresh };
}
