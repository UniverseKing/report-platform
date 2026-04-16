# 薄插件开发计划

## 1. 固化消息协议与 Tag 数据结构
- 前端到插件统一使用 `insertIndicator`、`removeIndicator`、`updateParams`、`getDocTags`、`convertToRaw`、`convertToVisual`。
- 插件回包统一使用 `agentReady`、`tagClicked`、`tagDeselected`、`insertDone`、`removeDone`、`updateDone`、`allTags`、`convertDone`、`error`。
- Tag 统一存储精简元数据：`uid`、`code`、`type`、`name`、`field`、`paramValues`、`rawExpression`。
- Tag 编码采用 `data-agent|` 前缀加 URL 编码 JSON，降低 OnlyOffice 对特殊字符的兼容风险。

## 2. 抽离 Content Control 操作层
- 插件物理结构固定为 `scripts/patterns.js`、`validator.js`、`contentControl.js`、`converter.js`、`plugin.js`。
- `plugin.js` 只负责生命周期、消息路由、回包和点击事件监听。
- `contentControl.js` 封装插入、读取当前标签、遍历全部标签、更新 Tag、删除标签等文档操作。
- 标签颜色按类型区分：普通指标蓝色、图表绿色、AI 指标紫色。

## 3. 实现基础文档操作能力
- React 左侧指标库发送 `insertIndicator`，插件在当前光标处创建行内 `Content Control`。
- 右侧参数面板发送 `updateParams`，插件仅更新 `Tag` 中的 `paramValues`。
- 插件支持 `getDocTags` 返回文档全部标签快照，便于联调和后续保存流程。
- 删除当前标签时发送 `removeIndicator`，由插件按 `internalId` 定位删除。

## 4. 实现双向转换引擎
- `patterns.js` 负责模板表达式的解析与生成，当前支持文本、图表、条件、日期四类基础语法。
- `convertToRaw` 读取全部标签元数据并生成原始模板表达式清单。
- `convertToVisual` 从原始表达式中提取占位符并恢复为可视化标签，用于协议联调和后续打开旧模板的基础能力。
- `validator.js` 负责 Tag 解析、元数据补全和错误结构统一。

## 5. 完成 React 联动与调试入口
- `useConnector.ts` 统一握手、消息发送、回包分发和错误处理。
- `App.tsx` 保留当前 React 单页结构，但接入新协议与新 Tag 结构。
- 顶部工具栏提供“读取标签”“导出模板语法”“导入模板语法”入口，便于验证插件闭环。
- 右侧面板支持同步参数、删除当前标签，并展示当前标签元数据快照。
