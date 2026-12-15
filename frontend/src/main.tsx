import { lazy, Suspense, useEffect, useState, useSyncExternalStore } from 'react'
import { createRoot } from 'react-dom/client'
import { Cpu, Monitor, ScanSearch } from 'lucide-react'
import {
  api, demoDatasets, useRun, type BenchmarkInput, type BenchmarkResult, type Dataset,
  type SearchInput, type SearchResult, type SystemInfo, type Validation,
} from './api'
import { SearchPage } from './pages/Search'
import { ThreadPage } from './pages/Threads'
import { CorrectnessPage } from './pages/Correctness'
import { AboutPage } from './pages/About'
import './styles.css'

const PerformancePage = lazy(() => import('./pages/Performance'))
const AmdahlPage = lazy(() => import('./pages/Amdahl'))
const routes = [
  ['search', 'Search'], ['performance', 'Performance'], ['threads', 'Thread Visualizer'],
  ['correctness', 'Correctness'], ['amdahl', "Amdahl's Law"], ['about', 'About'],
] as const
type Route = typeof routes[number][0]

function subscribe(callback: () => void) {
  window.addEventListener('hashchange', callback)
  return () => window.removeEventListener('hashchange', callback)
}
function getRoute(): Route {
  return routes.find(([id]) => `#/${id}` === window.location.hash)?.[0] ?? 'search'
}

function App() {
  const route = useSyncExternalStore(subscribe, getRoute)
  const [datasets, setDatasets] = useState(demoDatasets)
  const [system, setSystem] = useState<SystemInfo>()
  const search = useRun<SearchResult, SearchInput>('/search')
  const benchmark = useRun<BenchmarkResult, BenchmarkInput>('/benchmark')
  const trace = useRun<SearchResult, SearchInput>('/telemetry')
  const validation = useRun<Validation, undefined>('/validation')
  const [latest, setLatest] = useState<BenchmarkResult>()

  useEffect(() => {
    const controller = new AbortController()
    api<Dataset[]>('/datasets', { signal: controller.signal }).then(setDatasets).catch(() => undefined)
    api<SystemInfo>('/system', { signal: controller.signal }).then(setSystem).catch(() => undefined)
    return () => controller.abort()
  }, [])

  useEffect(() => {
    if (benchmark.result) setLatest(benchmark.result)
  }, [benchmark.result])

  useEffect(() => {
    document.title = route === 'search' ? 'Search Engine' : `${routes.find(([id]) => id === route)![1]} · Search Engine`
    window.scrollTo({ top: 0, behavior: 'instant' })
  }, [route])

  return <>
    <header className="topbar">
      <div className="topbar-inner">
        <a href="#/search" className="brand" aria-label="Search Engine home">
          <span className="brand-icon"><ScanSearch size={20} strokeWidth={2.2} aria-hidden /></span>
          <span>Search Engine</span>
        </a>
        <nav aria-label="Main navigation">
          {routes.map(([id, label]) => <a key={id} href={`#/${id}`} aria-current={route === id ? 'page' : undefined}>{label}</a>)}
        </nav>
        {system && <div className="system" title={`${system.cpu} · ${system.distribution} · ${system.kernel}`}>
          <span><Cpu size={14} aria-hidden />{system.reported_cores ? `${system.reported_cores} cores / ` : ''}{system.logical_cpus ?? '—'} logical CPUs</span>
          <span><Monitor size={14} aria-hidden />{system.os}</span>
        </div>}
      </div>
    </header>
    <main className="workspace" key={route}>
      <Suspense fallback={<p className="muted" role="status">Loading page…</p>}>
        {route === 'search' && <SearchPage run={search} datasets={datasets}
          addDataset={dataset => setDatasets(previous => [...previous.filter(item => item.id !== dataset.id), dataset])} />}
        {route === 'performance' && <PerformancePage run={benchmark} datasets={datasets} />}
        {route === 'threads' && <ThreadPage run={trace} datasets={datasets} />}
        {route === 'correctness' && <CorrectnessPage run={validation} />}
        {route === 'amdahl' && <AmdahlPage benchmark={benchmark.result ?? latest} />}
        {route === 'about' && <AboutPage system={system} />}
      </Suspense>
    </main>
  </>
}

createRoot(document.getElementById('root')!).render(<App />)
