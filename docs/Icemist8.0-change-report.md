# Icemist 8.0 变更记录

## 基准
- 唯一代码基准：`Icemist7.0-revised.zip`
- 原始 7.0 文件未覆盖。

## 新增功能
- 聊天消息操作菜单新增「引用回复」。
- 输入框上方增加引用预览与取消操作；取消引用不清除输入内容。
- 消息对象新增可选 `replyTo` 快照字段，包含原消息 ID、发送者、类型和内容摘要。
- 引用卡片可定位原消息；原消息被删除后仍保留引用快照。
- 文字、图片、表情包、问卷和通话记录支持引用。
- 齐司礼被动自动回复的第一条消息关联触发该轮回复的最新用户消息；字卡内容与原回复调度逻辑不变。
- 全量与文本备份沿用原数据快照机制，`replyTo` 随消息对象保留。

## 修改文件
- `js/modules/chat.js`（引用状态、消息元数据、双方引用显示与定位）
- `js/app.js`、`js/config.js`、`js/modules/data-manager.js`（8.0 版本标识与备份界面文案）
- `index.html`
- `css/app.css`
- `sw.js`（仅更新静态资源缓存版本，确保 8.0 新资源生效）
- `manifest.webmanifest`、`package.json`、`README.md`
- 新增 `tests/icemist8-quote-reply.test.mjs`

## 验证
- `npm test`：57 项通过，0 项失败。
- `npm run check`：通过。
- `js/` 下全部 JavaScript 文件 `node --check`：通过。
- 尚未进行浏览器端视觉验收或 iPhone Safari 真机验收。
