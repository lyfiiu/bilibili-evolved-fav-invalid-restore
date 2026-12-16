import { Toast } from '@/core/toast'
import { MergedVideoInfo } from './types'

export const DEFAULT_INVALID_COVER_HASH = 'be27fd62c99036dce67efface486fb0a88ffed06'

export const toHttps = (url?: string | null): string => {
  if (!url || typeof url !== 'string') {
    return ''
  }
  const trimmed = url.trim()
  if (trimmed.startsWith('//')) {
    return `https:${trimmed}`
  }
  if (trimmed.startsWith('http://')) {
    return `https://${trimmed.slice(7)}`
  }
  return trimmed
}

export const buildCoverCandidates = (coverUrl?: string | null): string[] => {
  const primary = toHttps(coverUrl)
  if (!primary) {
    return []
  }
  const list = [primary]
  if (primary.includes('img.biliplus.com/bfs/')) {
    list.push(primary.replace('https://img.biliplus.com/', 'https://i0.hdslb.com/'))
  } else if (/^https:\/\/i\d\.hdslb\.com\/bfs\//.test(primary)) {
    list.push(primary.replace(/^https:\/\/i\d\.hdslb\.com\//, 'https://img.biliplus.com/'))
  }
  return list
}

export const isDefaultInvalidCover = (url?: string | null): boolean => {
  if (!url) {
    return true
  }
  const lower = String(url).toLowerCase()
  return (
    lower.includes(DEFAULT_INVALID_COVER_HASH) ||
    lower.includes('default_cover') ||
    lower.includes('noface.jpg')
  )
}

export const isInvalidTitle = (title?: string | null): boolean => {
  if (!title) {
    return true
  }
  const t = String(title).trim()
  return (
    t === '' ||
    t === '已失效视频' ||
    t === '已被删除' ||
    t === '视频已失效' ||
    t === '视频去哪了呢？' ||
    t === '视频去哪了呢?' ||
    t === 'nam' ||
    t === '-'
  )
}

export const isInvalidMedia = (m: any): boolean => {
  if (!m) {
    return false
  }
  if (typeof m.attr === 'number' && m.attr !== 0) {
    return true
  }
  if (isInvalidTitle(m.title)) {
    return true
  }
  if (isDefaultInvalidCover(m.cover)) {
    return true
  }
  return false
}

export const describeAttr = (attr: number): string => {
  if (attr === 0) {
    return '正常'
  }
  if (attr === 9) {
    return 'UP主删除或设为仅自己可见'
  }
  if (attr === 1) {
    return '稿件已失效（可能因审核/版权/下架）'
  }
  return `已失效 (attr=${attr})`
}

export const formatDuration = (seconds: number): string => {
  const s = Number(seconds)
  if (!Number.isFinite(s) || s <= 0) {
    return '--:--'
  }
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = Math.floor(s % 60)
  const pad = (n: number) => String(n).padStart(2, '0')
  return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`
}

export const formatTime = (unixSec: number): string => {
  const t = Number(unixSec)
  if (!Number.isFinite(t) || t <= 0) {
    return '未知'
  }
  const d = new Date(t * 1000)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export const formatCount = (n: number): string => {
  const v = Number(n)
  if (!Number.isFinite(v) || v < 0) {
    return '-'
  }
  if (v >= 10000) {
    return `${(v / 10000).toFixed(1)}万`
  }
  return String(v)
}

export const escapeHtml = (str: unknown): string => {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export const decodeHtmlEntities = (str: string): string => {
  if (!str) {
    return ''
  }
  return str
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&amp;/gi, '&')
}

export const stripHtmlTags = (str: string): string => {
  if (!str) {
    return ''
  }
  return decodeHtmlEntities(str.replace(/<[^>]+>/g, '')).trim()
}

export const cleanSearchKeyword = (raw: string, maxLen = 40): string => {
  if (!raw) {
    return ''
  }
  const cleaned = raw
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return cleaned.slice(0, maxLen).trim()
}

export const extractIdFromHref = (href?: string | null): { aid: string; bvid: string } => {
  if (!href) {
    return { aid: '', bvid: '' }
  }
  const bvMatch = href.match(/(BV[0-9A-Za-z]{10})/)
  if (bvMatch) {
    return { aid: '', bvid: bvMatch[1] }
  }
  const avMatch = href.match(/\/av(\d+)/i)
  if (avMatch) {
    return { aid: avMatch[1], bvid: '' }
  }
  return { aid: '', bvid: '' }
}

export const isFavlistPage = (): boolean => {
  return location.hostname === 'space.bilibili.com' && location.pathname.includes('/favlist')
}

export const buildDisplayTitle = (info: MergedVideoInfo): string => {
  if (info.restoredTitle) {
    return info.restoredTitle
  }
  const cleanIntro = info.intro ? info.intro.replace(/\s+/g, ' ').trim() : ''
  if (cleanIntro) {
    return `[已失效] ${cleanIntro.slice(0, 38)}`
  }
  if (info.tags.length > 0) {
    return `[已失效] ${info.upperName ? `${info.upperName} · ` : ''}#${info.tags.slice(0, 3).join(' #')}`
  }
  return `[已失效] ${info.upperName ? `${info.upperName} · ` : ''}${info.bvid || `av${info.aid}`}`
}

export const copyText = async (text: string, label = '内容'): Promise<void> => {
  if (!text) {
    return
  }
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(String(text))
    } else {
      const textarea = document.createElement('textarea')
      textarea.value = String(text)
      textarea.style.position = 'fixed'
      textarea.style.opacity = '0'
      document.body.appendChild(textarea)
      textarea.select()
      document.execCommand('copy')
      textarea.remove()
    }
    Toast.success(`已复制${label}`, '收藏夹失效视频修复', 2200)
  } catch {
    Toast.error(`复制${label}失败`, '收藏夹失效视频修复', 2600)
  }
}

export const sleep = (ms: number): Promise<void> => {
  return new Promise(resolve => {
    window.setTimeout(resolve, ms)
  })
}

export const addUniqueSource = (sources: string[] | undefined, label: string): string[] => {
  const list = Array.isArray(sources) ? [...sources] : []
  if (label && !list.includes(label)) {
    list.push(label)
  }
  return list
}
