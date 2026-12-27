// A fixed, self-contained fictitious workspace for previews and browser tests.
// Generate the same event shapes as Codex so the demo exercises the real reader.
import { Rollout } from '../core/rollout'
import type { Raw } from '../core/content'

const examples = [
  ['优化搜索页的首屏加载速度', 'atlas-web'],
  ['排查缓存未命中的原因', 'atlas-web'],
  ['补齐移动端导航测试', 'atlas-web'],
  ['迁移任务队列到新版本', 'worker-kit'],
  ['检查 API 的分页边界', 'atlas-api'],
  ['梳理组件库中的色彩变量', 'prism-ui'],
  ['评估索引对查询耗时的影响', 'atlas-api'],
  ['完善本地开发文档', 'worker-kit'],
  ['整理无障碍验收清单', 'prism-ui'],
  ['提取共享的时间格式化工具', 'atlas-web'],
  ['校对发布说明', 'prism-ui'],
  ['生成接口测试数据', 'atlas-api'],
  ['比较图片压缩方案', 'atlas-web'],
  ['为离线模式补充测试', 'atlas-web'],
  ['梳理路由组件依赖', 'atlas-web'],
  ['比较静态资源体积', 'atlas-web'],
  ['验证键盘导航', 'atlas-web'],
  ['复核端到端指标', 'atlas-web'],
]
const projects = [
  'src/pages/Search.tsx',
  'src/api/client.ts',
  'src/components/FilterBar.tsx',
  'src/styles/base.css',
  'tests/search.spec.ts',
  'src/hooks/useQuery.ts',
  'src/cache.ts',
  'src/main.ts',
]
const commands = [
  'rg -n "search" src',
  'cat src/pages/Search.tsx',
  'git diff --stat',
  'pnpm test --filter search',
  'sed -n "1,90p" src/api/client.ts',
  'cat .agents/skills/performance/SKILL.md',
  'pnpm build',
  'git status --short',
]
const agentNames = ['routes', 'bundle', 'accessibility', 'benchmark']
const text =
  '建议先拆出首屏不需要的模块，再测量关键路径。保留搜索框、筛选条件和首屏结果，延迟加载高级面板与历史记录。'
const models = ['gpt-5.4', 'gpt-5.2-codex', 'gpt-5.4-mini']
const id = (i: number) => 'example-' + i
export function demoData(now = Date.now()) {
  return examples.map(([title, project], i) => {
    const agent = i >= 14,
      root = i === 0
    const rounds = root ? 7 : agent ? 2 : 2 + (i % 4)
    const count = root ? 56 : agent ? 16 : rounds * (2 + (i % 6))
    const start = now - (agent ? 2400000 - i * 20000 : root ? 2700000 : ((i * i) % 39) * 86400000 + i * 3500000)
    let time = start,
      line = 0,
      total = 0,
      win = 192000
    const parser = new Rollout({
      id: id(i),
      archived: i === 7 || i === 11,
      format: 'demo',
      mtime: time,
      title,
      revision: 'demo',
    })
    function add(type: string, payload: Raw) {
      parser.ingest({ type, timestamp: new Date(time).toISOString(), payload }, ++line)
    }
    const ev = (type: string, p: Raw = {}) => add('event_msg', { type, ...p })
    const item = (type: string, p: Raw = {}) => add('response_item', { type, ...p })
    const completed = (type: string, p: Raw, ms: number) =>
      ev('item_completed', {
        item: { type, id: 'c' + line, ...p },
        started_at_ms: time - ms,
        completed_at_ms: time,
      })
    const message = (role: string, body: string, kind?: string) => ({
      type: 'message',
      role,
      content: [{ type: role === 'assistant' ? 'output_text' : 'input_text', text: body }],
      internal_chat_message_metadata_passthrough: {
        content_item_kinds: [kind ?? (role === 'user' ? 'user.text' : 'unknown')],
      },
    })
    const base =
      '# 代码协作说明\n\n你是一个工程助手。请先确认当前项目的约束，保留已有改动。\n\n## 验证\n\n- 运行变更涉及的测试\n- 报告实测结果和剩余不确定性\n'
    const tools = {
      type: 'additional_tools',
      tools: [
        'exec_command',
        'apply_patch',
        'view_image',
        'update_plan',
        'spawn_agent',
        'send_message',
        'wait_agent',
      ].map((name) => ({
        name,
        type: 'function',
        description: 'Workspace tool · ' + name,
        parameters: { type: 'object', properties: { path: { type: 'string' }, query: { type: 'string' } } },
      })),
    }
    const system = message('developer', base, 'model.base_instructions')
    const input = message('user', title + '。先定位瓶颈，记录基线，然后实现修改并跑测试。')
    add('session_meta', {
      id: id(i),
      cwd: '/workspace/' + project,
      model_provider: 'openai',
      cli_version: '0.180.0',
      originator: 'Codex',
      git: { branch: 'feat/search-performance' },
      base_instructions: { text: base },
      ...(agent
        ? {
            parent_thread_id: id(i === 17 ? 14 : 0),
            agent_nickname: agentNames[i - 14],
            agent_path: '/root/' + agentNames[i - 14],
            agent_role: i === 17 ? 'reviewer' : 'worker',
          }
        : {}),
    })
    let j = 0
    for (let r = 0; r < rounds; r++) {
      const turn_id = 'turn-' + r
      ev('task_started', { turn_id, model_context_window: win })
      const model = models[(i + (root && r >= 5 ? 1 : 0)) % models.length]
      if (!r) {
        add('response_item', tools)
        add('response_item', system)
        add(
          'response_item',
          message(
            'developer',
            '## 项目技能\n- performance · 分析加载耗时\n- testing · 浏览器回归测试',
            'host_skills.instructions',
          ),
        )
        add(
          'response_item',
          message(
            'user',
            '# AGENTS.md instructions\n\n使用 pnpm 执行测试。保持 TypeScript 严格模式，提交前做键盘巡检。',
            'agents_md.instructions',
          ),
        )
      }
      add('turn_context', {
        turn_id,
        model,
        effort: 'high',
        collaboration_mode: { mode: r === 0 ? 'plan' : 'default' },
      })
      add(
        'response_item',
        r
          ? message(
              'user',
              [
                '继续，试一下拆分模块。',
                '缓存命中的情况怎么样？',
                '请补充慢网测试。',
                '看一下移动端。',
                '验证回归并比较数据。',
                '整理成一份变更摘要。',
              ][r - 1],
            )
          : input,
      )
      for (let k = 0; k < count / rounds; k++, j++) {
        const last = k === count / rounds - 1
        const duration = 4600 + i * 91 + (((j + i) * 5683) % 17300)
        time += duration
        if (root && j === 34) {
          add('compacted', {
            replacement_history: [
              tools,
              { ...system, content: [{ type: 'input_text', text: base + '\n记录包体积与慢网模式数据。' }] },
              input,
              { type: 'compaction', text: '已完成资源分析和路由拆分。下一步进行移动端与慢网回归测试。' },
            ],
          })
        }
        const agentIndex =
          root && [1, 3, 6].includes(j) ? 14 + [1, 3, 6].indexOf(j) : i === 14 && j === 2 ? 17 : -1
        const ask = agentIndex !== -1
        const cmd = commands[(i + j) % commands.length]
        const patch = !ask && j % 9 === 4
        const failed = !ask && j % 16 === 3
        const code = failed ? 1 : 0
        const call_id = 'call-' + j
        const diff =
          '*** Begin Patch\n*** Update File: ' +
          projects[j % projects.length] +
          '\n@@\n-import { History } from "./History"\n+const History = lazy(() => import("./History"))\n+// Load the panel only on demand.\n*** End Patch'
        const reasoning = 230 + (((j + i) * 97) % 1120)
        completed('Reasoning', {}, Math.round(duration * 0.46))
        item('reasoning', {
          summary: [{ type: 'summary_text', text: '检查依赖图和首屏资源，核对测试覆盖范围。' }],
        })
        if (last || k % 4 === 1) {
          const reply = last
            ? '### 验证结果\n\n' +
              text +
              '\n\n| 指标 | 修改前 | 修改后 |\n| --- | ---: | ---: |\n| 初始包 | 312 KB | 218 KB |\n| LCP | 2.9 s | 2.1 s |\n\n- 单元测试已通过\n- 键盘导航可用'
            : '我会逐个检查路由入口和依赖，确认哪些资源可以延迟加载。'
          time += Math.round(duration * 0.18)
          completed('AgentMessage', { content: [{ text: reply }] }, Math.round(duration * 0.18))
          add('response_item', { ...message('assistant', reply), phase: last ? 'final_answer' : 'commentary' })
        }
        if (!last) {
          if (ask)
            item('function_call', {
              name: 'spawn_agent',
              call_id,
              arguments: JSON.stringify({
                task_name: agentNames[agentIndex - 14],
                message: examples[agentIndex][0] + '，独立验证并汇报。',
              }),
            })
          else if (patch) item('custom_tool_call', { name: 'apply_patch', call_id, input: diff })
          else
            item('function_call', {
              name: 'exec_command',
              call_id,
              arguments: JSON.stringify({ cmd, workdir: '/workspace/' + project }),
            })
        }
        const input_tokens = 7800 + (root && j >= 34 ? j - 32 : j) * 4430 + ((j * 191) % 880)
        const output_tokens = reasoning + 310 + (((j + i) * 311) % 1650)
        const usage = {
          input_tokens,
          cached_input_tokens: Math.max(0, input_tokens - 4120 - (j % 5) * 910),
          output_tokens,
          reasoning_output_tokens: reasoning,
          total_tokens: input_tokens + output_tokens,
        }
        total += usage.total_tokens
        add('token_usage_record', {
          thread_id: id(i),
          response_id: 'resp-' + j,
          model,
          usage,
          thread_token_usage: { total_tokens: total },
        })
        if (!last) {
          const ms = 1200 + ((j * 1921) % 8200)
          time += ms
          let output = ''
          if (ask) {
            completed('SubAgentActivity', { kind: 'started', agent_thread_id: id(agentIndex) }, ms)
            output = JSON.stringify({ agent_id: id(agentIndex), status: 'started' })
          } else if (patch) output = 'Success. Updated ' + projects[j % projects.length]
          else {
            output = failed
              ? 'Error: expected first result to receive focus\n1 failed · 42 passed'
              : cmd.startsWith('rg')
                ? 'src/pages/Search.tsx:30:  return <Search />\nsrc/api/client.ts:22:  return search(query)'
                : cmd.includes('SKILL')
                  ? '# Performance\n\n将脚本加载时间、网络耗时、绘制耗时分别对比。'
                  : [
                      '// Search route\nconst results = await client.search(query)\nreturn results.map(toViewModel)\n',
                      'Build complete · 218 KB\n42 passed, 0 failed\n',
                    ][j % 2].repeat(95 + ((j * 7) % 130))
            completed(
              'CommandExecution',
              {
                command: ['/bin/bash', '-lc', cmd],
                duration_ms: ms,
                aggregated_output: output,
                exit_code: code,
                status: failed ? 'failed' : 'completed',
              },
              ms,
            )
          }
          item(patch ? 'custom_tool_call_output' : 'function_call_output', {
            call_id,
            output: ask || patch ? output : 'Process exited with code ' + code + '\nOutput:\n' + output,
          })
        }
        ev('token_count', {
          info: { last_token_usage: usage, total_token_usage: { total_tokens: total }, model_context_window: win },
          rate_limits: {
            limit_id: 'codex',
            primary: { used_percent: 32, window_minutes: 300, resets_at: Math.floor(now / 1000) + 7200 },
          },
        })
        if (root && [13, 22, 31, 42].includes(j))
          item('agent_message', {
            author: id(14 + [13, 22, 31, 42].indexOf(j)),
            recipient: id(i),
            content: [{ text: 'FINAL_ANSWER\n' + text }],
          })
        if (root && [7, 16, 26].includes(j))
          item('agent_message', {
            author: id(14 + [7, 16, 26].indexOf(j)),
            recipient: id(i),
            content: [{ text: '已定位相关模块，正在运行回归测试。' }],
          })
      }
      ev('task_complete', { turn_id })
      time += 24000
    }
    return parser.finish()
  })
}
