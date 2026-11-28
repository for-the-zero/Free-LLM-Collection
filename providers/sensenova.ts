// 上下文长度与输入模态只有 api 返回，models.dev 仅收录部分模型，故用 ts 取数
export default {
    name: "SenseNova",
    website: "https://platform.sensenova.cn",
    api: "https://token.sensenova.cn/v1",
    groups: async (utils: FlcUtils): Promise<ModelGroup[]> => {
        const key = utils.get_key_from_env("SENSENOVA_KEY");
        const res = await fetch("https://token.sensenova.cn/v1/models", {
            headers: { Authorization: `Bearer ${key}`, Accept: "application/json" },
        });
        if (!res.ok) throw new Error(`sensenova returned ${res.status}`);

        const body: any = await res.json();
        const models: ModelsInGroup = {};
        for (const model of (body?.data ?? []).filter((m: any) => (m.output_modalities ?? []).includes("text"))) {
            const input: string[] = model.input_modalities ?? [];
            const dev = await utils.get_modelsdev_modeldata("SenseNova (China)", model.id);
            models[model.id] = {
                thinking: dev?.thinking ?? [],
                ctx_length: dev?.ctx_length ?? model.context_length ?? 0,
                max_tokens: dev?.max_tokens ?? model.max_output_length ?? 0,
                vision: input.includes("image"),
                video: input.includes("video"),
                audio: input.includes("audio"),
            };
        }

        return [{
            ratelimits: {
                ex_limits_zh: "每 5 小时 60000 Points / 每周 600000 Points",
                ex_limits_en: "60000 Points Per 5 Hours / 600000 Points Per Week",
                shared: true,
            },
            models,
        }];
    },
} satisfies ProviderFileType;