# Codex Context

简体中文 · [English](README.en.md)

在本机查看 Codex 每一次请求带了什么、哪一步让窗口变大，以及多个 Agent 如何协作。界面和交互参考 [bowenliang123/dsh-context](https://github.com/bowenliang123/dsh-context)，数据源改为 Codex 的本机会话日志。

这个项目起于一个实际的调试需求。排查 Codex 为什么没沿用前文、某次工具调用为何占了大量 Token，或者上下文压缩前后发生了什么时，可以回到对应请求，检查当时的输入、工具结果和窗口变化。

本仓库包含可安装的 Codex 插件、独立命令行和浏览器查看器。已附构建产物，**使用时只需 Node.js 22.15 或更高版本**。查看器不需要 API Key，也不用先运行 `npm install`。

## 快速使用 · 交给 Codex 安装

在能访问本机会话日志的 Codex 对话中，附上这份 [README.md](https://github.com/KickaStone/codex-context-viewer/blob/main/README.md) 或直接发它的 GitHub 链接。可以复制下面这句话。

```text
请按这份 README 在本机安装 Codex Context Viewer，验证安装成功后打开当前会话的上下文查看器，并把可点击的本地链接发给我。
```

Codex 可以从 [GitHub Releases](https://github.com/KickaStone/codex-context-viewer/releases/latest) 下载并解压预构建包，在安装目录里运行 `npm run plugin:install`，再用 `npm run open -- --no-open` 获取链接。安装步骤需要 Node.js 22.15 或更高版本和支持 `codex plugin` 的 Codex CLI。

![Codex Context 的会话统计、请求时间线和上下文浏览器，使用虚构的演示数据](docs/context.png)

## 立即打开

在仓库根目录或解压后的目录里运行以下任一命令。

```bash
# 仅用内置的虚构会话试用
node plugins/codex-context/dist/context.cjs open --demo

# 查看所有本机会话
npm run open -- --overview

# 从 Codex 进程中打开当前会话，普通终端没有当前会话时打开总览
npm run open
```

浏览器和运行命令的进程需要在同一台电脑上。没有浏览器启动器时，复制终端打印的完整链接。链接中含本机访问密钥，请勿转发。网页载入后会从地址栏移除密钥，在该标签页的会话存储中保留。

## 在 Codex 中使用

安装需要支持 `codex plugin` 的 Codex CLI。项目采用[本地插件市场](https://developers.openai.com/plugins/build/plugins)，市场清单位于 [`.agents/plugins/marketplace.json`](.agents/plugins/marketplace.json)。

```bash
npm run plugin:install
```

在新对话中输入 `$` 搜索 **Codex Context**，也可以通过插件选择器添加它。用本项目测试的 Codex CLI 0.180.0 注册的技能全名是 `codex-context:context`。若桌面端尚未刷新插件列表，请重启应用后打开新对话。

| 想做的事 | 给 Codex 的指令 |
| --- | --- |
| 打开当前会话 | `$codex-context:context 打开当前会话的上下文查看器` |
| 与聊天并排查看 | `$codex-context:context 打开精简面板` |
| 跨会话排查 | `$codex-context:context 打开上下文洞察` |
| 查看子 Agent | `$codex-context:context 打开编队` |
| 在聊天内看数字 | `$codex-context:context 只汇总当前窗口、累计用量和最近六步变化` |

插件技能返回可点击的本地网页链接。完整仪表板与精简面板可以互相切换。查看器的 **Codex ↗** 使用[桌面端深链接](https://learn.chatgpt.com/docs/app/commands)返回原会话，需要系统已注册 `codex://`。会话详情里也可以复制 `codex resume` 命令。

这个版本不修改 Codex 应用程序或系统提示词。上游的原生侧栏和 `/context` 弹窗由本地网页、精简面板和技能入口承接。它没有向 Codex 注册同名斜杠命令。桌面端、CLI 和 IDE 对插件的支持范围见 [OpenAI 的插件说明](https://learn.chatgpt.com/docs/plugins)。即使客户端没有插件选择器，也能从终端打开本地日志。

### 更新和卸载

本地市场记住安装目录。请保留该目录。如修改了源码，先运行 `npm run build`，再重复安装。更新前用下方第一条命令停止旧查看器。

```bash
node plugins/codex-context/dist/context.cjs stop
node plugins/codex-context/dist/context.cjs stop --demo
npm run plugin:remove
```

安装脚本只注册本地市场 `codex-context-local` 并安装 `codex-context@codex-context-local`。卸载脚本移除这个插件及该独立市场。查看器不会删除或修改原始会话。要清除主题和单价偏好，可在查看器设置中恢复默认。

## 常用操作

| 页面 | 能做什么 |
| --- | --- |
| [上下文洞察](docs/overview.png) | 查看近七天用量图、活动热力图、缓存命中率、活跃时间和估算费用。按日期、工作区、归档状态、主会话或子 Agent 筛选。点技能、工具、程序排行可进一步筛选。 |
| [上下文](docs/context.png) | 区分会话累计用量和当前窗口占用。查看输入输出、工具、技能、额度采样与耗时分解，点击统计项跳到对应明细。 |
| 请求时间线 | 按步骤或轮次看全量与增量。切换耗时、缓存或输出速度曲线。可按消息顺序显示 DNA、聚合总览、缩放、平移、定位最大增长、最大回落和最久请求。 |
| [上下文浏览器](docs/browser.png) | 查看系统提示词、工具定义、用户消息、注入内容、技能、助手消息及工具结果。可搜全文、看矩形树图、切换原文与 Markdown、对比前一步或前一轮、检查调用与结果、预览内嵌图片。 |
| [上下文事件、文件和命令](docs/activity.png) | 跳到压缩、回滚、模型变更、异常等事件。按文件看读写、搜索命中与补丁行数。按程序、状态和耗时筛选命令，查看退出码与输出。 |
| [编队](docs/fleet.png) | 查看父子 Agent 网络、活跃时间内的上下文增长、各成员用量、协作泳道、任务描述、回报和运行状态。支持从子 Agent 反查整个编队。 |
| [精简面板](docs/panel.png) | 适合与聊天并排放置。保留当前组成、最近请求、消息浏览器和相关 Agent。 |
| 会话记录与导出 | 查看历史消息、已被压缩的内容和工具调用。可导出单个会话的 JSON 指标、逐步骤 CSV、Markdown 摘要或跨会话 CSV。默认导出不含消息正文、文件路径、工具参数或命令。 |
| 设置 | 中文和英文、系统主题或明暗主题、紧凑密度、刷新、分组、图表与排序默认值、模型单价。偏好保存在本机浏览器中。 |

### 一个排查例子

1. 在上下文时间线点击 **最大增长**，固定增长最多的请求。也可悬停预览，移出图表会恢复之前的选择。
2. 在上下文浏览器选择 **比前步** 和 **增量**，按 **大小** 排序。展开工具结果即可同时检查调用参数与返回内容。
3. 如果出现骤降，点击 **最大回落**，对照上下文事件里的压缩或回滚记录。选择压缩前的步骤仍能回看当时的输入。
4. 点击 **当前** 恢复实时状态。切换到 **编队** 可以进一步判断用量来自当前线程还是子 Agent。

按 `Ctrl+K` 或 `⌘ K` 搜索会话。让时间线获得焦点后使用左右键切换、`Home` 和 `End` 跳至两端、`Esc` 取消固定。使用 `Ctrl`、`⌘` 或 `Alt` 加滚轮缩放，`Shift` 加滚轮或触控板横向手势平移。

## 命令行

以下命令均从项目根目录运行。`npm run open` 等价于 `node plugins/codex-context/dist/context.cjs open`。

```bash
# 前台运行，终端打印链接，Ctrl+C 结束
npm start -- --no-open

# 最近会话列表与指定会话的纯文本或 JSON 摘要
node plugins/codex-context/dist/context.cjs list --limit 10
node plugins/codex-context/dist/context.cjs summary --session latest
node plugins/codex-context/dist/context.cjs summary --session THREAD_ID --json

# 指定 Codex 数据根目录、端口与视图
npm run open -- --home /path/to/codex-home --overview --port 0
npm run open -- --session THREAD_ID --panel
npm run open -- --session THREAD_ID --fleet

# 显示已运行实例的私有链接，或关闭它
node plugins/codex-context/dist/context.cjs status
node plugins/codex-context/dist/context.cjs stop
```

- 会话目录依次取 `--home`、`CODEX_HOME`、`~/.codex`。手动指定目录时需显式指定会话。`--session current` 使用 `CODEX_THREAD_ID`，`--session latest` 选择最新未归档主会话。`summary` 在无法识别当前会话时会提示指定 ID。
- `open` 复用同一数据目录的本机服务。默认端口为 43127，演示为 43128，默认端口被占用时会换用可用端口。`--port 0` 为新服务选择随机端口。`--no-open` 仅打印链接，`--json` 可供其他本机工具读取。
- 本机会话查看器默认保持运行，后台演示服务默认空闲 30 分钟后退出。可用 `--idle 10` 指定分钟数，`--idle 0` 关闭超时。前台 `serve` 默认不超时，已有实例时会复用。使用自定义 `--home` 或 `--demo` 后，查询和停止时请带上相同选项。
- 电脑重启或执行 `stop` 后，旧链接会失效。重新调用 Codex 技能或运行 `npm run open` 可获得新链接。
- 默认每 4 秒检查日志变化，浏览器标签页不可见时暂停轮询。首次扫描会在后台建立内存索引。点击“实时”可暂停，点击刷新图标可立即重新扫描。

## 数据和隐私

- 只解析 `sessions/`、`archived_sessions/` 与可选的 `session_index.jsonl`。支持 `.jsonl`、`.jsonl.zst`、`.jsonl.gz` 和带历史引用的分段日志。没有落盘的远端会话无法展示。
- 实报用量优先取逐请求记录，兼容旧式 `token_count`。缓存输入已经包含在输入中，推理输出已经包含在输出中。分类、当前占用和费用有估算成分。API 参考价与订阅扣费可能不同。详见[数据来源和计算方法](docs/measurement.md)。
- 服务只监听 `127.0.0.1`，要求本机密钥，静态资源随包提供。运行查看器不会把会话上传到外部服务。历史 Markdown 中的 HTML、外部图片和链接不会执行或加载。日志中记录的文件名不会被用来读取磁盘文件。
- 持有有效链接并能访问这台电脑回环地址的人可以浏览所选 Codex 目录中的全部可读会话。日志可能含代码、个人信息和工具输出。不要公开链接、将端口暴露到网络或分享未经检查的截图。CLI 的 `list` 包含会话标题，统计导出的文件名可能包含线程 ID。

## 开发和验证

```bash
npm ci
npm run build
npm test

# 仅浏览器测试需要 Chromium。已有浏览器时也可设置 CHROMIUM_PATH
npx playwright-core install chromium
npm run check

# 仅插件集成测试需要本机 Codex CLI，测试使用临时 CODEX_HOME
npm run test:plugin

# 可选。使用本机真实日志交叉核对总量，只输出统计
npm run audit:local

# 使用虚构数据重新生成说明图片。打包时需要 Info-ZIP 的 zip
npm run screenshots
npm run release
```

- [`src/core/`](src/core/) 负责日志投影、时间、计量与活动识别。
- [`src/server/`](src/server/) 负责流式解压、历史分页、内存索引、本地服务与命令行。
- [`src/client/`](src/client/) 是 React 查看器。构建会将浏览器和 Node.js 代码一起写入 [`plugins/codex-context/dist/`](plugins/codex-context/dist/)。
- [`tests/`](tests/) 存放合成日志测试。`npm run check` 包括类型检查、单元测试、构建和 Playwright 端到端测试，默认不读取个人会话。

## 来源和许可

本项目是 [dsh-context](https://github.com/bowenliang123/dsh-context/tree/6d7268877ad24099bb74d5685522a3735f68baeb) 的独立 Codex 移植，保留了上游的仪表板组织与配色，适配了程序名识别、矩形树图、名称颜色和文本差异算法。感谢 bowenliang123 以及原项目贡献者。

采用 [Apache License 2.0](LICENSE)。改动说明见 [NOTICE](NOTICE)，随包依赖许可见 [THIRD_PARTY_LICENSES.txt](plugins/codex-context/THIRD_PARTY_LICENSES.txt)。
