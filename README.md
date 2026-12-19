# 基于大语言模型的多源热点信息监控平台

本项目是本科毕业设计原型，用于按关键词采集多个公开信息源，经规则匹配、去重和新鲜度处理后调用大语言模型辅助分析，并在网页中查看热点、任务状态和站内通知。

## 已实现能力

- 关键词新增、编辑、启停、软删除，以及扩展开关和缓存时长配置。
- 六个来源的独立采集与状态记录；单一来源受限或失败时保留明确状态，不伪装成空结果。
- 关键词匹配、精确去重、SimHash 近似去重、新鲜度标记和 OpenRouter 结构化分析。
- 仪表盘、热点筛选/排序/详情、采集任务页面和站内通知铃铛。
- Socket.io 实时事件与断线后的 REST 补拉；可配置的 node-cron 定时采集。

## 技术栈

Node.js、Express 5、Prisma + SQLite、React 19、Vite 6、TailwindCSS 4、Socket.io、node-cron、OpenRouter。项目使用 JavaScript/ESM。

## 目录结构

```text
server/
  prisma/       Prisma schema 与数据库迁移
  src/
    adapters/   六个来源适配器
    routes/     REST 路由
    services/   采集、分析、通知与业务服务
  test/         离线服务端测试和响应夹具
client/
  src/
    api/        前端 API 封装
    components/ 页面共享组件
    pages/      仪表盘、热点、关键词和采集任务页面
    lib/        纯函数与展示逻辑
  test/         Node 内置测试
docs/           需求、方案、选型和进度/测试记录
```

## 快速开始

需要 Node.js 20 或更高版本。在仓库根目录执行：

```sh
npm install
cp server/.env.example server/.env
npm run prisma:migrate:dev -w server
npm run dev:server
npm run dev:client
```

Windows PowerShell 可用以下命令复制环境变量示例：

```powershell
Copy-Item server\.env.example server\.env
```

在 `server/.env` 中填写 `OPENROUTER_API_KEY`，然后打开 <http://localhost:5173>。两个开发服务分别在独立终端运行。`OPENROUTER_API_KEY` 可暂时留空，但 AI 分析会保留待分析条目并使相应任务可能以 `partial` 结束。

## 环境变量

字段与默认值以 [server/.env.example](./server/.env.example) 为准。

| 字段 | 默认值 | 说明 |
|---|---|---|
| `PORT` | `3001` | 服务端口 |
| `CLIENT_URL` | `http://localhost:5173` | 本地前端来源，用于跨域配置 |
| `DATABASE_URL` | `file:./dev.db` | SQLite 数据库 URL；相对路径按 Prisma schema 所在目录解析 |
| `CRON_ENABLED` | `true` | 是否启用定时采集；开启后每 30 分钟自动触发，演示时可设为 `false` |
| `CRON_EXPRESSION` | `0 */30 * * * *` | node-cron 表达式，默认每 30 分钟一次 |
| `SOURCE_TIMEOUT_MS` | `10000` | 单个来源请求超时毫秒数 |
| `SOURCE_MAX_ITEMS` | `100` | 单个来源最多处理条数 |
| `HN_MAX_STORIES` | `100` | 每轮最多读取的 Hacker News 故事 ID 数 |
| `AI_MAX_ITEMS_PER_RUN` | `100` | 每轮最多交给模型分析的条目数 |
| `AI_CONCURRENCY` | `5` | 同时进行的模型分析请求数 |
| `AI_REQUEST_TIMEOUT_MS` | `30000` | 单次模型请求超时毫秒数 |
| `OPENROUTER_API_KEY` | 空 | OpenRouter 密钥；可留空，但不能执行真实模型分析，账户/请求额度不足时会记录 `AI_INSUFFICIENT_CREDITS` |
| `OPENROUTER_MODEL` | `deepseek/deepseek-v4.1-flash` | OpenRouter 模型标识 |
| `TWITTERAPI_IO_KEY` | 空 | Twitter 第三方数据服务密钥；可留空，未配置时该来源显示 `skipped` |

请勿将 `server/.env` 或密钥提交到版本库。SQLite 数据文件也属于本机运行数据。

## 数据源现状

| 来源 | 当前记录/状态 | 说明 |
|---|---|---|
| Twitter/X | 无 Key 时 `skipped` | 符合设计；当前未用真实 Key 验证 |
| Bing | `failed` / `BING_NON_RSS_RESPONSE` | 当前公开请求返回的不是 RSS；不回退到网页抓取 |
| Hacker News | 最近测试可访问 | 使用公开 Firebase 接口 |
| 百度 | 最近测试可访问 | 使用公开热榜 JSON 接口，每轮拉取一次 |
| 哔哩哔哩 | 最近测试可访问 | 使用公开热门列表 JSON 接口，分页有上限 |
| 微博 | 最近测试可访问 | 使用公开热搜 JSON 接口，每轮拉取一次 |

最近一次来源只读验证记录在 [docs/进度与测试记录.md](./docs/进度与测试记录.md)；百度、哔哩哔哩和微博使用的公开页面接口不承诺长期稳定。访问限制记录为跳过，异常响应记录为失败，只有合法空列表才记录为空。

## 分析与通知口径

- 默认模型为 `deepseek/deepseek-v4.1-flash`，由 `OPENROUTER_MODEL` 配置。
- 只有 `isAuthentic=true` 且 `relevanceScore >= 50` 的条目成为热点。“真实性”是模型辅助判断，不构成事实核验。
- OpenRouter HTTP 402 映射为 `AI_INSUFFICIENT_CREDITS`：条目保留为待分析状态，不写入分析完成时间或分析结果，任务记录错误并可能以 `partial` 结束。
- 站内通知只针对 `urgent` 或 `high` 重要性热点；不发送邮件或短信。

## 测试与构建

在仓库根目录运行：

```sh
npm test -w server
node --test client/test/*.test.js
npm run build -w client
```

服务端测试使用假 `fetch`、假 Prisma 或离线响应夹具；客户端纯函数测试使用 Node 内置测试运行器。

## 演示流程

1. 在关键词管理中新增并启用关键词。
2. 手动创建采集任务，默认使用全部启用关键词。
3. 查看任务详情中的六个来源状态和采集计数。
4. 在热点列表中按来源、重要性和排序筛选。
5. 打开热点详情，查看正文、匹配词和模型辅助分析结果。
6. 在顶部通知铃铛中查看 urgent/high 热点通知。

定时采集默认启用。如需控制演示过程或避免自动调用外部服务，可先在 `server/.env` 设置 `CRON_ENABLED=false` 并重启服务。

## 已知限制与常见问题

- **Bing 为什么失败？** 当前 Bing News 请求返回非 RSS 响应，按 `BING_NON_RSS_RESPONSE` 记录失败；项目不抓取网页作为回退。
- **没有 Twitter/X 内容？** 未配置 `TWITTERAPI_IO_KEY` 时预期为 `skipped`；配置 Key 后仍需单独验证第三方服务额度和可用性。
- **为什么没有搜到内容？** 榜单类来源是每轮一次的公开榜单，再由本地关键词匹配；数据源限制、榜单内容、关键词和模型额度都会影响结果。查看任务详情区分 `empty`、`skipped`、`failed` 和成功但未命中。
- **遇到 402 怎么办？** 检查 OpenRouter 账户、API Key 与预算/额度；当前错误会保留待分析条目，不会伪装成分析成功。额度恢复后可重新执行采集/分析流程并记录真实结果。
- **如何重置数据库？** 这是破坏性操作。先停止服务并备份 `DATABASE_URL` 指向的 SQLite 文件；确认可以丢弃本机数据后，再移走该数据库文件并运行 `npm run prisma:migrate:dev -w server` 重建。不要对需要保留的 `dev.db` 执行重置。
- **如何关闭 cron？** 在 `server/.env` 设置 `CRON_ENABLED=false`，然后重启服务；手动创建任务仍可使用。
- **页面多久刷新？** 任务页通过 Socket.io 实时更新，断线时以 5 秒间隔补拉；通知铃铛断线时关闭状态每 30 秒、展开状态每 5 秒补拉。

## 文档索引

- [需求分析](./docs/需求分析.md)
- [方案设计](./docs/方案设计.md)
- [技术选型说明](./docs/技术选型说明.md)
- [进度与测试记录](./docs/进度与测试记录.md)

当前范围不包含登录鉴权、独立搜索页、邮件/短信通知或 Agent Skills；本项目仅适用于本机单用户演示，不应暴露到共享网络。
