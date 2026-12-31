// 공개로 표시한 항목의 소개와 줄인 대표 이미지만 배포 폴더에 만든다. GitHub에는 올리지 않는다.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import ffmpeg from 'ffmpeg-static';
import sharp from 'sharp';
import { INTRO_NAME, buildAchievement, isIgnored, kindOf, parseIntro, sortAchievements } from '../site/lib.js';
import { REPO, checkSite } from './check.mjs';

const run = promisify(execFile);

const contains = (parent, child) => {
  const relative = path.relative(parent, child);
  return relative === '' || (!path.isAbsolute(relative) && relative.split(path.sep)[0] !== '..');
};

export async function assertSeparate(source, repo) {
  const [a, b] = await Promise.all([realpath(source), realpath(repo)]);
  if (contains(b, a) || contains(a, b)) {
    throw new Error('자료 폴더와 저장소가 서로 겹칩니다. 원본이 올라가지 않도록 자료 폴더를 저장소 밖으로 옮겨 주세요.');
  }
}

async function collect(directory, prefix, files, skipped) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (isIgnored(entry.name) || entry.isSymbolicLink()) continue;
    const full = path.join(directory, entry.name);
    const relative = prefix + entry.name;
    try {
      if (entry.isDirectory()) {
        await collect(full, `${relative}/`, files, skipped);
      } else if (entry.isFile()) {
        const info = await stat(full);
        files.push({ path: relative, name: entry.name, size: info.size, mtime: info.mtimeMs, full });
      }
    } catch {
      skipped.push(relative);
    }
  }
}

/** 항목 폴더만 읽는다. 폴더 없이 놓인 파일은 항상 비공개라서 볼 필요가 없다. */
export async function scan(source) {
  const items = [];
  const skipped = [];
  for (const entry of await readdir(source, { withFileTypes: true })) {
    if (!entry.isDirectory() || isIgnored(entry.name)) continue;
    const files = [];
    const missed = [];
    const problems = [];
    let intro = null;
    let introFile;
    try {
      await collect(path.join(source, entry.name), '', files, missed);
      introFile = files.find((file) => file.path.normalize('NFC') === INTRO_NAME);
      if (introFile) intro = parseIntro(await readFile(introFile.full));
    } catch {
      problems.push('폴더나 소개.md를 읽지 못했습니다.');
    }
    skipped.push(...missed.map((file) => `${entry.name}/${file}`));
    items.push({
      folder: entry.name,
      ...buildAchievement({ name: entry.name, isFolder: true, files: files.filter((file) => file !== introFile), intro, problems }),
    });
  }
  return { items, skipped };
}

async function videoFrame(file) {
  // 1초 지점의 장면을 쓰고, 그보다 짧은 영상이면 첫 장면을 쓴다.
  for (const time of ['1', '0']) {
    const { stdout } = await run(ffmpeg, [
      '-v', 'error', '-ss', time, '-i', file, '-frames:v', '1', '-f', 'image2pipe', '-c:v', 'png', '-',
    ], { encoding: 'buffer', maxBuffer: 200 * 1024 * 1024, timeout: 60000, windowsHide: true });
    if (stdout.length) return stdout;
  }
  throw new Error('장면 없음');
}

async function makeCover({ covers, coverChosen }) {
  for (const cover of covers) {
    try {
      const input = kindOf(cover.name) === 'video' ? await videoFrame(cover.full) : await readFile(cover.full);
      // sharp는 따로 지정하지 않으면 촬영 위치 같은 숨은 정보를 결과에 넣지 않는다.
      const data = await sharp(input).rotate()
        .resize(1200, 900, { fit: 'inside', withoutEnlargement: true })
        .flatten({ background: '#ffffff' }).jpeg({ quality: 80 }).toBuffer();
      return { data, from: cover.path };
    } catch {
      // 직접 지정한 이미지 대신 다른 사진을 공개하지 않는다. 지정하지 않았으면 다음 후보를 쓴다.
      if (coverChosen) return { failed: true };
    }
  }
  return null;
}

/** 배포 폴더를 새로 만들고 결과를 돌려준다. */
export async function publish(source, site, repo = REPO) {
  if (!(await stat(source).catch(() => null))?.isDirectory()) throw new Error(`자료 폴더를 찾을 수 없습니다: ${source}`);
  await assertSeparate(source, repo);

  const { items, skipped } = await scan(source);
  const published = [];
  const images = new Map();
  const covers = new Map();
  for (const item of sortAchievements(items.filter((entry) => entry.isPublic), 'date', 'desc')) {
    // 공개하는 항목은 여기 적은 네 가지뿐이다.
    const entry = { title: item.title, date: item.date, description: item.description };
    const cover = await makeCover(item);
    if (cover?.failed) {
      item.problems.push('소개.md에 적은 대표이미지를 읽을 수 없습니다. 다른 파일을 지정해 주세요.');
      continue;
    }
    if (cover) {
      entry.image = `data/images/${createHash('sha256').update(cover.data).digest('hex').slice(0, 20)}.jpg`;
      images.set(entry.image, cover.data);
      covers.set(entry, cover.from);
    }
    published.push(entry);
  }

  const dataFile = path.join(site, 'data/achievements.json');
  let before = [];
  try {
    before = JSON.parse(await readFile(dataFile, 'utf8'));
  } catch { /* 이전 데이터가 없거나 깨졌으면 모두 새로 추가하는 것으로 본다. */ }
  const imageFolder = path.join(site, 'data/images');
  // 새 이미지, 데이터, 필요 없는 이미지 제거 순서로 처리해 중간에 멈춰도 데이터와 이미지가 맞게 한다.
  await mkdir(imageFolder, { recursive: true });
  for (const [name, data] of images) await writeFile(path.join(site, name), data);
  await writeFile(`${dataFile}.tmp`, `${JSON.stringify(published, null, 2)}\n`);
  await rename(`${dataFile}.tmp`, dataFile);
  for (const name of await readdir(imageFolder)) {
    if (!images.has(`data/images/${name}`)) await rm(path.join(imageFolder, name), { recursive: true });
  }

  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const remaining = before.filter((old) => !published.some((entry) => same(old, entry)));
  const changes = published.filter((entry) => !before.some((old) => same(old, entry))).map((entry) => {
    const index = remaining.findIndex((old) => old.title === entry.title);
    if (index >= 0) remaining.splice(index, 1);
    return { type: index >= 0 ? '변경' : '추가', title: entry.title };
  });
  changes.push(...remaining.map((old) => ({ type: '제거', title: old.title })));

  return {
    published, covers, changes, skipped,
    blocked: items.filter((item) => item.problems.length),
    privateCount: items.filter((item) => !item.wantsPublic && !item.problems.length).length,
    problems: await checkSite(site),
  };
}

async function main() {
  const configFile = path.join(REPO, 'publish.local.json');
  const given = process.argv[2];
  let source = given && path.resolve(given);
  if (!source) {
    source = JSON.parse(await readFile(configFile, 'utf8').catch(() => '{}')).source;
    if (!source) throw new Error('처음 한 번은 자료 폴더를 알려 주세요.\n예: npm run publish:prepare -- "D:\\포트폴리오자료"');
  }
  const result = await publish(source, path.join(REPO, 'site'));
  if (given) await writeFile(configFile, `${JSON.stringify({ source }, null, 2)}\n`);

  console.log(`공개할 항목 ${result.published.length}개`);
  for (const entry of result.published) {
    console.log(`- ${entry.title} (${entry.date || '날짜 없음'}) / 대표 이미지: ${result.covers.get(entry) ?? '없음, 제목만 표시'}`);
  }
  console.log('\n지난번과 달라진 점');
  console.log(result.changes.map((change) => `- ${change.type}: ${change.title}`).join('\n') || '- 없음');
  if (result.blocked.length) {
    console.log('\n확인이 필요해 공개하지 않은 항목');
    for (const item of result.blocked) console.log(`- ${item.folder}: ${item.problems.join(' ')}`);
  }
  if (result.skipped.length) console.log(`\n읽지 못해 건너뛴 항목\n${result.skipped.map((name) => `- ${name}`).join('\n')}`);
  console.log(`\n비공개 항목 폴더 ${result.privateCount}개는 포함하지 않았습니다.`);
  if (result.problems.length) throw new Error(`배포 폴더에 문제가 있습니다.\n${result.problems.join('\n')}`);
  console.log('아직 GitHub에 올리지 않았습니다. npm start로 화면과 이미지를 확인해 주세요.');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
