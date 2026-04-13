(function (window, undefined) {
    console.log("🕵️ [DataAgent] 脚本已加载，开始自检...");

    function startPlugin() {
        if (!window.Asc || !window.Asc.plugin) {
            setTimeout(startPlugin, 100);
            return;
        }

        console.log("💎 [DataAgent] 发现核心对象 Asc.plugin，开始挂载 init...");

        window.Asc.plugin.init = function () {
            console.log("✅ [DataAgent] 插件内核握手成功！");

            // 向 React 宿主注册
            window.top.postMessage({ type: 'AGENT_REGISTER' }, "*");

            // ─── 官方 Connector 下行通道（开发者版可用）────────────────────────
            this.onExternalMessage = function (msg) {
                console.log("📥 [DataAgent] 官方通道收到:", msg);
                handleAction(msg);
            };

            // ─── 用户点击文档 → 上行通知 React（B → A）────────────────────────
            function onClickHandler() {
                window.Asc.plugin.executeMethod("GetCurrentContentControlPr", [], function (props) {
                    if (!props || !props.Tag) {
                        // 不在 ContentControl 内，清空右侧面板
                        window.top.postMessage({ type: 'TAG_DESELECTED' }, "*");
                        return;
                    }

                    // Tag 格式：
                    //   初次插入:  "tag_JK4816"
                    //   更新后:    "tag_JK4816|{\"timeDimension\":\"year\",...}"
                    var tag = props.Tag;
                    var sepIdx = tag.indexOf("|");
                    var baseTag = sepIdx >= 0 ? tag.substring(0, sepIdx) : tag;
                    var code = baseTag.replace(/^tag_/, "");
                    var config = null;

                    if (sepIdx >= 0) {
                        try {
                            config = JSON.parse(tag.substring(sepIdx + 1));
                        } catch (e) {
                            console.warn("[DataAgent] Tag 中的 config 解析失败:", e);
                        }
                    }

                    console.log("🖱️ [DataAgent] 点击标签 →", { tag: baseTag, code: code, config: config, internalId: props.InternalId });

                    window.top.postMessage({
                        type: 'TAG_SELECTED',
                        data: {
                            tag: baseTag,
                            code: code,
                            internalId: props.InternalId,
                            config: config   // 携带已保存的参数，供表单回显
                        }
                    }, "*");
                });
            }

            // 双保险：新 API (8.2+) → 降级 event_onClick
            if (typeof window.Asc.plugin.attachEditorEvent === 'function') {
                console.log("[DataAgent] 使用 attachEditorEvent 绑定 onClick");
                window.Asc.plugin.attachEditorEvent("onClick", onClickHandler);
            } else {
                console.log("[DataAgent] 降级使用 event_onClick");
                window.Asc.plugin.event_onClick = onClickHandler;
            }
        };

        // ─── 原生 postMessage 下行通道（社区版免费）────────────────────────────
        window.addEventListener("message", function (e) {
            var msg = e.data || {};
            if (msg.type && msg.requestId) {
                console.log("📥 [DataAgent] postMessage 收到:", msg.type, msg.data);
                handleAction(msg);
            }
        });

        // ─── 指令路由 ────────────────────────────────────────────────────────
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

    // ─── 插入指标标签（A → B）────────────────────────────────────────────────
    function insertAction(data) {
        var baseTag = "tag_" + data.code;
        var textVal = " [" + data.name + "] ";

        console.log("⏳ [DataAgent] 插入标签:", baseTag);

        window.Asc.plugin.executeMethod("InsertAndReplaceContentControls", [[{
            "Props": { "Tag": baseTag, "Lock": 0 },
            "Script": [
                "var p = Api.CreateParagraph();",
                "p.AddText('" + textVal + "');",
                "Api.GetDocument().InsertContent([p]);"
            ].join(" ")
        }]], function () {
            console.log("📝 [DataAgent] 插入完成:", baseTag);
            // 插入成功后告知 React，以便处理后续状态
            window.top.postMessage({
                type: 'INSERT_CONFIRMED',
                data: { code: data.code, tag: baseTag }
            }, "*");
        });
    }

    // ─── 更新控件配置（A → B）────────────────────────────────────────────────
    // 将用户在右侧面板填写的参数序列化后追加到 ContentControl 的 Tag 属性中
    // 【关键】: 必须用 InsertAndReplaceContentControls + InternalId 才能同时更新
    //           Tag 和保留控件内容；ChangeContentControlProperties 不支持 Tag 字段。
    function updateControlAction(data) {
        if (!data.internalId) {
            console.warn("⚠️ [DataAgent] updateControl 缺少 internalId");
            return;
        }

        // 构造新的 Tag，将配置 JSON 内嵌在 "|" 分隔符后
        var newTag = "tag_" + data.code;
        if (data.config && Object.keys(data.config).length > 0) {
            newTag += "|" + JSON.stringify(data.config);
        }

        console.log("🔄 [DataAgent] 更新控件 Tag →", newTag, " | internalId:", data.internalId);

        // 通过 InternalId 定位已存在的控件并替换其属性（包括 Tag）
        // Script 留空字符串：仅更新属性，不重写内容
        window.Asc.plugin.executeMethod("InsertAndReplaceContentControls", [[{
            "Props": {
                "InternalId": data.internalId,
                "Tag": newTag,
                "Lock": 0
            }
        }]], function () {
            console.log("✅ [DataAgent] 控件 Tag 更新完成");
            window.top.postMessage({
                type: 'UPDATE_CONFIRMED',
                data: {
                    internalId: data.internalId,
                    tag: newTag,
                    code: data.code,
                    config: data.config
                }
            }, "*");
        });
    }

    startPlugin();
})(window, undefined);