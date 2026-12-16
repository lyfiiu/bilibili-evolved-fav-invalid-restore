import { Toast } from '@/core/toast'
import { FavInvalidRestoreOptions } from './options'
import { RecoveryService } from './recovery-service'
import { CommentsFetchResult, MergedVideoInfo, ReuploadSearchResult } from './types'
import {
  buildCoverCandidates,
  cleanSearchKeyword,
  copyText,
  describeAttr,
  escapeHtml,
  formatCount,
  formatDuration,
  formatTime,
} from './utils'

const DETAIL_MODAL_ID = 'be-fir-detail-modal'

export class DetailModal {
  private service: RecoveryService
  private options: FavInvalidRestoreOptions
  private onUpdated: () => void
  private activeAid = ''
  private escHandler: ((e: KeyboardEvent) => void) | null = null

  constructor(
    service: RecoveryService,
    options: FavInvalidRestoreOptions,
    onUpdated: () => void,
  ) {
    this.service = service
    this.options = options
    this.onUpdated = onUpdated
  }

  updateOptions(options: FavInvalidRestoreOptions): void {
    this.options = options
  }

  close(): void {
    this.activeAid = ''
    if (this.escHandler) {
      window.removeEventListener('keydown', this.escHandler)
      this.escHandler = null
    }
    const existing = document.getElementById(DETAIL_MODAL_ID)
    if (existing) {
      existing.remove()
    }
  }

  open(aidStr: string): void {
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

    this.escHandler = (e: KeyboardEvent) => {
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

  private renderModalInner(info: MergedVideoInfo): string {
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
                    ? `<div class="be-fir-cover-actions"><span>预览帧 (Videoshot)</span></div>`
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

  private bindModalEvents(backdrop: HTMLElement, info: MergedVideoInfo): void {
    const aidStr = String(info.aid)
    const coverCandidates = buildCoverCandidates(info.restoredCover)

    if (coverCandidates.length > 0) {
      const img = backdrop.querySelector<HTMLImageElement>('.be-fir-detail-cover')
      const emptyBox = backdrop.querySelector<HTMLElement>('.be-fir-detail-cover-empty')
      if (img) {
        let idx = 0
        img.addEventListener('error', () => {
          idx += 1
          if (idx < coverCandidates.length) {
            img.src = coverCandidates[idx]
          } else {
            img.style.display = 'none'
            if (emptyBox) {
              emptyBox.style.display = 'flex'
            }
          }
        })
      }
    }

    backdrop.querySelector('.be-fir-close-btn')?.addEventListener('click', () => this.close())
    backdrop.addEventListener('click', e => {
      if (e.target === backdrop) {
        this.close()
      }
    })

    backdrop.querySelectorAll<HTMLElement>('[data-copy]').forEach(btn => {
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

    const retryBtn = backdrop.querySelector<HTMLButtonElement>('#be-fir-retry-single')
    retryBtn?.addEventListener('click', async () => {
      retryBtn.disabled = true
      retryBtn.textContent = '查询中…'
      try {
        await this.service.forceRequeryAid(aidStr)
        this.onUpdated()
        if (this.activeAid === aidStr) {
          this.open(aidStr)
        }
        Toast.success('已完成全渠道重新查询', '收藏夹失效视频修复', 2400)
      } catch {
        Toast.error('重新查询失败，请稍后重试', '收藏夹失效视频修复', 2600)
        if (retryBtn.isConnected) {
          retryBtn.disabled = false
          retryBtn.textContent = '重新查询全部渠道'
        }
      }
    })
  }

  private async loadCommentsIntoModal(
    backdrop: HTMLElement,
    aidStr: string,
    force: boolean,
  ): Promise<void> {
    const box = backdrop.querySelector<HTMLElement>('#be-fir-comments-box')
    if (!box) {
      return
    }
    box.innerHTML = '<div class="be-fir-muted-tip">正在读取残留评论…</div>'
    const res: CommentsFetchResult = await this.service.fetchCommentsForAid(aidStr, force)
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

  private async loadReuploadsIntoModal(
    backdrop: HTMLElement,
    info: MergedVideoInfo,
    force: boolean,
  ): Promise<void> {
    const aidStr = String(info.aid)
    const box = backdrop.querySelector<HTMLElement>('#be-fir-reuploads-box')
    if (!box) {
      return
    }
    box.innerHTML = '<div class="be-fir-muted-tip">正在检索站内补档与相似稿件…</div>'
    const res: ReuploadSearchResult = await this.service.searchReuploadsForInfo(info, force)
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
