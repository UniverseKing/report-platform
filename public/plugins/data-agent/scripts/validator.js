(function (window) {
    // validator.js 不是“表单校验器”，而是插件内部的数据整形与协议守卫层。
    // 它主要处理：
    // - 生成稳定的 uid
    // - 补齐缺省字段
    // - Tag 编码/解码
    // - 构造统一错误对象
    var agent = window.DataAgent = window.DataAgent || {};
    var counter = 0;
    var TAG_PREFIX = "data-agent|";

    // uid 目前由插件本地生成，保证当前编辑会话内可区分每个标签。
    // 后续如果后端需要接管 uid 生成，只需要在 normalizeMetadata 中透传即可。
    function nextUid() {
        counter += 1;
        return "tag_" + Date.now() + "_" + counter;
    }

    // paramValues 允许为空，但必须保证最终是对象，避免宿主侧读字段时报错。
    function normalizeParamValues(paramValues) {
        return paramValues && typeof paramValues === "object" ? paramValues : {};
    }

    // normalizeMetadata 负责把“宿主传来的不完整数据”补齐成插件内部统一结构。
    // 所有下游逻辑都依赖这个统一结构，避免每个函数都重复做默认值判断。
    function normalizeMetadata(input) {
        var data = input || {};
        return {
            uid: data.uid || nextUid(),
            code: String(data.code || ""),
            type: String(data.type || "normal"),
            name: String(data.name || data.code || ""),
            field: data.field == null ? null : String(data.field),
            paramValues: normalizeParamValues(data.paramValues),
            rawExpression: data.rawExpression ? String(data.rawExpression) : ""
        };
    }

    // Tag 编码策略：
    // - 前缀 data-agent| 用于快速识别“这是不是我们的标签”
    // - JSON 负责保存结构化元数据
    // - encodeURIComponent 避免引号、花括号等特殊字符直接进入 XML 属性造成兼容问题
    function encodeTag(meta) {
        return TAG_PREFIX + encodeURIComponent(JSON.stringify(normalizeMetadata(meta)));
    }

    // parseTag 是 encodeTag 的逆过程。
    // 返回 null 的几种情况：
    // - 不是我们前缀的标签
    // - Tag 被用户或旧版本代码污染
    // - JSON 解析失败
    function parseTag(tag) {
        if (typeof tag !== "string" || tag.indexOf(TAG_PREFIX) !== 0) {
            return null;
        }

        try {
            return normalizeMetadata(JSON.parse(decodeURIComponent(tag.slice(TAG_PREFIX.length))));
        } catch (error) {
            return null;
        }
    }

    // 轻量判断是否属于 data-agent 标签，避免每次都完整解析 JSON。
    function isAgentTag(tag) {
        return typeof tag === "string" && tag.indexOf(TAG_PREFIX) === 0;
    }

    // 统一错误结构，方便插件上行 error 消息和 React 提示共享同一协议。
    function buildError(action, message, detail) {
        return {
            action: action,
            message: message,
            detail: detail || null
        };
    }

    agent.validator = {
        TAG_PREFIX: TAG_PREFIX,
        normalizeMetadata: normalizeMetadata,
        normalizeParamValues: normalizeParamValues,
        encodeTag: encodeTag,
        parseTag: parseTag,
        isAgentTag: isAgentTag,
        buildError: buildError
    };
})(window);
