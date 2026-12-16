import { defineComponentMetadata } from '@/components/define'
import { ComponentEntry } from '@/components/types'
import { childListSubtree, urlChange } from '@/core/observer'
import { addComponentListener, getComponentSettings, removeComponentListener } from '@/core/settings'
import { select } from '@/core/spin-query'
import { spaceFavoriteListUrls } from '@/core/utils/urls'
import { CardRenderer } from './card-renderer'
import { ControlPanel } from './control-panel'
import { DetailModal } from './detail-modal'
import { componentName, displayName, FavInvalidRestoreOptions, options } from './options'
import { RecoveryService } from './recovery-service'
import { isFavlistPage } from './utils'

let service: RecoveryService | null = null
let renderer: CardRenderer | null = null
let detailModal: DetailModal | null = null
let controlPanel: ControlPanel | null = null
let domObserver: MutationObserver | null = null
let active = false
let urlListenerBound = false
let beforeUnloadBound = false
let fallbackTimers: number[] = []

const watchedOptionKeys: (keyof FavInvalidRestoreOptions)[] = [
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

const isOwnMutation = (records: MutationRecord[]): boolean => {
  if (records.length === 0) {
    return false
  }
  return records.every(record => {
    const target = record.target as HTMLElement | null
    if (target?.closest?.('.be-fir-cover-overlay, .be-fir-modal-backdrop, #be-fir-floating-widget')) {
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
      const el = node as HTMLElement
      return (
        el.classList.contains('be-fir-cover-overlay') ||
        el.classList.contains('be-fir-modal-backdrop') ||
        el.id === 'be-fir-floating-widget'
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
  const { options: currentOptions } = getComponentSettings<FavInvalidRestoreOptions>(componentName)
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
  const { options: currentOptions } = getComponentSettings<FavInvalidRestoreOptions>(componentName)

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

const entry: ComponentEntry<FavInvalidRestoreOptions> = () => {
  activate()
  watchedOptionKeys.forEach(key => {
    addComponentListener(`${componentName}.${key}`, refreshOptions)
  })
}

export const component = defineComponentMetadata({
  name: componentName,
  displayName,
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
      style: () => import('./fav-invalid-restore.scss'),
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
