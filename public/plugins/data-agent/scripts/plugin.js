(function (window) {
    // plugin.js 是整个薄插件的总入口。
    // 它不直接操作文档细节，而是负责三件事：
    // 1. 管理插件生命周期（init / 事件绑定）
    // 2. 路由宿主前端发来的消息
    // 3. 把 contentControl / converter 的结果统一回传给 React 宿主
    var agent = window.DataAgent = window.DataAgent || {};
    var validator = agent.validator;
    var contentControl = agent.contentControl;
    var converter = agent.converter;

    // 插件运行在 OnlyOffice iframe 内部，宿主应用运行在最外层 window。
    // 所有上行消息都通过 window.top.postMessage 发回 React。
    function notifyTop(type, data) {
        window.top.postMessage({ type: type, data: data }, "*");
    }

    // reply 是一个语义包装，后续如果要统一加 requestId / debug 信息，
    // 只需要改这一层即可，不需要散落在每个 case 里。
    function reply(type, data) {
        notifyTop(type, data);
    }

    // 插件内部所有异常统一转成结构化 error 事件回给前端。
    // 这样 React 侧只需要监听一种错误消息，而不是每个动作自己约定失败格式。
    function replyError(error) {
        reply("error", error || validator.buildError("unknown", "未知插件错误"));
    }

    // 所有宿主下行指令都在这里汇总分发。
    // 设计原则：
    // - plugin.js 不关心具体文档 API 细节
    // - plugin.js 只负责把消息分给 contentControl / converter
    // - 每个分支都必须把成功/失败显式回包，避免宿主陷入无响应状态
    function handleAction(msg) {
        var data = msg && msg.data ? msg.data : {};

        switch (msg.type) {
            case "insertIndicator":
                contentControl.insert(data, function (error, meta) {
                    if (error) {
                        replyError(error);
                        return;
                    }
                    reply("insertDone", meta);
                });
                break;

            case "insertIndicatorAtPoint":
                contentControl.insertAtPoint(data, function (error, meta) {
                    if (error) {
                        replyError(error);
                        return;
                    }
                    reply("insertDone", meta);
                });
                break;

            case "updateDropPosition":
                contentControl.updateTrackedDropPosition(data, function (error) {
                    if (error) {
                        replyError(error);
                    }
                });
                break;

            case "insertIndicatorAtTrackedPoint":
                contentControl.insertAtTrackedPoint(data, function (error, meta) {
                    if (error) {
                        replyError(error);
                        return;
                    }
                    reply("insertDone", meta);
                });
                break;

            case "updateParams":
                contentControl.updateTag(data, function (error, meta) {
                    if (error) {
                        replyError(error);
                        return;
                    }
                    reply("updateDone", meta);
                });
                break;

            case "getDocTags":
                contentControl.getAllTags(function (error, tags) {
                    if (error) {
                        replyError(error);
                        return;
                    }
                    reply("allTags", tags);
                });
                break;

            case "removeIndicator":
                contentControl.remove(data, function (error, removed) {
                    if (error) {
                        replyError(error);
                        return;
                    }
                    reply("removeDone", removed);
                });
                break;

            case "convertToRaw":
                converter.visualToRaw(function (error, result) {
                    if (error) {
                        replyError(error);
                        return;
                    }
                    reply("convertDone", result);
                });
                break;

            case "convertToVisual":
                converter.rawToVisual(data, function (error, result) {
                    if (error) {
                        replyError(error);
                        return;
                    }
                    reply("convertDone", result);
                });
                break;

            default:
                replyError(validator.buildError(msg.type || "unknown", "未知指令", msg));
                break;
        }
    }

    // 文档点击事件用于驱动右侧参数面板联动。
    // 处理逻辑是：
    // 1. 问 contentControl 当前选中的是否是我们的标签
    // 2. 如果不是，通知宿主清空选中态
    // 3. 如果是，则尽量先整体选中控件，再回传标签元数据
    function bindSelectionEvent() {
        function onClickHandler() {
            contentControl.getCurrentTag(function (error, meta) {
                if (error) {
                    replyError(error);
                    return;
                }

                if (!meta) {
                    reply("tagDeselected");
                    return;
                }

                // 这里再次调用 SelectContentControl 的目的是把选区锁定在“整个标签”上，
                // 避免用户误以为可以把光标放进标签内部逐字编辑。
                if (meta.internalId) {
                    window.Asc.plugin.executeMethod("SelectContentControl", [meta.internalId]);
                }
                reply("tagClicked", meta);
            });
        }

        // OnlyOffice 不同版本的事件绑定 API 行为不完全一致。
        // 优先走 attachEditorEvent，新旧版本不支持时降级到 event_onClick。
        if (typeof window.Asc.plugin.attachEditorEvent === "function") {
            window.Asc.plugin.attachEditorEvent("onClick", onClickHandler);
        } else {
            window.Asc.plugin.event_onClick = onClickHandler;
        }
    }

    // 插件脚本可能比 Asc.plugin 更早加载，因此这里采用轮询式启动。
    // 一旦拿到 Asc.plugin，就挂载 init、官方消息通道和 postMessage 降级通道。
    function startPlugin() {
        if (!window.Asc || !window.Asc.plugin) {
            setTimeout(startPlugin, 100);
            return;
        }

        window.Asc.plugin.init = function () {
            // agentReady 是宿主建立通信引用的关键握手事件。
            // React 侧收到后，才会认为插件可发送业务指令。
            reply("agentReady");
            bindSelectionEvent();

            // onExternalMessage 是官方 Connector 通道。
            // 如果宿主 createConnector 可用，消息会直接走这里。
            this.onExternalMessage = function (msg) {
                handleAction(msg);
            };
        };

        // postMessage 是兼容性更好的降级通道。
        // 这里用 requestId 过滤掉页面上其他无关 message 事件，避免误处理噪声消息。
        window.addEventListener("message", function (event) {
            var msg = event.data || {};
            if (msg.type && msg.requestId) {
                handleAction(msg);
            }
        });
    }

    startPlugin();
})(window);
