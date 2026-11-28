// 免费标记与上下文长度只有 api 返回，models.dev 无 hanzo 自有模型，故用 ts 取数
export default {
    name: "Hanzo",
    website: "https://platform.hanzo.ai/",
    api: "https://api.hanzo.ai/v1",
    groups: async (utils: FlcUtils): Promise<ModelGroup[]> => {
        const key = utils.get_key_from_env("HANZO_KEY");
        const res = await fetch("https://api.hanzo.ai/v1/models", {
            headers: { Authorization: `Bearer ${key}`, Accept: "application/json" },
        });
        if (!res.ok) throw new Error(`hanzo returned ${res.status}`);

        const body: any = await res.json();
        const models: ModelsInGroup = {};
        for (const model of (body?.data ?? []).filter((m: any) => m.free && (m.outputs ?? []).includes("text"))) {
            const input: string[] = model.inputs ?? [];
            const dev = await utils.get_modelsdev_modeldata("Hanzo", model.id);
            models[model.id] = {
                thinking: dev?.thinking ?? [],
                ctx_length: dev?.ctx_length ?? model.context_window ?? 0,
                max_tokens: dev?.max_tokens ?? model.max_output_tokens ?? 0,
                vision: input.includes("image") || (dev?.vision ?? false),
                video: input.includes("video") || (dev?.video ?? false),
                audio: input.includes("audio") || (dev?.audio ?? false),
            };
        }

        return [{
            ratelimits: {
                unknown: true,
                ex_limits_zh: "免费计划每日请求池",
                ex_limits_en: "Free plan daily request pool",
                shared: true,
            },
            models,
        }];
    },
} satisfies ProviderFileType;