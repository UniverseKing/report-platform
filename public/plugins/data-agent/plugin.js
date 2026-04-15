(function (window, undefined) {
    console.log("🕵️ [DataAgent] 脚本已加载，开始自检...");

    // 不同指标类型在文档中的视觉映射。
    // 这里定义的是“文档内标签”的表现，不是 React 侧卡片的样式。
    //
    // 约定：
    // 1. label      : 标签前缀文本，例如 [图表] / [AI]
    // 2. textColor  : 标签文字颜色
    // 3. fillColor  : 标签背景色
    // 4. borderColor: 内容控件边框色（Appearance=boundingBox 时更明显，Appearance=hidden 时基本不展示）
    //
    // 为什么要集中维护：
    // - 首次插入标签时要用
    // - 回写标签配置时要用
    // - 如果后续要做 convertToVisual / convertToRaw，也会复用这份映射
    var INDICATOR_STYLE_MAP = {
        normal: {
            label: "指标",
            textColor: [22, 119, 255],
            fillColor: [230, 244, 255],
            borderColor: [145, 213, 255]
        },
        chart: {
            label: "图表",
            textColor: [82, 196, 26],
            fillColor: [246, 255, 237],
            borderColor: [183, 235, 143]
        },
        ai_generate: {
            label: "AI",
            textColor: [114, 46, 209],
            fillColor: [249, 240, 255],
            borderColor: [211, 173, 247]
        }
    };

    function escapeScriptString(value) {
        return JSON.stringify(String(value == null ? "" : value));
    }

    // 统一获取某类指标的显示风格。
    // 如果后端传来未知 type，兜底为 normal，避免插入逻辑因样式缺失而报错。
    function getIndicatorStyle(type) {
        return INDICATOR_STYLE_MAP[type] || INDICATOR_STYLE_MAP.normal;
    }

    // 将前端传来的指标基础信息整理成插件内部使用的“插入载荷”。
    //
    // 这里的 payload 同时服务于两条插入路径：
    // 1. callCommand 直插行内内容控件（首选）
    // 2. InsertAndReplaceContentControls 兜底插入（后备）
    //
    // 统一成一个结构后，能避免两条链路在文本拼接、Tag 命名、颜色映射上出现漂移。
    function buildIndicatorPayload(data) {
        var style = getIndicatorStyle(data.type);
        return {
            tag: "tag_" + data.code,
            name: data.name || data.code || "",
            // 文档中只展示原始指标名称，不额外拼接“指标/图表/AI”等前缀。
            // 类型差异继续通过颜色表现，避免标签文本过长、视觉噪音过高。
            text: data.name || data.code || "",
            textColor: style.textColor,
            fillColor: style.fillColor,
            borderColor: style.borderColor
        };
    }

    function buildInsertConfirmedPayload(data, baseTag) {
        return {
            code: data.code,
            tag: baseTag
        };
    }

    // 统一向宿主 React 发送消息。
    // 插件跑在 OnlyOffice iframe 内，React 宿主跑在顶层窗口，因此这里固定使用 window.top。
    function notifyTop(type, data) {
        window.top.postMessage({ type: type, data: data }, "*");
    }

    function notifyInsertConfirmed(data, baseTag) {
        notifyTop("INSERT_CONFIRMED", buildInsertConfirmedPayload(data, baseTag));
    }

    function parseTagValue(tag) {
        var sepIdx = tag.indexOf("|");
        var baseTag = sepIdx >= 0 ? tag.substring(0, sepIdx) : tag;
        var parsed = {
            baseTag: baseTag,
            code: baseTag.replace(/^tag_/, ""),
            config: null
        };

        if (sepIdx >= 0) {
            try {
                parsed.config = JSON.parse(tag.substring(sepIdx + 1));
            } catch (e) {
                console.warn("[DataAgent] Tag 中的 config 解析失败:", e);
            }
        }

        return parsed;
    }

    // 兜底插入脚本：
    // 当 callCommand 不可用时，退回 InsertAndReplaceContentControls。
    // 该路径的稳定性高，但在某些版本上更容易退化成块级展示，因此仅作为后备方案。
    //
    // 注意这里返回的不是“浏览器里的 JS 函数”，而是一段字符串脚本。
    // 这段脚本会被 OnlyOffice 文档引擎在它自己的文档 API 上下文中执行。
    //
    // 为什么要写成字符串：
    // - executeMethod("InsertAndReplaceContentControls") 的 Script 字段就是字符串
    // - 该字符串中的 Api.* 是 OnlyOffice 提供的文档对象模型，不是浏览器环境
    //
    // 这条路径的目标不是“最优的行内体验”，而是“当 callCommand 不可用时还能尽量插进去”。
    function buildInsertIndicatorScript(data) {
        var payload = buildIndicatorPayload(data);
        var styleJson = JSON.stringify({
            textColor: payload.textColor,
            fillColor: payload.fillColor,
            borderColor: payload.borderColor
        });

        return [
            "// style 保存当前标签的颜色方案，避免在脚本中重复硬编码多个 RGB 常量。",
            "var style = " + styleJson + ";",
            "// doc 是当前文档对象，后续所有插入动作都通过它完成。",
            "var doc = Api.GetDocument();",
            "// 创建一个行内级内容控件（inline level content control）。",
            "// 它是“标签整体”的宿主，Tag、锁、背景色等都挂在这个对象上。",
            "var inlineLvlSdt = Api.CreateInlineLvlSdt();",
            "// textPr 是控件内文本的字符样式定义。",
            "// 这里只设置粗体和颜色，不强制字号，让标签继承所在段落的字号。",
            "var textPr = Api.CreateTextPr();",
            "// Tag 是业务系统识别标签的核心元数据，格式统一为 tag_{code}[|json-config]。",
            "if (inlineLvlSdt.SetTag) inlineLvlSdt.SetTag(" + escapeScriptString(payload.tag) + ");",
            "// hidden 模式可以隐藏 OnlyOffice 自带的灰色句柄和原生边框 UI。",
            "if (inlineLvlSdt.SetAppearance) inlineLvlSdt.SetAppearance('hidden');",
            "// 背景色和边框色主要用于在支持这些属性的版本里增强标签识别度。",
            "if (inlineLvlSdt.SetBorderColor) inlineLvlSdt.SetBorderColor(style.borderColor[0], style.borderColor[1], style.borderColor[2], 255);",
            "if (inlineLvlSdt.SetBackgroundColor) inlineLvlSdt.SetBackgroundColor(style.fillColor[0], style.fillColor[1], style.fillColor[2], 255);",
            "// 文本样式：只保留必要的视觉特征，避免把正文的字号、字体族全部覆盖掉。",
            "if (textPr.SetBold) textPr.SetBold(true);",
            "if (textPr.SetColor) textPr.SetColor(style.textColor[0], style.textColor[1], style.textColor[2]);",
            "if (inlineLvlSdt.SetTextPr) inlineLvlSdt.SetTextPr(textPr);",
            "// AddText 是最保守的写法：直接把标签文字塞进内容控件。",
            "// 这样即使某些版本对 AddElement(run) 的兼容性不好，也能至少保证文字能显示。",
            "inlineLvlSdt.AddText(" + escapeScriptString(payload.text) + ");",
            "// contentLocked = 内容不可编辑，但整个控件仍可整体删除。",
            "// 这正符合“标签内部不能逐字修改，但删除时删除整个标签”的交互要求。",
            "if (inlineLvlSdt.SetLock) inlineLvlSdt.SetLock('contentLocked');",
            "// true 表示按“行内内容”尝试插入，而不是新起一个块级段落。",
            "doc.InsertContent([inlineLvlSdt], true);"
        ].join(" ");
    }

    // 首选插入路径：
    // 使用 callCommand 在当前文档上下文中直接创建行内内容控件，能更稳定地跟随当前光标位置。
    //
    // 之所以要优先走这条路径，是因为：
    // - 直接操作当前文档上下文时，更容易保住“按当前光标位置行内插入”
    // - executeMethod + InsertAndReplaceContentControls 在部分版本上容易退化成块级
    //
    // done 回调只表示“插件侧命令已经执行完成”，不代表用户一定看到了视觉变化。
    // 视觉结果最终仍以 OnlyOffice 版本的兼容性为准。
    function insertInlineIndicator(data, done) {
        if (!window.Asc || !window.Asc.plugin || typeof window.Asc.plugin.callCommand !== "function") {
            return false;
        }

        // callCommand 运行在 OnlyOffice 自己的命令沙箱里，无法直接闭包捕获外层 JS 变量。
        // 因此需要借助 Asc.scope 把数据显式传进去。
        window.Asc.scope = window.Asc.scope || {};
        window.Asc.scope.indicatorData = buildIndicatorPayload(data);

        window.Asc.plugin.callCommand(function () {
            // 这里开始的代码运行在 OnlyOffice 文档命令环境里。
            // 变量 payload 并不是浏览器上下文里的对象，而是从 Asc.scope 中取回来的共享数据。
            var payload = Asc.scope.indicatorData;
            // 当前文档对象。
            var doc = Api.GetDocument();
            // 创建一个临时段落容器。
            // 为什么还要 paragraph：
            // - doc.InsertContent(arr, true) 在行内插入模式下，对 paragraph 容器的兼容性最好
            // - 直接插 inlineLvlSdt 在某些版本上会出现文字丢失或渲染异常
            var paragraph = Api.CreateParagraph();
            // 行内内容控件本体，最终用户看到的是它包裹的整块标签。
            var inlineLvlSdt = Api.CreateInlineLvlSdt();
            // 内容控件内部文字样式定义。
            var textPr = Api.CreateTextPr();
            // 单独创建一个 run，用来承载标签文字。
            // 这样比纯 AddText 更灵活，也更接近 Word/OnlyOffice 的文本模型。
            var run = Api.CreateRun();

            // 业务元数据：Tag 是右侧参数面板回显和后续配置回写的根。
            if (inlineLvlSdt.SetTag) inlineLvlSdt.SetTag(payload.tag);
            // hidden 表示不展示 OnlyOffice 原生句柄/边框，只保留我们自定义的视觉效果。
            if (inlineLvlSdt.SetAppearance) inlineLvlSdt.SetAppearance("hidden");
            if (inlineLvlSdt.SetBorderColor) inlineLvlSdt.SetBorderColor(payload.borderColor[0], payload.borderColor[1], payload.borderColor[2], 255);
            if (inlineLvlSdt.SetBackgroundColor) inlineLvlSdt.SetBackgroundColor(payload.fillColor[0], payload.fillColor[1], payload.fillColor[2], 255);

            // 控件级文本样式。
            if (textPr.SetBold) textPr.SetBold(true);
            if (textPr.SetColor) textPr.SetColor(payload.textColor[0], payload.textColor[1], payload.textColor[2]);
            if (inlineLvlSdt.SetTextPr) inlineLvlSdt.SetTextPr(textPr);

            // run 承载实际可见文字。
            run.AddText(payload.text);
            if (run.SetBold) run.SetBold(true);
            if (run.SetColor) run.SetColor(payload.textColor[0], payload.textColor[1], payload.textColor[2]);

            // 优先走 AddElement(run) 把 run 挂进内容控件。
            // 如果当前版本不支持 AddElement，则退回 AddText，至少保证文字能展示。
            if (inlineLvlSdt.AddElement) {
                inlineLvlSdt.AddElement(run, 0);
            } else {
                inlineLvlSdt.AddText(payload.text);
            }

            // 最后再锁内容，避免“先锁住导致文字写不进去”的问题。
            if (inlineLvlSdt.SetLock) inlineLvlSdt.SetLock("contentLocked");
            // 把内容控件塞进段落容器。
            if (paragraph.AddInlineLvlSdt) {
                paragraph.AddInlineLvlSdt(inlineLvlSdt);
            } else {
                paragraph.AddElement(inlineLvlSdt);
            }
            // true = 尽量按当前光标位置做行内插入，而不是整段另起一行。
            doc.InsertContent([paragraph], true);
        }, false, true, function () {
            done();
        });

        return true;
    }

    function toRgba(color, alpha) {
        return {
            R: color[0],
            G: color[1],
            B: color[2],
            A: alpha == null ? 255 : alpha
        };
    }

    function buildContentControlProps(baseProps, type, name) {
        var style = getIndicatorStyle(type);
        return Object.assign({}, baseProps, {
            // Alias 主要用于调试和编辑器内部识别，不参与业务协议。
            Alias: name || "",
            // 这里只是兜底属性，真正展示时更依赖文档脚本中创建的内容控件本体。
            Appearance: 1,
            Color: toRgba(style.textColor, 255),
            Border: {
                Color: toRgba(style.borderColor, 255)
            },
            Shd: {
                Color: toRgba(style.fillColor, 255)
            }
        });
    }

    function startPlugin() {
        if (!window.Asc || !window.Asc.plugin) {
            setTimeout(startPlugin, 100);
            return;
        }

        console.log("💎 [DataAgent] 发现核心对象 Asc.plugin，开始挂载 init...");

        window.Asc.plugin.init = function () {
            console.log("✅ [DataAgent] 插件内核握手成功！");

            // 插件启动后立即向宿主注册。
            // React 侧就是靠这条消息拿到 iframe window 引用，从而建立 postMessage 通道。
            notifyTop("AGENT_REGISTER");

            // 开发者版授权可用时，React 可能走官方 Connector API 下发消息。
            // 这里与原生 postMessage 共存，二者最终都汇总到 handleAction。
            this.onExternalMessage = function (msg) {
                console.log("📥 [DataAgent] 官方通道收到:", msg);
                handleAction(msg);
            };

            // 点击文档中的内容控件时，先把控件整体选中，再把控件元数据回传给 React。
            // 这样右侧参数面板能联动，同时可以避免出现“光标还停在标签内部可继续输入”的误导感。
            function onClickHandler() {
                window.Asc.plugin.executeMethod("GetCurrentContentControlPr", [], function (props) {
                    if (!props || !props.Tag) {
                        // 当前点击位置不在我们的标签控件内，通知 React 清空右侧面板。
                        notifyTop("TAG_DESELECTED");
                        return;
                    }

                    // Tag 里同时保存“指标 code”和“右侧面板的序列化配置”。
                    // 这里做一次反序列化，React 收到后就能直接回显参数表单。
                    var parsedTag = parseTagValue(props.Tag);

                    console.log("🖱️ [DataAgent] 点击标签 →", {
                        tag: parsedTag.baseTag,
                        code: parsedTag.code,
                        config: parsedTag.config,
                        internalId: props.InternalId
                    });

                    if (props.InternalId) {
                        // 让编辑器尽量把当前内容控件作为整体选中，
                        // 减轻“光标停在标签内部，好像还能继续输入”的误导感。
                        window.Asc.plugin.executeMethod("SelectContentControl", [props.InternalId]);
                    }

                    notifyTop("TAG_SELECTED", {
                            tag: parsedTag.baseTag,
                            code: parsedTag.code,
                            internalId: props.InternalId,
                            config: parsedTag.config
                    });
                });
            }

            if (typeof window.Asc.plugin.attachEditorEvent === 'function') {
                console.log("[DataAgent] 使用 attachEditorEvent 绑定 onClick");
                window.Asc.plugin.attachEditorEvent("onClick", onClickHandler);
            } else {
                console.log("[DataAgent] 降级使用 event_onClick");
                window.Asc.plugin.event_onClick = onClickHandler;
            }
        };

        window.addEventListener("message", function (e) {
            var msg = e.data || {};
            if (msg.type && msg.requestId) {
                console.log("📥 [DataAgent] postMessage 收到:", msg.type, msg.data);
                handleAction(msg);
            }
        });

        function handleAction(msg) {
            switch (msg.type) {
                case 'insertIndicator':
                    insertAction(msg.data);
                    break;
                case 'updateControl':
                    updateControlAction(msg.data);
                    break;
                default:
                    console.warn("⚠️ [DataAgent] 未知指令:", msg.type);
            }
        }
    }

    function insertAction(data) {
        var baseTag = "tag_" + data.code;
        var insertScript = buildInsertIndicatorScript(data);
        var props = buildContentControlProps({ "Tag": baseTag, "Lock": 0, "Appearance": 0 }, data.type, data.name);

        console.log("⏳ [DataAgent] 插入标签:", baseTag);

        // 优先走 callCommand：
        // 它对“按当前光标位置插入行内标签”的控制力更强。
        if (insertInlineIndicator(data, function () {
            console.log("📝 [DataAgent] 行内标签插入完成:", baseTag);
            notifyInsertConfirmed(data, baseTag);
        })) {
            return;
        }

        // 如果当前环境不支持 callCommand，则退回稳定但能力较弱的 executeMethod 方案。
        window.Asc.plugin.executeMethod("InsertAndReplaceContentControls", [[{
            "Props": props,
            "Script": insertScript
        }]], function () {
            console.log("📝 [DataAgent] 插入完成:", baseTag);
            notifyInsertConfirmed(data, baseTag);
        });
    }

    // 更新标签配置时只改内容控件属性，不重写正文内容。
    // 这里继续沿用 InsertAndReplaceContentControls，是因为该 API 能按 InternalId 精准定位现有控件。
    function updateControlAction(data) {
        if (!data.internalId) {
            console.warn("⚠️ [DataAgent] updateControl 缺少 internalId");
            return;
        }

        // Tag 协议：
        // - tag_JK4816
        // - tag_JK4816|{"timeDimension":"year","decimal":2}
        //
        // 左边永远是稳定的业务标识，右边是可选的序列化配置。
        var newTag = "tag_" + data.code;
        if (data.config && Object.keys(data.config).length > 0) {
            newTag += "|" + JSON.stringify(data.config);
        }

        console.log("🔄 [DataAgent] 更新控件 Tag →", newTag, " | internalId:", data.internalId);
        var props = buildContentControlProps({
            "InternalId": data.internalId,
            "Tag": newTag,
            "Lock": 0
        }, data.type, data.name);

        // 通过 InternalId 定位已存在的控件并替换其属性（包括 Tag）
        // Script 留空字符串：仅更新属性，不重写内容
        window.Asc.plugin.executeMethod("InsertAndReplaceContentControls", [[{
            "Props": props
        }]], function () {
            console.log("✅ [DataAgent] 控件 Tag 更新完成");
            notifyTop("UPDATE_CONFIRMED", {
                internalId: data.internalId,
                tag: newTag,
                code: data.code,
                config: data.config
            });
        });
    }

    startPlugin();
})(window, undefined);
