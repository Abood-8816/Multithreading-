import { useCallback, useEffect, useRef, useState } from 'react'

export type Language = 'java' | 'c'
export type Dataset = { id: string; label: string; count: number; kind: 'generated' | 'custom'; seed?: number }
export type SystemInfo = {
  os: string; distribution: string; kernel: string; cpu: string; logical_cpus: number;
  reported_cores: number | null; memory_mib: number | null; java: string; compiler: string; libc: string; python: string
}
export type SearchInput = { query: string; dataset: string; language: Language; threads: number }
export type SearchResult = {
  scanned: number; matches: number; matched_documents: number; load_ns: number; elapsed_ns: number
  query: string; language: Language; threads: number; dataset: Dataset
}
export type Hit = { index: number; name: string; count: number; preview: string }
export type HitPage = { total: number; page: number; items: Hit[] }
export type DocumentText = { name: string; text: string }
export type Worker = {
  id: number; from: number; to: number; processed: number; matches: number; start_ns: number; end_ns: number
  state: 'completed'
}
export type Telemetry = { partitioned_ns: number; joined_ns: number; end_ns: number; workers: Worker[] }
export type BenchmarkInput = { query: string; dataset: string; threads: number[]; repetitions: number }
export type BenchmarkRow = {
  language: Language; mode: 'sequential' | 'parallel'; threads: number; median_ns: number; speedup: number;
  efficiency: number; throughput: number; improvement: number; samples_ns: number[]; load_ns: number; warmups: number
}
export type BenchmarkResult = {
  rows: BenchmarkRow[]; dataset: Dataset; repetitions: number; query: string; system: SystemInfo;
  scanned: number; matched_documents: number; matches: number; measured_at: string
}
type Count = { documents: number; matches: number }
export type ValidationCase = {
  id: string; name: string; expected: Count; actual: Record<`${Language}_${'sequential' | 'parallel'}`, Count | null>;
  errors: string[]; threads: number; passed: boolean
}
export type Validation = { total: number; passed: number; failed: number; tests: ValidationCase[] }
type Job<T> = {
  id: string; status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled'; message: string; result: T | null
}

export const demoDatasets: Dataset[] = [100, 1000, 10000, 50000].map(count => ({
  id: `demo-${count}`, label: `${count.toLocaleString('en-US')} documents`, count, kind: 'generated',
}))

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api${path}`, init)
  if (!response.ok) {
    const body = await response.json().catch(() => null)
    const detail = body?.detail
    const validationMessage = Array.isArray(detail) ? detail[0]?.msg : undefined
    throw new Error(typeof detail === 'string' ? detail : validationMessage ?? `The server returned HTTP ${response.status}.`)
  }
  return response.json()
}

export function errorText(error: unknown) {
  if (error instanceof TypeError) return 'Cannot connect to the local server. Check that it is running and try again.'
  return error instanceof Error ? error.message : 'The request failed.'
}

export function queryError(query: string) {
  if (!query.trim()) return 'Enter a keyword or phrase.'
  if (new TextEncoder().encode(query).length > 128) return 'Use a query of at most 128 UTF-8 bytes.'
  return undefined
}

export function useRun<Result, Input>(endpoint: string) {
  const [job, setJob] = useState<Job<Result>>()
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const locked = useRef(false)
  const activeId = useRef<string | undefined>(undefined)
  const id = job?.id
  const pending = job?.status === 'queued' || job?.status === 'running'

  async function start(input: Input) {
    if (locked.current) return
    locked.current = true
    activeId.current = undefined
    setError('')
    setSubmitting(true)
    setJob(undefined)
    try {
      const next = await api<Job<Result>>(endpoint, {
        method: 'POST',
        ...(input === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) }),
      })
      activeId.current = next.id
      setJob(next)
    } catch (cause) {
      setError(errorText(cause))
      locked.current = false
    } finally {
      setSubmitting(false)
    }
  }

  const apply = useCallback((next: Job<Result>) => {
    if (activeId.current !== next.id) return
    if (next.status === 'failed') setError(next.message)
    if (next.status !== 'queued' && next.status !== 'running') {
      activeId.current = undefined
      locked.current = false
    }
    setJob(current => current?.id === next.id && (current.status === 'queued' || current.status === 'running') ? next : current)
  }, [])

  useEffect(() => {
    if (!id || !pending) return
    const controller = new AbortController()
    let timer: number | undefined
    async function poll() {
      try {
        const next = await api<Job<Result>>(`/jobs/${id}`, { signal: controller.signal })
        if (controller.signal.aborted) return
        apply(next)
        if (next.status === 'queued' || next.status === 'running') timer = window.setTimeout(poll, 250)
      } catch (cause) {
        if (controller.signal.aborted) return
        apply({ id: id!, status: 'failed', message: errorText(cause), result: null })
      }
    }
    void poll()
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [id, pending, apply])

  async function cancel() {
    if (!id || !pending) return
    try {
      apply(await api<Job<Result>>(`/jobs/${id}`, { method: 'DELETE' }))
    } catch (cause) {
      setError(errorText(cause))
    }
  }

  return {
    id, result: job?.result ?? null, error, busy: submitting || pending,
    canCancel: Boolean(id && pending), message: job?.message ?? (submitting ? 'Starting the run…' : ''),
    cancelled: job?.status === 'cancelled', start, cancel,
  }
}

export type RunState<Result, Input> = ReturnType<typeof useRun<Result, Input>>
