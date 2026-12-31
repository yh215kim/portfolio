// 웹페이지와 공개 준비 명령이 함께 쓰는 규칙. 두 곳의 결과가 같아야 하므로 여기에만 둔다.

export const INTRO_NAME = '소개.md';

const IMAGE = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp', 'avif', 'bmp']);
const VIDEO = new Set(['mp4', 'm4v', 'webm', 'mov', 'mkv', 'avi', 'wmv']);
const INTRO_LOOKALIKE = new Set(['소개.txt', '소개.md.txt', '소개.markdown']);

export function kindOf(name) {
  const ext = extensionOf(name);
  if (IMAGE.has(ext)) return 'image';
  if (VIDEO.has(ext)) return 'video';
  if (ext === 'pdf') return 'pdf';
  return 'other';
}

export function extensionOf(name) {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
}

export function isIgnored(name) {
  return name.startsWith('.') || name.startsWith('~$') || /^(thumbs\.db|desktop\.ini)$/i.test(name);
}

export function compareText(a, b) {
  return a.localeCompare(b, 'ko', { numeric: true }) || (a < b ? -1 : a > b ? 1 : 0);
}

function isRealDate(text) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(text);
}

/** 소개.md의 바이트를 읽는다. 형식이 틀리면 problems에 이유를 담는다. */
export function parseIntro(bytes) {
  const intro = { title: '', date: '', isPublic: false, cover: '', description: '', problems: [] };
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    intro.problems.push('소개.md를 UTF-8 형식으로 저장해 주세요.');
    return intro;
  }

  const lines = text.normalize('NFC').split(/\r\n|\r|\n/);
  while (lines.length && !lines[0].trim()) lines.shift();
  const seen = new Set();
  let index = 0;
  for (; index < lines.length && lines[index].trim(); index++) {
    const match = /^([^:：]+)[:：](.*)$/.exec(lines[index]);
    const key = match?.[1].replace(/\s/g, '');
    const value = match?.[2].trim();
    if (!['제목', '날짜', '공개', '대표이미지'].includes(key)) {
      intro.problems.push(`소개.md ${index + 1}번째 줄을 이해할 수 없습니다. 설명은 빈 줄 다음에 적어 주세요.`);
      continue;
    }
    if (seen.has(key)) intro.problems.push(`소개.md에 '${key}' 항목이 두 번 있습니다.`);
    seen.add(key);
    if (key === '제목') intro.title = value;
    if (key === '대표이미지') intro.cover = value.replaceAll('\\', '/').replace(/^\.\//, '');
    if (key === '날짜' && value) {
      if (isRealDate(value)) intro.date = value;
      else intro.problems.push('소개.md의 날짜를 2026-12-30 같은 형식으로 적어 주세요.');
    }
    if (key === '공개') {
      if (value === '예') intro.isPublic = true;
      else if (value !== '아니요') intro.problems.push("소개.md의 공개 항목에는 '예' 또는 '아니요'만 적어 주세요.");
    }
  }
  intro.description = lines.slice(index).join('\n').trim();
  return intro;
}

function localDate(ms) {
  const date = new Date(ms);
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * 항목 하나를 만든다.
 * files: [{ path, name, size, mtime, ... }] (path는 항목 폴더 기준, 구분자는 /)
 */
export function buildAchievement({ name, isFolder, files, intro = null, problems = [] }) {
  const sorted = [...files].sort((a, b) => compareText(a.path, b.path));
  const allProblems = [...problems, ...(intro?.problems ?? [])];
  for (const file of sorted) {
    if (isFolder && INTRO_LOOKALIKE.has(file.path.normalize('NFC'))) {
      allProblems.push(`'${file.name}' 파일의 이름을 '소개.md'로 바꿔 주세요.`);
    }
  }

  const images = sorted.filter((file) => kindOf(file.name) === 'image');
  const videos = sorted.filter((file) => kindOf(file.name) === 'video');
  let covers = [...images, ...videos];
  let coverChosen = false;
  if (intro?.cover) {
    const chosen = covers.find((file) => file.path.normalize('NFC') === intro.cover);
    if (chosen) {
      covers = [chosen, ...covers.filter((file) => file !== chosen)];
      coverChosen = true;
    } else allProblems.push('소개.md에 적은 대표이미지를 찾을 수 없습니다. 사진이나 동영상 파일의 이름을 확인해 주세요.');
  }

  const dot = name.lastIndexOf('.');
  const latest = sorted.reduce((max, file) => Math.max(max, file.mtime), 0);
  return {
    title: intro?.title || (!isFolder && dot > 0 ? name.slice(0, dot) : name).normalize('NFC'),
    date: intro?.date || (latest ? localDate(latest) : ''),
    description: intro?.description ?? '',
    wantsPublic: Boolean(isFolder && intro?.isPublic),
    isPublic: Boolean(isFolder && intro?.isPublic && allProblems.length === 0),
    problems: allProblems,
    size: sorted.reduce((sum, file) => sum + file.size, 0),
    files: sorted,
    covers,
    coverChosen,
  };
}

/** key: 'date' | 'title' | 'size', direction: 'asc' | 'desc' */
export function sortAchievements(items, key, direction) {
  const sign = direction === 'desc' ? -1 : 1;
  return [...items].sort((a, b) => {
    const byTitle = compareText(a.title, b.title);
    if (key === 'title') return sign * byTitle;
    if (key === 'date') {
      if (!a.date || !b.date) return (a.date ? 0 : 1) - (b.date ? 0 : 1) || byTitle;
      return sign * (a.date < b.date ? -1 : a.date > b.date ? 1 : 0) || byTitle;
    }
    return sign * (a.size - b.size) || byTitle;
  });
}

export function formatSize(bytes) {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${unit && value < 10 ? value.toFixed(1) : Math.round(value)}${units[unit]}`;
}
