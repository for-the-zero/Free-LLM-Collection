import { expect, test } from "bun:test";

test("TensorNet App lists Qwen3 14B with per-person limits and no API key", async () => {
    const provider = await Bun.file(new URL("../providers/tensornet.json", import.meta.url)).json();
    expect(provider.name).toBe("TensorNet App");
    expect(provider.api).toBe("https://api.tensornet.app/v1");
    expect(provider.ex_tip_en).toContain("No API key");
    expect(provider.groups[0].ratelimits).toMatchObject({ rpm: 6, rpd: 200 });
    expect(provider.groups[0].ratelimits.ex_limits_en).toContain("3,000");
    expect(provider.groups[0].models["qwen/qwen3-14b"]).toMatchObject({
        max_tokens: 1024,
        vision: false,
    });
});
