export default function PriorityBadge({ priority }) {
  if (!priority) return <span className="badge badge-none">—</span>
  return <span className={`badge badge-${priority}`}>{priority}</span>
}
