// 免费标记只有 catalog 的 is_free 字段有，models.dev 无此信息，故用 ts 取数
export default {
    name: "Fruit AI Relay（水果 AI 中转站）",
    website: "https://www.cscxigua.com/",
    api: "https://api.cscxigua.com/v1",
    groups: async (utils: FlcUtils): Promise<ModelGroup[]> => {
        const res = await fetch("https://www.cscxigua.com/hub-api/catalog", {
            headers: { Accept: "application/json" },
        });
        if (!res.ok) throw new Error(`fruit-ai catalog returned ${res.status}`);

        const body: any = await res.json();
        const free = (body?.data?.api_stores ?? [])
            .flatMap((store: any) => store?.models ?? [])
            .filter((model: any) => model?.is_free === true);

        const models: ModelsInGroup = {};
        for (const model of free) {
            models[model.id] = (await utils.get_modelsdev_modeldata("Fruit AI Relay（水果 AI 中转站）", model.id)) ?? null;
        }

        return [{
            ratelimits: {
                rpd: 500,
                shared: true,
            },
            models,
        }];
    },
} satisfies ProviderFileType;
