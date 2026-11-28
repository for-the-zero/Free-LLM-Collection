// 免费标记只有 api 返回的 free_tier 字段有，models.dev 无此信息，故用 ts 取数
export default {
    name: "RunCrate",
    website: "https://www.runcrate.ai",
    api: "https://api.runcrate.ai/v1",
    groups: async (utils: FlcUtils): Promise<ModelGroup[]> => {
        const key = utils.get_key_from_env("RUNCRATE_KEY");
        const res = await fetch("https://api.runcrate.ai/v1/models", {
            headers: { Authorization: `Bearer ${key}`, Accept: "application/json" },
        });
        if (!res.ok) throw new Error(`runcrate returned ${res.status}`);

        const body: any = await res.json();
        const free = (body?.data ?? []).filter((model: any) =>
            model.free_tier === true
            && (model.output_modalities ?? []).includes("text"));

        const models: ModelsInGroup = {};
        for (const model of free) {
            const input: string[] = model.input_modalities ?? [];
            const dev = await utils.get_modelsdev_modeldata("RunCrate", model.id);
            models[model.id] = {
                thinking: dev?.thinking ?? [],
                ctx_length: model.context_length ?? dev?.ctx_length ?? 0,
                max_tokens: model.max_output_length ?? dev?.max_tokens ?? 0,
                vision: input.includes("image"),
                video: input.includes("video"),
                audio: input.includes("audio"),
            };
        }

        return [{
            ratelimits: {
                ex_limits_zh: "动态调整",
                ex_limits_en: "Dynamic",
                shared: true,
            },
            models,
        }];
    },
} satisfies ProviderFileType;