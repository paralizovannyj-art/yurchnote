import { useEffect, useRef, useState, type MouseEvent, type PointerEvent } from 'react'
import { Download, Loader2, Maximize2, Pause, Play, Repeat, Trash2, Volume2, VolumeX } from 'lucide-react'
import { mediaFormatBadge } from '../lib/media'
import { openLightbox } from './ImageLightbox'

const MEDIA_PLAY_EVENT = 'yurchnote-media-play'
const SPEEDS = [1, 0.5, 1.5] as const

function fmtTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00'
  const total = Math.floor(sec)
  const mins = Math.floor(total / 60)
  const rem = total % 60
  return `${mins}:${rem.toString().padStart(2, '0')}`
}

function stopProp(e: MouseEvent | PointerEvent) {
  e.stopPropagation()
}

function useExclusivePlay(elRef: React.RefObject<HTMLMediaElement | null>) {
  useEffect(() => {
    const onOtherPlay = (e: Event) => {
      const other = (e as CustomEvent<HTMLMediaElement>).detail
      const cur = elRef.current
      if (cur && other && cur !== other && !cur.paused) {
        cur.pause()
      }
    }
    window.addEventListener(MEDIA_PLAY_EVENT, onOtherPlay)
    return () => window.removeEventListener(MEDIA_PLAY_EVENT, onOtherPlay)
  }, [elRef])

  return () => {
    const cur = elRef.current
    if (cur) window.dispatchEvent(new CustomEvent<HTMLMediaElement>(MEDIA_PLAY_EVENT, { detail: cur }))
  }
}

function SeekBar({
  current,
  duration,
  disabled,
  onSeek,
}: {
  current: number
  duration: number
  disabled?: boolean
  onSeek: (nextSec: number) => void
}) {
  const trackRef = useRef<HTMLSpanElement>(null)
  const draggingRef = useRef(false)
  const validDur = Number.isFinite(duration) && duration > 0 ? duration : 0
  const pct = validDur > 0 ? Math.min(100, Math.max(0, (current / validDur) * 100)) : 0

  const seekClientX = (clientX: number) => {
    if (disabled || !validDur || !trackRef.current) return
    const rect = trackRef.current.getBoundingClientRect()
    if (rect.width <= 0) return
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width))
    onSeek(ratio * validDur)
  }

  return (
    <span
      ref={trackRef}
      className={'glass-seek' + (disabled || !validDur ? ' disabled' : '')}
      role="slider"
      aria-label="Перемотка"
      aria-valuemin={0}
      aria-valuemax={Math.round(validDur)}
      aria-valuenow={Math.round(current)}
      onMouseDown={stopProp}
      onClick={stopProp}
      onPointerDown={(e) => {
        e.stopPropagation()
        if (disabled || !validDur) return
        e.preventDefault()
        draggingRef.current = true
        e.currentTarget.setPointerCapture(e.pointerId)
        seekClientX(e.clientX)
      }}
      onPointerMove={(e) => {
        if (!draggingRef.current) return
        e.stopPropagation()
        seekClientX(e.clientX)
      }}
      onPointerUp={(e) => {
        if (!draggingRef.current) return
        e.stopPropagation()
        draggingRef.current = false
      }}
      onPointerCancel={() => {
        draggingRef.current = false
      }}
    >
      <span className="glass-seek-rail">
        <span className="glass-seek-fill" style={{ width: `${pct}%` }} />
        <span className="glass-seek-thumb" style={{ left: `${pct}%` }} />
      </span>
    </span>
  )
}

export function GlassAudioPlayer({
  src,
  title,
  uploading = false,
  onDelete,
}: {
  src: string
  title?: string
  uploading?: boolean
  onDelete?: () => void
}) {
  const audioRef = useRef<HTMLAudioElement>(null)
  const notifyPlay = useExclusivePlay(audioRef)
  const [playing, setPlaying] = useState(false)
  const [current, setCurrent] = useState(0)
  const [duration, setDuration] = useState(0)
  const [loop, setLoop] = useState(false)
  const [muted, setMuted] = useState(false)
  const [loadErr, setLoadErr] = useState(false)

  useEffect(() => { setLoadErr(false) }, [src])

  const badge = mediaFormatBadge(src)
  const label = title?.trim() || 'Аудиофайл'
  const canDownload = !uploading && !src.startsWith('data:') && !src.startsWith('blob:')
  const hasDuration = Number.isFinite(duration) && duration > 0

  const togglePlay = (e: MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    const el = audioRef.current
    if (!el || uploading) return
    if (el.paused) {
      notifyPlay()
      void el.play().catch(() => {})
    } else {
      el.pause()
    }
  }

  return (
    <span
      className={'glass-audio' + (playing ? ' playing' : '') + (uploading ? ' uploading' : '')}
      contentEditable={false}
      onClick={stopProp}
    >
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        loop={loop}
        muted={muted}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
        onDurationChange={(e) => setDuration(e.currentTarget.duration)}
        onTimeUpdate={(e) => setCurrent(e.currentTarget.currentTime)}
        onError={() => { if (!uploading) setLoadErr(true) }}
      />

      <button
        type="button"
        className={'glass-audio-play' + (playing ? ' on' : '')}
        onMouseDown={stopProp}
        onPointerDown={stopProp}
        onClick={togglePlay}
        disabled={uploading}
        title={playing ? 'Пауза' : 'Воспроизвести'}
        aria-label={playing ? 'Пауза' : 'Воспроизвести'}
      >
        {uploading
          ? <Loader2 size={15} className="spin" />
          : playing
            ? <Pause size={14} />
            : <Play size={14} style={{ marginLeft: 2 }} />}
      </button>

      <span className="glass-audio-main">
        <span className="glass-audio-head">
          <span className="glass-audio-title" title={label}>{label}</span>
          <span className="glass-media-badge">{badge}</span>
          <span className="glass-media-time">
            {uploading
              ? 'Загрузка…'
              : loadErr
                ? 'Недоступно'
                : hasDuration
                  ? `${fmtTime(current)} / ${fmtTime(duration)}`
                  : fmtTime(current)}
          </span>
        </span>
        <SeekBar
          current={current}
          duration={duration}
          disabled={uploading}
          onSeek={(sec) => {
            if (audioRef.current) audioRef.current.currentTime = sec
            setCurrent(sec)
          }}
        />
      </span>

      <span className="glass-audio-actions" onMouseDown={stopProp} onPointerDown={stopProp}>
        <button
          type="button"
          className={'glass-media-icon-btn' + (loop ? ' on' : '')}
          onClick={(e) => { e.preventDefault(); e.stopPropagation(); setLoop((v) => !v) }}
          title={loop ? 'Выключить повтор' : 'Повтор (луп)'}
          aria-label="Повтор"
        >
          <Repeat size={13} />
        </button>
        <button
          type="button"
          className={'glass-media-icon-btn' + (muted ? ' on' : '')}
          onClick={(e) => { e.preventDefault(); e.stopPropagation(); setMuted((v) => !v) }}
          title={muted ? 'Включить звук' : 'Без звука'}
          aria-label="Звук"
        >
          {muted ? <VolumeX size={13} /> : <Volume2 size={13} />}
        </button>
        {canDownload && (
          <a
            className="glass-media-icon-btn"
            href={src}
            download={label}
            target="_blank"
            rel="noopener noreferrer"
            onClick={stopProp}
            title="Скачать аудио"
            aria-label="Скачать аудио"
          >
            <Download size={13} />
          </a>
        )}
        {onDelete && (
          <button
            type="button"
            className="glass-media-icon-btn danger"
            onClick={(e) => { e.preventDefault(); e.stopPropagation(); onDelete() }}
            title="Удалить аудио"
            aria-label="Удалить аудио"
          >
            <Trash2 size={13} />
          </button>
        )}
      </span>
    </span>
  )
}

export function GlassVideoPlayer({
  src,
  title,
  width,
  uploading = false,
}: {
  src: string
  title?: string
  width?: number | null
  uploading?: boolean
}) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const notifyPlay = useExclusivePlay(videoRef)
  const [playing, setPlaying] = useState(false)
  const [current, setCurrent] = useState(0)
  const [duration, setDuration] = useState(0)
  const [loop, setLoop] = useState(true)
  const [muted, setMuted] = useState(false)
  const [speedIdx, setSpeedIdx] = useState(0)
  const [loadErr, setLoadErr] = useState(false)

  useEffect(() => { setLoadErr(false) }, [src])

  const speed = SPEEDS[speedIdx]
  const label = title?.trim() || 'Видеоклип'
  const hasDuration = Number.isFinite(duration) && duration > 0

  useEffect(() => {
    if (videoRef.current) videoRef.current.playbackRate = speed
  }, [speed])

  const togglePlay = (e: MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    const el = videoRef.current
    if (!el || uploading) return
    if (el.paused) {
      notifyPlay()
      void el.play().catch(() => {})
    } else {
      el.pause()
    }
  }

  const handleFullscreen = (e: MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    if (uploading) return
    if (videoRef.current && !videoRef.current.paused) {
      videoRef.current.pause()
    }
    openLightbox(src, label)
  }

  return (
    <span
      className={'glass-video' + (playing ? ' playing' : '') + (uploading ? ' uploading' : '')}
      style={width ? { width: `${width}px`, maxWidth: '100%' } : undefined}
      contentEditable={false}
    >
      <video
        ref={videoRef}
        src={src}
        playsInline
        preload="metadata"
        loop={loop}
        muted={muted}
        onClick={togglePlay}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
        onDurationChange={(e) => setDuration(e.currentTarget.duration)}
        onTimeUpdate={(e) => setCurrent(e.currentTarget.currentTime)}
        onError={() => { if (!uploading) setLoadErr(true) }}
      />

      {!playing && !uploading && (
        <button
          type="button"
          className="glass-video-center-play"
          onMouseDown={stopProp}
          onPointerDown={stopProp}
          onClick={togglePlay}
          title="Воспроизвести"
          aria-label="Воспроизвести видео"
        >
          <Play size={20} style={{ marginLeft: 2 }} />
        </button>
      )}

      {uploading && (
        <span className="doc-img-uploading">
          <Loader2 size={12} className="spin" />
          Загрузка видео…
        </span>
      )}

      <span className="glass-video-bar" onMouseDown={stopProp} onPointerDown={stopProp} onClick={stopProp}>
        <button
          type="button"
          className="glass-video-btn"
          onClick={togglePlay}
          disabled={uploading}
          title={playing ? 'Пауза' : 'Воспроизвести'}
          aria-label={playing ? 'Пауза' : 'Воспроизвести'}
        >
          {playing ? <Pause size={13} /> : <Play size={13} style={{ marginLeft: 1 }} />}
        </button>

        <SeekBar
          current={current}
          duration={duration}
          disabled={uploading}
          onSeek={(sec) => {
            if (videoRef.current) videoRef.current.currentTime = sec
            setCurrent(sec)
          }}
        />

        <span className="glass-video-time">
          {loadErr ? 'Недоступно' : hasDuration ? `${fmtTime(current)} / ${fmtTime(duration)}` : fmtTime(current)}
        </span>

        <button
          type="button"
          className={'glass-speed-btn' + (speed !== 1 ? ' on' : '')}
          onClick={(e) => {
            e.preventDefault()
            e.stopPropagation()
            setSpeedIdx((i) => (i + 1) % SPEEDS.length)
          }}
          title="Скорость воспроизведения (1× / 0.5× / 1.5×)"
        >
          {speed}×
        </button>

        <button
          type="button"
          className={'glass-video-btn' + (loop ? ' on' : '')}
          onClick={(e) => { e.preventDefault(); e.stopPropagation(); setLoop((v) => !v) }}
          title={loop ? 'Выключить повтор' : 'Зациклить клип'}
          aria-label="Повтор"
        >
          <Repeat size={13} />
        </button>

        <button
          type="button"
          className={'glass-video-btn' + (muted ? ' on' : '')}
          onClick={(e) => { e.preventDefault(); e.stopPropagation(); setMuted((v) => !v) }}
          title={muted ? 'Включить звук' : 'Без звука'}
          aria-label="Звук"
        >
          {muted ? <VolumeX size={13} /> : <Volume2 size={13} />}
        </button>

        {!uploading && (
          <button
            type="button"
            className="glass-video-btn"
            onClick={handleFullscreen}
            title="Открыть крупно"
            aria-label="Открыть крупно"
          >
            <Maximize2 size={13} />
          </button>
        )}
      </span>
    </span>
  )
}
