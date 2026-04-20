# 制式报告模板编辑器 (Report Platform) - 项目指南

本项目是一个基于 **ONLYOFFICE** 的数据研判分析报告模板编辑器，采用 **“产品前端 (React) + 薄插件 (Thin Plugin) + 产品后端 (Java)”** 的三端分离架构。

## 1. 项目概览

*   **核心理念**：**“插件尽可能薄，产品尽可能厚”**。插件仅作为文档操作代理，所有 UI（指标库、参数配置、工具栏）均由 React 宿主应用实现。
*   **技术栈**：
    *   **前端**：React 19, TypeScript, Vite, Ant Design, **pnpm** (包管理)。
    *   **编辑器**：ONLYOFFICE Document Server (社区版 9.3.x+)。
    *   **通信**：基于 `postMessage` 的双向异步通信。
    *   **存储**：业务元数据持久化在文档内容控件 (Content Control) 的 `Tag` 属性中。

## 2. 系统架构

### 2.1 宿主应用 (React Host) - `src/`
负责全部 UI 交互、指标树展示、参数动态表单渲染以及与后端的 API 对接。
*   **核心组件**：
    *   `src/components/Editor.tsx`: 封装 ONLYOFFICE 初始化。
    *   `src/hooks/useConnector.ts`: 通信桥梁，管理插件握手 (`AGENT_REGISTER`) 和指令分发。
    *   `src/App.tsx`: 主逻辑，处理指标插入、参数同步和模板保存。

### 2.2 薄插件 (Thin Plugin) - `public/plugins/data-agent/`
运行在 ONLYOFFICE iframe 内部，充当文档操作代理。
*   **核心脚本**：
    *   `scripts/plugin.js`: 插件入口，负责生命周期管理和消息路由。
    *   `scripts/contentControl.js`: 封装 ONLYOFFICE `ApiInlineLvlSdt` (行内内容控件) 的增删改查。
    *   `scripts/validator.js`: 负责 Tag 编码协议 (`data-agent|{URL_ENCODED_JSON}`) 和数据整形。
    *   `scripts/converter.js` & `patterns.js`: 处理可视化标签与原始模板语法 (`{{...}}`) 的双向转换。

## 3. 关键业务逻辑

### 3.1 标签协议 (Tag Protocol)
*   所有业务元数据（`uid`, `code`, `type`, `paramValues` 等）均编码为 JSON 并存储在 `Tag` 中。
*   编码格式：`data-agent|` + `encodeURIComponent(JSON.stringify(meta))`。

### 3.2 标签样式与交互
*   **行内化**：使用 `ApiInlineLvlSdt` 实现，确保标签能嵌入正文不换行。
*   **锁定**：设置 `SetLock('contentLocked')`，确保标签内部不可编辑，但可整体删除。
*   **视觉**：不同类型（`normal`, `chart`, `ai_generate`）通过颜色和背景色区分，隐藏 ONLYOFFICE 原生句柄。

### 3.3 AI 生成类指标 (`ai_generate`)
*   紫色样式，支持提示词模板 (`promptTemplate`) 和关联数据接口 (`dataSources`)。
*   后端在报告生成阶段调用 LLM (Claude/GPT) 填充真实文字内容。

## 4. 开发指南

### 4.1 环境准备
项目使用 **pnpm** 管理模块，请确保已安装 `pnpm`。

```bash
pnpm install
pnpm dev
```

### 4.2 常用命令
*   **启动**：`pnpm dev`
*   **构建**：`pnpm build`
*   **检查**：`pnpm lint`

### 4.3 核心交互流程
1.  **插入**：React 发送 `insertIndicator` -> 插件在光标处创建 `Content Control` 并写入 `Tag`。
2.  **联动**：点击文档标签 -> 插件捕获 `Tag` 并解析 -> 发送 `tagClicked` 给 React -> React 回显右侧面板。
3.  **同步**：React 发送 `updateParams` -> 插件更新对应 `InternalId` 控件的 `Tag`。
4.  **保存**：React 发送 `convertToRaw` -> 插件遍历控件生成 `{{...}}` 语法 -> 发给后端存储。

## 5. 后续开发重点

根据 `src/docs/development-plan.md` 和 `tech-solution-v4.docx`，后续重点应放在：
1.  **双向转换引擎 (P3)**：完善 `converter.js`，实现可视化标签与后端 `{{...}}` 语法的无损转换（保存与加载模板的前提）。
2.  **真实数据对接 (P5)**：移除 Mock 数据，接入后端指标库 API 和动态参数 Schema 定义。
3.  **拖拽插入增强**：利用 `contentControl.js` 中的网格近似定位逻辑，优化指标从左侧拖拽进入文档的精准落点。
4.  **AI 指标全链路**：打通提示词编辑、变量插值预览以及后端 LLM 渲染流程。

## 6. 参考资料
*   `src/docs/tech-solution-v4.docx`: 详细的技术方案 V4。
*   `src/docs/onlyoffice-plugin-communication.md`: 通信协议详解。
*   `src/docs/inline-tag-style-refactor.md`: 标签行内化与样式重构说明。
