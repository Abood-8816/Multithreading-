import { useState } from 'react'
import { Activity, ChartColumnIncreasing, ChevronDown, Clock3, Download, Gauge, Play, Zap } from 'lucide-react'
import {
  Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts'
import { queryError, type BenchmarkInput, type BenchmarkResult, type Dataset, type RunState } from '../api'
import {
  DatasetSelect, Empty, ErrorMessage, MetricStrip, PageHeader, Pagination, RunNotice, lang, ms, number, percent, ratio,
} from '../components'

const charts = [
  { id: 'time', tab: 'Execution time', title: 'Execution Time', unit: 'ms' },
  { id: 'speedup', tab: 'Speedup', title: 'Speedup', unit: '×' },
  { id: 'efficiency', tab: 'Efficiency', title: 'Parallel Efficiency', unit: '%' },
] as const
const JAVA = '#282725'
const C = '#F5BF42'
const COLORS = { java: JAVA, c: C }
const PAGE_SIZE = 5

export default function PerformancePage({ run, datasets }: {
  run: RunState<BenchmarkResult, BenchmarkInput>; datasets: Dataset[]
}) {
  const report = run.result
  const [query, setQuery] = useState(report?.query ?? 'parallel processing')
  const [dataset, setDataset] = useState(report?.dataset.id ?? 'demo-1000')
  const [threads, setThreads] = useState(report?.rows.filter(row => row.language === 'java' && row.threads > 1).map(row => row.threads)
    ?? [2, 4, 8])
  const [repetitions, setRepetitions] = useState(report?.repetitions ?? 5)
  const [chart, setChart] = useState<typeof charts[number]>(charts[0])
  const [selected, setSelected] = useState('')
  const [page, setPage] = useState(1)
  const [exporting, setExporting] = useState(false)
  const [problem, setProblem] = useState('')
  const row = report?.rows.find(item => `${item.language}-${item.threads}` === selected)
    ?? report?.rows.find(item => item.language === 'java' && item.threads === 4)
    ?? report?.rows[1]
  const configs = report?.rows.filter(item => item.language === 'java').map(item => item.threads) ?? []
  const series = configs.map(count => {
    const value = (language: 'java' | 'c') => {
      const item = report!.rows.find(entry => entry.threads === count && entry.language === language)!
      return chart.id === 'time' ? item.median_ns / 1e6 : item[chart.id]
    }
    return { threads: count, Java: value('java'), C: value('c') }
  })
  const unit = (value: number) => chart.id === 'time' ? `${value.toPrecision(3)} ms`
    : chart.id === 'speedup' ? ratio(value) : percent(value)

  return <div className="flow-page">
    <PageHeader title="Performance" subtitle="Measure the cost and benefit of native threads across Java and C."
      action={<div className="export-wrap">
        <button className="button secondary" disabled={!report} aria-expanded={exporting} type="button"
          onClick={() => setExporting(value => !value)}><Download size={16} aria-hidden /> Export Results <ChevronDown size={14} aria-hidden /></button>
        {exporting && report && <div className="export-menu">
          <a href={`/api/export/${run.id}/csv`} onClick={() => setExporting(false)}>Download CSV</a>
          <a href={`/api/export/${run.id}/json`} onClick={() => setExporting(false)}>Download JSON</a>
        </div>}
      </div>} />

    <form className="surface control-panel benchmark-controls" onSubmit={event => {
      event.preventDefault()
      const error = queryError(query) ?? (!threads.length ? 'Select at least one parallel thread count.' : undefined)
      setProblem(error ?? '')
      if (error) return
      setPage(1); setSelected(''); setExporting(false)
      void run.start({ query, dataset, threads, repetitions })
    }}>
      <label className="field">Search query<input value={query} maxLength={128} onChange={event => setQuery(event.target.value)} /></label>
      <DatasetSelect datasets={datasets} value={dataset} onChange={setDataset} />
      <fieldset className="field threads-field">
        <legend>Thread configurations</legend>
        <div className="flex gap-1.5">
          <span className="check fixed" title="The sequential baseline always runs">1</span>
          {[2, 4, 8, 16].map(count => <label className="check" key={count}>
            <input type="checkbox" aria-label={`${count} threads`} checked={threads.includes(count)}
              onChange={event => setThreads(previous => event.target.checked ? [...previous, count] : previous.filter(item => item !== count))} />
            <span>{count}</span>
          </label>)}
        </div>
      </fieldset>
      <label className="field">Repetitions<select value={repetitions} onChange={event => setRepetitions(Number(event.target.value))}>
        {[3, 5, 7, 9, 15, 21, 31].map(count => <option key={count}>{count}</option>)}
      </select></label>
      <button className="button primary control-submit" disabled={run.busy} type="submit"><Play size={15} aria-hidden /> Run Benchmark</button>
    </form>

    <ErrorMessage>{problem || run.error}</ErrorMessage>
    <RunNotice {...run} />

    <section className="surface" aria-label="Performance summary">
      <MetricStrip items={[
        { label: 'Execution Time', value: row ? <>{ms(row.median_ns)}<small> ms</small></> : '—', icon: Clock3 },
        { label: 'Speedup', value: row ? ratio(row.speedup) : '—', icon: Zap },
        { label: 'Parallel Efficiency', value: row ? percent(row.efficiency) : '—', icon: Gauge },
        { label: 'Throughput', value: row ? <>{number(Math.round(row.throughput))}<small> docs/s</small></> : '—', icon: Activity },
      ]} />
      <div className="summary-caption">{row && report ? <>
        <strong>{lang(row.language)} · {row.threads === 1 ? 'Sequential' : `${row.threads} threads`}</strong>
        <span>{report.repetitions} timed runs · {number(report.scanned)} documents · {row.improvement.toFixed(1)}% improvement vs. own baseline</span>
      </> : <span>Each language is compared against its own sequential baseline.</span>}</div>
    </section>

    {report ? <div className="performance-split">
      <section className="surface chart-panel" aria-label="Benchmark chart">
        <div className="chart-heading">
          <h2>Java vs C</h2>
          <div className="segmented" role="group" aria-label="Chart metric">
            {charts.map(item => <button type="button" key={item.id} aria-pressed={chart.id === item.id}
              onClick={() => setChart(item)}>{item.tab}</button>)}
          </div>
        </div>
        <div className="chart-plot" role="img" aria-label={`Java vs C ${chart.title}`}>
          <ResponsiveContainer width="100%" height="100%">
            {chart.id === 'time' ?
              <BarChart data={series} margin={{ top: 10, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="#EDECE8" />
                <XAxis dataKey="threads" tickLine={false} axisLine={false} tick={{ fill: '#737373', fontSize: 12 }} />
                <YAxis width={48} tickLine={false} axisLine={false} tick={{ fill: '#737373', fontSize: 12 }} tickFormatter={value => `${value}`} />
                <Tooltip cursor={{ fill: '#F3F2EE' }} labelFormatter={value => `${value} workers`}
                  formatter={value => typeof value === 'number' ? unit(value) : ''} />
                <Bar dataKey="Java" fill={JAVA} radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
                <Bar dataKey="C" fill={C} radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
              </BarChart> :
              <LineChart data={series} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="#EDECE8" />
                <XAxis dataKey="threads" tickLine={false} axisLine={false} tick={{ fill: '#737373', fontSize: 12 }} />
                <YAxis width={48} tickLine={false} axisLine={false} tick={{ fill: '#737373', fontSize: 12 }} />
                <Tooltip labelFormatter={value => `${value} workers`} formatter={value => typeof value === 'number' ? unit(value) : ''} />
                <Line dataKey="Java" stroke={JAVA} strokeWidth={2.5} dot={{ r: 4 }} isAnimationActive={false} />
                <Line dataKey="C" stroke={C} strokeWidth={2.5} dot={{ r: 4 }} isAnimationActive={false} />
              </LineChart>}
          </ResponsiveContainer>
        </div>
        <div className="chart-caption">
          <span>{chart.unit} by worker count</span>
          <span><i style={{ background: JAVA }} />Java <i style={{ background: C }} />C</span>
        </div>
      </section>

      <section className="surface table-panel">
        <div className="panel-heading"><h2>Benchmark results</h2><span className="muted">Select a row for its summary</span></div>
        <table className="data-table benchmark-table" aria-label="Benchmark results">
          <thead><tr><th>Language</th><th>Mode</th><th>Threads</th><th>Time (ms)</th><th>Speedup</th><th>Efficiency</th><th>Docs/s</th></tr></thead>
          <tbody>{report.rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map(item => {
            const key = `${item.language}-${item.threads}`
            return <tr key={key} className={item === row ? 'selected-row' : ''} onClick={() => setSelected(key)}>
              <td data-label="Language"><button type="button" className="table-button" aria-pressed={item === row}
                aria-label={`Summarize ${lang(item.language)} ${item.threads} ${item.threads === 1 ? 'worker' : 'workers'}`}
                onClick={() => setSelected(key)}><i style={{ background: COLORS[item.language] }} />{lang(item.language)}</button></td>
              <td data-label="Mode">{item.mode === 'sequential' ? 'Sequential' : 'Parallel'}</td>
              <td data-label="Threads">{item.threads}</td><td data-label="Time (ms)">{ms(item.median_ns)}</td>
              <td data-label="Speedup">{ratio(item.speedup)}</td><td data-label="Efficiency">{percent(item.efficiency)}</td>
              <td data-label="Docs/s">{number(Math.round(item.throughput))}</td>
            </tr>
          })}</tbody>
        </table>
        <Pagination page={page} size={PAGE_SIZE} total={report.rows.length} change={setPage} />
      </section>
    </div> : !run.busy && <section className="surface">
      <Empty icon={ChartColumnIncreasing} title="No benchmark results yet">
        Run a benchmark to compare median time, speedup and efficiency using the same query and documents.
      </Empty>
    </section>}

    <p className="page-note">{report
      ? `${report.system.cpu} · ${report.system.os} · ${report.system.logical_cpus ?? '—'} logical CPUs. Runtime versions, loading times and samples are in the JSON export.`
      : 'Timed search includes partitioning, worker creation and joining, and merging. File loading is measured separately.'}</p>
  </div>
}
