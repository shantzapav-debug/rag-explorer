import { useEffect, useState } from 'react'
import { getLLMConfig, getProviders, saveLLMConfig, testLLMConfig, type LLMConfigStatus, type ProviderInfo } from '../api'

function Spinner({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5}
      style={{ animation: 'spin 0.7s linear infinite', flexShrink: 0 }}>
      <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
      <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83" />
    </svg>
  )
}

interface Props {
  onConfigSaved: () => void
}

export default function LLMSettings({ onConfigSaved }: Props) {
  const [open, setOpen] = useState(false)
  const [providers, setProviders] = useState<Record<string, ProviderInfo>>({})
  const [current, setCurrent] = useState<LLMConfigStatus | null>(null)

  const [provider, setProvider] = useState('anthropic')
  const [model, setModel] = useState('claude-sonnet-4-6')
  const [apiKey, setApiKey] = useState('')
  const [showKey, setShowKey] = useState(false)

  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<{ ok: boolean; msg: string } | null>(null)
  const [saveMsg, setSaveMsg] = useState('')

  useEffect(() => {
    Promise.all([getProviders(), getLLMConfig()]).then(([p, c]) => {
      setProviders(p)
      setCurrent(c)
      setProvider(c.provider)
      setModel(c.model)
    }).catch(() => {})
  }, [open])

  const models = providers[provider]?.models ?? []

  const handleProviderChange = (p: string) => {
    setProvider(p)
    setModel(providers[p]?.models[0] ?? '')
    setTestResult(null)
  }

  const handleTest = async () => {
    setTesting(true)
    setTestResult(null)
    try {
      const res = await testLLMConfig(provider, model, apiKey)
      setTestResult({ ok: true, msg: res.response })
    } catch (e: unknown) {
      setTestResult({ ok: false, msg: e instanceof Error ? e.message : String(e) })
    } finally {
      setTesting(false)
    }
  }

  const handleSave = async () => {
    setSaving(true)
    setSaveMsg('')
    try {
      await saveLLMConfig(provider, model, apiKey)
      const c = await getLLMConfig()
      setCurrent(c)
      setSaveMsg('✅ Saved!')
      onConfigSaved()
      setTimeout(() => { setSaveMsg(''); setOpen(false) }, 1200)
    } catch (e: unknown) {
      setSaveMsg('❌ ' + (e instanceof Error ? e.message : String(e)))
    } finally {
      setSaving(false)
    }
  }

  const providerColor: Record<string, string> = {
    anthropic: '#f97316', openai: '#10b981', google: '#3b82f6'
  }
  const col = providerColor[provider] || 'var(--accent)'

  return (
    <>
      {/* trigger button */}
      <button
        onClick={() => setOpen(true)}
        style={{
          display: 'flex', alignItems: 'center', gap: 8,
          background: 'var(--surface2)', border: '1px solid var(--border)',
          borderRadius: 8, padding: '7px 14px', cursor: 'pointer', color: 'var(--text)',
          fontSize: 13, fontWeight: 600, transition: 'border-color 0.15s',
        }}
      >
        <span style={{ fontSize: 16 }}>
          {current?.provider === 'anthropic' ? '🟠' : current?.provider === 'openai' ? '🟢' : '🔵'}
        </span>
        <span>{current ? `${providers[current.provider]?.name ?? current.provider} / ${current.model}` : 'LLM Settings'}</span>
        {current?.api_key_set
          ? <span style={{ color: '#10b981', fontSize: 11 }}>●</span>
          : <span style={{ color: '#ef4444', fontSize: 11 }}>○ no key</span>}
        <span style={{ color: 'var(--muted)', fontSize: 11 }}>⚙</span>
      </button>

      {/* modal overlay */}
      {open && (
        <div
          onClick={e => { if (e.target === e.currentTarget) setOpen(false) }}
          style={{ position: 'fixed', inset: 0, background: '#00000088', zIndex: 100, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
        >
          <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 16, padding: '28px 32px', width: 480, maxWidth: '95vw', boxShadow: '0 24px 64px #0008' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 }}>
              <div>
                <div style={{ fontWeight: 700, fontSize: 18 }}>LLM Settings</div>
                <div style={{ color: 'var(--muted)', fontSize: 12, marginTop: 2 }}>Choose provider, model, and API key</div>
              </div>
              <button onClick={() => setOpen(false)} style={{ background: 'none', border: 'none', color: 'var(--muted)', fontSize: 22, cursor: 'pointer', lineHeight: 1 }}>×</button>
            </div>

            {/* provider selector */}
            <div style={{ marginBottom: 20 }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 8 }}>Provider</div>
              <div style={{ display: 'flex', gap: 8 }}>
                {Object.entries(providers).map(([id, info]) => {
                  const colors: Record<string, string> = { anthropic: '#f97316', openai: '#10b981', google: '#3b82f6' }
                  const c = colors[id] || '#6366f1'
                  const active = provider === id
                  return (
                    <button key={id} onClick={() => handleProviderChange(id)}
                      style={{ flex: 1, padding: '10px 8px', borderRadius: 10, border: `2px solid ${active ? c : 'var(--border)'}`, background: active ? c + '18' : 'var(--surface2)', cursor: 'pointer', transition: 'all 0.15s' }}>
                      <div style={{ fontSize: 20, marginBottom: 4 }}>{info.logo}</div>
                      <div style={{ fontSize: 12, fontWeight: 700, color: active ? c : 'var(--muted)' }}>{info.name}</div>
                    </button>
                  )
                })}
              </div>
            </div>

            {/* model selector */}
            <div style={{ marginBottom: 20 }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 8 }}>Model</div>
              <select value={model} onChange={e => { setModel(e.target.value); setTestResult(null) }}
                style={{ width: '100%', background: 'var(--surface2)', border: `1px solid ${col}66`, borderRadius: 8, color: 'var(--text)', padding: '10px 12px', fontSize: 14, fontFamily: 'var(--mono)', cursor: 'pointer' }}>
                {models.map(m => <option key={m} value={m}>{m}</option>)}
              </select>
            </div>

            {/* api key */}
            <div style={{ marginBottom: 20 }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 8 }}>
                API Key
                {current?.api_key_set && current.provider === provider && (
                  <span style={{ marginLeft: 8, color: '#10b981', fontWeight: 400, textTransform: 'none' }}>
                    (current: {current.api_key_preview})
                  </span>
                )}
              </div>
              <div style={{ position: 'relative' }}>
                <input
                  type={showKey ? 'text' : 'password'}
                  value={apiKey}
                  onChange={e => { setApiKey(e.target.value); setTestResult(null) }}
                  placeholder={current?.api_key_set && current.provider === provider ? 'Leave blank to keep existing key' : `Paste your ${providers[provider]?.name} API key…`}
                  style={{ width: '100%', background: 'var(--surface2)', border: `1px solid ${col}66`, borderRadius: 8, color: 'var(--text)', padding: '10px 40px 10px 12px', fontSize: 13, fontFamily: 'var(--mono)', boxSizing: 'border-box' }}
                />
                <button onClick={() => setShowKey(!showKey)}
                  style={{ position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', color: 'var(--muted)', cursor: 'pointer', fontSize: 16 }}>
                  {showKey ? '🙈' : '👁'}
                </button>
              </div>
            </div>

            {/* test result */}
            {testResult && (
              <div style={{ marginBottom: 16, padding: '10px 14px', background: testResult.ok ? '#10b98115' : '#ef444415', border: `1px solid ${testResult.ok ? '#10b98140' : '#ef444440'}`, borderRadius: 8, fontSize: 13, color: testResult.ok ? '#10b981' : '#ef4444' }}>
                {testResult.ok ? '✅ ' : '❌ '}{testResult.msg}
              </div>
            )}

            {saveMsg && (
              <div style={{ marginBottom: 16, padding: '10px 14px', background: saveMsg.startsWith('✅') ? '#10b98115' : '#ef444415', border: `1px solid ${saveMsg.startsWith('✅') ? '#10b98140' : '#ef444440'}`, borderRadius: 8, fontSize: 13, color: saveMsg.startsWith('✅') ? '#10b981' : '#ef4444' }}>
                {saveMsg}
              </div>
            )}

            {/* actions */}
            <div style={{ display: 'flex', gap: 10 }}>
              <button onClick={handleTest} disabled={testing || (!apiKey && !(current?.api_key_set && current.provider === provider))}
                style={{ flex: 1, padding: '10px', borderRadius: 8, border: `1px solid ${col}66`, background: col + '18', color: col, fontWeight: 600, fontSize: 13, cursor: 'pointer', opacity: testing ? 0.6 : 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
                {testing ? <><Spinner /> Testing…</> : '🧪 Test Connection'}
              </button>
              <button onClick={handleSave} disabled={saving || (!apiKey && !(current?.api_key_set && current.provider === provider))}
                style={{ flex: 1, padding: '10px', borderRadius: 8, border: 'none', background: `linear-gradient(135deg,var(--accent),var(--accent2))`, color: '#fff', fontWeight: 700, fontSize: 13, cursor: 'pointer', opacity: saving ? 0.6 : 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
                {saving ? <><Spinner /> Saving…</> : '💾 Save & Use'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
