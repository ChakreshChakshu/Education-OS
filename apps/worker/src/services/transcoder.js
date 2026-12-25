const fs = require('fs');
const path = require('path');
const { execFile, spawn } = require('child_process');
const { createLogger } = require('@eos/infra-logger');

class VideoTranscoder {
  constructor(options = {}) {
    this.ffmpegPath = options.ffmpegPath || 'ffmpeg';
    this.ffprobePath = options.ffprobePath || 'ffprobe';
    this.logger = options.logger || createLogger({ service: 'eos-worker', component: 'transcoder' });
  }

  async _removeFileWithRetry(filePath) {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        fs.unlinkSync(filePath);
        return;
      } catch (err) {
        if (err.code === 'ENOENT') return;
        if ((err.code === 'EBUSY' || err.code === 'EPERM') && attempt < 2) {
          await new Promise((r) => setTimeout(r, 100));
          continue;
        }
        throw err;
      }
    }
  }

  _listCompletedSegments(variantDir, playlistPath, includeLast = false) {
    if (!fs.existsSync(variantDir)) return [];
    const entries = fs.readdirSync(variantDir)
      .filter((name) => name.endsWith('.ts'))
      .sort((a, b) => {
        const na = parseInt(a.match(/(\d+)/)?.[1] || '0', 10);
        const nb = parseInt(b.match(/(\d+)/)?.[1] || '0', 10);
        return na - nb;
      });

    if (includeLast) return entries;

    const listed = new Set();
    try {
      if (fs.existsSync(playlistPath)) {
        const lines = fs.readFileSync(playlistPath, 'utf-8').split(/\r?\n/);
        for (const line of lines) {
          const trimmed = line.trim();
          if (trimmed.endsWith('.ts')) listed.add(trimmed);
        }
      }
    } catch {
      // Playlist may be mid-update; fall back to segment ordering below
    }

    return entries.filter((name, idx) => idx < entries.length - 1 || listed.has(name));
  }

  async _encodeSinglePassWithStreaming(args, outputDir, profiles, enqueueFile, signal) {
    if (!enqueueFile) {
      await this._exec(this.ffmpegPath, args, { signal });
      return;
    }

    const queued = new Map(profiles.map((p) => [p.name, new Set()]));
    const scanCompleted = (includeLast = false) => {
      for (const profile of profiles) {
        const variantDir = path.join(outputDir, profile.name);
        const playlistPath = path.join(variantDir, 'index.m3u8');
        const seen = queued.get(profile.name);
        for (const name of this._listCompletedSegments(variantDir, playlistPath, includeLast)) {
          if (seen.has(name)) continue;
          seen.add(name);
          enqueueFile(path.join(variantDir, name), `${profile.name}/${name}`);
        }
      }
    };

    await new Promise((resolve, reject) => {
      if (signal?.aborted) {
        return reject(signal.reason || new Error('Transcoding aborted'));
      }

      const child = spawn(this.ffmpegPath, args, { stdio: ['ignore', 'ignore', 'pipe'] });
      let stderr = '';
      child.stderr.on('data', (chunk) => {
        if (stderr.length < 64 * 1024) stderr += chunk.toString();
      });

      const onAbort = () => {
        try { child.kill('SIGKILL'); } catch { /* process already exited */ }
        clearInterval(timer);
        reject(signal.reason || new Error('Transcoding aborted'));
      };
      signal?.addEventListener('abort', onAbort, { once: true });

      const timer = setInterval(() => scanCompleted(false), 300);
      timer.unref();

      child.on('error', (err) => {
        clearInterval(timer);
        signal?.removeEventListener('abort', onAbort);
        reject(new Error(`Command ${this.ffmpegPath} failed: ${err.message}\nStderr: ${stderr}`));
      });

      child.on('close', (code) => {
        clearInterval(timer);
        signal?.removeEventListener('abort', onAbort);
        if (signal?.aborted) return;
        if (code !== 0) {
          return reject(new Error(`Command ${this.ffmpegPath} failed with exit code ${code}\nStderr: ${stderr}`));
        }
        resolve();
      });
    });

    // Flush any remaining segments and the finalized variant playlists
    scanCompleted(true);
    for (const profile of profiles) {
      const playlistPath = path.join(outputDir, profile.name, 'index.m3u8');
      if (fs.existsSync(playlistPath)) {
        enqueueFile(playlistPath, `${profile.name}/index.m3u8`);
      }
    }
  }

  /**
   * Helper to execute a command wrapped in a Promise
   */
  _exec(cmd, args, { signal, timeoutMs = 300_000 } = {}) {
    return new Promise((resolve, reject) => {
      execFile(cmd, args, { maxBuffer: 10 * 1024 * 1024, signal, timeout: timeoutMs }, (err, stdout, stderr) => {
        if (err) {
          return reject(new Error(`Command ${cmd} failed: ${err.message}\nStderr: ${stderr}`));
        }
        resolve({ stdout, stderr });
      });
    });
  }

  /**
   * Generates a short synthetic MP4 video (useful for automated testing / fallback)
   */
  async createSyntheticVideo(outputPath, durationSeconds = 3) {
    const dir = path.dirname(outputPath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

    const args = [
      '-y',
      '-f', 'lavfi',
      '-i', `testsrc=duration=${durationSeconds}:size=1280x720:rate=30`,
      '-f', 'lavfi',
      '-i', `sine=frequency=1000:duration=${durationSeconds}`,
      '-c:v', 'libx264',
      '-pix_fmt', 'yuv420p',
      '-c:a', 'aac',
      '-b:a', '128k',
      outputPath
    ];

    await this._exec(this.ffmpegPath, args);
    return outputPath;
  }

  /**
   * Extract video duration and dimensions
   */
  async probe(inputPath, { signal, timeoutMs = 30_000 } = {}) {
    try {
      const args = [
        '-v', 'error',
        '-show_entries', 'format=duration:stream=width,height,codec_name,codec_type',
        '-of', 'json',
        inputPath
      ];
      const { stdout } = await this._exec(this.ffprobePath, args, { signal, timeoutMs });
      const data = JSON.parse(stdout);
      const streams = data.streams || [];
      const videoStream = streams.find(s => s.width && s.height) || {};
      const hasAudio = streams.some(s => s.codec_type === 'audio');
      return {
        duration: parseFloat(data.format?.duration || 0),
        width: parseInt(videoStream.width || 1280, 10),
        height: parseInt(videoStream.height || 720),
        codec: videoStream.codec_name || 'h264',
        hasAudio
      };
    } catch (err) {
      if (signal?.aborted) throw err;
      // Fallback if ffprobe isn't present: default to 720p 16:9
      return { duration: 0, width: 1280, height: 720, codec: 'h264', hasAudio: true };
    }
  }

  /**
   * Transcode input MP4 into multi-bitrate HLS (480p, 720p + master.m3u8 + poster.jpg)
   */
  async transcodeHLS(inputPath, outputDir, options = {}) {
    if (!fs.existsSync(inputPath)) {
      throw new Error(`Input video file not found at: ${inputPath}`);
    }

    if (!fs.existsSync(outputDir)) {
      fs.mkdirSync(outputDir, { recursive: true });
    }

    const allProfiles = [
      { name: '480p', width: 854, height: 480, videoBitrate: '1400k', audioBitrate: '128k', bandwidth: 1528000 },
      { name: '720p', width: 1280, height: 720, videoBitrate: '2500k', audioBitrate: '128k', bandwidth: 2628000 }
    ];

    const ffmpegController = new AbortController();
    const ffmpegTimeoutMs = options.ffmpegTimeoutMs || 30 * 60 * 1000;
    const onExternalAbort = () => ffmpegController.abort(options.signal.reason || new Error('Transcode aborted'));
    options.signal?.addEventListener('abort', onExternalAbort, { once: true });
    const ffmpegTimer = setTimeout(() => {
      ffmpegController.abort(new Error(`FFmpeg timed out after ${ffmpegTimeoutMs}ms`));
    }, ffmpegTimeoutMs);
    ffmpegTimer.unref?.();

    const info = await this.probe(inputPath, { signal: ffmpegController.signal });
    let profiles = allProfiles;
    if (options.skipUpscale) {
      const sourceLongEdge = Math.max(info.width, info.height);
      const sourceShortEdge = Math.min(info.width, info.height);
      const fitted = allProfiles.filter(
        (p) => p.width <= sourceLongEdge && p.height <= sourceShortEdge
      );
      profiles = fitted.length > 0 ? fitted : [allProfiles[0]];
    }

    const segmentDuration = options.segmentDuration || 10;
    const onFileReady = typeof options.onFileReady === 'function' ? options.onFileReady : null;
    const deleteUploadedFiles = options.deleteUploadedFiles === true;
    const uploadConcurrency = Math.max(1, options.uploadConcurrency || 8);
    const generatedVariants = [...profiles];

    let enqueueFile = null;
    let flushUploads = async () => {};
    if (onFileReady) {
      const pendingTasks = [];
      let inFlight = 0;
      const waiting = [];
      let firstError = null;

      const runTask = async (fullPath, relativePath) => {
        if (firstError) return;
        if (inFlight >= uploadConcurrency) {
          await new Promise((resolve) => waiting.push(resolve));
        }
        if (firstError) return;
        inFlight++;
        try {
          await onFileReady(fullPath, relativePath);
          if (deleteUploadedFiles) {
            await this._removeFileWithRetry(fullPath);
          }
        } catch (err) {
          if (!firstError) {
            firstError = err;
            ffmpegController.abort(err);
          }
        } finally {
          inFlight--;
          const next = waiting.shift();
          if (next) next();
        }
      };

      enqueueFile = (fullPath, relativePath) => {
        pendingTasks.push(runTask(fullPath, relativePath));
      };

      flushUploads = async () => {
        await Promise.all(pendingTasks);
        pendingTasks.length = 0;
        if (firstError) throw firstError;
      };
    }

    try {

    // 1. Transcode all selected resolution profiles in a single decode pass (streaming segments as they complete)
    for (const profile of profiles) {
      const variantDir = path.join(outputDir, profile.name);
      if (!fs.existsSync(variantDir)) fs.mkdirSync(variantDir, { recursive: true });
    }

    const args = ['-y', '-i', inputPath];
    if (profiles.length === 1) {
      const p = profiles[0];
      args.push(
        '-vf', `scale=w=${p.width}:h=${p.height}:force_original_aspect_ratio=decrease,pad=${p.width}:${p.height}:(ow-iw)/2:(oh-ih)/2`,
        '-map', '0:v:0'
      );
    } else {
      const splitLabels = profiles.map((_, i) => `[vin${i}]`).join('');
      const scaleChains = profiles
        .map(
          (p, i) =>
            `[vin${i}]scale=w=${p.width}:h=${p.height}:force_original_aspect_ratio=decrease,pad=${p.width}:${p.height}:(ow-iw)/2:(oh-ih)/2[vout${i}]`
        )
        .join(';');
      args.push('-filter_complex', `[0:v:0]split=${profiles.length}${splitLabels};${scaleChains}`);
    }

    const varStreamEntries = [];
    for (let i = 0; i < profiles.length; i++) {
      const p = profiles[i];
      if (profiles.length > 1) {
        args.push('-map', `[vout${i}]`);
      }
      args.push(
        `-c:v:${i}`, 'libx264',
        `-preset:v:${i}`, 'veryfast',
        `-b:v:${i}`, p.videoBitrate,
        `-maxrate:v:${i}`, p.videoBitrate,
        `-bufsize:v:${i}`, `${parseInt(p.videoBitrate, 10) * 2}k`
      );
      if (info.hasAudio) {
        args.push(
          '-map', '0:a:0',
          `-c:a:${i}`, 'aac',
          `-b:a:${i}`, p.audioBitrate,
          `-ar:a:${i}`, '44100'
        );
        varStreamEntries.push(`v:${i},a:${i},name:${p.name}`);
      } else {
        varStreamEntries.push(`v:${i},name:${p.name}`);
      }
    }

    const segmentPattern = path.join(outputDir, '%v', 'seg-%03d.ts');
    const playlistPattern = path.join(outputDir, '%v', 'index.m3u8');
    args.push(
      '-f', 'hls',
      '-hls_time', String(segmentDuration),
      '-hls_playlist_type', 'vod',
      '-hls_segment_filename', segmentPattern,
      '-var_stream_map', varStreamEntries.join(' '),
      playlistPattern
    );

    this.logger.info({ variants: profiles.map((p) => `${p.name} (${p.width}x${p.height})`) }, 'Single-pass encoding HLS variants');
    await this._encodeSinglePassWithStreaming(args, outputDir, profiles, enqueueFile, ffmpegController.signal);
    await flushUploads();

    // 2. Generate master.m3u8 playlist
    const masterPlaylistPath = path.join(outputDir, 'master.m3u8');
    let masterContent = '#EXTM3U\n#EXT-X-VERSION:3\n';

    for (const v of generatedVariants) {
      masterContent += `#EXT-X-STREAM-INF:BANDWIDTH=${v.bandwidth},RESOLUTION=${v.width}x${v.height}\n`;
      masterContent += `${v.name}/index.m3u8\n`;
    }

    fs.writeFileSync(masterPlaylistPath, masterContent, 'utf-8');
    this.logger.info({ masterPlaylistPath }, 'Master playlist written');
    if (enqueueFile) {
      enqueueFile(masterPlaylistPath, 'master.m3u8');
    }

    // 3. Extract poster thumbnail at 1s mark
    const posterPath = path.join(outputDir, 'poster.jpg');
    const thumbArgs = [
      '-y',
      '-ss', '00:00:01',
      '-i', inputPath,
      '-vframes', '1',
      '-q:v', '2',
      posterPath
    ];

    try {
      await this._exec(this.ffmpegPath, thumbArgs, { signal: ffmpegController.signal, timeoutMs: 30_000 });
      this.logger.info({ posterPath }, 'Poster thumbnail saved');
    } catch (thumbErr) {
      if (ffmpegController.signal.aborted) throw thumbErr;
      this.logger.warn({ err: thumbErr.message }, 'Poster generation failed at 1s mark; falling back to frame 0');
      // Fallback: frame 0
      const fallbackArgs = ['-y', '-i', inputPath, '-vframes', '1', '-q:v', '2', posterPath];
      await this._exec(this.ffmpegPath, fallbackArgs, { signal: ffmpegController.signal, timeoutMs: 30_000 }).catch(() => {});
    }

    if (enqueueFile && fs.existsSync(posterPath)) {
      enqueueFile(posterPath, 'poster.jpg');
    }
    await flushUploads();

    return {
      masterPlaylistPath,
      posterPath,
      variants: generatedVariants.map(v => ({
        resolution: v.name,
        width: v.width,
        height: v.height,
        bandwidth: v.bandwidth,
        playlistPath: path.join(outputDir, v.name, 'index.m3u8')
      }))
    };
    } finally {
      clearTimeout(ffmpegTimer);
      options.signal?.removeEventListener('abort', onExternalAbort);
    }
  }
}

module.exports = { VideoTranscoder };
