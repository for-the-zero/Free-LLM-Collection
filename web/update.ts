import { readdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
const providersDir = join(root, "providers");
const flcPath = join(root, "flc.json");
const readmePath = join(root, "README.md");
const modelsDevUrl = "https://models.dev/api.json";

const RATE_UNITS: [keyof RateLimits, string][] = [
    ["concurrency", "Concurrency"],
    ["rps", "RPS"], ["tps", "TPS"],
    ["rpm", "RPM"], ["tpm", "TPM"],
    ["rph", "RPH"], ["tph", "TPH"],
    ["rpd", "RPD"], ["tpd", "TPD"],
    ["rpmo", "RP/Mo"], ["tpmo", "TP/Mo"],
];

function limitsText(limits: RateLimits, lang: "zh" | "en" = "en") {
    const parts = RATE_UNITS
        .filter(([key]) => limits[key] != null)
        .map(([key, label]) => `${label} ${limits[key]}`);
    const extra = lang === "zh"
        ? limits.ex_limits_zh ?? limits.ex_limits_en
        : limits.ex_limits_en ?? limits.ex_limits_zh;
    if (extra) parts.push(extra);
    else if (parts.length === 0) parts.push(lang === "zh" ? "未知" : "Unknown");
    return parts.join(" | ");
}

async function loadEnv() {
    const env: Record<string, string> = {};
    let text = "";
    try {
        text = await readFile(join(root, ".env"), "utf8");
    } catch {
        return env;
    }
    for (const line of text.split(/\r?\n/)) {
        if (!line.trim() || line.trimStart().startsWith("#")) continue;
        const eq = line.indexOf("=");
        if (eq < 0) continue;
        env[line.slice(0, eq).trim()] = line.slice(eq + 1).trim().replace(/^['"]|['"]$/g, "");
    }
    return env;
}

/* models.dev：api.json 是 { providerKey: { id, name, models: { id: model } } } */
type DevModel = {
    id?: string;
    name?: string;
    type?: string;
    reasoning?: boolean;
    reasoning_options?: { type: string; values?: string[] }[];
    modalities?: { input?: string[]; output?: string[] };
    limit?: { context?: number; output?: number };
    cost?: { input?: number; output?: number };
    canonical_model_id?: string;
};
type DevProvider = { id: string; name: string; models: Record<string, DevModel> };

let devPromise: Promise<Record<string, DevProvider>> | null = null;
function getModelsDev() {
    devPromise ??= fetch(modelsDevUrl).then(res => {
        if (!res.ok) throw new Error(`models.dev returned ${res.status}`);
        return res.json() as Promise<Record<string, DevProvider>>;
    });
    return devPromise;
}

// models.dev 的 id 有 `provider/model`、`:free`、大小写与分隔符差异，统一归一化后反查
const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");
const stripProviderPrefix = (id: string) => id.replace(/^[^/]+\//, "");

// 同一归一化 key 命中多个不同模型时保留先出现的（provider 顺序稳定），不做猜测
let indexPromise: Promise<Map<string, DevModel>> | null = null;
function getModelIndex() {
    indexPromise ??= getModelsDev().then(all => {
        const index = new Map<string, DevModel>();
        const add = (key: string, model: DevModel) => {
            if (key && !index.has(key)) index.set(key, model);
        };
        for (const provider of Object.values(all)) {
            for (const [id, model] of Object.entries(provider.models ?? {})) {
                add(normalize(id), model);
                if (model.canonical_model_id) add(normalize(model.canonical_model_id), model);
            }
        }
        return index;
    });
    return indexPromise;
}

function findProvider(all: Record<string, DevProvider>, name: string) {
    const wanted = name.toLowerCase();
    return Object.values(all).find(provider => provider.id.toLowerCase() === wanted || provider.name.toLowerCase() === wanted);
}

function thinkingOf(model: DevModel): string[] {
    if (!model.reasoning) return [];
    const options = model.reasoning_options ?? [];
    const levels = [...new Set(options.filter(option => option.type === "effort").flatMap(option => option.values ?? []))];
    if (levels.length) return levels;
    // toggle = 只能开关思考；无 reasoning_options = 支持思考但不分档
    return options.some(option => option.type === "toggle") ? ["toggle"] : ["on"];
}

function toModeldata(model?: DevModel): ModelsInGroup[string] {
    if (!model) return null;
    const input = model.modalities?.input ?? [];
    return {
        thinking: thinkingOf(model),
        ctx_length: model.limit?.context ?? 0,
        max_tokens: model.limit?.output ?? 0,
        vision: input.includes("image"),
        video: input.includes("video"),
        audio: input.includes("audio"),
    };
}

async function findModeldata(id: string, providerName?: string): Promise<ModelsInGroup[string]> {
    if (!id) return null;
    const all = await getModelsDev();
    const scoped = providerName ? findProvider(all, providerName) : undefined;
    const slash = id.indexOf("/");
    const prefixed = slash > 0 ? findProvider(all, id.slice(0, slash)) : undefined;
    const provider = scoped ?? prefixed;
    const rest = prefixed && !scoped ? id.slice(slash + 1) : id;
    if (provider) {
        if (provider.models[rest]) return toModeldata(provider.models[rest]);
        const wanted = normalize(rest);
        for (const model of Object.values(provider.models ?? {})) {
            if (normalize(model.id ?? "") === wanted || normalize(model.canonical_model_id ?? "") === wanted) return toModeldata(model);
        }
        if (scoped) return null;
    }
    const index = await getModelIndex();
    return toModeldata(index.get(normalize(id)) ?? index.get(normalize(stripProviderPrefix(id))));
}



function uniqueSorted(ids: string[]) {
    return [...new Set(ids)].sort((a, b) => a.localeCompare(b, "en", { numeric: true, sensitivity: "base" }));
}

async function fromModelsDev(models: Extract<ProviderFileType["groups"], { type: "modelsdev" }>) {
    const all = await getModelsDev();
    const re = new RegExp(models.provider_name_regex_match, "i");
    const group: ModelsInGroup = {};

    for (const [key, entry] of Object.entries(all)) {
        if (!re.test(key) && !re.test(entry.name ?? "")) continue;
        for (const [id, model] of Object.entries(entry.models ?? {})) {
            const input = model.modalities?.input ?? [];
            const output = model.modalities?.output ?? [];
            if (!input.includes("text") || !output.includes("text")) continue;
            if (model.type && model.type !== "chat") continue;
            // 免费判定必须有明确的 0 价，缺失 cost 的不算免费（多为路由/元模型）
            if (models.price_io_0 && !(model.cost?.input === 0 && model.cost?.output === 0)) continue;
            if (models.model_id_regex_match && !new RegExp(models.model_id_regex_match).test(id)) continue;
            if (models.model_id_regex_exclude && new RegExp(models.model_id_regex_exclude).test(id)) continue;
            group[id] = toModeldata(model);
        }
    }

    return group;
}

async function fromApi(provider: ProviderFileType, models: Extract<ProviderFileType["groups"], { type: "apiget" }>, env: Record<string, string>) {
    const key = env[models.keyref] ?? process.env[models.keyref];
    if (!key) throw new Error(`missing env ${models.keyref}`);
    if (!provider.api) throw new Error("missing api url");

    const res = await fetch(`${provider.api.replace(/\/+$/, "")}/models`, {
        headers: { Authorization: `Bearer ${key}`, Accept: "application/json" },
    });
    if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);

    const body: any = await res.json();
    const matched = models.model_id_regex_match ? new RegExp(models.model_id_regex_match) : undefined;
    const ids = uniqueSorted((body?.data ?? body?.models ?? body)
        .filter((model: any) => typeof model === "string" || model?.free_tier !== false)
        .map((model: any) => typeof model === "string" ? model : model?.id)
        .filter((id: unknown): id is string => typeof id === "string" && id.length > 0)
        .filter(id => !matched || matched.test(id)));

    // match_modelsdev_modeldata 的第一个捕获组是 models.dev 的模型 key，其余情况直接用原 id 反查
    const lookup = models.match_modelsdev_modeldata ? new RegExp(models.match_modelsdev_modeldata) : undefined;
    const group: ModelsInGroup = {};
    for (const id of ids) {
        const found = lookup ? lookup.exec(id) : null;
        group[id] = await findModeldata(found?.[1] ?? found?.[0] ?? id, provider.name);
    }
    return group;
}

async function resolveProvider(provider: ProviderFileType, env: Record<string, string>): Promise<FlcProvider> {
    let groups: ModelGroup[];

    if (typeof provider.groups === "function") {
        groups = await provider.groups({
            get_key_from_env: name => env[name] ?? process.env[name] ?? "",
            get_modelsdev_modeldata: (name, id) => findModeldata(id ?? "", name),
            get_modelsdev_provider: async name => (await getModelsDev())[name] ?? findProvider(await getModelsDev(), name),
        });
    } else if ("type" in provider.groups) {
        const models = provider.groups;
        const modelsInGroup = models.type === "modelsdev"
            ? await fromModelsDev(models)
            : await fromApi(provider, models, env);
        groups = [{ ratelimits: models.ratelimits, models: modelsInGroup }];
    } else {
        // 手动管理：ModelGroup 直接透传，manual_quick_ref 用 models.dev 的模型 key 取数
        groups = await Promise.all(provider.groups.map(async group => {
            if (!("type" in group) || group.type !== "manual_quick_ref") return group;
            const models: ModelsInGroup = {};
            for (const [id, modelId] of Object.entries(group.models)) models[id] = modelId ? await findModeldata(modelId) : null;
            const { type: _type, ...rest } = group;
            return { ...rest, models } as ModelGroup;
        }));
    }

    groups = groups
        .map(group => ({ ...group, models: Object.fromEntries(Object.entries(group.models).sort(([a], [b]) => a.localeCompare(b, "en", { numeric: true, sensitivity: "base" }))) }))
        .filter(group => Object.keys(group.models).length > 0);
    if (groups.length === 0) throw new Error("no models matched");

    const { groups: _groups, ...base } = provider;
    return { ...base, groups };
}

function readmeBlock(provider: FlcProvider) {
    const api = provider.api
        ? /[{}]/.test(provider.api) ? `\`${provider.api}\`` : `[${provider.api}](${provider.api})`
        : "-";
    const tip = [provider.ex_tip_zh, provider.ex_tip_en].filter((tip, index, tips) => tip && tips.indexOf(tip) === index).join(" / ");
    const lines = [
        `### [${provider.name}](${provider.website})`,
        "",
        `- **API:** ${api}`,
    ];

    provider.groups.forEach((group, index) => {
        if (index > 0) lines.push("");
        lines.push(`- **Rate Limits:** ${limitsText(group.ratelimits, "en")}`);
        if (index === 0 && tip) lines.push(`- **Tip:** ${tip}`);
        lines.push("- **Models:**");
        for (const id of Object.keys(group.models)) lines.push(`  - \`${id}\``);
        if (group.ellipsis) lines.push("  - ...");
    });

    return lines.join("\n");
}

type ProviderKind = "manual" | "manual_quick_ref" | "modelsdev" | "api" | "ts";

const FILEINFO_GROUPS: [string, ProviderKind[]][] = [
    ["By JS/TS", ["ts"]],
    ["By API", ["api"]],
    ["By Models.Dev", ["modelsdev"]],
    ["Manually", ["manual_quick_ref", "manual"]],
];

function classify(file: string, provider: ProviderFileType): ProviderKind {
    if (!file.endsWith(".json")) return "ts";
    const groups = provider.groups;
    if (Array.isArray(groups)) {
        return groups.some(group => "type" in group && group.type === "manual_quick_ref") ? "manual_quick_ref" : "manual";
    }
    return groups.type === "modelsdev" ? "modelsdev" : "api";
}

type FileinfoEntry = { file: string; kind: ProviderKind; disabled?: boolean };

function fileinfoBlock(entries: FileinfoEntry[], envKeys: string[]) {
    const lines = ["<!-- FILEINFO_START -->", "", "Models Updated:"];
    for (const [title, kinds] of FILEINFO_GROUPS) {
        const files = entries.filter(entry => !entry.disabled && kinds.includes(entry.kind));
        if (files.length === 0) continue;
        lines.push("", `**${title}**`, "", files.map(entry => `[\`${entry.file}\`](./providers/${entry.file})`).join(" · "));
        if (title === "By API" && envKeys.length > 0) {
            lines.push("", `> **\`.env\` keys**: ${envKeys.map(key => `\`${key}\``).join(" · ")}`);
        }
    }
    const disabled = entries.filter(entry => entry.disabled);
    if (disabled.length > 0) {
        lines.push("", "**Disabled**", "", disabled.map(entry => `[\`${entry.file}\`](./providers/${entry.file})`).join(" · "));
    }
    lines.push("", "<!-- FILEINFO_END -->");
    return lines.join("\n");
}

async function updateReadme(providers: FlcjsonType, entries: FileinfoEntry[], envKeys: string[]) {
    const start = "<!-- AUTOGEN_START -->";
    const end = "<!-- AUTOGEN_END -->";
    let current = await readFile(readmePath, "utf8");
    if (!current.includes(start) || !current.includes(end)) {
        throw new Error("README.md is missing AUTOGEN markers");
    }
    const block = `${start}\n\n${Object.values(providers).map(readmeBlock).join("\n\n")}\n\n${end}`;
    current = current.replace(/<!-- AUTOGEN_START -->[\s\S]*?<!-- AUTOGEN_END -->/, block);

    const fileinfo = fileinfoBlock(entries, envKeys);
    current = current.includes("<!-- FILEINFO_START -->")
        ? current.replace(/<!-- FILEINFO_START -->[\s\S]*?<!-- FILEINFO_END -->/, fileinfo)
        : `${current.trimEnd()}\n\n${fileinfo}\n`;

    if (current === await readFile(readmePath, "utf8")) return;
    await writeFile(readmePath, current, "utf8");
}

async function loadProvider(file: string): Promise<ProviderFileType> {
    const text = await readFile(join(providersDir, file), "utf8");
    const loaded: any = file.endsWith(".json") ? JSON.parse(text) : await import(join(providersDir, file));
    return (loaded.default ?? loaded) as ProviderFileType;
}

async function main() {
    const env = await loadEnv();
    const files = (await readdir(providersDir)).filter(file => file.endsWith(".json") || file.endsWith(".ts") || file.endsWith(".js"));
    // provider 的 id 就是文件名（去掉扩展名），也是 flc.json 的键
    const idOf = (file: string) => file.replace(/\.(json|ts|js)$/, "");
    // 预拉 models.dev（只发一次的共享 promise），与下面各 provider 的请求并行；失败由用到它的任务自行报 skip/keep
    void getModelsDev().catch(() => {});

    // 刷新失败（如缺少 key）时沿用旧 flc.json 中的条目，避免 provider 从目录中消失
    // When a provider fails to refresh (e.g. missing key), keep its previous flc.json entry instead of dropping it
    let previous: FlcjsonType = {};
    try {
        previous = JSON.parse(await readFile(flcPath, "utf8")) as FlcjsonType;
    } catch {}

    // 每个 provider 在各自的异步任务完成时立即输出一行日志，不等全部结束后再汇总
    const settled = await Promise.allSettled(files.map(async file => {
        let provider: ProviderFileType | undefined;
        try {
            provider = await loadProvider(file);
            const resolved = await resolveProvider(provider, env);
            const kind = classify(file, provider);
            if (resolved.disabled) {
                console.log(`[skip] ${file}: disabled`);
                return { resolved: undefined, entry: { file, kind, disabled: true } };
            }
            console.log(`[ok] ${file}: ${resolved.groups.reduce((sum, group) => sum + Object.keys(group.models).length, 0)} models`);
            return { resolved, entry: { file, kind } };
        } catch (error) {
            const reason = error instanceof Error ? error.message : error;
            let kind: ProviderKind = "manual";
            if (provider) {
                try { kind = classify(file, provider); } catch {}
            }
            if (provider?.disabled) {
                console.log(`[skip] ${file}: disabled`);
                return { resolved: undefined, entry: { file, kind, disabled: true } };
            }
            const old = previous[idOf(file)];
            if (provider && old) {
                console.warn(`[keep] ${file}: ${reason}; kept previous entry`);
                return { resolved: old, entry: { file, kind } };
            }
            console.warn(`[skip] ${file}: ${reason}`);
            return { resolved: undefined, entry: undefined };
        }
    }));

    const providers: FlcjsonType = {};
    const entries: FileinfoEntry[] = [];
    for (const [index, result] of settled.entries()) {
        const file = files[index]!;
        if (result.status !== "fulfilled") {
            console.warn(`[skip] ${file}: ${result.reason instanceof Error ? result.reason.message : result.reason}`);
            continue;
        }
        if (result.value.resolved) providers[idOf(file)] = result.value.resolved;
        if (result.value.entry) entries.push(result.value.entry);
    }

    const ids = Object.keys(providers);
    if (ids.length === 0) throw new Error("no providers resolved; keeping existing flc.json and README.md");
    const sorted: FlcjsonType = {};
    for (const id of ids.sort((a, b) => a.localeCompare(b, "en", { numeric: true, sensitivity: "base" }))) sorted[id] = providers[id]!;
    entries.sort((a, b) => a.file.localeCompare(b.file, "en", { numeric: true }));
    await writeFile(flcPath, `${JSON.stringify(sorted, null, 2)}\n`, "utf8");
    await updateReadme(sorted, entries, Object.keys(env).sort());
    console.log(`Wrote ${ids.length} providers to flc.json and README.md`);
}

await main();