import { useState, useEffect, useCallback } from 'react'
import { Link } from 'react-router-dom'
import PriorityBadge from '../components/PriorityBadge'
import FieldCell from '../components/FieldCell'

const SERVICE_LINES = ['', 'ai', 'blockchain', 'web', 'mobile', 'game', 'other']
const PRIORITIES    = ['', 'high', 'medium', 'low']
const STATUSES      = ['', 'new', 'contacted', 'qualified', 'dropped']

const STATUS_TRANSITIONS = {
  new:       ['contacted', 'dropped'],
  contacted: ['qualified', 'dropped'],
  qualified: ['dropped'],
  dropped:   [],
}

export default function ConsolePage() {
  const [enquiries, setEnquiries] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  // Filters
  const [filterService, setFilterService] = useState('')
  const [filterPriority, setFilterPriority] = useState('')
  const [filterStatus, setFilterStatus]   = useState('')
  const [sortBy, setSortBy] = useState('created_at')

  const fetchEnquiries = useCallback(async () => {
    setLoading(true)
    setError(null)
    const params = new URLSearchParams()
    if (filterService)  params.set('service_line', filterService)
    if (filterPriority) params.set('priority', filterPriority)
    if (filterStatus)   params.set('status', filterStatus)
    params.set('sort_by', sortBy)
    try {
      const res = await fetch(`/api/enquiries?${params}`)
      if (!res.ok) throw new Error('Failed to fetch enquiries')
      setEnquiries(await res.json())
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [filterService, filterPriority, filterStatus, sortBy])

  useEffect(() => { fetchEnquiries() }, [fetchEnquiries])

  // Patch a field (human edit) or status
  async function patchField(id, fieldOrStatus, value) {
    const isStatus = fieldOrStatus === 'status'
    const body = isStatus ? { status: value } : { [fieldOrStatus]: value }
    const res = await fetch(`/api/enquiries/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (!res.ok) {
      const err = await res.json()
      throw new Error(err.detail || 'Patch failed')
    }
    const updated = await res.json()
    setEnquiries(prev => prev.map(eq => eq.id === id ? updated : eq))
  }

  return (
    <div className="page">
      <div className="page-header">
        <h1>Enquiry Console</h1>
        <Link to="/ingest" className="nav-link">+ New enquiry</Link>
      </div>

      {/* Filter bar */}
      <div className="filter-bar">
        <span style={{ fontSize: 12, color: '#57606a', fontWeight: 600 }}>FILTER:</span>
        <select value={filterService}  onChange={e => setFilterService(e.target.value)}>
          <option value="">All service lines</option>
          {SERVICE_LINES.filter(Boolean).map(s => <option key={s} value={s}>{s}</option>)}
        </select>
        <select value={filterPriority} onChange={e => setFilterPriority(e.target.value)}>
          <option value="">All priorities</option>
          {PRIORITIES.filter(Boolean).map(p => <option key={p} value={p}>{p}</option>)}
        </select>
        <select value={filterStatus}   onChange={e => setFilterStatus(e.target.value)}>
          <option value="">All statuses</option>
          {STATUSES.filter(Boolean).map(s => <option key={s} value={s}>{s}</option>)}
        </select>

        <span style={{ marginLeft: 'auto', fontSize: 12, color: '#57606a', fontWeight: 600 }}>SORT:</span>
        <select value={sortBy} onChange={e => setSortBy(e.target.value)}>
          <option value="created_at">Date (newest first)</option>
          <option value="priority">Priority</option>
        </select>

        <button className="btn" onClick={fetchEnquiries} style={{ marginLeft: 4 }}>↻ Refresh</button>
      </div>

      {error && <div className="error-msg">{error}</div>}

      {loading ? (
        <div className="empty-state">Loading…</div>
      ) : enquiries.length === 0 ? (
        <div className="empty-state">
          No enquiries found.{' '}
          <Link to="/ingest">Ingest one →</Link>
        </div>
      ) : (
        <div className="card" style={{ padding: 0, overflow: 'auto' }}>
          <table className="tbl">
            <thead>
              <tr>
                <th>Company</th>
                <th>Contact</th>
                <th>Service line</th>
                <th>Budget</th>
                <th>Timeline</th>
                <th>Summary</th>
                <th>Priority</th>
                <th>Status</th>
                <th>Date</th>
              </tr>
            </thead>
            <tbody>
              {enquiries.map(eq => (
                <EnquiryRow key={eq.id} enquiry={eq} onPatch={patchField} />
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div style={{ marginTop: 12, fontSize: 12, color: '#57606a' }}>
        {enquiries.length} enquir{enquiries.length === 1 ? 'y' : 'ies'} shown.
        Click a company name to open detail view. Click any field cell to edit inline.
      </div>
    </div>
  )
}

function EnquiryRow({ enquiry: eq, onPatch }) {
  const [patchError, setPatchError] = useState(null)

  async function handlePatch(field, value) {
    setPatchError(null)
    try {
      await onPatch(eq.id, field, value)
    } catch (err) {
      setPatchError(err.message)
    }
  }

  const nextStatuses = STATUS_TRANSITIONS[eq.status] || []

  return (
    <>
      <tr className={eq.effective_is_genuine === false ? 'not-genuine' : ''}>
        <td>
          <Link to={`/enquiries/${eq.id}`} style={{ fontWeight: 500 }}>
            {eq.effective_company || <span style={{ color: '#9ca3af' }}>—</span>}
          </Link>
        </td>
        <td>
          <div>{eq.effective_contact_name || <span style={{ color: '#9ca3af' }}>—</span>}</div>
          <div style={{ fontSize: 12, color: '#57606a' }}>{eq.effective_contact_email || ''}</div>
        </td>
        <td>
          <FieldCell
            value={eq.effective_service_line}
            humanEdited={!!eq.human_edits?.service_line}
            onSave={v => handlePatch('service_line', v)}
            inputType="select"
            options={SERVICE_LINES.filter(Boolean)}
          />
        </td>
        <td>
          <FieldCell
            value={eq.effective_budget}
            humanEdited={!!eq.human_edits?.budget}
            onSave={v => handlePatch('budget', v)}
          />
        </td>
        <td>
          <FieldCell
            value={eq.effective_timeline}
            humanEdited={!!eq.human_edits?.timeline}
            onSave={v => handlePatch('timeline', v)}
          />
        </td>
        <td style={{ maxWidth: 220 }}>
          <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 220 }}
               title={eq.effective_summary}>
            {eq.effective_summary || <span style={{ color: '#9ca3af' }}>—</span>}
          </div>
        </td>
        <td><PriorityBadge priority={eq.priority} /></td>
        <td>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span className={`status-badge status-${eq.status}`}>{eq.status}</span>
            {nextStatuses.length > 0 && (
              <select
                style={{ fontSize: 11, padding: '1px 4px', width: 'fit-content' }}
                value=""
                onChange={e => { if (e.target.value) handlePatch('status', e.target.value) }}
              >
                <option value="">move to…</option>
                {nextStatuses.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
            )}
          </div>
        </td>
        <td style={{ color: '#57606a', fontSize: 12, whiteSpace: 'nowrap' }}>
          {new Date(eq.created_at).toLocaleDateString()}
        </td>
      </tr>
      {patchError && (
        <tr>
          <td colSpan={9}>
            <div className="error-msg" style={{ margin: '4px 8px' }}>{patchError}</div>
          </td>
        </tr>
      )}
    </>
  )
}
