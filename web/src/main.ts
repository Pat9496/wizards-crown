import { completeImages } from './data/bundle.ts';
import { versions, type FileEntry, type GameImages } from './data/images.ts';
import { bundledCopy, developmentCopy, imagesFrom, readFiles } from './ui/installer.ts';
import { setGameContext, startGamepad } from './ui/gamepadView.ts';
import { chooseGameFolder, insideTauri } from './ui/nativeFolder.ts';
import { clearImages, loadImages, saveImages } from './ui/store.ts';
import { showViewer, type StartMode } from './ui/viewer.ts';

const SAVE_KEY = 'wizards-crown-save';

const root = document.getElementById('app');
if (!root) throw new Error('The page has no #app');
const app: HTMLElement = root;

function message(text: string): HTMLParagraphElement {
  const p = document.createElement('p');
  p.setAttribute('role', 'status');
  p.textContent = text;
  return p;
}

async function open(images: GameImages, remember: boolean): Promise<void> {
  let kept = true;
  if (remember) {
    try {
      await saveImages(images);
    } catch {
      kept = false;
    }
  }
  const bundled = await bundledCopy();
  showTitle(images, bundled, kept ? '' : 'The browser would not keep the files, so they will be asked for again next time.');
}

function play(images: GameImages, bundled: GameImages | undefined, mode: StartMode, imported?: string): void {
  window.onkeydown = null;
  const onChange = () => {
    clearImages().catch(() => undefined);
    showInstaller();
  };
  let note = '';
  try {
    showViewer(app, completeImages(images, bundled), onChange, mode, () => showTitle(images, bundled), imported);
  } catch (error) {
    if (!bundled) throw error;
    showViewer(app, bundled, onChange, mode, () => showTitle(images, bundled), imported);
    note = `Your files could not be used together with the bundled data (${error instanceof Error ? error.message : String(error)}), so the bundled data is used.`;
  }
  if (note) app.append(message(note));
}

function showTitle(images: GameImages, bundled: GameImages | undefined, note = ''): void {
  window.onkeydown = null;
  setGameContext(undefined);
  app.replaceChildren();
  app.classList.add('play');
  const heading = document.createElement('h1');
  heading.textContent = "Wizard's Crown";
  const button = (text: string, action: () => void, disabled = false): HTMLButtonElement => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = text;
    b.disabled = disabled;
    b.addEventListener('click', action);
    return b;
  };
  const hasSave = localStorage.getItem(SAVE_KEY) !== null;
  const fileInput = document.createElement('input');
  fileInput.type = 'file';
  fileInput.accept = '.json,application/json';
  fileInput.hidden = true;
  fileInput.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    void file.text().then((text) => {
      play(images, bundled, 'continue', text);
    });
  });
  const menu = document.createElement('div');
  menu.className = 'controls';
  menu.append(
    button('New game', () => play(images, bundled, 'new')),
    button('Continue', () => play(images, bundled, 'continue'), !hasSave),
    button('Load', () => fileInput.click()),
    button('Viewer', () => play(images, bundled, 'viewer')),
    button('Other game files', () => {
      clearImages().catch(() => undefined);
      showInstaller();
    }),
  );
  app.append(heading, menu, fileInput);
  if (note) app.append(message(note));
}

function showInstaller(note = ''): void {
  window.onkeydown = null;
  setGameContext(undefined);
  app.replaceChildren();
  const heading = document.createElement('h1');
  heading.textContent = "Wizard's Crown";
  const intro = document.createElement('p');
  intro.textContent =
    'This plays your own copy of the game. Choose its files: the DOS game folder, the Atari ST disk images (.st), the Commodore 64 disk images (.d64 or .g64) or the cartridge (.crt), or a .zip of them. They stay on this device.';
  const padNote = document.createElement('p');
  padNote.textContent =
    'With a controller, move between the controls with the D-pad and press A on one to open it; a file or folder dialog itself then needs the mouse or keyboard.';
  const files = document.createElement('input');
  files.type = 'file';
  files.multiple = true;
  files.setAttribute('aria-label', 'Game files');
  const folder = document.createElement('input');
  folder.type = 'file';
  folder.multiple = true;
  folder.setAttribute('webkitdirectory', '');
  folder.setAttribute('aria-label', 'Game folder');
  const labelFiles = document.createElement('label');
  labelFiles.append('Files: ', files);
  const labelFolder = document.createElement('label');
  labelFolder.append('Or a folder: ', folder);

  const finish = async (read: () => Promise<FileEntry[] | undefined>) => {
    try {
      const entries = await read();
      if (!entries || entries.length === 0) return;
      const images = imagesFrom(entries);
      if (images && versions(images).length > 0) await open(images, true);
      else showInstaller("No version of Wizard's Crown was found in those files.");
    } catch (error) {
      showInstaller(`The files could not be read: ${error instanceof Error ? error.message : String(error)}`);
    }
  };
  const take = async (list: FileList | null) => {
    if (!list || list.length === 0) return;
    app.append(message('Reading the files...'));
    await finish(() => readFiles([...list]));
  };
  files.addEventListener('change', () => void take(files.files));
  folder.addEventListener('change', () => void take(folder.files));
  const chooseFolder = document.createElement('button');
  chooseFolder.type = 'button';
  chooseFolder.textContent = 'Choose the game folder';
  chooseFolder.addEventListener('click', () => void finish(() => chooseGameFolder(() => app.append(message('Reading the files...')))));
  app.addEventListener('dragover', (event) => event.preventDefault());
  app.addEventListener('drop', (event) => {
    event.preventDefault();
    void take(event.dataTransfer?.files ?? null);
  });

  app.append(heading, intro, padNote, labelFiles, insideTauri() ? chooseFolder : labelFolder);
  if (note) app.append(message(note));
  if (import.meta.env.DEV) {
    const dev = document.createElement('button');
    dev.type = 'button';
    dev.textContent = 'Use the development copy';
    dev.addEventListener('click', () => {
      void developmentCopy().then((images) => (images ? open(images, false) : showInstaller('The development server has no game files.')));
    });
    app.append(dev);
  }
}

async function start(): Promise<void> {
  try {
    const stored = await loadImages();
    if (stored && versions(stored).length > 0) {
      await open(stored, false);
      return;
    }
  } catch {
    showInstaller('The browser storage could not be read.');
    return;
  }
  showInstaller();
}

startGamepad();
void start();
