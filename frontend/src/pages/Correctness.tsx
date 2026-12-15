import { useState } from 'react'
import { CheckCircle2, ClipboardCheck, ListChecks, Play, ShieldCheck, XCircle } from 'lucide-react'
import type { RunState, Validation, ValidationCase } from '../api'
import { Dialog, Empty, ErrorMessage, MetricStrip, PageHeader, Pagination, RunNotice } from '../components'

const PAGE_SIZE = 5
const outcome = (value: { documents: number; matches: number } | null) =>
  value ? `${value.documents} ${value.documents === 1 ? 'doc' : 'docs'} / ${value.matches} ${value.matches === 1 ? 'hit' : 'hits'}` : 'Engine error'

export function CorrectnessPage({ run }: { run: RunState<Validation, undefined> }) {
  const [page, setPage] = useState(1)
  const [detail, setDetail] = useState<ValidationCase>()
  const result = run.result
  return <div className="flow-page">
    <PageHeader title="Correctness" subtitle="Check all four implementations against the same expected results."
      action={<button className="button primary" type="button" disabled={run.busy} onClick={() => { setPage(1); void run.start(undefined) }}>
        <Play size={15} aria-hidden /> Run Validation
      </button>} />
    <section className="surface" aria-label="Validation summary">
      <MetricStrip items={[
        { label: 'Total tests', value: result?.total ?? '—', icon: ListChecks },
        { label: 'Passed tests', value: result?.passed ?? '—', icon: CheckCircle2 },
        { label: 'Failed tests', value: result?.failed ?? '—', icon: XCircle },
        { label: 'Validation status', value: <span className="validation-value">
          {run.busy ? 'Running' : run.error ? 'Run failed' : result ? result.failed ? 'Failures found' : 'All tests passed' : 'Awaiting run'}
        </span>, icon: ShieldCheck },
      ]} />
    </section>
    <ErrorMessage>{run.error}</ErrorMessage>
    <RunNotice {...run} />
    <section className="surface table-panel" aria-labelledby="test-results-title">
      <div className="panel-heading"><h2 id="test-results-title">Test results</h2><span className="muted">Docs / hits</span></div>
      {result ? <>
        <table className="data-table correctness-table" aria-labelledby="test-results-title">
          <thead><tr><th>Test ID</th><th>Test case</th><th>Expected result</th><th>Java result</th><th>C result</th><th>Status</th></tr></thead>
          <tbody>{result.tests.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map(item => <tr key={item.id}>
            <td data-label="Test ID">{item.id}</td>
            <td data-label="Test case"><button type="button" className="table-button" onClick={() => setDetail(item)}>{item.name}</button></td>
            <td data-label="Expected result">{outcome(item.expected)}</td>
            <td data-label="Java result"><span className="test-mode">Seq</span> {outcome(item.actual.java_sequential)}
              <br /><span className="test-mode">Par</span> {outcome(item.actual.java_parallel)}</td>
            <td data-label="C result"><span className="test-mode">Seq</span> {outcome(item.actual.c_sequential)}
              <br /><span className="test-mode">Par</span> {outcome(item.actual.c_parallel)}</td>
            <td data-label="Status"><span className={`status ${item.passed ? 'completed' : 'failed'}`}>{item.passed ? 'Passed' : 'Failed'}</span></td>
          </tr>)}</tbody>
        </table>
        <Pagination page={page} size={PAGE_SIZE} total={result.total} change={setPage} />
      </> : !run.busy && <Empty icon={ClipboardCheck} title="No validation results yet">
        Run the ten tests to verify counts, result order, previews, and worker assignments.
      </Empty>}
    </section>
    <p className="page-note">The suite uses hand-checked fixtures. It includes empty inputs, non-overlapping matches, uneven partitions, and more workers than documents.</p>
    {detail && <Dialog title={`${detail.id} · ${detail.name}`} onClose={() => setDetail(undefined)}>
      <p>Expected: {outcome(detail.expected)}. Parallel runs used {detail.threads} workers.</p>
      {detail.errors.length > 0 ? <ul className="validation-errors">{detail.errors.map(error => <li key={error}>{error}</li>)}</ul>
        : <p>All four engines produced the expected counts and identical ordered results and previews.</p>}
    </Dialog>}
  </div>
}
