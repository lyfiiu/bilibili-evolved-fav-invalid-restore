(() => {
  'use strict'

  const { defineComponentMetadata, defineOptionsMetadata } = coreApis.componentApis.define
  const { getJsonWithCredentials, monkey } = coreApis.ajax
  const { DownloadPackage } = coreApis.download
  const { pickFile } = coreApis.filePicker
  const { childListSubtree, urlChange } = coreApis.observer
  const { addComponentListener, getComponentSettings, removeComponentListener } = coreApis.settings
  const { select } = coreApis.spinQuery
  const { Toast } = coreApis.toast
  const { getNumberValidator } = coreApis.utils
  const { useScopedConsole } = coreApis.utils.log
  const { spaceFavoriteListUrls } = coreApis.utils.urls

  const componentName = 'favInvalidRestore'
  const displayName = '收藏夹失效视频修复'
  const logger = useScopedConsole(displayName)

  const options = defineOptionsMetadata({
    autoSnapshot: {
      displayName: '浏览时自动备份正常视频快照',
      defaultValue: true,
    },
    maxSnapshots: {
      displayName: '本地快照最大条数',
      defaultValue: 3000,
      slider: {
        min: 500,
        max: 5000,
        step: 500,
      },
      validator: getNumberValidator(500, 5000),
    },
    enableBiliPlus: {
      displayName: '启用 BiliPlus 归档查询',
      defaultValue: true,
    },
    enableJijiDown: {
      displayName: '启用 唧唧(JijiDown) 归档查询',
      defaultValue: true,
    },
    enableWayback: {
      displayName: '启用 Wayback Machine 快照回查',
      defaultValue: true,
    },
    enableTagsApi: {
      displayName: '查询残留视频标签 (Tags)',
      defaultValue: true,
    },
    enablePagelistApi: {
      displayName: '查询分P列表与标题线索',
      defaultValue: true,
    },
    enableVideoshotFallback: {
      displayName: '无封面时尝试加载预览帧 (Videoshot)',
      defaultValue: true,
    },
    autoLoadCommentsAndReuploads: {
      displayName: '打开详情时自动加载评论与站内补档',
      defaultValue: true,
    },
    showFloatingButton: {
      displayName: '显示右下角失效视频管理悬浮条',
      defaultValue: true,
    },
  })

  const DEFAULT_INVALID_COVER_HASH = 'be27fd62c99036dce67efface486fb0a88ffed06'
  const SNAPSHOT_STORAGE_KEY = 'be_fav_invalid_snapshots_v1'
  const RESOLVED_STORAGE_KEY = 'be_fav_invalid_resolved_v1'
  const MAX_CACHE_ENTRIES = 2500
  const RESOLVED_HIT_TTL_MS = 14 * 24 * 3600 * 1000
  const RESOLVED_MISS_TTL_MS = 12 * 3600 * 1000
  const GENERIC_PART_RE = /^(?:p?\d+|part\s*\d+|video|clip|untitled|未命名|新建视频|视频)$/i

  const DOM_STYLE = `
.be-fir-restored-title {
  color: inherit;
  cursor: pointer;
}
.be-fir-cover-overlay {
  position: absolute;
  inset: 0;
  z-index: 6;
  overflow: hidden;
  border-radius: inherit;
  cursor: pointer;
  background: linear-gradient(135deg, #1b2234 0%, #26314a 100%);
  user-select: none;
}
.be-fir-cover-img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.be-fir-videoshot-preview {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  background-repeat: no-repeat;
  background-position: 0 0;
}
.be-fir-residual-cover {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 4px;
  padding: 24px 10px 22px;
  box-sizing: border-box;
  color: #e6ecf8;
  font-size: 12px;
  line-height: 1.4;
}
.be-fir-residual-id {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11px;
  color: #8cc8ff;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.be-fir-residual-tags {
  font-size: 11px;
  color: #ffd089;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.be-fir-residual-intro {
  font-size: 11px;
  color: rgba(235, 241, 252, 0.88);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.be-fir-hover-hint {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  padding: 20px 8px 6px;
  background: linear-gradient(to top, rgba(0, 0, 0, 0.78), rgba(0, 0, 0, 0));
  color: #ffffff;
  font-size: 11px;
  line-height: 1.35;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  opacity: 0;
  transition: opacity 0.18s ease;
  pointer-events: none;
}
.be-fir-cover-overlay:hover .be-fir-hover-hint {
  opacity: 1;
}
.be-fir-badge {
  position: absolute;
  top: 6px;
  left: 6px;
  padding: 1px 6px;
  border-radius: 4px;
  font-size: 11px;
  line-height: 18px;
  font-weight: 500;
  color: #ffffff;
  pointer-events: none;
}
.be-fir-badge-ok {
  background: rgba(0, 161, 214, 0.9);
}
.be-fir-badge-residual {
  background: rgba(242, 133, 0, 0.9);
}
.be-fir-detail-trigger {
  position: absolute;
  top: 6px;
  right: 6px;
  padding: 1px 7px;
  border: 1px solid rgba(255, 255, 255, 0.35);
  border-radius: 4px;
  background: rgba(0, 0, 0, 0.62);
  color: #ffffff;
  font-size: 11px;
  line-height: 18px;
  cursor: pointer;
  transition: background 0.15s ease;
}
.be-fir-detail-trigger:hover {
  background: rgba(0, 161, 214, 0.92);
  border-color: transparent;
}
.be-fir-duration-tag {
  position: absolute;
  right: 6px;
  bottom: 6px;
  padding: 1px 5px;
  border-radius: 4px;
  background: rgba(0, 0, 0, 0.65);
  color: #ffffff;
  font-size: 11px;
  line-height: 16px;
  pointer-events: none;
}
.be-fir-floating-btn {
  position: fixed;
  right: 76px;
  bottom: 18px;
  z-index: 999;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 7px 12px;
  border-radius: 999px;
  border: 1px solid var(--be-color-card-border, #e3e5e7);
  background: var(--be-color-panel-bg, #ffffff);
  color: var(--be-color-text-title, #18191c);
  font-size: 12px;
  line-height: 1.2;
  cursor: pointer;
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.12);
  transition: transform 0.15s ease, box-shadow 0.15s ease;
}
.be-fir-floating-btn:hover {
  transform: translateY(-1px);
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.18);
}
.be-fir-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #fb7299;
  flex-shrink: 0;
}
.be-fir-dot-idle {
  background: #00a1d6;
}
.be-fir-modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 100020;
  background: rgba(0, 0, 0, 0.56);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  box-sizing: border-box;
}
.be-fir-modal {
  width: min(820px, 95vw);
  max-height: 88vh;
  display: flex;
  flex-direction: column;
  border-radius: 12px;
  border: 1px solid var(--be-color-card-border, #e3e5e7);
  background: var(--be-color-popup-bg, #ffffff);
  color: var(--be-color-text-content, #222222);
  box-shadow: 0 18px 48px rgba(0, 0, 0, 0.32);
  overflow: hidden;
  font-size: 13px;
}
.be-fir-control-modal {
  width: min(620px, 94vw);
}
.be-fir-modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 18px;
  border-bottom: 1px solid var(--be-color-card-border, #e3e5e7);
  background: var(--be-color-panel-bg, #f6f7f8);
}
.be-fir-modal-title-wrap {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
.be-fir-modal-heading {
  font-size: 15px;
  font-weight: 600;
  color: var(--be-color-text-title, #18191c);
}
.be-fir-pill-status {
  padding: 2px 8px;
  border-radius: 999px;
  background: #00a1d6;
  color: #ffffff;
  font-size: 11px;
  font-weight: 500;
}
.be-fir-close-btn {
  width: 28px;
  height: 28px;
  border: 1px solid var(--be-color-card-border, #dcdfe6);
  border-radius: 6px;
  background: var(--be-color-button-bg, transparent);
  color: var(--be-color-text-title, #18191c);
  font-size: 18px;
  line-height: 1;
  cursor: pointer;
}
.be-fir-close-btn:hover {
  background: var(--be-color-tag-bg-hover, rgba(0, 0, 0, 0.06));
}
.be-fir-modal-body {
  padding: 16px 18px 20px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.be-fir-detail-hero {
  display: grid;
  grid-template-columns: 240px minmax(0, 1fr);
  gap: 16px;
  align-items: start;
}
@media (max-width: 680px) {
  .be-fir-detail-hero {
    grid-template-columns: 1fr;
  }
}
.be-fir-detail-cover-wrap {
  position: relative;
  width: 100%;
  aspect-ratio: 16 / 10;
  border-radius: 8px;
  overflow: hidden;
  border: 1px solid var(--be-color-card-border, #e3e5e7);
  background: #1b2234;
}
.be-fir-detail-cover {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.be-fir-detail-videoshot {
  width: 100%;
  height: 100%;
  background-repeat: no-repeat;
  background-position: 0 0;
}
.be-fir-detail-cover-empty {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  color: #cbd5e1;
  font-size: 12px;
  text-align: center;
  gap: 4px;
}
.be-fir-cover-actions {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  display: flex;
  justify-content: center;
  gap: 8px;
  padding: 5px 8px;
  background: rgba(0, 0, 0, 0.68);
  font-size: 11px;
  color: #ffffff;
}
.be-fir-cover-actions a,
.be-fir-cover-actions button {
  color: #8cc8ff;
  background: transparent;
  border: none;
  padding: 0;
  cursor: pointer;
  font-size: 11px;
  text-decoration: none;
}
.be-fir-cover-actions a:hover,
.be-fir-cover-actions button:hover {
  text-decoration: underline;
}
.be-fir-detail-video-title {
  font-size: 16px;
  font-weight: 600;
  line-height: 1.45;
  color: var(--be-color-text-title, #18191c);
  margin-bottom: 10px;
  word-break: break-word;
}
.be-fir-kv-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
  gap: 6px 12px;
  font-size: 12px;
  line-height: 1.5;
}
.be-fir-kv-grid a {
  color: #00a1d6;
  text-decoration: none;
}
.be-fir-kv-grid a:hover {
  text-decoration: underline;
}
.be-fir-kv-grid code {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
}
.be-fir-k {
  color: var(--be-color-text-placeholder, #757575);
}
.be-fir-inline-copy {
  padding: 1px 7px;
  border-radius: 4px;
  border: 1px solid var(--be-color-card-border, #d0d5dd);
  background: var(--be-color-button-bg, transparent);
  color: var(--be-color-text-content, #333333);
  font-size: 11px;
  cursor: pointer;
}
.be-fir-inline-copy:hover {
  background: var(--be-color-tag-bg-hover, rgba(0, 0, 0, 0.06));
}
.be-fir-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.be-fir-section-title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 13px;
  font-weight: 600;
  color: var(--be-color-text-title, #18191c);
}
.be-fir-tags-wrap {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.be-fir-tag-chip {
  padding: 2px 9px;
  border-radius: 999px;
  border: 1px solid var(--be-color-card-border, #e3e5e7);
  background: var(--be-color-card-bg, #f6f7f8);
  color: var(--be-color-text-content, #333333);
  font-size: 12px;
}
.be-fir-intro-box {
  margin: 0;
  padding: 10px 12px;
  border-radius: 8px;
  border: 1px solid var(--be-color-card-border, #e3e5e7);
  background: var(--be-color-card-bg, #f6f7f8);
  color: var(--be-color-text-content, #333333);
  font-family: inherit;
  font-size: 12px;
  line-height: 1.55;
  white-space: pre-wrap;
  word-break: break-word;
  max-height: 150px;
  overflow-y: auto;
}
.be-fir-pages-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-height: 140px;
  overflow-y: auto;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid var(--be-color-card-border, #e3e5e7);
  background: var(--be-color-card-bg, #f6f7f8);
}
.be-fir-page-item {
  font-size: 12px;
  line-height: 1.45;
  color: var(--be-color-text-content, #333333);
}
.be-fir-async-box {
  padding: 10px 12px;
  border-radius: 8px;
  border: 1px solid var(--be-color-card-border, #e3e5e7);
  background: var(--be-color-card-bg, #f6f7f8);
}
.be-fir-muted-tip {
  font-size: 12px;
  color: var(--be-color-text-placeholder, #757575);
  line-height: 1.5;
}
.be-fir-reupload-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
  gap: 10px;
}
.be-fir-reupload-card {
  display: flex;
  flex-direction: column;
  border-radius: 8px;
  overflow: hidden;
  border: 1px solid var(--be-color-card-border, #e3e5e7);
  background: var(--be-color-panel-bg, #ffffff);
  text-decoration: none;
  color: inherit;
  transition: border-color 0.15s ease;
}
.be-fir-reupload-card:hover {
  border-color: #00a1d6;
}
.be-fir-reupload-thumb {
  position: relative;
  width: 100%;
  aspect-ratio: 16 / 9;
  background: #1e293b;
  overflow: hidden;
}
.be-fir-reupload-thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.be-fir-reupload-reason {
  position: absolute;
  top: 4px;
  left: 4px;
  padding: 1px 5px;
  border-radius: 4px;
  background: rgba(0, 161, 214, 0.88);
  color: #ffffff;
  font-size: 10px;
}
.be-fir-reupload-dur {
  position: absolute;
  right: 4px;
  bottom: 4px;
  padding: 1px 4px;
  border-radius: 4px;
  background: rgba(0, 0, 0, 0.7);
  color: #ffffff;
  font-size: 10px;
}
.be-fir-reupload-info {
  padding: 7px 8px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.be-fir-reupload-title {
  font-size: 12px;
  font-weight: 500;
  line-height: 1.35;
  color: var(--be-color-text-title, #18191c);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.be-fir-reupload-sub {
  font-size: 11px;
  color: var(--be-color-text-placeholder, #757575);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.be-fir-comments-summary {
  font-size: 12px;
  color: var(--be-color-text-placeholder, #757575);
  margin-bottom: 8px;
}
.be-fir-comments-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: 220px;
  overflow-y: auto;
}
.be-fir-comment-item {
  padding: 8px 10px;
  border-radius: 6px;
  border: 1px solid var(--be-color-card-border, #e3e5e7);
  background: var(--be-color-panel-bg, #ffffff);
}
.be-fir-comment-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  font-size: 11px;
  color: var(--be-color-text-placeholder, #757575);
  margin-bottom: 4px;
}
.be-fir-comment-head a {
  color: #00a1d6;
  font-weight: 500;
  text-decoration: none;
}
.be-fir-comment-body {
  font-size: 12px;
  line-height: 1.5;
  color: var(--be-color-text-content, #222222);
  white-space: pre-wrap;
  word-break: break-word;
}
.be-fir-actions-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.be-fir-action-link,
.be-fir-action-btn,
.be-fir-action-btn-secondary {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 6px 12px;
  border-radius: 6px;
  font-size: 12px;
  line-height: 1.25;
  cursor: pointer;
  text-decoration: none;
  transition: opacity 0.15s ease, background 0.15s ease;
}
.be-fir-action-link,
.be-fir-action-btn-secondary {
  border: 1px solid var(--be-color-card-border, #d0d5dd);
  background: var(--be-color-button-bg, transparent);
  color: var(--be-color-text-title, #18191c);
}
.be-fir-action-link:hover,
.be-fir-action-btn-secondary:hover {
  background: var(--be-color-tag-bg-hover, rgba(0, 0, 0, 0.06));
}
.be-fir-action-btn {
  border: none;
  background: #00a1d6;
  color: #ffffff;
}
.be-fir-action-btn:hover {
  opacity: 0.9;
}
.be-fir-action-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}
.be-fir-stats-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
}
@media (max-width: 520px) {
  .be-fir-stats-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
.be-fir-stat-card {
  padding: 12px 10px;
  border-radius: 8px;
  border: 1px solid var(--be-color-card-border, #e3e5e7);
  background: var(--be-color-card-bg, #f6f7f8);
  text-align: center;
}
.be-fir-stat-num {
  font-size: 20px;
  font-weight: 700;
  color: #00a1d6;
  line-height: 1.2;
}
.be-fir-stat-label {
  margin-top: 4px;
  font-size: 11px;
  color: var(--be-color-text-placeholder, #757575);
}
`

  const toHttps = url => {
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

  const buildCoverCandidates = coverUrl => {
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

  const isDefaultInvalidCover = url => {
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

  const isInvalidTitle = title => {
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

  const isInvalidMedia = m => {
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

  const describeAttr = attr => {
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

  const formatDuration = seconds => {
    const s = Number(seconds)
    if (!Number.isFinite(s) || s <= 0) {
      return '--:--'
    }
    const h = Math.floor(s / 3600)
    const m = Math.floor((s % 3600) / 60)
    const sec = Math.floor(s % 60)
    const pad = n => String(n).padStart(2, '0')
    return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`
  }

  const formatTime = unixSec => {
    const t = Number(unixSec)
    if (!Number.isFinite(t) || t <= 0) {
      return '未知'
    }
    const d = new Date(t * 1000)
    const pad = n => String(n).padStart(2, '0')
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
  }

  const formatCount = n => {
    const v = Number(n)
    if (!Number.isFinite(v) || v < 0) {
      return '-'
    }
    if (v >= 10000) {
      return `${(v / 10000).toFixed(1)}万`
    }
    return String(v)
  }

  const escapeHtml = str =>
    String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;')

  const decodeHtmlEntities = str => {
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

  const stripHtmlTags = str => {
    if (!str) {
      return ''
    }
    return decodeHtmlEntities(str.replace(/<[^>]+>/g, '')).trim()
  }

  const cleanSearchKeyword = (raw, maxLen = 40) => {
    if (!raw) {
      return ''
    }
    return raw
      .replace(/[\r\n\t]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, maxLen)
      .trim()
  }

  const extractIdFromHref = href => {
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

  const isFavlistPage = () =>
    location.hostname === 'space.bilibili.com' && location.pathname.includes('/favlist')

  const buildDisplayTitle = info => {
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

  const copyText = async (text, label = '内容') => {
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
      Toast.success(`已复制${label}`, displayName, 2200)
    } catch {
      Toast.error(`复制${label}失败`, displayName, 2600)
    }
  }

  const sleep = ms => new Promise(resolve => window.setTimeout(resolve, ms))

  const addUniqueSource = (sources, label) => {
    const list = Array.isArray(sources) ? [...sources] : []
    if (label && !list.includes(label)) {
      list.push(label)
    }
    return list
  }

  const readStorageObject = key => {
    try {
      const raw = window.localStorage.getItem(key)
      if (!raw) {
        return {}
      }
      const parsed = JSON.parse(raw)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed
      }
    } catch {
      // ignore
    }
    return {}
  }

  const writeStorageObject = (key, data) => {
    try {
      window.localStorage.setItem(key, JSON.stringify(data))
    } catch {
      // ignore quota error
    }
  }

  class LocalRestoreStorage {
    constructor() {
      this.snapshots = readStorageObject(SNAPSHOT_STORAGE_KEY)
      this.resolvedCache = readStorageObject(RESOLVED_STORAGE_KEY)
      this.maxSnapshots = 3000
      this.flushTimer = null
      this.snapshotsDirty = false
      this.cacheDirty = false
    }

    setMaxSnapshots(limit) {
      this.maxSnapshots = Math.max(500, Math.min(5000, Number(limit) || 3000))
    }

    getSnapshot(aid) {
      return this.snapshots[aid]
    }

    getSnapshotCount() {
      return Object.keys(this.snapshots).length
    }

    getAllSnapshots() {
      return { ...this.snapshots }
    }

    upsertSnapshot(record) {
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

    importSnapshots(raw) {
      let added = 0
      if (!raw || typeof raw !== 'object') {
        return 0
      }
      const source = raw.snapshots && typeof raw.snapshots === 'object' ? raw.snapshots : raw
      for (const [k, v] of Object.entries(source)) {
        if (!v || typeof v !== 'object') {
          continue
        }
        const aid = Number(v.aid || k)
        if (!aid || !v.title) {
          continue
        }
        this.snapshots[String(aid)] = {
          aid,
          bvid: String(v.bvid || ''),
          title: String(v.title),
          cover: String(v.cover || ''),
          intro: String(v.intro || ''),
          upperName: String(v.upperName || ''),
          upperMid: Number(v.upperMid || 0),
          duration: Number(v.duration || 0),
          page: Number(v.page || 1),
          pubTime: Number(v.pubTime || 0),
          ts: Number(v.ts || Date.now()),
        }
        added += 1
      }
      if (added > 0) {
        this.snapshotsDirty = true
        this.flushSync()
      }
      return added
    }

    getResolved(aid) {
      const entry = this.resolvedCache[aid]
      if (!entry) {
        return undefined
      }
      if (entry.expiresAt && entry.expiresAt <= Date.now()) {
        return undefined
      }
      return entry
    }

    getRawResolved(aid) {
      return this.resolvedCache[aid]
    }

    getCacheCount() {
      return Object.keys(this.resolvedCache).length
    }

    setResolved(aid, entry) {
      this.resolvedCache[aid] = entry
      this.cacheDirty = true
      this.scheduleFlush()
    }

    deleteResolved(aid) {
      if (this.resolvedCache[aid]) {
        delete this.resolvedCache[aid]
        this.cacheDirty = true
        this.scheduleFlush()
      }
    }

    clearResolvedCache() {
      this.resolvedCache = {}
      this.cacheDirty = true
      this.flushSync()
    }

    scheduleFlush() {
      if (this.flushTimer !== null) {
        return
      }
      this.flushTimer = window.setTimeout(() => {
        this.flushTimer = null
        this.flushSync()
      }, 600)
    }

    flushSync() {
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

  const isMeaningfulPartTitle = part => {
    const cleaned = String(part || '').trim()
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

  const isFavListApiUrl = rawUrl => {
    if (!rawUrl || typeof rawUrl !== 'string') {
      return false
    }
    return (
      rawUrl.includes('/x/v3/fav/resource/list') ||
      rawUrl.includes('/medialist/gateway/base/spaceDetail')
    )
  }

  const parseFavQueryFromUrl = rawUrl => {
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

  const normalizeMediaRecord = m => {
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

  const extractViewJsonFromBiliPlusHtml = html => {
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

  const cleanBiliHtmlTitle = raw => {
    const decoded = decodeHtmlEntities(raw).trim()
    return decoded
      .replace(/_哔哩哔哩\s*\(゜-゜\)つロ\s*干杯~-bilibili$/i, '')
      .replace(/_哔哩哔哩_bilibili$/i, '')
      .replace(/\s*-\s*bilibili$/i, '')
      .trim()
  }

  const matchMetaContent = (html, attrPattern) => {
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

  const parseWaybackSnapshotHtml = html => {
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

  const monkeyRequestText = (url, headers = {}, timeoutMs = 8000) =>
    new Promise((resolve, reject) => {
      let settled = false
      const timer = window.setTimeout(() => {
        if (!settled) {
          settled = true
          reject(new Error(`请求超时 (${timeoutMs}ms)`))
        }
      }, timeoutMs)

      monkey({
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

  const monkeyRequestJson = async (url, headers = {}, timeoutMs = 8000) => {
    const text = await monkeyRequestText(url, headers, timeoutMs)
    return JSON.parse(text)
  }

  const fetchBiliApiJson = async (url, timeoutMs = 8000) => {
    try {
      const json = await getJsonWithCredentials(url)
      if (json && typeof json === 'object') {
        return json
      }
    } catch {
      // fallback to monkey
    }
    try {
      return await monkeyRequestJson(url, { Referer: 'https://www.bilibili.com/' }, timeoutMs)
    } catch {
      return null
    }
  }

  class RecoveryService {
    constructor(currentOptions, onDataChanged) {
      this.options = currentOptions
      this.onDataChanged = onDataChanged
      this.storage = new LocalRestoreStorage()
      this.storage.setMaxSnapshots(currentOptions.maxSnapshots)
      this.active = false
      this.hooksInstalled = false
      this.currentFolderInfo = null
      this.currentQuery = null
      this.currentMedias = []
      this.lastPayloadSignature = ''
      this.mediaByAid = new Map()
      this.mediaByBvid = new Map()
      this.enrichmentByAid = new Map()
      this.fallbackFetchKeys = new Set()
      this.biliApiCooldownUntil = 0
      this.officialQueue = []
      this.officialPending = new Set()
      this.officialWorkerRunning = false
      this.archiveQueue = []
      this.archivePending = new Set()
      this.archiveWorkerRunning = false
      this.commentsCache = new Map()
      this.reuploadCache = new Map()
    }

    setActive(isActive) {
      this.active = isActive
      if (!isActive) {
        this.officialQueue = []
        this.officialPending.clear()
        this.archiveQueue = []
        this.archivePending.clear()
        this.storage.flushSync()
      }
    }

    updateOptions(currentOptions) {
      this.options = currentOptions
      this.storage.setMaxSnapshots(currentOptions.maxSnapshots)
    }

    getCurrentMedias() {
      return this.currentMedias
    }

    getCurrentFolderInfo() {
      return this.currentFolderInfo
    }

    getMediaByAid(aid) {
      return this.mediaByAid.get(String(aid))
    }

    getStats() {
      const invalidItems = this.currentMedias.filter(m => m.isInvalid)
      const recoveredCount = invalidItems.filter(
        m => this.getMergedInfo(m).hasRecoveredTitleOrCover,
      ).length
      return {
        totalOnPage: this.currentMedias.length,
        invalidOnPage: invalidItems.length,
        recoveredOnPage: recoveredCount,
        snapshotCount: this.storage.getSnapshotCount(),
        cacheCount: this.storage.getCacheCount(),
        folderTitle: this.currentFolderInfo?.title || '',
      }
    }

    resetFallbackKeys() {
      this.fallbackFetchKeys.clear()
    }

    installPassiveNetworkHooks() {
      if (this.hooksInstalled) {
        return
      }
      this.hooksInstalled = true
      const targetWin = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window

      const origFetch = targetWin.fetch
      if (typeof origFetch === 'function' && !origFetch.__beFirHooked) {
        const self = this
        const hookedFetch = function (input, ...rest) {
          const reqUrl = typeof input === 'string' ? input : input?.url || ''
          const promise = origFetch.apply(this, [input, ...rest])
          if (self.active && isFavListApiUrl(reqUrl)) {
            promise
              .then(res => {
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
        hookedFetch.__beFirHooked = true
        try {
          targetWin.fetch = hookedFetch
        } catch {
          // ignore
        }
      }

      const XHR = targetWin.XMLHttpRequest
      if (XHR && XHR.prototype && !XHR.prototype.__beFirHooked) {
        const origOpen = XHR.prototype.open
        const origSend = XHR.prototype.send
        const self = this

        XHR.prototype.open = function (method, url, ...rest) {
          this.__beFirUrl = typeof url === 'string' ? url : String(url || '')
          return origOpen.apply(this, [method, url, ...rest])
        }

        XHR.prototype.send = function (...args) {
          const reqUrl = this.__beFirUrl || ''
          if (self.active && isFavListApiUrl(reqUrl) && !reqUrl.includes('_be_fir=1')) {
            this.addEventListener('load', function () {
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
                // ignore
              }
            })
          }
          return origSend.apply(this, args)
        }

        XHR.prototype.__beFirHooked = true
      }
    }

    handleFavListApiPayload(reqUrl, json) {
      if (!this.active || !json || json.code !== 0 || !json.data) {
        return
      }
      const mediasRaw = Array.isArray(json.data.medias) ? json.data.medias : []
      const info = json.data.info || null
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

      const invalidItems = []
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

    async tryFallbackFetchCurrentFolder(force = false) {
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
        logger.log('兜底拉取收藏夹列表失败:', err)
      }
    }

    applyLocalSourcesToInvalid(item) {
      const aidStr = String(item.aid)
      const existing = { ...(this.enrichmentByAid.get(aidStr) || {}) }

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

    getMergedInfo(item) {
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

    mergeEnrichment(aidStr, patch, cacheFlags = {}) {
      const prev = this.enrichmentByAid.get(aidStr) || {}
      const next = { ...prev }
      let changed = false

      const setIfEmpty = (key, val) => {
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
      const mergedCache = {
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

    startRecoveryForItems(items, force) {
      if (!this.active || items.length === 0) {
        return
      }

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
        logger.log('归档批量预查异常:', err)
      })
    }

    async runOfficialWorker() {
      if (this.officialWorkerRunning) {
        return
      }
      this.officialWorkerRunning = true
      while (this.active && this.officialQueue.length > 0) {
        const aidStr = this.officialQueue.shift()
        try {
          if (Date.now() < this.biliApiCooldownUntil) {
            break
          }
          const cached = this.storage.getResolved(aidStr)
          if (this.options.enableTagsApi && !cached?.tagsChecked) {
            await this.queryTagsApi(aidStr)
          }
          if (
            this.active &&
            Date.now() >= this.biliApiCooldownUntil &&
            this.options.enablePagelistApi &&
            !cached?.pagelistChecked
          ) {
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

    async runArchiveWorker() {
      if (this.archiveWorkerRunning) {
        return
      }
      this.archiveWorkerRunning = true
      while (this.active && this.archiveQueue.length > 0) {
        const aidStr = this.archiveQueue.shift()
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

    async runFullArchiveChainForAid(aidStr, force) {
      const item = this.mediaByAid.get(aidStr)
      if (!item || !this.active) {
        return
      }

      if (this.options.enableBiliPlus) {
        const cached = force ? undefined : this.storage.getResolved(aidStr)
        const merged = this.getMergedInfo(item)
        if (
          force ||
          (!cached?.bpChecked &&
            (!merged.restoredTitle || !merged.restoredCover || !merged.intro || !merged.pages.length))
        ) {
          await this.queryBiliPlusDetail(aidStr)
        }
      }

      if (this.active && this.options.enableJijiDown) {
        const cached = force ? undefined : this.storage.getResolved(aidStr)
        const merged = this.getMergedInfo(item)
        if (
          force ||
          (!cached?.jijiChecked && (!merged.restoredTitle || !merged.restoredCover || !merged.intro))
        ) {
          await this.queryJijiDown(aidStr)
        }
      }

      if (this.active && this.options.enableWayback) {
        const cached = force ? undefined : this.storage.getResolved(aidStr)
        const merged = this.getMergedInfo(item)
        if (force || (!cached?.waybackChecked && (!merged.restoredTitle || !merged.restoredCover))) {
          await this.queryWayback(item)
        }
      }

      if (
        this.active &&
        this.options.enableVideoshotFallback &&
        Date.now() >= this.biliApiCooldownUntil
      ) {
        const cached = force ? undefined : this.storage.getResolved(aidStr)
        const merged = this.getMergedInfo(item)
        if (!merged.restoredCover && !merged.videoshot && (force || !cached?.videoshotChecked)) {
          await this.queryVideoshotApi(aidStr)
        }
      }
    }

    async queryTagsApi(aidStr) {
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
          .map(t => (t?.tag_name ? String(t.tag_name).trim() : ''))
          .filter(Boolean)
          .slice(0, 10)
        this.mergeEnrichment(aidStr, { tags }, { tagsChecked: true })
      } else {
        this.mergeEnrichment(aidStr, {}, { tagsChecked: true })
      }
    }

    async queryPagelistApi(aidStr) {
      const json = await fetchBiliApiJson(`https://api.bilibili.com/x/player/pagelist?aid=${aidStr}`)
      if (!json) {
        return
      }
      if (json.code === -412 || json.code === -799) {
        this.biliApiCooldownUntil = Date.now() + 60 * 1000
        return
      }
      if (json.code === 0 && Array.isArray(json.data) && json.data.length > 0) {
        const pages = json.data.slice(0, 60).map((p, idx) => ({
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

    async queryVideoshotApi(aidStr) {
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
        const preview = {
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

    async queryBiliPlusBatch(aids) {
      const chunkSize = 30
      for (let i = 0; i < aids.length; i += chunkSize) {
        if (!this.active) {
          return
        }
        const chunk = aids.slice(i, i + chunkSize)
        try {
          const json = await monkeyRequestJson(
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
          // ignore batch failure
        }
      }
    }

    async queryBiliPlusDetail(aidStr) {
      let data = null
      let networkOk = false
      const pageRef = `https://www.biliplus.com/video/av${aidStr}/`

      try {
        data = await monkeyRequestJson(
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
        const pages = rawPages.slice(0, 60).map((p, idx) => ({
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

    async queryJijiDown(aidStr) {
      let data = null
      try {
        data = await monkeyRequestJson(
          `https://www.jijidown.com/api/v1/video/get_info?id=${aidStr}`,
          { Referer: `https://www.jijidown.com/video/av${aidStr}` },
          8000,
        )
      } catch {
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
            .map(t => String(t || '').trim())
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

    async queryWayback(item) {
      const aidStr = String(item.aid)
      const targets = []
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
          const rows = await monkeyRequestJson(cdxUrl, {}, 7000)
          networkOk = true
          if (Array.isArray(rows) && rows.length >= 2 && Array.isArray(rows[1])) {
            const [ts, orig] = rows[1]
            if (ts && orig) {
              snapshotUrl = `https://web.archive.org/web/${ts}/${orig}`
              break
            }
          }
        } catch {
          // ignore network timeout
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
        // keep snapshotUrl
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

    async forceRequeryAid(aidStr) {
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

    requeryCurrentPage() {
      const invalidItems = this.currentMedias.filter(m => m.isInvalid)
      for (const item of invalidItems) {
        this.storage.deleteResolved(String(item.aid))
      }
      this.startRecoveryForItems(invalidItems, true)
      return invalidItems.length
    }

    async fetchCommentsForAid(aidStr, force = false) {
      if (!force && this.commentsCache.has(aidStr)) {
        return this.commentsCache.get(aidStr)
      }
      const json = await fetchBiliApiJson(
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
        const closed = {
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

      const rawList = [
        ...(Array.isArray(json.data?.hots) ? json.data.hots : []),
        ...(Array.isArray(json.data?.replies) ? json.data.replies : []),
      ]
      const seen = new Set()
      const items = []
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
      const result = {
        status: items.length > 0 ? 'ok' : 'empty',
        code: 0,
        message: items.length > 0 ? '' : '该稿件暂无残留评论',
        total,
        items,
      }
      this.commentsCache.set(aidStr, result)
      return result
    }

    async searchReuploadsForInfo(info, force = false) {
      const aidStr = String(info.aid)
      if (!force && this.reuploadCache.has(aidStr)) {
        return this.reuploadCache.get(aidStr)
      }

      const queries = []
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

      const seenAid = new Set([info.aid])
      const candidates = []
      const queryUsed = []
      let anySuccess = false

      for (const q of queries.slice(0, 2)) {
        if (!q.keyword) {
          continue
        }
        queryUsed.push(q.keyword)
        const url = `https://api.bilibili.com/x/web-interface/search/type?search_type=video&page=1&page_size=8&keyword=${encodeURIComponent(
          q.keyword,
        )}`
        const json = await fetchBiliApiJson(url)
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

      const result = !anySuccess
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

    buildExportMarkdown() {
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

    buildExportJson() {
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

  const findFavCardElements = () => {
    let newCards = Array.from(document.querySelectorAll('.fav-list-main .items .bili-video-card'))
    if (newCards.length === 0) {
      newCards = Array.from(document.querySelectorAll('.bili-video-card')).filter(
        el => !el.closest('.bili-header, header, .popover, .bili-dialog, .vui_dialog, .be-fir-modal'),
      )
    }
    if (newCards.length > 0) {
      return { mode: 'new', cards: newCards }
    }

    const oldCards = Array.from(
      document.querySelectorAll('ul.fav-video-list > li.small-item, li.small-item'),
    )
    if (oldCards.length > 0) {
      return { mode: 'old', cards: oldCards }
    }

    return { mode: 'none', cards: [] }
  }

  const isCardInvalidInDom = card => {
    if (
      card.classList.contains('bili-video-card--disable') ||
      card.classList.contains('bili-video-card--disabled') ||
      card.classList.contains('disabled')
    ) {
      return true
    }
    const titleEl = card.querySelector('.bili-video-card__title, a.title, .title')
    if (titleEl && isInvalidTitle(titleEl.textContent)) {
      return true
    }
    const imgEl = card.querySelector('img')
    if (imgEl && isDefaultInvalidCover(imgEl.getAttribute('src') || '')) {
      return true
    }
    return false
  }

  const attachImageFallback = (imgEl, candidates, fallbackBox) => {
    if (!imgEl) {
      return
    }
    let idx = 0
    imgEl.addEventListener('error', () => {
      idx += 1
      if (idx < candidates.length) {
        imgEl.src = candidates[idx]
      } else {
        imgEl.style.display = 'none'
        if (fallbackBox) {
          fallbackBox.style.display = 'flex'
        }
      }
    })
  }

  class CardRenderer {
    constructor(serviceInstance, onOpenDetail) {
      this.service = serviceInstance
      this.onOpenDetail = onOpenDetail
      this.renderTimer = null
      this.clickBound = false
      this.handleDelegatedClick = event => {
        const target = event.target
        if (!target || typeof target.closest !== 'function') {
          return
        }
        if (target.closest('.bili-card-dropdown, .be-dropdown, .bili-video-card__menu')) {
          return
        }
        const overlay = target.closest('.be-fir-cover-overlay')
        if (overlay) {
          const card = overlay.closest('[data-be-fir-aid]')
          const aid = card?.dataset?.beFirAid
          if (aid) {
            event.preventDefault()
            event.stopPropagation()
            this.onOpenDetail(aid)
          }
          return
        }
        const restoredTitle = target.closest('.be-fir-restored-title')
        if (restoredTitle) {
          const card = restoredTitle.closest('[data-be-fir-aid]')
          const aid = card?.dataset?.beFirAid
          if (aid) {
            event.preventDefault()
            event.stopPropagation()
            this.onOpenDetail(aid)
          }
        }
      }
    }

    start() {
      if (!this.clickBound) {
        document.addEventListener('click', this.handleDelegatedClick, true)
        this.clickBound = true
      }
    }

    stop() {
      if (this.renderTimer !== null) {
        window.clearTimeout(this.renderTimer)
        this.renderTimer = null
      }
      if (this.clickBound) {
        document.removeEventListener('click', this.handleDelegatedClick, true)
        this.clickBound = false
      }
      this.cleanupAll()
    }

    scheduleRender() {
      if (this.renderTimer !== null) {
        return
      }
      this.renderTimer = window.setTimeout(() => {
        this.renderTimer = null
        this.render()
      }, 50)
    }

    render() {
      if (!isFavlistPage()) {
        return
      }
      const { mode, cards } = findFavCardElements()
      if (cards.length === 0) {
        return
      }

      const medias = this.service.getCurrentMedias()
      const hasAnyDomInvalid = cards.some(isCardInvalidInDom)
      if (hasAnyDomInvalid && medias.length === 0) {
        this.service.tryFallbackFetchCurrentFolder()
        return
      }
      if (medias.length === 0) {
        return
      }

      const matched = this.matchDomCardsToMedias(cards, medias)
      cards.forEach((card, idx) => {
        const media = matched[idx]
        if (!media || !media.isInvalid) {
          this.cleanupCard(card)
          return
        }
        this.enhanceCard(card, media, mode)
      })
    }

    matchDomCardsToMedias(cards, medias) {
      const results = new Array(cards.length).fill(null)
      const usedMediaIdx = new Set()
      let linkAnchoredCount = 0
      let domWithLinksCount = 0

      cards.forEach((card, cardIdx) => {
        const dataAid = card.getAttribute('data-aid') || card.dataset?.aid || ''
        if (dataAid) {
          domWithLinksCount += 1
          const mIdx = medias.findIndex(
            (m, idx) => !usedMediaIdx.has(idx) && String(m.aid) === String(dataAid),
          )
          if (mIdx !== -1) {
            results[cardIdx] = medias[mIdx]
            usedMediaIdx.add(mIdx)
            linkAnchoredCount += 1
            return
          }
        }
        const links = card.querySelectorAll('a[href]')
        let foundLinkId = false
        for (const a of Array.from(links)) {
          const { aid, bvid } = extractIdFromHref(a.getAttribute('href') || '')
          if (bvid || aid) {
            if (!foundLinkId) {
              domWithLinksCount += 1
              foundLinkId = true
            }
            const mIdx = medias.findIndex(
              (m, idx) =>
                !usedMediaIdx.has(idx) &&
                ((bvid && m.bvid === bvid) || (aid && String(m.aid) === String(aid))),
            )
            if (mIdx !== -1) {
              results[cardIdx] = medias[mIdx]
              usedMediaIdx.add(mIdx)
              linkAnchoredCount += 1
              return
            }
          }
        }
      })

      if (domWithLinksCount > 0 && linkAnchoredCount === 0) {
        this.service.tryFallbackFetchCurrentFolder()
        return results
      }

      if (cards.length === medias.length) {
        cards.forEach((_, cardIdx) => {
          if (!results[cardIdx] && !usedMediaIdx.has(cardIdx)) {
            results[cardIdx] = medias[cardIdx]
            usedMediaIdx.add(cardIdx)
          }
        })
      } else {
        const unmatchedInvalid = medias.filter((m, idx) => !usedMediaIdx.has(idx) && m.isInvalid)
        let cursor = 0
        cards.forEach((card, cardIdx) => {
          if (!results[cardIdx] && isCardInvalidInDom(card) && cursor < unmatchedInvalid.length) {
            results[cardIdx] = unmatchedInvalid[cursor]
            cursor += 1
          }
        })
      }

      return results
    }

    enhanceCard(card, media, mode) {
      const info = this.service.getMergedInfo(media)
      const aidStr = String(info.aid)

      const coverBox =
        mode === 'new'
          ? card.querySelector('.bili-video-card__cover, .bili-cover-card')
          : card.querySelector('a.cover, .cover')

      const titleEl =
        mode === 'new'
          ? card.querySelector('.bili-video-card__title a') ||
            card.querySelector('.bili-video-card__title span') ||
            card.querySelector('.bili-video-card__title')
          : card.querySelector('a.title, .title')

      const titleWrap = mode === 'new' ? card.querySelector('.bili-video-card__title') : titleEl

      const tagSummary = info.tags.slice(0, 4).join('·')
      const shotKey = info.videoshot?.imageUrl || ''
      const renderHash = `${aidStr}|${info.restoredTitle}|${info.restoredCover}|${shotKey}|${info.sourceLabel}|${info.intro.slice(0, 24)}|${tagSummary}`
      if (card.dataset.beFirHash === renderHash && card.querySelector('.be-fir-cover-overlay')) {
        return
      }
      card.dataset.beFirAid = aidStr
      card.dataset.beFirHash = renderHash
      card.classList.add('be-fir-card-enhanced')

      const displayTitle = buildDisplayTitle(info)
      if (titleEl) {
        if (titleEl.dataset.beFirOrigTitle === undefined) {
          titleEl.dataset.beFirOrigTitle = titleEl.textContent || ''
        }
        titleEl.textContent = displayTitle
        titleEl.classList.add('be-fir-restored-title')
      }
      if (titleWrap) {
        if (titleWrap.dataset.beFirOrigTip === undefined) {
          titleWrap.dataset.beFirOrigTip = titleWrap.getAttribute('title') || ''
        }
        const tipParts = [displayTitle]
        if (info.upperName) {
          tipParts.push(`UP主: ${info.upperName}`)
        }
        if (info.tags.length > 0) {
          tipParts.push(`标签: ${info.tags.join(' / ')}`)
        }
        if (info.intro) {
          tipParts.push(`简介: ${info.intro.slice(0, 120)}`)
        }
        titleWrap.setAttribute('title', tipParts.join('\n'))
      }

      if (coverBox) {
        if (coverBox.dataset.beFirOrigPos === undefined) {
          coverBox.dataset.beFirOrigPos = coverBox.style.position || ''
        }
        if (window.getComputedStyle(coverBox).position === 'static') {
          coverBox.style.position = 'relative'
        }
        let overlay = coverBox.querySelector(':scope > .be-fir-cover-overlay')
        if (!overlay) {
          overlay = document.createElement('div')
          overlay.className = 'be-fir-cover-overlay'
          coverBox.appendChild(overlay)
        }

        const badgeClass =
          info.restoredTitle || info.restoredCover || info.videoshot
            ? 'be-fir-badge-ok'
            : 'be-fir-badge-residual'
        const coverCandidates = buildCoverCandidates(info.restoredCover)
        const introPreview = info.intro
          ? info.intro.replace(/\s+/g, ' ').slice(0, 56)
          : '点击查看全部残留信息、评论与站内补档'
        const tagsLine =
          info.tags.length > 0
            ? info.tags
                .slice(0, 3)
                .map(t => `#${escapeHtml(t)}`)
                .join(' ')
            : ''

        const hoverText = info.intro
          ? info.intro.replace(/\s+/g, ' ').slice(0, 42)
          : tagsLine || '点击查看残留信息与补档线索'

        let visualHtml = ''
        const hasCover = coverCandidates.length > 0
        const hasShot = !hasCover && Boolean(info.videoshot?.imageUrl)

        if (hasCover) {
          visualHtml = `
            <img class="be-fir-cover-img" src="${escapeHtml(coverCandidates[0])}" referrerpolicy="no-referrer" alt="已还原封面" />
            <div class="be-fir-hover-hint">${escapeHtml(hoverText)}</div>
          `
        } else if (hasShot && info.videoshot) {
          const bgSize = `${info.videoshot.xLen * 100}% ${info.videoshot.yLen * 100}%`
          const bgPos = `${info.videoshot.posX || 0}% ${info.videoshot.posY || 0}%`
          visualHtml = `
            <div class="be-fir-videoshot-preview" style="background-image:url('${escapeHtml(
              info.videoshot.imageUrl,
            )}');background-size:${escapeHtml(bgSize)};background-position:${escapeHtml(bgPos)};"></div>
            <div class="be-fir-hover-hint">${escapeHtml(hoverText)}</div>
          `
        }

        overlay.innerHTML = `
          <div class="be-fir-residual-cover" style="${hasCover || hasShot ? 'display:none;' : ''}">
            <div class="be-fir-residual-id">${escapeHtml(info.bvid || `av${info.aid}`)}</div>
            ${tagsLine ? `<div class="be-fir-residual-tags">${tagsLine}</div>` : ''}
            <div class="be-fir-residual-intro">${escapeHtml(introPreview)}</div>
          </div>
          ${visualHtml}
          <span class="be-fir-badge ${badgeClass}">${escapeHtml(info.sourceLabel)}</span>
          <span class="be-fir-duration-tag">${escapeHtml(formatDuration(info.duration))}</span>
          <button type="button" class="be-fir-detail-trigger" title="查看残留信息、评论与补档">详情</button>
        `

        if (hasCover) {
          attachImageFallback(
            overlay.querySelector('.be-fir-cover-img'),
            coverCandidates,
            overlay.querySelector('.be-fir-residual-cover'),
          )
        }
      }
    }

    cleanupCard(card) {
      if (!card.dataset.beFirAid && !card.classList.contains('be-fir-card-enhanced')) {
        return
      }
      delete card.dataset.beFirAid
      delete card.dataset.beFirHash
      card.classList.remove('be-fir-card-enhanced')

      card.querySelectorAll('.be-fir-restored-title').forEach(el => {
        if (el.dataset.beFirOrigTitle !== undefined) {
          el.textContent = el.dataset.beFirOrigTitle
          delete el.dataset.beFirOrigTitle
        }
        el.classList.remove('be-fir-restored-title')
      })

      card.querySelectorAll('[data-be-fir-orig-tip]').forEach(el => {
        const orig = el.dataset.beFirOrigTip || ''
        if (orig) {
          el.setAttribute('title', orig)
        } else {
          el.removeAttribute('title')
        }
        delete el.dataset.beFirOrigTip
      })

      card.querySelectorAll('[data-be-fir-orig-pos]').forEach(el => {
        el.style.position = el.dataset.beFirOrigPos || ''
        delete el.dataset.beFirOrigPos
      })

      card.querySelectorAll('.be-fir-cover-overlay').forEach(n => n.remove())
    }

    cleanupAll() {
      document
        .querySelectorAll('.be-fir-card-enhanced, [data-be-fir-aid]')
        .forEach(card => this.cleanupCard(card))
    }
  }

  const DETAIL_MODAL_ID = 'be-fir-detail-modal'

  class DetailModal {
    constructor(serviceInstance, currentOptions, onUpdated) {
      this.service = serviceInstance
      this.options = currentOptions
      this.onUpdated = onUpdated
      this.activeAid = ''
      this.escHandler = null
    }

    updateOptions(currentOptions) {
      this.options = currentOptions
    }

    close() {
      this.activeAid = ''
      if (this.escHandler) {
        window.removeEventListener('keydown', this.escHandler)
        this.escHandler = null
      }
      document.getElementById(DETAIL_MODAL_ID)?.remove()
    }

    open(aidStr) {
      const rawMedia = this.service.getMediaByAid(aidStr)
      if (!rawMedia) {
        return
      }
      const info = this.service.getMergedInfo(rawMedia)
      this.close()
      this.activeAid = aidStr

      const backdrop = document.createElement('div')
      backdrop.id = DETAIL_MODAL_ID
      backdrop.className = 'be-fir-modal-backdrop'
      backdrop.innerHTML = this.renderModalInner(info)
      document.body.appendChild(backdrop)

      this.bindModalEvents(backdrop, info)

      this.escHandler = e => {
        if (e.key === 'Escape') {
          this.close()
        }
      }
      window.addEventListener('keydown', this.escHandler)

      if (this.options.autoLoadCommentsAndReuploads) {
        this.loadCommentsIntoModal(backdrop, aidStr, false)
        this.loadReuploadsIntoModal(backdrop, info, false)
      }
    }

    renderModalInner(info) {
      const coverCandidates = buildCoverCandidates(info.restoredCover)
      const primaryKeyword = cleanSearchKeyword(
        info.restoredTitle ||
          (info.tags.length > 0 ? `${info.upperName} ${info.tags.slice(0, 3).join(' ')}` : '') ||
          info.bvid ||
          `av${info.aid}`,
        48,
      )
      const idKeyword = info.bvid || `av${info.aid}`
      const encodedKw = encodeURIComponent(primaryKeyword)
      const encodedId = encodeURIComponent(idKeyword)

      const waybackHref =
        info.waybackUrl ||
        `https://web.archive.org/web/*/https://www.bilibili.com/video/${idKeyword}*`

      const crossPlatformLinks = [
        { label: 'B站搜补档', href: `https://search.bilibili.com/all?keyword=${encodedKw}` },
        { label: 'B站搜原号', href: `https://search.bilibili.com/all?keyword=${encodedId}` },
        { label: 'BiliPlus 归档', href: `https://www.biliplus.com/video/av${info.aid}/` },
        { label: '唧唧归档', href: `https://www.jijidown.com/video/av${info.aid}` },
        {
          label: info.waybackUrl ? 'Wayback 快照 ✓' : 'Wayback 检索',
          href: waybackHref,
        },
        { label: 'YouTube', href: `https://www.youtube.com/results?search_query=${encodedKw}` },
        { label: '抖音', href: `https://www.douyin.com/search/${encodedKw}` },
        { label: '小红书', href: `https://www.xiaohongshu.com/search_result?keyword=${encodedKw}` },
        { label: 'AcFun', href: `https://www.acfun.cn/search?keyword=${encodedKw}` },
        { label: 'Niconico', href: `https://www.nicovideo.jp/search/${encodedKw}` },
        { label: 'Bing', href: `https://www.bing.com/search?q=${encodedKw}` },
        { label: 'Google', href: `https://www.google.com/search?q=${encodedKw}` },
        { label: '百度', href: `https://www.baidu.com/s?wd=${encodedKw}` },
      ]

      const hasCover = coverCandidates.length > 0
      const hasShot = !hasCover && Boolean(info.videoshot?.imageUrl)

      let coverInnerHtml = ''
      if (hasCover) {
        coverInnerHtml = `<img src="${escapeHtml(
          coverCandidates[0],
        )}" referrerpolicy="no-referrer" class="be-fir-detail-cover" alt="封面" />`
      } else if (hasShot && info.videoshot) {
        const bgSize = `${info.videoshot.xLen * 100}% ${info.videoshot.yLen * 100}%`
        const bgPos = `${info.videoshot.posX || 0}% ${info.videoshot.posY || 0}%`
        coverInnerHtml = `<div class="be-fir-detail-videoshot" style="background-image:url('${escapeHtml(
          info.videoshot.imageUrl,
        )}');background-size:${escapeHtml(bgSize)};background-position:${escapeHtml(bgPos)};"></div>`
      }

      const tagsHtml =
        info.tags.length > 0
          ? `<div class="be-fir-section">
              <div class="be-fir-section-title">
                <span>残留视频标签 (${info.tags.length})</span>
              </div>
              <div class="be-fir-tags-wrap">
                ${info.tags.map(t => `<span class="be-fir-tag-chip">#${escapeHtml(t)}</span>`).join('')}
              </div>
            </div>`
          : ''

      const pagesHtml =
        info.pages.length > 0
          ? `<div class="be-fir-section">
              <div class="be-fir-section-title">
                <span>分P信息 (${info.pages.length})</span>
              </div>
              <div class="be-fir-pages-list">
                ${info.pages
                  .map(p => `<div class="be-fir-page-item">P${p.page}: ${escapeHtml(p.part)}</div>`)
                  .join('')}
              </div>
            </div>`
          : ''

      const sourceBadgesHtml = (info.sources.length > 0 ? info.sources : [info.sourceLabel])
        .map(s => `<span class="be-fir-pill-status">${escapeHtml(s)}</span>`)
        .join('')

      return `
        <div class="be-fir-modal" role="dialog" aria-modal="true">
          <div class="be-fir-modal-header">
            <div class="be-fir-modal-title-wrap">
              ${sourceBadgesHtml}
              <span class="be-fir-modal-heading">失效视频残留信息与补档线索</span>
            </div>
            <button type="button" class="be-fir-close-btn" title="关闭">×</button>
          </div>
          <div class="be-fir-modal-body">
            <div class="be-fir-detail-hero">
              <div class="be-fir-detail-cover-wrap">
                ${coverInnerHtml}
                <div class="be-fir-detail-cover-empty" style="${hasCover || hasShot ? 'display:none;' : ''}">
                  暂无恢复封面<br/><span>${escapeHtml(idKeyword)}</span>
                </div>
                ${
                  hasCover
                    ? `<div class="be-fir-cover-actions">
                        <a href="${escapeHtml(coverCandidates[0])}" target="_blank" rel="noopener noreferrer">打开封面</a>
                        <button type="button" data-copy="cover">复制链接</button>
                      </div>`
                    : hasShot
                      ? '<div class="be-fir-cover-actions"><span>预览帧 (Videoshot)</span></div>'
                      : ''
                }
              </div>
              <div class="be-fir-detail-meta">
                <div class="be-fir-detail-video-title">${escapeHtml(
                  info.restoredTitle || '（未找回原标题，以下为接口与归档残留元数据）',
                )}</div>
                <div class="be-fir-kv-grid">
                  <div><span class="be-fir-k">AV号：</span><code>av${info.aid}</code> <button type="button" class="be-fir-inline-copy" data-copy="aid">复制</button></div>
                  <div><span class="be-fir-k">BV号：</span><code>${escapeHtml(info.bvid || '无')}</code> ${
                    info.bvid
                      ? '<button type="button" class="be-fir-inline-copy" data-copy="bvid">复制</button>'
                      : ''
                  }</div>
                  <div><span class="be-fir-k">UP主：</span>${
                    info.upperMid
                      ? `<a href="https://space.bilibili.com/${info.upperMid}" target="_blank" rel="noopener noreferrer">${escapeHtml(
                          info.upperName || `UID:${info.upperMid}`,
                        )}</a> (UID: ${info.upperMid})`
                      : escapeHtml(info.upperName || '未知')
                  }</div>
                  <div><span class="be-fir-k">状态：</span>${escapeHtml(describeAttr(info.attr))}</div>
                  <div><span class="be-fir-k">时长：</span>${escapeHtml(formatDuration(info.duration))}（${info.page}P）${
                    info.typename ? ` · ${escapeHtml(info.typename)}` : ''
                  }</div>
                  <div><span class="be-fir-k">收藏时间：</span>${escapeHtml(formatTime(info.favTime))}</div>
                  <div><span class="be-fir-k">投稿时间：</span>${escapeHtml(formatTime(info.pubTime))}</div>
                  <div><span class="be-fir-k">残留统计：</span>播放 ${formatCount(
                    info.cntInfo.play,
                  )} · 弹幕 ${formatCount(info.cntInfo.danmaku)} · 收藏 ${formatCount(
                    info.cntInfo.collect,
                  )}</div>
                </div>
              </div>
            </div>

            ${tagsHtml}

            <div class="be-fir-section">
              <div class="be-fir-section-title">
                <span>视频简介 (intro)</span>
                ${
                  info.intro
                    ? '<button type="button" class="be-fir-inline-copy" data-copy="intro">复制简介</button>'
                    : ''
                }
              </div>
              <pre class="be-fir-intro-box">${escapeHtml(info.intro || '（接口与归档均未返回简介）')}</pre>
            </div>

            ${pagesHtml}

            <div class="be-fir-section">
              <div class="be-fir-section-title">
                <span>站内补档 / 关联视频检索</span>
                <button type="button" class="be-fir-inline-copy" id="be-fir-load-reuploads">
                  ${this.options.autoLoadCommentsAndReuploads ? '刷新检索' : '检索站内补档'}
                </button>
              </div>
              <div class="be-fir-async-box" id="be-fir-reuploads-box">
                ${
                  this.options.autoLoadCommentsAndReuploads
                    ? '<div class="be-fir-muted-tip">正在检索站内补档与关联视频…</div>'
                    : '<div class="be-fir-muted-tip">点击右上角“检索站内补档”按原标题与原BV/AV号查找疑似补档。</div>'
                }
              </div>
            </div>

            <div class="be-fir-section">
              <div class="be-fir-section-title">
                <span>残留评论区预览</span>
                <button type="button" class="be-fir-inline-copy" id="be-fir-load-comments">
                  ${this.options.autoLoadCommentsAndReuploads ? '刷新评论' : '加载评论'}
                </button>
              </div>
              <div class="be-fir-async-box" id="be-fir-comments-box">
                ${
                  this.options.autoLoadCommentsAndReuploads
                    ? '<div class="be-fir-muted-tip">正在尝试读取稿件残留评论…</div>'
                    : '<div class="be-fir-muted-tip">点击右上角“加载评论”尝试读取未关闭的稿件评论区。</div>'
                }
              </div>
            </div>

            <div class="be-fir-section">
              <div class="be-fir-section-title">
                <span>跨平台补档与归档检索（关键词：${escapeHtml(primaryKeyword)}）</span>
              </div>
              <div class="be-fir-actions-bar">
                ${crossPlatformLinks
                  .map(
                    link =>
                      `<a class="be-fir-action-link" href="${escapeHtml(
                        link.href,
                      )}" target="_blank" rel="noopener noreferrer">${escapeHtml(link.label)}</a>`,
                  )
                  .join('')}
                <button type="button" class="be-fir-action-btn" id="be-fir-retry-single">重新查询全部渠道</button>
              </div>
            </div>
          </div>
        </div>
      `
    }

    bindModalEvents(backdrop, info) {
      const aidStr = String(info.aid)
      const coverCandidates = buildCoverCandidates(info.restoredCover)

      if (coverCandidates.length > 0) {
        const img = backdrop.querySelector('.be-fir-detail-cover')
        const emptyBox = backdrop.querySelector('.be-fir-detail-cover-empty')
        attachImageFallback(img, coverCandidates, emptyBox)
      }

      backdrop.querySelector('.be-fir-close-btn')?.addEventListener('click', () => this.close())
      backdrop.addEventListener('click', e => {
        if (e.target === backdrop) {
          this.close()
        }
      })

      backdrop.querySelectorAll('[data-copy]').forEach(btn => {
        btn.addEventListener('click', () => {
          const key = btn.dataset.copy
          if (key === 'aid') {
            copyText(`av${info.aid}`, 'AV号')
          } else if (key === 'bvid') {
            copyText(info.bvid, 'BV号')
          } else if (key === 'cover') {
            copyText(coverCandidates[0] || info.restoredCover, '封面链接')
          } else if (key === 'intro') {
            copyText(info.intro, '视频简介')
          }
        })
      })

      backdrop.querySelector('#be-fir-load-comments')?.addEventListener('click', () => {
        this.loadCommentsIntoModal(backdrop, aidStr, true)
      })

      backdrop.querySelector('#be-fir-load-reuploads')?.addEventListener('click', () => {
        this.loadReuploadsIntoModal(backdrop, info, true)
      })

      const retryBtn = backdrop.querySelector('#be-fir-retry-single')
      retryBtn?.addEventListener('click', async () => {
        retryBtn.disabled = true
        retryBtn.textContent = '查询中…'
        try {
          await this.service.forceRequeryAid(aidStr)
          this.onUpdated()
          if (this.activeAid === aidStr) {
            this.open(aidStr)
          }
          Toast.success('已完成全渠道重新查询', displayName, 2400)
        } catch {
          Toast.error('重新查询失败，请稍后重试', displayName, 2600)
          if (retryBtn.isConnected) {
            retryBtn.disabled = false
            retryBtn.textContent = '重新查询全部渠道'
          }
        }
      })
    }

    async loadCommentsIntoModal(backdrop, aidStr, force) {
      const box = backdrop.querySelector('#be-fir-comments-box')
      if (!box) {
        return
      }
      box.innerHTML = '<div class="be-fir-muted-tip">正在读取残留评论…</div>'
      const res = await this.service.fetchCommentsForAid(aidStr, force)
      if (!box.isConnected || this.activeAid !== aidStr) {
        return
      }
      if (res.status !== 'ok') {
        box.innerHTML = `<div class="be-fir-muted-tip">${escapeHtml(res.message || '未获取到残留评论')}</div>`
        return
      }
      box.innerHTML = `
        <div class="be-fir-comments-summary">共找到 ${res.total} 条评论记录，展示热门前 ${res.items.length} 条：</div>
        <div class="be-fir-comments-list">
          ${res.items
            .map(
              c => `
              <div class="be-fir-comment-item">
                <div class="be-fir-comment-head">
                  <a href="https://space.bilibili.com/${c.mid}" target="_blank" rel="noopener noreferrer">${escapeHtml(
                    c.uname,
                  )}</a>
                  <span>${escapeHtml(formatTime(c.ctime))} · 👍 ${formatCount(c.like)}${
                    c.rcount > 0 ? ` · ${c.rcount}条回复` : ''
                  }</span>
                </div>
                <div class="be-fir-comment-body">${escapeHtml(c.message)}</div>
              </div>`,
            )
            .join('')}
        </div>
      `
    }

    async loadReuploadsIntoModal(backdrop, info, force) {
      const aidStr = String(info.aid)
      const box = backdrop.querySelector('#be-fir-reuploads-box')
      if (!box) {
        return
      }
      box.innerHTML = '<div class="be-fir-muted-tip">正在检索站内补档与相似稿件…</div>'
      const res = await this.service.searchReuploadsForInfo(info, force)
      if (!box.isConnected || this.activeAid !== aidStr) {
        return
      }
      if (res.status !== 'ok') {
        box.innerHTML = `<div class="be-fir-muted-tip">${escapeHtml(
          res.message || '未检索到明显关联的站内补档',
        )}</div>`
        return
      }
      box.innerHTML = `
        <div class="be-fir-reupload-grid">
          ${res.items
            .map(
              item => `
              <a class="be-fir-reupload-card" href="https://www.bilibili.com/video/${escapeHtml(
                item.bvid || `av${item.aid}`,
              )}" target="_blank" rel="noopener noreferrer">
                <div class="be-fir-reupload-thumb">
                  ${
                    item.pic
                      ? `<img src="${escapeHtml(item.pic)}" referrerpolicy="no-referrer" alt="补档封面" />`
                      : ''
                  }
                  <span class="be-fir-reupload-reason">${escapeHtml(item.matchReason)}</span>
                  ${
                    item.duration
                      ? `<span class="be-fir-reupload-dur">${escapeHtml(item.duration)}</span>`
                      : ''
                  }
                </div>
                <div class="be-fir-reupload-info">
                  <div class="be-fir-reupload-title" title="${escapeHtml(item.title)}">${escapeHtml(
                    item.title,
                  )}</div>
                  <div class="be-fir-reupload-sub">${escapeHtml(item.author)} · 播放 ${formatCount(
                    item.play,
                  )}</div>
                </div>
              </a>`,
            )
            .join('')}
        </div>
      `
    }
  }

  const WIDGET_ID = 'be-fir-floating-widget'
  const PANEL_MODAL_ID = 'be-fir-control-modal'

  class ControlPanel {
    constructor(serviceInstance, onChanged) {
      this.service = serviceInstance
      this.onChanged = onChanged
      this.visible = true
      this.escHandler = null
    }

    setVisible(isVisible) {
      this.visible = isVisible
      if (!isVisible) {
        this.removeFloatingWidget()
      } else {
        this.updateBadge()
      }
    }

    updateBadge() {
      if (!this.visible || !isFavlistPage()) {
        this.removeFloatingWidget()
        return
      }
      let widget = document.getElementById(WIDGET_ID)
      if (!widget) {
        widget = document.createElement('button')
        widget.id = WIDGET_ID
        widget.type = 'button'
        widget.className = 'be-fir-floating-btn'
        widget.title = '收藏夹失效视频修复：点击管理、重新查询或导出清单'
        widget.addEventListener('click', () => this.openModal())
        document.body.appendChild(widget)
      }

      const stats = this.service.getStats()
      if (stats.invalidOnPage > 0) {
        widget.innerHTML = `<span class="be-fir-dot"></span><span>失效 ${stats.recoveredOnPage}/${stats.invalidOnPage}</span>`
      } else {
        widget.innerHTML = '<span class="be-fir-dot be-fir-dot-idle"></span><span>失效修复</span>'
      }
    }

    removeFloatingWidget() {
      document.getElementById(WIDGET_ID)?.remove()
    }

    closeModal() {
      if (this.escHandler) {
        window.removeEventListener('keydown', this.escHandler)
        this.escHandler = null
      }
      document.getElementById(PANEL_MODAL_ID)?.remove()
    }

    openModal() {
      this.closeModal()
      const stats = this.service.getStats()

      const backdrop = document.createElement('div')
      backdrop.id = PANEL_MODAL_ID
      backdrop.className = 'be-fir-modal-backdrop'
      backdrop.innerHTML = `
        <div class="be-fir-modal be-fir-control-modal" role="dialog" aria-modal="true">
          <div class="be-fir-modal-header">
            <div class="be-fir-modal-title-wrap">
              <span class="be-fir-modal-heading">收藏夹失效视频修复 · 管理与导出</span>
            </div>
            <button type="button" class="be-fir-close-btn" title="关闭">×</button>
          </div>
          <div class="be-fir-modal-body">
            <div class="be-fir-stats-grid">
              <div class="be-fir-stat-card">
                <div class="be-fir-stat-num">${stats.invalidOnPage}</div>
                <div class="be-fir-stat-label">本页失效视频</div>
              </div>
              <div class="be-fir-stat-card">
                <div class="be-fir-stat-num">${stats.recoveredOnPage}</div>
                <div class="be-fir-stat-label">已恢复标题/封面</div>
              </div>
              <div class="be-fir-stat-card">
                <div class="be-fir-stat-num">${stats.snapshotCount}</div>
                <div class="be-fir-stat-label">本地防丢快照</div>
              </div>
              <div class="be-fir-stat-card">
                <div class="be-fir-stat-num">${stats.cacheCount}</div>
                <div class="be-fir-stat-label">多源归档缓存</div>
              </div>
            </div>

            <div class="be-fir-section">
              <div class="be-fir-section-title">
                <span>当前收藏夹：${escapeHtml(stats.folderTitle || '等待加载')}</span>
              </div>
              <div class="be-fir-actions-bar">
                <button type="button" class="be-fir-action-btn" id="be-fir-requery-page">重新查询本页失效视频</button>
                <button type="button" class="be-fir-action-btn-secondary" id="be-fir-export-md">导出失效清单 (Markdown)</button>
                <button type="button" class="be-fir-action-btn-secondary" id="be-fir-export-json">导出失效清单 (JSON)</button>
              </div>
            </div>

            <div class="be-fir-section">
              <div class="be-fir-section-title">
                <span>本地快照与缓存管理</span>
              </div>
              <div class="be-fir-actions-bar">
                <button type="button" class="be-fir-action-btn-secondary" id="be-fir-export-snap">备份本地快照 (JSON)</button>
                <button type="button" class="be-fir-action-btn-secondary" id="be-fir-import-snap">导入本地快照 (JSON)</button>
                <button type="button" class="be-fir-action-btn-secondary" id="be-fir-clear-cache">清空归档查询缓存</button>
              </div>
            </div>

            <div class="be-fir-muted-tip">
              提示：各还原渠道（BiliPlus / 唧唧 / Wayback / 标签 / 分P / 预览帧 / 自动查评与补档）均可在 Bilibili-Evolved 组件设置中独立开关。
            </div>
          </div>
        </div>
      `

      document.body.appendChild(backdrop)

      backdrop.querySelector('.be-fir-close-btn')?.addEventListener('click', () => this.closeModal())
      backdrop.addEventListener('click', e => {
        if (e.target === backdrop) {
          this.closeModal()
        }
      })

      backdrop.querySelector('#be-fir-requery-page')?.addEventListener('click', () => {
        const count = this.service.requeryCurrentPage()
        if (count > 0) {
          Toast.info(`已重新触发 ${count} 个失效视频的多渠道查询`, displayName, 2600)
        } else {
          Toast.info('当前页暂无失效视频', displayName, 2200)
        }
        this.closeModal()
      })

      backdrop.querySelector('#be-fir-export-md')?.addEventListener('click', async () => {
        const md = this.service.buildExportMarkdown()
        const name = `失效收藏夹清单_${stats.folderTitle || 'favlist'}.md`
        await DownloadPackage.single(name, md)
        Toast.success('已导出 Markdown 清单', displayName, 2200)
      })

      backdrop.querySelector('#be-fir-export-json')?.addEventListener('click', async () => {
        const jsonText = this.service.buildExportJson()
        const name = `失效收藏夹清单_${stats.folderTitle || 'favlist'}.json`
        await DownloadPackage.single(name, jsonText)
        Toast.success('已导出 JSON 清单', displayName, 2200)
      })

      backdrop.querySelector('#be-fir-export-snap')?.addEventListener('click', async () => {
        const payload = JSON.stringify(
          {
            exportedAt: new Date().toISOString(),
            count: this.service.storage.getSnapshotCount(),
            snapshots: this.service.storage.getAllSnapshots(),
          },
          null,
          2,
        )
        await DownloadPackage.single('bilibili-fav-snapshots.json', payload)
        Toast.success('已导出本地防丢快照', displayName, 2200)
      })

      backdrop.querySelector('#be-fir-import-snap')?.addEventListener('click', async () => {
        try {
          const files = await pickFile({ accept: '.json,application/json', multiple: false })
          const file = files?.[0]
          if (!file) {
            return
          }
          const text = await file.text()
          const parsed = JSON.parse(text)
          const added = this.service.storage.importSnapshots(parsed)
          Toast.success(`已导入 ${added} 条本地快照`, displayName, 2600)
          this.onChanged()
          this.openModal()
        } catch {
          Toast.error('快照 JSON 解析失败，请检查文件格式', displayName, 3000)
        }
      })

      backdrop.querySelector('#be-fir-clear-cache')?.addEventListener('click', () => {
        this.service.storage.clearResolvedCache()
        Toast.success('已清空归档查询缓存', displayName, 2200)
        this.onChanged()
        this.openModal()
      })

      this.escHandler = e => {
        if (e.key === 'Escape') {
          this.closeModal()
        }
      }
      window.addEventListener('keydown', this.escHandler)
    }

    destroy() {
      this.closeModal()
      this.removeFloatingWidget()
    }
  }

  let service = null
  let renderer = null
  let detailModal = null
  let controlPanel = null
  let domObserver = null
  let active = false
  let urlListenerBound = false
  let beforeUnloadBound = false
  let fallbackTimers = []

  const watchedOptionKeys = [
    'autoSnapshot',
    'maxSnapshots',
    'enableBiliPlus',
    'enableJijiDown',
    'enableWayback',
    'enableTagsApi',
    'enablePagelistApi',
    'enableVideoshotFallback',
    'autoLoadCommentsAndReuploads',
    'showFloatingButton',
  ]

  const clearFallbackTimers = () => {
    for (const t of fallbackTimers) {
      window.clearTimeout(t)
    }
    fallbackTimers = []
  }

  const isOwnMutation = records => {
    if (!records || records.length === 0) {
      return false
    }
    return records.every(record => {
      const target = record.target
      if (
        target?.closest?.('.be-fir-cover-overlay, .be-fir-modal-backdrop, #be-fir-floating-widget')
      ) {
        return true
      }
      const touched = [...Array.from(record.addedNodes), ...Array.from(record.removedNodes)]
      if (touched.length === 0) {
        return false
      }
      return touched.every(node => {
        if (node.nodeType !== Node.ELEMENT_NODE) {
          return false
        }
        return (
          node.classList.contains('be-fir-cover-overlay') ||
          node.classList.contains('be-fir-modal-backdrop') ||
          node.id === 'be-fir-floating-widget'
        )
      })
    })
  }

  const syncUI = () => {
    if (!active) {
      return
    }
    renderer?.scheduleRender()
    controlPanel?.updateBadge()
  }

  const refreshOptions = () => {
    if (!active) {
      return
    }
    const { options: currentOptions } = getComponentSettings(componentName)
    service?.updateOptions(currentOptions)
    detailModal?.updateOptions(currentOptions)
    controlPanel?.setVisible(currentOptions.showFloatingButton)
    syncUI()
  }

  const attachScopedObserver = async () => {
    if (domObserver) {
      domObserver.disconnect()
      domObserver = null
    }
    const container = await select('.fav-list-main, .space-main, #app')
    if (!active || !container) {
      return
    }
    const [observer] = childListSubtree(container, records => {
      if (!active || isOwnMutation(records)) {
        return
      }
      renderer?.scheduleRender()
    })
    domObserver = observer
  }

  const scheduleInitialFallback = () => {
    clearFallbackTimers()
    const delays = [600, 1800]
    delays.forEach(delay => {
      const timer = window.setTimeout(() => {
        if (!active || !isFavlistPage()) {
          return
        }
        if ((service?.getCurrentMedias().length || 0) === 0) {
          service?.tryFallbackFetchCurrentFolder()
        }
        syncUI()
      }, delay)
      fallbackTimers.push(timer)
    })
  }

  const activate = () => {
    if (active) {
      return
    }
    active = true
    const { options: currentOptions } = getComponentSettings(componentName)

    if (!service) {
      service = new RecoveryService(currentOptions, syncUI)
      service.installPassiveNetworkHooks()
    } else {
      service.updateOptions(currentOptions)
    }
    service.setActive(true)

    if (!detailModal) {
      detailModal = new DetailModal(service, currentOptions, syncUI)
    } else {
      detailModal.updateOptions(currentOptions)
    }

    if (!renderer) {
      renderer = new CardRenderer(service, aidStr => {
        detailModal?.open(aidStr)
      })
    }
    renderer.start()

    if (!controlPanel) {
      controlPanel = new ControlPanel(service, syncUI)
    }
    controlPanel.setVisible(currentOptions.showFloatingButton)

    if (!beforeUnloadBound) {
      beforeUnloadBound = true
      window.addEventListener('beforeunload', () => {
        service?.storage.flushSync()
      })
    }

    if (!urlListenerBound) {
      urlListenerBound = true
      urlChange(() => {
        if (!active) {
          return
        }
        if (!isFavlistPage()) {
          detailModal?.close()
          controlPanel?.destroy()
          return
        }
        service?.resetFallbackKeys()
        scheduleInitialFallback()
        syncUI()
      })
    }

    attachScopedObserver()
    scheduleInitialFallback()
    syncUI()
  }

  const deactivate = () => {
    active = false
    clearFallbackTimers()
    watchedOptionKeys.forEach(key => {
      removeComponentListener(`${componentName}.${key}`, refreshOptions)
    })
    if (domObserver) {
      domObserver.disconnect()
      domObserver = null
    }
    detailModal?.close()
    controlPanel?.destroy()
    renderer?.stop()
    service?.setActive(false)
  }

  const entry = () => {
    activate()
    watchedOptionKeys.forEach(key => {
      addComponentListener(`${componentName}.${key}`, refreshOptions)
    })
  }

  const component = defineComponentMetadata({
    name: componentName,
    displayName,
    description: {
      'zh-CN':
        '在个人空间收藏夹中多渠道恢复已失效视频的封面、标题、UP主、简介、标签、分P、残留评论及站内/跨平台补档线索（整合本地快照、官方残留接口、BiliPlus、唧唧与 Wayback Machine），严格保持收藏夹原有排版不变。',
    },
    author: {
      name: 'lyfiiu',
      link: 'https://github.com/lyfiiu',
    },
    tags: [componentsTags.utils],
    options,
    urlInclude: spaceFavoriteListUrls,
    instantStyles: [
      {
        name: componentName,
        style: DOM_STYLE,
        important: false,
      },
    ],
    entry,
    reload: () => {
      activate()
      watchedOptionKeys.forEach(key => {
        addComponentListener(`${componentName}.${key}`, refreshOptions)
      })
    },
    unload: deactivate,
  })

  if (typeof exports === 'object' && exports !== null) {
    exports.component = component
  }
  return component
})()
