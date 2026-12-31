// 내 PC의 폴더를 읽기 전용으로 읽는다. 읽은 내용은 이 브라우저 밖으로 보내지 않는다.
import { INTRO_NAME, buildAchievement, isIgnored, parseIntro } from './lib.js';

const DB = 'portfolio';
const STORE = 'handles';

export const isSupported = () => 'showDirectoryPicker' in window;

export const pickFolder = () => window.showDirectoryPicker({ id: 'achievements', mode: 'read' });

function withStore(mode, run) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction(STORE, mode);
      const request = run(tx.objectStore(STORE));
      tx.oncomplete = () => { open.result.close(); resolve(request.result); };
      tx.onerror = () => { open.result.close(); reject(tx.error); };
    };
  });
}

export const rememberFolder = (handle) => withStore('readwrite', (store) => store.put(handle, 'folder'));
export const recallFolder = () => withStore('readonly', (store) => store.get('folder'));

async function collect(directory, prefix, files, skipped, signal) {
  for await (const handle of directory.values()) {
    signal.throwIfAborted();
    if (isIgnored(handle.name)) continue;
    const path = prefix + handle.name;
    try {
      if (handle.kind === 'directory') {
        await collect(handle, `${path}/`, files, skipped, signal);
      } else {
        const file = await handle.getFile();
        files.push({ path, name: handle.name, size: file.size, mtime: file.lastModified, handle });
      }
    } catch {
      signal.throwIfAborted();
      skipped.push(path);
    }
  }
}

/** 폴더 전체를 읽어 항목 목록과 읽지 못한 자료를 돌려준다. */
export async function scanFolder(root, signal) {
  const items = [];
  const skipped = [];
  for await (const handle of root.values()) {
    signal.throwIfAborted();
    if (isIgnored(handle.name)) continue;
    try {
      if (handle.kind === 'file') {
        const file = await handle.getFile();
        const entry = { path: handle.name, name: handle.name, size: file.size, mtime: file.lastModified, handle };
        items.push(buildAchievement({ name: handle.name, isFolder: false, files: [entry] }));
        continue;
      }
      const files = [];
      const missed = [];
      await collect(handle, '', files, missed, signal);
      skipped.push(...missed.map((path) => `${handle.name}/${path}`));
      const introFile = files.find((file) => file.path.normalize('NFC') === INTRO_NAME);
      let intro = null;
      const problems = [];
      if (introFile) {
        intro = parseIntro(await (await introFile.handle.getFile()).arrayBuffer());
      } else if (missed.some((path) => path.normalize('NFC') === INTRO_NAME)) {
        problems.push('소개.md를 읽지 못했습니다.');
      }
      items.push(buildAchievement({
        name: handle.name, isFolder: true, files: files.filter((file) => file !== introFile), intro, problems,
      }));
    } catch {
      signal.throwIfAborted();
      skipped.push(handle.name);
    }
  }
  return { items, skipped };
}
