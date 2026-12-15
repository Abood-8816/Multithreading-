import { ArrowRight, BookOpen, Braces, Cpu, FileText, Monitor, Server } from 'lucide-react'
import type { SystemInfo } from '../api'
import { PageHeader, number } from '../components'

const documentation = [
  ['readme', 'Setup and user guide'], ['proposal', 'Project proposal'], ['architecture', 'Architecture and thread diagrams'],
  ['report', 'Final academic report'], ['validation', 'Correctness report'], ['viva', 'Viva questions and answers'],
]

export function AboutPage({ system }: { system?: SystemInfo }) {
  return <div className="flow-page about">
    <PageHeader title="About" subtitle="A local document search engine for comparing sequential and parallel work." />
    <section className="surface about-architecture">
      <div><h2>Application architecture</h2><p>The same query and ordered TXT collection go to independent Java and C engines. FastAPI launches the selected program and returns its JSON results to the browser.</p></div>
      <div className="architecture-diagram" role="img" aria-label="React sends JSON over HTTP to FastAPI, which runs Java or C and receives JSON">
        <span><Monitor size={20} aria-hidden /><strong>React + TypeScript</strong><small>Browser interface</small></span>
        <span className="connector"><ArrowRight size={20} aria-hidden /><small>HTTP / JSON</small></span>
        <span><Server size={20} aria-hidden /><strong>FastAPI</strong><small>Local orchestration</small></span>
        <span className="connector"><ArrowRight size={20} aria-hidden /><small>Process / JSON</small></span>
        <span className="engine-nodes"><span><Braces size={17} aria-hidden /><strong>Java Threads</strong></span>
          <span><Cpu size={17} aria-hidden /><strong>C Pthreads</strong></span></span>
      </div>
    </section>
    <div className="about-columns">
      <section className="surface about-section">
        <h2>Multithreading concepts</h2>
        <dl className="concept-list">
          <div><dt>Partitioning and load balance</dt><dd>Contiguous ranges differ by at most one document. Scan cost can still vary with file length.</dd></div>
          <div><dt>Concurrency and parallelism</dt><dd>Runnable workers can overlap in time and execute at the same instant when cores are available.</dd></div>
          <div><dt>Shared state and joining</dt><dd>Workers keep private hits and publish totals under a lock. The caller joins them before merging.</dd></div>
        </dl>
      </section>
      <section className="surface about-section">
        <h2>Technology stack</h2>
        <div className="tech-tags">{['React', 'TypeScript', 'Tailwind CSS', 'FastAPI', 'Java Threads', 'POSIX Pthreads', 'Recharts', 'Lucide'].map(item =>
          <span key={item}>{item}</span>)}</div>
        {system && <p className="runtime">{system.distribution} · {number(system.logical_cpus)} logical CPUs
          {system.reported_cores ? ` · ${system.reported_cores} reported cores` : ''}</p>}
        <h2 className="team-heading">Team members</h2><p className="muted">Team member names have not been provided.</p>
      </section>
      <section className="surface about-section" aria-labelledby="docs-heading">
        <h2 id="docs-heading" className="flex items-center gap-2"><BookOpen size={19} aria-hidden /> Project documentation</h2>
        <ul className="doc-links">{documentation.map(([id, label]) => <li key={id}>
          <a href={`/api/documentation/${id}`} target="_blank" rel="noreferrer">
            <FileText size={15} aria-hidden />{label}<ArrowRight size={14} aria-hidden />
          </a>
        </li>)}</ul>
      </section>
    </div>
  </div>
}
