import { formatSize, kindOf, sortAchievements } from './lib.js';
import { isSupported, pickFolder, recallFolder, rememberFolder, scanFolder } from './folder.js';

const $ = (id) => document.getElementById(id);
const list = $('list');
const detail = $('detail');

const state = {
  local: false, items: [], key: 'date', direction: 'desc', folder: null, folderLost: false,
};
let coverUrls = [];
let previewUrl = null;
let renderId = 0;

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function notify(message) {
  $('notice').textContent = message;
  $('notice').hidden = !message;
}

// ---------- 대표 이미지 ----------

function loadImage(img, url) {
  return new Promise((resolve, reject) => {
    img.onload = resolve;
    img.onerror = reject;
    img.src = url;
  });
}

/** 동영상의 한 장면을 이미지로 만든다. 재생할 수 없는 형식이면 실패한다. */
function captureFrame(file) {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    const url = URL.createObjectURL(file);
    const finish = (error, blob) => {
      clearTimeout(timer);
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(url);
      if (blob) resolve(blob);
      else reject(error ?? new Error('장면을 만들 수 없음'));
    };
    const timer = setTimeout(() => finish(new Error('시간 초과')), 15000);
    video.muted = true;
    video.preload = 'auto';
    video.onerror = () => finish(video.error);
    video.onloadeddata = () => {
      video.onseeked = () => {
        if (!video.videoWidth) return finish();
        const scale = Math.min(1, 800 / video.videoWidth);
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(video.videoWidth * scale);
        canvas.height = Math.round(video.videoHeight * scale);
        canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
        canvas.toBlob((blob) => finish(null, blob), 'image/jpeg', 0.82);
      };
      video.currentTime = Number.isFinite(video.duration) ? Math.min(1, video.duration / 2) : 0;
    };
    video.src = url;
  });
}

async function showLocalCover(item, card, id) {
  for (const cover of item.covers) {
    if (id !== renderId) return;
    let url;
    try {
      const file = await cover.handle.getFile();
      const source = kindOf(cover.name) === 'video' ? await captureFrame(file) : file;
      if (id !== renderId) return;
      url = URL.createObjectURL(source);
      const img = element('img', 'cover');
      img.alt = '';
      await loadImage(img, url);
      if (id !== renderId) return URL.revokeObjectURL(url);
      coverUrls.push(url);
      card.prepend(img);
      card.classList.remove('no-cover');
      return;
    } catch {
      if (url) URL.revokeObjectURL(url);
    }
  }
}

// ---------- 목록 ----------

function makeCard(item) {
  const card = element('button', 'card no-cover');
  card.type = 'button';
  const text = element('span', 'card-text');
  text.append(element('span', 'card-title', item.title));
  const meta = [item.date || '날짜 없음'];
  if (state.local) meta.push(`파일 ${item.files.length}개`, formatSize(item.size), item.isPublic ? '공개' : '비공개');
  text.append(element('span', 'meta', meta.join(' · ')));
  if (item.problems?.length) text.append(element('span', 'warn', '소개.md 확인 필요'));
  card.append(text);
  card.addEventListener('click', () => openDetail(item));

  if (!state.local && item.image) {
    const img = element('img', 'cover');
    img.alt = '';
    img.loading = 'lazy';
    img.onerror = () => { img.remove(); card.classList.add('no-cover'); };
    img.src = item.image;
    card.prepend(img);
    card.classList.remove('no-cover');
  }
  return card;
}

function render() {
  const id = ++renderId;
  coverUrls.forEach((url) => URL.revokeObjectURL(url));
  coverUrls = [];

  const items = sortAchievements(state.items, state.key, state.direction);
  const cards = items.map(makeCard);
  list.replaceChildren(...cards.map((card) => {
    const row = element('li');
    row.append(card);
    return row;
  }));

  $('count').textContent = state.local ? `내 폴더의 항목 ${items.length}개` : `공개한 항목 ${items.length}개`;
  $('empty').hidden = items.length > 0;
  $('empty').textContent = state.local
    ? '폴더에 항목이 없습니다. 자료를 넣고 다시 읽기를 눌러 주세요.'
    : '아직 공개한 항목이 없습니다.';
  $('rescan').hidden = !state.local;
  $('leave').hidden = !state.local;
  $('connect').textContent = state.local ? '다른 폴더 연결' : '내 폴더 연결';
  const sizeOption = $('sort-key').querySelector('[value="size"]');
  sizeOption.hidden = sizeOption.disabled = !state.local;
  $('sort-key').value = state.key;
  const labels = { date: ['오래된순', '최신순'], title: ['가나다순', '가나다 역순'], size: ['작은순', '큰순'] };
  $('sort-direction').textContent = labels[state.key][state.direction === 'desc' ? 1 : 0];
  $('sort-direction').setAttribute('aria-label', `정렬 방향: ${$('sort-direction').textContent}. 누르면 반대로 바뀝니다.`);

  if (state.local) {
    // 큰 동영상을 한꺼번에 열지 않도록 화면에 가까운 카드부터 하나씩 처리한다.
    let queue = Promise.resolve();
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        observer.unobserve(entry.target);
        const item = items[cards.indexOf(entry.target)];
        queue = queue.then(() => showLocalCover(item, entry.target, id));
      }
    }, { rootMargin: '300px' });
    cards.forEach((card, index) => items[index].covers.length && observer.observe(card));
  }
}

// ---------- 자세히 보기 ----------

function clearPreview() {
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = null;
}

async function preview(file, area) {
  clearPreview();
  area.replaceChildren();
  const failed = () => area.replaceChildren(
    element('p', 'warn', '이 브라우저에서 보여 줄 수 없는 파일입니다. 내려받아서 열어 주세요.'));
  try {
    const kind = kindOf(file.name);
    const blob = await file.handle.getFile();
    previewUrl = URL.createObjectURL(blob);
    const view = element({ image: 'img', video: 'video', pdf: 'iframe' }[kind]);
    if (kind === 'image') view.alt = file.name;
    if (kind === 'video') view.controls = true;
    if (kind === 'pdf') view.title = file.name;
    view.onerror = failed;
    view.src = previewUrl;
    area.replaceChildren(view);
    area.scrollIntoView({ block: 'nearest' });
  } catch {
    area.replaceChildren(element('p', 'warn', '파일을 읽지 못했습니다. 다시 읽기를 눌러 주세요.'));
  }
}

async function download(file, area) {
  try {
    const url = URL.createObjectURL(await file.handle.getFile());
    const link = element('a');
    link.href = url;
    link.download = file.name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch {
    area.replaceChildren(element('p', 'warn', '파일을 읽지 못했습니다. 다시 읽기를 눌러 주세요.'));
  }
}

function openDetail(item) {
  $('detail-title').textContent = item.title;
  const body = $('detail-body');
  body.replaceChildren(element('p', 'meta', item.date || '날짜 없음'));
  for (const problem of item.problems ?? []) body.append(element('p', 'warn', problem));
  if (!state.local && item.image) {
    const figure = element('div', 'preview');
    const img = element('img');
    img.alt = `${item.title} 대표 이미지`;
    img.src = item.image;
    figure.append(img);
    body.append(figure);
  }
  if (item.description) body.append(element('p', 'description', item.description));

  if (state.local) {
    const area = element('div', 'preview');
    const files = element('ul', 'files');
    for (const file of item.files) {
      const row = element('li');
      row.append(element('span', 'file-name', file.path), element('span', 'meta', formatSize(file.size)));
      if (kindOf(file.name) !== 'other') {
        const view = element('button', '', '보기');
        view.type = 'button';
        view.setAttribute('aria-label', `${file.path} 보기`);
        view.addEventListener('click', () => preview(file, area));
        row.append(view);
      }
      const save = element('button', '', '내려받기');
      save.type = 'button';
      save.setAttribute('aria-label', `${file.path} 내려받기`);
      save.addEventListener('click', () => download(file, area));
      row.append(save);
      files.append(row);
    }
    body.append(area, files);
  } else {
    body.append(element('p', 'meta', '원본 비공개'));
  }
  detail.showModal();
  detail.scrollTop = 0;
}

$('close').addEventListener('click', () => detail.close());
detail.addEventListener('click', (event) => event.target === detail && detail.close());
detail.addEventListener('close', () => {
  clearPreview();
  $('detail-body').replaceChildren();
});

// ---------- 화면 전환 ----------

// 화면을 바꿀 때마다 새로 만든다. 먼저 시작한 읽기가 늦게 끝나 새 화면을 덮는 일을 막는다.
let current = new AbortController();

function startView(scanning) {
  current.abort();
  current = new AbortController();
  $('connect').disabled = $('rescan').disabled = scanning;
  $('leave').hidden = !scanning && !state.local;
  return current.signal;
}

async function showPublic() {
  const signal = startView(false);
  let items = [];
  let message = '';
  try {
    const response = await fetch('data/achievements.json', { cache: 'no-cache', signal });
    if (!response.ok) throw new Error();
    items = await response.json();
  } catch {
    message = '항목을 불러오지 못했습니다. 잠시 뒤 새로고침해 주세요.';
  }
  if (signal.aborted) return;
  state.local = false;
  state.items = items;
  if (state.key === 'size') { state.key = 'date'; state.direction = 'desc'; }
  notify(message);
  render();
}

async function showFolder(folder) {
  const signal = startView(true);
  state.folder = folder;
  notify('폴더를 읽는 중입니다.');
  try {
    const { items, skipped } = await scanFolder(folder, signal);
    if (signal.aborted) return;
    state.folderLost = false;
    state.local = true;
    state.items = items;
    notify(skipped.length ? `읽지 못해 건너뛴 항목이 있습니다.\n${skipped.join('\n')}` : '');
  } catch (error) {
    if (signal.aborted) return;
    const denied = error?.name === 'NotAllowedError';
    state.folderLost = !denied;
    if (state.local) state.items = [];
    notify(denied
      ? '폴더를 읽을 권한이 없습니다. 폴더 연결 버튼을 눌러 접근을 허용해 주세요.'
      : '폴더를 찾거나 읽을 수 없습니다. 옮기거나 지웠다면 폴더를 다시 골라 주세요.');
  }
  $('connect').disabled = $('rescan').disabled = false;
  render();
}

$('connect').addEventListener('click', async () => {
  if (!isSupported()) {
    notify('이 브라우저에서는 폴더를 연결할 수 없습니다. PC의 Chrome이나 Edge에서 열어 주세요.');
    return;
  }
  try {
    // 전에 연결한 폴더가 있으면 다시 고르지 않고 접근 허용만 묻는다.
    if (!state.local && state.folder && !state.folderLost && await state.folder.requestPermission({ mode: 'read' }) === 'granted') {
      return await showFolder(state.folder);
    }
    const folder = await pickFolder();
    await rememberFolder(folder).catch(() => {});
    await showFolder(folder);
  } catch (error) {
    notify(error?.name === 'AbortError'
      ? '폴더를 고르지 않았습니다.'
      : '폴더를 연결하지 못했습니다. 버튼을 다시 눌러 폴더를 고르고 접근을 허용해 주세요.');
  }
});
$('rescan').addEventListener('click', () => showFolder(state.folder));
$('leave').addEventListener('click', () => showPublic());

$('sort-key').addEventListener('change', (event) => {
  state.key = event.target.value;
  state.direction = state.key === 'title' ? 'asc' : 'desc';
  render();
});
$('sort-direction').addEventListener('click', () => {
  state.direction = state.direction === 'desc' ? 'asc' : 'desc';
  render();
});

await showPublic();
if (isSupported()) {
  try {
    const folder = await recallFolder();
    if (folder && !state.local) {
      state.folder = folder;
      if (await folder.queryPermission({ mode: 'read' }) === 'granted') await showFolder(folder);
    }
  } catch { /* 기억한 폴더가 없으면 공개 화면을 그대로 보여 준다. */ }
}
