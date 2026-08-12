import { useState } from 'react'
import { useNavigate, Link } from 'react-router-dom'

export default function IngestPage() {
  const navigate = useNavigate()
  const [tab, setTab] = useState('paste')

  // Paste state
  const [pasteText, setPasteText] = useState('')
  const [pasteLoading, setPasteLoading] = useState(false)
  const [pasteError, setPasteError] = useState(null)

  // Upload state
  const [file, setFile] = useState(null)
  const [batchItems, setBatchItems] = useState([])   // [{index, total, enquiry_id, status, error}]
  const [uploadDone, setUploadDone] = useState(false)
  const [uploadError, setUploadError] = useState(null)
  const [uploading, setUploading] = useState(false)

  // ── Paste submit ──
  async function handlePaste(e) {
    e.preventDefault()
    if (!pasteText.trim()) return
    setPasteLoading(true)
    setPasteError(null)
    try {
      const res = await fetch('/api/enquiries/paste', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: pasteText }),
      })
      if (!res.ok) {
        const err = await res.json()
        throw new Error(err.detail || 'Request failed')
      }
      navigate('/console')
    } catch (err) {
      setPasteError(err.message)
    } finally {
      setPasteLoading(false)
    }
  }

  // ── Upload submit ──
  async function handleUpload(e) {
    e.preventDefault()
    if (!file) return
    setUploading(true)
    setUploadError(null)
    setUploadDone(false)
    setBatchItems([])

    const formData = new FormData()
    formData.append('file', file)

    try {
      const res = await fetch('/api/enquiries/upload', {
        method: 'POST',
        body: formData,
      })
      if (!res.ok) {
        const err = await res.json()
        throw new Error(err.detail || 'Upload failed')
      }

      // Read SSE stream
      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''

      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split('\n')
        buffer = lines.pop() // keep incomplete last line
        for (const line of lines) {
          if (line.startsWith('data: ')) {
            try {
              const item = JSON.parse(line.slice(6))
              setBatchItems(prev => {
                const next = [...prev]
                const existing = next.findIndex(x => x.index === item.index)
                if (existing >= 0) next[existing] = item
                else next.push(item)
                return next.sort((a, b) => a.index - b.index)
              })
            } catch { /* ignore malformed lines */ }
          }
        }
      }
      setUploadDone(true)
    } catch (err) {
      setUploadError(err.message)
    } finally {
      setUploading(false)
    }
  }

  const dotClass = (status) => `batch-dot dot-${status}`
  const statusLabel = (item) => {
    if (item.status === 'failed') return `Failed: ${item.error || 'unknown error'}`
    return item.status
  }

  return (
    <div className="page">
      <div className="page-header">
        <h1>Sodio Enquiry Triage</h1>
        <Link to="/console" className="nav-link">→ Console</Link>
      </div>

      <div className="card">
        <div className="tabs">
          <button className={`tab-btn ${tab === 'paste' ? 'active' : ''}`} onClick={() => setTab('paste')}>
            Paste single enquiry
          </button>
          <button className={`tab-btn ${tab === 'upload' ? 'active' : ''}`} onClick={() => setTab('upload')}>
            Upload file (batch)
          </button>
        </div>

        {tab === 'paste' && (
          <form onSubmit={handlePaste}>
            <p style={{ marginBottom: 10, color: '#57606a', fontSize: 13 }}>
              Paste the full text of one enquiry below.
            </p>
            <textarea
              value={pasteText}
              onChange={e => setPasteText(e.target.value)}
              placeholder="From: Jane Smith <jane@example.com>&#10;We're looking to build a mobile app..."
            />
            {pasteError && <div className="error-msg">{pasteError}</div>}
            <div style={{ marginTop: 12 }}>
              <button className="btn primary" type="submit" disabled={pasteLoading || !pasteText.trim()}>
                {pasteLoading ? 'Processing…' : 'Submit enquiry'}
              </button>
            </div>
          </form>
        )}

        {tab === 'upload' && (
          <form onSubmit={handleUpload}>
            <p style={{ marginBottom: 10, color: '#57606a', fontSize: 13 }}>
              Upload a .txt file containing multiple enquiries (e.g. <code>sample-enquiries.txt</code>).
              Enquiries must be separated by <code>--- Enquiry N ---</code> headers or blank lines.
            </p>
            <input
              type="file"
              accept=".txt,text/plain"
              onChange={e => { setFile(e.target.files[0] || null); setBatchItems([]); setUploadDone(false) }}
            />
            {uploadError && <div className="error-msg">{uploadError}</div>}
            <div style={{ marginTop: 12 }}>
              <button className="btn primary" type="submit" disabled={uploading || !file}>
                {uploading ? 'Uploading…' : 'Upload & process'}
              </button>
            </div>

            {batchItems.length > 0 && (
              <div style={{ marginTop: 20 }}>
                <div className="section-title">
                  Batch progress — {batchItems.filter(i => i.status === 'done').length} done,{' '}
                  {batchItems.filter(i => i.status === 'failed').length} failed of {batchItems[0]?.total ?? '?'}
                </div>
                <ul className="batch-list">
                  {batchItems.map(item => (
                    <li key={item.index} className="batch-item">
                      <span className={dotClass(item.status)} />
                      <span style={{ color: '#57606a', minWidth: 28 }}>#{item.index + 1}</span>
                      <span style={{ flex: 1 }}>{statusLabel(item)}</span>
                      {item.enquiry_id && item.status === 'done' && (
                        <Link to={`/enquiries/${item.enquiry_id}`} style={{ fontSize: 12 }}>view</Link>
                      )}
                    </li>
                  ))}
                </ul>
                {uploadDone && (
                  <div style={{ marginTop: 16 }}>
                    <Link to="/console">
                      <button className="btn primary">View Console</button>
                    </Link>
                  </div>
                )}
              </div>
            )}
          </form>
        )}
      </div>
    </div>
  )
}
