# DS-Bot Token 用量（DeepSeek Harness 插件）

简体中文 | [English](README.en.md) | [日本語](README.ja.md) | [한국어](README.ko.md) | [Français](README.fr.md)

从 [DS-Bot](https://github.com/Fei-Craft/DS-Bot) 中抽出 Token 用量账本和用量页面，做成独立的 DSH Web 插件。不加载也不依赖 DS Bot。

![Token 用量仪表盘](docs/screenshot.png)

## 功能

- 侧边栏入口 **Token 用量**（Token usage），在主栏打开全宽仪表盘。
- 根据 DSH Session 日志重建小时 Token 账本，保存在 `$DSH_HOME/token-usage/usage.sqlite`。
- 实时计量不会写入 Session 日志的模型调用（会话标题、压缩、交接和其他辅助调用）。
- 时间范围：1 天（今天按浏览器时区逐小时统计，并与昨天同一时段对比）、7 天、30 天、12 周、12 个月和自定义日期范围。
- 按模型堆叠的 Token 走势、缓存命中率、输出 Token、调用次数和环比变化。
- 概览对模型排行；Token 走势按模型堆叠，点击图例项或模型行打开下钻（占比环图、Token 类型拆分、用途列表和年度活跃热力图）。模型下钻会列出使用过该模型的会话。
- 会话颜色图例；模型颜色编辑器，保存在浏览器 localStorage。
- 点击会话或模型打开下钻，包含占比环图、Token 类型拆分、用途列表和活跃热力图，并可返回全部用量。
- 键盘与屏幕阅读器支持：图表柱可聚焦并带完整 Token 拆分标签，热力图提供视觉隐藏的每日表格。
- 简体中文和英文界面，跟随 DSH 区域设置及明暗主题 Token。

## 数据模型

每条计费的模型调用是一行，以 Session、提供商、模型、用途类型和 15 分钟时段为键。Token 计数包括 `input`、`cacheRead`、`cacheWrite`、`output` 和 `calls`。缓存写入像 DS-Bot 一样显示为输入。归属于某个 Session 的用量显示该 Session 的标题（无标题时显示短 id）。不属于任何 Session 的辅助调用显示在 **其他** 下。

账本由 Session 日志推导。删除数据库是安全的：下次扫描会从 DSH 的 Session 日志重建；只会丢失删除前实时计量的调用。

## 配置

插件行 `ds-bot-token-usage` 在 `config` 下接受以下可选键：

| 键 | 默认值 | 含义 |
| --- | --- | --- |
| `usageViewWaitMs` | `2000` | 视图请求等待进行中的扫描多久，之后先用当前数据返回。 |
| `usageRescanAfterMs` | `5000` | 视图请求触发的两次扫描之间的最小间隔。 |
| `usageScanParallel` | 按 CPU 取 4 到 8 | 一次扫描中并发读取 Session 的数量。 |
| `usageScanTimeoutMs` | `180000` | 单次扫描的时间预算。 |
| `usageScanSliceMs` | `12` | 两次 Session 读取之间让出事件循环的时间片。 |

插件从行配置读取这些键，不声明 schema，因此除非要针对某台机器调优，否则可以省略。

## HTTP 接口

`GET api/token-usage/view?timeZone=<IANA zone>` 以 JSON 返回聚合后的视图。该路由注册在 DSH 的 `webServer` 上，因此继承 DSH 鉴权且只允许 owner 主体访问。它不读取凭据，也不向其他位置发送数据。

## 安装

### 从 npm 安装

把已发布的包安装到 DSH profile（以 `web` profile 为例）：

```sh
dsh plugin --profile web add ds-bot-token-usage
```

也可以在 Web 界面安装：打开 **插件 → 添加插件**，选择 npm 包并确认。插件行名为 `ds-bot-token-usage`。

如果插件没有被热加载，请重启 DSH。然后打开侧边栏入口 **Token 用量**。

### 从本地 checkout 安装

适合开发或运行尚未发布的提交：

```sh
git clone https://github.com/cyhano/ds-bot-token-usage.git
cd ds-bot-token-usage
npm install
npm run build
```

然后把这个目录加到 **插件 → 添加插件**（或把绝对目录路径传给 DSH 插件管理器）。提交的 `client.js` 已是最新，只有编辑 `src/client` 后才需要 `npm run build`。

### 环境要求与说明

- DeepSeek Harness `0.3.0-rc.4` 或 0.3 / 0.4 系列中更新的版本（`engines.dsh`: `^0.3.0-rc.4 || ^0.4.0-rc.1`）。
- 用量数据保存在 `$DSH_HOME/token-usage/usage.sqlite`；按需从 DSH Session 日志重建。移除插件不会删除该数据目录。
- 面板通过 DSH 自带的鉴权路由 `GET api/token-usage/view` 读取数据，不会开放额外端口或服务。

## 开发

```sh
npm run typecheck
npm run lint
npm run build:check
npm test
```

`client.js` 由 `scripts/build-client.mjs` 从 `src/client` 生成并提交，因此 linked 安装不需要构建步骤。

## 归属

派生自 DS Bot（Apache-2.0）。见 [NOTICE](NOTICE) 和 [LICENSE](LICENSE)。

## 验证

- `npm run check`：对 host 模块做 TypeScript checkJs、ESLint、打包新鲜度检查、29 个 node:test 用例（折叠、SQLite 账本时段与迁移、增量扫描与封存、fork 标题清理、辅助调用实时计量、视图聚合、HTTP 路由、字典一致性和用途标签）。
- 运行中的 DSH 实例（`http://127.0.0.1:3080`）：作为 linked profile bundle 安装，并在真实浏览器里测试中文/英文、明/暗主题、1440/1024/390 px、时间范围、自定义跨度、悬停提示、模型颜色编辑器以及会话/模型下钻，控制台无报错。
- 交叉核对：SQLite `calls` 表与最近 Session 日志独立折叠到各自同步水位的结果一致。

## 收录授权

This project authorizes [DSH Plugin](https://dsh-plugin.org/) to list this repository and display its plugin information.
