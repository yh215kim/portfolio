import assert from 'node:assert/strict';
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import test, { after, before } from 'node:test';
import sharp from 'sharp';
import { REPO, checkNames, checkSite } from '../tools/check.mjs';
import { assertSeparate, publish } from '../tools/publish.mjs';
import { makeSamples } from './fixtures.mjs';

let samples;
let site;
before(async () => {
  samples = await makeSamples();
  site = path.join(samples.base, 'site');
  await cp(path.join(REPO, 'site'), site, { recursive: true });
  await rm(path.join(site, 'data'), { recursive: true });
  await mkdir(path.join(site, 'data'));
  await writeFile(path.join(site, 'data/achievements.json'), '[]');
});
after(() => rm(samples.base, { recursive: true, force: true }));

const readAll = async () => {
  const entries = await readdir(path.join(site, 'data'), { recursive: true, withFileTypes: true });
  const files = entries.filter((entry) => entry.isFile()).map((entry) => path.join(entry.parentPath, entry.name));
  return { files, text: (await Promise.all(files.map((file) => readFile(file, 'latin1')))).join('') + files.map((file) => path.relative(site, file)).join() };
};

test('공개 업적의 소개만 만들고 비공개 내용은 남기지 않는다', async () => {
  const result = await publish(samples.source, site);
  assert.deepEqual(result.published.map((entry) => entry.title), ['졸업작품 발표', '영상만', '문서만']);
  assert.deepEqual(result.published.map((entry) => Boolean(entry.image)), [true, true, false]);
  assert.deepEqual(result.problems, []);
  assert.deepEqual(result.blocked.map((item) => item.folder), ['SECRET-형식오류']);
  assert.equal(result.privateCount, 1);
  const { files, text } = await readAll();
  assert.equal(files.length, 3);
  assert.ok(!text.includes('SECRET'));
  assert.ok(!text.includes('대표.jpg'));
  for (const file of files.filter((name) => name.endsWith('.jpg'))) {
    const meta = await sharp(await readFile(file)).metadata();
    assert.equal(meta.exif, undefined);
    assert.ok(meta.width <= 1200);
  }
});

test('공개를 취소하면 소개와 이미지를 제거한다', async () => {
  await samples.put('졸업작품/소개.md', '제목: 졸업작품 발표\n공개: 아니요\n');
  const result = await publish(samples.source, site);
  assert.deepEqual(result.changes, [{ type: '제거', title: '졸업작품 발표' }]);
  const { files, text } = await readAll();
  assert.equal(files.length, 2);
  assert.ok(!JSON.parse(await readFile(path.join(site, 'data/achievements.json'), 'utf8')).some((entry) => entry.title === '졸업작품 발표'), text.length);
});

test('저장소와 겹치는 자료 폴더는 거부한다', async () => {
  await assert.rejects(assertSeparate(path.join(REPO, 'site'), REPO), /겹칩니다/);
  await assert.rejects(assertSeparate(path.dirname(REPO), REPO), /겹칩니다/);
  await assert.rejects(assertSeparate(REPO, REPO), /겹칩니다/);
  await assertSeparate(samples.source, REPO);
});

test('배포 폴더와 Git에 섞인 원본을 찾아낸다', async () => {
  await writeFile(path.join(site, '원본.pptx'), 'x');
  await writeFile(path.join(site, 'data/images/원본.jpg'), 'x');
  assert.equal((await checkSite(site)).length, 2);
  assert.equal(checkNames(['site/app.js', 'README.md', 'tools/check.mjs', 'aidlc-docs/inception/기획/prd.md']).length, 0);
  assert.equal(checkNames(['발표.pptx', 'site/data/images/원본.jpg', '업적/소개.md', 'publish.local.json', '비공개자료.md', 'aidlc-docs/자료.md']).length, 6);
});

test('지정한 대표 이미지를 읽을 수 없으면 다른 사진을 대신 공개하지 않는다', async () => {
  await samples.put('영상만/소개.md', '공개: 예\n대표이미지: 깨짐.jpg\n');
  await samples.put('영상만/깨짐.jpg', 'not an image');
  const result = await publish(samples.source, site);
  assert.deepEqual(result.published.map((entry) => entry.title), ['문서만']);
  assert.ok(result.blocked.some((item) => item.folder === '영상만'));
});

test('이전 공개 데이터가 깨져도 새로 만든다', async () => {
  await rm(path.join(site, '원본.pptx'));
  await writeFile(path.join(site, 'data/achievements.json'), '[{');
  const result = await publish(samples.source, site);
  assert.deepEqual(result.changes, [{ type: '추가', title: '문서만' }]);
  assert.deepEqual(result.problems, []);
});
