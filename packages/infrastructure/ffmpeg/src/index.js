const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');

class FfmpegProcessor {
  constructor(options = {}) {
    this.ffmpegPath = options.ffmpegPath || process.env.FFMPEG_PATH || 'ffmpeg';
    this.ffprobePath = options.ffprobePath || process.env.FFPROBE_PATH || 'ffprobe';
    this.timeoutMs = options.timeoutMs || 120_000;
  }

  _exec(binary, args, { signal, timeoutMs } = {}) {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) {
        return reject(signal.reason instanceof Error ? signal.reason : new Error(`${binary} aborted`));
      }
      const child = execFile(
        binary,
        args,
        {
          timeout: timeoutMs || this.timeoutMs,
          signal,
          windowsHide: true,
          maxBuffer: 10 * 1024 * 1024
        },
        (err, stdout, stderr) => {
          if (err) {
            const detail = stderr ? `: ${String(stderr).trim()}` : '';
            return reject(new Error(`${binary} failed (${err.message})${detail}`));
          }
          resolve({ stdout: String(stdout || ''), stderr: String(stderr || '') });
        }
      );
      return child;
    });
  }

  async probe(inputFilePath, options = {}) {
    if (!inputFilePath || !fs.existsSync(inputFilePath)) {
      throw new Error(`Input media file does not exist: ${inputFilePath}`);
    }
    const { stdout } = await this._exec(
      this.ffprobePath,
      ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', inputFilePath],
      options
    );
    return JSON.parse(stdout || '{}');
  }

  async extractThumbnail(inputFilePath, outputPath, timeInSeconds = 1, options = {}) {
    if (!inputFilePath || !fs.existsSync(inputFilePath)) {
      throw new Error(`Input media file does not exist: ${inputFilePath}`);
    }
    if (!outputPath) {
      throw new Error('outputPath is required for extractThumbnail');
    }
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    await this._exec(
      this.ffmpegPath,
      ['-y', '-ss', String(Math.max(0, Number(timeInSeconds) || 0)), '-i', inputFilePath, '-vframes', '1', '-q:v', '2', outputPath],
      options
    );
    if (!fs.existsSync(outputPath)) {
      throw new Error(`Thumbnail was not created at ${outputPath}`);
    }
    return { thumbnailPath: outputPath };
  }

  async transcodeToHls(inputFilePath, outputDir, options = {}) {
    if (!inputFilePath || !fs.existsSync(inputFilePath)) {
      throw new Error(`Input media file does not exist: ${inputFilePath}`);
    }
    if (!outputDir) {
      throw new Error('outputDir is required for transcodeToHls');
    }
    fs.mkdirSync(outputDir, { recursive: true });
    const playlistPath = path.join(outputDir, 'playlist.m3u8');
    const segmentPattern = path.join(outputDir, 'segment_%03d.ts');
    const segmentDuration = Number(options.segmentDuration) || 6;

    await this._exec(
      this.ffmpegPath,
      [
        '-y',
        '-i', inputFilePath,
        '-codec', 'copy',
        '-start_number', '0',
        '-hls_time', String(segmentDuration),
        '-hls_list_size', '0',
        '-hls_segment_filename', segmentPattern,
        '-f', 'hls',
        playlistPath
      ],
      options
    );

    if (!fs.existsSync(playlistPath)) {
      throw new Error(`HLS playlist was not generated at ${playlistPath}`);
    }

    return {
      playlistPath,
      status: 'success'
    };
  }
}

module.exports = { FfmpegProcessor };
