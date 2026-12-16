import { DownloadPackage } from '@/core/download'
import { pickFile } from '@/core/file-picker'
import { Toast } from '@/core/toast'
import { RecoveryService } from './recovery-service'
import { escapeHtml, isFavlistPage } from './utils'

const WIDGET_ID = 'be-fir-floating-widget'
const PANEL_MODAL_ID = 'be-fir-control-modal'

export class ControlPanel {
  private service: RecoveryService
  private onChanged: () => void
  private visible = true
  private escHandler: ((e: KeyboardEvent) => void) | null = null

  constructor(service: RecoveryService, onChanged: () => void) {
    this.service = service
    this.onChanged = onChanged
  }

  setVisible(visible: boolean): void {
    this.visible = visible
    if (!visible) {
      this.removeFloatingWidget()
    } else {
      this.updateBadge()
    }
  }

  updateBadge(): void {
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
      widget.innerHTML = `<span class="be-fir-dot be-fir-dot-idle"></span><span>失效修复</span>`
    }
  }

  private removeFloatingWidget(): void {
    document.getElementById(WIDGET_ID)?.remove()
  }

  closeModal(): void {
    if (this.escHandler) {
      window.removeEventListener('keydown', this.escHandler)
      this.escHandler = null
    }
    document.getElementById(PANEL_MODAL_ID)?.remove()
  }

  openModal(): void {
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
        Toast.info(`已重新触发 ${count} 个失效视频的多渠道查询`, '收藏夹失效视频修复', 2600)
      } else {
        Toast.info('当前页暂无失效视频', '收藏夹失效视频修复', 2200)
      }
      this.closeModal()
    })

    backdrop.querySelector('#be-fir-export-md')?.addEventListener('click', async () => {
      const md = this.service.buildExportMarkdown()
      const name = `失效收藏夹清单_${stats.folderTitle || 'favlist'}.md`
      await DownloadPackage.single(name, md)
      Toast.success('已导出 Markdown 清单', '收藏夹失效视频修复', 2200)
    })

    backdrop.querySelector('#be-fir-export-json')?.addEventListener('click', async () => {
      const jsonText = this.service.buildExportJson()
      const name = `失效收藏夹清单_${stats.folderTitle || 'favlist'}.json`
      await DownloadPackage.single(name, jsonText)
      Toast.success('已导出 JSON 清单', '收藏夹失效视频修复', 2200)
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
      Toast.success('已导出本地防丢快照', '收藏夹失效视频修复', 2200)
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
        Toast.success(`已导入 ${added} 条本地快照`, '收藏夹失效视频修复', 2600)
        this.onChanged()
        this.openModal()
      } catch {
        Toast.error('快照 JSON 解析失败，请检查文件格式', '收藏夹失效视频修复', 3000)
      }
    })

    backdrop.querySelector('#be-fir-clear-cache')?.addEventListener('click', () => {
      this.service.storage.clearResolvedCache()
      Toast.success('已清空归档查询缓存', '收藏夹失效视频修复', 2200)
      this.onChanged()
      this.openModal()
    })

    this.escHandler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        this.closeModal()
      }
    }
    window.addEventListener('keydown', this.escHandler)
  }

  destroy(): void {
    this.closeModal()
    this.removeFloatingWidget()
  }
}
