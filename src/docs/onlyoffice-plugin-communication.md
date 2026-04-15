# OnlyOffice 数据研判系统 — 薄插件双向通信机制

**文档版本**：v1.0  
**最后更新**：2026-04-12  
**适用环境**：OnlyOffice 社区版（Docker 部署）9.3.x + React 前端

---

## 一、背景与设计目标

本项目的核心诉求是在一个 **React 宿主应用**中嵌入 OnlyOffice 文档编辑器，实现以下交互闭环：

1. 用户从左侧"指标库"选择指标，点击后将指标以 **结构化标签（ContentControl）** 形式插入文档光标处。
2. 用户点击文档中已插入的标签，右侧"参数配置"面板**自动联动**，展示该标签绑定的配置信息。
3. 用户在右侧面板修改参数后点击"同步至文档"，修改后的配置**持久化写入**文档内该标签的元数据字段（Tag）。
4. 再次点击同一标签时，配置面板**回显**已保存的参数。

为此，设计了一个 **"薄插件（Thin Plugin / Ghost Agent）"架构**：OnlyOffice 内部运行一个不可见的系统后台插件，作为 React 与文档引擎之间的通信代理。

---

## 二、整体架构

```
┌─────────────────────────────────────────────────────────────────┐
│                    浏览器主窗口（React 应用）                     │
│                                                                 │
│  ┌─────────────┐   ┌─────────────────┐   ┌──────────────────┐  │
│  │  左侧指标库  │   │  useConnector   │   │  右侧配置面板     │  │
│  │  (App.jsx)  │   │  (通信 Hook)    │   │  (App.jsx)       │  │
│  └──────┬──────┘   └────────┬────────┘   └────────┬─────────┘  │
│         │  send()           │ postMessage           │            │
│         └──────────────────>│<──────────────────────┘           │
│                             │  window.top.postMessage            │
└─────────────────────────────┼─────────────────────────────────--┘
                              │  iframe boundary
┌─────────────────────────────┼───────────────────────────────────┐
│             OnlyOffice 编辑器（iframe）                           │
│                             │                                   │
│  ┌──────────────────────────┴──────────────────┐               │
│  │           Data Agent Plugin (plugin.js)      │               │
│  │           isSystem: true / isVisual: false    │               │
│  │           (幽灵后台代理，无 UI 界面)           │               │
│  └──────────────────────────┬──────────────────┘               │
│                             │  executeMethod                    │
│  ┌──────────────────────────┴──────────────────┐               │
│  │         OnlyOffice C++ 文档引擎               │               │
│  │   InsertAndReplaceContentControls             │               │
│  │   GetCurrentContentControlPr                 │               │
│  └─────────────────────────────────────────────┘               │
└─────────────────────────────────────────────────────────────────┘
```

---

## 三、关键技术决策

### 3.1 插件身份：`isSystem: true` + `isVisual: false`

**文件**：`public/plugins/data-agent/config.json`

```json
{
  "guid": "asc.zw.dataagent",
  "variations": [{
    "isVisual": false,
    "isSystem": true,
    "isInsideMode": true,
    "initDataType": "none",
    "EditorsSupport": ["word"]
  }]
}
```

| 属性 | 值 | 作用 |
|---|---|---|
| `isVisual` | `false` | 不在 OnlyOffice 侧边栏渲染任何 UI，不抢占编辑器布局 |
| `isSystem` | `true` | 后台持续运行，随编辑器自动启动，不需要用户手动打开 |
| `isInsideMode` | `true` | 工作在编辑器内部上下文，可直接访问文档 API |

> ⚠️ **重要**：将 `isVisual` 改为 `true` 会导致 OnlyOffice 强制在编辑器内渲染一个空白侧边栏，破坏 React 接管的整体 UI 布局。本架构选择 `isSystem: true` 的幽灵身份，UI 完全由外部 React 应用负责。

### 3.2 为什么不用 `AddContentControl`

在 `isSystem: true` 模式下，`executeMethod("AddContentControl")` 调用会触发 OnlyOffice C++ 引擎尝试为插件计算 UI 边界框（bounding-box）。由于幽灵插件没有物理窗口，该计算触及空指针，导致 **UI 线程死锁**，编辑器白屏假死。

### 3.3 为什么不用 `CallCommand + InsertContent`

`CallCommand` 在独立的 V8 沙箱中执行，与主渲染线程之间存在上下文隔离。调用结束后，沙箱内构建的文档对象（如 `ApiInlineLvlSdt`）无法被合并进主渲染队列，导致**静默丢弃**——有日志但界面无变化。

### 3.4 最终方案：`InsertAndReplaceContentControls`

这是 OnlyOffice 官方专为**后台异步插件**设计的高级组合 API。它由 C++ 内核直接负责：

1. 捕获当前文档光标位置（无需 JS 层操作）
2. 在内部安全容器中执行传入的 `Script` 构建内容
3. 包裹为 ContentControl，完整合并进主渲染队列

**无需 UI 线程，无光标丢失风险，原子化执行**。

---

## 四、通信通道

### 4.1 下行通道（React → Plugin）

```
React App  →  agentWindowRef.postMessage(payload)  →  plugin.js
```

plugin.js 通过 `window.addEventListener("message")` 接收，校验 `msg.requestId` 字段（由 `useConnector.send()` 自动添加）来过滤非本系统的 postMessage 噪声。

```js
// useConnector.js 中发送
agentWindowRef.current.postMessage({
    type: 'insertIndicator',
    data: { code, name, type },
    requestId: `req_${Date.now()}`   // 防噪过滤标志
}, "*");
```

**备用通道**：若 OnlyOffice 开发者版授权可用，会优先走官方 `createConnector().executeMethod("SendExternalMessage")` API，失败后自动降级到 postMessage。

### 4.2 上行通道（Plugin → React）

```
plugin.js  →  window.top.postMessage(msg)  →  React App
```

React 在 `useConnector` 的 `useEffect` 中监听 `window.addEventListener('message')` 接收所有上行消息，按 `msg.type` 路由到各自回调。

> **为什么是 `window.top`**：plugin.js 运行在 OnlyOffice 的 iframe 中，`window.top` 指向最顶层的 React 宿主页面，跨越 iframe 边界完成通信。

### 4.3 插件窗口引用的捕获

React 无法主动获取 iframe 内部的 window 对象。因此，plugin 在初始化时主动向 `window.top` 发送握手消息：

```js
// plugin.js init 阶段
window.top.postMessage({ type: 'AGENT_REGISTER' }, "*");
```

`useConnector` 收到后，从事件对象中取出 `e.source`（即 plugin 所在 iframe 的 window），保存为 `agentWindowRef.current`，用于后续精准投递：

```js
case 'AGENT_REGISTER':
    agentWindowRef.current = e.source;  // 捕获插件的 window 引用
    setIsReady(true);
    break;
```

---

## 五、完整通信流程

### 5.1 Phase 1 — 插入指标标签（A → B）

```
用户点击左侧指标卡片
    ↓
App.jsx: handleInsert(item)
    ↓
useConnector: send('insertIndicator', { code, name, type })
    ↓  postMessage
plugin.js: handleAction → insertAction(data)
    ↓
executeMethod("InsertAndReplaceContentControls", [{
    Props: { Tag: "tag_JK4816", Lock: 0 },
    Script: "var p = Api.CreateParagraph(); var run = Api.CreateRun(); run.AddText('[指标] 受理总量'); run.SetBold(true); run.SetColor(22, 119, 255); p.AddElement(run); Api.GetDocument().InsertContent([p]);"
}])
    ↓  C++ 原子化执行
文档中光标处出现 [受理总量] ContentControl
    ↓
plugin.js 回调: window.top.postMessage({ type: 'INSERT_CONFIRMED', data: { code, tag } })
    ↓
useConnector: onInsertConfirmed(data)
    ↓
App.jsx: message.success('已插入「受理总量」指标标签')  + setInserting(false)
```

当前实现会根据指标类型生成不同的可视化样式：

- `normal`：蓝色文本 + 浅蓝底标签前缀 `[指标]`
- `chart`：绿色文本 + 浅绿底标签前缀 `[图表]`
- `ai_generate`：紫色文本 + 浅紫底标签前缀 `[AI]`

### 5.2 Phase 2 — 点击文档标签联动配置面板（B → A）

```
用户点击文档中的 [受理总量] ContentControl
    ↓
plugin.js: event_onClick 触发（降级兼容写法）
    ↓
executeMethod("GetCurrentContentControlPr", [], callback)
    ↓
callback 收到：{ Tag: "tag_JK4816|{...config}", InternalId: "1_10" }
    ↓  解析 Tag
    baseTag = "tag_JK4816"
    code    = "JK4816"
    config  = { timeDimension: "year", displayFormat: "number", decimal: 3 }
    ↓
window.top.postMessage({ type: 'TAG_SELECTED', data: { tag, code, internalId, config } })
    ↓
useConnector: onTagSelected(data)
    ↓
App.jsx: setActiveTag(data) + form.setFieldsValue(savedConfig)
    ↓
右侧配置面板展示指标信息 + 回显已保存的参数
```

**当用户点击文档非标签区域时**：

```
plugin.js: GetCurrentContentControlPr 返回 null 或无 Tag
    ↓
window.top.postMessage({ type: 'TAG_DESELECTED' })
    ↓
App.jsx: setActiveTag(null) + form.resetFields()
    ↓
右侧面板恢复空白提示状态
```

### 5.3 Phase 3 — 同步参数至文档（A → B → A）

```
用户在右侧面板修改参数 → 点击"同步至文档"
    ↓
App.jsx: form.validateFields() 异步校验（失败则阻断）
    ↓
App.jsx: setSyncing(true) + send('updateControl', { internalId, code, config })
    ↓  postMessage
plugin.js: handleAction → updateControlAction(data)
    ↓  构造新 Tag
    newTag = "tag_JK4816|{\"timeDimension\":\"year\",\"decimal\":3}"
    ↓
executeMethod("InsertAndReplaceContentControls", [{
    Props: { InternalId: "1_10", Tag: newTag, Lock: 0 }
}])
    ↓  C++ 定位控件 by InternalId，更新 Tag，保留内容不变
    ↓
plugin.js 回调: window.top.postMessage({ type: 'UPDATE_CONFIRMED', data: { internalId, tag, code, config } })
    ↓
useConnector: onUpdateConfirmed(data)
    ↓
App.jsx:
    setSyncing(false) → setSyncDone(true)
    setActiveTag({ ...activeTag, tag: newTag, config })  // 更新内存状态
    message.success('参数已同步至文档标签 ✓')
    2s 后恢复按钮状态
```

### 5.4 Phase 4 — 再次点击验证持久化

```
用户离开标签 → TAG_DESELECTED → 面板清空
    ↓
用户再次点击同一 [受理总量] 标签
    ↓
GetCurrentContentControlPr 返回新 Tag：
    "tag_JK4816|{\"timeDimension\":\"year\",\"decimal\":3}"
    ↓
plugin.js 解析出 config，随 TAG_SELECTED 一并上报
    ↓
App.jsx: form.setFieldsValue(savedConfig)
    ↓
表单回显"年" 和 "3" ── 配置持久化验证成功
```

---

## 六、Tag 数据格式规范

ContentControl 的 `Tag` 字段是本系统在文档层面存储配置的唯一载体。

### 格式定义

```
tag_{指标CODE}[|{JSON配置}]
```

| 状态 | Tag 示例 |
|---|---|
| 初次插入（无配置） | `tag_JK4816` |
| 保存配置后 | `tag_JK4816\|{"timeDimension":"year","displayFormat":"number","decimal":3}` |

### 解析逻辑（plugin.js）

```js
var sepIdx = tag.indexOf("|");
var baseTag = sepIdx >= 0 ? tag.substring(0, sepIdx) : tag;
var code    = baseTag.replace(/^tag_/, "");
var config  = null;
if (sepIdx >= 0) {
    config = JSON.parse(tag.substring(sepIdx + 1));
}
```

> ⚠️ **注意**：`|` 作为分隔符而非直接序列化完整 JSON 的原因：如果将整个 JSON 直接作为 Tag，OnlyOffice 早期版本在反序列化 Tag 时存在特殊字符（如 `{}`、`"`）导致死锁的 Bug。使用 `|` 分割后，左侧始终是合法的字符串标识符，右侧是可选的附加载荷。

---

## 七、onClick 事件绑定兼容策略

OnlyOffice 8.2+ 推荐用 `attachEditorEvent`，但在 `isSystem: true` 的幽灵插件上，部分版本的该 API 可能不触发。采用双保险策略：

```js
if (typeof window.Asc.plugin.attachEditorEvent === 'function') {
    // 新版 API（8.2+）
    window.Asc.plugin.attachEditorEvent("onClick", onClickHandler);
} else {
    // 降级：传统 event_onClick 赋值（全版本兼容）
    window.Asc.plugin.event_onClick = onClickHandler;
}
```

当前 OnlyOffice 9.3.x 社区版实测走降级路径（`event_onClick`），效果一致。

---

## 八、防失焦机制

**问题**：用户在左侧 React 指标卡片上点击鼠标时，浏览器焦点（focus）会被抢走，OnlyOffice iframe 中的光标消失，后续插入找不到落点。

**解决方案**：在指标卡片的父节点上拦截 `mousedown` 的默认行为，阻止焦点转移，`click` 事件依然正常触发：

```jsx
// App.jsx - List.Item
<List.Item
    onMouseDown={(e) => e.preventDefault()}  // 阻止 focus 被抢走
>
    <Card onClick={() => handleInsert(item)}>  {/* click 照常触发 */}
        ...
    </Card>
</List.Item>
```

> 注意：`onMouseDown` 阻止的是默认的 focus 行为，不影响 `onClick` 的触发，两者独立。

---

## 九、消息类型速查表

### 下行（React → Plugin）

| `type` | 说明 | `data` 字段 |
|---|---|---|
| `insertIndicator` | 在光标处插入指标 ContentControl | `{ code, name, type }` |
| `updateControl` | 更新已有 ContentControl 的 Tag 配置 | `{ internalId, code, config }` |

所有下行消息均附带 `requestId: "req_${Date.now()}"` 用于 plugin 侧过滤噪声。

### 上行（Plugin → React）

| `type` | 触发时机 | `data` 字段 |
|---|---|---|
| `AGENT_REGISTER` | plugin 初始化完成，握手注册 | 无 |
| `INSERT_CONFIRMED` | `InsertAndReplaceContentControls` 回调完成 | `{ code, tag }` |
| `TAG_SELECTED` | 用户点击文档中的 ContentControl | `{ tag, code, internalId, config }` |
| `TAG_DESELECTED` | 用户点击非 ContentControl 区域 | 无 |
| `UPDATE_CONFIRMED` | 控件 Tag 属性更新完成 | `{ internalId, tag, code, config }` |

---

## 十、核心文件索引

| 文件路径 | 职责 |
|---|---|
| `public/plugins/data-agent/config.json` | 插件身份配置（guid、isSystem、isVisual 等） |
| `public/plugins/data-agent/index.html` | 插件入口 HTML，加载 OnlyOffice SDK 和 plugin.js |
| `public/plugins/data-agent/plugin.js` | 插件核心逻辑：指令路由、insertAction、updateControlAction、onClick 监听 |
| `src/hooks/useConnector.js` | React 通信 Hook：send()、上行消息监听、isReady 状态 |
| `src/components/Editor.jsx` | OnlyOffice 编辑器实例化，配置 pluginsData 和 autostart |
| `src/App.jsx` | 主应用：指标库 UI、配置面板 UI、完整通信事件串联 |

---

## 十一、已知限制与后续建议

### 11.1 当前限制

| 限制 | 原因 |
|---|---|
| ContentControl 展示为块级（单独一行） | `InsertAndReplaceContentControls` 插入的 Script 中使用了 `Api.CreateParagraph()`，段落天然换行 |
| Tag 存储容量有限制 | OnlyOffice Tag 字段本质是 XML attribute，过长的 JSON 可能被截断 |
| OnlyOffice 容器重启后 InternalId 会变 | `InternalId` 是运行时生成的，文档保存后重新加载会刷新 |

### 11.2 后续扩展建议

1. **真正的行内标签**：改用 `Script` 中的 `Api.CreateRun()` 而非 `CreateParagraph()`，并配合 `InsertContent([run], true)` 实现行内嵌入（需验证该版本兼容性）。

2. **复杂配置持久化**：若配置 JSON 过大，可考虑使用文档自定义属性（`Api.GetDocument().SetDocumentCustomProperty()`）存储，Tag 仅保留 ID 引用。

3. **多标签批量操作**：利用 `executeMethod("GetAllContentControls")` 获取全部控件列表，实现文档扫描、批量回填、导出数据结构等高级功能。

4. **生产环境安全**：移除 App.jsx 右侧面板中的"已存储配置（Tag 中）"调试展示卡片，避免暴露内部数据结构。
