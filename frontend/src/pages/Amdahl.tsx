import { useState } from 'react'
import { Info } from 'lucide-react'
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { BenchmarkResult, Language } from '../api'
import { MetricStrip, PageHeader, lang, percent, ratio } from '../components'

const COUNTS = [1, 2, 4, 8, 16, 32]
const THEORY = '#737373'
const JAVA = '#282725'
const C = '#F5BF42'
const predict = (fraction: number, workers: number) => 1 / ((1 - fraction) + fraction / workers)

export default function AmdahlPage({ benchmark }: { benchmark?: BenchmarkResult }) {
  const [parallelPercent, setParallelPercent] = useState(90)
  const [workers, setWorkers] = useState(4)
  const [language, setLanguage] = useState<Language>('java')
  const parallel = parallelPercent / 100
  const serial = (100 - parallelPercent) / 100
  const theoretical = predict(parallel, workers)
  const rows = benchmark?.rows.filter(row => row.language === language)
  const actual = rows?.find(row => row.threads === workers)
  const data = COUNTS.map(count => ({
    count, theoretical: predict(parallel, count), measured: rows?.find(row => row.threads === count)?.speedup ?? null,
  }))
  return <div className="flow-page">
    <PageHeader title="Amdahl's Law" subtitle="Explore the theoretical speedup of a fixed workload as worker count increases." />
    <div className="amdahl-grid">
      <section className="surface calculator">
        <h2>Speedup calculator</h2>
        <p className="formula" aria-label="S of N equals one divided by the sum of one minus P and P divided by N">
          S(N) = <span className="fraction"><span>1</span><span>(1 − P) + P/N</span></span>
        </p>
        <div className="formula-glossary"><p><strong>P</strong> Parallelizable fraction</p>
          <p><strong>N</strong> Ideal parallel workers</p><p><strong>S(N)</strong> Theoretical speedup</p></div>
        <label className="field slider-label">
          <span>Assumed parallel fraction <strong>{parallelPercent}%</strong></span>
          <input type="range" min={0} max={100} value={parallelPercent} aria-valuetext={`${parallelPercent}% parallel`}
            onChange={event => setParallelPercent(Number(event.target.value))} />
        </label>
        <div className="fraction-labels"><span>0%</span><span>{100 - parallelPercent}% serial</span><span>100%</span></div>
        <div className="settings-grid mt-3">
          <label className="field">Ideal workers<select value={workers} onChange={event => setWorkers(Number(event.target.value))}>
            {COUNTS.map(count => <option key={count}>{count}</option>)}
          </select></label>
          <label className="field">Measured language<select value={language} onChange={event => setLanguage(event.target.value as Language)}>
            <option value="java">Java</option><option value="c">C</option>
          </select></label>
        </div>
      </section>

      <section className="surface amdahl-chart chart-panel">
        <div className="chart-heading"><h2>Theory vs measurement</h2><span className="muted">Speedup (×)</span></div>
        <div className="chart-plot" role="img" aria-label="Theoretical and measured speedup by worker count">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke="#EDECE8" />
              <XAxis dataKey="count" tickLine={false} axisLine={false} tick={{ fill: '#737373', fontSize: 12 }} />
              <YAxis width={38} tickLine={false} axisLine={false} tick={{ fill: '#737373', fontSize: 12 }} />
              <Tooltip labelFormatter={value => `${value} workers`} formatter={value => typeof value === 'number' ? ratio(value) : ''} />
              <Line name="Theoretical" dataKey="theoretical" stroke={THEORY} strokeWidth={2} strokeDasharray="5 4" dot={{ r: 3 }}
                isAnimationActive={false} />
              {benchmark && <Line name={`Measured ${lang(language)}`} dataKey="measured" stroke={language === 'java' ? JAVA : C}
                strokeWidth={2.5} dot={{ r: 4 }} connectNulls isAnimationActive={false} />}
            </LineChart>
          </ResponsiveContainer>
        </div>
        <div className="chart-caption"><span>Worker count</span><span><i style={{ background: THEORY }} />Theory
          {benchmark && <><i style={{ background: language === 'java' ? JAVA : C }} />Measured {lang(language)}</>}</span></div>
        <p className="amdahl-source">{benchmark
          ? `Measured from “${benchmark.query}” on ${benchmark.dataset.label} (${benchmark.repetitions} timed runs per configuration).`
          : <>Run a benchmark on the <a href="#/performance">Performance</a> page to add measured speedup.</>}</p>
      </section>
    </div>
    <section className="surface" aria-label="Amdahl calculations">
      <MetricStrip items={[
        { label: 'Theoretical speedup', value: ratio(theoretical) },
        { label: 'Measured speedup', value: actual ? ratio(actual.speedup) : '—' },
        { label: 'Theoretical efficiency', value: percent(theoretical / workers * 100) },
        { label: 'Maximum theoretical speedup', value: serial ? ratio(1 / serial) : 'Unbounded' },
      ]} />
    </section>
    <div className="explanation"><Info size={18} aria-hidden /><div>
      <strong>Why more threads can be slower</strong>
      <p>The serial fraction sets the limit as N tends to infinity. Starting and joining threads, uneven work and shared memory bandwidth can make real runs slower. The slider is an assumption; this calculator does not fit P from benchmark data.</p>
    </div></div>
  </div>
}
