# Icemist 4.0 Test Candidate 1 — Change Report

基于 Icemist 4.0 Alpha 01 工作副本制作。此包用于 GitHub 部署与设备实测，不宣称为完成全部需求的正式版。

## 本轮修正

- 修正模拟通话来电/拨出等待超时后的清理：清除通话计时器、重置计时起点与缩小状态，并恢复通话浮层状态。
- 来电与拨出等待超时均写入独立的「未接听」通话记录，保留方向与不同备注。
- 对话结束与拒绝通话时统一清除浮层缩小状态，避免下一次通话继承旧 UI 状态。
- 将等待接听时长集中为 `CALL_RING_TIMEOUT_MS` 常量（30 秒）；没有新增用户未要求的自动挂断设置。
- 增加测试脚本与通话回归检查。

## 数据保护

- 保留 `Icemist2` IndexedDB 与 `icemist2:` localStorage 的原有存储实现。
- 未加入清库、删除用户数据或更换数据库名称的逻辑。
- Service Worker 只缓存静态外壳资源，不接触 IndexedDB / localStorage。

## 自动化验证

- 执行命令：`npm test`
- 执行命令：`npm run check`
- 本报告对应的具体通过数量以随包的终端测试结果为准；不代表真实 iPhone Safari / 主屏幕实机测试。

## 尚待实机验收

- iPhone 17 Pro Max：主屏幕安装、状态栏/灵动岛/安全区、中文输入法、键盘弹出与收起、横竖屏与滚动。
- GitHub Pages 子路径部署下的 Manifest 与 Service Worker 注册/更新。
- Safari 实际 PWA 缓存、离线提示与 IndexedDB 数据持续性。
- 语音通话目前是纯界面模拟，不会启用麦克风、扬声器或真实电话网络。
