// Adapted from DS-Bot 0.4.15 src/client/i18n.js and src/client/locales/zh.js (Apache-2.0, see LICENSE and NOTICE).
export const NS = 'ds-bot-token-usage'

export const zh = {
  '7 days': '7 天',
  '30 days': '30 天',
  '12 weeks': '12 周',
  '12 months': '12 个月',
  'Per hour': '按小时',
  'Per day': '按天',
  'Per week': '按周',
  'Per month': '按月',
  Output: '输出',
  Input: '输入',
  'Cache hit': '缓存命中',
  '1 day': '1 天',
  '{count} days': '{count} 天',
  'Last {range}': '最近 {range}',
  Today: '今天',
  'Compared with the same period yesterday': '与昨天同一时段相比',
  '{share}% of all usage today': '占今天全部用量的 {share}%',
  'Compared with the {range} before': '与再往前 {range} 相比',
  'Compared with the day before': '与前一天相比',
  'Compared with the {count} days before': '与再往前 {count} 天相比',
  '{share}% of all usage in the last {range}': '占最近 {range}全部用量的 {share}%',
  '{share}% of all usage from {span}': '占 {span} 全部用量的 {share}%',
  'Deleted session': '已删除的会话',
  Deleted: '已删除',
  Other: '其他',
  'By session': '按会话',
  Sessions: '会话',
  'More sessions': '其余会话',
  'Untitled session': '未命名会话',
  'Conversation turns': '对话',
  'Compaction': '压缩',
  'Compaction and handoff': '压缩与交接',
  'Group chats': '群聊',
  'Image reading': '识图',
  Memory: '记忆',
  Titles: '标题',
  'Side chat': '侧边对话',
  tokens: 'Token',
  'Cache hit rate': '缓存命中率',
  Calls: '调用次数',
  'Tokens over time': 'Token 走势',
  'Group usage by': '用量分组',
  'By model': '按模型',
  '{count} tokens': '{count} Token',
  'Model colors': '模型颜色',
  Default: '默认',
  'Custom color': '自定义颜色',
  '{tokens} tokens · {calls} calls': '{tokens} Token · {calls} 次调用',
  'Previous month': '往前一个月',
  'Next month': '往后一个月',
  Month: '月份',
  Year: '年份',
  'This month': '本月',
  'Last month': '上个月',
  'This year': '今年',
  'Custom range': '自定义时间范围',
  'Pick the last day': '选择结束日期',
  'Pick the first day': '选择开始日期',
  'Active on 1 day in the last year': '近一年有 1 天在用',
  'Active on {count} days in the last year': '近一年有 {count} 天在用',
  Activity: '活跃度',
  Light: '少',
  Heavy: '多',
  'Unknown model': '未知模型',
  'More models': '其余模型',
  'Reading your chats…': '正在读取聊天记录…',
  'No usage yet.': '还没有用量。',
  'Token usage shows up here after a model is called.': '调用模型之后，这里会显示 Token 用量。',
  Custom: '自定义',
  Reset: '恢复默认',
  'Nothing in this range.': '这段时间没有用量。',
  Models: '模型',
  'Who used it': '谁在用',
  'What for': '用途',
  'Time range': '时间范围',
  'Still reading older chats; totals may grow.': '还在读取较早的聊天记录，数字可能还会变大。',
  'All usage': '全部用量',
  Deepseek: 'DeepSeek',
  Tangerine: '橘色',
  Green: '绿色',
  Violet: '紫色',
  Sky: '天蓝',
  Rose: '玫红',
  Yellow: '黄色',
  Cyan: '青色',
  Magenta: '品红',
  Brown: '棕色',
  'Auto review': '自动评审',
  'Session colors': '会话配色',
  'sidebar.label': 'Token 用量',
  Usage: '用量',
  'Could not load token usage.': '无法加载 Token 用量。',
  Retry: '重试',
}

const enOverrides = {
  'Auto review': 'Auto review',
  'Session colors': 'Session colors',
  'sidebar.label': 'Token usage',
  Usage: 'Usage',
}

export const en = { ...Object.fromEntries(Object.keys(zh).map(key => [key, key])), ...enOverrides }

let localeService = null
let bound = null

function fill(text, params) {
  if (!params) return text
  return text.replace(/\{(\w+)\}/g, (match, name) => (name in params ? String(params[name]) : match))
}

export function bindLocale(locale) {
  localeService = locale
  bound = typeof locale?.bind === 'function' ? locale.bind(NS) : null
  return () => {
    if (localeService !== locale) return
    localeService = null
    bound = null
  }
}

export function t(key, params) {
  const text = bound ? bound(key, params) : fill(key, params)
  return typeof text === 'string' ? text : key
}

export function subscribe(listener) {
  return typeof localeService?.subscribe === 'function' ? localeService.subscribe(listener) : () => {}
}

export function getSnapshot() {
  const snapshot = typeof localeService?.getSnapshot === 'function' ? localeService.getSnapshot() : null
  return snapshot ?? 'en'
}

export function language() {
  const active = localeService?.getLocale?.()?.active
  return typeof active === 'string' && active ? active : 'en'
}

export function dateLocale() {
  return language().toLowerCase().startsWith('zh') ? 'zh-CN' : 'en-US'
}

export function reducedMotion() {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false
}

const KIND_KEYS = {
  turn: 'Conversation turns',
  chat: 'Conversation turns',
  group: 'Group chats',
  compaction: 'Compaction and handoff',
  handoff: 'Compaction and handoff',
  image: 'Image reading',
  memory: 'Memory',
  'session-title': 'Titles',
  title: 'Titles',
  btw: 'Side chat',
  side: 'Side chat',
  'auto-review': 'Auto review',
  review: 'Auto review',
  other: 'Other',
}

export function kindLabel(kind) {
  return t(KIND_KEYS[kind] ?? 'Other')
}
