/**
 * DocumentUpload.jsx — Drag-and-drop document ingestion panel.
 *
 * Upload a PDF or TXT file → backend chunks it → embeds it → stores in ChromaDB.
 * After uploading, the RAG toggle in the chat will search these documents.
 *
 * Uses react-dropzone for drag-and-drop support.
 * Polls the /api/documents/status/:jobId endpoint to show ingestion progress.
 */

import { useState, useCallback } from 'react';
import { useDropzone }           from 'react-dropzone';

export function DocumentUpload() {
  const [jobs,    setJobs]    = useState([]);  // list of upload jobs
  const [stats,   setStats]   = useState(null);
  const [rejectMsg, setRejectMsg] = useState(null);

  // ── Upload handler ──────────────────────────────────────────────────────────
  const onDrop = useCallback(async (acceptedFiles) => {
    for (const file of acceptedFiles) {
      const formData = new FormData();
      formData.append('file', file);

      // Create a pending job entry in local state
      const tempId = `temp_${Date.now()}`;
      setJobs((prev) => [{ id: tempId, filename: file.name, status: 'uploading' }, ...prev]);

      try {
        const res  = await fetch('/api/documents', { method: 'POST', body: formData });
        const data = await res.json();

        if (!res.ok) throw new Error(data.error || 'Upload failed');

        // Update with the real job ID from the server
        setJobs((prev) =>
          prev.map((j) => j.id === tempId
            ? { id: data.jobId, filename: file.name, status: 'processing' }
            : j
          )
        );

        // Poll for completion
        pollJobStatus(data.jobId);

      } catch (err) {
        setJobs((prev) =>
          prev.map((j) =>
            j.id === tempId ? { ...j, status: 'error', error: err.message } : j
          )
        );
      }
    }
  }, []);

  // ── Poll job status until complete ─────────────────────────────────────────
  const pollJobStatus = (jobId) => {
    const interval = setInterval(async () => {
      try {
        const res  = await fetch(`/api/documents/status/${jobId}`);
        const data = await res.json();

        setJobs((prev) =>
          prev.map((j) => j.id === jobId ? { ...j, ...data } : j)
        );

        if (data.status === 'complete' || data.status === 'error' || data.status === 'skipped') {
          clearInterval(interval);
          fetchStats();
        }
      } catch {
        clearInterval(interval);
      }
    }, 1500);
  };

  const fetchStats = async () => {
    try {
      const res  = await fetch('/api/documents/stats');
      const data = await res.json();
      setStats(data);
    } catch {
      // non-critical
    }
  };

  // ── Dropzone config ─────────────────────────────────────────────────────────
  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop: (accepted) => { setRejectMsg(null); onDrop(accepted); },
    onDropRejected: (rejections) => {
      const reason = rejections[0]?.errors[0]?.code;
      if (reason === 'file-too-large') setRejectMsg('File is too large. Max 10MB.');
      else if (reason === 'file-invalid-type') setRejectMsg('Only PDF and .txt files are supported.');
      else setRejectMsg('File rejected: ' + (rejections[0]?.errors[0]?.message || 'unknown reason'));
    },
    accept: { 'application/pdf': ['.pdf'], 'text/plain': ['.txt'] },
    maxSize: 10 * 1024 * 1024, // 10MB
    multiple: true,
  });

  const statusIcon = (status) => ({
    uploading:  '⬆',
    processing: '⚙',
    complete:   '✓',
    skipped:    '↩',
    error:      '✗',
  }[status] || '?');

  const statusColor = (status) => ({
    uploading:  'text-blue-400',
    processing: 'text-yellow-400',
    complete:   'text-green-400',
    skipped:    'text-gray-400',
    error:      'text-red-400',
  }[status] || 'text-gray-400');

  return (
    <div className="space-y-3">
      <h3 className="text-sm font-semibold text-gray-300 uppercase tracking-wider">
        Documents
      </h3>

      {/* Drop zone */}
      <div
        {...getRootProps()}
        className={`border-2 border-dashed rounded-lg p-4 text-center cursor-pointer transition-colors
          ${isDragActive
            ? 'border-blue-400 bg-blue-500/10'
            : 'border-gray-600 hover:border-gray-400 bg-gray-800/50'}`}
      >
        <input {...getInputProps()} />
        <div className="text-2xl mb-1">{isDragActive ? '📂' : '📄'}</div>
        <p className="text-xs text-gray-400">
          {isDragActive ? 'Drop files here' : 'Drop PDF or TXT files here'}
        </p>
        <p className="text-xs text-gray-600 mt-0.5">Max 10MB per file</p>
      </div>

      {/* Rejection error */}
      {rejectMsg && (
        <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded px-2 py-1.5">
          ⚠ {rejectMsg}
        </p>
      )}

      {/* Stats */}
      {stats && (
        <div className="text-xs text-gray-500 text-center">
          {stats.totalChunks} chunks stored in ChromaDB
        </div>
      )}

      {/* Job list */}
      {jobs.length > 0 && (
        <div className="space-y-1.5">
          {jobs.map((job) => (
            <div key={job.id} className="flex items-start gap-2 text-xs">
              <span className={`${statusColor(job.status)} font-mono mt-0.5 flex-shrink-0`}>
                {statusIcon(job.status)}
              </span>
              <div className="flex-1 min-w-0">
                <p className="text-gray-300 truncate">{job.filename}</p>
                {job.status === 'complete' && (
                  <p className="text-gray-500">{job.chunksCreated} chunks created</p>
                )}
                {job.status === 'skipped' && (
                  <p className="text-gray-500">Already ingested</p>
                )}
                {job.error && (
                  <p className="text-red-400">{job.error}</p>
                )}
                {job.status === 'processing' && (
                  <p className="text-yellow-400 animate-pulse">Chunking & embedding…</p>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
