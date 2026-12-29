"use client";

import React, { useRef, useState, useEffect, useEffectEvent, useCallback, forwardRef, useImperativeHandle } from "react";
import Hls from "hls.js";
import { ApiClient } from "@/lib/api";
import {
  Play,
  Pause,
  SpeakerHigh,
  SpeakerSlash,
  CornersOut,
  CornersIn,
  Gear,
  Check,
  ArrowCounterClockwise,
  ArrowClockwise,
  Lightning,
  Clock,
  X
} from "@phosphor-icons/react";

const HlsVideoPlayer = forwardRef(function HlsVideoPlayer(
  {
    src,
    fallbackUrl,
    poster,
    title = "Video Lesson",
    chapters = [],
    initialTime = 0,
    onTimeUpdate,
    onEnded,
    autoPlay = false,
    className = ""
  },
  ref
) {
  const videoRef = useRef(null);
  const containerRef = useRef(null);
  const hlsRef = useRef(null);
  const controlsTimeoutRef = useRef(null);
  const burstTimeoutRef = useRef(null);
  const resumeToastTimeoutRef = useRef(null);
  const initialSeekDoneRef = useRef(false);
  const performInitialSeekRef = useRef(null);

  useImperativeHandle(ref, () => ({
    seekTo(time) {
      if (videoRef.current) {
        videoRef.current.currentTime = time;
        videoRef.current.play().catch(() => {});
      }
    },
    getCurrentTime() {
      return videoRef.current ? videoRef.current.currentTime : 0;
    },
    getDuration() {
      return videoRef.current ? videoRef.current.duration : 0;
    }
  }));

  // Playback state
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [showControls, setShowControls] = useState(true);
  const [isBuffering, setIsBuffering] = useState(false);
  const [centerBurst, setCenterBurst] = useState(null); // 'play' | 'pause' | null
  const [resumeToast, setResumeToast] = useState(null); // { time: number } | null

  // HLS Quality state
  const [qualities, setQualities] = useState([]); // [{ index: -1, name: 'Auto' }, ...]
  const [currentQuality, setCurrentQuality] = useState(-1); // -1 is auto
  const [activeBitrateName, setActiveBitrateName] = useState(null); // e.g. '720p', '1080p'
  const [showSettingsMenu, setShowSettingsMenu] = useState(false);
  const [settingsTab, setSettingsTab] = useState("main"); // 'main' | 'quality' | 'speed'
  const [errorMessage, setErrorMessage] = useState(null);
  const [retryNonce, setRetryNonce] = useState(0);

  // Format time MM:SS or HH:MM:SS
  const formatTime = (seconds) => {
    if (isNaN(seconds) || seconds === null) return "00:00";
    const s = Math.floor(seconds);
    const hrs = Math.floor(s / 3600);
    const mins = Math.floor((s % 3600) / 60);
    const secs = s % 60;
    if (hrs > 0) {
      return `${hrs}:${mins < 10 ? "0" : ""}${mins}:${secs < 10 ? "0" : ""}${secs}`;
    }
    return `${mins < 10 ? "0" : ""}${mins}:${secs < 10 ? "0" : ""}${secs}`;
  };

  // Restore saved playback speed on mount
  useEffect(() => {
    if (typeof window !== "undefined") {
      const savedSpeed = parseFloat(localStorage.getItem("eos_player_speed") || "1");
      if (!isNaN(savedSpeed) && savedSpeed > 0 && videoRef.current) {
        videoRef.current.playbackRate = savedSpeed;
        setPlaybackRate(savedSpeed);
      }
    }
  }, []);

  // Handle initial timestamp seek & resume notification
  const performInitialSeek = useCallback((vidDuration) => {
    if (initialSeekDoneRef.current) return;
    if (initialTime && initialTime > 5 && vidDuration > 10 && initialTime < vidDuration - 5) {
      if (videoRef.current) {
        videoRef.current.currentTime = initialTime;
        setCurrentTime(initialTime);
        setResumeToast({ time: initialTime });
        if (resumeToastTimeoutRef.current) clearTimeout(resumeToastTimeoutRef.current);
        resumeToastTimeoutRef.current = setTimeout(() => setResumeToast(null), 6000);
      }
    }
    initialSeekDoneRef.current = true;
  }, [initialTime]);
  useEffect(() => {
    performInitialSeekRef.current = performInitialSeek;
  }, [performInitialSeek]);

  useEffect(() => {
    return () => {
      if (controlsTimeoutRef.current) clearTimeout(controlsTimeoutRef.current);
      if (burstTimeoutRef.current) clearTimeout(burstTimeoutRef.current);
      if (resumeToastTimeoutRef.current) clearTimeout(resumeToastTimeoutRef.current);
    };
  }, []);

  useEffect(() => {
    const syncFullscreen = () => {
      setIsFullscreen(Boolean(document.fullscreenElement && document.fullscreenElement === containerRef.current));
    };
    document.addEventListener("fullscreenchange", syncFullscreen);
    return () => document.removeEventListener("fullscreenchange", syncFullscreen);
  }, []);

  // Initialize HLS.js or native playback
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !src) return;

    const effectiveSrc = src;
    const isManagedMedia = src.startsWith("/uploads/");
    let disposed = false;
    let triedRefresh = false;
    let resumeAt = null;
    const refreshMediaSession = async () => {
      if (!isManagedMedia || triedRefresh) return false;
      triedRefresh = true;
      return await ApiClient._tryRefreshAccessToken() && !disposed;
    };
    const handleLoadedMetadata = () => {
      setIsBuffering(false);
      if (resumeAt !== null) {
        video.currentTime = resumeAt;
        resumeAt = null;
        triedRefresh = false;
      } else {
        performInitialSeekRef.current?.(video.duration);
      }
      if (autoPlay) video.play().catch(() => {});
    };
    const handleNativeError = async () => {
      const position = video.currentTime;
      if (await refreshMediaSession()) {
        resumeAt = position;
        video.load();
        return;
      }
      if (!disposed) {
        setIsBuffering(false);
        setErrorMessage("Could not play this video stream. Please check your connection and try again.");
      }
    };

    // Reset states
    setCurrentTime(0);
    setErrorMessage(null);
    setIsBuffering(true);
    initialSeekDoneRef.current = false;

    const isHlsSource = effectiveSrc.includes(".m3u8") || effectiveSrc.includes("/hls/");

    if (isHlsSource && Hls.isSupported()) {
      if (hlsRef.current) {
        hlsRef.current.destroy();
      }

      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
        backBufferLength: 90
      });
      hlsRef.current = hls;

      hls.loadSource(effectiveSrc);
      hls.attachMedia(video);

      hls.on(Hls.Events.MANIFEST_PARSED, (event, data) => {
        setIsBuffering(false);
        const levels = data.levels.map((lvl, idx) => ({
          index: idx,
          name: `${lvl.height}p`,
          bitrate: lvl.bitrate
        }));
        // Deduplicate qualities if needed and sort descending
        const uniqueQualities = [
          { index: -1, name: "Auto" },
          ...levels.reverse()
        ];
        setQualities(uniqueQualities);

        // Pick first level name for auto display
        if (data.levels && data.levels.length > 0) {
          const firstLvl = data.levels[data.firstLevel || 0] || data.levels[0];
          if (firstLvl) setActiveBitrateName(`${firstLvl.height}p`);
        }

        if (video.duration) {
          performInitialSeekRef.current?.(video.duration);
        }

        if (autoPlay) {
          video.play().catch(() => {});
        }
      });

      hls.on(Hls.Events.LEVEL_SWITCHED, (event, data) => {
        const levelObj = hls.levels?.[data.level];
        if (levelObj) {
          setActiveBitrateName(`${levelObj.height}p`);
        }
      });

      hls.on(Hls.Events.FRAG_LOADED, () => {
        triedRefresh = false;
      });
      let mediaRecoveries = 0;
      hls.on(Hls.Events.ERROR, async (event, data) => {
        if (data.fatal) {
          switch (data.type) {
            case Hls.ErrorTypes.NETWORK_ERROR:
              if (isManagedMedia && [401, 404].includes(data.response?.code)) {
                if (await refreshMediaSession()) {
                  if (data.details === Hls.ErrorDetails.MANIFEST_LOAD_ERROR) {
                    hls.loadSource(effectiveSrc);
                  } else {
                    hls.startLoad(video.currentTime);
                  }
                } else if (!disposed) {
                  setIsBuffering(false);
                  setErrorMessage("Video access expired or unavailable. Refresh or retry playback.");
                }
                return;
              }
              if (fallbackUrl && hls.url !== fallbackUrl) {
                hls.loadSource(fallbackUrl);
                return;
              }
              setIsBuffering(false);
              setErrorMessage("Network error while loading video stream.");
              hls.startLoad();
              break;
            case Hls.ErrorTypes.MEDIA_ERROR:
              if (mediaRecoveries < 2) {
                mediaRecoveries += 1;
                hls.recoverMediaError();
              } else {
                hls.destroy();
                hlsRef.current = null;
                setIsBuffering(false);
                setErrorMessage("This video stream could not be decoded.");
              }
              break;
            default:
              hls.destroy();
              hlsRef.current = null;
              setIsBuffering(false);
              setErrorMessage("Playback interrupted by an unrecoverable stream error.");
              break;
          }
        }
      });
    } else {
      video.addEventListener("loadedmetadata", handleLoadedMetadata);
      video.addEventListener("error", handleNativeError);
      video.src = effectiveSrc;
    }

    return () => {
      disposed = true;
      video.removeEventListener("loadedmetadata", handleLoadedMetadata);
      video.removeEventListener("error", handleNativeError);
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
  }, [src, fallbackUrl, autoPlay, retryNonce]);

  // Video event listeners
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const handlePlay = () => setIsPlaying(true);
    const handlePause = () => setIsPlaying(false);
    const handleTimeUpdate = () => {
      setCurrentTime(video.currentTime);
      if (onTimeUpdate) onTimeUpdate(video.currentTime);
    };
    const handleDurationChange = () => setDuration(video.duration);
    const handleWaiting = () => setIsBuffering(true);
    const handleVolume = () => setIsMuted(video.muted || video.volume === 0);
    const handlePlaying = () => setIsBuffering(false);
    const handleEnded = () => {
      setIsPlaying(false);
      if (onEnded) onEnded();
    };

    video.addEventListener("play", handlePlay);
    video.addEventListener("pause", handlePause);
    video.addEventListener("timeupdate", handleTimeUpdate);
    video.addEventListener("durationchange", handleDurationChange);
    video.addEventListener("waiting", handleWaiting);
    video.addEventListener("playing", handlePlaying);
    video.addEventListener("ended", handleEnded);
    video.addEventListener("volumechange", handleVolume);

    return () => {
      video.removeEventListener("play", handlePlay);
      video.removeEventListener("pause", handlePause);
      video.removeEventListener("timeupdate", handleTimeUpdate);
      video.removeEventListener("durationchange", handleDurationChange);
      video.removeEventListener("waiting", handleWaiting);
      video.removeEventListener("playing", handlePlaying);
      video.removeEventListener("ended", handleEnded);
      video.removeEventListener("volumechange", handleVolume);
    };
  }, [onTimeUpdate, onEnded]);

  // Handle Play/Pause toggle with visual burst
  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;

    if (video.paused || video.ended) {
      video.play().catch(() => {});
      setCenterBurst("play");
    } else {
      video.pause();
      setCenterBurst("pause");
    }
    if (burstTimeoutRef.current) clearTimeout(burstTimeoutRef.current);
    burstTimeoutRef.current = setTimeout(() => setCenterBurst(null), 500);
  }, []);

  // Keyboard Shortcuts
  const handleKeyDown = useEffectEvent((e) => {
      // Ignore if user is typing in an input or textarea
      if (!containerRef.current?.contains(document.activeElement) ||
          document.activeElement?.matches("input, textarea, button, [contenteditable]")) return;

      if (e.code === "Space" || e.key === "k") {
        e.preventDefault();
        togglePlay();
      } else if (e.key === "f") {
        e.preventDefault();
        toggleFullscreen();
      } else if (e.key === "m") {
        e.preventDefault();
        toggleMute();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        seekRelative(-5);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        seekRelative(5);
      }
  });

  useEffect(() => {
    const listener = (event) => handleKeyDown(event);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);

  // Controls auto-hide on inactivity
  const handleMouseMove = () => {
    setShowControls(true);
    if (controlsTimeoutRef.current) clearTimeout(controlsTimeoutRef.current);
    if (isPlaying) {
      controlsTimeoutRef.current = setTimeout(() => {
        setShowControls(false);
        setShowSettingsMenu(false);
      }, 3000);
    }
  };

  const seekRelative = (delta) => {
    const video = videoRef.current;
    if (!video) return;
    video.currentTime = Math.min(Math.max(0, video.currentTime + delta), duration || video.duration);
  };

  const handleSeek = (e) => {
    const video = videoRef.current;
    if (!video || !duration) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const newRatio = Math.max(0, Math.min(1, clickX / rect.width));
    video.currentTime = newRatio * duration;
    setCurrentTime(video.currentTime);
  };

  const toggleMute = () => {
    const video = videoRef.current;
    if (!video) return;
    if (video.volume === 0) {
      video.volume = volume || 0.5;
      setVolume(video.volume);
      video.muted = false;
    } else {
      video.muted = !video.muted;
    }
  };

  const handleVolumeChange = (e) => {
    const video = videoRef.current;
    if (!video) return;
    const val = parseFloat(e.target.value);
    setVolume(val);
    video.volume = val;
    if (val > 0) video.muted = false;
  };

  const toggleFullscreen = () => {
    const container = containerRef.current;
    const video = videoRef.current;
    if (!container) return;

    if (!document.fullscreenElement) {
      if (typeof container.requestFullscreen === "function") {
        container.requestFullscreen().then(() => setIsFullscreen(true)).catch(() => {
          video?.webkitEnterFullscreen?.();
        });
      } else {
        video?.webkitEnterFullscreen?.();
      }
    } else if (typeof document.exitFullscreen === "function") {
      document.exitFullscreen().then(() => setIsFullscreen(false)).catch(() => {});
    }
  };

  const handleQualityChange = (qIndex) => {
    setCurrentQuality(qIndex);
    if (hlsRef.current) {
      hlsRef.current.currentLevel = qIndex;
    }
    setShowSettingsMenu(false);
    setSettingsTab("main");
  };

  const handleSpeedChange = (rate) => {
    const video = videoRef.current;
    if (!video) return;
    video.playbackRate = rate;
    setPlaybackRate(rate);
    if (typeof window !== "undefined") {
      localStorage.setItem("eos_player_speed", String(rate));
    }
    setShowSettingsMenu(false);
    setSettingsTab("main");
  };

  // External seek helper for parent components (e.g. clicking chapter)
  const seekTo = useCallback((seconds) => {
    const video = videoRef.current;
    if (!video) return;
    video.currentTime = seconds;
    if (video.paused || video.ended) {
      video.play().catch(() => {});
    }
  }, []);

  // Expose seekTo on container DOM element for parent usage
  useEffect(() => {
    const container = containerRef.current;
    if (container) {
      container.seekTo = seekTo;
    }
  }, [seekTo]);

  const progressPercent = duration > 0 ? (currentTime / duration) * 100 : 0;

  return (
    <div
      ref={containerRef}
      tabIndex={0}
      onMouseMove={handleMouseMove}
      onMouseLeave={() => {
        if (isPlaying) setShowControls(false);
        setShowSettingsMenu(false);
      }}
      className={`group relative aspect-video w-full rounded-2xl overflow-hidden bg-[#0A0E14] select-none border border-white/10 shadow-2xl ${className}`}
    >
      {/* Video Element */}
      <video
        ref={videoRef}
        poster={poster}
        playsInline
        onClick={togglePlay}
        className="w-full h-full object-contain cursor-pointer"
      />

      {/* Center Play/Pause Burst Micro-interaction */}
      {centerBurst && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-20">
          <div className="h-20 w-20 rounded-full bg-[#0A0E14]/80 border border-white/20 flex items-center justify-center text-white backdrop-blur-md animate-ping duration-300">
            {centerBurst === "play" ? (
              <Play size={36} weight="fill" className="text-[#FF7328] ml-1" />
            ) : (
              <Pause size={36} weight="fill" className="text-[#FF7328]" />
            )}
          </div>
        </div>
      )}

      {/* Resume Playback Toast */}
      {resumeToast && (
        <div className="absolute top-16 left-4 z-40 flex items-center gap-3 px-3.5 py-2 rounded-xl bg-[#0A0E14]/90 backdrop-blur-md border border-white/20 text-white text-xs shadow-2xl animate-in fade-in slide-in-from-top-2 duration-200">
          <div className="flex items-center gap-1.5 text-emerald-400 font-bold">
            <Clock size={15} weight="bold" />
            <span>Resumed from {formatTime(resumeToast.time)}</span>
          </div>
          <button
            type="button"
            onClick={() => {
              seekTo(0);
              setResumeToast(null);
            }}
            className="text-[11px] font-semibold text-white/80 hover:text-white underline underline-offset-2 transition-colors cursor-pointer"
          >
            Start Over
          </button>
          <button
            type="button"
            onClick={() => setResumeToast(null)}
            className="text-white/50 hover:text-white p-0.5 transition-colors cursor-pointer"
            title="Dismiss"
          >
            <X size={12} weight="bold" />
          </button>
        </div>
      )}

      {/* Buffering Spinner */}
      {isBuffering && !errorMessage && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/40 backdrop-blur-[2px] pointer-events-none z-10">
          <div className="flex flex-col items-center gap-2">
            <div className="w-10 h-10 border-3 border-white/20 border-t-[#FF7328] rounded-full animate-spin" />
            <span className="text-xs font-mono font-medium text-white/80 tracking-wide">Loading stream...</span>
          </div>
        </div>
      )}

      {/* Playback Error Overlay */}
      {errorMessage && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#0A0E14]/90 backdrop-blur-sm z-40 p-6">
          <div className="max-w-sm text-center space-y-3">
            <p className="text-sm font-semibold text-white">{errorMessage}</p>
            <button
              type="button"
              onClick={() => {
                setErrorMessage(null);
                setRetryNonce((n) => n + 1);
              }}
              className="px-4 py-2 rounded-lg bg-[#FF7328] hover:bg-[#e5631e] text-white text-xs font-bold transition-colors cursor-pointer"
            >
              Retry Playback
            </button>
          </div>
        </div>
      )}

      {/* Title Bar (Fades in on hover) */}
      <div
        className={`absolute top-0 left-0 right-0 p-4 bg-gradient-to-b from-[#0A0E14]/80 to-transparent flex items-center justify-between text-white transition-opacity duration-300 z-20 ${
          showControls ? "opacity-100" : "opacity-0 pointer-events-none"
        }`}
      >
        <div className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-[#FF7328] animate-pulse" />
          <h4 className="text-sm font-bold tracking-tight text-white/95 line-clamp-1">{title}</h4>
        </div>
        {qualities.length > 1 ? (
          <span className="text-[11px] font-mono font-bold px-2.5 py-0.5 rounded bg-white/10 text-white/90 border border-white/15 flex items-center gap-1.5 shadow-xs">
            <Lightning size={12} weight="fill" className="text-[#FF7328]" />
            <span>
              {currentQuality === -1
                ? `Auto (${activeBitrateName || "Adaptive"})`
                : qualities.find((q) => q.index === currentQuality)?.name}
            </span>
          </span>
        ) : activeBitrateName ? (
          <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded bg-white/10 text-white/80 border border-white/15">
            {activeBitrateName}
          </span>
        ) : (
          <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded bg-white/10 text-white/75 border border-white/15">
            HLS Stream
          </span>
        )}
      </div>

      {/* Floating Minimalist Control Dock */}
      <div
        className={`absolute bottom-0 left-0 right-0 p-2 sm:p-4 transition-all duration-300 z-30 ${
          showControls ? "opacity-100 translate-y-0" : "opacity-0 translate-y-4 pointer-events-none"
        }`}
      >
        <div className="bg-[#0A0E14]/85 backdrop-blur-xl border border-white/10 rounded-xl p-2 sm:p-3 shadow-2xl space-y-1.5 sm:space-y-2">
          {/* Interactive Seek Bar */}
          <div
            onClick={handleSeek}
            className="group/seek relative w-full py-2.5 -my-2.5 cursor-pointer flex items-center"
          >
            <div className="relative w-full h-2 bg-white/15 group-hover/seek:h-3 rounded-full transition-all flex items-center">
            {/* Progress Fill */}
            <div
              style={{ width: `${progressPercent}%` }}
              className="h-full bg-[#FF7328] rounded-full relative flex items-center justify-end"
            >
              <div className="h-3.5 w-3.5 rounded-full bg-white shadow-lg ring-2 ring-[#FF7328] scale-0 group-hover/seek:scale-100 transition-transform -mr-1.5" />
            </div>

            {/* Chapter Ticks */}
            {duration > 0 &&
              chapters.map((ch, idx) => {
                const tickPercent = (ch.time / duration) * 100;
                if (tickPercent > 100) return null;
                return (
                  <div
                    key={idx}
                    style={{ left: `${tickPercent}%` }}
                    title={`${ch.title} (${formatTime(ch.time)})`}
                    className="absolute top-0 bottom-0 w-0.5 bg-white/60 pointer-events-none"
                  />
                );
              })}
            </div>
          </div>

          {/* Controls Bottom Row */}
          <div className="flex items-center justify-between gap-1 pt-1 text-white/90 text-sm">
            {/* Left Controls: Play, Skip, Time, Volume */}
            <div className="flex items-center gap-1 sm:gap-3 min-w-0">
              <button
                onClick={togglePlay}
                className="min-h-[40px] min-w-[40px] sm:min-h-0 sm:min-w-0 sm:h-8 sm:w-8 rounded-lg flex items-center justify-center hover:bg-white/10 hover:text-white transition-colors shrink-0"
                title={isPlaying ? "Pause (Space)" : "Play (Space)"}
              >
                {isPlaying ? <Pause size={18} weight="fill" /> : <Play size={18} weight="fill" className="ml-0.5" />}
              </button>

              <button
                onClick={() => seekRelative(-5)}
                className="hidden sm:flex h-8 w-8 rounded-lg items-center justify-center hover:bg-white/10 hover:text-white transition-colors shrink-0"
                title="Rewind 5s (←)"
              >
                <ArrowCounterClockwise size={17} weight="bold" />
              </button>

              <button
                onClick={() => seekRelative(5)}
                className="hidden sm:flex h-8 w-8 rounded-lg items-center justify-center hover:bg-white/10 hover:text-white transition-colors shrink-0"
                title="Forward 5s (→)"
              >
                <ArrowClockwise size={17} weight="bold" />
              </button>

              {/* Volume & Mute */}
              <div className="flex items-center gap-1.5 group/vol shrink-0">
                <button
                  onClick={toggleMute}
                  className="min-h-[40px] min-w-[40px] sm:min-h-0 sm:min-w-0 sm:h-8 sm:w-8 rounded-lg flex items-center justify-center hover:bg-white/10 hover:text-white transition-colors"
                  title="Mute (m)"
                >
                  {isMuted || volume === 0 ? (
                    <SpeakerSlash size={18} weight="bold" className="text-red-400" />
                  ) : (
                    <SpeakerHigh size={18} weight="bold" />
                  )}
                </button>
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.05"
                  value={isMuted ? 0 : volume}
                  onChange={handleVolumeChange}
                  className="hidden sm:block w-16 h-1 bg-white/20 accent-[#FF7328] rounded-lg cursor-pointer transition-all"
                />
              </div>

              {/* Time display */}
              <div className="text-[11px] sm:text-xs font-mono font-medium text-white/75 ml-0.5 sm:ml-1 whitespace-nowrap truncate">
                <span className="text-white font-bold">{formatTime(currentTime)}</span> / {formatTime(duration)}
              </div>
            </div>

            {/* Right Controls: Quality, Speed, Fullscreen */}
            <div className="flex items-center gap-1 sm:gap-2 relative shrink-0">
              {/* Speed quick button */}
              <button
                onClick={() => {
                  const rates = [1, 1.25, 1.5, 2];
                  const nextRate = rates[(rates.indexOf(playbackRate) + 1) % rates.length];
                  handleSpeedChange(nextRate);
                }}
                className="hidden sm:inline-flex text-xs font-mono font-bold px-2 py-1 rounded-md bg-white/10 hover:bg-white/20 border border-white/10 transition-colors"
                title="Playback Speed"
              >
                {playbackRate}x
              </button>

              {/* Settings Dropdown Button */}
              <div className="relative">
                <button
                  onClick={() => setShowSettingsMenu(!showSettingsMenu)}
                  className={`min-h-[40px] min-w-[40px] sm:min-h-0 sm:min-w-0 sm:h-8 sm:w-8 rounded-lg flex items-center justify-center hover:bg-white/10 transition-colors ${
                    showSettingsMenu ? "text-[#FF7328] bg-white/10" : "text-white/80"
                  }`}
                  title="Settings"
                >
                  <Gear size={18} weight="bold" />
                </button>

                {/* Settings Popup Menu */}
                {showSettingsMenu && (
                  <div className="fixed inset-x-4 bottom-4 sm:inset-x-auto sm:absolute sm:right-0 sm:bottom-10 sm:w-48 max-h-[70dvh] sm:max-h-[260px] overflow-y-auto bg-[#0A0E14]/95 backdrop-blur-xl border border-white/15 rounded-xl shadow-2xl p-1.5 text-xs z-50 animate-in fade-in zoom-in-95 duration-150">
                    {settingsTab === "main" && (
                      <div className="space-y-0.5">
                        <button
                          onClick={() => setSettingsTab("quality")}
                          className="w-full flex items-center justify-between px-3 py-2 rounded-lg hover:bg-white/10 text-white/90 text-left font-medium"
                        >
                          <span>Quality</span>
                          <span className="text-white/60 font-mono">
                            {currentQuality === -1 ? "Auto" : qualities.find(q => q.index === currentQuality)?.name}
                          </span>
                        </button>
                        <button
                          onClick={() => setSettingsTab("speed")}
                          className="w-full flex items-center justify-between px-3 py-2 rounded-lg hover:bg-white/10 text-white/90 text-left font-medium"
                        >
                          <span>Speed</span>
                          <span className="text-white/60 font-mono">{playbackRate}x</span>
                        </button>
                      </div>
                    )}

                    {/* Quality submenu */}
                    {settingsTab === "quality" && (
                      <div className="space-y-0.5">
                        <div className="px-2 py-1 text-[10px] uppercase font-bold text-white/50 tracking-wider">
                          Video Quality
                        </div>
                        {qualities.map((q) => {
                          const label = q.index === -1
                            ? `Auto (${activeBitrateName || "Adaptive"})`
                            : q.name === "1080p"
                            ? "1080p Full HD"
                            : q.name === "720p"
                            ? "720p HD"
                            : q.name === "360p"
                            ? "360p SD"
                            : q.name;
                          return (
                            <button
                              key={q.index}
                              onClick={() => handleQualityChange(q.index)}
                              className="w-full flex items-center justify-between px-3 py-1.5 rounded-lg hover:bg-white/10 text-white/90 text-left font-mono cursor-pointer"
                            >
                              <span>{label}</span>
                              {currentQuality === q.index && <Check size={14} className="text-[#FF7328]" />}
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {/* Speed submenu */}
                    {settingsTab === "speed" && (
                      <div className="space-y-0.5">
                        <div className="px-2 py-1 text-[10px] uppercase font-bold text-white/50 tracking-wider">
                          Playback Speed
                        </div>
                        {[0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].map((rate) => (
                          <button
                            key={rate}
                            onClick={() => handleSpeedChange(rate)}
                            className="w-full flex items-center justify-between px-3 py-1.5 rounded-lg hover:bg-white/10 text-white/90 text-left font-mono cursor-pointer"
                          >
                            <span>{rate === 1 ? "1.0x (Normal)" : `${rate}x`}</span>
                            {playbackRate === rate && <Check size={14} className="text-[#FF7328]" />}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Fullscreen Toggle */}
              <button
                onClick={toggleFullscreen}
                className="min-h-[40px] min-w-[40px] sm:min-h-0 sm:min-w-0 sm:h-8 sm:w-8 rounded-lg flex items-center justify-center hover:bg-white/10 hover:text-white transition-colors"
                title={isFullscreen ? "Exit Fullscreen (f)" : "Fullscreen (f)"}
              >
                {isFullscreen ? <CornersIn size={18} weight="bold" /> : <CornersOut size={18} weight="bold" />}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
});

export default HlsVideoPlayer;

