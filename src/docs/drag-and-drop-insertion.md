# 指标拖拽与精准插入功能开发文档

**文档版本**：v1.0  
**最后更新**：2026-04-16  
**适用模块**：指标库侧边栏拖拽、ONLYOFFICE 编辑器拖放交互  

---

## 一、背景与目标

在制式报告模板编辑器中，用户需要能够从左侧“指标库”面板中直接拖拽指标（如：文本指标、图表指标）到右侧 ONLYOFFICE 文档正文中的任意位置。

### 核心目标
1. **视觉无遮挡**：拖拽过程中不能有浏览器原生的巨大残影遮挡视线。
2. **精准辅助定位**：提供宿主层的“十字准星 (Crosshair)”辅助线。
3. **原生光标跟随**：当鼠标在文档上方移动时，ONLYOFFICE 内部的真实插入光标（闪烁的黑线）必须紧贴准星移动。
4. **精准松手插入**：用户松开鼠标时，指标必须精确插入到当前光标所在位置。

---

## 二、架构挑战与方案演进

由于我们采用了 **“薄插件架构”**，拖拽事件完全由外层 React 宿主的透明浮层（`<div className="editor-content__drop-layer">`）接管。这种架构阻断了浏览器的原生 Drag & Drop 事件流入 iframe 内部，导致 ONLYOFFICE 内部引擎无法自动响应外部拖拽。

### 历史踩坑记录
*   ❌ **基于 DOM 节点和相对百分比的 `MoveCursorDown`**：在复杂排版、不同字号或存在表格时，行列换算极不准确，光标乱跳。
*   ❌ **`ExternalMouseMove` API**：在不可见插件或事件被阻断的 iframe 环境下，该 API 无法有效唤醒编辑器的 Hit-Testing (碰撞检测) 引擎。

### 最终确立方案：`OnDropEvent` 官方模拟
查阅 ONLYOFFICE GitHub 插件源码库后确认，官方在 7.3+ 版本提供了 **`OnDropEvent`**。这是一个专门用于在外部拦截原生拖拽后，强行向编辑器引擎注入坐标以唤醒其原生处理机制的高级 API。

---

## 三、宿主端 (React) 实现细节

文件位置：`src/App.tsx` / `src/App.css`

### 1. 消除原生拖拽残影 (Ghost Image)
默认情况下，浏览器会将整个被拖拽的 DOM 节点截个图挂在鼠标底下。为了不遮挡视线，在 `handleDragStart` 中，我们动态注入了一个 `1x1` 像素的透明 `div` 作为 DragImage：

```typescript
const handleDragStart = (event: React.DragEvent<HTMLElement>, item: Indicator) => {
    // ...
    // 创建一个透明的空节点作为拖拽图像，彻底消除任何浏览器的默认占位图
    const dragIcon = document.createElement('div');
    dragIcon.style.width = '1px';
    dragIcon.style.height = '1px';
    dragIcon.style.opacity = '0';
    document.body.appendChild(dragIcon);
    event.dataTransfer.setDragImage(dragIcon, 0, 0);
    
    setTimeout(() => { if (dragIcon.parentNode) document.body.removeChild(dragIcon); }, 0);
    // ...
};
```

### 2. 坐标采集与十字准星
在 `onDragOver` 事件中，宿主计算鼠标相对于**整个编辑器容器 (`canvasRect`)** 的坐标。
这组物理坐标不仅用于渲染 React 层的蓝色十字准星，还将原封不动地通过 `updateDropPosition` 协议高频（40ms 节流）发送给插件。

```typescript
const buildDropPoint = useCallback((event: React.DragEvent<HTMLDivElement>): DropPointPayload => {
    const canvasRect = event.currentTarget.getBoundingClientRect();
    return {
        clientX: event.clientX,
        clientY: event.clientY,
        editorLeft: canvasRect.left,
        editorTop: canvasRect.top,
        // ...
    };
}, []);
```

---

## 四、插件端 (Plugin) 实现细节

文件位置：`public/plugins/data-agent/scripts/contentControl.js`

### 1. 唤醒原生跟随光标 (`onbeforedrop`)
当插件收到来自 React 的 `updateDropPosition` 时，会执行 `tryMoveToDropPoint`。
核心在于利用 `OnDropEvent` 且 `type: "onbeforedrop"`。编辑器排版引擎接管坐标后，会自动计算页边距、滚动条偏移，并在对应文字间隙画出原生光标。

```javascript
function tryMoveToDropPoint(dropPoint, callback) {
    // 计算相对于 ONLYOFFICE iframe 左上角的绝对坐标
    var x = dropPoint.clientX - dropPoint.editorLeft;
    var y = dropPoint.clientY - dropPoint.editorTop;

    window.Asc.plugin.executeMethod("OnDropEvent", [{
        type: "onbeforedrop",
        x: x,
        y: y
    }], function () {
        callback(true);
    });
}
```

### 2. 锁定落点并插入 (`ondrop`)
当用户在 React 层松手，触发 `handleEditorDrop` 时，宿主调用 `insertIndicatorAtTrackedPoint`。
插件必须**先**发送 `type: "ondrop"` 事件告诉编辑器锁定光标，**然后**再执行 `InsertAndReplaceContentControls` 插入实际标签。顺序不可颠倒。

```javascript
function insertAtTrackedPoint(payload, callback) {
    // ... 边界检查
    var dropPoint = trackedDropState.lastPoint;
    var x = dropPoint.clientX - dropPoint.editorLeft;
    var y = dropPoint.clientY - dropPoint.editorTop;
    
    // 1. 确认最终光标落点
    window.Asc.plugin.executeMethod("OnDropEvent", [{
        type: "ondrop",
        x: x,
        y: y
    }], function () {
        // 2. 在光标位置插入 Content Control
        insert(indicator, callback);
    });
}
```

---

## 五、验收标准与注意事项

1. **宿主遮罩层**：任何覆盖在 iframe 之上的透明层，都会阻断原生的 `dragenter` / `dragleave`。务必确保这些事件由外层 Wrapper 妥善接管。
2. **精度调节**：通过 `OnDropEvent` 映射的坐标无需我们手动扣除 ONLYOFFICE 的工具栏高度（`115px`），内核引擎会自己处理其内部 UI 的排版偏移。
3. **节流阈值**：React 层的坐标变动比较阈值为 `0.002`（约 2px 精度），发送频率控制在 `40ms` 左右，这既保证了光标跟随的如丝般顺滑，又避免了挤爆 postMessage 通道。
