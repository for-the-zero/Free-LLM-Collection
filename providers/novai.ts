// 免费标记只有 api 返回的 pricing 字段有，models.dev 无此信息，故用 ts 取数
export default {
    name: "NovAI",
    website: "https://aiapi-pro.com",
    api: "https://aiapi-pro.com/v1",
    groups: async (utils: FlcUtils): Promise<ModelGroup[]> => {
        const res = await fetch("https://aiapi-pro.com/v1/models", {
            headers: { Accept: "application/json" },
        });
        if (!res.ok) throw new Error(`novai returned ${res.status}`);

        const body: any = await res.json();
        // pricing==="free" 中混有 image/video 等非对话模型（type 有标注，文本模型无 type）
        const free = (body?.data ?? []).filter((model: any) =>
            model?.pricing === "free" && (!model.type || model.type === "chat"));

        const models: ModelsInGroup = {};
        for (const model of free) {
            models[model.id] = (await utils.get_modelsdev_modeldata("NovAI", model.id)) ?? null;
        }

        return [{
            ratelimits: {
                rpm: 5,
                rpd: 10,
                shared: false,
            },
            models,
        }];
    },
} satisfies ProviderFileType;
