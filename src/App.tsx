import { useState, useCallback, useMemo, useRef } from 'react';
import {
    Layout, Card, List, Tag, Empty, Typography, Form, Select, InputNumber, Input, Switch,
    Checkbox, Button, Divider, Badge, Space, message, Modal, Tabs
} from 'antd';
import {
    BuildOutlined, SettingOutlined, CheckCircleOutlined, TagOutlined, SyncOutlined, CheckOutlined,
    DeleteOutlined, CodeOutlined, ReloadOutlined, DatabaseOutlined, EyeOutlined, SaveOutlined,
    SearchOutlined, BarsOutlined
} from '@ant-design/icons';
import Editor from './components/Editor';
import { useConnector, type TagData, type PluginError, type IndicatorType } from './hooks/useConnector';
import './App.css';

const { Header, Sider, Content } = Layout;
const { Title, Text } = Typography;
const { TextArea, Search } = Input;

interface Indicator {
    id: string;
    name: string;
    code: string;
    type: IndicatorType;
    unit: string;
}

interface DropPointPayload {
    clientX: number;
    clientY: number;
    editorLeft: number;
    editorTop: number;
    editorWidth: number;
    editorHeight: number;
    relativeX: number;
    relativeY: number;
}

type InputType = 'select' | 'multiselect' | 'text' | 'textarea' | 'number' | 'switch' | 'color';
type ConvertAction = 'export' | 'preview' | 'save';

interface ParamOption {
    label: string;
    value: string;
}

interface ParamDef {
    key: string;
    label: string;
    inputType: InputType;
    required: boolean;
    defaultValue: string | number | boolean | string[];
    options?: ParamOption[];
    min?: number;
    max?: number;
    step?: number;
}

type FormValues = Record<string, string | number | boolean | string[]>;

const MOCK_INDICATORS: Indicator[] = [
    { id: '1', name: '受理总量', code: 'JK4816', type: 'normal', unit: '件' },
    { id: '2', name: '满意率分析', code: 'JK4817', type: 'normal', unit: '%' },
    { id: '3', name: '诉求趋势图', code: 'JK5001', type: 'chart', unit: '无' },
    { id: '4', name: '热点诉求研判', code: 'JK3008', type: 'ai_generate', unit: '条' },
];

const INDICATOR_MAP: Record<string, Indicator> = Object.fromEntries(MOCK_INDICATORS.map((item) => [item.code, item]));
const DRAG_SYNC_INTERVAL = 40;

const PARAM_DEFINITIONS: Record<string, ParamDef[]> = {
    JK4816: [
        {
            key: 'timeDimension', label: '时间维度', inputType: 'select', required: true, defaultValue: 'month', options: [
                { label: '日', value: 'day' }, { label: '周', value: 'week' }, { label: '月', value: 'month' }, { label: '年', value: 'year' }
            ]
        },
        {
            key: 'displayFormat', label: '显示格式', inputType: 'select', required: true, defaultValue: 'number', options: [
                { label: '数值', value: 'number' }, { label: '百分比', value: 'percent' }, { label: '同比', value: 'yoy' }, { label: '环比', value: 'mom' }
            ]
        },
        { key: 'decimal', label: '保留小数位', inputType: 'number', required: true, defaultValue: 2, min: 0, max: 4 }
    ],
    JK4817: [
        {
            key: 'timeDimension', label: '时间维度', inputType: 'select', required: true, defaultValue: 'month', options: [
                { label: '日', value: 'day' }, { label: '月', value: 'month' }
            ]
        },
        { key: 'showSymbol', label: '显示百分号', inputType: 'switch', required: false, defaultValue: true }
    ],
    JK5001: [
        {
            key: 'chartType', label: '图表类型', inputType: 'select', required: true, defaultValue: 'line', options: [
                { label: '折线图', value: 'line' }, { label: '柱状图', value: 'bar' }, { label: '饼图', value: 'pie' }
            ]
        },
        { key: 'chartColor', label: '主色调', inputType: 'color', required: false, defaultValue: '#1890ff' },
        { key: 'showLegend', label: '显示图例', inputType: 'switch', required: false, defaultValue: true },
        { key: 'maxItems', label: '最多显示条数', inputType: 'number', required: false, defaultValue: 10, min: 1, max: 50 }
    ],
    JK3008: [
        {
            key: 'modelProvider', label: '模型服务', inputType: 'select', required: true, defaultValue: 'claude', options: [
                { label: 'Claude 3.5 Sonnet', value: 'claude' }, { label: 'GPT-4o', value: 'gpt4o' }, { label: '本地模型 (Qwen)', value: 'local' }
            ]
        },
        {
            key: 'dataSources', label: '关联数据接口', inputType: 'multiselect', required: false, defaultValue: ['api_hot_issues'], options: [
                { label: '诉求热点分布 (api_hot_issues)', value: 'api_hot_issues' },
                { label: '环比/同比对比 (api_compare)', value: 'api_compare' }
            ]
        },
        { key: 'promptTemplate', label: '提示词模板', inputType: 'textarea', required: true, defaultValue: '请根据以下数据分析本季度诉求热点：\n{data}\n\n要求：1.指出排名变化 2.分析可能原因 3.给出建议。' },
        { key: 'temperature', label: '创意度 (Temperature)', inputType: 'number', required: false, defaultValue: 0.3, min: 0, max: 1, step: 0.1 },
        { key: 'maxLength', label: '最大生成字数', inputType: 'number', required: false, defaultValue: 500, min: 100, max: 2000, step: 100 },
        { key: 'reviewRequired', label: '需人工审核', inputType: 'switch', required: false, defaultValue: true }
    ]
};

const TYPE_META: Record<IndicatorType, { label: string; color: string; panelTitle: string; accent: string }> = {
    normal: { label: '基础指标', color: 'blue', panelTitle: '基础指标', accent: '#1677ff' },
    chart: { label: '图表指标', color: 'green', panelTitle: '图表指标', accent: '#52c41a' },
    ai_generate: { label: 'AI 研判', color: 'purple', panelTitle: 'AI 指标', accent: '#722ed1' },
    condition: { label: '条件逻辑', color: 'orange', panelTitle: '条件逻辑', accent: '#fa8c16' },
    date: { label: '日期函数', color: 'cyan', panelTitle: '日期函数', accent: '#13c2c2' },
};

const renderFormControl = (paramDef: ParamDef) => {
    switch (paramDef.inputType) {
        case 'select':
            return <Select options={paramDef.options} />;
        case 'multiselect':
            return <Checkbox.Group options={paramDef.options} className="panel-checkbox-group" />;
        case 'text':
            return <Input />;
        case 'textarea':
            return <TextArea rows={6} placeholder="支持变量插值，如 {data}" />;
        case 'number':
            return <InputNumber min={paramDef.min} max={paramDef.max} step={paramDef.step} style={{ width: '100%' }} />;
        case 'switch':
            return <Switch />;
        case 'color':
            return <Input type="color" style={{ width: '100%', padding: '0 4px', height: '32px' }} />;
        default:
            return <Input />;
    }
};

const App = () => {
    const [form] = Form.useForm<FormValues>();
    const [messageApi, contextHolder] = message.useMessage();
    const [activeTag, setActiveTag] = useState<TagData | null>(null);
    const [draggingIndicator, setDraggingIndicator] = useState<Indicator | null>(null);
    const [trackingDropPoint, setTrackingDropPoint] = useState<DropPointPayload | null>(null);
    const [dropActive, setDropActive] = useState(false);
    const [dropBlocked, setDropBlocked] = useState(false);
    const [inserting, setInserting] = useState(false);
    const [syncing, setSyncing] = useState(false);
    const [syncDone, setSyncDone] = useState(false);
    const [currentParamsDef, setCurrentParamsDef] = useState<ParamDef[]>([]);
    const [rawTemplate, setRawTemplate] = useState('');
    const [importSource, setImportSource] = useState('{{JK4816.get("month")}}\n{{put("JK5001",data("api_hot_issues"))}}');
    const [knownTags, setKnownTags] = useState<TagData[]>([]);
    const [rawModalOpen, setRawModalOpen] = useState(false);
    const [importModalOpen, setImportModalOpen] = useState(false);
    const [indicatorKeyword, setIndicatorKeyword] = useState('');
    const [pendingConvertAction, setPendingConvertAction] = useState<ConvertAction>('export');

    const activeTagRef = useRef<TagData | null>(null);
    const lastDragSyncRef = useRef(0);

    const clearDragTracking = useCallback(() => {
        setDraggingIndicator(null);
        setTrackingDropPoint(null);
        setDropActive(false);
        setDropBlocked(false);
        lastDragSyncRef.current = 0;
    }, []);

    const resetSelection = useCallback(() => {
        activeTagRef.current = null;
        setActiveTag(null);
        setCurrentParamsDef([]);
        form.resetFields();
        setSyncDone(false);
    }, [form]);

    const handleInsertDone = useCallback((data: TagData) => {
        setInserting(false);
        clearDragTracking();
        messageApi.success(`已插入「${INDICATOR_MAP[data.code]?.name ?? data.code}」指标标签`);
    }, [clearDragTracking, messageApi]);

    const handleTagSelected = useCallback((tagData: TagData) => {
        const indicator = INDICATOR_MAP[tagData.code];
        const schema = PARAM_DEFINITIONS[tagData.code] || [];
        const savedValues = (tagData.paramValues || {}) as FormValues;
        const initialValues: FormValues = {};

        schema.forEach((def) => {
            const value = savedValues[def.key];
            initialValues[def.key] = value !== undefined ? value : def.defaultValue;
        });

        activeTagRef.current = {
            ...tagData,
            name: tagData.name || indicator?.name || tagData.code,
            type: tagData.type || indicator?.type || 'normal',
        };
        setActiveTag(activeTagRef.current);
        setCurrentParamsDef(schema);
        form.setFieldsValue(initialValues);
        setSyncDone(false);
    }, [form]);

    const handleUpdateDone = useCallback((data: TagData) => {
        setSyncing(false);
        setSyncDone(true);

        const updated = {
            ...(activeTagRef.current || data),
            ...data,
        };

        activeTagRef.current = updated;
        setActiveTag(updated);
        messageApi.success('参数已同步至文档标签');
        setTimeout(() => setSyncDone(false), 1800);
    }, [messageApi]);

    const handleRemoveDone = useCallback(() => {
        messageApi.success('已删除当前标签');
        resetSelection();
    }, [messageApi, resetSelection]);

    const handleAllTags = useCallback((tags: TagData[]) => {
        setKnownTags(tags);
        messageApi.success(`已读取 ${tags.length} 个标签`);
    }, [messageApi]);

    const handleConvertDone = useCallback((data: { content?: string; tags?: TagData[]; inserted?: TagData[] }) => {
        if (data.tags) {
            setKnownTags(data.tags);
        }

        if (typeof data.content === 'string') {
            setRawTemplate(data.content);
            setRawModalOpen(true);

            if (pendingConvertAction === 'preview') {
                messageApi.success('预览前模板转换完成，可继续对接后端预览接口');
            } else if (pendingConvertAction === 'save') {
                messageApi.success('保存前模板转换完成，可继续对接后端保存接口');
            } else {
                messageApi.success('已生成原始模板语法');
            }
            return;
        }

        if (data.inserted) {
            messageApi.success(`已根据原始语法插入 ${data.inserted.length} 个标签`);
            setImportModalOpen(false);
        }
    }, [messageApi, pendingConvertAction]);

    const handlePluginError = useCallback((error: PluginError) => {
        setInserting(false);
        setSyncing(false);
        clearDragTracking();
        messageApi.error(`${error.action}: ${error.message}`);
        if (error.detail) {
            console.warn('[PluginError]', error.detail);
        }
    }, [clearDragTracking, messageApi]);

    const { initConnector, send, isReady } = useConnector({
        onTagSelected: handleTagSelected,
        onTagDeselected: resetSelection,
        onInsertDone: handleInsertDone,
        onUpdateDone: handleUpdateDone,
        onRemoveDone: handleRemoveDone,
        onAllTags: handleAllTags,
        onConvertDone: handleConvertDone,
        onError: handlePluginError,
    });

    const filteredIndicators = useMemo(() => {
        const keyword = indicatorKeyword.trim().toLowerCase();
        if (!keyword) return MOCK_INDICATORS;
        return MOCK_INDICATORS.filter((item) =>
            item.name.toLowerCase().includes(keyword) ||
            item.code.toLowerCase().includes(keyword) ||
            TYPE_META[item.type].label.toLowerCase().includes(keyword)
        );
    }, [indicatorKeyword]);

    const groupedIndicators = useMemo(() => {
        return (['normal', 'chart', 'ai_generate'] as IndicatorType[]).map((type) => ({
            type,
            items: filteredIndicators.filter((item) => item.type === type),
        })).filter((group) => group.items.length > 0);
    }, [filteredIndicators]);

    const currentRawExpression = useMemo(() => {
        if (activeTag?.rawExpression) {
            return activeTag.rawExpression;
        }

        if (!activeTag) {
            return '未选中标签';
        }

        const params = activeTag.paramValues || {};
        if (activeTag.type === 'chart') {
            return `{{put("${activeTag.code}",data("${String(params.dataSource || '')}"))}}`;
        }

        return `{{${activeTag.code}.get("${String(activeTag.field || params.field || params.timeDimension || 'value')}")}}`;
    }, [activeTag]);

    const handleInsert = (item: Indicator) => {
        if (!isReady) {
            messageApi.warning('插件尚未就绪，请稍候');
            return;
        }

        setInserting(true);
        send('insertIndicator', {
            code: item.code,
            name: item.name,
            type: item.type,
            field: null,
            paramValues: {},
        });
    };

    const handleDragStart = (event: React.DragEvent<HTMLElement>, item: Indicator) => {
        event.dataTransfer.effectAllowed = 'copy';
        event.dataTransfer.setData('text/plain', item.code);
        
        // 创建一个透明的空节点作为拖拽图像，彻底消除任何浏览器的默认占位图（如灰色小圆球）
        const dragIcon = document.createElement('div');
        dragIcon.style.width = '1px';
        dragIcon.style.height = '1px';
        dragIcon.style.opacity = '0';
        document.body.appendChild(dragIcon);
        event.dataTransfer.setDragImage(dragIcon, 0, 0);
        
        // 拖拽启动后立即移除节点，避免污染 DOM
        setTimeout(() => {
            if (dragIcon.parentNode) {
                document.body.removeChild(dragIcon);
            }
        }, 0);

        setDraggingIndicator(item);
        setTrackingDropPoint(null);
        setDropBlocked(!isReady);
        setDropActive(false);
    };

    const handleDragEnd = () => {
        clearDragTracking();
    };

    const buildDropPoint = useCallback((event: React.DragEvent<HTMLDivElement>): DropPointPayload => {
        const canvasRect = event.currentTarget.getBoundingClientRect();

        return {
            clientX: event.clientX,
            clientY: event.clientY,
            editorLeft: canvasRect.left,
            editorTop: canvasRect.top,
            editorWidth: canvasRect.width,
            editorHeight: canvasRect.height,
            // 恢复直接计算，准星将与鼠标绝对重合
            relativeX: canvasRect.width ? (event.clientX - canvasRect.left) / canvasRect.width : 0.5,
            relativeY: canvasRect.height ? (event.clientY - canvasRect.top) / canvasRect.height : 0.5,
        };
    }, []);

    const syncDropPosition = useCallback((nextPoint: DropPointPayload) => {
        const now = Date.now();
        if (now - lastDragSyncRef.current < DRAG_SYNC_INTERVAL) {
            return;
        }

        lastDragSyncRef.current = now;
        setTrackingDropPoint(nextPoint);
        send('updateDropPosition', nextPoint);
    }, [send]);

    const syncDropPositionImmediately = useCallback((nextPoint: DropPointPayload) => {
        lastDragSyncRef.current = Date.now();
        setTrackingDropPoint(nextPoint);
        send('updateDropPosition', nextPoint);
    }, [send]);

    const buildIndicatorPayload = useCallback((item: Indicator) => ({
        code: item.code,
        name: item.name,
        type: item.type,
        field: null,
        paramValues: {},
    }), []);

    const handleInsertByTrackedPoint = useCallback((item: Indicator) => {
        setInserting(true);
        send('insertIndicatorAtTrackedPoint', {
            indicator: buildIndicatorPayload(item),
        });
    }, [buildIndicatorPayload, send]);

    const isDropPointChanged = useCallback((current: DropPointPayload | null, next: DropPointPayload) => {
        if (!current) {
            return true;
        }

        // 阈值调低一点，让光标跟随更平滑（约 2px 精度）
        return Math.abs(current.relativeX - next.relativeX) > 0.002 ||
            Math.abs(current.relativeY - next.relativeY) > 0.002;
    }, []);

    const handleEditorDragOver = (event: React.DragEvent<HTMLDivElement>) => {
        event.preventDefault();
        if (!draggingIndicator) return;

        if (dropBlocked) {
            event.dataTransfer.dropEffect = 'none';
            setDropActive(false);
            return;
        }

        event.dataTransfer.dropEffect = 'copy';
        setDropActive(true);

        const nextPoint = buildDropPoint(event);
        if (isDropPointChanged(trackingDropPoint, nextPoint)) {
            syncDropPosition(nextPoint);
        }
    };

    const handleEditorDragLeave = (event: React.DragEvent<HTMLDivElement>) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
            setDropActive(false);
        }
    };

    const handleEditorDrop = (event: React.DragEvent<HTMLDivElement>) => {
        event.preventDefault();
        const item = draggingIndicator;

        setDropActive(false);

        if (!item || dropBlocked) {
            return;
        }

        const dropPoint = buildDropPoint(event);
        syncDropPositionImmediately(dropPoint);
        handleInsertByTrackedPoint(item);
    };

    const handleSave = async () => {
        if (!activeTag) return;

        try {
            const values = await form.validateFields();
            const activeIndicator = INDICATOR_MAP[activeTag.code];
            setSyncing(true);
            send('updateParams', {
                ...activeTag,
                name: activeIndicator?.name || activeTag.name,
                type: activeIndicator?.type || activeTag.type,
                field: activeTag.field,
                paramValues: values,
            });
        } catch (error) {
            console.warn('[App] 表单校验失败:', error);
        }
    };

    const triggerConvert = (action: ConvertAction) => {
        setPendingConvertAction(action);
        send('convertToRaw');
    };

    const handleImportRaw = () => {
        send('convertToVisual', {
            content: importSource,
            indicatorMap: INDICATOR_MAP,
        });
    };

    const handleGetDocTags = () => {
        send('getDocTags');
    };

    const handleRemoveCurrent = () => {
        if (!activeTag) return;
        send('removeIndicator', {
            uid: activeTag.uid,
            internalId: activeTag.internalId,
        });
    };

    const activeIndicator = activeTag ? INDICATOR_MAP[activeTag.code] : null;
    const selectedMeta = activeIndicator ? TYPE_META[activeIndicator.type] : null;

    return (
        <Layout className="editor-shell">
            {contextHolder}

            <Header className="editor-header">
                <div className="editor-header__brand">
                    <div className="editor-header__brand-mark">
                        <BarsOutlined />
                    </div>
                    <div className="editor-header__brand-copy">
                        <Title level={4} className="editor-header__title">
                            制式报告模板编辑器
                        </Title>
                        <div className="editor-header__meta">
                            <Text className="editor-header__subtitle">产品前端负责交互布局，插件仅负责文档操作</Text>
                            <Badge
                                className="editor-header__status"
                                status={isReady ? 'success' : 'processing'}
                                text={<Text className="editor-header__status-text">{isReady ? '插件已就绪' : '插件连接中…'}</Text>}
                            />
                        </div>
                    </div>
                </div>

                <div className="editor-header__actions">
                    <div className="editor-toolbar__group editor-toolbar__group--actions">
                        <Button icon={<DatabaseOutlined />} onClick={handleGetDocTags} disabled={!isReady}>
                            读取标签
                        </Button>
                        <Button icon={<ReloadOutlined />} onClick={() => setImportModalOpen(true)} disabled={!isReady}>
                            导入模板
                        </Button>
                        <Button icon={<EyeOutlined />} type="default" onClick={() => triggerConvert('preview')} disabled={!isReady}>
                            预览报告
                        </Button>
                        <Button icon={<SaveOutlined />} type="primary" onClick={() => triggerConvert('save')} disabled={!isReady}>
                            保存模板
                        </Button>
                    </div>
                </div>
            </Header>

            <Layout className="editor-layout">
                <Sider width={280} theme="light" className="indicator-panel">
                    <div className="indicator-panel__header">
                        <Space align="center">
                            <BuildOutlined className="indicator-panel__icon" />
                            <Text strong className="indicator-panel__title">指标库面板</Text>
                        </Space>
                        <Text className="indicator-panel__hint">搜索、分类查看并插入文档标签</Text>
                    </div>

                    <div className="indicator-panel__search">
                        <Search
                            allowClear
                            placeholder="搜索指标名称 / 指标编码"
                            prefix={<SearchOutlined />}
                            value={indicatorKeyword}
                            onChange={(event) => setIndicatorKeyword(event.target.value)}
                        />
                    </div>

                    <div className="indicator-panel__stats">
                        <div className="indicator-stat">
                            <span className="indicator-stat__value">{filteredIndicators.length}</span>
                            <span className="indicator-stat__label">可见指标</span>
                        </div>
                        <div className="indicator-stat">
                            <span className="indicator-stat__value">{groupedIndicators.length}</span>
                            <span className="indicator-stat__label">分类分组</span>
                        </div>
                    </div>

                    <div className="indicator-panel__body">
                        {groupedIndicators.length > 0 ? groupedIndicators.map(({ type, items }) => (
                            <section key={type} className="indicator-section">
                                <div className="indicator-section__header">
                                    <span>{TYPE_META[type].panelTitle}</span>
                                    <Tag color={TYPE_META[type].color}>{items.length}</Tag>
                                </div>

                                <List
                                    dataSource={items}
                                    split={false}
                                    renderItem={(item) => (
                                        <List.Item className="indicator-list-item">
                                            <Card
                                                size="small"
                                                hoverable
                                                className="indicator-card"
                                                bodyStyle={{ padding: 12 }}
                                                draggable
                                                onDragStart={(event) => handleDragStart(event, item)}
                                                onDragEnd={handleDragEnd}
                                                onClick={() => handleInsert(item)}
                                            >
                                                <div className="indicator-card__row">
                                                    <div className="indicator-card__main">
                                                        <span className="indicator-card__mark" style={{ color: TYPE_META[item.type].accent }}>
                                                            {inserting ? <SyncOutlined spin /> : <TagOutlined />}
                                                        </span>
                                                        <div className="indicator-card__copy">
                                                            <Text strong className="indicator-card__name">{item.name}</Text>
                                                            <Text type="secondary" className="indicator-card__code">{item.code}</Text>
                                                        </div>
                                                    </div>
                                                    <Tag bordered={false} color={TYPE_META[item.type].color} className="indicator-card__tag">
                                                        {TYPE_META[item.type].label}
                                                    </Tag>
                                                </div>
                                                {/* <div className="indicator-card__foot">
                                                    <Button type="link" size="small" className="indicator-card__action" onClick={(event) => {
                                                        event.stopPropagation();
                                                        handleInsert(item);
                                                    }}>
                                                        插入
                                                    </Button>
                                                </div> */}
                                            </Card>
                                        </List.Item>
                                    )}
                                />
                            </section>
                        )) : (
                            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="未找到匹配指标" className="indicator-panel__empty" />
                        )}
                    </div>
                </Sider>

                <Content className="editor-content">
                    <div className="editor-content__canvas">
                        <div className="editor-content__canvas-inner">
                            <Editor onReady={initConnector} />
                        </div>
                        <div
                            className={[
                                'editor-content__drop-layer',
                                draggingIndicator ? 'editor-content__drop-layer--visible' : '',
                                dropActive ? 'editor-content__drop-layer--active' : '',
                                dropBlocked ? 'editor-content__drop-layer--blocked' : '',
                            ].filter(Boolean).join(' ')}
                            onDragOver={handleEditorDragOver}
                            onDragLeave={handleEditorDragLeave}
                            onDrop={handleEditorDrop}
                        >
                            {draggingIndicator && (
                                <>
                                    {trackingDropPoint && (
                                        <>
                                            {/* 十字准星线 */}
                                            <div
                                                className="editor-content__crosshair-h"
                                                style={{ top: trackingDropPoint.clientY - trackingDropPoint.editorTop }}
                                            />
                                            <div
                                                className="editor-content__crosshair-v"
                                                style={{ left: trackingDropPoint.clientX - trackingDropPoint.editorLeft }}
                                            />
                                            <div
                                                className="editor-content__crosshair-center"
                                                style={{
                                                    left: trackingDropPoint.clientX - trackingDropPoint.editorLeft,
                                                    top: trackingDropPoint.clientY - trackingDropPoint.editorTop
                                                }}
                                            />
                                            {/* 跟随标签预览 */}
                                            <div
                                                className="editor-content__drag-preview"
                                                style={{
                                                    left: trackingDropPoint.clientX - trackingDropPoint.editorLeft,
                                                    top: trackingDropPoint.clientY - trackingDropPoint.editorTop
                                                }}
                                            >
                                                {draggingIndicator.name}
                                            </div>
                                        </>
                                    )}
                                </>
                            )}
                        </div>
                    </div>
                </Content>

                <Sider width={340} theme="light" className="config-panel">
                    <div className="config-panel__header">
                        <Space align="center">
                            <SettingOutlined className="config-panel__icon" />
                            <Text strong className="config-panel__title">参数配置面板</Text>
                        </Space>
                        <Text className="config-panel__hint">按标签联动表单、表达式与调试信息</Text>
                    </div>

                    {activeTag && activeIndicator && selectedMeta ? (
                        <>
                            <Card className="config-panel__summary" bodyStyle={{ padding: 14 }}>
                                <Space direction="vertical" size={8} style={{ width: '100%' }}>
                                    <Space align="center">
                                        <CheckCircleOutlined style={{ color: selectedMeta.accent }} />
                                        <Text strong>{activeIndicator.name}</Text>
                                        <Tag color={selectedMeta.color}>{activeIndicator.code}</Tag>
                                    </Space>
                                    <Text type="secondary">
                                        当前选中标签已与右侧面板联动，参数保存后将回写到文档 Tag 元数据。
                                    </Text>
                                </Space>
                            </Card>

                            <Tabs
                                defaultActiveKey="params"
                                className="config-panel__tabs"
                                items={[
                                    {
                                        key: 'params',
                                        label: '参数配置',
                                        children: (
                                            <Form form={form} layout="vertical" size="small" onFinish={handleSave}>
                                                {currentParamsDef.length > 0 ? currentParamsDef.map((paramDef) => (
                                                    <Form.Item
                                                        key={paramDef.key}
                                                        label={paramDef.label}
                                                        name={paramDef.key}
                                                        valuePropName={paramDef.inputType === 'switch' ? 'checked' : 'value'}
                                                        rules={[{ required: paramDef.required, message: `请填写/选择${paramDef.label}` }]}
                                                    >
                                                        {renderFormControl(paramDef)}
                                                    </Form.Item>
                                                )) : (
                                                    <Empty description="该指标暂无配置参数" style={{ margin: '40px 0' }} />
                                                )}

                                                <Divider style={{ margin: '12px 0 16px' }} />

                                                <Space direction="vertical" style={{ width: '100%' }}>
                                                    <Button
                                                        type="primary"
                                                        htmlType="submit"
                                                        block
                                                        loading={syncing}
                                                        icon={syncDone ? <CheckOutlined /> : <SyncOutlined />}
                                                        style={syncDone ? { background: '#52c41a', borderColor: '#52c41a' } : {}}
                                                    >
                                                        {syncing ? '同步中…' : syncDone ? '已同步' : '保存配置'}
                                                    </Button>
                                                    <Text type="secondary" className="config-panel__inline-tip">
                                                        仅回写 `paramValues`，不修改文档正文标签文本。
                                                    </Text>
                                                </Space>
                                            </Form>
                                        ),
                                    },
                                    {
                                        key: 'expression',
                                        label: '模板语法',
                                        children: (
                                            <div className="config-panel__code-wrap">
                                                <Text className="config-panel__block-title">当前标签模板表达式</Text>
                                                <pre className="config-panel__code">{currentRawExpression}</pre>
                                                <Space direction="vertical" style={{ width: '100%' }}>
                                                    <Button icon={<CodeOutlined />} block onClick={() => triggerConvert('export')}>
                                                        导出当前文档模板语法
                                                    </Button>
                                                    <Button icon={<ReloadOutlined />} block onClick={() => setImportModalOpen(true)}>
                                                        从原始语法恢复标签
                                                    </Button>
                                                </Space>
                                            </div>
                                        ),
                                    },
                                    {
                                        key: 'meta',
                                        label: '标签信息',
                                        children: (
                                            <div className="config-panel__meta">
                                                <Text className="config-panel__block-title">当前标签元数据</Text>
                                                <pre className="config-panel__code">{JSON.stringify(activeTag, null, 2)}</pre>
                                                <Button danger block icon={<DeleteOutlined />} onClick={handleRemoveCurrent}>
                                                    删除当前标签
                                                </Button>
                                            </div>
                                        ),
                                    },
                                ]}
                            />
                        </>
                    ) : (
                        <>
                            <Empty
                                image={Empty.PRESENTED_IMAGE_SIMPLE}
                                description={(
                                    <Text type="secondary" style={{ fontSize: 12 }}>
                                        点击文档中的指标标签
                                        <br />
                                        即可在此查看参数配置与模板语法
                                    </Text>
                                )}
                                className="config-panel__empty"
                            />

                            <Card className="config-panel__placeholder" bodyStyle={{ padding: 14 }}>
                                <Text className="config-panel__block-title">联调快照</Text>
                                <pre className="config-panel__code">
                                    {knownTags.length > 0 ? JSON.stringify(knownTags, null, 2) : '当前还没有读取到文档标签快照。'}
                                </pre>
                            </Card>
                        </>
                    )}
                </Sider>
            </Layout>

            <Modal
                title={
                    pendingConvertAction === 'preview'
                        ? '预览前模板语法'
                        : pendingConvertAction === 'save'
                            ? '保存前模板语法'
                            : '原始模板语法'
                }
                open={rawModalOpen}
                onCancel={() => setRawModalOpen(false)}
                footer={null}
                width={760}
            >
                <TextArea rows={12} value={rawTemplate} readOnly />
            </Modal>

            <Modal
                title="导入原始模板语法"
                open={importModalOpen}
                onCancel={() => setImportModalOpen(false)}
                onOk={handleImportRaw}
                okText="恢复为标签"
                width={760}
            >
                <Text type="secondary" style={{ display: 'block', marginBottom: 12 }}>
                    当前实现会按表达式顺序插入可视化标签，便于联调原始模板和编辑态标签之间的互转。
                </Text>
                <TextArea rows={12} value={importSource} onChange={(event) => setImportSource(event.target.value)} />
            </Modal>
        </Layout>
    );
};

export default App;
