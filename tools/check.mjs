// 배포 폴더와 Git에 정해진 파일만 있는지 확인한다. 원본 자료가 섞이면 실패한다.
import { execFileSync } from 'node:child_process';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PAGE_FILES = ['index.html', 'style.css', 'app.js', 'folder.js', 'lib.js', 'icon.svg', 'data/achievements.json'];
const FIELDS = ['title', 'date', 'description', 'image'];
const IMAGE_PATH = /^data\/images\/[0-9a-f]{20}\.jpg$/;
const REPO_FILE = /^(?:\.gitignore|package(?:-lock)?\.json|(?:README|CLAUDE)\.md|\.github\/workflows\/[^/]+\.yml|(?:tools|tests)\/[^/]+\.mjs|aidlc-docs\/(?:.+\/)?(?:aidlc-state|audit|prd|summary|review-[a-z]+|build-summary|completion)\.md)$/;

export async function checkSite(site) {
  const problems = [];
  const items = JSON.parse(await readFile(path.join(site, 'data/achievements.json'), 'utf8'));
  const allowed = new Set(PAGE_FILES);
  for (const item of items) {
    const extra = Object.keys(item).filter((key) => !FIELDS.includes(key));
    if (extra.length) problems.push(`공개 데이터에 허용하지 않은 항목이 있음: ${extra.join(', ')}`);
    if (!item.image) continue;
    if (IMAGE_PATH.test(item.image)) allowed.add(item.image);
    else problems.push(`대표 이미지 경로가 올바르지 않음: ${item.image}`);
  }
  const found = new Set();
  for (const entry of await readdir(site, { recursive: true, withFileTypes: true })) {
    if (entry.isDirectory()) continue;
    const name = path.relative(site, path.join(entry.parentPath, entry.name)).replaceAll('\\', '/');
    found.add(name);
    if (!allowed.has(name)) problems.push(`배포 폴더에 있으면 안 되는 파일: ${name}`);
  }
  for (const name of allowed) if (!found.has(name)) problems.push(`배포 폴더에 없는 파일: ${name}`);
  return problems;
}

export function checkNames(names) {
  return names
    .filter((name) => !REPO_FILE.test(name) && !IMAGE_PATH.test(name.replace(/^site\//, ''))
      && !PAGE_FILES.some((page) => name === `site/${page}`))
    .map((name) => `Git에 올리면 안 되는 파일: ${name}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // 이미 추가한 파일뿐 아니라 앞으로 추가될 수 있는 파일도 함께 본다.
  const names = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: REPO, encoding: 'utf8' })
    .split('\0').filter(Boolean);
  const problems = [...await checkSite(path.join(REPO, 'site')), ...checkNames(names)];
  if (problems.length) {
    console.error(problems.join('\n'));
    process.exitCode = 1;
  } else {
    console.log('확인 완료: 정해진 파일만 있습니다.');
  }
}
