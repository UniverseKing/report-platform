import React, { useEffect, useRef } from 'react';

interface EditorProps {
    onReady: (instance: OnlyOfficeEditorInstance) => void;
}

const Editor: React.FC<EditorProps> = ({ onReady }) => {
    const editorInstanceRef = useRef<OnlyOfficeEditorInstance | null>(null);

    useEffect(() => {
        // 文档地址和插件配置地址都需要被 OnlyOffice 编辑器侧访问，
        // 因此优先使用显式配置的宿主地址；未配置时再回退到当前页面 origin。
        const currentOrigin = window.location.origin;
        const envAppUrl = import.meta.env.VITE_APP_URL;
        const appUrl = envAppUrl || currentOrigin;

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
                customization: {
                    chat: false,
                    help: false,
                    feedback: false,
                    compactHeader: true,
                    toolbarNoTabs: false,
                    hideRightMenu: false,
                    autosave: true,
                    // 兼容不同版本 OnlyOffice 的拼写检查开关，避免标签文本出现红色下划线。
                    spellcheck: false,
                    features: {
                        spellcheck: {
                            mode: false,
                        }
                    }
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
            editorInstanceRef.current = new window.DocsAPI.DocEditor("editor-container", config);
        } catch (err) {
            console.error("OnlyOffice 初始化脚本报错:", err);
        }

        return () => { };
    }, [onReady]);

    return <div id="editor-container" style={{ height: '100%', width: '100%' }}></div>;
};

export default Editor;
