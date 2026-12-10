'use strict'
// Fractional retry.attempts must never collapse to 0 (= retry forever); stripCacheControl only touches block-level fields.
const test = require('node:test')
const assert = require('node:assert')
const L = require('./logic')

const prov = (extra = {}) => ({ format: 2, providers: { glm: { baseUrl: 'https://x.example', token: 't', model: 'm', ...extra } } })

test('global retry.attempts between 0 and 1 rounds up to 1, not to unlimited', () => {
  assert.strictEqual(L.parseCfg({ ...prov(), retry: { attempts: 0.5 } }).retry.attempts, 1)
  assert.strictEqual(L.parseCfg({ ...prov(), retry: { attempts: 0 } }).retry.attempts, 0, 'an explicit 0 still means unlimited')
  assert.strictEqual(L.parseCfg({ ...prov(), retry: { attempts: 2.7 } }).retry.attempts, 2)
})

test('per-provider retry.attempts between 0 and 1 rounds up to 1, not to unlimited', () => {
  const cfg = L.parseCfg({ ...prov({ retry: { attempts: 0.5 } }) })
  assert.strictEqual(cfg.providers.glm.retryCfg.attempts, 1)
  const zero = L.parseCfg({ ...prov({ retry: { attempts: 0 } }) })
  assert.strictEqual(zero.providers.glm.retryCfg.attempts, 0)
})

test('stripCacheControl clears system, message blocks and tools, but not tool_use.input or input_schema', () => {
  const cc = { type: 'ephemeral' }
  const body = {
    model: 'm',
    system: [{ type: 'text', text: 's', cache_control: cc }],
    tools: [{ name: 't', cache_control: cc, input_schema: { type: 'object', properties: { cache_control: { type: 'string' } } } }],
    messages: [
      { role: 'assistant', content: [{ type: 'tool_use', id: 'x', name: 't', cache_control: cc, input: { cache_control: 'keep-me' } }] },
      { role: 'user', content: [{ type: 'text', text: 'hi', cache_control: cc }] },
    ],
  }
  const out = JSON.parse(L.rewriteBody(Buffer.from(JSON.stringify(body)), { stripCacheControl: true }).body.toString())
  assert.strictEqual(out.system[0].cache_control, undefined)
  assert.strictEqual(out.tools[0].cache_control, undefined)
  assert.strictEqual(out.messages[0].content[0].cache_control, undefined)
  assert.strictEqual(out.messages[1].content[0].cache_control, undefined)
  assert.strictEqual(out.messages[0].content[0].input.cache_control, 'keep-me')
  assert.deepStrictEqual(out.tools[0].input_schema.properties.cache_control, { type: 'string' })
})

test('retry.attempts above 30 is capped at 30, in the global and the per-provider setting', () => {
  assert.strictEqual(L.parseCfg({ ...prov(), retry: { attempts: 99 } }).retry.attempts, 30)
  assert.strictEqual(L.parseCfg({ ...prov({ retry: { attempts: 99 } }) }).providers.glm.retryCfg.attempts, 30)
})

test('failover.cooldownMs: a negative value uses the 10 minute default, 0 is raised to a minute, big values are capped at 2 hours', () => {
  const cd = (v) => L.parseCfg({ ...prov(), failover: { cooldownMs: v } }).cooldownMs
  assert.strictEqual(cd(-5), 600000)
  assert.strictEqual(cd(0), 60000)
  assert.strictEqual(cd(9e9), 7200000)
})

test('idleTimeoutMs: 0 or a negative value uses the 5 minute default, small values are raised to a second', () => {
  const idle = (v) => L.parseCfg({ ...prov(), idleTimeoutMs: v }).idleTimeoutMs
  assert.strictEqual(idle(0), 300000)
  assert.strictEqual(idle(-1), 300000)
  assert.strictEqual(idle(5), 1000)
})
