(function (window) {
    // contentControl.js 专门负责文档中的标签控件操作。
    // 它是“OnlyOffice 文档 API 适配层”，上层只看 insert / update / remove / getAllTags 这些业务动作，
    // 不直接接触 InsertAndReplaceContentControls、GetCurrentContentControlPr 等编辑器细节。
    var agent = window.DataAgent = window.DataAgent || {};
    var validator = agent.validator;

    // 样式映射只决定“文档里标签如何显示”，不参与业务协议。
    // 协议只依赖 Tag 内的元数据；颜色和外观只是为了让编辑态更容易区分类型。
    var STYLE_MAP = {
        normal: {
            textColor: [22, 119, 255],
            fillColor: [230, 244, 255],
            borderColor: [145, 213, 255]
        },
        chart: {
            textColor: [82, 196, 26],
            fillColor: [246, 255, 237],
            borderColor: [183, 235, 143]
        },
        ai_generate: {
            textColor: [114, 46, 209],
            fillColor: [249, 240, 255],
            borderColor: [211, 173, 247]
        },
        condition: {
            textColor: [250, 140, 22],
            fillColor: [255, 247, 230],
            borderColor: [255, 213, 145]
        },
        date: {
            textColor: [19, 194, 194],
            fillColor: [230, 255, 251],
            borderColor: [135, 232, 222]
        }
    };

    var trackedDropState = {
        lastPoint: null,
        hasTrackedPosition: false
    };

    // 对未知类型兜底为 normal，避免因为样式缺失导致插入失败。
    function getStyle(type) {
        return STYLE_MAP[type] || STYLE_MAP.normal;
    }

    // OnlyOffice executeMethod 期望很多颜色字段都是 RGBA 对象，而不是 CSS 字符串。
    function toRgba(color, alpha) {
        return {
            R: color[0],
            G: color[1],
            B: color[2],
            A: alpha == null ? 255 : alpha
        };
    }

    // Script 字符串会在编辑器内部执行，因此所有文本都需要先做 JS 字面量转义。
    function escapeScriptString(value) {
        return JSON.stringify(String(value == null ? "" : value));
    }

    // 编辑态的可见文字尽量保持简短，只展示业务名称。
    // 类型差异由颜色承担，不在文档中再拼 “[图表]”“[AI]” 这类前缀。
    function buildDisplayText(meta) {
        return meta.name || meta.code || "未命名指标";
    }

    // buildProps 负责生成 OnlyOffice Content Control 的属性对象。
    // 这里的关键点是 Tag：
    // - Tag 才是宿主和插件共享的业务数据源
    // - 颜色、边框、Alias 都只是可视化和调试辅助
    function buildProps(meta, internalId) {
        var style = getStyle(meta.type);
        var props = {
            Tag: validator.encodeTag(meta),
            Lock: 0,
            Appearance: 1,
            Alias: buildDisplayText(meta),
            Color: toRgba(style.textColor, 255),
            Border: {
                Color: toRgba(style.borderColor, 255)
            },
            Shd: {
                Color: toRgba(style.fillColor, 255)
            }
        };

        if (internalId) {
            props.InternalId = internalId;
        }

        return props;
    }

    // buildInsertScript 生成的是“在 OnlyOffice 文档引擎内部运行的脚本字符串”，
    // 不是浏览器上下文里的普通函数。
    //
    // 这里选择 InlineLvlSdt 的原因：
    // - 它最接近正文中的“行内标签”
    // - 可以被整体选中、整体删除、整体附带 Tag
    // - 比块级段落控件更符合模板占位符的交互
    function buildInsertScript(meta) {
        var style = getStyle(meta.type);
        return [
            "var meta = " + escapeScriptString(JSON.stringify(meta)) + ";",
            "meta = JSON.parse(meta);",
            "var doc = Api.GetDocument();",
            "var paragraph = Api.CreateParagraph();",
            "var inlineLvlSdt = Api.CreateInlineLvlSdt();",
            "var textPr = Api.CreateTextPr();",
            "var run = Api.CreateRun();",
            // Tag 是标签唯一的业务元数据入口，后续点击、更新、导出都靠它反查。
            "if (inlineLvlSdt.SetTag) inlineLvlSdt.SetTag(" + escapeScriptString(validator.encodeTag(meta)) + ");",
            // hidden 可以隐藏编辑器默认的原生控件边框/句柄，避免干扰我们自定义的视觉样式。
            "if (inlineLvlSdt.SetAppearance) inlineLvlSdt.SetAppearance('hidden');",
            "if (inlineLvlSdt.SetBorderColor) inlineLvlSdt.SetBorderColor(" + style.borderColor[0] + "," + style.borderColor[1] + "," + style.borderColor[2] + ",255);",
            "if (inlineLvlSdt.SetBackgroundColor) inlineLvlSdt.SetBackgroundColor(" + style.fillColor[0] + "," + style.fillColor[1] + "," + style.fillColor[2] + ",255);",
            "if (textPr.SetBold) textPr.SetBold(true);",
            "if (textPr.SetColor) textPr.SetColor(" + style.textColor[0] + "," + style.textColor[1] + "," + style.textColor[2] + ");",
            "if (inlineLvlSdt.SetTextPr) inlineLvlSdt.SetTextPr(textPr);",
            "run.AddText(" + escapeScriptString(buildDisplayText(meta)) + ");",
            "if (run.SetBold) run.SetBold(true);",
            "if (run.SetColor) run.SetColor(" + style.textColor[0] + "," + style.textColor[1] + "," + style.textColor[2] + ");",
            // 优先挂 Run，保留更完整的文本样式控制；不支持时退回 AddText。
            "if (inlineLvlSdt.AddElement) { inlineLvlSdt.AddElement(run, 0); } else { inlineLvlSdt.AddText(" + escapeScriptString(buildDisplayText(meta)) + "); }",
            // contentLocked 表示标签内部不可逐字编辑，但整个控件仍可整体删除。
            "if (inlineLvlSdt.SetLock) inlineLvlSdt.SetLock('contentLocked');",
            // 为了兼容不同版本的 InsertContent 行为，这里仍然使用 paragraph 作为容器。
            "if (paragraph.AddInlineLvlSdt) { paragraph.AddInlineLvlSdt(inlineLvlSdt); } else { paragraph.AddElement(inlineLvlSdt); }",
            "doc.InsertContent([paragraph], true);"
        ].join(" ");
    }

    // 很多动作都依赖 Asc.plugin 存在，这里统一做前置守卫，避免每个接口自己重复判空。
    function withPlugin(callback) {
        if (!window.Asc || !window.Asc.plugin) {
            callback(validator.buildError("plugin", "OnlyOffice 插件环境不可用"));
            return false;
        }
        return true;
    }

    // 插入动作是插件最核心的能力：
    // - 宿主传入精简元数据
    // - 插件补齐 uid / 默认字段
    // - 最终在光标处插入带 Tag 的可视化标签
    //
    // 优先使用 callCommand，是因为它对“当前光标处插入”的控制更自然；
    // 如果当前运行环境不支持，再退回 executeMethod。
    function insert(data, callback) {
        if (!withPlugin(callback)) {
            return;
        }

        var meta = validator.normalizeMetadata(data);
        var props = buildProps(meta);
        var script = buildInsertScript(meta);

        if (typeof window.Asc.plugin.callCommand === "function") {
            // callCommand 运行在编辑器内部沙箱，不能直接捕获浏览器作用域变量。
            // 因此这里借助 Asc.scope 把脚本字符串显式传进去。
            window.Asc.scope = window.Asc.scope || {};
            window.Asc.scope.insertScript = script;
            window.Asc.plugin.callCommand(function () {
                eval(Asc.scope.insertScript);
            }, false, true, function () {
                callback(null, meta);
            });
            return;
        }

        // executeMethod 路径兼容性更好，但对“真正行内插入”的控制通常比 callCommand 弱一些。
        window.Asc.plugin.executeMethod("InsertAndReplaceContentControls", [[{
            Props: props,
            Script: script
        }]], function () {
            callback(null, meta);
        });
    }

    // 位置优先插入
    function insertAtPoint(payload, callback) {
        if (!withPlugin(callback)) {
            return;
        }

        var indicator = payload && payload.indicator ? payload.indicator : null;
        var dropPoint = payload && payload.dropPoint ? payload.dropPoint : null;

        if (!indicator) {
            callback(validator.buildError("insertIndicatorAtPoint", "缺少指标数据"));
            return;
        }

        tryMoveToDropPoint(dropPoint, function () {
            insert(indicator, callback);
        });
    }

    /**
     * 持续同步宿主发来的鼠标位置，并通知编辑器更新原生的跟随光标。
     * @param {Object} dropPoint 包含 clientX, clientY 等坐标信息的对象
     * @param {Function} callback 回调函数
     */
    function updateTrackedDropPosition(dropPoint, callback) {
        if (!withPlugin(callback)) {
            return;
        }

        trackedDropState.lastPoint = dropPoint || null;

        tryMoveToDropPoint(dropPoint, function (moved) {
            trackedDropState.hasTrackedPosition = !!moved;
            callback(null);
        });
    }

    /**
     * 使用 ONLYOFFICE 官方原生外部拖拽事件 (OnDropEvent: onbeforedrop)
     * 通知编辑器底层排版引擎处理坐标，它会自动计算页边距、滚动条并显示一根闪烁的竖线光标。
     */
    function tryMoveToDropPoint(dropPoint, callback) {
        if (!dropPoint || typeof dropPoint.clientX !== "number" || typeof dropPoint.clientY !== "number") {
            callback(false);
            return;
        }

        // 计算相对于 ONLYOFFICE 编辑器容器 (iframe) 左上角的相对坐标
        var x = dropPoint.clientX - dropPoint.editorLeft;
        var y = dropPoint.clientY - dropPoint.editorTop;

        // 发送 onbeforedrop 模拟拖动中的状态，触发内部光标随动
        window.Asc.plugin.executeMethod("OnDropEvent", [{
            type: "onbeforedrop",
            x: x,
            y: y
        }], function () {
            callback(true);
        });
    }

    /**
     * 在用户松开鼠标时调用：锁定最终光标位置，并执行实际的指标插入动作。
     */
    function insertAtTrackedPoint(payload, callback) {
        if (!withPlugin(callback)) {
            return;
        }

        var indicator = payload && payload.indicator ? payload.indicator : null;
        if (!indicator) {
            callback(validator.buildError("insertIndicatorAtTrackedPoint", "缺少指标数据"));
            return;
        }

        if (!trackedDropState.lastPoint) {
            // 如果没有追踪到有效坐标，降级到在当前默认光标处插入
            insert(indicator, callback);
            return;
        }

        var dropPoint = trackedDropState.lastPoint;
        var x = dropPoint.clientX - dropPoint.editorLeft;
        var y = dropPoint.clientY - dropPoint.editorTop;

        // 1. 发送 ondrop 事件，通知编辑器拖拽结束，锁定刚刚跟随的光标落点
        window.Asc.plugin.executeMethod("OnDropEvent", [{
            type: "ondrop",
            x: x,
            y: y
        }], function () {
            // 2. 然后在已确立的光标位置处，执行实际的内容控件（ContentControl）插入
            insert(indicator, function (error, meta) {
                if (!error) {
                    resetTrackedDropState();
                }
                callback(error, meta);
            });
        });
    }

    // 获取当前点击位置是否命中了我们的标签。
    // 如果命中，则把 Tag 解析成宿主可直接使用的结构化元数据。
    function getCurrentTag(callback) {
        if (!withPlugin(callback)) {
            return;
        }

        window.Asc.plugin.executeMethod("GetCurrentContentControlPr", [], function (props) {
            if (!props || !props.Tag || !validator.isAgentTag(props.Tag)) {
                callback(null, null);
                return;
            }

            var meta = validator.parseTag(props.Tag);
            if (!meta) {
                callback(validator.buildError("getCurrentTag", "Tag 解析失败", props.Tag));
                return;
            }

            meta.internalId = props.InternalId || "";
            callback(null, meta);
        });
    }

    // 遍历文档中全部内容控件，并仅保留属于 data-agent 的标签。
    // 这用于：
    // - 调试查看当前文档有哪些标签
    // - 后续 convertToRaw 导出全部模板表达式
    function getAllTags(callback) {
        if (!withPlugin(callback)) {
            return;
        }

        window.Asc.plugin.executeMethod("GetAllContentControls", [], function (controls) {
            var list = Array.isArray(controls) ? controls : [];
            var tags = list.map(function (item) {
                var meta = validator.parseTag(item.Tag);
                if (!meta) {
                    return null;
                }
                meta.internalId = item.InternalId || "";
                return meta;
            }).filter(Boolean);

            callback(null, tags);
        });
    }

    // 更新操作只改元数据，不改正文显示文本。
    // 这样可以避免用户保存参数后标签闪烁、重绘，或者破坏当前选区。
    function updateTag(target, callback) {
        if (!withPlugin(callback)) {
            return;
        }

        var meta = validator.normalizeMetadata(target);
        if (!target || !target.internalId) {
            callback(validator.buildError("updateParams", "缺少 internalId，无法更新标签"));
            return;
        }

        window.Asc.plugin.executeMethod("InsertAndReplaceContentControls", [[{
            Props: buildProps(meta, target.internalId)
        }]], function () {
            meta.internalId = target.internalId;
            callback(null, meta);
        });
    }

    // 这里要特别注意 OnlyOffice API 的语义：
    // - RemoveContentControl 只会移除“控件壳”，内部文字会被保留下来
    // - 我们的业务要求是“整块标签连文字一起删除”
    //
    // 因此删除流程必须是：
    // 1. 先 SelectContentControl 选中整块标签
    // 2. 再 RemoveSelectedContent 删除整个选区
    function remove(target, callback) {
        if (!withPlugin(callback)) {
            return;
        }

        var internalId = target && target.internalId;
        if (!internalId) {
            callback(validator.buildError("removeIndicator", "缺少 internalId，无法删除标签"));
            return;
        }

        window.Asc.plugin.executeMethod("SelectContentControl", [internalId], function () {
            window.Asc.plugin.executeMethod("RemoveSelectedContent", [], function () {
                callback(null, { internalId: internalId, uid: target.uid || "" });
            });
        });
    }

    agent.contentControl = {
        STYLE_MAP: STYLE_MAP,
        insert: insert,
        insertAtPoint: insertAtPoint,
        updateTrackedDropPosition: updateTrackedDropPosition,
        insertAtTrackedPoint: insertAtTrackedPoint,
        getCurrentTag: getCurrentTag,
        getAllTags: getAllTags,
        updateTag: updateTag,
        remove: remove,
        buildDisplayText: buildDisplayText
    };
})(window);
