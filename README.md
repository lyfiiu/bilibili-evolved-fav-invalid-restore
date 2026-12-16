# Bilibili-Evolved 收藏夹失效视频修复 (`favInvalidRestore`)

为 [Bilibili-Evolved](https://github.com/the1812/Bilibili-Evolved) 开发的第三方自定义组件，在个人空间收藏夹页面中多渠道恢复**已失效视频**的封面、标题、UP 主、简介、标签、分 P、残留评论与站内/跨平台补档线索，同时**严格保持收藏夹原有排版不变（0px 排版偏移）**。

## 主要特性

- **7 渠道渐进式恢复**（全部免签名、不保存任何 Cookie / Token / `access_key`）：
  1. **本地防丢快照**：浏览收藏夹时自动记录正常视频元数据，未来失效可直接无损还原，支持 JSON 备份/导入。
  2. **B 站官方残留接口**：被动捕获收藏夹接口残留的简介、UP 主、AV/BV、时长、收藏/投稿时间、播放/弹幕/收藏统计；自动补充查询视频标签（`/x/tag/archive/tags`）、分 P 列表（`/x/player/pagelist`，单 P 可辅助推测原标题）与无封面时的预览帧（`/x/player/videoshot`）。
  3. **BiliPlus 双层归档**：先以批量接口（`hd.biliplus.com/api/aidinfo`）单次请求预查整页，再按队列补全完整简介、分区与分 P，封面支持多 CDN 自动回退。
  4. **唧唧（JijiDown）归档**：作为独立第三方归档源补充标题、封面、简介与标签。
  5. **Wayback Machine 快照**：标题或封面仍缺失时检索 Internet Archive 快照并保留直达链接。
  6. **按需残留热评预览**：打开详情时尝试读取未关闭的稿件评论区（`/x/v2/reply`）。
  7. **按需站内补档检索 + 13 个跨平台检索入口**：按原标题与原 BV/AV 号检索 B 站疑似补档视频，并提供 B 站补档、BiliPlus、唧唧、Wayback、YouTube、抖音、小红书、AcFun、Niconico、Bing、Google、百度一键搜索。
- **严格零排版变动**：仅在原有 16:9 封面容器内部叠加绝对定位覆层并原地更新标题文本，不修改卡片外框尺寸、网格列数、副标题行 DOM 与原生 `⋮` 操作菜单；支持 `reload` 与 `unload` 完整还原。
- **深色模式与清单导出**：完全采用 Bilibili-Evolved 官方 `--be-color-*` 变量；点击右下角避让式悬浮条可导出本页失效视频清单（Markdown / JSON）及管理本地快照。

## 安装方式

### 方式一：通过 Bilibili-Evolved 在线功能库安装（推荐）

在 Bilibili-Evolved **功能库**中搜索 **收藏夹失效视频修复** 直接安装。

### 方式二：本地单文件导入

1. 下载 [`dist/fav-invalid-restore.js`](./dist/fav-invalid-restore.js)。
2. 打开 Bilibili-Evolved 面板 -> **功能库** -> 点击顶部 **本地浏览**，选择 `fav-invalid-restore.js` 完成安装。
3. 刷新 B 站个人空间收藏夹页面即可生效；可在 **设置 -> 工具 -> 收藏夹失效视频修复** 中独立开关各还原渠道。

## 源码目录结构

- `dist/fav-invalid-restore.js`：可直接安装的单文件版本
- `registry/lib/components/utils/fav-invalid-restore/`：Bilibili-Evolved 标准源码结构（TypeScript + SCSS + 文档）
