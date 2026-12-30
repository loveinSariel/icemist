# Alpha 2 检查记录

检查范围：Alpha 1 全量源码 + 第二批聊天 / 问狐狐 / 内容库改动。

## 已通过

- 全部 JavaScript 文件通过 `node --check`。
- HTML 解析检查通过，未发现重复 ID。
- HTML 引用的主要本地 CSS / JS 文件存在。
- CSS 通过 `tinycss2` 解析。
- 权重抽取逻辑测试通过：指定权重分组、屏蔽单条内容、禁用分组、全零权重均分。
- 历史数据库名称和 localStorage 前缀未更改；本批只扩展现有 root-state 数据结构。

## 尚未完成 / 未验证

- 当前运行容器的 Chromium 无法在限定时间内完成 headless 启动，因此没有把浏览器点击、iPhone 实机显示或完整端到端流程标记为通过。
- 本批没有实现普通聊天自动回复、主动消息、已读回执、聊天搜索、收藏、拍一拍真实交互和完整贴纸发送。
- 批量问卷答案逻辑是本地模拟，齐司礼专属台词仍待用户提供 / 后续细化。
- 尚未执行旧版本数据迁移；初版和 1.0 原数据库保持不动。

## 数据结构扩展

- `data.messages[]`：新增消息记录字段 `id/sender/text/image/createdAt/read`。
- `data.qnaHistory[]`：保存单条问答和批量问卷记录。
- `libraries.replies / pokes / statuses`：记录 `{id,text,group,blocked,enabled}`。
- `weights.replies / pokes / statuses`：分组权重记录 `{weight,disabled}`，兼容旧数字权重值。
