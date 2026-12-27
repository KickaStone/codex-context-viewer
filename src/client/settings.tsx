import { useState } from 'react'
import { ChartNoAxesCombined, Check, Monitor, Moon, RotateCcw, Settings2, Sun, WalletCards } from 'lucide-react'
import { unique } from '../core/metrics'
import { standard } from '../core/prices'
import { defaults, label, t, useApp, type Prefs } from './state'
import { Dialog, Segment } from './ui'

export function Settings({ close }: { close: () => void }) {
  const { settings: s, change, catalog } = useApp()
  const models = unique([
    ...catalog.sessions.flatMap((m) => [m.model, ...m.days.flatMap((d) => d.byModel.map((b) => b.model))]),
    ...Object.keys(standard),
  ]).filter((x) => x && x !== '—')
  const [model, setModel] = useState(models[0])
  const rate = Object.hasOwn(s.prices, model) ? s.prices[model] : undefined
  function choice<K extends keyof Prefs>(key: K, title: string, options: [Prefs[K], string][]) {
    return (
      <div className="pref">
        <b>{title}</b>
        <select
          aria-label={title}
          value={String(s[key])}
          onChange={(e) => change({ [key]: options.find(([v]) => String(v) === e.target.value)?.[0] })}
        >
          {options.map(([v, name]) => (
            <option key={String(v)} value={String(v)}>
              {name}
            </option>
          ))}
        </select>
      </div>
    )
  }
  return (
    <Dialog
      title={
        <>
          <Settings2 size={17} />
          {t('查看器设置', 'Viewer settings')}
        </>
      }
      onClose={close}
      className="settings-dialog"
    >
      <div className="pref">
        <b>{t('外观', 'Theme')}</b>
        <Segment
          value={s.theme}
          onChange={(theme) => change({ theme })}
          options={
            [
              [
                'auto',
                <>
                  <Monitor size={13} />
                  {t('跟随系统', 'System')}
                </>,
              ],
              [
                'light',
                <>
                  <Sun size={13} />
                  {t('浅色', 'Light')}
                </>,
              ],
              [
                'dark',
                <>
                  <Moon size={13} />
                  {t('深色', 'Dark')}
                </>,
              ],
            ] as const
          }
        />
      </div>
      <div className="pref">
        <b>{t('语言', 'Language')}</b>
        <Segment
          value={s.lang}
          onChange={(lang) => change({ lang })}
          options={
            [
              ['zh', '简体中文'],
              ['en', 'English'],
            ] as const
          }
        />
      </div>
      {choice('density', t('界面密度', 'Density'), [
        ['standard', t('标准', 'Standard')],
        ['compact', t('紧凑', 'Compact')],
      ])}
      {choice('polling', t('自动刷新', 'Auto-refresh'), [
        [true, t('每 4 秒', 'Every 4 seconds')],
        [false, t('关闭', 'Off')],
      ])}
      {choice('range', t('洞察时间范围', 'Insights range'), [
        ['today', t('今天', 'Today')],
        ['7d', t('近 7 天', '7 days')],
        ['30d', t('近 30 天', '30 days')],
        ['all', label('all')],
      ])}
      {choice('grouped', t('按工作区分组', 'Group by workspace'), [
        [true, t('开启', 'On')],
        [false, t('关闭', 'Off')],
      ])}
      {choice('showFleet', t('编队标签页', 'Fleet tab'), [
        [true, t('显示', 'Show')],
        [false, t('隐藏', 'Hide')],
      ])}
      {choice('showStats', t('会话中的 Token 和耗时统计', 'Token and time cards in session'), [
        [true, t('显示', 'Show')],
        [false, t('隐藏', 'Hide')],
      ])}
      <h3>
        <ChartNoAxesCombined size={16} />
        {t('新打开的会话', 'Newly opened sessions')}
      </h3>
      {choice('unit', t('时间线粒度', 'Granularity'), [
        ['step', label('step')],
        ['turn', label('turn')],
      ])}
      {choice('mode', t('时间线模式', 'Timeline mode'), [
        ['total', t('全量', 'Total')],
        ['delta', t('增量', 'Delta')],
      ])}
      {choice('metric', t('叠加曲线', 'Secondary metric'), [
        ['duration', t('耗时', 'Duration')],
        ['speed', t('输出速度', 'Speed')],
        ['cache', t('缓存命中率', 'Cache hit')],
        ['none', t('无', 'None')],
      ])}
      {choice('autoFit', t('自动总览阈值', 'Auto-fit threshold'), [
        [0, t('关闭', 'Off')],
        [50, '50'],
        [100, '100'],
        [200, '200'],
        [300, '300'],
      ])}
      {choice('baseline', t('浏览器对比基线', 'Compare against'), [
        ['step', t('前一步', 'Previous step')],
        ['turn', t('前一轮', 'Previous turn')],
      ])}
      {choice('sort', t('条目排序', 'Item ordering'), [
        ['time', t('时间', 'Time')],
        ['size', t('大小', 'Size')],
        ['name', t('名称', 'Name')],
      ])}
      {choice('files', t('文件排序', 'File ordering'), [
        ['count', t('次数', 'Count')],
        ['lines', t('改动行数', 'Changes')],
        ['path', t('路径', 'Path')],
        ['last', t('最近', 'Latest')],
      ])}
      {choice('markdown', t('消息正文', 'Messages'), [
        [false, t('原文', 'Raw')],
        [true, 'Markdown'],
      ])}
      <h3>
        <WalletCards size={16} />
        {t('API 参考单价', 'API rate estimates')} <small>USD / 1M tokens</small>
      </h3>
      <div className="pref">
        <b>{t('模型', 'Model')}</b>
        <select
          aria-label={t('选择模型', 'Choose model')}
          value={model}
          onChange={(e) => setModel(e.target.value)}
        >
          {models.map((m) => (
            <option value={m} key={m}>
              {m}
            </option>
          ))}
        </select>
      </div>
      {rate ? (
        <div className="price-inputs">
          {(['input', 'cached', 'write', 'output'] as const).map((k, i) => (
            <label key={model + k}>
              {
                [
                  t('输入', 'Input'),
                  t('缓存读取', 'Cache read'),
                  t('缓存写入', 'Cache write'),
                  t('输出', 'Output'),
                ][i]
              }
              <input
                key={k}
                type="number"
                min="0"
                max="100000"
                step="any"
                value={rate[k] ?? rate.input}
                onChange={(e) => {
                  const val = e.target.valueAsNumber
                  if (Number.isFinite(val) && val >= 0 && val <= 100000)
                    change({ prices: { ...s.prices, [model]: { ...rate, [k]: val } } })
                }}
              />
            </label>
          ))}
          <label>
            <input
              type="checkbox"
              checked={!!rate.long}
              onChange={(e) => change({ prices: { ...s.prices, [model]: { ...rate, long: e.target.checked } } })}
            />
            {t('应用长上下文倍率', 'Long-context multiplier')}
          </label>
        </div>
      ) : (
        <button
          className="outline"
          onClick={() => change({ prices: { ...s.prices, [model]: { input: 0, cached: 0, output: 0 } } })}
        >
          {t('添加该模型单价', 'Set custom rates')}
        </button>
      )}
      <p>
        {t(
          '内置 2026-12-27 的标准 API 参考价。启用长上下文时，单次输入超过 272k 后，该请求输入和缓存单价 ×2，输出 ×1.5。实际账单、订阅和服务等级可能不同。',
          'Standard API estimates as of 2026-12-27. If enabled, requests above 272k input tokens cost 2× input and cache, 1.5× output. Actual billing may differ.',
        )}
      </p>
      <footer>
        <button className="outline" onClick={() => change(defaults)}>
          <RotateCcw size={14} />
          {t('恢复默认', 'Reset defaults')}
        </button>
        <button className="primary" onClick={close}>
          <Check size={14} />
          {t('完成', 'Done')}
        </button>
      </footer>
    </Dialog>
  )
}
