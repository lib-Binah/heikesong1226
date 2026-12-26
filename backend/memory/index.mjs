import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { createCloud } from './memorax.mjs'

const hash = value => createHash('sha256').update(value).digest('hex')

function requireId(id) {
  if (typeof id !== 'string' || !id.trim()) throw new Error('缺少有效的学生或记录编号')
  return id
}

// Each file belongs to one student and one mode. Synchronous read-modify-write
// sections are atomic within the single server process, even across sessions.
function storage(path) {
  function read() {
    try {
      const data = JSON.parse(readFileSync(path, 'utf8'))
      if (!Array.isArray(data)) throw new Error('学习记录格式错误')
      return data
    } catch (error) {
      if (error.code === 'ENOENT') return []
      throw new Error('学习记录无法读取，请检查数据目录')
    }
  }
  function write(data) {
    const tmp = path + '.' + randomUUID() + '.tmp'
    try {
      mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
      writeFileSync(tmp, JSON.stringify(data), { mode: 0o600, flag: 'wx' })
      renameSync(tmp, path)
    } catch {
      try { unlinkSync(tmp) } catch { /* No temporary file to clean up. */ }
      throw new Error('学习记录无法保存，请检查数据目录')
    }
  }
  return { path, read, write }
}

function basicStore({ read, write }) {
  return {
    async list() {
      return structuredClone(read())
    },
    async put(record) {
      requireId(record?.id)
      const rows = read()
      const index = rows.findIndex(row => row.id === record.id)
      rows[index === -1 ? rows.length : index] = structuredClone(record)
      write(rows)
      return { pending: false }
    },
    async remove(id) {
      requireId(id)
      write(read().filter(row => row.id !== id))
      return { pending: false }
    },
  }
}

export function createMemory({ mode, studentId, dir = '.data', ...options } = {}) {
  requireId(studentId)
  if (mode === 'empty') {
    return {
      async list() { return [] },
      async put() { return { skipped: true } },
      async remove() { return { pending: false } },
    }
  }
  if (mode === 'temporary') {
    let rows = []
    return basicStore({ read: () => rows, write: next => { rows = next } })
  }
  if (mode !== 'local' && mode !== 'cloud') throw new Error('未知的记忆模式')
  const subject = hash(studentId)
  const store = storage(resolve(dir, mode, subject + '.json'))
  if (mode === 'local') return basicStore(store)
  return createCloud({ ...options, subject, store, key: id => hash(requireId(id)) })
}
