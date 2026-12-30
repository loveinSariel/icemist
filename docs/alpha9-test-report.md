# Icemist 3.0 · Alpha 9 测试报告

## 自动化检查结果

| 检查项目 | 结果 |
|---|---|
| 全部 JavaScript 文件 `node --check` | 通过 |
| Alpha 6 逻辑与模拟天气测试 | 通过 |
| Alpha 7 逻辑回归 | 通过 |
| Alpha 8 逻辑回归 | 通过 |
| Alpha 9 逻辑回归 | 通过 |
| Alpha 9 路由焦点 / inert 测试 | 通过 |
| CSS 解析 | `app.css` 697 条规则、`tokens.css` 1 条规则，均无解析错误 |
| HTML ID 检查 | 140 个 ID，无重复 |
| 相对路径资源检查 | 5 个引用，均存在 |
| 网站图标 HTTP 检查 | `favicon.ico` 返回 HTTP 200 |
| 游戏字卡 | 仍为原有 85 条，未新增或改写台词 |
| 旧备份兼容性 | Alpha 8 / 2.0 与 3.0 完整备份格式检查通过 |

执行命令：

```bash
find js -name "*.js" -type f -exec node --check {} \;
node tests/alpha6-logic.test.mjs
node tests/alpha7-logic.test.mjs
node tests/alpha8-logic.test.mjs
node tests/alpha9-logic.test.mjs
node tests/alpha9-router.test.mjs
```

## 浏览器验收边界

本次尝试使用无头 Chromium 打开本地 HTTP 地址和 `file://` 项目路径时，浏览器均返回 `ERR_BLOCKED_BY_ADMINISTRATOR` / “Your organization doesn’t allow you to view this site”。因此本报告**不宣称**已完成浏览器端到端点击测试，也没有完成 Microsoft Edge 或 iPhone Safari 的实机验收。鼠标拖动、手机触摸滑动和界面切换仍需在用户自己的浏览器中实际操作确认。
