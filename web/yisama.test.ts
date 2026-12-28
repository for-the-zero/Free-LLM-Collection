import { expect, test } from "bun:test";

test("YisamaAPI lists one site-wide daily token pool", async () => {
    const provider = await Bun.file(`${import.meta.dir}/../providers/yisama.json`).json() as FlcProvider;
    expect(provider.api).toBe("https://api.yisama.asia/v1");
    expect(provider.groups).toHaveLength(1);
    const group = provider.groups[0]!;
    expect(group.ratelimits).toMatchObject({ tpd: 10_000_000, shared: true });
    expect(group.ratelimits.ex_limits_zh).toContain("全站共享");
    expect(group.ratelimits.ex_limits_en).toContain("site-wide");
    expect(Object.keys(group.models).length).toBeGreaterThan(0);
});
