// 免费判定只有 api 返回的 cost 字段有，models.dev 无此信息，故用 ts 取数
export default {
    name: "OpenCode Console",
    disabled: true,
    website: "https://opencode.ai/v2/docs/console/models/#free-models",
    api: "https://opencode.ai/inference/openai/v1",
    groups: async (utils: FlcUtils): Promise<ModelGroup[]> => {
        const key = utils.get_key_from_env("OPENCODE_KEY");
        const res = await fetch("https://opencode.ai/inference/openai/v1/models", {
            headers: { Authorization: `Bearer ${key}`, Accept: "application/json" },
        });
        if (!res.ok) throw new Error(`opencode returned ${res.status}`);

        const body: any = await res.json();
        const free = (body?.data ?? []).filter((model: any) =>
            model.cost?.text?.input?.price === 0
            && model.cost?.text?.output?.price === 0
            && (model.modalities?.output ?? []).includes("text"));

        const models: ModelsInGroup = {};
        for (const model of free) models[model.id] = (await utils.get_modelsdev_modeldata("OpenCode", model.id)) ?? null;

        return [{
            ratelimits: { ex_limits_zh: "动态限制", ex_limits_en: "Dynamic", shared: true },
            models,
        }];
    },
} satisfies ProviderFileType;