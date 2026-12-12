// /free 页面模型由前端 JS 从公开接口拉取（SSR 无模型数据），免费列表只有该接口的 bonus_models，故用 ts 爬取
const DEV_MODELS: Record<string, string> = {
    "Qwen3.8-27B": "huggingface/Qwen/Qwen3.8-27B",
    "Qwen3.8-Flash-Next": "huggingface/Qwen/Qwen3.8-Flash-Next",
    "gemma4-26b-a4b": "google/gemma-4-26b-a4b-it",
    "glm-4.7-flash": "zhipuai/glm-4.7-flash",
    "nemotron-3-nano-omni": "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning",
    "qwen4-35b-a3b": "huggingface/Qwen/Qwen4-35B-A3B",
};

export default {
    name: "地心网络 / DXNT",
    website: "https://www.dxnt.com/free",
    api: "https://www.dxnt.com/v1",
    groups: async (utils: FlcUtils): Promise<ModelGroup[]> => {
        const res = await fetch("https://www.dxnt.com/api/free-route/info", {
            headers: { Accept: "application/json" },
        });
        if (!res.ok) throw new Error(`dxnt returned ${res.status}`);

        const body: any = await res.json();
        const models: ModelsInGroup = {};
        for (const entry of (body?.bonus_models ?? []).filter((m: any) => m?.endpoint_type === "chat" || m?.endpoint_type === "")) {
            const id = entry?.model;
            if (typeof id !== "string" || !id) continue;
            models[id] = (await utils.get_modelsdev_modeldata("地心网络 / DXNT", DEV_MODELS[id] ?? id)) ?? null;
        }

        return [{
            ratelimits: {
                rpd: 100,
                shared: true,
            },
            models,
        }];
    },
} satisfies ProviderFileType;
