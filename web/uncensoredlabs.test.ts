import { expect, test } from "bun:test";

test("UncensoredLabs lists both free models with their request and token limits", async () => {
    const provider: FlcProvider = await Bun.file(new URL("../providers/uncensoredlabs.json", import.meta.url)).json();
    expect(provider.api).toBe("https://uncensoredlabs.dev/v1");
    for (const id of ["qwen4-35b-a3b-abliterated:free", "mistral-5-nano-abliterated:free"]) {
        const group = provider.groups.find(group => id in group.models);
        expect(group?.ratelimits.rpm).toBe(10);
        expect(group?.models[id]).toMatchObject({ ctx_length: 262144, max_tokens: 32768 });
    }
});
