// 从 models.dev 的 google provider 按命名族分组：Flash 系列在 models.dev 为付费标价，只能靠命名限定免费层模型
const API = "https://generativelanguage.googleapis.com/v1beta/openai";

const FAMILIES: { match: RegExp; ratelimits: RateLimits }[] = [
    {
        // Gemini 4 Hydrogen：独立命名，不属于 Flash 命名体系
        match: /^gemini-4-hydrogen$/,
        ratelimits: { rpm: 5, tpm: 250000, rpd: 20, shared: false },
    },
    {
        match: /^gemini-[\d.]+-flash-lite(-preview)?$/,
        ratelimits: { rpm: 15, tpm: 250000, rpd: 500, shared: false },
    },
    {
        match: /^gemini-[\d.]+-flash(-preview)?$/,
        ratelimits: { rpm: 5, tpm: 250000, rpd: 20, shared: false },
    },
    {
        match: /^gemma-4-(?:26b-a4b|31b)-it$/,
        ratelimits: { rpm: 30, tpm: 16000, rpd: 14400, shared: false },
    },
];

export default {
    name: "Google Gemini",
    website: "https://aistudio.google.com",
    api: API,
    groups: async (utils: FlcUtils): Promise<ModelGroup[]> => {
        const dev = await utils.get_modelsdev_provider("google");
        const ids = Object.keys(dev?.models ?? {});

        const groups: ModelGroup[] = [];
        for (const family of FAMILIES) {
            const models: ModelsInGroup = {};
            for (const id of ids.filter(id => family.match.test(id))) {
                models[id] = await utils.get_modelsdev_modeldata("google", id) ?? null;
            }
            groups.push({ ratelimits: family.ratelimits, models });
        }
        return groups;
    },
} satisfies ProviderFileType;
