(function (window) {
    // patterns.js 负责两件事：
    // 1. 把原始模板表达式解析成结构化标签元数据
    // 2. 把标签元数据重新生成为后端可识别的模板表达式
    //
    // 这样 converter.js 只需要组织流程，不需要关心正则和具体语法细节。
    var agent = window.DataAgent = window.DataAgent || {};

    // 当前先支持四类基础语法：
    // - text      普通文本/指标取值
    // - chart     图表数据绑定
    // - condition 条件表达式
    // - date      时间函数
    var PATTERNS = {
        text: /^\{\{\s*([A-Za-z0-9_]+)\.get\("([^"]+)"\)\s*\}\}$/,
        chart: /^\{\{\s*put\("([^"]+)",\s*data\("([^"]+)"\)\)\s*\}\}$/,
        condition: /^\{\{\s*\?([A-Za-z0-9_]+)\s+instanceof\s+T\(java\.util\.Map\)\s*\}\}$/,
        date: /^\{\{\s*f\(now\(\),\s*"([^"]+)"\)\s*\}\}$/
    };

    // parseExpression 的职责是“把一段原始表达式尽量解释成标签元数据”。
    // indicatorMap 由宿主传入，用于补齐 name / type 这类表达式本身不携带的信息。
    function parseExpression(expression, indicatorMap) {
        var raw = String(expression || "").trim();
        var match = raw.match(PATTERNS.text);
        if (match) {
            var indicator = (indicatorMap && indicatorMap[match[1]]) || {};
            return {
                uid: "",
                code: match[1],
                type: indicator.type || "normal",
                name: indicator.name || match[1],
                field: match[2],
                paramValues: {
                    field: match[2],
                    timeDimension: match[2]
                },
                rawExpression: raw
            };
        }

        match = raw.match(PATTERNS.chart);
        if (match) {
            var chartIndicator = (indicatorMap && indicatorMap[match[1]]) || {};
            return {
                uid: "",
                code: match[1],
                type: chartIndicator.type || "chart",
                name: chartIndicator.name || match[1],
                field: "chart",
                paramValues: {
                    dataSource: match[2]
                },
                rawExpression: raw
            };
        }

        match = raw.match(PATTERNS.condition);
        if (match) {
            return {
                uid: "",
                code: match[1],
                type: "condition",
                name: match[1],
                field: "condition",
                paramValues: {
                    bindIndicator: match[1]
                },
                rawExpression: raw
            };
        }

        match = raw.match(PATTERNS.date);
        if (match) {
            return {
                uid: "",
                code: "date_now",
                type: "date",
                name: "日期",
                field: "date",
                paramValues: {
                    format: match[1]
                },
                rawExpression: raw
            };
        }

        return null;
    }

    // buildRawExpression 与 parseExpression 相反：
    // 它根据标签元数据重新生成可保存/预览的模板语法。
    //
    // 如果标签本身保留了 rawExpression，则优先直接回放，
    // 避免在当前简化规则下生成出与原式不完全一致的新字符串。
    function buildRawExpression(meta) {
        var normalized = meta || {};
        var type = normalized.type || "normal";
        var params = normalized.paramValues || {};

        if (normalized.rawExpression) {
            return normalized.rawExpression;
        }

        if (type === "chart") {
            return '{{put("' + normalized.code + '",data("' + (params.dataSource || "") + '"))}}';
        }

        if (type === "condition") {
            return "{{?" + (params.bindIndicator || normalized.code || "") + " instanceof T(java.util.Map)}}";
        }

        if (type === "date") {
            return '{{f(now(),"' + (params.format || "yyyy-MM-dd") + '")}}';
        }

        return "{{" + (normalized.code || "") + '.get("' + (normalized.field || params.field || params.timeDimension || "value") + '")}}';
    }

    // 从一段纯文本中抽取所有 {{...}} 片段。
    // 当前实现是宽松匹配，先抓出候选表达式，再交给 parseExpression 逐个校验类型。
    function extractExpressions(content) {
        var text = String(content || "");
        var matches = text.match(/\{\{[\s\S]*?\}\}/g);
        return matches || [];
    }

    agent.patterns = {
        PATTERNS: PATTERNS,
        parseExpression: parseExpression,
        buildRawExpression: buildRawExpression,
        extractExpressions: extractExpressions
    };
})(window);
