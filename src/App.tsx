import { useState, useCallback, useRef } from 'react';
import {
    Layout, Card, List, Tag, Empty, Typography,
    Form, Select, InputNumber, Input, Switch, Checkbox, Button, Divider, Badge, Space, message, Modal
} from 'antd';
import {
    BuildOutlined, SettingOutlined, CheckCircleOutlined,
    TagOutlined, SyncOutlined, CheckOutlined, DeleteOutlined,
    CodeOutlined, ReloadOutlined, DatabaseOutlined
} from '@ant-design/icons';
import Editor from './components/Editor';
import { useConnector, type TagData, type PluginError, type IndicatorType } from './hooks/useConnector';
import './App.css';

const { Header, Sider, Content } = Layout;
const { Title, Text } = Typography;
const { TextArea } = Input;

interface Indicator {
    id: string;
    name: string;
    code: string;
    type: IndicatorType;
    unit: string;
}

type InputType = 'select' | 'multiselect' | 'text' | 'textarea' | 'number' | 'switch' | 'color';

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

const renderFormControl = (paramDef: ParamDef) => {
    switch (paramDef.inputType) {
        case 'select':
            return <Select options={paramDef.options} />;
        case 'multiselect':
            return <Checkbox.Group options={paramDef.options} style={{ display: 'flex', flexDirection: 'column', gap: '8px' }} />;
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
    const [inserting, setInserting] = useState(false);
    const [syncing, setSyncing] = useState(false);
    const [syncDone, setSyncDone] = useState(false);
    const [currentParamsDef, setCurrentParamsDef] = useState<ParamDef[]>([]);
    const [rawTemplate, setRawTemplate] = useState('');
    const [importSource, setImportSource] = useState('{{JK4816.get("month")}}\n{{put("JK5001",data("api_hot_issues"))}}');
    const [knownTags, setKnownTags] = useState<TagData[]>([]);
    const [rawModalOpen, setRawModalOpen] = useState(false);
    const [importModalOpen, setImportModalOpen] = useState(false);

    const activeTagRef = useRef<TagData | null>(null);

    const resetSelection = useCallback(() => {
        activeTagRef.current = null;
        setActiveTag(null);
        setCurrentParamsDef([]);
        form.resetFields();
        setSyncDone(false);
    }, [form]);

    const handleInsertDone = useCallback((data: TagData) => {
        setInserting(false);
        messageApi.success(`已插入「${INDICATOR_MAP[data.code]?.name ?? data.code}」指标标签`);
    }, [messageApi]);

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
        setTimeout(() => setSyncDone(false), 2000);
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
            messageApi.success('已生成原始模板语法');
            return;
        }
        if (data.inserted) {
            messageApi.success(`已根据原始语法插入 ${data.inserted.length} 个标签`);
            setImportModalOpen(false);
        }
    }, [messageApi]);

    const handlePluginError = useCallback((error: PluginError) => {
        setInserting(false);
        setSyncing(false);
        messageApi.error(`${error.action}: ${error.message}`);
        if (error.detail) {
            console.warn('[PluginError]', error.detail);
        }
    }, [messageApi]);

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

    const handleExportRaw = () => {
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

    return (
        <Layout style={{ height: '100vh' }}>
            {contextHolder}
            <Header style={{ background: '#001529', display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 20px', gap: 14 }}>
                <Space size={16}>
                    <Title level={4} style={{ color: '#fff', margin: 0 }}>
                        数据研判分析系统 — 模板编辑器
                    </Title>
                    <Badge
                        status={isReady ? 'success' : 'processing'}
                        text={<Text style={{ color: isReady ? '#73d13d' : '#faad14', fontSize: 12 }}>{isReady ? '插件已就绪' : '插件连接中…'}</Text>}
                    />
                </Space>

                <Space>
                    <Button icon={<DatabaseOutlined />} onClick={handleGetDocTags} disabled={!isReady}>
                        读取标签
                    </Button>
                    <Button icon={<CodeOutlined />} onClick={handleExportRaw} disabled={!isReady}>
                        导出模板语法
                    </Button>
                    <Button icon={<ReloadOutlined />} onClick={() => setImportModalOpen(true)} disabled={!isReady}>
                        导入模板语法
                    </Button>
                </Space>
            </Header>

            <Layout style={{ flex: 1, overflow: 'hidden' }}>
                <Sider width={260} theme="light" style={{ borderRight: '1px solid #f0f0f0', padding: '16px 12px', overflowY: 'auto' }}>
                    <Space align="center" style={{ marginBottom: 4 }}>
                        <BuildOutlined style={{ color: '#1677ff' }} />
                        <Text strong>指标库</Text>
                    </Space>
                    <Text type="secondary" style={{ fontSize: 12, display: 'block', marginBottom: 16 }}>点击指标插入至文档光标处</Text>

                    {(['normal', 'chart', 'ai_generate'] as IndicatorType[]).map((type) => {
                        const items = MOCK_INDICATORS.filter((item) => item.type === type);
                        if (items.length === 0) return null;

                        let typeName = '基础指标';
                        if (type === 'chart') typeName = '图表指标';
                        if (type === 'ai_generate') typeName = 'AI 研判';

                        return (
                            <div key={type}>
                                <Divider orientation="left" plain style={{ fontSize: 11, color: '#999', margin: '8px 0' }}>{typeName}</Divider>
                                <List
                                    dataSource={items}
                                    renderItem={(item) => (
                                        <List.Item style={{ padding: '4px 0', cursor: 'pointer' }} onMouseDown={(event) => event.preventDefault()}>
                                            <Card size="small" hoverable style={{ width: '100%', transition: 'box-shadow 0.2s' }} bodyStyle={{ padding: '8px 12px' }} onClick={() => handleInsert(item)}>
                                                <Space>
                                                    {inserting
                                                        ? <SyncOutlined spin style={{ color: '#1677ff' }} />
                                                        : <TagOutlined style={{ color: type === 'ai_generate' ? '#722ed1' : type === 'chart' ? '#52c41a' : '#1677ff' }} />
                                                    }
                                                    <Text strong style={{ fontSize: 13 }}>{item.name}</Text>
                                                </Space>
                                                <div style={{ marginTop: 2 }}>
                                                    <Text type="secondary" style={{ fontSize: 11 }}>{item.code}</Text>
                                                </div>
                                            </Card>
                                        </List.Item>
                                    )}
                                />
                            </div>
                        );
                    })}
                </Sider>

                <Content style={{ position: 'relative', overflow: 'hidden' }}>
                    <Editor onReady={initConnector} />
                </Content>

                <Sider width={360} theme="light" style={{ borderLeft: '1px solid #f0f0f0', padding: '16px', overflowY: 'auto' }}>
                    <Space align="center" style={{ marginBottom: 16 }}>
                        <SettingOutlined style={{ color: '#1677ff' }} />
                        <Text strong>参数配置</Text>
                    </Space>

                    {activeTag && activeIndicator ? (
                        <>
                            <Card size="small" style={{ marginBottom: 16, background: '#f6ffed', borderColor: '#b7eb8f' }} bodyStyle={{ padding: '10px 12px' }}>
                                <Space>
                                    <CheckCircleOutlined style={{ color: '#52c41a' }} />
                                    <Text strong style={{ fontSize: 13 }}>{activeIndicator.name}</Text>
                                    <Tag color={activeIndicator.type === 'ai_generate' ? 'purple' : activeIndicator.type === 'chart' ? 'green' : 'blue'} style={{ margin: 0 }}>
                                        {activeIndicator.code}
                                    </Tag>
                                </Space>
                            </Card>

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

                                <Divider style={{ margin: '16px 0' }} />

                                <Space direction="vertical" style={{ width: '100%' }}>
                                    <Button
                                        type="primary"
                                        htmlType="submit"
                                        block
                                        loading={syncing}
                                        icon={syncDone ? <CheckOutlined /> : <SyncOutlined />}
                                        style={syncDone ? { background: '#52c41a', borderColor: '#52c41a' } : {}}
                                    >
                                        {syncing ? '同步中…' : syncDone ? '已同步' : '同步至文档'}
                                    </Button>
                                    <Button danger block icon={<DeleteOutlined />} onClick={handleRemoveCurrent}>
                                        删除当前标签
                                    </Button>
                                </Space>
                            </Form>

                            <Card size="small" style={{ marginTop: 16, background: '#fafafa', fontSize: 11 }} bodyStyle={{ padding: '8px 10px' }}>
                                <Text type="secondary" style={{ fontSize: 10, display: 'block', marginBottom: 4 }}>当前标签元数据：</Text>
                                <pre style={{ margin: 0, fontSize: 10, color: '#666', whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>
                                    {JSON.stringify(activeTag, null, 2)}
                                </pre>
                            </Card>
                        </>
                    ) : (
                        <>
                            <Empty
                                image={Empty.PRESENTED_IMAGE_SIMPLE}
                                description={<Text type="secondary" style={{ fontSize: 12 }}>点击文档中的指标标签<br />即可在此配置参数</Text>}
                                style={{ marginTop: 80 }}
                            />

                            {knownTags.length > 0 && (
                                <Card size="small" style={{ marginTop: 24 }} title={`文档标签快照 (${knownTags.length})`}>
                                    <pre style={{ margin: 0, fontSize: 10, whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>
                                        {JSON.stringify(knownTags, null, 2)}
                                    </pre>
                                </Card>
                            )}
                        </>
                    )}
                </Sider>
            </Layout>

            <Modal
                title="原始模板语法"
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
                    当前实现会按表达式顺序插入可视化标签，供插件协议和样式联调使用。
                </Text>
                <TextArea rows={12} value={importSource} onChange={(event) => setImportSource(event.target.value)} />
            </Modal>
        </Layout>
    );
};

export default App;
