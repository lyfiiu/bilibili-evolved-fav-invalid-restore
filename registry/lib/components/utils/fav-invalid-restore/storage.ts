import { ResolvedCacheEntry, SnapshotRecord } from './types'

const SNAPSHOT_STORAGE_KEY = 'be_fav_invalid_snapshots_v1'
const RESOLVED_STORAGE_KEY = 'be_fav_invalid_resolved_v1'
const MAX_CACHE_ENTRIES = 2500

export const RESOLVED_HIT_TTL_MS = 14 * 24 * 3600 * 1000
export const RESOLVED_MISS_TTL_MS = 12 * 3600 * 1000

const readStorageObject = <T>(key: string): Record<string, T> => {
  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) {
      return {}
    }
    const parsed = JSON.parse(raw)
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, T>
    }
  } catch {
    // ignore storage read error
  }
  return {}
}

const writeStorageObject = (key: string, data: Record<string, unknown>): void => {
  try {
    window.localStorage.setItem(key, JSON.stringify(data))
  } catch {
    // ignore quota error
  }
}

export class LocalRestoreStorage {
  private snapshots: Record<string, SnapshotRecord>
  private resolvedCache: Record<string, ResolvedCacheEntry>
  private maxSnapshots = 3000
  private flushTimer: number | null = null
  private snapshotsDirty = false
  private cacheDirty = false

  constructor() {
    this.snapshots = readStorageObject<SnapshotRecord>(SNAPSHOT_STORAGE_KEY)
    this.resolvedCache = readStorageObject<ResolvedCacheEntry>(RESOLVED_STORAGE_KEY)
  }

  setMaxSnapshots(limit: number): void {
    this.maxSnapshots = Math.max(500, Math.min(5000, Number(limit) || 3000))
  }

  getSnapshot(aid: string): SnapshotRecord | undefined {
    return this.snapshots[aid]
  }

  getSnapshotCount(): number {
    return Object.keys(this.snapshots).length
  }

  getAllSnapshots(): Record<string, SnapshotRecord> {
    return { ...this.snapshots }
  }

  upsertSnapshot(record: SnapshotRecord): boolean {
    const aidStr = String(record.aid)
    if (!record.aid || !record.title) {
      return false
    }
    const prev = this.snapshots[aidStr]
    const now = record.ts || Date.now()
    if (
      prev &&
      now - (prev.ts || 0) <= 24 * 3600 * 1000 &&
      prev.title === record.title &&
      prev.cover === record.cover
    ) {
      return false
    }
    this.snapshots[aidStr] = { ...record, ts: now }
    this.snapshotsDirty = true
    this.scheduleFlush()
    return true
  }

  importSnapshots(raw: Record<string, any>): number {
    let added = 0
    if (!raw || typeof raw !== 'object') {
      return 0
    }
    const source = raw.snapshots && typeof raw.snapshots === 'object' ? raw.snapshots : raw
    for (const [k, v] of Object.entries(source)) {
      if (!v || typeof v !== 'object') {
        continue
      }
      const item = v as Partial<SnapshotRecord>
      const aid = Number(item.aid || k)
      if (!aid || !item.title) {
        continue
      }
      this.snapshots[String(aid)] = {
        aid,
        bvid: String(item.bvid || ''),
        title: String(item.title),
        cover: String(item.cover || ''),
        intro: String(item.intro || ''),
        upperName: String(item.upperName || ''),
        upperMid: Number(item.upperMid || 0),
        duration: Number(item.duration || 0),
        page: Number(item.page || 1),
        pubTime: Number(item.pubTime || 0),
        ts: Number(item.ts || Date.now()),
      }
      added += 1
    }
    if (added > 0) {
      this.snapshotsDirty = true
      this.flushSync()
    }
    return added
  }

  getResolved(aid: string): ResolvedCacheEntry | undefined {
    const entry = this.resolvedCache[aid]
    if (!entry) {
      return undefined
    }
    if (entry.expiresAt && entry.expiresAt <= Date.now()) {
      return undefined
    }
    return entry
  }

  getRawResolved(aid: string): ResolvedCacheEntry | undefined {
    return this.resolvedCache[aid]
  }

  getCacheCount(): number {
    return Object.keys(this.resolvedCache).length
  }

  setResolved(aid: string, entry: ResolvedCacheEntry): void {
    this.resolvedCache[aid] = entry
    this.cacheDirty = true
    this.scheduleFlush()
  }

  deleteResolved(aid: string): void {
    if (this.resolvedCache[aid]) {
      delete this.resolvedCache[aid]
      this.cacheDirty = true
      this.scheduleFlush()
    }
  }

  clearResolvedCache(): void {
    this.resolvedCache = {}
    this.cacheDirty = true
    this.flushSync()
  }

  private scheduleFlush(): void {
    if (this.flushTimer !== null) {
      return
    }
    this.flushTimer = window.setTimeout(() => {
      this.flushTimer = null
      this.flushSync()
    }, 600)
  }

  flushSync(): void {
    if (this.flushTimer !== null) {
      window.clearTimeout(this.flushTimer)
      this.flushTimer = null
    }
    if (this.snapshotsDirty) {
      const keys = Object.keys(this.snapshots)
      if (keys.length > this.maxSnapshots) {
        keys.sort((a, b) => (this.snapshots[a]?.ts || 0) - (this.snapshots[b]?.ts || 0))
        const removeCount = keys.length - this.maxSnapshots
        for (let i = 0; i < removeCount; i++) {
          delete this.snapshots[keys[i]]
        }
      }
      writeStorageObject(SNAPSHOT_STORAGE_KEY, this.snapshots)
      this.snapshotsDirty = false
    }
    if (this.cacheDirty) {
      const keys = Object.keys(this.resolvedCache)
      if (keys.length > MAX_CACHE_ENTRIES) {
        keys.sort((a, b) => (this.resolvedCache[a]?.ts || 0) - (this.resolvedCache[b]?.ts || 0))
        const removeCount = keys.length - MAX_CACHE_ENTRIES
        for (let i = 0; i < removeCount; i++) {
          delete this.resolvedCache[keys[i]]
        }
      }
      writeStorageObject(RESOLVED_STORAGE_KEY, this.resolvedCache)
      this.cacheDirty = false
    }
  }
}
