export interface VideoPagePart {
  page: number
  part: string
  cid: number
  duration?: number
}

export interface VideoshotPreview {
  imageUrl: string
  xLen: number
  yLen: number
  xSize: number
  ySize: number
  posX: number
  posY: number
}

export interface CommentPreview {
  rpid: string
  uname: string
  mid: number
  message: string
  like: number
  ctime: number
  rcount: number
}

export interface CommentsFetchResult {
  status: 'ok' | 'closed' | 'empty' | 'error'
  code: number
  message: string
  total: number
  items: CommentPreview[]
}

export interface ReuploadCandidate {
  aid: number
  bvid: string
  title: string
  author: string
  mid: number
  pic: string
  duration: string
  play: number
  pubdate: number
  matchReason: string
}

export interface ReuploadSearchResult {
  status: 'ok' | 'empty' | 'error'
  queryUsed: string[]
  items: ReuploadCandidate[]
  message?: string
}

export interface FavFolderInfo {
  id: number
  fid?: number
  mid?: number
  title?: string
  media_count?: number
}

export interface FavQuery {
  url: string
  pathname: string
  mediaId: string
  pn: number
  ps: number
  order: string
  tid: string
  keyword: string
  type: string
}

export interface FavMediaRecord {
  aid: number
  bvid: string
  type: number
  attr: number
  isInvalid: boolean
  residualTitle: string
  residualCover: string
  intro: string
  upper: {
    mid: number
    name: string
    face: string
  }
  duration: number
  page: number
  favTime: number
  pubTime: number
  firstCid: number
  cntInfo: {
    play: number
    collect: number
    danmaku: number
  }
}

export interface SnapshotRecord {
  aid: number
  bvid: string
  title: string
  cover: string
  intro: string
  upperName: string
  upperMid: number
  duration: number
  page: number
  pubTime: number
  ts: number
}

export interface EnrichmentRecord {
  title?: string
  cover?: string
  intro?: string
  upperName?: string
  upperMid?: number
  upperFace?: string
  tags?: string[]
  pages?: VideoPagePart[]
  typename?: string
  pubTime?: number
  videoshot?: VideoshotPreview | null
  waybackUrl?: string
  sourceLabel?: string
  sources?: string[]
}

export interface ResolvedCacheEntry extends EnrichmentRecord {
  hit: boolean
  bpChecked?: boolean
  jijiChecked?: boolean
  waybackChecked?: boolean
  tagsChecked?: boolean
  pagelistChecked?: boolean
  videoshotChecked?: boolean
  ts: number
  expiresAt: number
}

export interface MergedVideoInfo extends FavMediaRecord {
  restoredTitle: string
  restoredCover: string
  upperName: string
  upperMid: number
  upperFace: string
  tags: string[]
  pages: VideoPagePart[]
  typename: string
  videoshot: VideoshotPreview | null
  waybackUrl: string
  sourceLabel: string
  sources: string[]
  hasRecoveredTitleOrCover: boolean
}

export interface RecoveryStats {
  totalOnPage: number
  invalidOnPage: number
  recoveredOnPage: number
  snapshotCount: number
  cacheCount: number
  folderTitle: string
}
