/**
 * OnlyOffice 环境自检工具 (TDD 验证脚本)
 */
export const runDiagnostics = () => {
    console.group("🚀 OnlyOffice 接入自检项目");
    
    // 1. 验证环境变量
    const apiUrl = import.meta.env.VITE_ONLYOFFICE_API_URL;
    console.log("1. 环境变量 VITE_ONLYOFFICE_API_URL:", apiUrl || "❌ 未定义");

    // 2. 验证 DocsAPI 是否成功挂载到 window
    if (window.DocsAPI) {
        console.log("2. window.DocsAPI: ✅ 已加载");
    } else {
        console.error("2. window.DocsAPI: ❌ 未发现。请检查 index.html 中的 <script> 标签及网络请求。");
    }

    // 3. 验证当前 Origin
    console.log("3. 当前宿主 Origin:", window.location.origin);

    // 4. 验证插件 Config 地址是否可访问（尝试性 fetch）
    const pluginConfigUrl = `${window.location.origin}/plugins/data-agent/config.json`;
    fetch(pluginConfigUrl)
        .then(res => {
            if (res.ok) console.log("4. 插件配置文件:", `✅ 可访问 (${pluginConfigUrl})`);
            else console.error("4. 插件配置文件: ❌ 访问失败，状态码:", res.status);
        })
        .catch(err => console.error("4. 插件配置文件: ❌ 网络错误", err));

    console.groupEnd();
};
