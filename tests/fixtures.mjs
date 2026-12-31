import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import ffmpeg from 'ffmpeg-static';
import sharp from 'sharp';

export async function makeSamples() {
  const base = await mkdtemp(path.join(os.tmpdir(), 'portfolio-test-'));
  const source = path.join(base, '포트폴리오자료');
  const put = async (name, data) => {
    const file = path.join(source, name);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, data);
    return file;
  };
  const photo = await sharp({ create: { width: 1600, height: 1000, channels: 3, background: '#2f7f6b' } })
    .withExif({ IFD0: { Copyright: 'SECRET-EXIF' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '37/1 30/1 0/1' } })
    .jpeg().toBuffer();
  const videoFile = path.join(base, 'video.mp4');
  execFileSync(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=duration=3:size=640x360:rate=10',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', videoFile]);
  const video = await readFile(videoFile);

  await put('졸업작품/소개.md', '제목: 졸업작품 발표\n날짜: 2026-06-20\n공개: 예\n대표이미지: 자료/대표.jpg\n\n첫 줄\n<b>둘째 줄</b>\n');
  await put('졸업작품/자료/대표.jpg', photo);
  await put('졸업작품/SECRET-발표.pptx', 'SECRET-CONTENT');
  await put('영상만/소개.md', '\uFEFF공개: 예\r\n날짜: 2026-03-01\r\n');
  await put('영상만/결과.mp4', video);
  await put('문서만/소개.md', '날짜: 2025-01-01\n공개: 예\n');
  await put('문서만/보고서.zip', 'SECRET-CONTENT');
  await put('SECRET-비공개/사진.jpg', photo);
  await put('SECRET-형식오류/소개.md', '공개: 예\n날짜: 2026-02-30\n');
  await put('SECRET-형식오류/깨진영상.mp4', 'not a video');
  await put('SECRET-자격증.pdf', '%PDF-1.4');
  await put('.숨김/파일.txt', 'x');
  return { base, source, put };
}
