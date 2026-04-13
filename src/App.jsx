import React, { useState, useCallback, useRef } from 'react';
import {
    Layout, Card, List, Tag, Empty, Typography,
    Form, Select, InputNumber, Button, Divider, Badge, Space, message, Spin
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

// 指标库（后续从 API 获取）
const MOCK_INDICATORS = [
    { id: '1', name: '受理总量',   code: 'JK4816', type: 'normal',      unit: '件' },
    { id: '2', name: '满意率分析', code: 'JK4817', type: 'normal',      unit: '%' },
    { id: '3', name: '热点诉求研判', code: 'JK3008', type: 'ai_generate', unit: '条' },
    { id: '4', name: '趋势预测',   code: 'JK3009', type: 'ai_generate', unit: '%' },
];
const INDICATOR_MAP = Object.fromEntries(MOCK_INDICATORS.map(i => [i.code, i]));

// 时间维度选项
const TIME_DIMENSIONS = [
    { label: '日',   value: 'day' },
    { label: '周',   value: 'week' },
    { label: '月',   value: 'month' },
    { label: '季度', value: 'quarter' },
    { label: '年',   value: 'year' },
];

// 显示格式选项
const DISPLAY_FORMATS = [
    { label: '数值',  value: 'number' },
    { label: '百分比', value: 'percent' },
    { label: '同比',  value: 'yoy' },
    { label: '环比',  value: 'mom' },
];

// ─────────────────────────────────────────────────────────────────────────────
const App = () => {
    const [form] = Form.useForm();

    // activeTag: { tag, code, internalId, config } ── 来自 TAG_SELECTED
    const [activeTag, setActiveTag]         = useState(null);
    const [inserting, setInserting]         = useState(false);
    const [syncing, setSyncing]             = useState(false);  // 同步至文档中
    const [syncDone, setSyncDone]           = useState(false);  // 同步完成短暂提示

    // 用 ref 保存最新的 activeTag 以便在回调中访问（避免闭包捕获旧值）
    const activeTagRef = useRef(null);

    // ── 上行回调：插入确认 ────────────────────────────────────────────────────
    const handleInsertConfirmed = useCallback((data) => {
        console.log("🎉 [App] 插入确认:", data);
        setInserting(false);
        message.success(`已插入「${INDICATOR_MAP[data.code]?.name ?? data.code}」指标标签`);
    }, []);

    // ── 上行回调：标签选中 ────────────────────────────────────────────────────
    const handleTagSelected = useCallback((tagData) => {
        console.log("🏷️ [App] 标签选中:", tagData);
        activeTagRef.current = tagData;
        setActiveTag(tagData);

        // 回显已保存的参数；若无历史配置则使用默认值
        const savedConfig = tagData.config || {};
        form.setFieldsValue({
            timeDimension: savedConfig.timeDimension ?? 'month',
            displayFormat: savedConfig.displayFormat ?? 'number',
            decimal:       savedConfig.decimal        ?? 2,
        });
        setSyncDone(false);
    }, [form]);

    // ── 上行回调：离开标签区域 ────────────────────────────────────────────────
    const handleTagDeselected = useCallback(() => {
        activeTagRef.current = null;
        setActiveTag(null);
        form.resetFields();
        setSyncDone(false);
    }, [form]);

    // ── 上行回调：更新确认 ────────────────────────────────────────────────────
    const handleUpdateConfirmed = useCallback((data) => {
        console.log("✅ [App] 更新确认:", data);
        setSyncing(false);
        setSyncDone(true);

        // 同步 activeTag 中的 config 和 tag，下次点击时回显最新值
        const updated = {
            ...activeTagRef.current,
            tag:    data.tag,
            config: data.config,
        };
        activeTagRef.current = updated;
        setActiveTag(updated);

        message.success('参数已同步至文档标签 ✓');

        // 2s 后恢复按钮状态
        setTimeout(() => setSyncDone(false), 2000);
    }, []);

    const { initConnector, send, isReady } = useConnector({
        onTagSelected:     handleTagSelected,
        onTagDeselected:   handleTagDeselected,
        onInsertConfirmed: handleInsertConfirmed,
        onUpdateConfirmed: handleUpdateConfirmed,
    });

    // ── 下行：插入指标 ────────────────────────────────────────────────────────
    const handleInsert = (item) => {
        if (!isReady) {
            message.warning('插件尚未就绪，请稍候');
            return;
        }
        setInserting(true);
        send('insertIndicator', { code: item.code, name: item.name, type: item.type });
        // INSERT_CONFIRMED 回调会清除 inserting 状态（见 handleInsertConfirmed）
        // 兜底超时：3s 后强制清除，防止无回执时 UI 卡住
        setTimeout(() => setInserting(false), 3000);
    };

    // ── 下行：同步配置至文档 ──────────────────────────────────────────────────
    const handleSave = async () => {
        if (!activeTag) return;
        try {
            const values = await form.validateFields();
            setSyncing(true);
            send('updateControl', {
                internalId: activeTag.internalId,
                code:       activeTag.code,
                config:     values,
            });
            // UPDATE_CONFIRMED 回调会清除 syncing 状态（见 handleUpdateConfirmed）
            // 兜底超时：5s 后强制清除
            setTimeout(() => setSyncing(false), 5000);
        } catch (err) {
            // form.validateFields() 失败（字段校验不通过）
            console.warn("[App] 表单校验失败:", err);
        }
    };

    const activeIndicator = activeTag ? INDICATOR_MAP[activeTag.code] : null;

    // ─────────────────────────────────────────────────────────────────────────
    return (
        <Layout style={{ height: '100vh' }}>

            {/* 顶部状态栏 */}
            <Header style={{ background: '#001529', display: 'flex', alignItems: 'center', padding: '0 20px', gap: 14 }}>
                <Title level={4} style={{ color: '#fff', margin: 0 }}>
                    数据研判分析系统 — 模板编辑器
                </Title>
                <Badge
                    status={isReady ? 'success' : 'processing'}
                    text={
                        <Text style={{ color: isReady ? '#73d13d' : '#faad14', fontSize: 12 }}>
                            {isReady ? '插件已就绪' : '插件连接中…'}
                        </Text>
                    }
                />
            </Header>

            <Layout style={{ flex: 1, overflow: 'hidden' }}>

                {/* ── 左侧：指标库 ─────────────────────────────────────────── */}
                <Sider width={260} theme="light"
                    style={{ borderRight: '1px solid #f0f0f0', padding: '16px 12px', overflowY: 'auto' }}>
                    <Space align="center" style={{ marginBottom: 4 }}>
                        <BuildOutlined style={{ color: '#1677ff' }} />
                        <Text strong>指标库</Text>
                    </Space>
                    <Text type="secondary" style={{ fontSize: 12, display: 'block', marginBottom: 16 }}>
                        点击指标插入至文档光标处
                    </Text>

                    {['normal', 'ai_generate'].map(type => (
                        <div key={type}>
                            <Divider orientation="left" plain
                                style={{ fontSize: 11, color: '#999', margin: '8px 0' }}>
                                {type === 'normal' ? '基础指标' : 'AI 研判'}
                            </Divider>
                            <List
                                dataSource={MOCK_INDICATORS.filter(i => i.type === type)}
                                renderItem={(item) => (
                                    <List.Item
                                        style={{ padding: '4px 0', cursor: 'pointer' }}
                                        onMouseDown={(e) => e.preventDefault()}
                                    >
                                        <Card
                                            size="small" hoverable
                                            style={{ width: '100%', transition: 'box-shadow 0.2s' }}
                                            bodyStyle={{ padding: '8px 12px' }}
                                            onClick={() => handleInsert(item)}
                                        >
                                            <Space>
                                                {inserting
                                                    ? <SyncOutlined spin style={{ color: '#1677ff' }} />
                                                    : <TagOutlined style={{ color: type === 'ai_generate' ? '#722ed1' : '#1677ff' }} />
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
                    ))}
                </Sider>

                {/* ── 中间：OnlyOffice 编辑器 ──────────────────────────────── */}
                <Content style={{ position: 'relative', overflow: 'hidden' }}>
                    <Editor onReady={initConnector} />
                </Content>

                {/* ── 右侧：参数配置面板 ───────────────────────────────────── */}
                <Sider width={300} theme="light"
                    style={{ borderLeft: '1px solid #f0f0f0', padding: '16px', overflowY: 'auto' }}>
                    <Space align="center" style={{ marginBottom: 16 }}>
                        <SettingOutlined style={{ color: '#1677ff' }} />
                        <Text strong>参数配置</Text>
                    </Space>

                    {activeTag && activeIndicator ? (
                        <>
                            {/* 当前选中标签摘要 */}
                            <Card size="small"
                                style={{ marginBottom: 16, background: '#f6ffed', borderColor: '#b7eb8f' }}
                                bodyStyle={{ padding: '10px 12px' }}>
                                <Space>
                                    <CheckCircleOutlined style={{ color: '#52c41a' }} />
                                    <Text strong style={{ fontSize: 13 }}>{activeIndicator.name}</Text>
                                    <Tag color={activeIndicator.type === 'ai_generate' ? 'purple' : 'blue'}
                                        style={{ margin: 0 }}>
                                        {activeIndicator.code}
                                    </Tag>
                                </Space>
                                <div style={{ marginTop: 6 }}>
                                    <Text type="secondary" style={{ fontSize: 11 }}>
                                        单位：{activeIndicator.unit}
                                    </Text>
                                    <Text type="secondary" style={{ fontSize: 11, marginLeft: 12 }}>
                                        控件 ID：{activeTag.internalId ?? '—'}
                                    </Text>
                                </div>
                            </Card>

                            {/* 配置表单 */}
                            <Form form={form} layout="vertical" size="small" onFinish={handleSave}>

                                <Form.Item label="时间维度" name="timeDimension"
                                    rules={[{ required: true, message: '请选择时间维度' }]}>
                                    <Select options={TIME_DIMENSIONS} />
                                </Form.Item>

                                <Form.Item label="显示格式" name="displayFormat"
                                    rules={[{ required: true, message: '请选择显示格式' }]}>
                                    <Select options={DISPLAY_FORMATS} />
                                </Form.Item>

                                <Form.Item label="保留小数位" name="decimal"
                                    rules={[{ required: true, type: 'number', min: 0, max: 4 }]}>
                                    <InputNumber min={0} max={4} style={{ width: '100%' }} />
                                </Form.Item>

                                <Divider style={{ margin: '8px 0' }} />

                                <Form.Item style={{ marginBottom: 0 }}>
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
                                </Form.Item>
                            </Form>

                            {/* 调试信息（开发阶段展示，生产可移除） */}
                            {activeTag.config && (
                                <Card size="small"
                                    style={{ marginTop: 16, background: '#fafafa', fontSize: 11 }}
                                    bodyStyle={{ padding: '8px 10px' }}>
                                    <Text type="secondary" style={{ fontSize: 10, display: 'block', marginBottom: 4 }}>
                                        已存储配置（Tag 中）：
                                    </Text>
                                    <pre style={{ margin: 0, fontSize: 10, color: '#666' }}>
                                        {JSON.stringify(activeTag.config, null, 2)}
                                    </pre>
                                </Card>
                            )}
                        </>
                    ) : (
                        <Empty
                            image={Empty.PRESENTED_IMAGE_SIMPLE}
                            description={
                                <Text type="secondary" style={{ fontSize: 12 }}>
                                    点击文档中的指标标签<br />即可在此配置参数
                                </Text>
                            }
                            style={{ marginTop: 80 }}
                        />
                    )}
                </Sider>
            </Layout>
        </Layout>
    );
};

export default App;