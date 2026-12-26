// MemoraX v0.1.0 https://www.memoraxai.com/docs/api/zh/
import { createHash, randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'

const APP = 'learnmind-v1'
const digest = data => createHash('sha256').update(JSON.stringify(data)).digest('hex')
const busy = new Map()
const pending = () => new Error('MemoraX 证据同步中，暂时不能生成学习建议，请稍后重试')
const revoked = () => new Error('该记录已停止引用，不允许重新写入')

// Serialize publication per student, including across newly created sessions.
// Revocation is synchronous and takes priority over any in-flight requests.
function serialize(path, action) {
  const result = (busy.get(path) ?? Promise.resolve()).then(action)
  const tail = result.catch(() => {}).finally(() => {
    if (busy.get(path) === tail) busy.delete(path)
  })
  busy.set(path, tail)
  return result
}

function eventTime(record) {
  const value = record.at ?? record.occurredAt ?? record.createdAt ?? record.updatedAt
  const time = typeof value === 'string' ? Date.parse(value) : value
  return Number.isSafeInteger(time) && time >= 1e12 && time < 1e13 ? time : Date.now()
}

function decode(hit) {
  if (hit.raw_text_missing || typeof hit.memory !== 'string') return null
  // Some projections add a speaker prefix or return the original user message.
  try {
    const text = hit.memory
    const item = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1))
    return item?.role === 'user' ? JSON.parse(item.content) : item
  } catch {
    return null
  }
}

function transport({ apiKey = process.env.MEMORAX_API_KEY, fetchImpl = fetch,
  baseUrl = process.env.MEMORAX_BASE_URL || 'https://platform.memoraxai.com' }) {
  if (typeof apiKey !== 'string' || !apiKey.trim()) throw new Error('缺少服务端 MEMORAX_API_KEY')
  const base = URL.parse(baseUrl)
  if (!base || base.username || base.password || base.search || base.hash ||
    (base.protocol !== 'https:' && !(base.protocol === 'http:' &&
      ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname)))) {
    throw new Error('请为 MemoraX 配置安全的服务地址')
  }
  return async (route, signal, body) => {
    let response, result
    try {
      response = await fetchImpl(base.href.replace(/\/+$/, '') + '/v1/memories/' + route, {
        method: body ? 'POST' : 'GET',
        headers: { Authorization: 'Token ' + apiKey.trim(), 'Content-Type': 'application/json' },
        redirect: 'error', signal,
        body: body ? JSON.stringify(body) : undefined,
      })
      if (response.ok) result = await response.json()
    } catch {
      // Never include remote response bodies, tokens or student data in errors.
      throw new Error(signal.aborted ? 'MemoraX 请求超时' : 'MemoraX 网络或响应异常')
    }
    if (!response.ok) {
      const reason=({400:'请求格式不符合接口要求',401:'请检查密钥是否有效',403:'请检查项目和密钥的读写权限',
        422:'提交的数据没有通过接口校验',429:'请求过于频繁或额度不足，请稍后重试'})[response.status]
      throw new Error('MemoraX HTTP ' + response.status + '，' + (reason||'服务暂时不可用，请稍后重试'))
    }
    if (!result || result.success === false) throw new Error('MemoraX 请求失败')
    return result
  }
}

export function createCloud(options) {
  const { store, subject, key, timeoutMs = 120_000, pollMs = 1000, readAttempts = 4 } = options
  const request = transport(options)
  const user = APP + '-' + subject

  // Only locators, checksums and revision state live here. Never store answers or
  // profile content. Keep old locators for the operator's console deletion check.
  function update(row, changes) {
    const rows = store.read()
    const item = rows.find(r => r.sessionId === row.sessionId)
    if (!item) throw pending()
    if (item.state === 'revoked') {
      if (changes.taskId) {
        item.taskId = changes.taskId
        store.write(rows)
      }
      throw revoked()
    }
    if (changes.state === 'active') {
      for (const other of rows) {
        if (other.key === row.key && other.state === 'active') other.state = 'superseded'
      }
    }
    Object.assign(item, changes)
    store.write(rows)
    Object.assign(row, changes)
  }

  async function search(signal, sessionId) {
    const and = [{ app_id: { eq: APP } }]
    if (sessionId) and.push({ session_id: { eq: sessionId } })
    const { data } = await request('search', signal, {
      user_id: user, filters: { and },
      query: 'LearnMind 学习画像 作答证据 偏好 进度 ' + (sessionId || ''),
      mode: 'fast', output_mode: 'raw', return_raw_text: true,
      top_k: 50, min_semantic_similarity: 0,
    })
    if (data?.status !== 'completed' || !Array.isArray(data.data)) {
      throw new Error('MemoraX 检索未完成')
    }
    const found = new Map()
    for (const hit of data.data) {
      if (hit?.user_id !== user || (hit.app_id != null && hit.app_id !== APP)) continue
      const item = decode(hit)
      if (item?.app !== APP || item.subject !== user || !item.sessionId ||
          (hit.session_id != null && item.sessionId !== hit.session_id) ||
          (hit.agent_id != null && item.agent !== hit.agent_id)) continue
      if (typeof hit.id !== 'string' || !hit.id) continue
      found.set(item.sessionId, { item, memoryId: hit.id })
    }
    return found
  }

  async function verify(row, signal, found, attempts) {
    // Search returns ranked results, not an inventory. Target missing revisions
    // by their exact session and refuse partial snapshots or stale substitutes.
    let hit = found?.get(row.sessionId)
    for (let i = 0; !hit && i < attempts; i++) {
      if (i) await pause(signal)
      hit = (await search(signal, row.sessionId)).get(row.sessionId)
    }
    if (!hit) throw pending()
    if (digest(hit.item) !== row.digest || key(hit.item.record?.id) !== row.key ||
        (row.memoryId && row.memoryId !== hit.memoryId)) {
      throw new Error('MemoraX 原文或来源校验失败')
    }
    return { record: hit.item.record, memoryId: hit.memoryId }
  }

  async function pause(signal) {
    try { await delay(pollMs, undefined, { signal }) } catch { throw pending() }
  }

  async function publish(row, signal) {
    while (row.state === 'accepted') {
      const status = await request('add/status/' + row.taskId, signal)
      if (status.task_id !== row.taskId) throw new Error('MemoraX 写入任务编号不匹配')
      if (status.status === 'processing') {
        await pause(signal)
        continue
      }
      if (status.status === 'failed' || status.memory?.total === 0) {
        update(row, { state: 'failed' })
        throw new Error('MemoraX 写入任务失败，请重试')
      }
      if (status.status !== 'success') throw new Error('MemoraX 写入状态异常')
      update(row, { state: 'confirming' })
    }
    const { memoryId } = await verify(row, signal, null, readAttempts)
    if (row.state === 'confirming') update(row, { state: 'active', memoryId })
    return { pending: false, taskId: row.taskId, sessionId: row.sessionId, memoryId }
  }

  async function save(record) {
    const id = key(record.id)
    const signal = AbortSignal.timeout(timeoutMs)
    const rows = store.read()
    const history = rows.filter(r => r.key === id)
    if (history.some(r => r.state === 'revoked')) throw revoked()
    const checksum = digest(record)
    const previous = history.at(-1)
    if (previous && ['accepted', 'confirming', 'active'].includes(previous.state)) {
      if (previous.checksum === checksum) return publish(previous, signal)
      if (previous.state !== 'active') throw pending()
    }
    const sessionId = randomUUID()
    const agent = record.agent || (record.kind === 'attempt' ? 'grader' : 'memory-manager')
    const item = { app: APP, subject: user, agent, sessionId, revision: history.length + 1,
      scope: record.scope || 'student', record }
    const content = JSON.stringify(item)
    if (content.length > 12_000) throw new Error('单条 MemoraX 记录超出 12000 字符')
    const row = { key: id, sessionId, checksum, digest: digest(item), state: 'submitting' }
    store.write([...rows, row])
    const { data } = await request('add', signal, {
      user_id: user, app_id: APP, agent_id: agent, session_id: sessionId,
      // Work records use the default writer. Read the original message
      // back and verify it before allowing a new revision into the profile.
      async_mode: true, mode: 'default', content_type: 'work', add_only: true,
      messages: [{ role: 'user', content, timestamp: eventTime(record) }],
    })
    if (data?.status !== 'accepted' || typeof data.task_id !== 'string' ||
        !/^[\w-]+$/.test(data.task_id)) throw new Error('MemoraX 未返回有效的写入任务编号')
    update(row, { state: 'accepted', taskId: data.task_id })
    return publish(row, signal)
  }

  async function list() {
    const signal = AbortSignal.timeout(timeoutMs)
    for (const row of store.read()) {
      if (row.state === 'accepted' || row.state === 'confirming') await publish(row, signal)
    }
    const current = () => store.read().filter(row => row.state === 'active')
    const rows = current()
    const found = await search(signal)
    const result = []
    for (const row of rows) {
      result.push((await verify(row, signal, found, 1)).record)
    }
    if (rows.length !== current().length) throw pending()
    return result
  }

  return {
    list: () => serialize(store.path, list),
    async put(record) {
      key(record?.id)
      const copy = JSON.parse(JSON.stringify(record))
      return serialize(store.path, () => save(copy))
    },
    async remove(id) {
      const target = key(id)
      const rows = store.read()
      const history = rows.filter(row => row.key === target)
      for (const row of history) row.state = 'revoked'
      if (!history.length) rows.push({ key: target, state: 'revoked' })
      store.write(rows)
      // API v0.1.0 offers no confirmed delete-by-ID endpoint.
      return { pending: true }
    },
  }
}
