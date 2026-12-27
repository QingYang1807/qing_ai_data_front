'use client';

import { DelegatedTests } from './search-testable';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  ArrowRight,
  BookOpenText,
  Bot,
  Cable,
  CalendarClock,
  Captions,
  ChartNoAxesColumn,
  ChevronRight,
  ClipboardCheck,
  Database,
  DatabaseArrowDown,
  FileSpreadsheet,
  FileText,
  Film,
  FolderOpen,
  Globe,
  ImageIcon,
  Layers3,
  ListChecks,
  type LucideIcon,
  MessagesSquare,
  Mic,
  Monitor,
  Radar,
  Repeat2,
  ScanText,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  SquareTerminal,
  Store,
  Workflow,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useRef, useState } from 'react';
import { api, type Capability, type Workspace } from './api';
import { canOpenView, type ConsoleView, dashboardLink, menuNames } from './navigation';
import { Busy, Empty, ErrorNotice } from './shared';
import './tool-library.css';

type Tool = {
  view: ConsoleView;
  icon: LucideIcon;
  title?: string;
  recipe?: string;
  href?: string;
  action: string;
  aliases: string;
  next?: ConsoleView;
  readOnly?: string;
};

const groups: { name: string; tools: Tool[] }[] = [
  {
    name: '文件处理',
    tools: [
      {
        view: 'factory',
        recipe: 'document.extract',
        icon: FileText,
        title: '提取文档正文',
        action: '将 PDF、Word 或 PPT 转成可检索的文本',
        aliases: 'pdf转文字 pdf转文本 word转文字 文档提取 docx pptx txt',
      },
      {
        view: 'factory',
        recipe: 'table.workflow',
        icon: FileSpreadsheet,
        title: '表格清洗',
        action: '对 Excel、CSV 或 JSONL 整行去重，生成质量报告',
        aliases: 'excel去重 表格去重 表格质检 清洗数据 重复行 检查缺失值 xlsx parquet',
      },
      {
        view: 'factory',
        recipe: 'image.ocr',
        icon: ScanText,
        title: '高精度图片 OCR',
        action: '提取图片和长截图中的中英文，逐行对照原图',
        aliases: '图片文字识别 图片转文字 识别文字 长图 长截图 表格 扫描件 jpg png',
      },
      {
        view: 'factory',
        recipe: 'image.convert',
        icon: ImageIcon,
        title: '转换图片格式',
        action: '导出 PNG 或 JPG，可按长边等比缩小',
        aliases: '图片转换 改尺寸 缩放 压缩 jpeg webp png转jpg jpg转png',
      },
      {
        view: 'factory',
        href: '/subtitles',
        icon: Captions,
        title: '视频字幕',
        action: '本地自动识别、校对时间轴，设置字体和动画，压制 MP4',
        aliases: '自动字幕 长视频 硬字幕 压制 烧录 视频转文字 mp4 srt vtt whisper',
      },
      {
        view: 'factory',
        recipe: 'media.transcribe',
        icon: Mic,
        title: '音视频转写',
        action: '用 Whisper 生成逐字稿和带时间码的字幕',
        aliases: '语音转写 音频转文字 录音转文字 视频转文字 听写 mp3 mp4 wav srt vtt',
      },
    ],
  },
  {
    name: '采集与导入',
    tools: [
      {
        view: 'spider',
        icon: Radar,
        action: '描述采集需求，分析站点、生成规则、试采并上架爬虫商店',
        aliases: '爬虫市场 抓取 网页 RSS Atom JSON 采集 Spider 定时任务',
        next: 'chatbi',
        readOnly: '浏览爬虫商店与历史结果',
      },
      {
        view: 'video',
        icon: Film,
        action: '导入视频生成逐字稿和知识卡片，或下载小红书笔记与公开评论',
        aliases: '视频知识库 小红书 xhslink 图文 音频 评论 抖音 快手 X 推特 Twitter YouTube 字幕 下载 视频转文字 思维导图 问答',
        readOnly: '搜索视频、阅读笔记、回看原片与复习卡片',
      },
      {
        view: 'assets',
        icon: FolderOpen,
        action: '上传文件，点开文件名预览内容或追溯来源',
        aliases: '我的文件 上传文件 导入原料 下载 数据血缘 文件库',
        next: 'jobs',
        readOnly: '点开文件名预览内容、下载或追溯来源',
      },
      {
        view: 'social',
        icon: Search,
        action: '粘贴文章、检索有权阅读的内容并保存到数据集',
        aliases: '社媒 搜索 引用 原文 微博 知乎 小红书 公众号 抖音 哔哩哔哩',
      },
      {
        view: 'sources',
        icon: DatabaseArrowDown,
        action: '登记已有表格或授权接口，导入第一份快照',
        aliases: '数据源 HTTP JSON RSS Atom 连接器 增量采集',
        next: 'schedules',
        readOnly: '选择数据源，查看快照和导入历史',
      },
      {
        view: 'crawlers',
        icon: Globe,
        action: '选用已授权的爬虫，抓取网页并同步到资产库',
        aliases: '网站采集 网页抓取 爬取',
        next: 'assets',
        readOnly: '查看已授权的爬虫和网页同步记录',
      },
      {
        view: 'schedules',
        icon: CalendarClock,
        action: '选择数据源和导入间隔，按需关联工作流',
        aliases: '定时任务 周期 同步 更新 数据源 自动采集',
        next: 'sources',
        readOnly: '打开采集计划，核对导入时间和运行记录',
      },
    ],
  },
  {
    name: '任务与自动化',
    tools: [
      {
        view: 'factory',
        icon: Bot,
        action: '把文件和目标交给 Agent，确认步骤后取回结果',
        aliases: '数据加工厂 自然语言 对话 智能体 提交委托 历史记录',
        next: 'assets',
        readOnly: '向 Agent 询问进度，查看历史委托和产物',
      },
      {
        view: 'assistant',
        icon: Sparkles,
        action: '用清扬 AI 问答处理工作区文件，选择工具并确认任务',
        aliases: '智能助手 视频剪辑 问答 连接器',
      },
      {
        view: 'chat',
        icon: Sparkles,
        action: '开始对话，或打开历史会话继续分析',
        aliases: 'AI 对话 聊天 历史记录 Agent',
      },
      {
        view: 'steward',
        icon: Radar,
        action: '查看自动巡检、异常修复与应用协作，只处理需要你决定的事项',
        aliases: '值班记录 质量 质检 流水线修复 自动重试 申请修正版 决策 审批 暂停 恢复',
      },
      {
        view: 'automations',
        icon: Repeat2,
        action: '选择已成功的委托，设置新文件到达或定时运行',
        aliases: '托管 自动化 监听 触发器 流水线 计划 定时任务 自动运行 暂停 重试',
        next: 'factory',
        readOnly: '查看自动运行的规则、状态与历史',
      },
      {
        view: 'expert',
        icon: Sparkles,
        action: '用表格样本试跑清洗方案，检查结果再决定是否全量执行',
        aliases: '高级对话 试跑 样本对比 AI 方案比较',
        next: 'workflows',
        readOnly: '向助手咨询清洗规则和数据质量检查方法',
      },
      {
        view: 'jobs',
        icon: ListChecks,
        action: '选择文件和处理方式，运行后在任务详情下载产物',
        aliases: '运行记录 字段转换 清洗 去重 质检 报错 失败 取消任务 模型 摘要 分类',
        next: 'assets',
        readOnly: '按状态筛选任务，查看详情和处理结果',
      },
      {
        view: 'workflows',
        icon: Workflow,
        action: '选择输入表，串联处理步骤并保存为可复用的版本',
        aliases: '编排流程 工作流编排 流水线 处理链 pipeline',
        next: 'operators',
        readOnly: '输入运行编号，检查每个步骤的状态和产物',
      },
    ],
  },
  {
    name: '分析与训练',
    tools: [
      {
        view: 'production',
        icon: Layers3,
        action: '导入原料，标注与复核问答后分别交付训练集和评测集',
        aliases: '大模型 问答标注 增强 变体 拟题 脱敏 质检 微调 SFT JSONL 导出训练集',
        next: 'integrations',
        readOnly: '打开问答项目，查看复核进度和已交付的版本',
      },
      {
        view: 'knowledge',
        icon: BookOpenText,
        action: '加入提取好的文本，按关键词找原文和出处',
        aliases: '知识库 文档检索 RAG Agent 索引 引用',
        next: 'factory',
        readOnly: '按关键词查找命中的原文和出处',
      },
      {
        view: 'sql',
        icon: SquareTerminal,
        action: '选择主表，运行只读 SQL 并保存查询或图表',
        aliases: '分析看板 数据可视化 关联表 查询统计 join',
        next: 'assets',
        readOnly: '打开收藏的查询、图表或历史结果',
      },
      {
        view: 'chatbi',
        icon: MessagesSquare,
        action: '用自然语言问数、追问，查看图表、预测、查询依据与看板',
        aliases: 'ChatBI 联网问数 数据分析 问答 归因 语义模型 透视表',
        readOnly: '查询工作区授权数据与分析结果',
      },
      {
        view: 'analysis',
        icon: ChartNoAxesColumn,
        action: '按字段分组统计、合成企业数据，或从表格导出训练样本',
        aliases: '聚合 合成数据 导出训练集 SFT DPO 偏好数据',
        next: 'production',
        readOnly: '在处理任务中查看已有的统计和合成结果',
      },
      {
        view: 'annotations',
        icon: ClipboardCheck,
        action: '选两条记录判断是否属于同一实体，再交给其他人复核',
        aliases: '实体匹配 企业匹配 记录对 消歧',
        next: 'production',
        readOnly: '查看两条记录的来源证据和独立复核结论',
      },
    ],
  },
  {
    name: '发布与协作',
    tools: [
      {
        view: 'datasets',
        icon: Database,
        action: '打开已发布的数据集，核对版本、来源任务和数据文件',
        aliases: '历史版本 发布记录 Parquet',
        next: 'products',
      },
      {
        view: 'products',
        icon: Store,
        action: '查找租户内的数据产品，选择版本并申请订阅',
        aliases: '数据共享 上架 数据市场 授权 订阅审批',
        next: 'datasets',
      },
      {
        view: 'integrations',
        icon: Cable,
        action: '为每个应用创建单独的凭证，按需授权固定版本',
        aliases: 'API MCP CLI 接口 产品接入 应用管理 撤销 令牌 密钥',
        next: 'messages',
      },
      {
        view: 'messages',
        icon: MessagesSquare,
        action: '选择接入的应用，与对方的 Agent 收发消息',
        aliases: '消息收件箱 通知 会话 双向协作 应用回复',
        next: 'integrations',
      },
    ],
  },
  {
    name: '运行与管理',
    tools: [
      {
        view: 'overview',
        icon: Activity,
        action: '查看工作区用量与任务状态，打开最近的运行记录',
        aliases: '概览 统计 监控 资源 运行情况 仪表板',
        next: 'jobs',
      },
      {
        view: 'operators',
        icon: SlidersHorizontal,
        action: '按用途搜索算子，核对输入格式、参数和输出',
        aliases: '能力目录 参数示例 JSON Schema',
        next: 'jobs',
      },
      {
        view: 'private-media',
        icon: Monitor,
        action: '选择已登记的 Mac 节点，在本机转写录音或生成会议纪要',
        aliases: 'Whisper Apple Vision OCR 私有计算 音轨 内嵌字幕 语音转文字',
        next: 'jobs',
        readOnly: '查看 Mac 私有任务的执行状态，原始文件保留在本机',
      },
      {
        view: 'search-admin',
        icon: Globe,
        action: '配置搜索服务、凭据、配额和切换策略',
        aliases: '搜索服务 API Key 网页搜索 原文读取 站内检索 企业查询',
      },
      {
        view: 'model-settings',
        icon: SlidersHorizontal,
        action: '配置 Agent 的模型地址、名称与密钥，测试连接后启用',
        aliases: '大模型 LLM Base URL API Key 模型设置 OpenAI 连接测试 API 密钥',
        next: 'factory',
      },
      {
        view: 'governance',
        icon: ShieldCheck,
        action: '管理工作区成员和角色，从审计记录核对操作',
        aliases: '成员与权限 管理权限 添加成员 审计日志 邀请 账号 安全',
        next: 'integrations',
      },
    ],
  },
];

export const toolIds = new Set(groups.flatMap(group => group.tools.map(tool => tool.href ?? tool.recipe ?? tool.view)));

export function isRecipe(id: string) {
  return groups.some((group) => group.tools.some((tool) => tool.recipe === id));
}

export function availableGroups(workspace: Workspace, caps?: Capability[]) {
  return groups
    .map((group) => ({
      name: group.name,
      tools: group.tools.filter(
        (tool) =>
          canOpenView(workspace, tool.view) &&
          (!tool.href || tool.href !== '/subtitles' || !workspace.permissions || workspace.permissions.allowed.includes('page.subtitles.view')) &&
          (!tool.recipe || !workspace.permissions || workspace.permissions.allowed.includes('operator.' + tool.recipe + '.execute')) &&
          (!tool.recipe || (workspace.role !== 'viewer' && caps?.some((item) => item.id === tool.recipe && item.available))),
      ),
    }))
    .filter((group) => group.tools.length);
}

export function toolHref(workspace: Workspace, tool: Tool) {
  if (tool.href === '/subtitles') return tool.href + '?workspace=' + encodeURIComponent(workspace.id);
  return tool.href ?? dashboardLink({ workspace: workspace.id, view: tool.view, recipe: tool.recipe });
}

export function description(tool: Tool, workspace: Workspace) {
  if (tool.view === 'expert' && !canOpenView(workspace, 'factory')) return tool.readOnly;
  if (!workspace.menus.includes('assets')) {
    if (tool.view === 'workflows' || tool.view === 'jobs') return tool.readOnly;
    if (tool.view === 'products') return '浏览租户内的数据产品和可订阅版本';
    if (tool.view === 'datasets') return '打开已发布的数据集，核对当前版本与发布时间';
  }
  return workspace.role === 'viewer' && tool.readOnly ? tool.readOnly : tool.action;
}

export function ToolGuide({ workspace, view }: { workspace: Workspace; view: ConsoleView }) {
  const tool = groups.flatMap((group) => group.tools).find((item) => item.view === view && !item.recipe && !item.href);
  if (!tool) return null;
  return (
    <div className="tool-guide">
      <span>{description(tool, workspace)}。</span>
      {tool.next && canOpenView(workspace, tool.next) && (
        <Link href={dashboardLink({ workspace: workspace.id, view: tool.next })}>
          {menuNames[tool.next]} <ArrowRight size={14} aria-hidden="true" />
        </Link>
      )}
    </div>
  );
}

export function ToolLibrary({ workspace }: { workspace: Workspace }) {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const canRun = workspace.role !== 'viewer' && canOpenView(workspace, 'factory');
  const caps = useQuery({
    queryKey: ['factory-caps'],
    queryFn: () => api<{ items: Capability[] }>('/capabilities'),
    enabled: canRun,
  });
  const available = availableGroups(workspace, caps.data?.items);
  const selected = available.some((group) => group.name === category) ? category : '';
  const terms = search.trim().toLowerCase().split(/\s+/);
  const matches = available
    .filter((group) => !selected || group.name === selected)
    .map((group) => ({
      name: group.name,
      tools: group.tools.filter((tool) => {
        const words = [
          tool.title ?? menuNames[tool.view],
          tool.recipe,
          tool.aliases,
          description(tool, workspace),
          group.name,
        ]
          .join(' ')
          .toLowerCase();
        return terms.every((term) => words.includes(term));
      }),
    }))
    .filter((group) => group.tools.length);
  const count = matches.reduce((total, group) => total + group.tools.length, 0);

  return (
    <div className="tool-library">
      <DelegatedTests workspace={workspace} />
      <header>
        <h1>全部工具</h1>
        <div className="tool-search">
          <Search size={17} aria-hidden="true" />
          <input
            aria-label="搜索工具"
            ref={input}
            type="search"
            value={search}
            placeholder="搜索名称、用途或文件格式"
            onChange={(event) => setSearch(event.target.value)}
          />
          {search && (
            <button
              type="button"
              aria-label="清空搜索"
              onClick={() => {
                setSearch('');
                input.current?.focus();
              }}
            >
              <X size={16} aria-hidden="true" />
            </button>
          )}
        </div>
      </header>
      <div className="tool-filter" role="group" aria-label="按用途筛选">
        {['', ...available.map((group) => group.name)].map((name) => (
          <button key={name} type="button" aria-pressed={selected === name} onClick={() => setCategory(name)}>
            {name || '全部'}
          </button>
        ))}
        <span role="status">{count} 项</span>
      </div>
      {canRun && caps.isPending && <Busy label="正在检查可用的文件处理工具" />}
      {canRun && <ErrorNotice error={caps.error} retry={() => void caps.refetch()} />}
      {count === 0 && !(canRun && caps.isPending) && (
        <Empty title="没有找到匹配的工具">
          <button
            type="button"
            className="ops-link"
            onClick={() => {
              setCategory('');
              setSearch('');
              input.current?.focus();
            }}
          >
            查看全部工具
          </button>
        </Empty>
      )}
      <div className="tool-groups">
        {matches.map((group) => (
          <section key={group.name}>
            <h2>{group.name}</h2>
            <ul>
              {group.tools.map((tool) => (
                <li key={tool.href ?? tool.recipe ?? tool.view}>
                  <Link href={toolHref(workspace, tool)}>
                    <tool.icon size={18} strokeWidth={1.8} aria-hidden="true" />
                    <span>
                      <strong>{tool.title ?? menuNames[tool.view]}</strong>
                      <small>{description(tool, workspace)}</small>
                    </span>
                    <ChevronRight size={15} aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
