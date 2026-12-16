import { defineOptionsMetadata, OptionsOfMetadata } from '@/components/define'
import { getNumberValidator } from '@/core/utils'

export const componentName = 'favInvalidRestore'
export const displayName = '收藏夹失效视频修复'

export const options = defineOptionsMetadata({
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

export type FavInvalidRestoreOptions = OptionsOfMetadata<typeof options>
