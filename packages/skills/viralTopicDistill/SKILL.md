---
name: viralTopicDistill
description: 爆款选题蒸馏。用 Monid 免费的 YouTube、TikTok、Reddit 接口拆一个赛道的爆款，蒸馏一个对标频道的选题公式，读评论区和 Reddit 找观众需求，最后合成 10 个带依据的选题，并生成可视化工作台。当用户说「找选题」「拆爆款」「对标账号」「蒸馏频道」「评论区在问什么」「爆款选题蒸馏」时使用。
metadata:
  version: "1.0.0"
  displayName: 爆款选题蒸馏
  author: Toonflow
  github: https://github.com/HBAI-Ltd/Toonflow-app
  source: https://github.com/lonely-dance-lab/viral-topic-distill（MIT）
---

# 爆款选题蒸馏

一句话：横着看赛道什么火，竖着看一个头部账号怎么持续做火，再听观众在要什么，最后合成能直接拍的选题。

本技能依赖「爆款选题蒸馏」工具（`monidRun`、`monidBalance`、`buildTopicWorkbench`）。本轮没有这些工具时，请用户在「设置 → 插件市场」启用该工具并填写 Monid API Key，不用其他方式伪造数据。

## 硬规矩

1. **先免费，后付费。** YouTube、TikTok、Reddit 走免费接口（provider `sft`，每次 $0）。X、小红书、抖音按次付费：先按下方单价算出预计总价告诉用户，用户明确确认后才调用并传 `confirmedPaid: true`。
2. **注意免费额度。** 每小时 50 次、每天 200 次，三个平台合计，UTC 0 点重置。字幕接口额度更紧，只读播放最高的几条。一次完整流程约 50 到 60 次。
3. **只用真跑出来的数据。** 每个结论写清楚来自哪个数据、样本多少条。样本少（比如某类只有 4 条）要直说。
4. **出错不重复硬跑。** 返回 5xx、「temporarily unavailable」或超时时记下来，换同类接口试一次，还不行就跳过并告诉用户（出错不扣费）。`Rate limited. Retry after Ns` 表示免费额度暂时用完，告诉用户约多久恢复。
5. **不泄露凭证。** 回复和工作台里不放 API Key、账号 ID、签名链接。

## Step 0：准备

- 用 `monidBalance` 确认 Key 可用。
- 问清三件事，没答的给默认值：赛道关键词（2 到 3 个，英文平台用英文词）、对标频道（YouTube 频道名或 @handle）、要不要加付费平台（默认不加）。可用 askUser 一次问完。
- 定一个工作目录，例如 `选题/<赛道>`，之后每次调用都传同一个 `directory`。数据存到 `<directory>/data/`，调用账单自动记到 `data/runs.json`。

## 接口清单

`monidRun` 的 `input` 按下表填写；`name` 按「data/ 文件名约定」带平台前缀。

| 用途 | provider | endpoint | input |
| --- | --- | --- | --- |
| YouTube 搜索 | `sft` | `/free/youtube/search` | `{ "body": { "query": "词", "limit": 10 } }` |
| TikTok 搜索 | `sft` | `/free/tiktok/search` | `{ "body": { "query": "词", "limit": 20, "sortBy": "most-liked" } }` |
| TikTok 字幕 | `sft` | `/free/tiktok/transcript` | `{ "body": { "video": "视频链接" } }` |
| 频道最近视频 | `sft` | `/free/youtube/channel-videos` | `{ "body": { "channel": "@handle", "limit": 10 } }` |
| YouTube 评论 | `sft` | `/free/youtube/comments` | `{ "body": { "video": "视频链接", "limit": 20 } }` |
| Reddit 版块热帖 | `sft` | `/free/reddit/subreddit-posts` | `{ "body": { "subreddit": "名称", "sort": "top", "postedWithin": "this-month", "limit": 15 } }` |
| X 账号推文（约 $0.00025/账号） | `twitterdata.io` | `/users/tweets` | `{ "queryParams": { "username": "用户名", "filter": "original", "limit": 50 } }` |
| 小红书搜索（约 $0.012/词） | `anyapi` | `/rednote.search` | `{ "body": { "query": "词", "sort": "general", "max_cost_usd": 0.012 } }` |
| 抖音搜索（约 $0.01/词） | `tikhub` | `/api/v1/douyin/search/fetch_general_search_v2` | `{ "body": { "keyword": "词", "sort_type": "1", "content_type": "1", "publish_time": "0", "filter_duration": "0", "cursor": 0, "search_id": "", "backtrace": "" } }` |

价格以 Monid 后台实际扣费为准。YouTube 字幕没有已确认的接口：可以试一次 `sft` 的 `/free/youtube/transcript`（`{ "body": { "video": "视频链接" } }`），失败就跳过频道字幕，用标题和评论代替，并告诉用户。

## Step 1：拆赛道（免费）

1. YouTube 每个关键词搜 10 条，TikTok 每个关键词搜 10 到 20 条，按播放量合并排序。
2. 读 TikTok 前 5 到 8 条的字幕，取开头前三句。
3. 归纳：标题有哪几种句式、开头第一句是什么类型（冲突 / 提问 / 结论 / 对白），每类举一条原文。

## Step 2：蒸馏频道（免费）

1. 拉频道最近视频（只返回最近约 10 条），不够 30 条的，用频道名 + 常用标题词再搜几轮补齐，存成多个 `ch-videos-*.json`。
2. 按时长或内容分类（比如短片 vs 教程），算各类播放**中位数**，不用平均数。
3. 读各类播放最高的 3 到 4 条字幕，对比开头怎么说。
4. 写成一句公式：什么内容 + 什么时机 + 什么标题句式 + 什么开头。

## Step 3：读评论区和 Reddit（免费）

1. 对 Step 1、2 里播放最高的 5 条视频，各拉 20 条热评，按点赞排序。
2. 按「提问 / 抱怨 / 求推荐 / 想要更多」归类，每类留 2 条原话和点赞数。
3. 拉赛道相关 subreddit 的热帖，看高赞帖是什么类型。

## Step 4：对标付费平台（可选，按次付费）

- X：拉 3 到 5 个对标账号近期原创推文，按浏览量排。
- 小红书：用综合排序（`general`，「热门」排序返回的多是当天新帖），按点赞排。
- 跑之前报价并等用户确认，跑完把实际花费写进 `insights.json` 的 `paid.note`。

## Step 5：合成选题和工作台

1. 合成 10 个选题，每个一句话依据，依据必须能在前面的数据里找到。
2. 用工作区写入工具把结论和选题写进 `<directory>/data/insights.json`（格式见下）。
3. 调用 `buildTopicWorkbench`，生成 `<directory>/workbench/index.html`。模块：总览、赛道爆款、频道蒸馏、评论区和 Reddit、付费平台对标、选题清单、调用账单；缺哪类数据，对应模块就显示提示。

### data/ 文件名约定

| 文件 | 内容 |
| --- | --- |
| `yt-search-<词>.json` | YouTube 搜索结果 |
| `tt-search-<词>.json` | TikTok 搜索结果 |
| `tt-tr-<视频id>.json` | TikTok 字幕 |
| `ch-videos-<任意>.json` | 对标频道视频列表，可以多个，按 id 去重；`insights.json` 写了 handle 时只保留该频道自己的视频 |
| `ch-tr-<视频id>.json` | 对标频道字幕 |
| `cmt-<视频id>.json` | YouTube 评论 |
| `rd-<任意>.json` | Reddit 帖子 |
| `x-<用户名>.json` | X 推文（按次付费） |
| `xhs-search-<词>.json` | 小红书笔记搜索（按次付费） |
| `runs.json` | 调用账单，由 `monidRun` 自动追加，不手工改写 |
| `insights.json` | 结论和选题 |

### insights.json 格式

所有字段都可以省略，省略的部分工作台不显示。每条结论都要带数据。

```json
{
  "track": "AI 工具 / AI 视频",
  "headline": "总览页大标题",
  "findings": [{"h": "一句话结论。", "p": "数据依据"}],
  "trackNotes": {"yt": "YouTube 标题规律", "tt": "TikTok 内容规律"},
  "channel": {
    "name": "频道名", "handle": "@handle", "subs": 204000,
    "splitSeconds": 400, "splitLabels": ["短片", "教程 / 资讯"],
    "note": "时长和播放的结论", "openingNote": "两类视频开头的区别",
    "titlePatterns": [{"match": "You'll See Today", "label": "中文解释"}],
    "keywords": ["标题里常出现的词"]
  },
  "voice": {"groups": [{"tag": "嫌声音假", "quote": "评论原话（中文）"}], "redditNote": "Reddit 高赞规律"},
  "paid": {"note": "付费部分说明和实际花费", "skipped": [{"name": "小红书", "note": "为什么没跑成"}]},
  "topics": [{"h": "选题", "p": "依据"}]
}
```

`splitSeconds` 按频道实际情况定：先看时长分布有没有明显的两堆，再定分界线。

## 汇报格式

1. 跑了哪些接口、多少次、花了多少钱（免费 / 付费分开）
2. 三到四条最重要的发现，每条带数据
3. 10 个选题
4. 哪些接口出错、跳过了什么
5. 工作台文件位置
