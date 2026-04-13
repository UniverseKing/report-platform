import React, { useEffect, useRef } from 'react';

const Editor = ({ onReady }) => {
    const editorInstanceRef = useRef(null);

    useEffect(() => {
        // 建议：测试期间先手动按 F5 刷新，注释掉 destroy 逻辑排除干扰
        /*
        if (editorInstanceRef.current) {
            try { editorInstanceRef.current.destroyEditor(); } catch (e) {}
        }
        */

        const config = {
            documentType: "word",
            document: {
                fileType: "docx",
                key: "doc_" + Date.now(),
                title: "研判分析报告.docx",
                url: "http://192.166.0.84:5173/test.docx",
            },
            // 方案 A：在 editorConfig 内部（你现在的写法）
            editorConfig: {
                mode: "edit",
                plugins: {
                    autostart: ["asc.zw.dataagent"],
                    pluginsData: ["http://192.166.0.84:5173/plugins/data-agent/config.json"]
                }
            },
            // 方案 B（强制冗余）：在根层级也写一遍，确保内核能识别
            plugins: {
                autostart: ["asc.zw.dataagent"],
                pluginsData: ["http://192.166.0.84:5173/plugins/data-agent/config.json"]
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
            editorInstanceRef.current = new window.DocsAPI.DocEditor("editor-container", config);
        } catch (err) {
            console.error("OnlyOffice 初始化脚本报错:", err);
        }

        return () => { };
    }, [onReady]);

    return <div id="editor-container" style={{ height: '100%', width: '100%' }}></div>;
};

export default Editor;