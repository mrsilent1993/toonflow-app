# 爆款选题蒸馏

配合 `viralTopicDistill` 技能，通过 [Monid](https://monid.ai) 接口采集 YouTube、TikTok、Reddit（免费）以及 X、小红书、抖音（按次付费）的爆款数据，保存到工作区，再生成可视化选题工作台。

## 配置

在「设置 → 插件市场 → 已安装 → 爆款选题蒸馏 → 配置」填写 Monid API Key。免费接口额度为每小时 50 次、每天 200 次（三个平台合计）。

## 工具

- `monidRun`：调用一次 Monid 接口并等待完成，成功时保存到 `<directory>/data/<name>`，每次调用记入 `<directory>/data/runs.json`。非 `sft` 的付费接口须传 `confirmedPaid: true`。
- `monidBalance`：查询余额。
- `buildTopicWorkbench`：汇总 `<directory>/data/`，生成 `<directory>/workbench/index.html` 与 `data.js`。

## 来源

流程、工作台模板与汇总逻辑改编自 [lonely-dance-lab/viral-topic-distill](https://github.com/lonely-dance-lab/viral-topic-distill)，原项目以 MIT 许可证发布：
> MIT License
> 
> Copyright (c) 2026 lonely-dance-lab
>
> Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions: The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
