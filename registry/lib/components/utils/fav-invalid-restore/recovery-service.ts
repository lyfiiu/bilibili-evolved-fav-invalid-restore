import { getJsonWithCredentials, monkey } from '@/core/ajax'
import { useScopedConsole } from '@/core/utils/log'
import { FavInvalidRestoreOptions } from './options'
import { LocalRestoreStorage, RESOLVED_HIT_TTL_MS, RESOLVED_MISS_TTL_MS } from './storage'
import {
  CommentPreview,
  CommentsFetchResult,
  EnrichmentRecord,
  FavFolderInfo,
  FavMediaRecord,
  FavQuery,
  MergedVideoInfo,
  RecoveryStats,
  ResolvedCacheEntry,
  ReuploadCandidate,
  ReuploadSearchResult,
  VideoPagePart,
  VideoshotPreview,
} from './types'
import {
  addUniqueSource,
  cleanSearchKeyword,
  decodeHtmlEntities,
  describeAttr,
  formatCount,
  formatDuration,
  formatTime,
  isDefaultInvalidCover,
  isFavlistPage,
  isInvalidMedia,
  isInvalidTitle,
  sleep,
  stripHtmlTags,
  toHttps,
} from './utils'

const console = useScopedConsole('收藏夹失效视频修复')

const GENERIC_PART_RE = /^(?:p?\d+|part\s*\d+|video|clip|untitled|未命名|新建视频|视频)$/i

const isMeaningfulPartTitle = (part: string): boolean => {
  const cleaned = part.trim()
  if (cleaned.length < 3) {
    return false
  }
  if (GENERIC_PART_RE.test(cleaned)) {
    return false
  }
  if (isInvalidTitle(cleaned)) {
    return false
  }
  return true
}

const isFavListApiUrl = (rawUrl: string): boolean => {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return false
  }
  return (
    rawUrl.includes('/x/v3/fav/resource/list') ||
    rawUrl.includes('/medialist/gateway/base/spaceDetail')
  )
}

const parseFavQueryFromUrl = (rawUrl: string): FavQuery | null => {
  try {
    const u = new URL(rawUrl, location.origin)
    return {
      url: u.href,
      pathname: u.pathname,
      mediaId: u.searchParams.get('media_id') || u.searchParams.get('biz_id') || '',
      pn: Number(u.searchParams.get('pn') || '1') || 1,
      ps: Number(u.searchParams.get('ps') || '20') || 20,
      order: u.searchParams.get('order') || 'mtime',
      tid: u.searchParams.get('tid') || '0',
      keyword: u.searchParams.get('keyword') || '',
      type: u.searchParams.get('type') || '0',
    }
  } catch {
    return null
  }
}

const normalizeMediaRecord = (m: any): FavMediaRecord => {
  const aid = Number(m.id || m.aid || 0)
  const bvid = String(m.bvid || m.bv_id || '')
  const invalid = isInvalidMedia(m)
  const rawTitle = !isInvalidTitle(m.title) ? String(m.title).trim() : ''
  const rawCover = !isDefaultInvalidCover(m.cover) ? toHttps(m.cover) : ''
  const intro = typeof m.intro === 'string' ? m.intro.trim() : ''
  return {
    aid,
    bvid,
    type: Number(m.type || 2),
    attr: typeof m.attr === 'number' ? m.attr : 0,
    isInvalid: invalid,
    residualTitle: rawTitle,
    residualCover: rawCover,
    intro,
    upper: {
      mid: Number(m.upper?.mid || 0),
      name: m.upper?.name ? String(m.upper.name).trim() : '',
      face: toHttps(m.upper?.face || ''),
    },
    duration: Number(m.duration || 0),
    page: Number(m.page || 1),
    favTime: Number(m.fav_time || 0),
    pubTime: Number(m.pubtime || m.ctime || 0),
    firstCid: Number(m.ugc?.first_cid || 0),
    cntInfo: {
      play: typeof m.cnt_info?.play === 'number' ? m.cnt_info.play : -1,
      collect: typeof m.cnt_info?.collect === 'number' ? m.cnt_info.collect : -1,
      danmaku: typeof m.cnt_info?.danmaku === 'number' ? m.cnt_info.danmaku : -1,
    },
  }
}

export const extractViewJsonFromBiliPlusHtml = (html: string): any | null => {
  if (!html) {
    return null
  }
  const marker = 'view({"'
  let start = html.indexOf(marker)
  if (start === -1) {
    const m = html.match(/\bview\(\s*(\{"[^"]+":)/)
    if (!m || m.index === undefined) {
      return null
    }
    start = m.index + m[0].indexOf('{')
  } else {
    start += 5
  }
  let depth = 0
  let inStr = false
  let escaped = false
  for (let i = start; i < html.length; i++) {
    const ch = html[i]
    if (inStr) {
      if (escaped) {
        escaped = false
      } else if (ch === '\\') {
        escaped = true
      } else if (ch === '"') {
        inStr = false
      }
    } else if (ch === '"') {
      inStr = true
    } else if (ch === '{') {
      depth += 1
    } else if (ch === '}') {
      depth -= 1
      if (depth === 0) {
        try {
          return JSON.parse(html.slice(start, i + 1))
        } catch {
          return null
        }
      }
    }
  }
  return null
}

const cleanBiliHtmlTitle = (raw: string): string => {
  const decoded = decodeHtmlEntities(raw).trim()
  return decoded
    .replace(/_哔哩哔哩\s*\(゜-゜\)つロ\s*干杯~-bilibili$/i, '')
    .replace(/_哔哩哔哩_bilibili$/i, '')
    .replace(/\s*-\s*bilibili$/i, '')
    .trim()
}

const matchMetaContent = (html: string, attrPattern: string): string => {
  const re1 = new RegExp(
    `<meta[^>]+${attrPattern}[^>]+content=(?:"([^"]+)"|'([^']+)')`,
    'i',
  )
  const m1 = html.match(re1)
  if (m1) {
    return m1[1] || m1[2] || ''
  }
  const re2 = new RegExp(
    `<meta[^>]+content=(?:"([^"]+)"|'([^']+)')[^>]+${attrPattern}`,
    'i',
  )
  const m2 = html.match(re2)
  if (m2) {
    return m2[1] || m2[2] || ''
  }
  return ''
}

const parseWaybackSnapshotHtml = (
  html: string,
): { title: string; cover: string; intro: string; upperName: string } => {
  const out = { title: '', cover: '', intro: '', upperName: '' }
  if (!html) {
    return out
  }
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)
  if (titleMatch) {
    const candidate = cleanBiliHtmlTitle(titleMatch[1])
    if (!isInvalidTitle(candidate) && !/404|出错啦|bilibili/i.test(candidate)) {
      out.title = candidate
    }
  }
  const ogTitle = matchMetaContent(html, `(?:property|name)=["']og:title["']`)
  if (!out.title && ogTitle) {
    const candidate = cleanBiliHtmlTitle(ogTitle)
    if (!isInvalidTitle(candidate)) {
      out.title = candidate
    }
  }
  const rawImgAttr = matchMetaContent(html, `(?:property|itemprop)=["'](?:og:image|image)["']`)
  if (rawImgAttr) {
    const rawImg = rawImgAttr.replace(/^https?:\/\/web\.archive\.org\/web\/\d+(?:im_)?\//, '')
    if (!isDefaultInvalidCover(rawImg)) {
      out.cover = toHttps(rawImg)
    }
  }
  const descAttr = matchMetaContent(html, `name=["']description["']`)
  if (descAttr) {
    const candidate = decodeHtmlEntities(descAttr).trim()
    if (candidate && !candidate.startsWith('哔哩哔哩（bilibili.com)')) {
      out.intro = candidate
    }
  }
  const authorAttr = matchMetaContent(html, `name=["']author["']`)
  if (authorAttr) {
    const candidate = decodeHtmlEntities(authorAttr).trim()
    if (candidate && candidate !== 'bilibili') {
      out.upperName = candidate
    }
  }
  return out
}

const monkeyRequestText = (
  url: string,
  headers: Record<string, string> = {},
  timeoutMs = 8000,
): Promise<string> => {
  return new Promise<string>((resolve, reject) => {
    let settled = false
    const timer = window.setTimeout(() => {
      if (!settled) {
        settled = true
        reject(new Error(`请求超时 (${timeoutMs}ms)`))
      }
    }, timeoutMs)

    monkey<string>({
      url,
      method: 'GET',
      headers,
      responseType: 'text',
    })
      .then(res => {
        if (!settled) {
          settled = true
          window.clearTimeout(timer)
          resolve(typeof res === 'string' ? res : String(res ?? ''))
        }
      })
      .catch(err => {
        if (!settled) {
          settled = true
          window.clearTimeout(timer)
          reject(err)
        }
      })
  })
}

const monkeyRequestJson = async <T = any>(
  url: string,
  headers: Record<string, string> = {},
  timeoutMs = 8000,
): Promise<T> => {
  const text = await monkeyRequestText(url, headers, timeoutMs)
  return JSON.parse(text) as T
}

const fetchBiliApiJson = async <T = any>(url: string, timeoutMs = 8000): Promise<T | null> => {
  try {
    const json = await getJsonWithCredentials<T>(url)
    if (json && typeof json === 'object') {
      return json
    }
  } catch {
    // fallback to monkey if CORS or network issue
  }
  try {
    return await monkeyRequestJson<T>(
      url,
      { Referer: 'https://www.bilibili.com/' },
      timeoutMs,
    )
  } catch {
    return null
  }
}

export class RecoveryService {
  readonly storage: LocalRestoreStorage
  private options: FavInvalidRestoreOptions
  private onDataChanged: () => void
  private active = false
  private hooksInstalled = false

  private currentFolderInfo: FavFolderInfo | null = null
  private currentQuery: FavQuery | null = null
  private currentMedias: FavMediaRecord[] = []
  private lastPayloadSignature = ''
  private mediaByAid = new Map<string, FavMediaRecord>()
  private mediaByBvid = new Map<string, FavMediaRecord>()
  private enrichmentByAid = new Map<string, EnrichmentRecord>()

  private fallbackFetchKeys = new Set<string>()
  private biliApiCooldownUntil = 0

  private officialQueue: string[] = []
  private officialPending = new Set<string>()
  private officialWorkerRunning = false

  private archiveQueue: string[] = []
  private archivePending = new Set<string>()
  private archiveWorkerRunning = false

  private commentsCache = new Map<string, CommentsFetchResult>()
  private reuploadCache = new Map<string, ReuploadSearchResult>()

  constructor(options: FavInvalidRestoreOptions, onDataChanged: () => void) {
    this.options = options
    this.onDataChanged = onDataChanged
    this.storage = new LocalRestoreStorage()
    this.storage.setMaxSnapshots(options.maxSnapshots)
  }

  setActive(active: boolean): void {
    this.active = active
    if (!active) {
      this.officialQueue = []
      this.officialPending.clear()
      this.archiveQueue = []
      this.archivePending.clear()
      this.storage.flushSync()
    }
  }

  updateOptions(options: FavInvalidRestoreOptions): void {
    this.options = options
    this.storage.setMaxSnapshots(options.maxSnapshots)
  }

  getCurrentMedias(): FavMediaRecord[] {
    return this.currentMedias
  }

  getCurrentFolderInfo(): FavFolderInfo | null {
    return this.currentFolderInfo
  }

  getMediaByAid(aid: string): FavMediaRecord | undefined {
    return this.mediaByAid.get(String(aid))
  }

  getStats(): RecoveryStats {
    const invalidItems = this.currentMedias.filter(m => m.isInvalid)
    const recoveredCount = invalidItems.filter(m => this.getMergedInfo(m).hasRecoveredTitleOrCover).length
    return {
      totalOnPage: this.currentMedias.length,
      invalidOnPage: invalidItems.length,
      recoveredOnPage: recoveredCount,
      snapshotCount: this.storage.getSnapshotCount(),
      cacheCount: this.storage.getCacheCount(),
      folderTitle: this.currentFolderInfo?.title || '',
    }
  }

  resetFallbackKeys(): void {
    this.fallbackFetchKeys.clear()
  }

  installPassiveNetworkHooks(): void {
    if (this.hooksInstalled) {
      return
    }
    this.hooksInstalled = true
    const targetWin: any = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window

    const origFetch = targetWin.fetch
    if (typeof origFetch === 'function' && !origFetch.__beFirHooked) {
      const self = this
      const hookedFetch = function (this: unknown, input: any, ...rest: any[]) {
        const reqUrl = typeof input === 'string' ? input : input?.url || ''
        const promise = origFetch.apply(this, [input, ...rest])
        if (self.active && isFavListApiUrl(reqUrl)) {
          promise
            .then((res: Response) => {
              if (!res || !res.ok || !self.active) {
                return
              }
              return res
                .clone()
                .json()
                .then(json => {
                  self.handleFavListApiPayload(reqUrl, json)
                })
            })
            .catch(() => {})
        }
        return promise
      }
      ;(hookedFetch as any).__beFirHooked = true
      try {
        targetWin.fetch = hookedFetch
      } catch {
        // ignore non-writable fetch
      }
    }

    const XHR = targetWin.XMLHttpRequest
    if (XHR && XHR.prototype && !XHR.prototype.__beFirHooked) {
      const origOpen = XHR.prototype.open
      const origSend = XHR.prototype.send
      const self = this

      XHR.prototype.open = function (this: any, method: string, url: string | URL, ...rest: any[]) {
        this.__beFirUrl = typeof url === 'string' ? url : String(url || '')
        return origOpen.apply(this, [method, url, ...rest])
      }

      XHR.prototype.send = function (this: any, ...args: any[]) {
        const reqUrl: string = this.__beFirUrl || ''
        if (self.active && isFavListApiUrl(reqUrl) && !reqUrl.includes('_be_fir=1')) {
          this.addEventListener('load', function (this: XMLHttpRequest) {
            if (!self.active) {
              return
            }
            try {
              if (this.status >= 200 && this.status < 300) {
                const payload =
                  this.responseType === '' || this.responseType === 'text'
                    ? JSON.parse(this.responseText)
                    : typeof this.response === 'string'
                      ? JSON.parse(this.response)
                      : this.response
                if (payload && typeof payload === 'object') {
                  self.handleFavListApiPayload(reqUrl, payload)
                }
              }
            } catch {
              // ignore non-json payload
            }
          })
        }
        return origSend.apply(this, args)
      }

      XHR.prototype.__beFirHooked = true
    }
  }

  handleFavListApiPayload(reqUrl: string, json: any): void {
    if (!this.active || !json || json.code !== 0 || !json.data) {
      return
    }
    const mediasRaw = Array.isArray(json.data.medias) ? json.data.medias : []
    const info: FavFolderInfo | null = json.data.info || null
    const query = parseFavQueryFromUrl(reqUrl)
    const normalized = mediasRaw.map(normalizeMediaRecord)

    const signature = `${info?.id || query?.mediaId || ''}|${query?.pn || 1}|${normalized
      .map(m => `${m.aid}:${m.attr}`)
      .join(',')}`
    if (signature === this.lastPayloadSignature && this.currentMedias.length > 0) {
      return
    }
    this.lastPayloadSignature = signature

    this.currentFolderInfo = info
    this.currentQuery = query
    this.currentMedias = normalized
    this.mediaByAid.clear()
    this.mediaByBvid.clear()

    const invalidItems: FavMediaRecord[] = []
    const now = Date.now()

    for (const item of normalized) {
      if (item.aid) {
        this.mediaByAid.set(String(item.aid), item)
      }
      if (item.bvid) {
        this.mediaByBvid.set(item.bvid, item)
      }

      if (!item.isInvalid && this.options.autoSnapshot && item.aid && item.residualTitle) {
        this.storage.upsertSnapshot({
          aid: item.aid,
          bvid: item.bvid,
          title: item.residualTitle,
          cover: item.residualCover,
          intro: item.intro,
          upperName: item.upper.name,
          upperMid: item.upper.mid,
          duration: item.duration,
          page: item.page,
          pubTime: item.pubTime,
          ts: now,
        })
      } else if (item.isInvalid && item.aid) {
        invalidItems.push(item)
        this.applyLocalSourcesToInvalid(item)
      }
    }

    this.onDataChanged()

    if (invalidItems.length > 0) {
      this.startRecoveryForItems(invalidItems, false)
    }
  }

  async tryFallbackFetchCurrentFolder(force = false): Promise<void> {
    if (!this.active || !isFavlistPage()) {
      return
    }
    const sp = new URLSearchParams(location.search)
    let fid = sp.get('fid') || ''
    if (!fid && location.hash) {
      const hm = location.hash.match(/fid=(\d+)/)
      if (hm) {
        fid = hm[1]
      }
    }

    if (!fid) {
      const midMatch = location.pathname.match(/^\/(\d+)/)
      if (!midMatch) {
        return
      }
      const listKey = `default_${midMatch[1]}`
      if (!force && this.fallbackFetchKeys.has(listKey)) {
        return
      }
      this.fallbackFetchKeys.add(listKey)
      try {
        const folderJson = await getJsonWithCredentials(
          `https://api.bilibili.com/x/v3/fav/folder/created/list-all?up_mid=${midMatch[1]}`,
        )
        fid = String(folderJson?.data?.list?.[0]?.id || '')
      } catch {
        fid = ''
      }
      if (!fid) {
        return
      }
    }

    const activePageEl = document.querySelector(
      '.vui_pagenation--item-active, .be-pager-item-active',
    )
    const pn = Number(activePageEl?.textContent?.trim() || '1') || 1
    const key = `${fid}_${pn}_${location.search}`
    if (!force && this.fallbackFetchKeys.has(key)) {
      return
    }
    this.fallbackFetchKeys.add(key)

    try {
      const url = `https://api.bilibili.com/x/v3/fav/resource/list?media_id=${encodeURIComponent(
        fid,
      )}&pn=${pn}&ps=40&keyword=&order=mtime&type=0&tid=0&platform=web&_be_fir=1`
      const json = await getJsonWithCredentials(url)
      if (json?.code === 0 && Array.isArray(json?.data?.medias)) {
        this.handleFavListApiPayload(url, json)
      }
    } catch (err) {
      console.log('兜底拉取收藏夹列表失败:', err)
    }
  }

  private applyLocalSourcesToInvalid(item: FavMediaRecord): void {
    const aidStr = String(item.aid)
    const existing: EnrichmentRecord = { ...(this.enrichmentByAid.get(aidStr) || {}) }

    const snap = this.storage.getSnapshot(aidStr)
    if (snap) {
      if (!existing.title && snap.title) {
        existing.title = snap.title
      }
      if (!existing.cover && snap.cover) {
        existing.cover = toHttps(snap.cover)
      }
      if (!existing.intro && snap.intro) {
        existing.intro = snap.intro
      }
      if (!existing.upperName && snap.upperName) {
        existing.upperName = snap.upperName
      }
      if (!existing.upperMid && snap.upperMid) {
        existing.upperMid = snap.upperMid
      }
      if (!existing.pubTime && snap.pubTime) {
        existing.pubTime = snap.pubTime
      }
      existing.sourceLabel = '本地快照'
      existing.sources = addUniqueSource(existing.sources, '本地快照')
    }

    const cached = this.storage.getResolved(aidStr)
    if (cached) {
      if (cached.title && !existing.title) {
        existing.title = cached.title
      }
      if (cached.cover && !existing.cover) {
        existing.cover = toHttps(cached.cover)
      }
      if (cached.intro && !existing.intro) {
        existing.intro = cached.intro
      }
      if (cached.upperName && !existing.upperName) {
        existing.upperName = cached.upperName
      }
      if (cached.upperMid && !existing.upperMid) {
        existing.upperMid = cached.upperMid
      }
      if (cached.upperFace && !existing.upperFace) {
        existing.upperFace = toHttps(cached.upperFace)
      }
      if (Array.isArray(cached.tags) && cached.tags.length > 0) {
        existing.tags = [...cached.tags]
      }
      if (Array.isArray(cached.pages) && cached.pages.length > 0 && !existing.pages?.length) {
        existing.pages = [...cached.pages]
      }
      if (cached.typename && !existing.typename) {
        existing.typename = cached.typename
      }
      if (cached.pubTime && !existing.pubTime) {
        existing.pubTime = cached.pubTime
      }
      if (cached.videoshot && !existing.videoshot) {
        existing.videoshot = cached.videoshot
      }
      if (cached.waybackUrl && !existing.waybackUrl) {
        existing.waybackUrl = cached.waybackUrl
      }
      if (cached.sourceLabel && !existing.sourceLabel) {
        existing.sourceLabel = cached.sourceLabel
      }
      if (Array.isArray(cached.sources)) {
        for (const s of cached.sources) {
          existing.sources = addUniqueSource(existing.sources, s)
        }
      }
    }

    this.enrichmentByAid.set(aidStr, existing)
  }

  getMergedInfo(item: FavMediaRecord): MergedVideoInfo {
    const enrich = this.enrichmentByAid.get(String(item.aid)) || {}
    let restoredTitle = item.residualTitle || enrich.title || ''
    let sourceLabel = enrich.sourceLabel || ''
    const sources = Array.isArray(enrich.sources) ? [...enrich.sources] : []

    if (!restoredTitle && enrich.pages && enrich.pages.length === 1) {
      const partName = enrich.pages[0]?.part || ''
      if (isMeaningfulPartTitle(partName)) {
        restoredTitle = partName.trim()
        if (!sourceLabel) {
          sourceLabel = '分P推测'
        }
        if (!sources.includes('分P推测')) {
          sources.push('分P推测')
        }
      }
    }

    const restoredCover = item.residualCover || enrich.cover || ''
    const intro = item.intro || enrich.intro || ''
    const upperName = item.upper.name || enrich.upperName || ''
    const upperMid = item.upper.mid || enrich.upperMid || 0
    const upperFace = item.upper.face || enrich.upperFace || ''
    const tags = Array.isArray(enrich.tags) ? enrich.tags : []
    const pages = Array.isArray(enrich.pages) ? enrich.pages : []
    const videoshot = enrich.videoshot || null

    if (!sourceLabel) {
      if (item.residualTitle || item.residualCover) {
        sourceLabel = 'API保留'
      } else if (videoshot) {
        sourceLabel = '预览帧'
      } else if (tags.length > 0) {
        sourceLabel = '残留+标签'
      } else {
        sourceLabel = 'API残留'
      }
    }

    return {
      ...item,
      pubTime: item.pubTime || enrich.pubTime || 0,
      restoredTitle,
      restoredCover,
      intro,
      upperName,
      upperMid,
      upperFace,
      tags,
      pages,
      typename: enrich.typename || '',
      videoshot,
      waybackUrl: enrich.waybackUrl || '',
      sourceLabel,
      sources,
      hasRecoveredTitleOrCover: Boolean(restoredTitle || restoredCover || videoshot),
    }
  }

  private mergeEnrichment(
    aidStr: string,
    patch: Partial<EnrichmentRecord>,
    cacheFlags: Partial<ResolvedCacheEntry> = {},
  ): boolean {
    const prev = this.enrichmentByAid.get(aidStr) || {}
    const next: EnrichmentRecord = { ...prev }
    let changed = false

    const setIfEmpty = <K extends keyof EnrichmentRecord>(key: K, val: EnrichmentRecord[K]) => {
      if (val && !next[key]) {
        next[key] = val
        changed = true
      }
    }

    if (patch.title && !isInvalidTitle(patch.title)) {
      setIfEmpty('title', patch.title.trim())
    }
    if (patch.cover && !isDefaultInvalidCover(patch.cover)) {
      setIfEmpty('cover', toHttps(patch.cover))
    }
    if (patch.intro) {
      setIfEmpty('intro', patch.intro.trim())
    }
    if (patch.upperName) {
      setIfEmpty('upperName', patch.upperName.trim())
    }
    if (patch.upperMid && patch.upperMid > 0) {
      setIfEmpty('upperMid', patch.upperMid)
    }
    if (patch.upperFace) {
      setIfEmpty('upperFace', toHttps(patch.upperFace))
    }
    if (patch.typename) {
      setIfEmpty('typename', patch.typename.trim())
    }
    if (patch.pubTime && patch.pubTime > 0) {
      setIfEmpty('pubTime', patch.pubTime)
    }
    if (patch.waybackUrl) {
      setIfEmpty('waybackUrl', patch.waybackUrl)
    }
    if (patch.videoshot && !next.videoshot) {
      next.videoshot = patch.videoshot
      changed = true
    }
    if (Array.isArray(patch.pages) && patch.pages.length > 0 && !next.pages?.length) {
      next.pages = patch.pages
      changed = true
    }
    if (Array.isArray(patch.tags) && patch.tags.length > 0) {
      const mergedTags = Array.from(new Set([...(next.tags || []), ...patch.tags])).slice(0, 12)
      if (mergedTags.length !== (next.tags || []).length) {
        next.tags = mergedTags
        changed = true
      }
    }
    if (patch.sourceLabel) {
      next.sources = addUniqueSource(next.sources, patch.sourceLabel)
      if (!next.sourceLabel && (patch.title || patch.cover)) {
        next.sourceLabel = patch.sourceLabel
      }
    }

    this.enrichmentByAid.set(aidStr, next)

    const now = Date.now()
    const prevCache = this.storage.getRawResolved(aidStr)
    const hasHit = Boolean(next.title || next.cover || next.pages?.length || next.waybackUrl)
    const mergedCache: ResolvedCacheEntry = {
      ...(prevCache || {}),
      ...next,
      ...cacheFlags,
      hit: hasHit,
      ts: now,
      expiresAt: now + (hasHit ? RESOLVED_HIT_TTL_MS : RESOLVED_MISS_TTL_MS),
    }
    this.storage.setResolved(aidStr, mergedCache)

    if (changed) {
      this.onDataChanged()
    }
    return changed
  }

  private startRecoveryForItems(items: FavMediaRecord[], force: boolean): void {
    if (!this.active || items.length === 0) {
      return
    }

    // 1) 官方残留接口队列 (Tags / Pagelist)
    if (this.options.enableTagsApi || this.options.enablePagelistApi) {
      for (const item of items) {
        const aidStr = String(item.aid)
        const cached = force ? undefined : this.storage.getResolved(aidStr)
        const needTags = this.options.enableTagsApi && (!cached || !cached.tagsChecked)
        const needPagelist = this.options.enablePagelistApi && (!cached || !cached.pagelistChecked)
        if ((needTags || needPagelist) && !this.officialPending.has(aidStr)) {
          this.officialPending.add(aidStr)
          this.officialQueue.push(aidStr)
        }
      }
      this.runOfficialWorker()
    }

    // 2) BiliPlus 极速批量预查 (1 次请求覆盖整页失效视频)
    const needArchiveItems = items.filter(item => {
      const merged = this.getMergedInfo(item)
      const cached = force ? undefined : this.storage.getResolved(String(item.aid))
      if (force) {
        return true
      }
      const needMore = !merged.restoredTitle || !merged.restoredCover || !merged.intro
      const anyUnchecked =
        (this.options.enableBiliPlus && !cached?.bpChecked) ||
        (this.options.enableJijiDown && !cached?.jijiChecked) ||
        (this.options.enableWayback && !cached?.waybackChecked) ||
        (this.options.enableVideoshotFallback && !merged.restoredCover && !cached?.videoshotChecked)
      return needMore && anyUnchecked
    })

    if (needArchiveItems.length === 0) {
      return
    }

    const runBatchThenQueue = async () => {
      if (this.options.enableBiliPlus) {
        const batchAids = needArchiveItems
          .filter(item => {
            const merged = this.getMergedInfo(item)
            return force || !merged.restoredTitle || !merged.restoredCover
          })
          .map(item => String(item.aid))
        if (batchAids.length > 0) {
          await this.queryBiliPlusBatch(batchAids)
        }
      }

      if (!this.active) {
        return
      }
      for (const item of needArchiveItems) {
        const aidStr = String(item.aid)
        if (!this.archivePending.has(aidStr)) {
          this.archivePending.add(aidStr)
          this.archiveQueue.push(aidStr)
        }
      }
      this.runArchiveWorker()
    }

    runBatchThenQueue().catch(err => {
      console.log('归档批量预查异常:', err)
    })
  }

  private async runOfficialWorker(): Promise<void> {
    if (this.officialWorkerRunning) {
      return
    }
    this.officialWorkerRunning = true
    while (this.active && this.officialQueue.length > 0) {
      const aidStr = this.officialQueue.shift()!
      try {
        if (Date.now() < this.biliApiCooldownUntil) {
          break
        }
        const cached = this.storage.getResolved(aidStr)
        if (this.options.enableTagsApi && !cached?.tagsChecked) {
          await this.queryTagsApi(aidStr)
        }
        if (this.active && Date.now() >= this.biliApiCooldownUntil && this.options.enablePagelistApi && !cached?.pagelistChecked) {
          await this.queryPagelistApi(aidStr)
        }
      } finally {
        this.officialPending.delete(aidStr)
      }
      if (this.active && this.officialQueue.length > 0) {
        await sleep(180)
      }
    }
    this.officialWorkerRunning = false
  }

  private async runArchiveWorker(): Promise<void> {
    if (this.archiveWorkerRunning) {
      return
    }
    this.archiveWorkerRunning = true
    while (this.active && this.archiveQueue.length > 0) {
      const aidStr = this.archiveQueue.shift()!
      try {
        await this.runFullArchiveChainForAid(aidStr, false)
      } finally {
        this.archivePending.delete(aidStr)
      }
      if (this.active && this.archiveQueue.length > 0) {
        await sleep(360)
      }
    }
    this.archiveWorkerRunning = false
  }

  private async runFullArchiveChainForAid(aidStr: string, force: boolean): Promise<void> {
    const item = this.mediaByAid.get(aidStr)
    if (!item || !this.active) {
      return
    }

    // 1) BiliPlus 完整详情 (含简介、分区、分P)
    if (this.options.enableBiliPlus) {
      const cached = force ? undefined : this.storage.getResolved(aidStr)
      const merged = this.getMergedInfo(item)
      if (force || (!cached?.bpChecked && (!merged.restoredTitle || !merged.restoredCover || !merged.intro || !merged.pages.length))) {
        await this.queryBiliPlusDetail(aidStr)
      }
    }

    // 2) 唧唧 (JijiDown) 归档查询 (独立于 BiliPlus 的第三方缓存)
    if (this.active && this.options.enableJijiDown) {
      const cached = force ? undefined : this.storage.getResolved(aidStr)
      const merged = this.getMergedInfo(item)
      if (force || (!cached?.jijiChecked && (!merged.restoredTitle || !merged.restoredCover || !merged.intro))) {
        await this.queryJijiDown(aidStr)
      }
    }

    // 3) Wayback Machine (当标题或封面依然缺失时兜底)
    if (this.active && this.options.enableWayback) {
      const cached = force ? undefined : this.storage.getResolved(aidStr)
      const merged = this.getMergedInfo(item)
      if (force || (!cached?.waybackChecked && (!merged.restoredTitle || !merged.restoredCover))) {
        await this.queryWayback(item)
      }
    }

    // 4) 官方 Videoshot 预览帧兜底 (无封面时尝试恢复视频画面帧)
    if (this.active && this.options.enableVideoshotFallback && Date.now() >= this.biliApiCooldownUntil) {
      const cached = force ? undefined : this.storage.getResolved(aidStr)
      const merged = this.getMergedInfo(item)
      if (!merged.restoredCover && !merged.videoshot && (force || !cached?.videoshotChecked)) {
        await this.queryVideoshotApi(aidStr)
      }
    }
  }

  private async queryTagsApi(aidStr: string): Promise<void> {
    const json = await fetchBiliApiJson(`https://api.bilibili.com/x/tag/archive/tags?aid=${aidStr}`)
    if (!json) {
      return
    }
    if (json.code === -412 || json.code === -799) {
      this.biliApiCooldownUntil = Date.now() + 60 * 1000
      return
    }
    if (json.code === 0 && Array.isArray(json.data)) {
      const tags = json.data
        .map((t: any) => (t?.tag_name ? String(t.tag_name).trim() : ''))
        .filter(Boolean)
        .slice(0, 10)
      this.mergeEnrichment(aidStr, { tags }, { tagsChecked: true })
    } else {
      this.mergeEnrichment(aidStr, {}, { tagsChecked: true })
    }
  }

  private async queryPagelistApi(aidStr: string): Promise<void> {
    const json = await fetchBiliApiJson(`https://api.bilibili.com/x/player/pagelist?aid=${aidStr}`)
    if (!json) {
      return
    }
    if (json.code === -412 || json.code === -799) {
      this.biliApiCooldownUntil = Date.now() + 60 * 1000
      return
    }
    if (json.code === 0 && Array.isArray(json.data) && json.data.length > 0) {
      const pages: VideoPagePart[] = json.data.slice(0, 60).map((p: any, idx: number) => ({
        page: Number(p.page || idx + 1),
        part: String(p.part || `P${idx + 1}`),
        cid: Number(p.cid || 0),
        duration: Number(p.duration || 0),
      }))
      this.mergeEnrichment(aidStr, { pages }, { pagelistChecked: true })
    } else {
      this.mergeEnrichment(aidStr, {}, { pagelistChecked: true })
    }
  }

  private async queryVideoshotApi(aidStr: string): Promise<void> {
    const json = await fetchBiliApiJson(
      `https://api.bilibili.com/x/player/videoshot?aid=${aidStr}&index=1`,
    )
    if (!json) {
      return
    }
    if (json.code === -412 || json.code === -799) {
      this.biliApiCooldownUntil = Date.now() + 60 * 1000
      return
    }
    const imgs = Array.isArray(json?.data?.image) ? json.data.image : []
    if (json.code === 0 && imgs.length > 0) {
      const xLen = Math.max(1, Number(json.data.img_x_len || 10))
      const yLen = Math.max(1, Number(json.data.img_y_len || 10))
      const frameCount = Math.min(
        xLen * yLen,
        Array.isArray(json.data.index) && json.data.index.length > 0 ? json.data.index.length : 1,
      )
      const frameIdx = Math.min(Math.floor(frameCount * 0.25), Math.max(0, frameCount - 1))
      const col = frameIdx % xLen
      const row = Math.floor(frameIdx / xLen)
      const posX = xLen > 1 ? Number(((col / (xLen - 1)) * 100).toFixed(4)) : 0
      const posY = yLen > 1 ? Number(((row / (yLen - 1)) * 100).toFixed(4)) : 0
      const preview: VideoshotPreview = {
        imageUrl: toHttps(imgs[0]),
        xLen,
        yLen,
        xSize: Number(json.data.img_x_size || 160),
        ySize: Number(json.data.img_y_size || 90),
        posX,
        posY,
      }
      this.mergeEnrichment(aidStr, { videoshot: preview }, { videoshotChecked: true })
    } else {
      this.mergeEnrichment(aidStr, {}, { videoshotChecked: true })
    }
  }

  private async queryBiliPlusBatch(aids: string[]): Promise<void> {
    const chunkSize = 30
    for (let i = 0; i < aids.length; i += chunkSize) {
      if (!this.active) {
        return
      }
      const chunk = aids.slice(i, i + chunkSize)
      try {
        const json = await monkeyRequestJson<any>(
          `https://hd.biliplus.com/api/aidinfo?aid=${chunk.join(',')}`,
          { Referer: 'https://www.biliplus.com/' },
          8000,
        )
        const map = json?.code === 0 && json.data && typeof json.data === 'object' ? json.data : null
        if (!map) {
          continue
        }
        for (const aidStr of chunk) {
          const entry = map[aidStr]
          if (!entry || typeof entry !== 'object') {
            continue
          }
          const title = !isInvalidTitle(entry.title) ? String(entry.title).trim() : ''
          const cover = !isDefaultInvalidCover(entry.pic) ? toHttps(entry.pic) : ''
          const upperName = entry.author ? String(entry.author).trim() : ''
          const upperMid = Number(entry.mid || 0)
          const pubTime = Number(entry.created || 0)
          if (title || cover) {
            this.mergeEnrichment(aidStr, {
              title,
              cover,
              upperName,
              upperMid,
              pubTime,
              sourceLabel: 'BiliPlus',
            })
          }
        }
      } catch {
        // batch endpoint optional; fall through to detail worker
      }
    }
  }

  private async queryBiliPlusDetail(aidStr: string): Promise<void> {
    let data: any = null
    let networkOk = false
    const pageRef = `https://www.biliplus.com/video/av${aidStr}/`

    try {
      data = await monkeyRequestJson<any>(
        `https://www.biliplus.com/api/view?id=${aidStr}`,
        {
          Referer: pageRef,
          'X-Requested-With': 'XMLHttpRequest',
        },
        8500,
      )
      networkOk = true
    } catch {
      data = null
    }

    if (!data) {
      try {
        const html = await monkeyRequestText(pageRef, {}, 8500)
        networkOk = Boolean(html)
        data = extractViewJsonFromBiliPlusHtml(html)
      } catch {
        data = null
      }
    }

    const isValid =
      data && !data.code && (!isInvalidTitle(data.title) || !isDefaultInvalidCover(data.pic))
    if (isValid) {
      const title = !isInvalidTitle(data.title) ? String(data.title).trim() : ''
      const cover = !isDefaultInvalidCover(data.pic) ? toHttps(data.pic) : ''
      const intro =
        typeof (data.description || data.desc) === 'string'
          ? String(data.description || data.desc).trim()
          : ''
      const upperName = String(data.author || data.owner?.name || '').trim()
      const upperMid = Number(data.mid || data.owner?.mid || 0)
      const typename = String(data.typename || data.tname || '').trim()
      const rawPages = Array.isArray(data.list)
        ? data.list
        : Array.isArray(data.pages)
          ? data.pages
          : []
      const pages: VideoPagePart[] = rawPages.slice(0, 60).map((p: any, idx: number) => ({
        page: Number(p.page || idx + 1),
        part: String(p.part || p.title || `P${idx + 1}`),
        cid: Number(p.cid || 0),
      }))

      this.mergeEnrichment(
        aidStr,
        {
          title,
          cover,
          intro,
          upperName,
          upperMid,
          typename,
          pages,
          sourceLabel: 'BiliPlus',
        },
        { bpChecked: true },
      )
    } else if (networkOk) {
      this.mergeEnrichment(aidStr, {}, { bpChecked: true })
    }
  }

  private async queryJijiDown(aidStr: string): Promise<void> {
    let data: any = null
    try {
      data = await monkeyRequestJson<any>(
        `https://www.jijidown.com/api/v1/video/get_info?id=${aidStr}`,
        { Referer: `https://www.jijidown.com/video/av${aidStr}` },
        8000,
      )
    } catch {
      // 网络失败不写负缓存，方便后续重试
      return
    }

    if (!data || typeof data !== 'object') {
      return
    }
    const rawTitle = typeof data.title === 'string' ? data.title.trim() : ''
    const rawImg = typeof data.img === 'string' ? data.img.trim() : ''
    const rawDesc = typeof data.desc === 'string' ? decodeHtmlEntities(data.desc).trim() : ''
    const isSentinelMiss =
      isInvalidTitle(rawTitle) &&
      (isDefaultInvalidCover(rawImg) || !rawImg) &&
      (rawDesc === '' || rawDesc === 'nam')

    if (isSentinelMiss || data.code === -1) {
      this.mergeEnrichment(aidStr, {}, { jijiChecked: true })
      return
    }

    const title = !isInvalidTitle(rawTitle) ? rawTitle : ''
    const cover = !isDefaultInvalidCover(rawImg) ? toHttps(rawImg) : ''
    const intro = rawDesc && rawDesc !== 'nam' ? rawDesc : ''
    const upObj = data.up && typeof data.up === 'object' ? data.up : {}
    const upperMid = Number(upObj.id > 0 ? upObj.id : data.upid > 0 ? data.upid : 0)
    const upperName = upperMid > 0 && upObj.author ? String(upObj.author).trim() : ''
    const upperFace = upperMid > 0 && upObj.avatar ? toHttps(upObj.avatar) : ''
    const tags = Array.isArray(data.tags)
      ? data.tags
          .map((t: any) => String(t || '').trim())
          .filter(Boolean)
          .slice(0, 10)
      : []
    const typename = data.subsort ? String(data.subsort).trim() : ''

    if (title || cover || intro || tags.length > 0) {
      this.mergeEnrichment(
        aidStr,
        {
          title,
          cover,
          intro,
          upperName,
          upperMid,
          upperFace,
          tags,
          typename,
          sourceLabel: '唧唧',
        },
        { jijiChecked: true },
      )
    } else {
      this.mergeEnrichment(aidStr, {}, { jijiChecked: true })
    }
  }

  private async queryWayback(item: FavMediaRecord): Promise<void> {
    const aidStr = String(item.aid)
    const targets: string[] = []
    if (item.bvid) {
      targets.push(`www.bilibili.com/video/${item.bvid}*`)
    }
    targets.push(`www.bilibili.com/video/av${aidStr}*`)

    let snapshotUrl = ''
    let networkOk = false

    for (const target of targets) {
      try {
        const cdxUrl = `https://web.archive.org/cdx/search/cdx?url=${encodeURIComponent(
          target,
        )}&output=json&limit=1&fl=timestamp,original&filter=statuscode:200`
        const rows = await monkeyRequestJson<any[]>(cdxUrl, {}, 7000)
        networkOk = true
        if (Array.isArray(rows) && rows.length >= 2 && Array.isArray(rows[1])) {
          const [ts, orig] = rows[1]
          if (ts && orig) {
            snapshotUrl = `https://web.archive.org/web/${ts}/${orig}`
            break
          }
        }
      } catch {
        // timeout or unreachable from current network -> do not negative-cache
      }
    }

    if (!snapshotUrl) {
      if (networkOk) {
        this.mergeEnrichment(aidStr, {}, { waybackChecked: true })
      }
      return
    }

    let parsed = { title: '', cover: '', intro: '', upperName: '' }
    try {
      const html = await monkeyRequestText(snapshotUrl, {}, 7500)
      parsed = parseWaybackSnapshotHtml(html)
    } catch {
      // 快照页拉取超时时依然保留可点击的 snapshotUrl
    }

    this.mergeEnrichment(
      aidStr,
      {
        title: parsed.title,
        cover: parsed.cover,
        intro: parsed.intro,
        upperName: parsed.upperName,
        waybackUrl: snapshotUrl,
        sourceLabel: parsed.title || parsed.cover ? 'Wayback' : undefined,
      },
      { waybackChecked: true },
    )
  }

  async forceRequeryAid(aidStr: string): Promise<MergedVideoInfo | null> {
    const item = this.mediaByAid.get(aidStr)
    if (!item) {
      return null
    }
    this.storage.deleteResolved(aidStr)
    this.commentsCache.delete(aidStr)
    this.reuploadCache.delete(aidStr)

    if (this.options.enableTagsApi) {
      await this.queryTagsApi(aidStr)
    }
    if (this.options.enablePagelistApi) {
      await this.queryPagelistApi(aidStr)
    }
    if (this.options.enableBiliPlus) {
      await this.queryBiliPlusBatch([aidStr])
    }
    await this.runFullArchiveChainForAid(aidStr, true)
    return this.getMergedInfo(item)
  }

  requeryCurrentPage(): number {
    const invalidItems = this.currentMedias.filter(m => m.isInvalid)
    for (const item of invalidItems) {
      this.storage.deleteResolved(String(item.aid))
    }
    this.startRecoveryForItems(invalidItems, true)
    return invalidItems.length
  }

  async fetchCommentsForAid(aidStr: string, force = false): Promise<CommentsFetchResult> {
    if (!force && this.commentsCache.has(aidStr)) {
      return this.commentsCache.get(aidStr)!
    }
    const json = await fetchBiliApiJson<any>(
      `https://api.bilibili.com/x/v2/reply?type=1&oid=${aidStr}&pn=1&ps=10&sort=2`,
    )
    if (!json) {
      return {
        status: 'error',
        code: -1,
        message: '评论接口请求失败',
        total: 0,
        items: [],
      }
    }
    if (json.code === 12002) {
      const closed: CommentsFetchResult = {
        status: 'closed',
        code: 12002,
        message: '该稿件评论区已关闭',
        total: 0,
        items: [],
      }
      this.commentsCache.set(aidStr, closed)
      return closed
    }
    if (json.code !== 0) {
      return {
        status: 'error',
        code: Number(json.code || -1),
        message: String(json.message || '无法读取评论'),
        total: 0,
        items: [],
      }
    }

    const rawList: any[] = [
      ...(Array.isArray(json.data?.hots) ? json.data.hots : []),
      ...(Array.isArray(json.data?.replies) ? json.data.replies : []),
    ]
    const seen = new Set<string>()
    const items: CommentPreview[] = []
    for (const r of rawList) {
      const rpid = String(r?.rpid_str || r?.rpid || '')
      if (!rpid || seen.has(rpid)) {
        continue
      }
      seen.add(rpid)
      items.push({
        rpid,
        uname: String(r?.member?.uname || '未知用户'),
        mid: Number(r?.member?.mid || 0),
        message: String(r?.content?.message || '').trim(),
        like: Number(r?.like || 0),
        ctime: Number(r?.ctime || 0),
        rcount: Number(r?.rcount || 0),
      })
      if (items.length >= 8) {
        break
      }
    }

    const total = Number(json.data?.page?.acount || json.data?.page?.count || items.length)
    const result: CommentsFetchResult = {
      status: items.length > 0 ? 'ok' : 'empty',
      code: 0,
      message: items.length > 0 ? '' : '该稿件暂无残留评论',
      total,
      items,
    }
    this.commentsCache.set(aidStr, result)
    return result
  }

  async searchReuploadsForInfo(info: MergedVideoInfo, force = false): Promise<ReuploadSearchResult> {
    const aidStr = String(info.aid)
    if (!force && this.reuploadCache.has(aidStr)) {
      return this.reuploadCache.get(aidStr)!
    }

    const queries: Array<{ keyword: string; reason: string }> = []
    if (info.restoredTitle) {
      const kw = cleanSearchKeyword(info.restoredTitle, 38)
      if (kw.length >= 3) {
        queries.push({ keyword: kw, reason: '匹配原标题' })
      }
    }
    if (info.bvid) {
      queries.push({ keyword: info.bvid, reason: '提及原BV号' })
    }
    if (queries.length < 2 && info.aid) {
      queries.push({ keyword: `av${info.aid}`, reason: '提及原AV号' })
    }
    if (queries.length < 2 && info.upperName && info.tags.length > 0) {
      queries.push({
        keyword: cleanSearchKeyword(`${info.upperName} ${info.tags.slice(0, 2).join(' ')}`, 36),
        reason: 'UP+标签线索',
      })
    }

    const seenAid = new Set<number>([info.aid])
    const candidates: ReuploadCandidate[] = []
    const queryUsed: string[] = []
    let anySuccess = false

    for (const q of queries.slice(0, 2)) {
      if (!q.keyword) {
        continue
      }
      queryUsed.push(q.keyword)
      const url = `https://api.bilibili.com/x/web-interface/search/type?search_type=video&page=1&page_size=8&keyword=${encodeURIComponent(
        q.keyword,
      )}`
      const json = await fetchBiliApiJson<any>(url)
      if (!json || json.code !== 0) {
        continue
      }
      anySuccess = true
      const rows = Array.isArray(json.data?.result) ? json.data.result : []
      for (const row of rows) {
        const aid = Number(row?.aid || 0)
        const bvid = String(row?.bvid || '').trim()
        if (!aid || !bvid || seenAid.has(aid)) {
          continue
        }
        seenAid.add(aid)
        candidates.push({
          aid,
          bvid,
          title: stripHtmlTags(String(row?.title || '')),
          author: String(row?.author || ''),
          mid: Number(row?.mid || 0),
          pic: toHttps(row?.pic || ''),
          duration: String(row?.duration || ''),
          play: Number(row?.play || 0),
          pubdate: Number(row?.pubdate || 0),
          matchReason: q.reason,
        })
        if (candidates.length >= 8) {
          break
        }
      }
      if (candidates.length >= 8) {
        break
      }
      await sleep(180)
    }

    const result: ReuploadSearchResult = !anySuccess
      ? {
          status: 'error',
          queryUsed,
          items: [],
          message: '站内补档搜索接口暂时不可用，可使用下方站外搜索入口',
        }
      : {
          status: candidates.length > 0 ? 'ok' : 'empty',
          queryUsed,
          items: candidates,
          message: candidates.length > 0 ? '' : '未检索到明显关联的站内补档视频',
        }

    this.reuploadCache.set(aidStr, result)
    return result
  }

  buildExportMarkdown(): string {
    const invalidList = this.currentMedias.filter(m => m.isInvalid).map(m => this.getMergedInfo(m))
    const folderTitle = this.currentFolderInfo?.title || '未命名收藏夹'
    const lines = [
      `# 收藏夹失效视频汇总 - ${folderTitle}`,
      '',
      `- 导出时间：${new Date().toLocaleString()}`,
      `- 本页失效视频数：${invalidList.length}`,
      '',
    ]

    invalidList.forEach((info, idx) => {
      lines.push(
        `## ${idx + 1}. ${info.restoredTitle || `已失效视频 (${info.bvid || `av${info.aid}`})`}`,
      )
      lines.push(`- **AV / BV**：av${info.aid} / ${info.bvid || '无'}`)
      lines.push(`- **信息来源**：${info.sourceLabel}`)
      lines.push(
        `- **UP主**：${info.upperName || '未知'}${info.upperMid ? ` (https://space.bilibili.com/${info.upperMid})` : ''}`,
      )
      lines.push(`- **失效状态**：${describeAttr(info.attr)}`)
      lines.push(`- **时长 / 分P**：${formatDuration(info.duration)} (${info.page}P)`)
      lines.push(
        `- **收藏时间 / 投稿时间**：${formatTime(info.favTime)} / ${formatTime(info.pubTime)}`,
      )
      lines.push(
        `- **残留统计**：播放 ${formatCount(info.cntInfo.play)} · 弹幕 ${formatCount(info.cntInfo.danmaku)} · 收藏 ${formatCount(info.cntInfo.collect)}`,
      )
      if (info.tags.length > 0) {
        lines.push(`- **残留标签**：${info.tags.join(' / ')}`)
      }
      if (info.restoredCover) {
        lines.push(`- **封面链接**：${info.restoredCover}`)
      }
      lines.push(`- **BiliPlus 归档**：https://www.biliplus.com/video/av${info.aid}/`)
      lines.push(`- **唧唧归档**：https://www.jijidown.com/video/av${info.aid}`)
      if (info.waybackUrl) {
        lines.push(`- **Wayback 快照**：${info.waybackUrl}`)
      }
      if (info.intro) {
        lines.push(`- **简介**：\n\n> ${info.intro.replace(/\n/g, '\n> ')}`)
      }
      lines.push('')
    })

    return lines.join('\n')
  }

  buildExportJson(): string {
    const invalidList = this.currentMedias.filter(m => m.isInvalid).map(m => this.getMergedInfo(m))
    return JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        folder: this.currentFolderInfo,
        count: invalidList.length,
        items: invalidList,
      },
      null,
      2,
    )
  }
}
