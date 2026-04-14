import React, { useEffect, useRef } from 'react';

interface EditorProps {
    onReady: (instance: any) => void;
}

const Editor: React.FC<EditorProps> = ({ onReady }) => {
    const editorInstanceRef = useRef<any>(null);

    useEffect(() => {
        // 使用环境变量，如果不存在则回退到当前页面的 origin
        const appUrl = import.meta.env.VITE_APP_URL || window.location.origin;

        const config = {
            documentType: "word",
            document: {
                fileType: "docx",
                key: "doc_" + Date.now(),
                title: "研判分析报告.docx",
                url: `${appUrl}/test.docx`,
            },
            editorConfig: {
                lang: "zh",
                region: "zh-cn",
                mode: "edit",
                // 🚀 界面深度定制
                customization: {
                    chat: false,           // 隐藏聊天
                    help: false,           // 隐藏帮助
                    feedback: false,       // 隐藏反馈
                    compactHeader: true,   // 开启紧凑模式（隐藏顶部Logo栏，增加编辑视野）
                    toolbarNoTabs: false,  // 是否隐藏页签（默认显示以保证功能完整）
                    hideRightMenu: false,  // 是否隐藏右侧边栏（包含样式、搜索等）
                    autosave: true,        // 开启自动保存提示
                },
                user: {
                    id: "admin",
                    name: "管理员"
                },
                plugins: {
                    autostart: ["asc.zw.dataagent"],
                    pluginsData: [`${appUrl}/plugins/data-agent/config.json`]
                },
            },
            events: {
                onAppReady: () => {
                    console.log("🎬 OnlyOffice 内核: onAppReady 触发");
                    if (editorInstanceRef.current && onReady) {
                        onReady(editorInstanceRef.current);
                    }
                },
                onDocumentReady: () => {
                    console.log("📄 文档渲染完成");
                }
            }
        };

        try {
            // 初始化
            editorInstanceRef.current = new (window as any).DocsAPI.DocEditor("editor-container", config);
        } catch (err) {
            console.error("OnlyOffice 初始化脚本报错:", err);
        }

        return () => { };
    }, [onReady]);

    return <div id="editor-container" style={{ height: '100%', width: '100%' }}></div>;
};

export default Editor;