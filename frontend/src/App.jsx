import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import IngestPage from './pages/IngestPage'
import ConsolePage from './pages/ConsolePage'
import DetailPage from './pages/DetailPage'

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Navigate to="/ingest" replace />} />
        <Route path="/ingest" element={<IngestPage />} />
        <Route path="/console" element={<ConsolePage />} />
        <Route path="/enquiries/:id" element={<DetailPage />} />
      </Routes>
    </BrowserRouter>
  )
}
