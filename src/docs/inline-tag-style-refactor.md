# OnlyOffice 行内指标标签改造说明

**文档版本**：v1.0  
**最后更新**：2026-04-15  
**适用范围**：`report-platform-tagstyle` 当前工作树  
**目标读者**：后续接手该功能的前端/插件开发人员

---

## 一、背景

本轮需求围绕“在 OnlyOffice 文档编辑器中插入指标标签”展开，目标不是简单把文本插进文档，而是把指标以**可识别、可选中、可配置、可整体删除**的形式插入到正文中。

项目最初已经具备以下能力：

1. React 左侧指标库点击后，可向 OnlyOffice 插件发送插入指令。
2. 插件可在文档中插入带 `Tag` 的 `ContentControl`。
3. 用户点击文档内标签后，右侧参数面板可联动展示配置。
4. 参数修改后可回写到 `Tag` 中持久化。

但是原始实现存在几个明显问题：

1. 标签样式无法控制。
2. 标签总是表现为块级，插入后自动换行。
3. 标签内部可以出现光标，给人“还能继续输入”的错误感觉。
4. 标签文字上会出现拼写检查的红色下划线。
5. OnlyOffice 原生句柄/边框 UI 对视觉和交互造成干扰。
6. 插入行为在不同 API 路径下稳定性不一致。

本次改造的目标，就是把上述问题收敛到一个可接受、可维护的实现。

---

## 二、本次需求范围

本次实际完成的需求包括：

1. 标签显示为**行内标签**，不再默认新起一段。
2. 标签使用自定义颜色样式，且文档中只显示**原始指标名称**。
3. 标签作为一个**整体**存在，内部内容不可逐字编辑。
4. 标签点击后可联动右侧参数面板。
5. 标签选中时不显示 OnlyOffice 原生灰色句柄。
6. 标签文字不再出现红色拼写检查下划线。
7. 清理本轮排障产生的临时代码，并补充详细注释。

本次明确**未覆盖**的内容：

1. convertToRaw / convertToVisual 双向转换引擎。
2. 拖拽插入。
3. 宿主侧自定义选中高亮补偿。
4. 对旧标签的批量迁移/批量重绘。

---

## 三、最终交付行为

当前代码的目标行为如下：

### 3.1 插入行为

1. 用户点击左侧指标卡片。
2. React 通过 `useConnector.send('insertIndicator', ...)` 向插件发送消息。
3. 插件优先使用 `callCommand` 在文档当前上下文插入**行内内容控件**。
4. 如果当前环境不支持 `callCommand`，则退回 `InsertAndReplaceContentControls` 作为兜底路径。

### 3.2 标签视觉

1. 标签以行内形式出现在正文中。
2. 文档中仅显示原始名称，例如 `诉求趋势图`。
3. 不再显示 `[指标]`、`[图表]`、`[AI]` 之类前缀。
4. 不同指标类型继续通过颜色区分。
5. 不显示 OnlyOffice 原生灰色句柄。
6. 不显示红色拼写检查下划线。

### 3.3 标签交互

1. 标签是一个整体。
2. 标签内部内容不可逐字编辑。
3. 删除时应以整体内容控件为单位处理，而不是删除内部单个字符。
4. 点击标签后，插件会尝试调用 `SelectContentControl`，尽量让编辑器按“整体控件”处理当前选中对象。

### 3.4 配置回写

1. 标签的业务标识和参数配置继续存储在 `Tag` 中。
2. `Tag` 协议仍然保持：

```text
tag_{CODE}
tag_{CODE}|{JSON配置}
```

示例：

```text
tag_JK5001
tag_JK5001|{"chartType":"line","showLegend":true}
```

---

## 四、关键技术决策

## 4.1 为什么不能只靠普通文本插入

最初方案本质上是在文档中插一段文本，例如：

```js
var p = Api.CreateParagraph();
p.AddText("诉求趋势图");
Api.GetDocument().InsertContent([p]);
```

这种方式的问题是：

1. 只是普通文本，无法承载 `Tag`。
2. 右侧面板无法通过 `GetCurrentContentControlPr` 反查配置。
3. 也无法保证“整块删除、内部不可编辑”的交互。

所以必须使用 `ContentControl`。

## 4.2 为什么最终采用行内内容控件

需求明确要求标签是“正文中的一块行内占位符”，而不是独立段落。

因此目标对象不是：

1. 块级段落。
2. 单独一整段的内容控件。

而是：

1. `ApiInlineLvlSdt`

它本质上是**行内级内容控件**，最接近“模板占位符标签”的语义。

## 4.3 为什么保留两条插入路径

当前插件中有两条插入路径：

### 首选路径：`callCommand`

优点：

1. 更容易贴近当前文档上下文。
2. 更适合做行内内容控件插入。
3. 对“按当前光标位置插入”的控制力更强。

缺点：

1. 依赖 `callCommand` 可用。
2. 不同版本的 OnlyOffice 对命令沙箱的兼容性不完全一致。

### 兜底路径：`InsertAndReplaceContentControls`

优点：

1. 在插件 API 层面更稳定。
2. 对内容控件的属性修改能力更直接。

缺点：

1. 在部分版本上更容易退化为块级展示。
2. 对真正的“行内内容控件插入”不如 `callCommand` 灵活。

因此当前策略是：

1. 优先 `callCommand`
2. 失败时退回 `InsertAndReplaceContentControls`

---

## 五、核心实现说明

## 5.1 React 编辑器初始化

文件：`src/components/Editor.tsx`

核心职责：

1. 初始化 `DocsAPI.DocEditor`
2. 配置文档 URL
3. 配置插件自动启动
4. 关闭拼写检查

关键点：

### 1. `VITE_APP_URL` 的使用

```ts
const currentOrigin = window.location.origin;
const envAppUrl = import.meta.env.VITE_APP_URL;
const appUrl = envAppUrl || currentOrigin;
```

解释：

1. `document.url` 和 `pluginsData` 会被 OnlyOffice 编辑器侧访问。
2. 因此优先使用可被编辑器访问的外部宿主地址。
3. 用户已说明 worktree 下端口变化是正常开发方式，因此这里不再把端口切换本身视为 bug。

### 2. 关闭拼写检查

```ts
spellcheck: false,
features: {
  spellcheck: {
    mode: false,
  }
}
```

原因：

1. 标签文字不应被 OnlyOffice 视为普通自然语言正文。
2. 否则容易出现红色拼写检查下划线。

## 5.2 React 侧调度与表单联动

文件：`src/App.tsx`

当前保留的职责：

1. 左侧指标卡片点击后发送插入指令。
2. 用户点击文档内标签后，回显右侧参数面板。
3. 用户点击“同步至文档”后，把参数回写到标签 `Tag` 中。

本轮清理掉的内容：

1. 为调试插入路径添加的隐藏 DOM `#insert-debug`
2. `lastInsertDebug` 状态
3. 无用的 `useEffect` / `React` 默认导入

## 5.3 插件文件总体结构

文件：`public/plugins/data-agent/plugin.js`

当前结构按职责分为：

1. 样式映射
2. Payload 构造
3. Tag 解析
4. React 通知封装
5. 兜底脚本构造
6. 首选行内插入
7. 点击标签联动
8. 配置回写

这样的拆分目的是减少“全靠一个大函数堆逻辑”的可读性问题。

---

## 六、OnlyOffice 文档脚本说明

本节是给后续维护者看的重点。

### 6.1 插件里有两种 JS 运行环境

这是理解当前实现的关键。

#### 1. 浏览器环境 JS

例如：

```js
window.addEventListener("message", ...)
window.top.postMessage(...)
window.Asc.plugin.executeMethod(...)
```

这些代码运行在插件 iframe 页面本身。

#### 2. OnlyOffice 文档命令环境 JS

例如：

```js
var doc = Api.GetDocument();
var inlineLvlSdt = Api.CreateInlineLvlSdt();
var paragraph = Api.CreateParagraph();
doc.InsertContent([paragraph], true);
```

这些代码运行在 OnlyOffice 文档引擎提供的 API 上下文中。

它们不是浏览器 DOM 脚本，不能混用浏览器变量。

### 6.2 `buildInsertIndicatorScript` 为什么返回字符串

因为：

1. `InsertAndReplaceContentControls` 的 `Script` 字段要求传字符串。
2. 这个字符串会被 OnlyOffice 文档引擎解释执行。

因此：

1. 浏览器侧只能先拼出字符串。
2. 真正的 `Api.*` 调用发生在编辑器内部。

### 6.3 `callCommand` 为什么要通过 `Asc.scope` 传值

原因：

1. `callCommand` 执行在命令沙箱里。
2. 这个沙箱拿不到浏览器环境下函数外部的闭包变量。

所以必须先：

```js
window.Asc.scope.indicatorData = buildIndicatorPayload(data);
```

然后在命令函数里再取：

```js
var payload = Asc.scope.indicatorData;
```

### 6.4 `ApiInlineLvlSdt`、`TextPr`、`Run` 的关系

当前命令脚本大致模型如下：

```js
var paragraph = Api.CreateParagraph();
var inlineLvlSdt = Api.CreateInlineLvlSdt();
var textPr = Api.CreateTextPr();
var run = Api.CreateRun();
```

职责分别是：

1. `paragraph`
   用于提供一个插入容器，最后通过 `doc.InsertContent([paragraph], true)` 插入到当前文档。

2. `inlineLvlSdt`
   行内内容控件本体。`Tag`、锁、背景色、边框色等都挂在这个对象上。

3. `textPr`
   内容控件内部文字的字符样式定义。

4. `run`
   实际承载文字内容的文本运行对象。

### 6.5 为什么不强制字号

本轮早期实现里曾经固定：

```js
SetFontSize(10)
```

这会导致标签显著小于周围正文。

当前做法是：

1. 只设置粗体和颜色。
2. 不主动指定字号。

这样标签会继承当前段落的字号，更符合正文中的模板占位符形态。

### 6.6 为什么要在最后才 `SetLock("contentLocked")`

原因：

1. 如果太早加锁，某些版本会导致后续 `AddText` / `AddElement` 也被阻断。
2. 用户看起来会像“点击插入没有任何效果”。

所以顺序必须是：

1. 创建控件
2. 写入文本
3. 最后锁内容

### 6.7 为什么用 `contentLocked`

因为需求是：

1. 标签内部不能逐字编辑
2. 但整个标签还应可整体删除

`contentLocked` 正好对应：

1. 内容不可编辑
2. 容器本身可删除

如果后续改成 `sdtLocked` 或 `sdtContentLocked`，删除行为会变化，需要谨慎评估。

---

## 七、点击联动说明

当前点击标签时的流程是：

1. 插件监听编辑器点击事件。
2. 调用 `GetCurrentContentControlPr`
3. 读取 `Tag`
4. 解析出 `code` 和 `config`
5. 尝试调用 `SelectContentControl(InternalId)`
6. 把解析结果回传给 React

### 为什么要 `SelectContentControl`

原因不是为了拿数据，而是为了交互体验：

1. 如果只回传数据，不做额外处理，用户点击标签后光标可能继续停在标签内部。
2. 这会造成“标签内部好像还能继续输入”的误导感。

因此这里会尽量把当前内容控件作为“整体”选中。

### 为什么 `Appearance` 现在是 `hidden`

因为用户明确要求隐藏 OnlyOffice 原生灰色句柄。

这意味着：

1. 原生句柄会消失。
2. 原生边框感知也会变弱。

当前用户可以接受该效果，因此保留 `hidden`。

---

## 八、Tag 协议说明

当前 `Tag` 仍然是唯一业务元数据载体。

协议如下：

```text
tag_{指标编码}
tag_{指标编码}|{JSON配置}
```

示例：

```text
tag_JK3008
tag_JK3008|{"modelProvider":"claude","temperature":0.3}
```

设计原因：

1. 左侧稳定标识便于快速识别标签属于哪个指标。
2. 右侧 JSON 配置便于右侧面板回显。
3. 不需要额外数据库就能把模板配置嵌入文档。

当前解析函数：

```js
parseTagValue(tag)
```

职责：

1. 切出基础 tag
2. 解析 code
3. 反序列化 config

---

## 九、本轮移除的临时代码

本轮在排查过程中引入过一些临时逻辑，现已移除：

1. `INSERT_CONFIRMED.debug`
2. React 页面中的隐藏调试节点 `#insert-debug`
3. 用于观察当前插入引擎路径的宿主调试状态
4. 将 worktree 端口切换视为 bug 的临时说明逻辑

保留但合理化的内容：

1. `callCommand` 与 `InsertAndReplaceContentControls` 的双路径设计
2. 关闭拼写检查的配置
3. 行内标签内容锁定

---

## 十、已知限制

当前实现仍然存在以下限制：

### 10.1 行内插入对 OnlyOffice 版本敏感

虽然当前优先使用 `callCommand` 路径，但：

1. 不同版本对行内内容控件的插入兼容性不完全一致
2. 兜底路径可能退化成块级行为

### 10.2 隐藏句柄后，原生选中态会变弱

当前用户接受 `hidden` 外观，因此：

1. 灰色句柄消失
2. OnlyOffice 原生选中框提示也会随之减弱

如后续产品希望“既无句柄又有强选中态”，需要宿主侧额外补 UI 反馈。

### 10.3 旧标签不会自动迁移

当前逻辑只影响“新插入”的标签。

历史文档中已存在的旧标签：

1. 不会自动变成新外观
2. 不会自动补新锁模式
3. 不会自动补新文本规则

---

## 十一、后续建议

建议按优先级继续推进：

### 11.1 抽离插件文件

当前 `plugin.js` 虽然已经比之前清晰，但职责仍偏多。

建议后续拆分为：

1. `style.js`
2. `tag-protocol.js`
3. `insert-inline.js`
4. `selection.js`
5. `update-control.js`

### 11.2 增加显式错误回传

当前插入路径主要靠控制台观察。

建议后续增加：

1. `INSERT_FAILED`
2. `UPDATE_FAILED`
3. 关键 API 不可用时的错误原因上报

这样 React 侧可以给用户更准确的提示。

### 11.3 增加旧标签迁移工具

建议增加一个插件命令：

1. 扫描当前文档所有内容控件
2. 找到旧风格标签
3. 统一重写为当前协议/当前样式/当前锁模式

### 11.4 自定义选中态补偿

如果后续产品要进一步优化交互，可以考虑：

1. 点选标签时左侧指标库同步高亮
2. 右侧参数面板顶部增加“当前选中标签”提示
3. 不再依赖 OnlyOffice 原生选中框

---

## 十二、关键文件索引

| 文件 | 职责 |
|---|---|
| `public/plugins/data-agent/plugin.js` | OnlyOffice 插件核心逻辑：插入、点击联动、Tag 解析、配置回写 |
| `public/plugins/data-agent/config.json` | 插件身份配置 |
| `src/components/Editor.tsx` | OnlyOffice 编辑器初始化、插件加载、拼写检查关闭 |
| `src/hooks/useConnector.js` | React 与插件通信桥接 |
| `src/App.tsx` | 指标库 UI、右侧参数面板、插入与同步动作 |

---

## 十三、结论

本轮需求已经把“指标标签”从一个普通文本占位符，改造成了一个更接近真实模板编辑器需求的**行内内容控件标签**：

1. 可行内插入
2. 可配置
3. 可整体识别
4. 样式可控
5. 不再受拼写检查干扰
6. 不再暴露多余的 OnlyOffice 原生句柄

虽然实现上仍然保留了对 OnlyOffice 版本兼容性的妥协，但当前状态已经具备继续向“模板标签编辑器”演进的基础。
