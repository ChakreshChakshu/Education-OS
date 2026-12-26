const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { FfmpegProcessor } = require('../src');

test('FfmpegProcessor validates input files and probes/extracts real media via ffmpeg', async (t) => {
  const processor = new FfmpegProcessor();
  await assert.rejects(() => processor.probe('/nonexistent/video.mp4'), /does not exist/);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eos-infra-ffmpeg-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const sampleMp4 = path.join(tmpDir, 'sample.mp4');
  await new Promise((resolve, reject) => {
    execFile(
      processor.ffmpegPath,
      ['-y', '-f', 'lavfi', '-i', 'color=c=blue:s=320x240:d=1', '-pix_fmt', 'yuv420p', sampleMp4],
      (err) => (err ? reject(err) : resolve())
    );
  });

  const info = await processor.probe(sampleMp4);
  assert.equal(info.streams[0].width, 320);

  const thumbPath = path.join(tmpDir, 'thumb.jpg');
  const thumbRes = await processor.extractThumbnail(sampleMp4, thumbPath, 0);
  assert.equal(fs.existsSync(thumbRes.thumbnailPath), true);

  const hlsDir = path.join(tmpDir, 'hls');
  const hlsRes = await processor.transcodeToHls(sampleMp4, hlsDir, { segmentDuration: 1 });
  assert.equal(hlsRes.status, 'success');
  assert.equal(fs.existsSync(hlsRes.playlistPath), true);
});
