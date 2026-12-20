import { z } from "zod";
import type { ToolContext, ToolDefinition, ToolPlugin } from "@toonflow/tools-scaffold/runtime";
import { buildWorkbench } from "./workbench";

const apiBase = "https://api.monid.ai";
const freeProvider = "sft";
const pollInterval = 1500;
const previewBytes = 24 * 1024;
const overflowKeys = ["download_link", "content_type", "link_expires_at", "file_expires_at"];

const configSchema = z.object({
  apiKey: z.string().trim().max(400).default(""),
  timeoutMs: z.number().int().min(10000).max(600000).default(240000),
}).strict();

const pathMessage = "请使用以 / 分隔的工作区相对路径，不能包含空路径段、.、..、盘符或控制字符";
const directorySchema = z.string().min(1).max(1024)
  .regex(/^[^/\\:\u0000-\u001f\u007f]+(?:\/[^/\\:\u0000-\u001f\u007f]+)*$/, pathMessage)
  .refine(value => value.split("/").every(part => part !== "." && part !== ".."), pathMessage)
  .describe("本次选题的工作目录（工作区相对路径），例如 选题/AI视频；数据存到其中的 data/");

const runSchema = z.object({
  directory: directorySchema,
  provider: z.string().trim().min(1).max(100).describe("服务商，免费接口为 sft"),
  endpoint: z.string().trim().regex(/^\/[^\s?#]{1,300}$/, "endpoint 须以 / 开头").describe("接口路径，例如 /free/youtube/search"),
  input: z.record(z.string(), z.json()).optional().describe("接口参数，例如 { body: { query: \"ai video\", limit: 10 } }"),
  name: z.string().regex(/^[^/\\:\u0000-\u001f\u007f]{1,120}\.json$/, "name 须为 .json 文件名")
    .refine(value => !["runs.json", "insights.json"].includes(value), "runs.json 与 insights.json 不能用作采集文件名")
    .optional().describe("成功后保存到 data/ 的文件名，按技能约定加平台前缀，例如 yt-search-ai-video.json"),
  confirmedPaid: z.boolean().optional().describe("非 sft 的付费接口必须在用户明确确认报价后传 true"),
}).strict();

const workbenchSchema = z.object({ directory: directorySchema }).strict();

type MonidRun = {
  runId?: string;
  status?: string;
  output?: unknown;
  cost?: { value?: number };
  createdAt?: string;
  providerResponse?: { httpStatus?: number; data?: unknown; error?: unknown };
};

function errorText(value: unknown): string {
  if (typeof value === "string") return value;
  if (!value || typeof value !== "object") return "";
  const record = value as Record<string, unknown>;
  return errorText(record.message) || errorText(record.error);
}

function text(value: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(value) }], details: value };
}

function createTools(context: ToolContext): ToolDefinition[] {
  const config = configSchema.parse(context.config);

  async function request(path: string, signal: AbortSignal, body?: unknown) {
    if (!config.apiKey) throw new Error("请在「设置 → 插件市场 → 已安装 → 爆款选题蒸馏 → 配置」中填写 Monid API Key");
    const response = await fetch(apiBase + path, {
      method: body ? "POST" : "GET",
      headers: { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
      redirect: "error",
      signal,
    });
    const json = await response.json().catch(() => null);
    if (response.ok) return json;
    const hint = response.status === 401 ? "（API Key 不正确）" : response.status === 402 ? "（余额不足）" : "";
    throw new Error(`Monid 请求失败（HTTP ${response.status}）${hint}：${errorText(json) || "无返回信息"}`);
  }

  // 结果过大时 Monid 只返回下载链接，仅允许其文件域名。
  async function expandOverflow(output: unknown, signal: AbortSignal) {
    if (!output || typeof output !== "object" || Array.isArray(output)) return output;
    const values = Object.values(output);
    const file = values[0] as Record<string, unknown> | undefined;
    if (values.length !== 1 || !file || typeof file !== "object" || typeof file.download_link !== "string") return output;
    if (!Object.keys(file).every(key => overflowKeys.includes(key)) || /image|gif|svg/i.test(String(file.content_type ?? ""))) return output;
    const url = new URL(file.download_link);
    if (url.protocol !== "https:" || !/^sfs\.([a-z0-9-]+\.)*monid\.ai$/.test(url.hostname)) return output;
    const response = await fetch(url, { redirect: "error", signal });
    if (!response.ok) throw new Error(`下载 Monid 结果文件失败（HTTP ${response.status}）`);
    return response.json();
  }

  async function appendRun(directory: string, run: Record<string, unknown>) {
    const path = `${directory}/data/runs.json`;
    await context.files.mkdir(`${directory}/data`, true);
    const saved = await context.files.readFile(path).then(content => JSON.parse(content.toString("utf8")) as unknown)
      .catch((error: NodeJS.ErrnoException) => { if (error.code === "ENOENT") return []; throw error; });
    if (!Array.isArray(saved)) throw new Error(`${path} 不是调用记录数组，请检查后再试`);
    const runs = [...saved, run];
    await context.files.writeFile(path, JSON.stringify(runs, null, 2));
  }

  const run: ToolDefinition = {
    name: "monidRun",
    label: "Monid 数据采集",
    description: "调用一次 Monid 数据接口并等待完成；成功且提供 name 时把结果保存到 <directory>/data/<name>，每次调用都记入 <directory>/data/runs.json 账单。返回状态、花费和结果预览。",
    promptSnippet: "调用 Monid 接口采集 YouTube、TikTok、Reddit 等平台数据并保存到工作区",
    parameters: z.toJSONSchema(runSchema, { io: "input", target: "draft-07" }),
    executionMode: "sequential",
    async execute(_id, params, signal) {
      const { directory, provider, endpoint, input, name, confirmedPaid } = runSchema.parse(params);
      if (provider !== freeProvider && !confirmedPaid) throw new Error("付费接口需要先向用户报价，用户明确确认后传 confirmedPaid=true");
      const timeout = AbortSignal.timeout(config.timeoutMs);
      const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
      let result = await request("/v1/run", requestSignal, { provider, endpoint, ...(input ? { input } : {}) }) as MonidRun;
      const runId = result?.runId;
      if (!runId) throw new Error(`Monid 未返回调用 ID：${errorText(result) || "无返回信息"}`);
      while (!["COMPLETED", "FAILED"].includes(result.status ?? "")) {
        await Bun.sleep(pollInterval);
        requestSignal.throwIfAborted();
        const latest = await request(`/v1/runs/${encodeURIComponent(runId)}`, requestSignal) as MonidRun;
        if (latest?.runId) result = latest;
      }
      const httpStatus = result.providerResponse?.httpStatus ?? 0;
      const ok = result.status === "COMPLETED" && httpStatus < 400;
      const cost = result.cost?.value ?? 0;
      const raw = result.providerResponse?.data ?? result.providerResponse?.error ?? result.output;
      const output = ok ? await expandOverflow(raw, requestSignal) : null;
      await appendRun(directory, {
        provider, endpoint, providerResponse: { httpStatus }, cost: { value: cost },
        createdAt: result.createdAt ?? new Date().toISOString(), status: result.status,
      });
      const file = ok && name ? `${directory}/data/${name}` : undefined;
      if (file) await context.files.writeFile(file, JSON.stringify({ provider, endpoint, input, output }, null, 2));
      const preview = ok ? JSON.stringify(output) : "";
      return text({
        ok, status: result.status, httpStatus, cost, file,
        error: ok ? undefined : errorText(raw) || result.status || "调用失败",
        preview: preview.slice(0, previewBytes),
        truncated: preview.length > previewBytes,
      });
    },
  };

  const balance: ToolDefinition = {
    name: "monidBalance",
    label: "Monid 余额",
    description: "查询 Monid 钱包余额，用于确认 API Key 可用及付费调用前的报价。",
    promptSnippet: "查询 Monid 余额",
    parameters: z.toJSONSchema(z.object({}).strict(), { io: "input", target: "draft-07" }),
    async execute(_id, _params, signal) {
      const timeout = AbortSignal.timeout(30000);
      return text(await request("/v1/wallet/balance", signal ? AbortSignal.any([signal, timeout]) : timeout));
    },
  };

  const workbench: ToolDefinition = {
    name: "buildTopicWorkbench",
    label: "生成选题工作台",
    description: "汇总 <directory>/data/ 中的采集结果、runs.json 与 insights.json，生成 <directory>/workbench/index.html 与 data.js（覆盖旧工作台）。",
    promptSnippet: "把采集数据和结论汇总成可视化选题工作台",
    parameters: z.toJSONSchema(workbenchSchema, { io: "input", target: "draft-07" }),
    executionMode: "sequential",
    async execute(_id, params) {
      const { directory } = workbenchSchema.parse(params);
      return text(await buildWorkbench(context.files, directory));
    },
  };

  return [run, balance, workbench];
}

const plugin: ToolPlugin = {
  validateConfig: config => configSchema.parse(config),
  createTools,
};

export default plugin;
