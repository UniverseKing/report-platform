import { useState, useCallback, useRef } from 'react';
import {
    Layout, Card, List, Tag, Empty, Typography,
    Form, Select, InputNumber, Input, Switch, Checkbox, Button, Divider, Badge, Space, message
} from 'antd';
import {
    BuildOutlined, SettingOutlined, CheckCircleOutlined,
    TagOutlined, SyncOutlined, CheckOutlined
} from '@ant-design/icons';
import Editor from './components/Editor';
import { useConnector } from './hooks/useConnector';
import './App.css';

const { Header, Sider, Content } = Layout;
const { Title, Text } = Typography;
const { TextArea } = Input;

// 模拟从后端获取的指标库数据
const MOCK_INDICATORS = [
    { id: '1', name: '受理总量', code: 'JK4816', type: 'normal', unit: '件' },
    { id: '2', name: '满意率分析', code: 'JK4817', type: 'normal', unit: '%' },
    { id: '3', name: '诉求趋势图', code: 'JK5001', type: 'chart', unit: '无' },
    { id: '4', name: '热点诉求研判', code: 'JK3008', type: 'ai_generate', unit: '条' },
];

const INDICATOR_MAP = Object.fromEntries(MOCK_INDICATORS.map(i => [i.code, i]));

// 模拟从后端获取的参数定义 (JSON Schema)
const PARAM_DEFINITIONS = {
    // 1. 普通数值指标配置
    'JK4816': [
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
    'JK4817': [
        {
            key: 'timeDimension', label: '时间维度', inputType: 'select', required: true, defaultValue: 'month', options: [
                { label: '日', value: 'day' }, { label: '月', value: 'month' }
            ]
        },
        { key: 'showSymbol', label: '显示百分号', inputType: 'switch', required: false, defaultValue: true }
    ],
    // 2. 图表类指标配置
    'JK5001': [
        {
            key: 'chartType', label: '图表类型', inputType: 'select', required: true, defaultValue: 'line', options: [
                { label: '折线图', value: 'line' }, { label: '柱状图', value: 'bar' }, { label: '饼图', value: 'pie' }
            ]
        },
        { key: 'chartColor', label: '主色调', inputType: 'color', required: false, defaultValue: '#1890ff' },
        { key: 'showLegend', label: '显示图例', inputType: 'switch', required: false, defaultValue: true },
        { key: 'maxItems', label: '最多显示条数', inputType: 'number', required: false, defaultValue: 10, min: 1, max: 50 }
    ],
    // 3. AI 生成类指标配置
    'JK3008': [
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

// 动态渲染表单控件的工厂函数
const renderFormControl = (paramDef) => {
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
            // 简单用 Input type="color" 模拟色板
            return <Input type="color" style={{ width: '100%', padding: '0 4px', height: '32px' }} />;
        default:
            return <Input />;
    }
};

const App = () => {
    const [form] = Form.useForm();

    const [activeTag, setActiveTag] = useState(null);
    const [inserting, setInserting] = useState(false);
    const [syncing, setSyncing] = useState(false);
    const [syncDone, setSyncDone] = useState(false);
    const [currentParamsDef, setCurrentParamsDef] = useState([]);

    const activeTagRef = useRef(null);

    const handleInsertConfirmed = useCallback((data) => {
        console.log("🎉 [App] 插入确认:", data);
        setInserting(false);
        message.success(`已插入「${INDICATOR_MAP[data.code]?.name ?? data.code}」指标标签`);
    }, []);

    const handleTagSelected = useCallback((tagData) => {
        console.log("🏷️ [App] 标签选中:", tagData);
        activeTagRef.current = tagData;
        setActiveTag(tagData);

        // 1. 获取该指标的参数定义
        const schema = PARAM_DEFINITIONS[tagData.code] || [];
        setCurrentParamsDef(schema);

        // 2. 计算初始表单值：已有配置 config > 参数默认值 defaultValue
        const savedConfig = tagData.config || {};
        const initialValues = {};
        schema.forEach(def => {
            initialValues[def.key] = savedConfig[def.key] !== undefined ? savedConfig[def.key] : def.defaultValue;
        });

        form.setFieldsValue(initialValues);
        setSyncDone(false);
    }, [form]);

    const handleTagDeselected = useCallback(() => {
        activeTagRef.current = null;
        setActiveTag(null);
        setCurrentParamsDef([]);
        form.resetFields();
        setSyncDone(false);
    }, [form]);

    const handleUpdateConfirmed = useCallback((data) => {
        console.log("✅ [App] 更新确认:", data);
        setSyncing(false);
        setSyncDone(true);

        const updated = {
            ...activeTagRef.current,
            tag: data.tag,
            config: data.config,
        };
        activeTagRef.current = updated;
        setActiveTag(updated);

        message.success('参数已同步至文档标签 ✓');
        setTimeout(() => setSyncDone(false), 2000);
    }, []);

    const { initConnector, send, isReady } = useConnector({
        onTagSelected: handleTagSelected,
        onTagDeselected: handleTagDeselected,
        onInsertConfirmed: handleInsertConfirmed,
        onUpdateConfirmed: handleUpdateConfirmed,
    });

    const handleInsert = (item) => {
        if (!isReady) {
            message.warning('插件尚未就绪，请稍候');
            return;
        }
        setInserting(true);
        send('insertIndicator', { code: item.code, name: item.name, type: item.type });
        setTimeout(() => setInserting(false), 3000);
    };

    const handleSave = async () => {
        if (!activeTag) return;
        try {
            const values = await form.validateFields();
            setSyncing(true);
            send('updateControl', {
                internalId: activeTag.internalId,
                code: activeTag.code,
                name: activeIndicator?.name,
                type: activeIndicator?.type,
                config: values,
            });
            setTimeout(() => setSyncing(false), 5000);
        } catch (err) {
            console.warn("[App] 表单校验失败:", err);
        }
    };

    const activeIndicator = activeTag ? INDICATOR_MAP[activeTag.code] : null;

    return (
        <Layout style={{ height: '100vh' }}>
            <Header style={{ background: '#001529', display: 'flex', alignItems: 'center', padding: '0 20px', gap: 14 }}>
                <Title level={4} style={{ color: '#fff', margin: 0 }}>
                    数据研判分析系统 — 模板编辑器
                </Title>
                <Badge
                    status={isReady ? 'success' : 'processing'}
                    text={<Text style={{ color: isReady ? '#73d13d' : '#faad14', fontSize: 12 }}>{isReady ? '插件已就绪' : '插件连接中…'}</Text>}
                />
            </Header>

            <Layout style={{ flex: 1, overflow: 'hidden' }}>
                <Sider width={260} theme="light" style={{ borderRight: '1px solid #f0f0f0', padding: '16px 12px', overflowY: 'auto' }}>
                    <Space align="center" style={{ marginBottom: 4 }}>
                        <BuildOutlined style={{ color: '#1677ff' }} />
                        <Text strong>指标库</Text>
                    </Space>
                    <Text type="secondary" style={{ fontSize: 12, display: 'block', marginBottom: 16 }}>点击指标插入至文档光标处</Text>

                    {['normal', 'chart', 'ai_generate'].map(type => {
                        const items = MOCK_INDICATORS.filter(i => i.type === type);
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
                                        <List.Item style={{ padding: '4px 0', cursor: 'pointer' }} onMouseDown={(e) => e.preventDefault()}>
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
                        )
                    })}
                </Sider>

                <Content style={{ position: 'relative', overflow: 'hidden' }}>
                    <Editor onReady={initConnector} />
                </Content>

                <Sider width={340} theme="light" style={{ borderLeft: '1px solid #f0f0f0', padding: '16px', overflowY: 'auto' }}>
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
                                {currentParamsDef.length > 0 ? currentParamsDef.map(paramDef => (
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

                                <Form.Item style={{ marginBottom: 0 }}>
                                    <Button
                                        type="primary" htmlType="submit" block loading={syncing}
                                        icon={syncDone ? <CheckOutlined /> : <SyncOutlined />}
                                        style={syncDone ? { background: '#52c41a', borderColor: '#52c41a' } : {}}
                                    >
                                        {syncing ? '同步中…' : syncDone ? '已同步' : '同步至文档'}
                                    </Button>
                                </Form.Item>
                            </Form>

                            {activeTag.config && (
                                <Card size="small" style={{ marginTop: 16, background: '#fafafa', fontSize: 11 }} bodyStyle={{ padding: '8px 10px' }}>
                                    <Text type="secondary" style={{ fontSize: 10, display: 'block', marginBottom: 4 }}>已存储配置（Tag 中）：</Text>
                                    <pre style={{ margin: 0, fontSize: 10, color: '#666', whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>
                                        {JSON.stringify(activeTag.config, null, 2)}
                                    </pre>
                                </Card>
                            )}
                        </>
                    ) : (
                        <Empty
                            image={Empty.PRESENTED_IMAGE_SIMPLE}
                            description={<Text type="secondary" style={{ fontSize: 12 }}>点击文档中的指标标签<br />即可在此配置参数</Text>}
                            style={{ marginTop: 80 }}
                        />
                    )}
                </Sider>
            </Layout>
        </Layout>
    );
};

export default App;
