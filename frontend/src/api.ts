const BASE = import.meta.env.VITE_API_BASE || '/api'

export interface ChunkItem { index: number; text: string; length: number }
export interface OverlapExample {
  between: string; end_of_chunk: string; start_of_next: string
  overlap_text: string; overlap_chars: number
}
export interface EmbeddingPreview {
  chunk_index: number; chunk_snippet: string; vector_dims: number; vector_sample: number[]
}
export interface IngestResult {
  doc_id: string; doc_name: string; total_chars: number; total_chunks: number
  chunk_size: number; overlap: number; chunks: ChunkItem[]
  overlap_examples: OverlapExample[]; embedding_previews: EmbeddingPreview[]
}
export interface MatchedChunk {
  text: string; doc_name: string; doc_id: string; chunk_index: number
  similarity_score: number; keywords_matched: string[]
}
export interface QueryResult {
  query: string; total_chunks_in_db: number; num_results_returned: number
  matched_chunks: MatchedChunk[]; answer: string; llm_used: string
}
export interface Stats {
  total_chunks: number; documents: { doc_name: string; chunks: number }[]
}
export interface ProviderInfo { name: string; logo: string; models: string[] }
export interface LLMConfigStatus {
  provider: string; model: string; api_key_set: boolean; api_key_preview: string
}

async function handle<T>(res: Response): Promise<T> {
  const text = await res.text()
  try {
    const json = JSON.parse(text)
    if (!res.ok) throw new Error(json.detail || JSON.stringify(json))
    return json as T
  } catch (e) {
    if (!res.ok) throw new Error(`Server error (${res.status}): ${text.slice(0, 200)}`)
    throw e
  }
}

export const ingestText = (text: string, docName: string, chunkSize: number, overlap: number) =>
  fetch(`${BASE}/documents/text`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, doc_name: docName, chunk_size: chunkSize, overlap }),
  }).then(r => handle<IngestResult>(r))

export const ingestFile = async (file: File, chunkSize: number, overlap: number) => {
  const form = new FormData()
  form.append('file', file)
  form.append('chunk_size', String(chunkSize))
  form.append('overlap', String(overlap))
  return fetch(`${BASE}/documents/upload`, { method: 'POST', body: form }).then(r => handle<IngestResult>(r))
}

export const queryDocs = (query: string, nResults: number) =>
  fetch(`${BASE}/query`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, n_results: nResults }),
  }).then(r => handle<QueryResult>(r))

export const getStats = () => fetch(`${BASE}/stats`).then(r => handle<Stats>(r))

export const resetCollection = () => fetch(`${BASE}/collection/reset`, { method: 'DELETE' }).then(r => handle(r))

export const getProviders = () => fetch(`${BASE}/llm/providers`).then(r => handle<Record<string, ProviderInfo>>(r))

export const getLLMConfig = () => fetch(`${BASE}/llm/config`).then(r => handle<LLMConfigStatus>(r))

export const saveLLMConfig = (provider: string, model: string, api_key: string) =>
  fetch(`${BASE}/llm/config`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider, model, api_key }),
  }).then(r => handle(r))

export const testLLMConfig = (provider: string, model: string, api_key: string) =>
  fetch(`${BASE}/llm/test`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider, model, api_key }),
  }).then(r => handle<{ success: boolean; response: string }>(r))
