// 有 GEMINI_KEY 时从 api 获取模型列表（只保留免费层的 Flash / Flash-Lite / Gemma），否则回退到手动列表
// With GEMINI_KEY the model list comes from the API (free-tier Flash / Flash-Lite / Gemma only); otherwise a manual list is used
const API = "https://generativelanguage.googleapis.com/v1beta/openai";

const FAMILIES: { match: RegExp; ratelimits: RateLimits; fallback: string[] }[] = [
    {
        match: /^gemini-[\d.]+-flash-lite(-preview)?$/,
        ratelimits: { rpm: 15, rpd: 500, shared: false },
        fallback: ["gemini-3.1-flash-lite-preview", "gemini-3.5-flash-lite"],
    },
    {
        match: /^gemini-[\d.]+-flash(-preview)?$/,
        ratelimits: { rpm: 5, rpd: 20, shared: false },
        fallback: ["gemini-3-flash-preview", "gemini-3.5-flash", "gemini-3.6-flash", "gemini-3.7-flash"],
    },
    {
        match: /^gemma-\d+-[\w-]+-it$/,
        ratelimits: { rpm: 15, rpd: 1500, shared: false },
        fallback: ["gemma-4-26b-a4b-it", "gemma-4-31b-it"],
    },
];

async function listIds(key: string): Promise<string[] | null> {
    if (!key) return null;
    const res = await fetch(`${API}/models`, {
        headers: { Authorization: `Bearer ${key}`, Accept: "application/json" },
    });
    if (!res.ok) throw new Error(`gemini returned ${res.status}`);
    const body: any = await res.json();
    return (body?.data ?? [])
        .map((model: any) => String(model?.id ?? "").replace(/^models\//, ""))
        .filter((id: string) => id.length > 0);
}

export default {
    name: "Google Gemini",
    website: "https://aistudio.google.com",
    api: API,
    groups: async (utils: FlcUtils): Promise<ModelGroup[]> => {
        const ids = await listIds(utils.get_key_from_env("GEMINI_KEY"));

        const groups: ModelGroup[] = [];
        for (const family of FAMILIES) {
            const models: ModelsInGroup = {};
            const familyIds = ids ? ids.filter(id => family.match.test(id)) : family.fallback;
            for (const id of familyIds) {
                const dev = await utils.get_modelsdev_modeldata("google", id);
                models[id] = dev ?? { thinking: [], ctx_length: 0, max_tokens: 0, vision: false, video: false, audio: false };
            }
            groups.push({ ratelimits: family.ratelimits, models });
        }
        return groups;
    },
} satisfies ProviderFileType;
