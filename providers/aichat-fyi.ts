// 公开模型列表接口无需 API Key，按 live /v1/models 动态拉取免费 micro-PoW 层模型
export default {
    name: "aichat.fyi",
    website: "https://aichat.fyi",
    api: "https://aichat.fyi/v1",
    ex_tip_zh: "无需注册或信用卡。使用任意占位 API Key（如 aichat），或运行一行本地代理（curl -fsSL https://aichat.fyi/proxy.mjs | node --input-type=module -）自动完成免费微工作量证明，兼容 OpenAI/Anthropic/OpenRouter/Ollama 客户端。",
    ex_tip_en: "Zero signup or credit card required. Use any placeholder API key (e.g. aichat) or run the 1-line localhost proxy (curl -fsSL https://aichat.fyi/proxy.mjs | node --input-type=module -) to auto-solve free micro-PoW for OpenAI, Anthropic, OpenRouter, and Ollama clients.",
    groups: async (utils: FlcUtils): Promise<ModelGroup[]> => {
        const res = await fetch("https://aichat.fyi/v1/models", {
            headers: { Accept: "application/json" },
        });
        if (!res.ok) throw new Error(`aichat.fyi returned ${res.status}`);

        const body: any = await res.json();
        const models: ModelsInGroup = {};
        for (const entry of body?.data ?? []) {
            const id = entry?.id;
            if (typeof id !== "string" || !id) continue;
            const devData = await utils.get_modelsdev_modeldata("aichat.fyi", id);
            const ctxMatch = typeof entry?.llama_cmd === "string" ? entry.llama_cmd.match(/-c\s+(\d+)/) : null;
            const ctxLength = ctxMatch ? Number(ctxMatch[1]) : 65536;
            const maxTokens = typeof entry?.free_max_tokens === "number" ? entry.free_max_tokens : 512;
            models[id] = devData ?? {
                thinking: /qwen3\.5|qwen4|deepseek-v4/i.test(id) ? ["toggle"] : [],
                ctx_length: ctxLength,
                max_tokens: maxTokens,
                vision: false,
                video: false,
                audio: false,
            };
        }

        return [{
            ratelimits: {
                ex_limits_zh: "免费 micro-PoW 层（单次免费响应上限 512 tokens，可刷新，无需账号或信用卡）",
                ex_limits_en: "Free micro-PoW tier (512 max tokens per free completion, refreshable, no account or credit card)",
                shared: true,
            },
            models,
        }];
    },
} satisfies ProviderFileType;
