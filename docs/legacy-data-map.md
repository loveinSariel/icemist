# 初版与 1.0 数据迁移说明

本文记录旧版本源码中的数据位置，以及 Alpha 7 当前能识别的范围。

## 初版 / ChatApp（`icemist.zip`）

- `js/config.js` 声明 `APP_PREFIX = 'CHAT_APP_V3_'`。
- `js/utils.js` 将 LocalForage 配置为 IndexedDB 数据库 `ChatApp_V3`、object store `chat_data`。
- 聊天数据按会话键保存：`CHAT_APP_V3_${SESSION_ID}_chatMessages`。
- 会话清单与最近会话 ID 使用 `CHAT_APP_V3_sessionList`、`CHAT_APP_V3_lastSessionId`。
- 部分独立模块还使用 `icemist_moments_v1`、`icemist_moments_profile_v1`、`icemist_diary_data_v1`、`icemist_qna_history_v1`、`icemist_desktop_cfg_v1` 等 localStorage 键。
- 初版备份引擎可导出 v4 JSON（包含 `localforage`、`localStorage` 和 `mediaStore`），也可导出 v5 ZIP（JSON 索引与媒体文件分离）。

## 1.0（`icemist1.0.zip`）

- 主要 localStorage 键使用 `icemist_` 前缀。
- 聊天记录键采用 `icemist_messages_${sessionId}`。
- 主要键包括设置、外观、自定义回复、贴纸、拍一拍、信箱、纪念日、占卜历史、主题方案、桌面卡片、朋友圈、主动消息配置和问狐狐配置。
- `js/backup.js` 会收集 `icemist_` localStorage 项和 LocalForage 媒体项。默认可导出 ZIP（`localstorage.json`、`localforage_media.json`、`manifest.json`）；如果 JSZip 不可用，会退回 JSON（`manifest`、`snapshot`、`media`）。

## Alpha 7 当前迁移行为

- 2.0 使用独立 IndexedDB 数据库 `Icemist2` 和独立 localStorage 前缀 `icemist2:`。
- 「扫描本机旧版本数据」仅扫描**相同浏览器来源**下的 `localStorage` 与已知的 `ChatApp_V3`、`localforage` IndexedDB 数据库。来源不同（协议、域名或端口不同）时，浏览器隔离数据，无法跨来源读取。
- 「选择旧版 JSON 备份」当前识别初版 ChatApp v4/v5 JSON 容器和 1.0 JSON 备份容器。旧版 ZIP 包暂不支持直接解析。对于 ChatApp v5 JSON 若媒体仅存在于 ZIP 内的独立文件，JSON 无法还原缺失的媒体本体。
- 迁移前先预览识别到的数量；只有用户确认后才进行合并。旧数据库、旧键值和原始备份文件不会被删除或改写。
- 已映射的字段会写入 2.0 的资料、设置、字卡、消息、朋友圈、日记、信箱、纪念日、占卜历史和其他模块；无法映射的完整原始键值和 IndexedDB 记录会放入 `data.legacyArchive`，供后续人工核对或进一步映射。
- `data.legacyArchive` 是原始数据保护存档，不代表里面的每一个旧字段都已经自动显示在新页面。旧版自定义图片与贴纸若依赖分离的媒体文件，需特别核验。

## 数据导入的两种模式

- **Icemist 2.0 完整备份**：预览并确认后，整包替换当前 2.0 状态。导入前先导出当前数据。
- **初版 / 1.0 旧数据**：预览并确认后，合并到当前 2.0 状态；按记录 ID 去重，不删除旧版来源。
