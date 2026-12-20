import type { ToolFiles } from "@toonflow/tools-scaffold/runtime";
import html from "./workbench.html" with { type: "text" };

// Bun 类型把 .html 声明为 HTMLBundle；按 text 导入时实际是字符串。
const template = html as unknown as string;

type Item = Record<string, any>;

// 在返回结果里找第一个「对象数组」，兼容不同接口的外层包装。
function rows(value: unknown): Item[] {
  if (Array.isArray(value)) return value.length && value[0] && typeof value[0] === "object" && !Array.isArray(value[0]) ? value : [];
  if (!value || typeof value !== "object") return [];
  for (const child of Object.values(value)) {
    const found = rows(child);
    if (found.length) return found;
  }
  return [];
}

function nameOf(item: Item): string {
  const author = item.author;
  if (author && typeof author === "object") return author.handle || author.displayName || "";
  const channel = item.channel;
  return (channel && typeof channel === "object" ? channel.name : channel) || author || "";
}

function dateOf(value: unknown) {
  return typeof value === "number" ? new Date(value * 1000).toISOString().slice(0, 10) : String(value ?? "").slice(0, 10);
}

export async function buildWorkbench(files: ToolFiles, directory: string) {
  const dataDirectory = `${directory}/data`;
  const names = (await files.readdir(dataDirectory)).filter(name => name.endsWith(".json")).sort();
  const loaded = new Map<string, unknown>();
  for (const name of names) {
    // ACT: 单个文件损坏时按缺失处理，与原脚本一致；对应模块会显示无数据。
    loaded.set(name, await files.readFile(`${dataDirectory}/${name}`).then(content => JSON.parse(content.toString("utf8")) as unknown).catch(() => null));
  }
  const matching = (prefix: string) => names.filter(name => name.startsWith(prefix)).map(name => ({
    tail: name.slice(prefix.length, -5),
    data: loaded.get(name),
  }));
  const queryOf = (data: unknown, tail: string) => {
    const record = data as Item | null;
    return record?.query || record?.input?.body?.query || record?.input?.body?.keyword || tail;
  };
  const textOf = (data: unknown) => {
    if (!data || typeof data !== "object") return "";
    const output = (data as Item).output ?? data;
    const inner = output && typeof output === "object" ? output.data ?? output : output;
    return inner && typeof inner === "object" ? String(inner.text ?? "") : "";
  };

  const yt = new Map<unknown, Item>();
  for (const { tail, data } of matching("yt-search-")) {
    const q = queryOf(data, tail);
    for (const v of rows(data)) {
      yt.set(v.url, { title: v.title, ch: nameOf(v), views: v.views || 0, dur: v.durationSeconds, date: String(v.postedAt ?? "").slice(0, 10), url: v.url, q });
    }
  }
  const ttOpen = new Map(matching("tt-tr-").map(({ tail, data }) => [tail, textOf(data).slice(0, 300)]));
  const tt = new Map<unknown, Item>();
  for (const { tail, data } of matching("tt-search-")) {
    const q = queryOf(data, tail);
    for (const v of rows(data)) {
      tt.set(v.url, {
        text: String(v.text ?? "").slice(0, 160), author: nameOf(v), views: v.views || 0, likes: v.likes,
        dur: v.durationSeconds, url: v.url, open: ttOpen.get(String(v.id)) ?? "", q,
      });
    }
  }

  const chOpen = new Map(matching("ch-tr-").map(({ tail, data }) => [tail, textOf(data).slice(0, 420)]));
  const channelFiles = matching("ch-videos-");
  const videoMap = new Map<string, Item>();
  for (const { data } of channelFiles) {
    for (const v of rows(data)) {
      if (!v.id || v.views == null || !v.durationSeconds) continue;
      videoMap.set(v.id, {
        id: v.id, title: v.title || "", views: v.views, likes: v.likes, comments: v.comments, dur: v.durationSeconds,
        date: String(v.postedAt ?? "").slice(0, 10), url: v.url, open: chOpen.get(v.id) ?? "",
      });
    }
  }
  const insights = (loaded.get("insights.json") as Item | null) ?? {};
  const channel = insights.channel ?? {};
  const handle = String(channel.handle ?? "").replace(/^@/, "").toLowerCase();
  let videos = [...videoMap.values()].sort((a, b) => b.views - a.views);
  if (handle) { // 补搜时会混进别人的视频，只留对标频道自己的
    const own = new Set(channelFiles.flatMap(({ data }) => rows(data))
      .filter(v => nameOf(v).toLowerCase().replaceAll(" ", "").includes(handle)).map(v => v.id));
    if (own.size) videos = videos.filter(v => own.has(v.id));
  }

  const comments = Object.fromEntries(matching("cmt-").map(({ tail, data }) => [tail,
    rows(data).sort((a, b) => (b.likes || 0) - (a.likes || 0)).slice(0, 8).map(c => ({ t: String(c.text ?? "").slice(0, 300), l: c.likes || 0 }))]));

  const rd = matching("rd-").flatMap(({ data }) => rows(data).filter(x => x.title)
    .map(x => ({ sub: x.subreddit, title: x.title, likes: x.likes || 0, comments: x.comments, url: x.url })));

  const xs = matching("x-").flatMap(({ tail, data }) => rows(data).map(t => {
    const stats = t.stats ?? {};
    return { u: tail, text: String(t.text ?? "").slice(0, 280), views: stats.views || 0, likes: stats.likes || 0, reposts: stats.reposts || 0, date: dateOf(t.created_at), url: t.url };
  }));

  // 小红书兼容 AnyAPI 和 EveryInfra 两种返回格式。
  const xhs = new Map<unknown, Item>();
  for (const { tail, data } of matching("xhs-search-")) {
    const q = queryOf(data, tail);
    for (const n of rows(data)) {
      const id = n.noteId || n.id;
      if (!id) continue;
      xhs.set(id, {
        title: String(n.title || n.description || n.text || "").slice(0, 80), author: n.authorNickname || n.author_name || "",
        likes: (n.likeCount ?? n.like_count) || 0, collects: (n.collectCount ?? n.collect_count) || 0,
        comments: (n.commentCount ?? n.comment_count) || 0, video: n.type === "video" || Boolean(n.is_video),
        date: dateOf(n.createdUtc ?? n.posted_at), url: n.url || `https://www.xiaohongshu.com/explore/${id}`, q,
      });
    }
  }

  const runs = rows(loaded.get("runs.json")).map(r => ({
    p: r.providerName || r.provider, e: r.endpoint, s: r.providerResponse?.httpStatus,
    c: r.cost?.value || 0, t: String(r.createdAt ?? "").slice(0, 19).replace("T", " "),
  }));

  const data = {
    generated: new Date().toISOString().slice(0, 10), insights,
    channel: { name: channel.name, handle: channel.handle, subs: channel.subs, videos },
    comments, yt: [...yt.values()], tt: [...tt.values()], rd, x: xs, xhs: [...xhs.values()], runs,
  };
  const serialized = JSON.stringify(data);
  const leaked = ["API_KEY", "apiKey", "callerId", "ownerId"].find(key => serialized.includes(key));
  if (leaked) throw new Error(`汇总结果中出现 ${leaked}，请检查 ${dataDirectory} 中的文件后再生成`);

  const output = `${directory}/workbench`;
  await files.mkdir(output, true);
  await files.writeFile(`${output}/index.html`, template);
  await files.writeFile(`${output}/data.js`, `window.DATA=${serialized.replaceAll("</", "<\\/")};`);
  return {
    file: `${output}/index.html`,
    counts: { channelVideos: videos.length, commentGroups: Object.keys(comments).length, youtube: yt.size, tiktok: tt.size, reddit: rd.length, x: xs.length, xiaohongshu: xhs.size, runs: runs.length },
    cost: Number(runs.reduce((sum, r) => sum + r.c, 0).toFixed(6)),
  };
}
