import { useState } from 'react'

/**
 * Inline-editable table cell.
 * Click to edit, press Enter or blur to save, Escape to cancel.
 * Shows a subtle underline when the value was human-edited.
 */
export default function FieldCell({ value, humanEdited, onSave, inputType = 'text', options = [] }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')

  function startEdit() {
    setDraft(value ?? '')
    setEditing(true)
  }

  async function commit() {
    setEditing(false)
    if (draft !== (value ?? '')) {
      await onSave(draft)
    }
  }

  if (editing) {
    if (inputType === 'select') {
      return (
        <select
          className="edit-input"
          value={draft}
          onChange={e => setDraft(e.target.value)}
          onBlur={commit}
          autoFocus
        >
          {options.map(o => <option key={o} value={o}>{o}</option>)}
        </select>
      )
    }
    return (
      <input
        className="edit-input"
        value={draft}
        onChange={e => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={e => {
          if (e.key === 'Enter') commit()
          if (e.key === 'Escape') setEditing(false)
        }}
        autoFocus
      />
    )
  }

  return (
    <span
      className="editable-cell"
      onClick={startEdit}
      title="Click to edit"
      style={humanEdited ? { color: '#7c5cd8', textDecoration: 'underline dotted' } : {}}
    >
      {value || <span style={{ color: '#d1d5db' }}>—</span>}
    </span>
  )
}
