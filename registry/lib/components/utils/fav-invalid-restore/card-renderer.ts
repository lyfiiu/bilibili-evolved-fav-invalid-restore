import { RecoveryService } from './recovery-service'
import { FavMediaRecord, MergedVideoInfo } from './types'
import {
  buildCoverCandidates,
  buildDisplayTitle,
  escapeHtml,
  extractIdFromHref,
  formatDuration,
  isDefaultInvalidCover,
  isFavlistPage,
  isInvalidTitle,
} from './utils'

type CardLayoutMode = 'new' | 'old' | 'none'

const findFavCardElements = (): { mode: CardLayoutMode; cards: HTMLElement[] } => {
  let newCards = Array.from(
    document.querySelectorAll<HTMLElement>('.fav-list-main .items .bili-video-card'),
  )
  if (newCards.length === 0) {
    newCards = Array.from(document.querySelectorAll<HTMLElement>('.bili-video-card')).filter(
      el => !el.closest('.bili-header, header, .popover, .bili-dialog, .vui_dialog, .be-fir-modal'),
    )
  }
  if (newCards.length > 0) {
    return { mode: 'new', cards: newCards }
  }

  const oldCards = Array.from(
    document.querySelectorAll<HTMLElement>('ul.fav-video-list > li.small-item, li.small-item'),
  )
  if (oldCards.length > 0) {
    return { mode: 'old', cards: oldCards }
  }

  return { mode: 'none', cards: [] }
}

const isCardInvalidInDom = (card: HTMLElement): boolean => {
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

const attachImageFallback = (
  imgEl: HTMLImageElement | null,
  candidates: string[],
  fallbackBox: HTMLElement | null,
): void => {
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

export class CardRenderer {
  private service: RecoveryService
  private onOpenDetail: (aidStr: string) => void
  private renderTimer: number | null = null
  private clickBound = false

  constructor(service: RecoveryService, onOpenDetail: (aidStr: string) => void) {
    this.service = service
    this.onOpenDetail = onOpenDetail
  }

  private handleDelegatedClick = (event: MouseEvent): void => {
    const target = event.target as HTMLElement | null
    if (!target) {
      return
    }
    if (target.closest('.bili-card-dropdown, .be-dropdown, .bili-video-card__menu')) {
      return
    }
    const overlay = target.closest<HTMLElement>('.be-fir-cover-overlay')
    if (overlay) {
      const card = overlay.closest<HTMLElement>('[data-be-fir-aid]')
      const aid = card?.dataset.beFirAid
      if (aid) {
        event.preventDefault()
        event.stopPropagation()
        this.onOpenDetail(aid)
      }
      return
    }
    const restoredTitle = target.closest<HTMLElement>('.be-fir-restored-title')
    if (restoredTitle) {
      const card = restoredTitle.closest<HTMLElement>('[data-be-fir-aid]')
      const aid = card?.dataset.beFirAid
      if (aid) {
        event.preventDefault()
        event.stopPropagation()
        this.onOpenDetail(aid)
      }
    }
  }

  start(): void {
    if (!this.clickBound) {
      document.addEventListener('click', this.handleDelegatedClick, true)
      this.clickBound = true
    }
  }

  stop(): void {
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

  scheduleRender(): void {
    if (this.renderTimer !== null) {
      return
    }
    this.renderTimer = window.setTimeout(() => {
      this.renderTimer = null
      this.render()
    }, 50)
  }

  render(): void {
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

  private matchDomCardsToMedias(
    cards: HTMLElement[],
    medias: FavMediaRecord[],
  ): Array<FavMediaRecord | null> {
    const results: Array<FavMediaRecord | null> = new Array(cards.length).fill(null)
    const usedMediaIdx = new Set<number>()
    let linkAnchoredCount = 0
    let domWithLinksCount = 0

    cards.forEach((card, cardIdx) => {
      const dataAid = card.getAttribute('data-aid') || card.dataset.aid || ''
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

  private enhanceCard(card: HTMLElement, media: FavMediaRecord, mode: CardLayoutMode): void {
    const info: MergedVideoInfo = this.service.getMergedInfo(media)
    const aidStr = String(info.aid)

    // 仅定位 16:9 封面容器，绝不触碰卡片外框与副标题结构（保证 0px 排版偏移）
    const coverBox =
      mode === 'new'
        ? card.querySelector<HTMLElement>('.bili-video-card__cover, .bili-cover-card')
        : card.querySelector<HTMLElement>('a.cover, .cover')

    const titleEl =
      mode === 'new'
        ? card.querySelector<HTMLElement>('.bili-video-card__title a') ||
          card.querySelector<HTMLElement>('.bili-video-card__title span') ||
          card.querySelector<HTMLElement>('.bili-video-card__title')
        : card.querySelector<HTMLElement>('a.title, .title')

    const titleWrap =
      mode === 'new' ? card.querySelector<HTMLElement>('.bili-video-card__title') : titleEl

    const tagSummary = info.tags.slice(0, 4).join('·')
    const shotKey = info.videoshot?.imageUrl || ''
    const renderHash = `${aidStr}|${info.restoredTitle}|${info.restoredCover}|${shotKey}|${info.sourceLabel}|${info.intro.slice(0, 24)}|${tagSummary}`
    if (card.dataset.beFirHash === renderHash && card.querySelector('.be-fir-cover-overlay')) {
      return
    }
    card.dataset.beFirAid = aidStr
    card.dataset.beFirHash = renderHash
    card.classList.add('be-fir-card-enhanced')

    // 1) 原地更新标题文本（保存原文本用于 unload 完整复原；保持 B 站原生 2 行高度与省略号）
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

    // 2) 仅在 16:9 封面容器内部叠加 absolute 覆层（0 排版变动）
    if (coverBox) {
      if (coverBox.dataset.beFirOrigPos === undefined) {
        coverBox.dataset.beFirOrigPos = coverBox.style.position || ''
      }
      if (window.getComputedStyle(coverBox).position === 'static') {
        coverBox.style.position = 'relative'
      }
      let overlay = coverBox.querySelector<HTMLElement>(':scope > .be-fir-cover-overlay')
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
          overlay.querySelector<HTMLImageElement>('.be-fir-cover-img'),
          coverCandidates,
          overlay.querySelector<HTMLElement>('.be-fir-residual-cover'),
        )
      }
    }
  }

  cleanupCard(card: HTMLElement): void {
    if (!card.dataset.beFirAid && !card.classList.contains('be-fir-card-enhanced')) {
      return
    }
    delete card.dataset.beFirAid
    delete card.dataset.beFirHash
    card.classList.remove('be-fir-card-enhanced')

    card.querySelectorAll<HTMLElement>('.be-fir-restored-title').forEach(el => {
      if (el.dataset.beFirOrigTitle !== undefined) {
        el.textContent = el.dataset.beFirOrigTitle
        delete el.dataset.beFirOrigTitle
      }
      el.classList.remove('be-fir-restored-title')
    })

    card.querySelectorAll<HTMLElement>('[data-be-fir-orig-tip]').forEach(el => {
      const orig = el.dataset.beFirOrigTip || ''
      if (orig) {
        el.setAttribute('title', orig)
      } else {
        el.removeAttribute('title')
      }
      delete el.dataset.beFirOrigTip
    })

    card.querySelectorAll<HTMLElement>('[data-be-fir-orig-pos]').forEach(el => {
      el.style.position = el.dataset.beFirOrigPos || ''
      delete el.dataset.beFirOrigPos
    })

    card.querySelectorAll('.be-fir-cover-overlay').forEach(n => n.remove())
  }

  cleanupAll(): void {
    document
      .querySelectorAll<HTMLElement>('.be-fir-card-enhanced, [data-be-fir-aid]')
      .forEach(card => this.cleanupCard(card))
  }
}
