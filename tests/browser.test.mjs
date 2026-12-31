// 설치된 Chrome에서 화면을 시험한다. 폴더 선택 창은 자동으로 조작할 수 없어 브라우저 내부 저장소의 폴더로 대신한다.
import assert from 'node:assert/strict';
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import test, { after, before } from 'node:test';
import { chromium } from 'playwright-core';
import { REPO } from '../tools/check.mjs';
import { publish } from '../tools/publish.mjs';
import { serve } from '../tools/serve.mjs';
import { makeSamples } from './fixtures.mjs';

let samples, server, browser, page, url;
const errors = [];
const shot = async (name) => {
  if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `${name}.png`) });
};
const titles = () => page.locator('.card-title').allTextContents();
const card = (title) => page.locator('.card').filter({ has: page.getByText(title, { exact: true }) });

before(async () => {
  samples = await makeSamples();
  const site = path.join(samples.base, 'site');
  await cp(path.join(REPO, 'site'), site, { recursive: true });
  await rm(path.join(site, 'data'), { recursive: true });
  await mkdir(path.join(site, 'data'));
  await writeFile(path.join(site, 'data/achievements.json'), '[]');
  await publish(samples.source, site);
  server = await serve(site, 0);
  url = `http://localhost:${server.address().port}/`;
  browser = await chromium.launch({ channel: 'chrome' });
  page = await browser.newPage({ viewport: { width: 1200, height: 860 } });
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  await page.addInitScript(() => {
    window.pickerCalls = [];
    window.showDirectoryPicker = async (options) => {
      window.pickerCalls.push(options);
      if (window.pickerError) throw new DOMException('시험', window.pickerError);
      return (await navigator.storage.getDirectory()).getDirectoryHandle('포트폴리오자료', { create: true });
    };
  });
});
after(async () => {
  await browser?.close();
  server?.close();
  await rm(samples.base, { recursive: true, force: true });
});

async function copyToBrowser(name) {
  const data = (await readFile(path.join(samples.source, name))).toString('base64');
  await page.evaluate(async ([parts, text]) => {
    let folder = await (await navigator.storage.getDirectory()).getDirectoryHandle('포트폴리오자료', { create: true });
    for (const part of parts.slice(0, -1)) folder = await folder.getDirectoryHandle(part, { create: true });
    const file = await folder.getFileHandle(parts.at(-1), { create: true });
    const writer = await file.createWritable();
    await writer.write(Uint8Array.from(atob(text), (c) => c.charCodeAt(0)));
    await writer.close();
  }, [name.split(/[\\/]/), data]);
}

test('방문자는 공개 항목의 소개만 본다', async () => {
  await page.goto(url);
  await page.waitForSelector('.card');
  assert.deepEqual(await titles(), ['졸업작품 발표', '영상만', '문서만']);
  assert.equal(await page.locator('.card img').count(), 2);
  assert.equal(await page.locator('#sort-key option:not([hidden])').count(), 2);
  await shot('public');
  await card('졸업작품 발표').click();
  assert.equal(await page.locator('.description').textContent(), '첫 줄\n<b>둘째 줄</b>');
  assert.ok((await page.locator('#detail').textContent()).includes('원본 비공개'));
  assert.equal(await page.locator('.files').count(), 0);
  await shot('public-detail');
  await page.keyboard.press('Escape');
  await page.selectOption('#sort-key', 'title');
  assert.deepEqual(await titles(), ['문서만', '영상만', '졸업작품 발표']);
});

test('휴대폰 크기에서 옆으로 넘치지 않는다', async () => {
  await page.setViewportSize({ width: 360, height: 740 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await shot('mobile');
  await card('영상만').click();
  await page.click('#close');
  await page.setViewportSize({ width: 1200, height: 860 });
});

test('폴더를 연결하면 모든 항목과 대표 이미지를 본다', async () => {
  for (const entry of await readdir(samples.source, { recursive: true, withFileTypes: true })) {
    if (entry.isFile()) await copyToBrowser(path.relative(samples.source, path.join(entry.parentPath, entry.name)));
  }
  await page.click('#connect');
  await page.waitForSelector('#rescan:not([hidden])');
  assert.deepEqual(await page.evaluate(() => window.pickerCalls.map((call) => call.mode)), ['read']);
  assert.equal(await page.locator('.card').count(), 6);
  await page.waitForFunction(() => document.querySelectorAll('.card img').length === 3);
  assert.equal(await card('영상만').locator('img').count(), 1);
  assert.equal(await card('문서만').locator('img').count(), 0);
  assert.equal(await card('SECRET-형식오류').locator('img').count(), 0);
  assert.ok((await card('SECRET-형식오류').textContent()).includes('소개.md 확인 필요'));
  assert.ok((await card('졸업작품 발표').textContent()).includes('파일 2개'));
  await shot('local');
  await page.selectOption('#sort-key', 'size');
  const largest = (await titles())[0];
  await page.click('#sort-direction');
  assert.equal((await titles()).at(-1), largest);
});

test('파일을 보고 내려받는다', async () => {
  await card('영상만').click();
  await page.getByRole('button', { name: '결과.mp4 보기' }).click();
  await page.waitForFunction(() => document.querySelector('.preview video')?.readyState >= 2);
  const waiting = page.waitForEvent('download');
  await page.getByRole('button', { name: '결과.mp4 내려받기' }).click();
  assert.equal((await waiting).suggestedFilename(), '결과.mp4');
  await shot('local-detail');
  await page.click('#close');
  await card('SECRET-형식오류').click();
  await page.getByRole('button', { name: '깨진영상.mp4 보기' }).click();
  await page.getByText('이 브라우저에서 보여 줄 수 없는 파일입니다').waitFor();
  await page.click('#close');
});

test('추가한 자료는 다시 읽기를 누르면 나타난다', async () => {
  await samples.put('새 항목/메모.txt', '새 자료');
  await copyToBrowser('새 항목/메모.txt');
  await page.click('#rescan');
  await card('새 항목').waitFor();
  assert.equal(await page.locator('.card').count(), 7);
});

test('다시 방문하면 기억한 폴더를 읽는다', async () => {
  await page.reload();
  await page.waitForSelector('#rescan:not([hidden])');
  assert.equal(await page.evaluate(() => window.pickerCalls.length), 0);
});

test('취소, 권한 거부, 사라진 폴더, 미지원 브라우저를 안내한다', async () => {
  const notice = (text) => page.locator('#notice').filter({ hasText: text }).waitFor();
  await page.evaluate(() => { window.pickerError = 'AbortError'; });
  await page.click('#connect');
  await notice('폴더를 고르지 않았습니다');
  await page.evaluate(() => { window.pickerError = 'NotAllowedError'; });
  await page.click('#connect');
  await notice('접근을 허용해 주세요');
  await page.evaluate(async () => (await navigator.storage.getDirectory()).removeEntry('포트폴리오자료', { recursive: true }));
  await page.click('#rescan');
  await notice('폴더를 다시 골라 주세요');
  assert.deepEqual(errors, []);
  await page.click('#leave');
  await page.waitForFunction(() => document.querySelectorAll('.card').length === 3);
  // 사라진 폴더를 다시 열지 않고 새 폴더를 고르게 한다.
  await page.evaluate(() => { window.pickerError = null; window.pickerCalls = []; });
  await page.click('#connect');
  await page.waitForSelector('#rescan:not([hidden])');
  assert.equal(await page.evaluate(() => window.pickerCalls.length), 1);

  // 폴더를 읽는 동안 공개 화면으로 돌아가면 늦게 끝난 읽기가 화면을 덮지 않는다.
  await page.evaluate(() => {
    const values = FileSystemDirectoryHandle.prototype.values;
    FileSystemDirectoryHandle.prototype.values = async function* () {
      await new Promise((resolve) => { window.releaseScan = resolve; });
      yield* values.call(this);
    };
  });
  await page.click('#rescan');
  await notice('폴더를 읽는 중입니다');
  await page.click('#leave');
  await page.waitForFunction(() => document.querySelectorAll('.card').length === 3);
  await page.evaluate(() => window.releaseScan());
  await page.waitForTimeout(200);
  assert.equal(await page.locator('.card').count(), 3);
  assert.ok(await page.locator('#rescan').isHidden());
  assert.ok(await page.locator('#connect').isEnabled());

  await page.evaluate(() => { delete window.showDirectoryPicker; delete Window.prototype.showDirectoryPicker; });
  await page.click('#connect');
  await notice('PC의 Chrome이나 Edge에서');
});
