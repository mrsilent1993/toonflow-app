import { createToolConfig } from "@toonflow/tools-scaffold";

await createToolConfig({
  name: "viralTopic",
  displayName: "爆款选题蒸馏",
  description: "通过 Monid 接口采集 YouTube、TikTok、Reddit 及可选付费平台的爆款数据，保存到工作区并生成选题工作台。",
  prompt: `配合「爆款选题蒸馏」技能使用：先读取技能正文，再按步骤调用 monidRun 采集数据，最后用 buildTopicWorkbench 生成工作台。
provider 为 sft 的接口免费；其他服务商按次付费，必须先向用户报价并得到明确确认，才可传 confirmedPaid=true。
结论只依据实际返回的数据；接口出错不重复硬跑，换同类接口试一次仍失败就跳过并告知用户。不在回复或文件中写出 API Key。`,
  author: "Toonflow",
  github: "https://github.com/HBAI-Ltd/Toonflow-app",
  configRules: [
    {
      type: "input",
      field: "apiKey",
      title: "Monid API Key",
      value: "",
      props: { type: "password", showPassword: true, placeholder: "在 monid.ai 注册后获取 API Key" },
    },
    { type: "inputNumber", field: "timeoutMs", title: "单次调用最长等待（毫秒）", value: 240000, props: { min: 10000, max: 600000, step: 10000 } },
  ],
}, import.meta.url);
