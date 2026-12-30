# Icemist 3.0 Alpha 11.3 变更报告

## 基础版本
- 修改基准：用户提供的 Icemist 3.0 Alpha 11.2 完整项目
- 版本：Icemist 3.0 Alpha 11.3
- 本次重点：聊天页 iPhone 适配、全站颜色自定义、Milk 参考字体、桌面背景图片显示修复。

## 1. 聊天页面
- 将聊天页单独设置为动态视口高度布局（100dvh），顶部栏固定占位，聊天工作区填充剩余高度。
- 消息列表保留独立纵向滚动。
- 快捷功能栏和输入框固定在聊天工作区底部。
- 输入框下方使用 iPhone safe-area inset，避免底部手势区域挤压输入框。
- 聊天背景图应用到完整 chat-workspace，而不只依赖消息列表区域；覆盖输入框上方的整个工作区，不再露出 app-shell 的底色。

## 2. 全站颜色自定义
- 保留原有薄荷青默认主题。
- 新增 19 项独立颜色变量，涵盖公告卡片、情侣名片基础底色、主页图标底色/边框、功能页顶栏、通用卡片、表单输入框、聊天快捷栏、朋友圈卡片、游戏卡片、设置卡片、弹窗、选中状态、提示文字、时间戳、链接、分隔线和标签等。
- 颜色设置按全局基础、主页桌面、功能页面、聊天界面、主题强调分组显示。
- 每项保留取色器和 HEX 输入，沿用原有主题方案保存/应用/重命名/删除机制。
- 新增颜色在旧数据读取时由默认值深度补齐，不要求清空或重建本地数据。

## 3. 字体
- 根据 milk-main.zip 的实际 CSS，参考字体为 Noto Serif SC，网站通过 Google Fonts CSS 加载该字体。
- Icemist 新增 Noto Serif SC 的 Google Fonts stylesheet 引用，并设置 Noto Serif SC、Songti SC、STSong、Noto Serif CJK SC 的 iOS/中文衬线后备栈。
- 新增“Milk 参考字体（Noto Serif SC）”选项，并设为新默认字体。
- 说明：本次没有在 milk-main.zip 中找到本地字体二进制文件，因此采用 Google Fonts 在线加载；若网络无法访问 Google Fonts，iOS Safari 将使用系统宋体后备字体，而不是保证离线呈现 Noto Serif SC。

## 4. 桌面背景图片
- 修复桌面 screen-home 自身不透明纯色背景覆盖 body/app-shell 自定义图片的问题。
- 图片模式下将上传图片同时应用到 app-shell 背景，主页屏幕背景透明，图片才能完整显现。
- 上传桌面背景时仍会自动将背景模式切换为 image；清除图片后按现有逻辑恢复纯色背景。

## 数据兼容
- 未修改 IndexedDB/localStorage 数据库标识。
- 未更改已有数据结构的含义；旧版 appearance.colors 会自动补入新增颜色的默认值。
- 未修改聊天记录、字卡、朋友圈、信箱、日记和游戏数据。

## 未完成的实机验收
- 当前环境未能启动可交互的真实浏览器进行 Edge 和 iPhone Safari 端到端测试。
- 本报告中的通过项为自动化逻辑测试、JS 语法检查、CSS 解析、HTML 结构及资源引用检查，不等于已完成 iPhone 17 Pro Max 实机验收。
