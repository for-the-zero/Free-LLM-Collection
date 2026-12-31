// interface BaseType<MG>{
//     name: string;
//     disabled?: boolean;
//     website: string;
//     api?: string;
//     ex_tip_zh?: string;
//     ex_tip_en?: string;
//     models: MG;
// }

// interface ModelsGroup{
//     ratelimits: RateLimits;
//     ids: string[];
//     ellipsis: boolean;
// }
// type ModelsToGet = {
//     type: 'modelsdev';
//     ratelimits: RateLimits;
//     provider_name_regex_match: string;
//     model_id_regex_match?: string;
//     model_id_regex_exclude?: string;
//     prize_io_0?: boolean;
// } | {
//     type: 'apiget';
//     ratelimits: RateLimits;
//     model_id_regex_match?: string;
//     keyref: string;
//     custom_model_fetch_url?: string;
//     eval?: string; // js表达式，传入api返回结果，输出结果数组
// }

// type ProviderFileType = BaseType<ModelsGroup[] | ModelsToGet>;
// type FlcjsonType = BaseType<ModelsGroup[]>[];

interface RateLimits{
    rps?: number;
    tps?: number;
    rpm?: number;
    tpm?: number;
    rph?: number;
    tph?: number;
    rpd?: number;
    tpd?: number;
    rpmo?: number;
    tpmo?: number;
    concurrency?: number;
    unknown?: boolean;
    ex_limits_zh?: string;
    ex_limits_en?: string;
    shared: boolean;
}
interface ModelsInGroup{
    [key: string]: { // model id
        thinking: string[];
        ctx_length: number;
        max_tokens: number;
        vision: boolean;
        video: boolean;
        audio: boolean;
        ex_tip_zh?: string;
        ex_tip_en?: string;
    } | null
}
interface ModelGroup{
    ratelimits: RateLimits;
    models: ModelsInGroup;
    ellipsis?: boolean;
}

interface ProviderMeta<GroupType>{
    name: string;
    disabled?: boolean;
    website: string;
    api?: string;
    ex_tip_zh?: string;
    ex_tip_en?: string;
    groups: GroupType;
}

type FlcProvider = ProviderMeta<ModelGroup[]>;
type FlcjsonType = Record<string, FlcProvider>;
type ProviderFileType = ProviderMeta< // json或js/ts
    ModelGroup[] | {
        type: 'manual_quick_ref';
        ratelimits: RateLimits;
        models: {
            [key: string]: string; // 键：model_id，值：对应的models.dev中的模型（空字符串表示 models.dev 无此模型）
        };
        ellipsis?: boolean;
    }[] | {
        type: 'modelsdev'; // 直接筛选引用models.dev中的数据
        ratelimits: RateLimits;
        provider_name_regex_match: string;
        model_id_regex_match?: string;
        model_id_regex_exclude?: string;
        price_io_0?: boolean;
    } | {
        type: 'apiget'; // 通过api获取数据
        ratelimits: RateLimits;
        model_id_regex_match?: string;
        keyref: string;
        match_modelsdev_modeldata?: string; // 正则表达式捕获内容并匹配models.dev中的数据
    } | ((utils: FlcUtils) => Promise<ModelGroup[]>)
>;

interface FlcUtils{
    get_key_from_env: (envKeyName: string) => string;
    get_modelsdev_modeldata: (models_name: string, model_id?: string) => Promise<ModelsInGroup[string] | undefined>;
    get_modelsdev_provider: (provider_name: string) => Promise<any | undefined>; // any是models.dev原始返回数据，你可以更改一下
}