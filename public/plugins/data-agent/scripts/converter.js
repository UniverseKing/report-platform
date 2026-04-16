(function (window) {
    // converter.js 负责“标签 <-> 模板表达式”的互转。
    // 当前实现更偏向协议联调版本：
    // - visualToRaw：把当前文档标签转换成原始表达式列表
    // - rawToVisual：把输入文本中的表达式提取出来，再逐个插入可视化标签
    //
    // 它还不是“原位全文替换”的最终版，但已经把协议、正则解析和错误结构固定下来。
    var agent = window.DataAgent = window.DataAgent || {};
    var patterns = agent.patterns;
    var validator = agent.validator;
    var contentControl = agent.contentControl;

    // 导出原始模板语法时，不直接操作正文内容，
    // 而是先读取所有标签元数据，再由 patterns.buildRawExpression 统一生成表达式。
    // 这样有两个好处：
    // 1. 目前不依赖更复杂的文档原位替换 API
    // 2. 生成规则只集中在 patterns.js，一处维护
    function visualToRaw(callback) {
        contentControl.getAllTags(function (error, tags) {
            if (error) {
                callback(error);
                return;
            }

            var normalized = (tags || []).map(function (tag) {
                var rawExpression = patterns.buildRawExpression(tag);
                return Object.assign({}, tag, {
                    rawExpression: rawExpression
                });
            });

            // 返回两份数据：
            // - content: 纯文本表达式清单，便于保存/查看
            // - tags   : 带 rawExpression 的结构化结果，便于调试或后续扩展
            callback(null, {
                content: normalized.map(function (tag) {
                    return tag.rawExpression;
                }).join("\n"),
                tags: normalized
            });
        });
    }

    // rawToVisual 当前按“顺序提取表达式 -> 顺序插入标签”实现。
    // 它的用途主要是验证：
    // - 正则解析是否正确
    // - indicatorMap 是否能补全名称/类型
    // - 插件是否能根据原始表达式重新生成标签
    function rawToVisual(payload, callback) {
        var data = payload || {};
        var content = String(data.content || "");
        var indicatorMap = data.indicatorMap || {};
        var expressions = patterns.extractExpressions(content);

        if (expressions.length === 0) {
            callback(validator.buildError("convertToVisual", "未检测到可转换的模板表达式"));
            return;
        }

        var created = [];

        // 顺序插入而不是并发插入，是为了尽量降低文档命令互相抢占光标/选区的风险。
        function insertNext(index) {
            if (index >= expressions.length) {
                callback(null, { inserted: created });
                return;
            }

            var expression = expressions[index];
            var meta = patterns.parseExpression(expression, indicatorMap);
            if (!meta) {
                callback(validator.buildError("convertToVisual", "存在无法识别的模板表达式", expression));
                return;
            }

            meta = validator.normalizeMetadata(meta);
            meta.rawExpression = expression;

            contentControl.insert(meta, function (insertError, inserted) {
                if (insertError) {
                    callback(insertError);
                    return;
                }

                created.push(inserted);
                insertNext(index + 1);
            });
        }

        insertNext(0);
    }

    agent.converter = {
        visualToRaw: visualToRaw,
        rawToVisual: rawToVisual
    };
})(window);
