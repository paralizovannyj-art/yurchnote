export type MediaKind = 'image' | 'video' | 'audio'

export const IMAGE_ACCEPT = 'image/png,image/jpeg,image/gif,image/webp,image/avif'
export const VIDEO_ACCEPT = 'video/mp4,video/webm,.mp4,.webm'
export const AUDIO_ACCEPT = 'audio/mpeg,audio/wav,audio/ogg,.mp3,.wav,.ogg'
export const ALL_MEDIA_ACCEPT = `${IMAGE_ACCEPT},${VIDEO_ACCEPT},${AUDIO_ACCEPT}`

export interface ResolvedMedia {
  kind: MediaKind
  contentType: string
  ext: string
}

const MIME_MAP: Record<string, ResolvedMedia> = {
  'image/png': { kind: 'image', contentType: 'image/png', ext: 'png' },
  'image/jpeg': { kind: 'image', contentType: 'image/jpeg', ext: 'jpg' },
  'image/gif': { kind: 'image', contentType: 'image/gif', ext: 'gif' },
  'image/webp': { kind: 'image', contentType: 'image/webp', ext: 'webp' },
  'image/avif': { kind: 'image', contentType: 'image/avif', ext: 'avif' },
  'video/mp4': { kind: 'video', contentType: 'video/mp4', ext: 'mp4' },
  'video/webm': { kind: 'video', contentType: 'video/webm', ext: 'webm' },
  'audio/mpeg': { kind: 'audio', contentType: 'audio/mpeg', ext: 'mp3' },
  'audio/mp3': { kind: 'audio', contentType: 'audio/mpeg', ext: 'mp3' },
  'audio/wav': { kind: 'audio', contentType: 'audio/wav', ext: 'wav' },
  'audio/x-wav': { kind: 'audio', contentType: 'audio/wav', ext: 'wav' },
  'audio/wave': { kind: 'audio', contentType: 'audio/wav', ext: 'wav' },
  'audio/vnd.wave': { kind: 'audio', contentType: 'audio/wav', ext: 'wav' },
  'audio/ogg': { kind: 'audio', contentType: 'audio/ogg', ext: 'ogg' },
  'application/ogg': { kind: 'audio', contentType: 'audio/ogg', ext: 'ogg' },
}

const EXT_MAP: Record<string, ResolvedMedia> = {
  png: { kind: 'image', contentType: 'image/png', ext: 'png' },
  jpg: { kind: 'image', contentType: 'image/jpeg', ext: 'jpg' },
  jpeg: { kind: 'image', contentType: 'image/jpeg', ext: 'jpg' },
  gif: { kind: 'image', contentType: 'image/gif', ext: 'gif' },
  webp: { kind: 'image', contentType: 'image/webp', ext: 'webp' },
  avif: { kind: 'image', contentType: 'image/avif', ext: 'avif' },
  mp4: { kind: 'video', contentType: 'video/mp4', ext: 'mp4' },
  webm: { kind: 'video', contentType: 'video/webm', ext: 'webm' },
  mp3: { kind: 'audio', contentType: 'audio/mpeg', ext: 'mp3' },
  wav: { kind: 'audio', contentType: 'audio/wav', ext: 'wav' },
  ogg: { kind: 'audio', contentType: 'audio/ogg', ext: 'ogg' },
}

export function resolveMediaFile(file: File): ResolvedMedia | null {
  const mime = (file.type || '').toLowerCase().trim()
  const ext = file.name.includes('.') ? file.name.split('.').pop()!.toLowerCase() : ''

  // Windows browsers may tag .ogg audio files as video/ogg or leave file.type empty
  if (ext === 'ogg' && (!mime || mime === 'audio/ogg' || mime === 'application/ogg' || mime === 'video/ogg')) {
    return EXT_MAP.ogg
  }
  if (mime && MIME_MAP[mime]) {
    return MIME_MAP[mime]
  }
  if (ext && EXT_MAP[ext]) {
    return EXT_MAP[ext]
  }
  return null
}

export function mediaKindFromSrc(src: string): MediaKind {
  const lower = src.trim().toLowerCase()
  if (lower.startsWith('data:video/')) return 'video'
  if (lower.startsWith('data:audio/') || lower.startsWith('data:application/ogg')) return 'audio'
  const cleanPath = lower.split(/[?#]/)[0]
  if (/\.(mp4|webm)$/.test(cleanPath)) return 'video'
  if (/\.(mp3|wav|ogg)$/.test(cleanPath)) return 'audio'
  return 'image'
}

export function mediaFormatBadge(src: string): string {
  const lower = src.trim().toLowerCase()
  const cleanPath = lower.split(/[?#]/)[0]
  const m = cleanPath.match(/\.(mp4|webm|mp3|wav|ogg)$/)
  if (m) return m[1].toUpperCase()
  if (lower.startsWith('data:video/mp4')) return 'MP4'
  if (lower.startsWith('data:video/webm')) return 'WEBM'
  if (lower.startsWith('data:audio/mpeg') || lower.startsWith('data:audio/mp3')) return 'MP3'
  if (lower.startsWith('data:audio/wav') || lower.startsWith('data:audio/x-wav') || lower.startsWith('data:audio/wave')) return 'WAV'
  if (lower.startsWith('data:audio/ogg') || lower.startsWith('data:application/ogg')) return 'OGG'
  const kind = mediaKindFromSrc(src)
  return kind === 'video' ? 'VIDEO' : kind === 'audio' ? 'AUDIO' : 'IMG'
}

export function cleanMediaTitle(file: File, kind: MediaKind): string {
  const base = file.name ? file.name.replace(/\.[^.]+$/, '').replace(/[[\]()|]/g, '').trim() : ''
  if (base) return base
  if (kind === 'video') return 'клип'
  if (kind === 'audio') return 'звук'
  return 'скриншот'
}

export function extractMediaFiles(dt: DataTransfer | null | undefined): File[] {
  if (!dt) return []
  const raw: File[] = []
  if (dt.files && dt.files.length > 0) {
    raw.push(...Array.from(dt.files))
  } else if (dt.items && dt.items.length > 0) {
    for (const item of Array.from(dt.items)) {
      if (item.kind === 'file') {
        const f = item.getAsFile()
        if (f) raw.push(f)
      }
    }
  }
  return raw.filter((f) => resolveMediaFile(f) !== null)
}

export interface TaskMediaSummary {
  cover: { src: string; alt: string; kind: 'image' | 'video' } | null
  imageCount: number
  videoCount: number
  audioCount: number
}

const MD_MEDIA_RE = /!\[([^\]]*)\]\((https?:\/\/(?:\([^\s()]*\)|[^\s)])+|data:(?:(?:image|video|audio)\/[a-zA-Z0-9.+-]+|application\/ogg);base64,[a-zA-Z0-9+/=]+)\)/g

export function extractTaskMediaSummary(md: string): TaskMediaSummary {
  if (!md || !md.trim()) {
    return { cover: null, imageCount: 0, videoCount: 0, audioCount: 0 }
  }
  const withoutCode = md.replace(/```[\s\S]*?```/g, '')
  let firstImage: { src: string; alt: string; kind: 'image' } | null = null
  let firstVideo: { src: string; alt: string; kind: 'video' } | null = null
  let imageCount = 0
  let videoCount = 0
  let audioCount = 0

  MD_MEDIA_RE.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = MD_MEDIA_RE.exec(withoutCode)) !== null) {
    const rawAlt = m[1] ?? ''
    const src = m[2]
    const alt = rawAlt.replace(/\|w=\d{2,4}$/, '').trim()
    const kind = mediaKindFromSrc(src)
    if (kind === 'image') {
      imageCount++
      if (!firstImage) firstImage = { src, alt, kind: 'image' }
    } else if (kind === 'video') {
      videoCount++
      if (!firstVideo) firstVideo = { src, alt, kind: 'video' }
    } else if (kind === 'audio') {
      audioCount++
    }
  }

  return {
    cover: firstImage ?? firstVideo ?? null,
    imageCount,
    videoCount,
    audioCount,
  }
}
