import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import {
  Clock3, Database, FileSearch, FileText, FolderOpen, Search, SlidersHorizontal, Upload,
} from 'lucide-react'
import {
  api, errorText, queryError, type Dataset, type DocumentText, type HitPage, type Language,
  type RunState, type SearchInput, type SearchResult,
} from '../api'
import {
  DatasetSelect, Dialog, Empty, ErrorMessage, LanguageSelect, MetricStrip,
  Pagination, RunNotice, lang, ms, number,
} from '../components'

const PAGE_SIZE = 4
const DOCUMENT_PAGE_LENGTH = 12_000
const EXAMPLES = ['parallel processing', 'thread scheduling', 'memory']
const foldAscii = (input: string) => input.replace(/[A-Z]/g, character => character.toLowerCase())

function Highlight({ text, query }: { text: string; query: string }) {
  const folded = foldAscii(text)
  const target = foldAscii(query)
  if (!target) return text
  const segments = []
  let from = 0
  let match = folded.indexOf(target)
  while (match !== -1) {
    segments.push(text.slice(from, match), <mark key={match}>{text.slice(match, match + query.length)}</mark>)
    from = match + query.length
    match = folded.indexOf(target, from)
  }
  segments.push(text.slice(from))
  return <>{segments}</>
}

function documentPages(text: string, query: string) {
  if (text.length <= DOCUMENT_PAGE_LENGTH || !query) return { pages: [text], firstHitPage: 1 }

  const folded = foldAscii(text)
  const target = foldAscii(query)
  const firstHit = folded.indexOf(target)
  let match = firstHit
  let firstHitPage = 1
  const pages: string[] = []
  for (let from = 0; from < text.length;) {
    let to = Math.min(from + DOCUMENT_PAGE_LENGTH, text.length)
    // Keep a match that crosses the page boundary intact.
    while (match !== -1 && match < to) {
      const end = match + target.length
      to = Math.max(to, end)
      match = folded.indexOf(target, end)
    }
    // Never split a UTF-16 surrogate pair.
    if ((text.charCodeAt(to) & 0xfc00) === 0xdc00) to++
    pages.push(text.slice(from, to))
    if (firstHit >= from && firstHit < to) firstHitPage = pages.length
    from = to
  }
  return { pages, firstHitPage }
}

function DocumentContents({ text, query }: { text: string; query: string }) {
  const { pages, firstHitPage } = useMemo(() => documentPages(text, query), [text, query])
  const [page, setPage] = useState(firstHitPage)
  const content = useRef<HTMLPreElement>(null)

  useEffect(() => {
    const body = content.current
    if (!body) return
    body.scrollTop = 0
    const first = body.querySelector('mark')
    if (first) body.scrollTop = Math.max(0, first.offsetTop - 18)
  }, [page])

  return <>
    <pre ref={content} className="document-text" tabIndex={0} aria-label="Document text">
      <Highlight text={pages[page - 1]} query={query} />
    </pre>
    {pages.length > 1 && <div className="document-pages">
      <Pagination page={page} size={1} total={pages.length} change={setPage} />
    </div>}
  </>
}

function DocumentDialog({ job, index, name, query, close }: {
  job: string; index: number; name: string; query: string; close: () => void
}) {
  const [document, setDocument] = useState<DocumentText>()
  const [error, setError] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    api<DocumentText>(`/search/${job}/documents/${index}`, { signal: controller.signal })
      .then(setDocument).catch(cause => { if (!controller.signal.aborted) setError(errorText(cause)) })
    return () => controller.abort()
  }, [job, index])
  return <Dialog title={name} onClose={close} wide>
    <ErrorMessage>{error}</ErrorMessage>
    {document ? <DocumentContents text={document.text} query={query} /> : !error && <p role="status">Opening document…</p>}
  </Dialog>
}

export function SearchPage({ run, datasets, addDataset }: {
  run: RunState<SearchResult, SearchInput>; datasets: Dataset[]; addDataset: (dataset: Dataset) => void
}) {
  const [query, setQuery] = useState(run.result?.query ?? '')
  const [dataset, setDataset] = useState(run.result?.dataset.id ?? 'demo-1000')
  const [language, setLanguage] = useState<Language>(run.result?.language ?? 'java')
  const [threads, setThreads] = useState((run.result?.threads ?? 4) > 1 ? run.result?.threads ?? 4 : 4)
  const [parallel, setParallel] = useState(run.result?.threads !== 1)
  const [settings, setSettings] = useState(false)
  const [importing, setImporting] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [uploadError, setUploadError] = useState('')
  const [queryProblem, setQueryProblem] = useState('')
  const [page, setPage] = useState(1)
  const [hits, setHits] = useState<{ id: string; page: HitPage }>()
  const [pageError, setPageError] = useState('')
  const [opened, setOpened] = useState<{ index: number; name: string }>()
  const result = run.result
  const id = run.id
  const slice = hits?.id === id && hits?.page.page === page ? hits.page : null
  const collection = datasets.find(item => item.id === dataset)

  useEffect(() => {
    if (!result?.matched_documents || !id) return
    const controller = new AbortController()
    setPageError('')
    api<HitPage>(`/search/${id}/results?page=${page}&size=${PAGE_SIZE}`, { signal: controller.signal })
      .then(items => setHits({ id, page: items }))
      .catch(cause => { if (!controller.signal.aborted) setPageError(errorText(cause)) })
    return () => controller.abort()
  }, [page, result, id])

  function search(value: string) {
    const problem = queryError(value)
    setQueryProblem(problem ?? '')
    if (problem) return
    setPage(1)
    setOpened(undefined)
    void run.start({ query: value, dataset, language, threads: parallel ? threads : 1 })
  }

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setUploadError('')
    const body = new FormData(event.currentTarget)
    const files = body.getAll('files') as File[]
    if (files.length > 1000 || files.some(file => file.size > 2 * 1024 ** 2)
        || files.reduce((total, file) => total + file.size, 0) > 64 * 1024 ** 2) {
      setUploadError('Choose up to 1,000 files, at most 2 MiB each and 64 MiB total.')
      return
    }
    setUploading(true)
    try {
      const item = await api<Dataset>('/datasets', { method: 'POST', body })
      addDataset(item)
      setDataset(item.id)
      setImporting(false)
    } catch (cause) {
      setUploadError(errorText(cause))
    } finally {
      setUploading(false)
    }
  }

  return <div className="search-page">
    <section className="search-hero" aria-labelledby="search-heading">
      <h1 id="search-heading">Search Engine</h1>
      <p className="search-subtitle">Search your documents in parallel.</p>
      <form className="search-form" role="search" onSubmit={event => { event.preventDefault(); search(query) }}>
        <Search size={21} strokeWidth={1.8} aria-hidden />
        <input aria-label="Search documents" type="search" value={query} maxLength={128}
          placeholder="Enter a keyword or phrase…" onChange={event => { setQuery(event.target.value); setQueryProblem('') }} />
        <button className="button primary" disabled={run.busy} type="submit">Search</button>
      </form>
      <div className="search-config">
        <span className="config-items">
          <span><Database size={14} aria-hidden />{collection?.label ?? 'Select a dataset'}</span>
          <span>{lang(language)} · {parallel ? `${threads} threads` : 'Sequential'}</span>
        </span>
        <button className="quiet-button" type="button" onClick={() => setSettings(true)}>
          <SlidersHorizontal size={15} aria-hidden /> Search Settings
        </button>
      </div>
      {!result && !run.busy && <div className="examples">
        <span>Try searching</span>{EXAMPLES.map(example =>
          <button key={example} type="button" className="example" onClick={() => { setQuery(example); search(example) }}>{example}</button>)}
      </div>}
    </section>

    <section className="surface search-workspace" aria-labelledby="search-results-heading">
      <MetricStrip items={[
        { label: 'Documents Scanned', icon: Database, value: result ? number(result.scanned) : '—' },
        { label: 'Matches Found', icon: FileSearch, value: result ? number(result.matches) : '—' },
        { label: 'Execution Time', icon: Clock3, value: result ? <>{ms(result.elapsed_ns)}<small> ms</small></> : '—' },
      ]} />
      <div className="panel-heading">
        <h2 id="search-results-heading">Search results</h2>
        <span className="muted">{result ? `${number(result.matched_documents)} matching documents` : 'ASCII case-insensitive'}</span>
      </div>
      <ErrorMessage>{queryProblem || run.error || pageError}</ErrorMessage>
      <RunNotice {...run} />
      {result && result.matched_documents > 0 && slice && <ul className="result-list">
        {slice.items.map(hit => <li key={hit.index}>
          <span className="file-icon"><FileText size={17} strokeWidth={1.8} aria-hidden /></span>
          <div className="result-text"><strong>{hit.name}</strong>
            <p title={hit.preview}><Highlight text={hit.preview} query={result.query} /></p>
          </div>
          <span className="occurrences">{number(hit.count)} {hit.count === 1 ? 'occurrence' : 'occurrences'}</span>
          <button className="icon-button" aria-label="Open document" title={`Open ${hit.name}`} onClick={() => setOpened(hit)}>
            <FolderOpen size={18} aria-hidden />
          </button>
        </li>)}
      </ul>}
      {result && result.matched_documents > 0 && !slice && !pageError && <p className="loading-line" role="status">Loading this page…</p>}
      {result?.matched_documents === 0 && <Empty icon={FileSearch} title="No matching documents">
        Try a different phrase or choose a larger dataset in Search Settings.
      </Empty>}
      {!result && !run.busy && !run.error && !run.cancelled && <Empty icon={FileSearch} title="Ready when you are">
        Enter a keyword or phrase to find matching text across your TXT documents.
      </Empty>}
      {!!result?.matched_documents && <Pagination page={page} size={PAGE_SIZE} total={result.matched_documents} change={setPage} />}
    </section>

    {settings && <Dialog title="Search Settings" onClose={() => { if (!uploading) setSettings(false) }}>
      <div className="settings-grid">
        <LanguageSelect value={language} onChange={setLanguage} />
        <label className="field">Execution mode
          <select value={parallel ? 'parallel' : 'sequential'} onChange={event => setParallel(event.target.value === 'parallel')}>
            <option value="sequential">Sequential</option><option value="parallel">Parallel</option>
          </select>
        </label>
        <DatasetSelect datasets={datasets} value={dataset} onChange={setDataset} label="Dataset size" />
        <label className="field">Number of threads
          <select value={parallel ? threads : 1} disabled={!parallel} onChange={event => setThreads(Number(event.target.value))}>
            <option value={1} disabled={parallel}>1 (sequential)</option>
            {[2, 4, 8, 16].map(count => <option key={count}>{count}</option>)}
          </select>
        </label>
      </div>
      {importing ? <form className="import-form" onSubmit={upload}>
        <label className="field">Dataset name<input name="label" required maxLength={70} defaultValue="Custom dataset" /></label>
        <label className="field">TXT files<input name="files" type="file" accept=".txt,text/plain" multiple required /></label>
        <ErrorMessage>{uploadError}</ErrorMessage>
        <div className="flex flex-wrap items-center gap-2">
          <button className="button primary compact" disabled={uploading} type="submit">{uploading ? 'Importing…' : 'Import dataset'}</button>
          <button className="button secondary compact" disabled={uploading} type="button" onClick={() => setImporting(false)}>Back</button>
        </div>
      </form> : <button type="button" className="button secondary import-trigger" onClick={() => { setUploadError(''); setImporting(true) }}>
        <Upload size={16} aria-hidden /> Import TXT files
      </button>}
      <div className="dialog-actions"><button type="button" className="button primary" disabled={uploading}
        onClick={() => setSettings(false)}>Done</button></div>
    </Dialog>}
    {opened && id && result && <DocumentDialog job={id} {...opened} query={result.query} close={() => setOpened(undefined)} />}
  </div>
}
