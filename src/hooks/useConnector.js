import { useRef, useEffect, useCallback, useState } from 'react';

/**
 * useConnector — React 与 OnlyOffice 薄插件 (Data Agent) 的双向通信 Hook
 *
 * ┌── 下行 (A → B) ───────────────────────────────────────────┐
 * │  send('insertIndicator', {...})  → 插入 ContentControl    │
 * │  send('updateControl', {...})    → 更新 ContentControl Tag │
 * └───────────────────────────────────────────────────────────┘
 * ┌── 上行 (B → A) ───────────────────────────────────────────┐
 * │  AGENT_REGISTER   → 插件初始化完成，握手                   │
 * │  INSERT_CONFIRMED → 插入成功回执                           │
 * │  TAG_SELECTED     → 用户点击文档标签，携带 config 回显     │
 * │  TAG_DESELECTED   → 用户点击非标签区域                     │
 * │  UPDATE_CONFIRMED → 控件 Tag 更新成功，携带最新 tag+config │
 * └───────────────────────────────────────────────────────────┘
 *
 * @param {Object} callbacks
 *   - onTagSelected(data)    TAG_SELECTED 触发；data: { tag, code, internalId, config }
 *   - onTagDeselected()      TAG_DESELECTED 触发
 *   - onInsertConfirmed(data) INSERT_CONFIRMED 触发；data: { code, tag }
 *   - onUpdateConfirmed(data) UPDATE_CONFIRMED 触发；data: { internalId, tag, code, config }
 */
export const useConnector = ({
    onTagSelected,
    onTagDeselected,
    onInsertConfirmed,
    onUpdateConfirmed,
} = {}) => {
    const editorInstanceRef = useRef(null);
    const agentWindowRef = useRef(null);
    const [isReady, setIsReady] = useState(false);

    // 接收 OnlyOffice 编辑器实例
    const initConnector = useCallback((instance) => {
        if (!instance) return;
        console.log("🔗 [Connector] 编辑器实例已挂载");
        editorInstanceRef.current = instance;
    }, []);

    // 监听来自 plugin.js 的所有上行消息
    useEffect(() => {
        const handleMessage = (e) => {
            const msg = e.data || {};
            switch (msg.type) {

                case 'AGENT_REGISTER':
                    console.log("🎯 [Connector] 插件代理已上线，握手成功");
                    agentWindowRef.current = e.source;
                    setIsReady(true);
                    break;

                case 'INSERT_CONFIRMED':
                    console.log("📥 [Connector] 插入确认:", msg.data);
                    if (typeof onInsertConfirmed === 'function') onInsertConfirmed(msg.data);
                    break;

                case 'TAG_SELECTED':
                    console.log("🏷️ [Connector] 标签选中:", msg.data);
                    if (typeof onTagSelected === 'function') onTagSelected(msg.data);
                    break;

                case 'TAG_DESELECTED':
                    console.log("🔕 [Connector] 离开标签区");
                    if (typeof onTagDeselected === 'function') onTagDeselected();
                    break;

                case 'UPDATE_CONFIRMED':
                    console.log("✅ [Connector] 控件更新已确认:", msg.data);
                    if (typeof onUpdateConfirmed === 'function') onUpdateConfirmed(msg.data);
                    break;

                default:
                    break;
            }
        };

        window.addEventListener('message', handleMessage);
        return () => window.removeEventListener('message', handleMessage);
    }, [onTagSelected, onTagDeselected, onInsertConfirmed, onUpdateConfirmed]);

    // 向 plugin.js 发送下行指令
    const send = useCallback((type, data) => {
        const payload = { type, data, requestId: `req_${Date.now()}` };

        // 优先：官方 Connector API（开发者版授权）
        try {
            if (editorInstanceRef.current && typeof editorInstanceRef.current.createConnector === 'function') {
                const connector = editorInstanceRef.current.createConnector();
                if (connector && typeof connector.executeMethod === 'function') {
                    console.log(`📡 [Connector] 官方 API → ${type}`);
                    connector.executeMethod("SendExternalMessage", [payload]);
                    return;
                }
            }
        } catch (err) {
            console.warn("⚠️ [Connector] 官方通道不可用，降级 postMessage");
        }

        // 降级：直接 postMessage 到插件 iframe
        if (agentWindowRef.current) {
            console.log(`📡 [Connector] postMessage → ${type}`, data);
            agentWindowRef.current.postMessage(payload, "*");
            return;
        }

        console.warn("⚠️ [Connector] 插件未注册，消息丢弃:", type);
    }, []);

    return { initConnector, send, isReady };
};