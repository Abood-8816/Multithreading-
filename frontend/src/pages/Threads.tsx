import { useEffect, useState } from 'react'
import { ArrowRight, Combine, Files, GitMerge, Layers3, Play, RotateCcw, Split, Workflow } from 'lucide-react'
import {
  api, errorText, queryError, type Dataset, type Language, type RunState, type SearchInput, type SearchResult,
  type Telemetry, type Worker,
} from '../api'
import {
  DatasetSelect, Empty, ErrorMessage, LanguageSelect, PageHeader, Pagination, RunNotice, ms, number,
} from '../components'

const PAGE_SIZE = 4
const REPLAY_MS = 3200
const STAGE_CUE_MS = 260
const workflow = [
  { label: 'Documents', icon: Files }, { label: 'Task Partitioning', icon: Split },
  { label: 'Worker Threads', icon: Layers3 }, { label: 'Thread Joining', icon: GitMerge },
  { label: 'Merge Results', icon: Combine },
]

function workerState(worker: Worker, playhead: number | null) {
  if (playhead === null || playhead >= worker.end_ns) return 'Completed'
  if (playhead < worker.start_ns) return 'Ready'
  return 'Running'
}

export function ThreadPage({ run, datasets }: { run: RunState<SearchResult, SearchInput>; datasets: Dataset[] }) {
  const [query, setQuery] = useState(run.result?.query ?? 'parallel processing')
  const [dataset, setDataset] = useState(run.result?.dataset.id ?? 'demo-1000')
  const [language, setLanguage] = useState<Language>(run.result?.language ?? 'java')
  const [count, setCount] = useState(run.result?.threads ?? 4)
  const [trace, setTrace] = useState<{ id: string; data: Telemetry }>()
  const [page, setPage] = useState(1)
  const [problem, setProblem] = useState('')
  const [traceError, setTraceError] = useState('')
  const [playhead, setPlayhead] = useState<number | null>(null)
  const [replay, setReplay] = useState(0)
  const id = run.id
  const telemetry = trace?.id === id ? trace?.data : undefined
  const elapsed = telemetry?.end_ns ?? 0
  const maxEnd = telemetry ? Math.max(...telemetry.workers.map(worker => worker.end_ns)) : 0
  const workers = telemetry?.workers.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE) ?? []
  let stage = run.busy ? 0 : -1
  if (telemetry) stage = playhead === null || playhead >= telemetry.joined_ns ? 4
    : playhead < telemetry.partitioned_ns ? 1 : playhead < maxEnd ? 2 : 3

  useEffect(() => {
    if (!id || !run.result) return
    const controller = new AbortController()
    setTraceError('')
    api<Telemetry>(`/telemetry/${id}`, { signal: controller.signal })
      .then(data => setTrace({ id, data }))
      .catch(cause => { if (!controller.signal.aborted) setTraceError(errorText(cause)) })
    return () => controller.abort()
  }, [id, run.result])

  useEffect(() => {
    if (!elapsed || replay === 0) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setPlayhead(null)
      return
    }
    const start = performance.now()
    let frame: number
    function advance(time: number) {
      const replayTime = time - start
      const fraction = Math.max(0, (replayTime - STAGE_CUE_MS) / REPLAY_MS)
      if (replayTime >= REPLAY_MS + 2 * STAGE_CUE_MS) setPlayhead(null)
      else {
        setPlayhead(Math.min(fraction, 1) * elapsed)
        frame = requestAnimationFrame(advance)
      }
    }
    frame = requestAnimationFrame(advance)
    return () => cancelAnimationFrame(frame)
  }, [elapsed, replay])

  return <div className="flow-page">
    <PageHeader title="Thread Visualizer" subtitle="Follow the document scan from task assignment to the final merge." />
    <form className="surface control-panel trace-controls" onSubmit={event => {
      event.preventDefault()
      const error = queryError(query)
      setProblem(error ?? '')
      if (error) return
      setReplay(0); setPlayhead(null); setPage(1)
      void run.start({ query, dataset, language, threads: count })
    }}>
      <label className="field">Search query<input value={query} maxLength={128} onChange={event => setQuery(event.target.value)} /></label>
      <DatasetSelect datasets={datasets} value={dataset} onChange={setDataset} />
      <LanguageSelect value={language} onChange={setLanguage} />
      <label className="field">Worker count<select value={count} onChange={event => setCount(Number(event.target.value))}>
        <option value="1">1 (sequential)</option>{[2, 4, 8, 16].map(workers => <option key={workers}>{workers}</option>)}
      </select></label>
      <button className="button primary control-submit" type="submit" disabled={run.busy}><Play size={15} aria-hidden /> Run Trace</button>
    </form>

    <ErrorMessage>{problem || run.error || traceError}</ErrorMessage>
    <RunNotice {...run} />
    <ol className="workflow surface" aria-label="Search workflow">
      {workflow.map(({ label, icon: Icon }, index) => <li key={label} className={stage === index ? 'active-stage' : ''}
        aria-current={stage === index ? 'step' : undefined}>
        <span className="workflow-icon"><Icon size={19} strokeWidth={1.8} aria-hidden /></span>
        <span>{index === 2 && (run.result?.threads ?? count) === 1 ? 'Calling Thread' : label}</span>
        {index < workflow.length - 1 && <ArrowRight className="workflow-arrow" size={16} aria-hidden />}
      </li>)}
    </ol>
    {telemetry ? <>
      <div className="trace-heading flex items-center justify-between gap-3">
        <span className="trace-source"><i />{playhead !== null ? 'Replay of measured timestamps' : 'Measured engine telemetry'}</span>
        <button className="button secondary compact" type="button" onClick={() => { setPlayhead(0); setReplay(value => value + 1) }}>
          <RotateCcw size={15} aria-hidden /> Replay timeline
        </button>
      </div>
      <div className="thread-split">
        <section className="surface timeline-panel">
          <div className="panel-heading"><h2>Thread timeline</h2><span className="muted">{ms(elapsed)} ms total</span></div>
          <div className="timeline" role="img" aria-label="Measured thread timeline">
            <div className="timeline-scale"><span>0</span><span>{ms(elapsed / 2)} ms</span><span>{ms(elapsed)} ms</span></div>
            {workers.map(worker => {
              const end = playhead === null ? worker.end_ns : Math.min(worker.end_ns, playhead)
              return <div className="timeline-row" key={worker.id}>
                <span>T{worker.id}</span>
                <div className="timeline-track">
                  <span className={`interval ${worker.id % 2 === 0 ? 'interval-dark' : ''}`}
                    title={`Worker ${worker.id}: +${ms(worker.start_ns)} to +${ms(worker.end_ns)} ms`}
                    style={{ left: `${worker.start_ns / elapsed * 100}%`, width: `${Math.max(0, end - worker.start_ns) / elapsed * 100}%` }} />
                  {playhead !== null && <span className="playhead" aria-hidden style={{ left: `${playhead / elapsed * 100}%` }} />}
                </div>
              </div>
            })}
          </div>
          <p className="timeline-note">{run.result?.threads === 1
            ? 'Sequential mode scans every document on the calling thread.'
            : 'When bars overlap, workers were active during the same interval. Overlap can include scheduling and waiting time.'}</p>
        </section>
        <section className="surface table-panel">
          <div className="panel-heading"><h2>Worker details</h2><span className="muted">{number(telemetry.workers.length)} {telemetry.workers.length === 1 ? 'worker' : 'workers'}</span></div>
          <table className="data-table worker-table" aria-label="Worker details">
            <thead><tr><th>ID</th><th>Assigned</th><th>Processed</th><th>Progress</th><th>Duration</th><th>State</th><th>Matches</th></tr></thead>
            <tbody>{workers.map(worker => {
              const state = workerState(worker, playhead)
              const done = state === 'Completed'
              const assigned = worker.to - worker.from
              return <tr key={worker.id}>
                <td data-label="ID">T{worker.id}</td>
                <td data-label="Assigned" title={assigned ? `Documents ${worker.from + 1}–${worker.to}` : 'No documents assigned'}>{number(assigned)}</td>
                <td data-label="Processed">{done ? number(worker.processed) : state === 'Ready' ? '0' : '—'}</td>
                <td data-label="Progress">{done ? <><progress aria-label={`T${worker.id} progress`} max={100} value={100} /> <span className="sr-only">100%</span></>
                  : state === 'Running' ? <progress aria-label={`T${worker.id} running; intermediate counts were not sampled`} /> : '0%'}</td>
                <td data-label="Duration">{done ? `${ms(worker.end_ns - worker.start_ns)} ms` : '—'}</td>
                <td data-label="State"><span className={`status ${state.toLowerCase()}`}>{state}</span></td>
                <td data-label="Matches">{done ? number(worker.matches) : '—'}</td>
              </tr>
            })}</tbody>
          </table>
          <Pagination page={page} size={PAGE_SIZE} total={telemetry.workers.length} change={setPage} />
        </section>
      </div>
      <p className="page-note">Replay stretches measured worker intervals and holds partition and merge cues for readability. Intermediate counts were not sampled.</p>
    </> : run.result && !traceError ? <p className="muted" role="status">Loading measured intervals…</p> : !run.busy &&
      <section className="surface">
        <Empty icon={Workflow} title={run.error || traceError ? 'Trace failed' : 'No thread trace yet'}>
          {run.error || traceError ? 'Resolve the run error and start a new trace.' : 'Choose one worker for a sequential scan, or several workers to see concurrent scans and thread joining.'}
        </Empty>
      </section>}
  </div>
}
