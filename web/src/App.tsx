import { M3eAppBar } from "@m3e/react/app-bar";
import { M3eIconButton } from "@m3e/react/icon-button";
import { M3eIcon } from "@m3e/react/icon";
import { Fragment, type ComponentChild } from "preact";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { M3eDrawerContainer, M3eDrawerToggle, type M3eDrawerContainerElement } from "@m3e/react/drawer-container";
import { M3eNavMenu, M3eNavMenuItemGroup, M3eNavMenuItem } from "@m3e/react/nav-menu";
import { M3eHeading } from "@m3e/react/heading";
import { M3eDivider } from "@m3e/react/divider";
import { M3eSearchBar } from "@m3e/react/search";
import { M3eSlider, M3eSliderThumb, type M3eSliderElement } from "@m3e/react/slider";
import { M3eCard } from "@m3e/react/card";
import { M3eButtonGroup } from "@m3e/react/button-group";
import { M3eAssistChip } from "@m3e/react/chips";
import { M3eTooltip, M3eRichTooltip } from "@m3e/react/tooltip";
import { M3eSnackbar } from "@m3e/react/snackbar";
import { M3eFormField } from "@m3e/react/form-field";

const FLC_URLS = [
    "https://cdn.jsdmirror.com/gh/for-the-zero/Free-LLM-Collection@main/flc.json",
    "https://cdn.jsdelivr.net/gh/for-the-zero/Free-LLM-Collection@main/flc.json",
    "https://raw.githubusercontent.com/for-the-zero/Free-LLM-Collection/refs/heads/main/flc.json",
];

function isObject(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isValidFlcJson(data: unknown): data is FlcjsonType {
    if (!isObject(data)) return false;
    return Object.values(data).every(provider => {
        if (!isObject(provider)) return false;
        const p = provider as Partial<FlcProvider>;
        return typeof p.name === "string"
            && typeof p.website === "string"
            && Array.isArray(p.groups)
            && p.groups.every(group => {
                const g = group as Partial<ModelGroup>;
                return g != null && isObject(g.ratelimits) && isObject(g.models);
            });
    });
}

export async function loadFlcJson(): Promise<FlcjsonType> {
    let lastError: unknown;
    for (const url of FLC_URLS) {
        try {
            const res = await fetch(url);
            if (!res.ok) { lastError = new Error(`${url}: HTTP ${res.status}`); continue; }
            const data = await res.json();
            if (isValidFlcJson(data)) return data;
            lastError = new Error(`${url}: invalid flc.json shape`);
        } catch (error) {
            lastError = error;
        }
    }
    throw lastError ?? new Error("failed to load flc.json");
}

const KEYS_STORAGE = "flcweb_keys";

// provider name -> 该 provider 的密钥列表
type KeysMap = Record<string, string[]>;

function loadKeys(): KeysMap {
    try {
        const raw = JSON.parse(localStorage.getItem(KEYS_STORAGE) ?? "{}");
        if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
        const result: KeysMap = {};
        for (const [name, list] of Object.entries(raw)) {
            if (Array.isArray(list)) result[name] = list.filter((key): key is string => typeof key === "string");
        }
        return result;
    } catch {
        return {};
    }
}

function copyText(text: string, isZh: boolean) {
    navigator.clipboard.writeText(text);
    M3eSnackbar.open(isZh ? '已复制' : 'Copied');
}

const RATE_UNITS = [
    ["concurrency", "Concurrency"],
    ["rps", "RPS"], ["tps", "TPS"],
    ["rpm", "RPM"], ["tpm", "TPM"],
    ["rph", "RPH"], ["tph", "TPH"],
    ["rpd", "RPD"], ["tpd", "TPD"],
    ["rpmo", "RP/Mo"], ["tpmo", "TP/Mo"],
] as const satisfies readonly (readonly [keyof RateLimits, string])[];

type RateKey = typeof RATE_UNITS[number][0];
type FilterKey = "models" | RateKey;
type FilterState = { on: boolean; unknown: boolean; lo: number; hi: number };

const RATE_KEYS = RATE_UNITS.map(([key]) => key);

const modelCount = (provider: FlcProvider) => provider.groups.reduce((sum, group) => sum + Object.keys(group.models).length, 0);

function niceMax(value: number) {
    if (value <= 10) return Math.max(1, value);
    const magnitude = 10 ** Math.floor(Math.log10(value));
    return Math.ceil(value / (magnitude / 2)) * (magnitude / 2);
}

function computeRangeMax(providers: FlcProvider[]): Record<FilterKey, number> {
    const live = providers.filter(provider => !provider.disabled);
    return {
        models: niceMax(Math.max(...live.map(modelCount))),
        ...Object.fromEntries(RATE_UNITS.map(([key]) => [key, niceMax(Math.max(0, ...live.flatMap(provider => provider.groups.map(group => group.ratelimits[key] ?? 0))))])),
    } as Record<FilterKey, number>;
}

function defaultFilters(rangeMax: Record<FilterKey, number>): Record<FilterKey, FilterState> {
    const keys = ["models", ...RATE_KEYS] as FilterKey[];
    return Object.fromEntries(keys.map(key => [key, { on: false, unknown: false, lo: 0, hi: rangeMax[key] }])) as Record<FilterKey, FilterState>;
}

function limitsText(limits: RateLimits, isZh: boolean) {
    const parts = RATE_UNITS
        .filter(([key]) => limits[key] != null)
        .map(([key, label]) => `${label} ${limits[key]}`);
    const extra = isZh
        ? limits.ex_limits_zh ?? limits.ex_limits_en
        : limits.ex_limits_en ?? limits.ex_limits_zh;
    if (extra) parts.push(extra);
    else if (parts.length === 0) parts.push(isZh ? "未知" : "Unknown");
    return parts.join(" | ");
}

function tokens(text: string, unicode: boolean) {
    return text
        .toLowerCase()
        .split(/[\s-]+/)
        .map(token => token.replace(unicode ? /[^\p{L}\p{N}.]/gu : /[^a-z0-9.]/g, ""))
        .filter(Boolean);
}

function containsAll(haystack: string[], needles: string[]) {
    return needles.every(needle => haystack.some(item => item.includes(needle)));
}

type ModelData = NonNullable<ModelsInGroup[string]>;

const MODALITY_ICONS: [keyof ModelData, string][] = [
    ["vision", "image"],
    ["video", "movie"],
    ["audio", "graphic_eq"],
];

function ModelTip({ model, tipId, isZh }: { model: ModelsInGroup[string] | undefined; tipId: string; isZh: boolean }) {
    if (!model) return null;
    const text = isZh ? model.ex_tip_zh : model.ex_tip_en;
    const mods = MODALITY_ICONS.filter(([key]) => model[key]).map(([, icon]) => icon);
    const thinking = model.thinking ?? [];
    const small = [
        model.max_tokens ? `${isZh ? '最大输出' : 'Max output'} ${model.max_tokens}` : "",
        model.ctx_length ? `${isZh ? '最长上下文' : 'Context'} ${model.ctx_length}` : "",
    ].filter(Boolean).join(" · ");

    const parts: ComponentChild[] = [];
    if (mods.length > 0) parts.push(<div key="mods" className="flex flex-col gap-1 text-[15px]">
        <span>{isZh ? '其它支持输入模态' : 'Other input modalities'}</span>
        <span className="flex flex-row gap-1 text-[18px]">{mods.map(icon => <M3eIcon key={icon} name={icon} />)}</span>
    </div>);
    if (thinking.length > 0) parts.push(<div key="think" className="flex flex-col gap-1">
        <span className="text-[15px]">{isZh ? '思考' : 'Thinking'}</span>
        <span className="text-xs opacity-70">{thinking.join(" · ")}</span>
    </div>);
    if (small) parts.push(<div key="small" className="text-xs opacity-70">{small}</div>);
    if (parts.length === 0) return null;

    return <M3eRichTooltip htmlFor={tipId} position="below">
        {text && <span slot="subhead">{text}</span>}
        <div className="flex flex-col gap-1">
            {parts.map((part, i) => <Fragment key={i}>{i > 0 && <M3eDivider className="my-1"/>}{part}</Fragment>)}
        </div>
    </M3eRichTooltip>;
}

function ProviderCard({ provider, index, isZh, needles, firstKey, onOpenKeys }: { provider: FlcProvider; index: number; isZh: boolean; needles: string[]; firstKey?: string; onOpenKeys: () => void }) {
    const copy = (text: string) => copyText(text, isZh);
    const hit = (id: string) => needles.length > 0 && containsAll(tokens(id, false), needles);
    const tip = isZh
        ? provider.ex_tip_zh ?? provider.ex_tip_en
        : provider.ex_tip_en ?? provider.ex_tip_zh;

    return <M3eCard id={`provider-${index}`} className="scroll-mt-20">
        <div className="p-4 gap-1">
            <div className="flex flex-row justify-between gap-3 items-center">
                <div className="flex flex-col justify-between min-w-0 flex-1">
                    <M3eHeading variant="headline" size="medium">
                        {provider.name}
                    </M3eHeading>
                    <M3eHeading variant="label" size="large" className="truncate text-(--md-sys-color-on-surface-variant)">{provider.api}</M3eHeading>
                    {tip && <M3eHeading variant="label" size="medium" className="truncate text-(--md-sys-color-outline)">{tip}</M3eHeading>}
                </div>
                <M3eButtonGroup>
                    <M3eIconButton href={provider.website} target="_blank" variant="tonal" id={`open-${index}`}>
                        <M3eIcon name="open_in_new" />
                    </M3eIconButton>
                    <M3eTooltip htmlFor={`open-${index}`}>{isZh ? '打开网站' : 'Open Website'}</M3eTooltip>
                    <M3eIconButton onClick={() => provider.api && copy(provider.api)} id={`copy-${index}`}>
                        <M3eIcon name="content_copy" />
                    </M3eIconButton>
                    <M3eTooltip htmlFor={`copy-${index}`}>BaseURL</M3eTooltip>
                    <span className="contents" onContextMenu={event => { event.preventDefault(); onOpenKeys(); }}>
                        <M3eIconButton onClick={() => firstKey ? copy(firstKey) : M3eSnackbar.open(isZh ? '未设置密钥' : 'No key set')} id={`key-${index}`}>
                            <M3eIcon name="key" />
                        </M3eIconButton>
                    </span>
                    <M3eTooltip htmlFor={`key-${index}`}>{isZh ? '复制密钥 / 右键管理' : 'Copy key / right-click to manage'}</M3eTooltip>
                </M3eButtonGroup>
            </div>
            {provider.groups.map((group, groupIndex) => (
                <div key={groupIndex} className="flex flex-col gap-1">
                    <M3eDivider className="mt-2 mb-2"/>
                    <M3eHeading variant="label" size="large" className="truncate text-(--md-sys-color-on-surface-variant)">
                        {`${isZh ? (group.ratelimits.shared ? '共享限制' : '非共享限制') : (group.ratelimits.shared ? 'Shared limits' : 'Non-shared limits')}: ${limitsText(group.ratelimits, isZh)}`}
                    </M3eHeading>
                    <div>
                        {Object.keys(group.models).sort((a, b) => Number(hit(b)) - Number(hit(a))).map((id, i) => {
                            const tipId = `model-${index}-${groupIndex}-${i}`;
                            return <Fragment key={id}>
                                <M3eAssistChip id={tipId} variant={hit(id) ? "elevated" : undefined} className="mr-1 mb-1 max-w-full" onClick={() => copy(id)}>
                                    <M3eIcon slot="icon" name="content_copy"></M3eIcon>{id}
                                </M3eAssistChip>
                                <ModelTip model={group.models[id]} tipId={tipId} isZh={isZh} />
                            </Fragment>;
                        })}
                        {group.ellipsis && <M3eAssistChip className="mr-1 mb-1">...</M3eAssistChip>}
                    </div>
                </div>
            ))}
        </div>
    </M3eCard>;
}

function FilterRow({ filterKey, label, state, max, isZh, withUnknown, onChange }: {
    filterKey: FilterKey;
    label: string;
    state: FilterState;
    max: number;
    isZh: boolean;
    withUnknown: boolean;
    onChange: (next: FilterState) => void;
}) {
    const read = (event: Event) => {
        const slider = event.currentTarget as M3eSliderElement;
        const lo = slider.lowerThumb?.value ?? 0;
        const hi = slider.upperThumb?.value ?? max;
        onChange({ ...state, lo: Math.min(lo, hi), hi: Math.max(lo, hi) });
    };

    return <div className="flex flex-row items-center gap-2">
        <M3eButtonGroup multi>
            <M3eIconButton toggle selected={state.on} id={`${filterKey}-on`} onClick={() => onChange({ ...state, on: !state.on })}>
                <M3eIcon name="check" />
            </M3eIconButton>
            <M3eTooltip htmlFor={`${filterKey}-on`}>{isZh ? '启用该条件' : 'Enable this filter'}</M3eTooltip>
            {withUnknown && <Fragment>
                <M3eIconButton toggle selected={state.unknown} id={`${filterKey}-unknown`} onClick={() => onChange({ ...state, unknown: !state.unknown })}>
                    <M3eIcon name="help" />
                </M3eIconButton>
                <M3eTooltip htmlFor={`${filterKey}-unknown`}>{isZh ? '包含未知/未定义' : 'Include unknown/undefined'}</M3eTooltip>
            </Fragment>}
        </M3eButtonGroup>
        <div className="flex-1 min-w-0 flex flex-col gap-1">
            <div className="flex flex-row justify-between gap-2 text-xs text-(--md-sys-color-on-surface-variant)">
                <span className="truncate">{label}</span>
                <span className="shrink-0">{state.lo} – {state.hi}{state.on ? "" : isZh ? "（未启用）" : " (off)"}</span>
            </div>
            <M3eSlider discrete labelled min={0} max={max} step={Math.max(1, Math.round(max / 20))} disabled={!state.on} onInput={read}>
                <M3eSliderThumb value={state.lo} />
                <M3eSliderThumb value={state.hi} />
            </M3eSlider>
        </div>
    </div>;
}

export function App({ flc }: { flc: FlcjsonType }) {
    const providers = Object.values(flc);
    const rangeMax = computeRangeMax(providers);
    const [isZh, setLang] = useState(false);
    const [query, setQuery] = useState("");
    const [filters, setFilters] = useState(() => defaultFilters(rangeMax));
    const [drawerMode, setDrawerMode] = useState<"filter" | "keys" | null>(null);
    const [keys, setKeys] = useState<KeysMap>(loadKeys);
    const [keyTarget, setKeyTarget] = useState<string | null>(null);
    const changeKeys = (name: string, next: string[]) => {
        const updated = { ...keys, [name]: next };
        setKeys(updated);
        localStorage.setItem(KEYS_STORAGE, JSON.stringify(updated));
    };
    const currentKeys = (keyTarget && keys[keyTarget]) || [];
    const [active, setActive] = useState(0);
    const appBarRef = useRef<any>(null);
    const drawerRef = useRef<any>(null);

    useEffect(() => {
        const appBar = appBarRef.current;
        const drawer = drawerRef.current;
        if (!appBar || !drawer) return;
        const content = drawer.shadowRoot?.querySelector(".content") as HTMLElement | null;
        if (content && typeof appBar.attach === "function") {
            appBar.attach(content);
        }
    }, []);

    useEffect(()=>{
        if(localStorage.getItem('flc-lang')){
            setLang(localStorage.getItem('flc-lang') === 'zh');
            return;
        };
        setLang(navigator.language.includes('zh'));
    },[]);

    const needles = useMemo(() => tokens(query, true), [query]);

    const visible = useMemo(() => {
        return providers
            .map((provider, index) => ({ provider, index }))
            .filter(({ provider }) => !provider.disabled)
            .filter(({ provider }) => {
                const count = filters.models;
                const size = modelCount(provider);
                if (count.on && (size < count.lo || size > count.hi)) return false;
                for (const key of RATE_KEYS) {
                    const filter = filters[key];
                    if (!filter.on) continue;
                    const matched = provider.groups.some(group => {
                        const value = group.ratelimits[key];
                        if (value == null) return filter.unknown;
                        return value >= filter.lo && value <= filter.hi;
                    });
                    if (!matched) return false;
                }
                return true;
            })
            .filter(({ provider }) => {
                if (needles.length === 0) return true;
                if (containsAll(tokens(provider.name, true), needles)) return true;
                return provider.groups.some(group =>
                    Object.keys(group.models).some(id => containsAll(tokens(id, false), needles))
                );
            });
    }, [needles, filters]);

    useEffect(() => {
        const drawer = drawerRef.current;
        const scroller = drawer?.shadowRoot?.querySelector(".content") as HTMLElement | null;
        const target: HTMLElement | Window = scroller ?? window;
        const update = () => {
            let current = visible[0]?.index ?? 0;
            for (const { index } of visible) {
                const card = document.getElementById(`provider-${index}`);
                if (card && card.getBoundingClientRect().top <= 120) current = index;
            }
            setActive(current);
        };
        update();
        target.addEventListener("scroll", update, { passive: true });
        return () => target.removeEventListener("scroll", update);
    }, [visible]);

    return <M3eDrawerContainer ref={drawerRef} start-mode="auto" end-mode="auto" end={drawerMode !== null} onChange={event => { if (!(event.currentTarget as M3eDrawerContainerElement).end) setDrawerMode(null); }} className="h-full">
        <div slot="start" id="toc-drawer" className="max-w-[75vw]">
            <M3eNavMenu>
                <M3eNavMenuItemGroup>
                    <M3eHeading slot="label" variant="label">{isZh ? '目录' : 'Table of Contents'}</M3eHeading>
                    {visible.map(({ provider, index }) => (
                        <M3eNavMenuItem key={`${provider.name}-${index}`} selected={index === active} onClick={() => {
                            document.getElementById(`provider-${index}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
                        }}>
                            <span slot="label">{provider.name}</span>
                        </M3eNavMenuItem>
                    ))}
                </M3eNavMenuItemGroup>
            </M3eNavMenu>
        </div>

        <div slot="end" id="filter-drawer" className="max-w-[85vw] p-4 flex flex-col gap-3">
            {drawerMode === "keys" ? <>
                <div className="flex flex-row items-center justify-between gap-2">
                    <M3eHeading variant="headline" size="small" className="truncate">{keyTarget ? `${isZh ? '密钥' : 'Keys'} · ${keyTarget}` : isZh ? '密钥' : 'Keys'}</M3eHeading>
                    <M3eIconButton id="key-add" onClick={() => keyTarget && changeKeys(keyTarget, [...currentKeys, ""])}>
                        <M3eIcon name="add" />
                    </M3eIconButton>
                    <M3eTooltip htmlFor="key-add">{isZh ? '添加' : 'Add'}</M3eTooltip>
                </div>
                <M3eDivider />
                {currentKeys.length === 0 && <M3eHeading variant="label" size="large" className="text-(--md-sys-color-on-surface-variant)">{isZh ? '暂无密钥' : 'No keys yet'}</M3eHeading>}
                {currentKeys.map((key, i) => <div key={i} className="flex flex-row items-center gap-2">
                    <M3eFormField className="flex-1 min-w-0" hideSubscript="always">
                        <label slot="label" htmlFor={`key-input-${i}`}>{`${isZh ? '密钥' : 'Key'} ${i + 1}`}</label>
                        <input id={`key-input-${i}`} value={key} placeholder="sk-..." onChange={event => keyTarget && changeKeys(keyTarget, currentKeys.map((item, j) => (j === i ? (event.target as HTMLInputElement).value : item)))} />
                    </M3eFormField>
                    <M3eButtonGroup>
                        <M3eIconButton disabled={!key} onClick={() => copyText(key, isZh)}><M3eIcon name="content_copy" /></M3eIconButton>
                        <M3eIconButton onClick={() => keyTarget && changeKeys(keyTarget, currentKeys.filter((_, j) => j !== i))}><M3eIcon name="delete" /></M3eIconButton>
                    </M3eButtonGroup>
                </div>)}
            </> : <>
                <M3eHeading variant="headline" size="small">{isZh ? '筛选供应商' : 'Filter providers'}</M3eHeading>
                <M3eDivider />
                <FilterRow filterKey="models" label={isZh ? '模型数量' : 'Model count'} state={filters.models} max={rangeMax.models} isZh={isZh} withUnknown={false} onChange={next => setFilters(prev => ({ ...prev, models: next }))} />
                {RATE_UNITS.map(([key, label]) => <FilterRow key={key} filterKey={key} label={label} state={filters[key]} max={rangeMax[key]} isZh={isZh} withUnknown onChange={next => setFilters(prev => ({ ...prev, [key]: next }))} />)}
            </>}
        </div>

        <M3eAppBar ref={appBarRef} size="large" scroll-behavior="compress" style={{ position: "sticky", top: 0, zIndex: 2 }}>
            <M3eIconButton slot="leading" toggle>
                <M3eIcon name="left_panel_open"/>
                <M3eIcon slot="selected" name="left_panel_close" />
                <M3eDrawerToggle htmlFor="toc-drawer"/>
            </M3eIconButton>
            <span slot="title">Free-LLM-Collection Web</span>
            <span slot="subtitle">{isZh ? '免费大模型API合集' : 'Free GPT-like Language Model(LLM) API Collection'}</span>
            <M3eIconButton slot="trailing" onClick={()=>{
                setLang(!isZh);
                localStorage.setItem('flc-lang', isZh ? 'en' : 'zh');
            }}>
                <M3eIcon name="translate" />
            </M3eIconButton>
            <M3eIconButton slot="trailing" href="https://github.com/for-the-zero/Free-LLM-Collection" target="_blank">
                <M3eIcon name="pull_request" />
            </M3eIconButton>
        </M3eAppBar>

        <div className="p-4 flex flex-col gap-4">
            <div className="whitespace-pre-wrap">
                {isZh 
                    ? [
                        '这是一个由',
                        <a href="https://ftz.is-a.dev/" target="_blank">for_the_zero</a>,
                        '收集的免费大模型API合集，旨在寻找可以免费使用大模型API的渠道\n',
                        '入选要求为：\n',
                        '1. 长期可免费使用\n',
                        '2. 非一次性额度\n',
                        '3. 速率限制可刷新\n',
                        '4. 无需信用卡等验证\n',
                        '5. 无需AFF\n',
                        '可通过Issue/PR进行投稿，允许个人公益站/中转站投稿'
                    ]
                    : [
                        'This is a collection of free GPT-like Language Model(LLM) API collected by',
                        <a href="https://ftz.is-a.dev/" target="_blank">for_the_zero</a>,
                        '\nAiming to find a way to use free GPT-like LLM API.\n',
                        'Requirements:\n',
                        '1. Long-term free use\n',
                        '2. Non-one-time quota\n',
                        '3. Rate limit refreshable\n',
                        '4. No need for credit card verification\n',
                        '5. No need for AFF\n',
                        'You can submit your contribution via Issue/PR, allowing for personal non-profit sites/intermediaries to submit.'
                    ]}
            </div>

            <M3eDivider/>

            <div className="flex flex-row items-center gap-2">
                <M3eSearchBar clearable className="flex-1" onClear={() => setQuery("")}>
                    <M3eIcon name="search" slot="leading" />
                    <input slot="input" placeholder="Search..." onChange={(event) => setQuery((event.target as HTMLInputElement).value)} />
                </M3eSearchBar>
                <M3eIconButton toggle selected={drawerMode === "filter"} id="filter-open" onClick={() => setDrawerMode(drawerMode === "filter" ? null : "filter")}>
                    <M3eIcon name="filter_list" />
                </M3eIconButton>
                <M3eTooltip htmlFor="filter-open">{isZh ? '筛选供应商' : 'Filter providers'}</M3eTooltip>
            </div>

            <div className="masonry">
                {visible.map(({ provider, index }) => (
                    <ProviderCard key={`${provider.name}-${index}`} provider={provider} index={index} isZh={isZh} needles={needles} firstKey={keys[provider.name]?.[0]} onOpenKeys={() => { setKeyTarget(provider.name); setDrawerMode("keys"); }} />
                ))}
            </div>
        </div>

    </M3eDrawerContainer>;
};

export default App;
