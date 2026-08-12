import { useState, useEffect } from 'react'
import { useParams, Link, useNavigate } from 'react-router-dom'
import PriorityBadge from '../components/PriorityBadge'

const FIELD_LABELS = {
  company:       'Company',
  contact_name:  'Contact name',
  contact_email: 'Contact email',
  service_line:  'Service line',
  budget:        'Budget',
  timeline:      'Timeline',
  summary:       'Summary',
  is_genuine:    'Genuine enquiry?',
}

const SERVICE_LINE_OPTIONS = ['ai', 'blockchain', 'web', 'mobile', 'game', 'other']

const STATUS_TRANSITIONS = {
  new:       ['contacted', 'dropped'],
  contacted: ['qualified', 'dropped'],
  qualified: ['dropped'],
  dropped:   [],
}

export default function DetailPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [enquiry, setEnquiry] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  // Re-extract state
  const [reextracting, setReextracting] = useState(false)
  const [reextractResult, setReextractResult] = useState(null)  // { protected_fields }

  // Inline edit state per field
  const [editing, setEditing] = useState({})    // { fieldName: true }
  const [editValues, setEditValues] = useState({})
  const [patchError, setPatchError] = useState(null)

  async function load() {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch(`/api/enquiries/${id}`)
      if (!res.ok) throw new Error('Enquiry not found')
      setEnquiry(await res.json())
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [id])

  async function handlePatch(field, value) {
    setPatchError(null)
    try {
      const res = await fetch(`/api/enquiries/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [field]: value }),
      })
      if (!res.ok) {
        const err = await res.json()
        throw new Error(err.detail || 'Patch failed')
      }
      setEnquiry(await res.json())
      setEditing(prev => ({ ...prev, [field]: false }))
      setReextractResult(null)
    } catch (err) {
      setPatchError(err.message)
    }
  }

  async function handleStatusChange(newStatus) {
    setPatchError(null)
    try {
      const res = await fetch(`/api/enquiries/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: newStatus }),
      })
      if (!res.ok) {
        const err = await res.json()
        throw new Error(err.detail || 'Status update failed')
      }
      setEnquiry(await res.json())
    } catch (err) {
      setPatchError(err.message)
    }
  }

  async function handleReextract() {
    setReextracting(true)
    setPatchError(null)
    setReextractResult(null)
    try {
      const res = await fetch(`/api/enquiries/${id}/reextract`, { method: 'POST' })
      if (!res.ok) {
        const err = await res.json()
        throw new Error(err.detail || 'Re-extraction failed')
      }
      const updated = await res.json()
      setEnquiry(updated)
      setReextractResult({ protected_fields: updated.protected_fields || [] })
    } catch (err) {
      setPatchError(err.message)
    } finally {
      setReextracting(false)
    }
  }

  if (loading) return <div className="page"><div className="empty-state">Loading…</div></div>
  if (error)   return <div className="page"><div className="error-msg">{error}</div></div>
  if (!enquiry) return null

  const nextStatuses = STATUS_TRANSITIONS[enquiry.status] || []

  return (
    <div className="page">
      <div className="page-header">
        <Link to="/console" className="nav-link">← Console</Link>
        <h1>{enquiry.effective_company || 'Enquiry detail'}</h1>
        <PriorityBadge priority={enquiry.priority} />
        <span className={`status-badge status-${enquiry.status}`}>{enquiry.status}</span>
      </div>

      {/* Status workflow */}
      {nextStatuses.length > 0 && (
        <div style={{ marginBottom: 16, display: 'flex', gap: 8, alignItems: 'center' }}>
          <span style={{ fontSize: 12, color: '#57606a' }}>Move to:</span>
          {nextStatuses.map(s => (
            <button key={s} className="btn" onClick={() => handleStatusChange(s)}
                    style={{ fontSize: 12, padding: '4px 12px' }}>
              {s}
            </button>
          ))}
        </div>
      )}

      {patchError && <div className="error-msg" style={{ marginBottom: 12 }}>{patchError}</div>}

      {reextractResult && (
        <div className="protected-note" style={{ marginBottom: 12 }}>
          {reextractResult.protected_fields.length === 0
            ? '✓ Re-extraction complete. All fields updated (no human edits were present).'
            : `✓ Re-extraction complete. ${reextractResult.protected_fields.length} field${reextractResult.protected_fields.length > 1 ? 's' : ''} protected by your edits: ${reextractResult.protected_fields.join(', ')}.`
          }
        </div>
      )}

      <div className="detail-grid">
        {/* Left: original text */}
        <div className="card">
          <div className="section-title">Original text</div>
          <div className="original-box">{enquiry.original_text}</div>
          <div style={{ marginTop: 12, fontSize: 12, color: '#57606a' }}>
            Source: {enquiry.source}{enquiry.filename ? ` — ${enquiry.filename}` : ''} ·
            Extracted {enquiry.extraction_count}× ·
            {enquiry.last_extracted_at
              ? ` Last: ${new Date(enquiry.last_extracted_at).toLocaleString()}`
              : ' Not yet extracted'}
          </div>
        </div>

        {/* Right: extracted fields */}
        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <div className="section-title" style={{ margin: 0 }}>Extracted fields</div>
            <button
              className="btn"
              onClick={handleReextract}
              disabled={reextracting}
              style={{ fontSize: 12 }}
            >
              {reextracting ? 'Re-extracting…' : '↺ Re-extract'}
            </button>
          </div>

          {enquiry.extraction_error && (
            <div className="error-msg" style={{ marginBottom: 10 }}>
              Last extraction error: {enquiry.extraction_error}
            </div>
          )}

          <table className="field-table">
            <thead>
              <tr>
                <th style={{ width: 130 }}>Field</th>
                <th>Extracted</th>
                <th>Human edit</th>
                <th>Effective</th>
                <th style={{ width: 60 }}></th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(FIELD_LABELS).map(([field, label]) => {
                const extracted = enquiry[`extracted_${field}`]
                const humanEdit = enquiry.human_edits?.[field]
                const effective = enquiry[`effective_${field}`]
                const isEditing = editing[field]
                const currentEditVal = editValues[field] ?? String(effective ?? '')

                return (
                  <tr key={field}>
                    <td style={{ fontWeight: 500, fontSize: 12, color: '#57606a' }}>{label}</td>
                    <td style={{ color: '#57606a', fontSize: 12 }}>
                      {extracted === null || extracted === undefined ? '—' : String(extracted)}
                    </td>
                    <td>
                      {humanEdit !== undefined
                        ? <span className="human-edit-val">{String(humanEdit)}</span>
                        : <span style={{ color: '#d1d5db' }}>—</span>}
                    </td>
                    <td className="effective-val">
                      {isEditing ? (
                        field === 'service_line' ? (
                          <select
                            value={currentEditVal}
                            onChange={e => setEditValues(prev => ({ ...prev, [field]: e.target.value }))}
                            style={{ fontSize: 13 }}
                          >
                            {SERVICE_LINE_OPTIONS.map(o => <option key={o} value={o}>{o}</option>)}
                          </select>
                        ) : field === 'is_genuine' ? (
                          <select
                            value={currentEditVal}
                            onChange={e => setEditValues(prev => ({ ...prev, [field]: e.target.value }))}
                            style={{ fontSize: 13 }}
                          >
                            <option value="true">true</option>
                            <option value="false">false</option>
                          </select>
                        ) : (
                          <input
                            className="edit-input"
                            value={currentEditVal}
                            onChange={e => setEditValues(prev => ({ ...prev, [field]: e.target.value }))}
                            onKeyDown={e => {
                              if (e.key === 'Enter') {
                                const v = field === 'is_genuine'
                                  ? currentEditVal === 'true'
                                  : currentEditVal
                                handlePatch(field, v)
                              }
                              if (e.key === 'Escape') setEditing(prev => ({ ...prev, [field]: false }))
                            }}
                            autoFocus
                          />
                        )
                      ) : (
                        <span>
                          {effective === null || effective === undefined ? (
                            <span style={{ color: '#9ca3af' }}>—</span>
                          ) : String(effective)}
                        </span>
                      )}
                    </td>
                    <td>
                      {isEditing ? (
                        <div style={{ display: 'flex', gap: 4 }}>
                          <button className="btn" style={{ padding: '2px 8px', fontSize: 11 }}
                            onClick={() => {
                              const v = field === 'is_genuine'
                                ? currentEditVal === 'true'
                                : currentEditVal
                              handlePatch(field, v)
                            }}>Save</button>
                          <button className="btn" style={{ padding: '2px 8px', fontSize: 11 }}
                            onClick={() => setEditing(prev => ({ ...prev, [field]: false }))}>✕</button>
                        </div>
                      ) : (
                        <button
                          className="btn"
                          style={{ padding: '2px 8px', fontSize: 11 }}
                          onClick={() => {
                            setEditValues(prev => ({ ...prev, [field]: String(effective ?? '') }))
                            setEditing(prev => ({ ...prev, [field]: true }))
                          }}
                        >Edit</button>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
