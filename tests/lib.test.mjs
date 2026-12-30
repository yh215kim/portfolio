import assert from 'node:assert/strict';
import test from 'node:test';
import { buildAchievement, formatSize, isIgnored, parseIntro, sortAchievements } from '../site/lib.js';

const parse = (text) => parseIntro(new TextEncoder().encode(text));
const file = (path, mtime = 0, size = 1) => ({ path, name: path.split('/').at(-1), size, mtime });
const build = (intro, files) => buildAchievement({ name: '폴더', isFolder: true, files, intro: intro === null ? null : parse(intro) });

test('소개.md를 읽는다', () => {
  const intro = parse('제목: 발표: 최종\r\n날짜: 2026-12-30\r\n공개: 예\r\n대표 이미지: 자료\\a.jpg\r\n\r\n설명 1\r\n\r\n설명 2');
  assert.deepEqual(intro, {
    title: '발표: 최종', date: '2026-12-30', isPublic: true, cover: '자료/a.jpg', description: '설명 1\n\n설명 2', problems: [],
  });
});

test('형식이 틀리거나 표시가 없으면 공개하지 않는다', () => {
  for (const text of ['공개: 네', '공개: 예\n공개: 아니요', '공개: 예\n날짜: 2026-02-30', '공개: 예\n설명입니다', '공개: 예\n대표이미지: 없음.jpg']) {
    const item = build(text, [file('a.jpg')]);
    assert.equal(item.isPublic, false, text);
    assert.ok(item.problems.length, text);
  }
  assert.ok(parseIntro(new Uint8Array([0xb0, 0xf8, 0xb0, 0xb3])).problems.length);
  assert.equal(build(null, [file('a.jpg')]).isPublic, false);
  assert.equal(build('제목: 가\n\n공개: 예', []).isPublic, false);
  assert.ok(build(null, [file('소개.md.txt')]).problems.length);
});

test('여러 파일을 업적 하나로 묶고 대표 이미지 순서를 정한다', () => {
  const files = [file('영상.mp4', 5), file('b/2.png', 9), file('10.jpg', 1), file('2.jpg', 2), file('문서.pptx', 3)];
  const item = build('대표이미지: 영상.mp4', files);
  assert.equal(item.files.length, 5);
  assert.equal(item.size, 5);
  assert.deepEqual(item.covers.map((cover) => cover.path), ['영상.mp4', '2.jpg', '10.jpg', 'b/2.png']);
  assert.deepEqual(build(null, files).covers.at(-1).path, '영상.mp4');
  assert.deepEqual(build(null, [file('문서.pptx')]).covers, []);
});

test('파일 하나인 업적은 확장자를 뺀 이름을 쓴다', () => {
  const item = buildAchievement({ name: '자격증.v2.pdf', isFolder: false, files: [file('자격증.v2.pdf', Date.parse('2026-05-05T12:00:00'))] });
  assert.equal(item.title, '자격증.v2');
  assert.equal(item.date, '2026-05-05');
  assert.equal(item.isPublic, false);
});

test('정렬한다', () => {
  const items = [
    { title: '나', date: '2026-01-01', size: 1 }, { title: '가', date: '2026-01-01', size: 3 },
    { title: '다', date: '', size: 2 }, { title: '라', date: '2027-01-01', size: 2 },
  ];
  const order = (key, direction) => sortAchievements(items, key, direction).map((item) => item.title).join('');
  assert.equal(order('date', 'desc'), '라가나다');
  assert.equal(order('date', 'asc'), '가나라다');
  assert.equal(order('title', 'asc'), '가나다라');
  assert.equal(order('title', 'desc'), '라다나가');
  assert.equal(order('size', 'desc'), '가다라나');
  assert.equal(order('size', 'asc'), '나다라가');
});

test('숨김 파일과 크기 표시', () => {
  assert.ok(['.git', '~$문서.docx', 'Thumbs.db', 'desktop.ini'].every(isIgnored));
  assert.ok(!isIgnored('소개.md'));
  assert.equal(formatSize(1536), '1.5KB');
});
