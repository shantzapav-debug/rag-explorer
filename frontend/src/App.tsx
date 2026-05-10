import { useEffect, useRef, useState } from 'react'
import {
  getStats, ingestFile, ingestText, queryDocs, resetCollection,
  type EmbeddingPreview, type IngestResult, type MatchedChunk, type OverlapExample, type QueryResult, type Stats,
} from './api'
import LLMSettings from './components/LLMSettings'

// ── tiny primitives ───────────────────────────────────────────────────────────

function Spinner({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5}
      style={{ animation: 'spin 0.7s linear infinite', flexShrink: 0 }}>
      <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
      <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83" />
    </svg>
  )
}

function Card({ children, style }: { children: React.ReactNode; style?: React.CSSProperties }) {
  return (
    <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, padding: '20px 24px', ...style }}>
      {children}
    </div>
  )
}

function Btn({ onClick, disabled, loading, children, variant = 'primary', small }: {
  onClick?: () => void; disabled?: boolean; loading?: boolean
  children: React.ReactNode; variant?: 'primary' | 'ghost' | 'danger'; small?: boolean
}) {
  const bg = variant === 'primary' ? 'linear-gradient(135deg,var(--accent),var(--accent2))' : variant === 'danger' ? '#ef444420' : 'var(--surface2)'
  const col = variant === 'primary' ? '#fff' : variant === 'danger' ? '#ef4444' : 'var(--text)'
  return (
    <button onClick={onClick} disabled={disabled || loading}
      style={{ background: bg, color: col, border: variant === 'ghost' ? '1px solid var(--border)' : variant === 'danger' ? '1px solid #ef444440' : 'none', borderRadius: 8, padding: small ? '6px 14px' : '10px 20px', fontSize: small ? 12 : 14, fontWeight: 600, opacity: disabled || loading ? 0.5 : 1, cursor: disabled || loading ? 'not-allowed' : 'pointer', display: 'flex', alignItems: 'center', gap: 6 }}>
      {loading && <Spinner size={14} />}
      {children}
    </button>
  )
}

function Label({ children, style }: { children: React.ReactNode; style?: React.CSSProperties }) {
  return <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--muted)', marginBottom: 6, textTransform: 'uppercase', letterSpacing: '0.06em', ...style }}>{children}</div>
}

function Tag({ label, color }: { label: string; color?: string }) {
  const c = color || '#6366f1'
  return (
    <span style={{ background: c + '22', color: c, border: `1px solid ${c}44`, borderRadius: 4, padding: '1px 7px', fontSize: 11, fontFamily: 'var(--mono)' }}>
      {label}
    </span>
  )
}

function ErrorBox({ msg }: { msg: string }) {
  return (
    <div style={{ marginTop: 12, padding: '10px 14px', background: '#ef444415', border: '1px solid #ef444440', borderRadius: 8, color: '#ef4444', fontSize: 13 }}>
      ⚠️ {msg}
    </div>
  )
}

function MiniStat({ label, value }: { label: string; value: string | number }) {
  return (
    <div style={{ background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 8, padding: '10px 14px', flex: 1 }}>
      <div style={{ fontSize: 11, color: 'var(--muted)', marginBottom: 2 }}>{label}</div>
      <div style={{ fontSize: 20, fontWeight: 700, fontFamily: 'var(--mono)' }}>{value}</div>
    </div>
  )
}

function NumberInput({ value, onChange, min, max }: { value: number; onChange: (v: number) => void; min: number; max: number }) {
  return (
    <input type="number" value={value} min={min} max={max} onChange={e => onChange(Number(e.target.value))}
      style={{ width: '100%', background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 8, color: 'var(--text)', padding: '9px 12px', fontSize: 13 }} />
  )
}

// ── pipeline step indicator ───────────────────────────────────────────────────

type PipelinePhase = 'idle' | 'chunking' | 'chunks_done' | 'embedding' | 'embedding_done' | 'storing' | 'done'

function PipelineProgress({ phase }: { phase: PipelinePhase }) {
  const steps = [
    { id: 'chunking', label: 'Chunking Text' },
    { id: 'embedding', label: 'Creating Embeddings' },
    { id: 'storing', label: 'Storing in ChromaDB' },
  ]
  const order: Record<string, number> = { idle: -1, chunking: 0, chunks_done: 0, embedding: 1, embedding_done: 1, storing: 2, done: 3 }
  const current = order[phase]

  if (phase === 'idle') return null

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 0, margin: '16px 0' }}>
      {steps.map((s, i) => {
        const stepIdx = i
        const done = current > stepIdx
        const active = current === stepIdx
        const color = done ? 'var(--green)' : active ? 'var(--accent)' : 'var(--border)'
        return (
          <div key={s.id} style={{ display: 'flex', alignItems: 'center', flex: 1 }}>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
              <div style={{ width: 32, height: 32, borderRadius: '50%', background: done ? 'var(--green)' : active ? 'var(--accent)' : 'var(--surface2)', border: `2px solid ${color}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14, transition: 'all 0.3s' }}>
                {done ? '✓' : active ? <Spinner size={14} /> : <span style={{ color: 'var(--muted)', fontSize: 11, fontWeight: 700 }}>{i + 1}</span>}
              </div>
              <span style={{ fontSize: 11, fontWeight: 600, color: done ? 'var(--green)' : active ? 'var(--accent)' : 'var(--muted)', whiteSpace: 'nowrap' }}>{s.label}</span>
            </div>
            {i < steps.length - 1 && (
              <div style={{ flex: 1, height: 2, background: current > stepIdx ? 'var(--green)' : 'var(--border)', margin: '0 8px', marginBottom: 22, transition: 'background 0.3s' }} />
            )}
          </div>
        )
      })}
    </div>
  )
}

// ── chunk display with overlap highlight ──────────────────────────────────────

function ChunkCard({ chunk, overlap }: { chunk: { index: number; text: string; length: number }; overlap: number }) {
  const [expanded, setExpanded] = useState(false)
  const tail = overlap > 0 ? chunk.text.slice(-overlap) : ''
  const head = overlap > 0 ? chunk.text.slice(0, overlap) : ''
  const middle = chunk.text.slice(overlap, chunk.text.length - overlap)

  return (
    <div style={{ background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 8, overflow: 'hidden' }}>
      <button onClick={() => setExpanded(!expanded)}
        style={{ width: '100%', padding: '10px 14px', background: 'transparent', border: 'none', cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <Tag label={`CHUNK #${chunk.index}`} color="var(--accent)" />
          <span style={{ color: 'var(--muted)', fontSize: 11, fontFamily: 'var(--mono)' }}>{chunk.length} chars</span>
        </div>
        <span style={{ color: 'var(--muted)', fontSize: 12 }}>{expanded ? '▲ collapse' : '▼ expand'}</span>
      </button>

      {expanded && (
        <div style={{ padding: '0 14px 14px', borderTop: '1px solid var(--border)' }}>
          <div style={{ fontSize: 11, color: 'var(--muted)', marginBottom: 6, marginTop: 10 }}>
            {overlap > 0 ? (
              <>
                <span style={{ color: '#f59e0b' }}>■</span> overlap zone (shared with adjacent chunk) &nbsp;
                <span style={{ color: 'var(--text)' }}>■</span> unique content
              </>
            ) : 'No overlap configured'}
          </div>
          <div style={{ fontFamily: 'var(--mono)', fontSize: 12, lineHeight: 1.7, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
            {overlap > 0 && chunk.index > 0 && (
              <span style={{ background: '#f59e0b22', borderBottom: '2px solid #f59e0b88', color: '#f59e0b' }}>{head}</span>
            )}
            <span style={{ color: 'var(--text)' }}>{chunk.index > 0 && chunk.text.length > overlap * 2 ? middle : (chunk.index === 0 ? chunk.text.slice(0, chunk.text.length - overlap) : chunk.text)}</span>
            {overlap > 0 && (
              <span style={{ background: '#f59e0b22', borderBottom: '2px solid #f59e0b88', color: '#f59e0b' }}>{tail}</span>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

// ── overlap example panel ─────────────────────────────────────────────────────

function OverlapPanel({ examples }: { examples: OverlapExample[] }) {
  if (!examples.length) return null
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {examples.map((ex, i) => (
        <div key={i} style={{ background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 8, padding: '12px 14px' }}>
          <div style={{ fontWeight: 700, fontSize: 12, color: 'var(--accent)', marginBottom: 10 }}>{ex.between}</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr auto 1fr', gap: 8, alignItems: 'start' }}>
            <div>
              <div style={{ fontSize: 10, color: 'var(--muted)', marginBottom: 4, textTransform: 'uppercase', letterSpacing: '0.05em' }}>End of chunk</div>
              <div style={{ fontFamily: 'var(--mono)', fontSize: 11, lineHeight: 1.6, color: 'var(--text)' }}>
                <span style={{ color: 'var(--muted)' }}>…</span>
                <span>{ex.end_of_chunk.slice(0, ex.end_of_chunk.length - ex.overlap_chars)}</span>
                <span style={{ background: '#f59e0b33', color: '#f59e0b', borderRadius: 2, padding: '0 2px' }}>{ex.overlap_text}</span>
              </div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, paddingTop: 18 }}>
              <div style={{ width: 1, height: 20, background: 'var(--border)' }} />
              <Tag label={`${ex.overlap_chars} chars`} color="#f59e0b" />
              <div style={{ width: 1, height: 20, background: 'var(--border)' }} />
            </div>
            <div>
              <div style={{ fontSize: 10, color: 'var(--muted)', marginBottom: 4, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Start of next chunk</div>
              <div style={{ fontFamily: 'var(--mono)', fontSize: 11, lineHeight: 1.6, color: 'var(--text)' }}>
                <span style={{ background: '#f59e0b33', color: '#f59e0b', borderRadius: 2, padding: '0 2px' }}>{ex.overlap_text}</span>
                <span>{ex.start_of_next.slice(ex.overlap_chars)}</span>
                <span style={{ color: 'var(--muted)' }}>…</span>
              </div>
            </div>
          </div>
        </div>
      ))}
    </div>
  )
}

// ── embedding preview panel ───────────────────────────────────────────────────

function EmbeddingPanel({ previews }: { previews: EmbeddingPreview[] }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {previews.map((p) => (
        <div key={p.chunk_index} style={{ background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 8, padding: '12px 14px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <Tag label={`Chunk #${p.chunk_index}`} color="var(--accent)" />
            <span style={{ fontSize: 11, color: 'var(--muted)', fontFamily: 'var(--mono)' }}>{p.vector_dims}-dimensional vector</span>
          </div>
          <div style={{ fontFamily: 'var(--mono)', fontSize: 11, color: 'var(--muted)', marginBottom: 8, lineHeight: 1.5 }}>
            "{p.chunk_snippet}"
          </div>
          <div style={{ fontFamily: 'var(--mono)', fontSize: 12, color: '#10b981', lineHeight: 1.8, wordBreak: 'break-all' }}>
            [{p.vector_sample.map((v, i) => (
              <span key={i}>
                <span style={{ color: v > 0 ? '#34d399' : '#f87171' }}>{v.toFixed(5)}</span>
                {i < p.vector_sample.length - 1 ? <span style={{ color: 'var(--muted)' }}>, </span> : null}
              </span>
            ))}<span style={{ color: 'var(--muted)' }}>, …+{p.vector_dims - p.vector_sample.length} more</span>]
          </div>
          <div style={{ marginTop: 8, display: 'flex', gap: 4 }}>
            {p.vector_sample.slice(0, 20).map((v, i) => (
              <div key={i} title={String(v)} style={{ width: 10, height: 32, background: v > 0 ? `rgba(52,211,153,${Math.min(1, Math.abs(v) * 5)})` : `rgba(248,113,113,${Math.min(1, Math.abs(v) * 5)})`, borderRadius: 2, flexShrink: 0 }} />
            ))}
            <span style={{ fontSize: 10, color: 'var(--muted)', alignSelf: 'center', marginLeft: 4 }}>first 20 dims</span>
          </div>
        </div>
      ))}
    </div>
  )
}

// ── query result chunk ────────────────────────────────────────────────────────

function ScoreBadge({ score }: { score: number }) {
  const pct = Math.round(score * 100)
  const color = score > 0.7 ? '#10b981' : score > 0.45 ? '#f59e0b' : '#ef4444'
  return (
    <span style={{ background: color + '22', color, border: `1px solid ${color}44`, borderRadius: 6, padding: '2px 8px', fontFamily: 'var(--mono)', fontSize: 12, fontWeight: 600 }}>
      {pct}% match
    </span>
  )
}

function ChunkResult({ chunk, rank }: { chunk: MatchedChunk; rank: number }) {
  const [expanded, setExpanded] = useState(false)
  return (
    <div style={{ background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden' }}>
      <button onClick={() => setExpanded(!expanded)}
        style={{ width: '100%', padding: '12px 14px', background: 'transparent', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 10, textAlign: 'left' }}>
        <div style={{ width: 24, height: 24, borderRadius: 6, background: 'var(--accent)22', color: 'var(--accent)', fontSize: 12, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>#{rank}</div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
            <span style={{ fontSize: 11, color: 'var(--muted)', fontFamily: 'var(--mono)' }}>{chunk.doc_name} · chunk {chunk.chunk_index}</span>
            <ScoreBadge score={chunk.similarity_score} />
          </div>
          <div style={{ height: 4, background: 'var(--border)', borderRadius: 2, overflow: 'hidden' }}>
            <div style={{ height: '100%', width: `${Math.round(chunk.similarity_score * 100)}%`, background: chunk.similarity_score > 0.7 ? 'var(--green)' : chunk.similarity_score > 0.45 ? 'var(--yellow)' : 'var(--red)', borderRadius: 2, transition: 'width 0.4s ease' }} />
          </div>
        </div>
        <span style={{ color: 'var(--muted)', fontSize: 12 }}>{expanded ? '▲' : '▼'}</span>
      </button>
      {chunk.keywords_matched.length > 0 && (
        <div style={{ padding: '0 14px 8px', display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 11, color: 'var(--muted)' }}>Keywords:</span>
          {chunk.keywords_matched.map(kw => <Tag key={kw} label={kw} />)}
        </div>
      )}
      {expanded && (
        <div style={{ padding: '10px 14px 14px', borderTop: '1px solid var(--border)', fontSize: 12, fontFamily: 'var(--mono)', color: 'var(--text)', lineHeight: 1.7, whiteSpace: 'pre-wrap', maxHeight: 240, overflowY: 'auto' }}>
          {chunk.text}
        </div>
      )}
    </div>
  )
}

// ── section header ────────────────────────────────────────────────────────────

function SectionHeader({ step, label, badge }: { step?: number; label: string; badge?: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
      {step !== undefined && (
        <div style={{ width: 22, height: 22, borderRadius: '50%', background: 'var(--accent)', color: '#fff', fontSize: 11, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>{step}</div>
      )}
      <span style={{ fontWeight: 700, fontSize: 14 }}>{label}</span>
      {badge && <Tag label={badge} color="var(--green)" />}
    </div>
  )
}

// ── overlap visual (config preview) ──────────────────────────────────────────

function OverlapVisual({ chunkSize, overlap }: { chunkSize: number; overlap: number }) {
  const total = chunkSize * 3 - overlap * 2
  return (
    <div style={{ marginTop: 14 }}>
      <div style={{ color: 'var(--muted)', fontSize: 11, marginBottom: 6 }}>Chunk overlap preview</div>
      <div style={{ position: 'relative', height: 44 }}>
        {[0, 1, 2].map(i => {
          const left = `${((i * (chunkSize - overlap)) / total) * 100}%`
          const width = `${(chunkSize / total) * 100}%`
          const colors = ['#6366f1', '#8b5cf6', '#a78bfa']
          return (
            <div key={i} style={{ position: 'absolute', top: i % 2 === 0 ? 0 : 12, left, width, height: 20, background: colors[i] + '55', border: `1px solid ${colors[i]}88`, borderRadius: 4, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, color: colors[i], fontWeight: 600, fontFamily: 'var(--mono)', transition: 'all 0.2s' }}>
              C{i + 1}
            </div>
          )
        })}
      </div>
      <div style={{ color: 'var(--muted)', fontSize: 11, marginTop: 4 }}>
        Step: {chunkSize - overlap} chars · {overlap} chars overlap
      </div>
    </div>
  )
}

// ── main App ──────────────────────────────────────────────────────────────────

export default function App() {
  const [stats, setStats] = useState<Stats | null>(null)
  const [tab, setTab] = useState<'paste' | 'file'>('paste')
  const [pasteText, setPasteText] = useState('')
  const [docName, setDocName] = useState('my_document')
  const [chunkSize, setChunkSize] = useState(500)
  const [overlap, setOverlap] = useState(50)
  const [file, setFile] = useState<File | null>(null)

  // pipeline state
  const [phase, setPhase] = useState<PipelinePhase>('idle')
  const [ingestResult, setIngestResult] = useState<IngestResult | null>(null)
  const [ingestError, setIngestError] = useState('')

  // query state
  const [query, setQuery] = useState('')
  const [nResults, setNResults] = useState(5)
  const [queryResult, setQueryResult] = useState<QueryResult | null>(null)
  const [queryLoading, setQueryLoading] = useState(false)
  const [queryError, setQueryError] = useState('')
  const [resetLoading, setResetLoading] = useState(false)

  const fileRef = useRef<HTMLInputElement>(null)

  const refreshStats = () => getStats().then(setStats).catch(() => {})
  useEffect(() => { refreshStats() }, [])

  const handleIngest = async () => {
    setIngestError('')
    setIngestResult(null)

    // animate through phases
    setPhase('chunking')
    await new Promise(r => setTimeout(r, 600))
    setPhase('chunks_done')
    await new Promise(r => setTimeout(r, 400))
    setPhase('embedding')

    try {
      let result: IngestResult
      if (tab === 'paste') {
        result = await ingestText(pasteText, docName || 'pasted_text', chunkSize, overlap)
      } else {
        if (!file) throw new Error('No file selected')
        result = await ingestFile(file, chunkSize, overlap)
      }
      setPhase('embedding_done')
      await new Promise(r => setTimeout(r, 400))
      setPhase('storing')
      await new Promise(r => setTimeout(r, 500))
      setPhase('done')
      setIngestResult(result)
      refreshStats()
    } catch (e: unknown) {
      setPhase('idle')
      setIngestError(e instanceof Error ? e.message : String(e))
    }
  }

  const handleQuery = async () => {
    setQueryLoading(true)
    setQueryError('')
    setQueryResult(null)
    try {
      const result = await queryDocs(query, nResults)
      setQueryResult(result)
    } catch (e: unknown) {
      setQueryError(e instanceof Error ? e.message : String(e))
    } finally {
      setQueryLoading(false)
    }
  }

  const handleReset = async () => {
    if (!window.confirm('Delete all chunks from ChromaDB?')) return
    setResetLoading(true)
    await resetCollection().catch(() => {})
    setResetLoading(false)
    setIngestResult(null)
    setQueryResult(null)
    setPhase('idle')
    refreshStats()
  }

  const dbHasData = (stats?.total_chunks ?? 0) > 0
  const isIngesting = phase !== 'idle' && phase !== 'done'

  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg)' }}>
      {/* header */}
      <header style={{ background: 'var(--surface)', borderBottom: '1px solid var(--border)', padding: '14px 32px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', position: 'sticky', top: 0, zIndex: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div style={{ width: 36, height: 36, borderRadius: 10, background: 'linear-gradient(135deg,var(--accent),var(--accent2))', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 18 }}>🔍</div>
          <div>
            <div style={{ fontWeight: 700, fontSize: 16, letterSpacing: '-0.02em' }}>RAG Explorer</div>
            <div style={{ color: 'var(--muted)', fontSize: 11 }}>Retrieval-Augmented Generation — Visual Pipeline</div>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 24 }}>
          {stats && (
            <div style={{ display: 'flex', gap: 24 }}>
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: 20, fontWeight: 700, color: 'var(--accent)', fontFamily: 'var(--mono)' }}>{stats.total_chunks}</div>
                <div style={{ fontSize: 11, color: 'var(--muted)' }}>Chunks in DB</div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: 20, fontWeight: 700, color: 'var(--green)', fontFamily: 'var(--mono)' }}>{stats.documents.length}</div>
                <div style={{ fontSize: 11, color: 'var(--muted)' }}>Documents</div>
              </div>
            </div>
          )}
          <LLMSettings onConfigSaved={refreshStats} />
          <Btn variant="danger" small onClick={handleReset} loading={resetLoading}>Reset DB</Btn>
        </div>
      </header>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 24, padding: '28px 32px', maxWidth: 1440, margin: '0 auto' }}>

        {/* ── LEFT: ingest pipeline ── */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>

          {/* Step A: input */}
          <Card>
            <SectionHeader step={1} label="Document Input" />
            <div style={{ display: 'flex', gap: 4, marginBottom: 16, background: 'var(--surface2)', borderRadius: 8, padding: 4 }}>
              {(['paste', 'file'] as const).map(t => (
                <button key={t} onClick={() => setTab(t)}
                  style={{ flex: 1, padding: '7px 0', borderRadius: 6, border: 'none', background: tab === t ? 'var(--accent)' : 'transparent', color: tab === t ? '#fff' : 'var(--muted)', fontWeight: 600, fontSize: 13, cursor: 'pointer', transition: 'all 0.15s' }}>
                  {t === 'paste' ? '✏️  Paste Text' : '📄  Upload File'}
                </button>
              ))}
            </div>

            {tab === 'paste' ? (
              <>
                <Label>Document Name</Label>
                <input value={docName} onChange={e => setDocName(e.target.value)} placeholder="my_document"
                  style={{ width: '100%', background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 8, color: 'var(--text)', padding: '9px 12px', fontSize: 13, marginBottom: 12 }} />
                <Label>Content</Label>
                <textarea value={pasteText} onChange={e => setPasteText(e.target.value)}
                  placeholder="Paste any text, paragraph, article, or notes here…" rows={8}
                  style={{ width: '100%', background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 8, color: 'var(--text)', padding: '10px 12px', fontSize: 13, resize: 'vertical', lineHeight: 1.6 }} />
                {pasteText && <div style={{ color: 'var(--muted)', fontSize: 11, marginTop: 4 }}>{pasteText.length.toLocaleString()} characters</div>}
              </>
            ) : (
              <div onClick={() => fileRef.current?.click()}
                style={{ border: `2px dashed ${file ? 'var(--accent)' : 'var(--border)'}`, borderRadius: 10, padding: '32px 20px', textAlign: 'center', cursor: 'pointer', background: file ? '#6366f108' : 'transparent' }}>
                <div style={{ fontSize: 32, marginBottom: 8 }}>{file ? '✅' : '📁'}</div>
                <div style={{ fontWeight: 600, marginBottom: 4 }}>{file ? file.name : 'Click to choose file'}</div>
                <div style={{ color: 'var(--muted)', fontSize: 12 }}>{file ? `${(file.size / 1024).toFixed(1)} KB` : 'PDF, TXT, or MD'}</div>
                <input ref={fileRef} type="file" accept=".pdf,.txt,.md" style={{ display: 'none' }} onChange={e => setFile(e.target.files?.[0] ?? null)} />
              </div>
            )}
          </Card>

          {/* Step B: chunk config */}
          <Card>
            <SectionHeader step={2} label="Chunking Config" />
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
              <div>
                <Label>Chunk Size (chars)</Label>
                <NumberInput value={chunkSize} onChange={setChunkSize} min={50} max={4000} />
                <div style={{ color: 'var(--muted)', fontSize: 11, marginTop: 4 }}>Max chars per chunk</div>
              </div>
              <div>
                <Label>Overlap (chars)</Label>
                <NumberInput value={overlap} onChange={setOverlap} min={0} max={chunkSize - 1} />
                <div style={{ color: 'var(--muted)', fontSize: 11, marginTop: 4 }}>Shared chars between chunks</div>
              </div>
            </div>
            <OverlapVisual chunkSize={chunkSize} overlap={overlap} />
            <div style={{ marginTop: 20 }}>
              <Btn onClick={handleIngest} loading={isIngesting} disabled={tab === 'paste' ? !pasteText.trim() : !file}>
                ⚡ Run Full Pipeline
              </Btn>
            </div>
            {ingestError && <ErrorBox msg={ingestError} />}
          </Card>

          {/* Pipeline progress */}
          {phase !== 'idle' && (
            <Card style={{ borderColor: phase === 'done' ? '#10b98140' : 'var(--accent)40' }}>
              <SectionHeader label="Pipeline Progress" badge={phase === 'done' ? 'Complete' : undefined} />
              <PipelineProgress phase={phase} />
            </Card>
          )}

          {/* Step C: chunks result */}
          {ingestResult && (
            <Card>
              <SectionHeader step={3} label="Chunks Created" badge={`${ingestResult.total_chunks} chunks`} />
              <div style={{ display: 'flex', gap: 12, marginBottom: 16 }}>
                <MiniStat label="Total Chunks" value={ingestResult.total_chunks} />
                <MiniStat label="Chunk Size" value={`${ingestResult.chunk_size} ch`} />
                <MiniStat label="Overlap" value={`${ingestResult.overlap} ch`} />
                <MiniStat label="Doc Size" value={`${(ingestResult.total_chars / 1000).toFixed(1)}k`} />
              </div>
              <Label>Sample Chunks (click to expand & see overlap)</Label>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {ingestResult.chunks.map(c => <ChunkCard key={c.index} chunk={c} overlap={ingestResult.overlap} />)}
              </div>
            </Card>
          )}

          {/* Step D: overlap examples */}
          {ingestResult && ingestResult.overlap_examples.length > 0 && (
            <Card>
              <SectionHeader step={4} label="Overlap Between Consecutive Chunks" />
              <div style={{ color: 'var(--muted)', fontSize: 12, marginBottom: 14 }}>
                The highlighted text appears at the end of one chunk and the start of the next — this is the overlap window that preserves context across chunk boundaries.
              </div>
              <OverlapPanel examples={ingestResult.overlap_examples} />
            </Card>
          )}

          {/* Step E: embeddings */}
          {ingestResult && (
            <Card>
              <SectionHeader step={5} label="Vector Embeddings" badge="all-MiniLM-L6-v2" />
              <div style={{ color: 'var(--muted)', fontSize: 12, marginBottom: 14 }}>
                Each chunk is converted to a {ingestResult.embedding_previews[0]?.vector_dims}-dimensional vector. Positive values shown in green, negative in red. Similar text → similar vectors.
              </div>
              <EmbeddingPanel previews={ingestResult.embedding_previews} />
              <div style={{ marginTop: 14, padding: '10px 14px', background: '#10b98110', border: '1px solid #10b98130', borderRadius: 8, fontSize: 12, color: '#10b981', display: 'flex', alignItems: 'center', gap: 8 }}>
                ✅ {ingestResult.total_chunks} vectors stored in ChromaDB at <code style={{ background: '#ffffff15', padding: '0 4px', borderRadius: 4 }}>./chroma_db</code>
              </div>
            </Card>
          )}
        </div>

        {/* ── RIGHT: query pipeline ── */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>

          <Card>
            <SectionHeader step={6} label="Query the Knowledge Base" />
            <Label>Your Question</Label>
            <textarea value={query} onChange={e => setQuery(e.target.value)}
              placeholder="Ask anything about your documents…" rows={3}
              onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) handleQuery() }}
              style={{ width: '100%', background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 8, color: 'var(--text)', padding: '10px 12px', fontSize: 14, resize: 'vertical', lineHeight: 1.6, marginBottom: 12 }} />
            <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Label style={{ marginBottom: 0, whiteSpace: 'nowrap' }}>Top-K:</Label>
                <NumberInput value={nResults} onChange={setNResults} min={1} max={20} />
              </div>
              <Btn onClick={handleQuery} loading={queryLoading} disabled={!query.trim() || !dbHasData}>
                🔍 Search + Answer
              </Btn>
            </div>
            {!dbHasData && <div style={{ color: 'var(--yellow)', fontSize: 12, marginTop: 8 }}>⚠️ Add documents first (left panel)</div>}
            {queryError && <ErrorBox msg={queryError} />}
          </Card>

          {queryLoading && (
            <Card style={{ textAlign: 'center', padding: '40px 24px' }}>
              <Spinner size={32} />
              <div style={{ color: 'var(--muted)', marginTop: 12, fontSize: 13 }}>Embedding query → vector search → generating answer…</div>
            </Card>
          )}

          {queryResult && !queryLoading && (
            <>
              <Card>
                <SectionHeader step={7} label="Vector Search Results" badge={`${queryResult.num_results_returned} matches`} />
                <div style={{ display: 'flex', gap: 12, marginBottom: 16 }}>
                  <MiniStat label="Chunks Searched" value={queryResult.total_chunks_in_db} />
                  <MiniStat label="Returned" value={queryResult.num_results_returned} />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {queryResult.matched_chunks.map((c, i) => <ChunkResult key={i} chunk={c} rank={i + 1} />)}
                </div>
              </Card>

              <Card style={{ borderColor: '#6366f140' }}>
                <SectionHeader step={8} label="LLM Answer" />
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14, color: 'var(--muted)', fontSize: 12 }}>
                  <span style={{ background: 'linear-gradient(135deg,var(--accent),var(--accent2))', color: '#fff', borderRadius: 4, padding: '2px 8px', fontSize: 11, fontWeight: 700 }}>{queryResult.llm_used}</span>
                  synthesized from {queryResult.num_results_returned} context chunks
                </div>
                <div style={{ fontSize: 14, lineHeight: 1.8, whiteSpace: 'pre-wrap', color: 'var(--text)' }}>
                  {queryResult.answer}
                </div>
              </Card>
            </>
          )}

          {/* DB docs list */}
          {stats && stats.documents.length > 0 && (
            <Card>
              <SectionHeader label="Documents in ChromaDB" badge={`${stats.total_chunks} total chunks`} />
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {stats.documents.map((d, i) => (
                  <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 12px', background: 'var(--surface2)', borderRadius: 8, border: '1px solid var(--border)' }}>
                    <span style={{ fontSize: 13, fontFamily: 'var(--mono)' }}>📄 {d.doc_name}</span>
                    <Tag label={`${d.chunks} chunks`} color="var(--green)" />
                  </div>
                ))}
              </div>
            </Card>
          )}
        </div>
      </div>
    </div>
  )
}
