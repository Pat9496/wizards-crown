import { FILTERS, loadFilter, parseFilter, storeFilter } from './crt.ts';
import { createCrtView } from './crtView.ts';
import { element, field } from './dom.ts';
import { HYLLIAN_NOTICE } from './hyllian.ts';
import { loadStageMode, parseStageMode, stageSize, storeStageMode, type StageMode, type StageStorage } from './stage.ts';

const BELOW_STAGE = 48;

const LABELS: Record<StageMode, string> = {
  exact: 'Exact 4:3 (5 by 6 pixel steps)',
  stretch: 'Whole-number width, stretched to 4:3',
  fit: 'Fit the window at 4:3',
};

export interface StageView {
  element: HTMLElement;
  selector: HTMLElement;
  refresh(): void;
  repaint(): void;
}

export function createStageView(root: HTMLElement, screens: HTMLCanvasElement[], storage: StageStorage | undefined): StageView {
  const stage = element('div', '', { class: 'stage' });
  stage.append(...screens);
  let mode = loadStageMode(storage);
  const select = element('select');
  for (const [value, text] of Object.entries(LABELS)) select.append(element('option', text, { value }));
  select.value = mode;
  const notice = element('p', '', { class: 'panel' });
  notice.hidden = true;
  const crt = createCrtView(stage, screens, {
    failed: (message) => {
      notice.textContent = `The screen filter is not available here, so the plain picture is shown. ${message}`;
      notice.hidden = false;
    },
  });
  let filter = loadFilter(storage);
  const filterSelect = element('select');
  for (const choice of FILTERS) filterSelect.append(element('option', choice.label, { value: choice.id }));
  filterSelect.value = filter;
  const credit = element('details', '', { class: 'panel' });
  credit.append(element('summary', "Hyllian's CRT Shader licence"), element('pre', HYLLIAN_NOTICE));
  const applyFilter = () => {
    notice.hidden = true;
    credit.hidden = filter !== 'hyllian';
    if (filter === 'none') crt.disable();
    else crt.enable(filter);
  };

  const refresh = () => {
    const style = getComputedStyle(root);
    const width = root.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const top = stage.getBoundingClientRect().top + window.scrollY;
    const size = stageSize(mode, width, window.innerHeight - top - BELOW_STAGE);
    stage.style.width = `${size.width}px`;
    stage.style.height = `${size.height}px`;
    stage.dataset['factor'] = String(size.factor);
    stage.dataset['mode'] = mode;
    crt.repaint();
  };

  select.addEventListener('change', () => {
    mode = parseStageMode(select.value);
    storeStageMode(storage, mode);
    refresh();
  });
  filterSelect.addEventListener('change', () => {
    filter = parseFilter(filterSelect.value);
    storeFilter(storage, filter);
    applyFilter();
  });
  const onResize = () => {
    if (stage.isConnected) refresh();
    else window.removeEventListener('resize', onResize);
  };
  window.addEventListener('resize', onResize);

  const selector = element('div', '', { class: 'controls' });
  selector.append(field('Screen', select), field('Screen filter', filterSelect), notice, credit);
  applyFilter();

  return { element: stage, selector, refresh, repaint: () => crt.repaint() };
}
