import { useRef, useEffect, useCallback, useState } from 'react';

// IndicatorType 对应插件侧 STYLE_MAP / patterns 中会出现的标签类别。
// 当前宿主只直接使用 normal / chart / ai_generate，
// 但协议层提前保留了 condition / date，为后续模板语法扩展做准备。
export type IndicatorType = 'normal' | 'chart' | 'ai_generate' | 'condition' | 'date';

// TagData 是宿主与插件共享的核心数据结构。
// React 侧不需要理解 OnlyOffice 的内部对象模型，只消费这个结构即可。
export interface TagData {
    uid: string;
    code: string;
    type: IndicatorType;
    name: string;
    field: string | null;
    paramValues: Record<string, unknown>;
    rawExpression?: string;
    internalId?: string;
}

export interface PluginError {
    action: string;
    message: string;
    detail?: unknown;
}

interface ConvertDonePayload {
    content?: string;
    tags?: TagData[];
    inserted?: TagData[];
}

interface ConnectorCallbacks {
    onTagSelected?: (data: TagData) => void;
    onTagDeselected?: () => void;
    onInsertDone?: (data: TagData) => void;
    onUpdateDone?: (data: TagData) => void;
    onRemoveDone?: (data: { internalId: string; uid?: string }) => void;
    onAllTags?: (data: TagData[]) => void;
    onConvertDone?: (data: ConvertDonePayload) => void;
    onError?: (error: PluginError) => void;
}

// useConnector 是宿主与薄插件之间唯一的通信入口。
// 它解决三件事：
// 1. 保存编辑器实例，优先走官方 Connector 通道
// 2. 保存插件 window 引用，必要时降级到 postMessage
// 3. 把插件上行消息分发成 React 风格的回调
export const useConnector = ({
    onTagSelected,
    onTagDeselected,
    onInsertDone,
    onUpdateDone,
    onRemoveDone,
    onAllTags,
    onConvertDone,
    onError,
}: ConnectorCallbacks = {}) => {
    const editorInstanceRef = useRef<unknown>(null);
    const agentWindowRef = useRef<Window | null>(null);
    const [isReady, setIsReady] = useState(false);

    // Editor 组件初始化完成后，会把 OnlyOffice DocEditor 实例交给这里。
    // 这个实例只用于尝试 createConnector，不参与具体业务状态。
    const initConnector = useCallback((instance: unknown) => {
        if (!instance) return;
        editorInstanceRef.current = instance;
    }, []);

    useEffect(() => {
        const handleMessage = (e: MessageEvent) => {
            const msg = (e.data || {}) as { type?: string; data?: unknown };

            switch (msg.type) {
                case 'agentReady':
                case 'AGENT_REGISTER':
                    // e.source 就是插件所在 iframe 的 window 引用。
                    // 一旦保存下来，宿主就能直接往插件 postMessage。
                    agentWindowRef.current = e.source as Window;
                    setIsReady(true);
                    break;

                case 'insertDone':
                case 'INSERT_CONFIRMED':
                    onInsertDone?.(msg.data as TagData);
                    break;

                case 'tagClicked':
                case 'TAG_SELECTED':
                    onTagSelected?.(msg.data as TagData);
                    break;

                case 'tagDeselected':
                case 'TAG_DESELECTED':
                    onTagDeselected?.();
                    break;

                case 'updateDone':
                case 'UPDATE_CONFIRMED':
                    onUpdateDone?.(msg.data as TagData);
                    break;

                case 'removeDone':
                    onRemoveDone?.(msg.data as { internalId: string; uid?: string });
                    break;

                case 'allTags':
                    onAllTags?.(msg.data as TagData[]);
                    break;

                case 'convertDone':
                    onConvertDone?.(msg.data as ConvertDonePayload);
                    break;

                case 'error':
                    onError?.(msg.data as PluginError);
                    break;

                default:
                    break;
            }
        };

        // 所有插件上行消息都经由 window.message 进入宿主。
        window.addEventListener('message', handleMessage);
        return () => window.removeEventListener('message', handleMessage);
    }, [onAllTags, onConvertDone, onError, onInsertDone, onRemoveDone, onTagDeselected, onTagSelected, onUpdateDone]);

    // send 统一负责下行发消息。
    // 通道优先级：
    // 1. 官方 Connector（如果当前 OnlyOffice 版本/授权支持）
    // 2. postMessage 到插件 iframe（兼容性更好）
    //
    // requestId 的作用是帮助插件侧过滤无关 message 事件。
    const send = useCallback((type: string, data?: unknown) => {
        const payload = { type, data, requestId: `req_${Date.now()}` };

        try {
            const editor = editorInstanceRef.current as {
                createConnector?: () => { executeMethod?: (method: string, args: unknown[]) => void };
            } | null;
            if (editor && typeof editor.createConnector === 'function') {
                const connector = editor.createConnector();
                if (connector && typeof connector.executeMethod === 'function') {
                    // 官方通道的消息结构与 postMessage 保持一致，
                    // 这样插件侧只需要一套 handleAction 路由。
                    connector.executeMethod('SendExternalMessage', [payload]);
                    return;
                }
            }
        } catch (error) {
            console.warn('[Connector] 官方通道不可用，降级 postMessage', error);
        }

        if (agentWindowRef.current) {
            agentWindowRef.current.postMessage(payload, '*');
            return;
        }

        console.warn('[Connector] 插件未注册，消息被丢弃:', type);
    }, []);

    return { initConnector, send, isReady };
};
