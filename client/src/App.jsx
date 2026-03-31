import { useState, useRef } from 'react';

function formatTime(ms) {
  const totalSeconds = Math.ceil(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

function App() {
  const [urlInput, setUrlInput] = useState('');
  const [queue, setQueue] = useState([]);
  const [status, setStatus] = useState('idle');
  const [currentPlaylist, setCurrentPlaylist] = useState(null);
  const [progress, setProgress] = useState({ current: 0, total: 0, track: '' });
  const [downloads, setDownloads] = useState([]);
  const [errors, setErrors] = useState([]);
  const [message, setMessage] = useState('');
  const [timeInfo, setTimeInfo] = useState({ elapsed: 0, remaining: 0 });
  const trackTimesRef = useRef([]);
  const startTimeRef = useRef(0);

  function addToQueue() {
    const trimmed = urlInput.trim();
    if (!trimmed) return;
    const urls = trimmed.split(/[\n\s]+/).filter((u) => u.includes('spotify.com/playlist/'));
    if (urls.length === 0) return;
    setQueue((prev) => [...prev, ...urls.map((u) => ({ url: u, status: 'pending' }))]);
    setUrlInput('');
  }

  function removeFromQueue(index) {
    setQueue((prev) => prev.filter((_, i) => i !== index));
  }

  function extractPlaylistId(url) {
    const match = url.match(/playlist\/([a-zA-Z0-9]+)/);
    return match ? match[1].substring(0, 8) + '...' : url;
  }

  async function startDownload() {
    if (queue.length === 0) return;

    setStatus('processing');
    setDownloads([]);
    setErrors([]);
    setMessage('');
    setTimeInfo({ elapsed: 0, remaining: 0 });
    trackTimesRef.current = [];
    startTimeRef.current = Date.now();

    const urls = queue.map((q) => q.url);

    try {
      const response = await fetch('/api/process', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ urls }),
      });

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split('\n\n');
        buffer = parts.pop();

        for (const part of parts) {
          if (part.startsWith('data: ')) {
            const data = JSON.parse(part.slice(6));
            handleEvent(data);
          }
        }
      }
    } catch (err) {
      setStatus('error');
      setMessage('Verbindung zum Server fehlgeschlagen. Läuft der Server?');
    }
  }

  function handleEvent(data) {
    switch (data.status) {
      case 'queue_start':
        break;

      case 'playlist_fetching':
        setQueue((prev) => prev.map((q, i) => (i === data.playlistIndex ? { ...q, status: 'fetching' } : q)));
        setCurrentPlaylist(null);
        setMessage('Playlist wird geladen...');
        break;

      case 'playlist_info':
        setCurrentPlaylist({
          title: data.title,
          description: data.description,
          cover: data.cover,
          total: data.total,
          index: data.playlistIndex,
        });
        setQueue((prev) => prev.map((q, i) => (i === data.playlistIndex ? { ...q, status: 'downloading', title: data.title } : q)));
        setProgress({ current: 0, total: data.total, track: '' });
        trackTimesRef.current = [];
        break;

      case 'downloading':
        setProgress({
          current: data.current,
          total: data.total,
          track: data.track,
        });
        updateTimeEstimate(data.current, data.total);
        break;

      case 'track_done':
        trackTimesRef.current.push(data.trackTime);
        updateTimeEstimate(data.current, data.total);
        break;

      case 'track_error':
        setErrors((prev) => [...prev, data.track]);
        break;

      case 'zipping':
        setMessage('ZIP wird erstellt...');
        break;

      case 'playlist_done':
        setQueue((prev) => prev.map((q, i) => (i === data.playlistIndex ? { ...q, status: 'done' } : q)));
        if (data.downloadUrl) {
          setDownloads((prev) => [...prev, {
            url: data.downloadUrl,
            filename: data.zipFilename,
            downloaded: data.downloaded,
            failed: data.failed,
          }]);
        }
        break;

      case 'playlist_error':
        setQueue((prev) => prev.map((q, i) => (i === data.playlistIndex ? { ...q, status: 'error', error: data.message } : q)));
        break;

      case 'all_done':
        setStatus('done');
        setTimeInfo((prev) => ({ ...prev, elapsed: Date.now() - startTimeRef.current }));
        break;

      case 'fatal':
        setStatus('error');
        setMessage(data.message);
        break;
    }
  }

  function updateTimeEstimate(current, total) {
    const elapsed = Date.now() - startTimeRef.current;
    const times = trackTimesRef.current;
    if (times.length === 0) {
      setTimeInfo({ elapsed, remaining: 0 });
      return;
    }
    const avgTime = times.reduce((a, b) => a + b, 0) / times.length;
    const remaining = avgTime * (total - current);
    setTimeInfo({ elapsed, remaining });
  }

  const pct = progress.total > 0 ? Math.round((progress.current / progress.total) * 100) : 0;
  const isProcessing = status === 'processing';

  return (
    <div className="app">
      <h1>Spotify Playlist Downloader</h1>
      <p className="subtitle">Playlists zur Queue hinzufuegen und als MP3-ZIP herunterladen</p>

      {/* Input */}
      <div className="input-group">
        <input
          type="text"
          placeholder="Spotify Playlist URL einfuegen..."
          value={urlInput}
          onChange={(e) => setUrlInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), addToQueue())}
          disabled={isProcessing}
        />
        <button type="button" onClick={addToQueue} disabled={isProcessing || !urlInput.trim()}>
          +
        </button>
      </div>

      {/* Queue */}
      {queue.length > 0 && (
        <div className="queue">
          <h3>Queue ({queue.length} Playlists)</h3>
          <ul>
            {queue.map((item, i) => (
              <li key={i} className={`queue-item queue-${item.status}`}>
                <span className="queue-status">
                  {item.status === 'pending' && '\u23F3'}
                  {item.status === 'fetching' && '\uD83D\uDD0D'}
                  {item.status === 'downloading' && '\u2B07'}
                  {item.status === 'done' && '\u2713'}
                  {item.status === 'error' && '\u2717'}
                </span>
                <span className="queue-name">{item.title || extractPlaylistId(item.url)}</span>
                {item.status === 'pending' && !isProcessing && (
                  <button className="queue-remove" onClick={() => removeFromQueue(i)}>{'\u2717'}</button>
                )}
              </li>
            ))}
          </ul>

          {!isProcessing && status !== 'done' && (
            <button className="start-btn" onClick={startDownload}>
              Download starten
            </button>
          )}
        </div>
      )}

      {/* Current Playlist Info */}
      {currentPlaylist && isProcessing && (
        <div className="playlist-card">
          {currentPlaylist.cover && (
            <img src={currentPlaylist.cover} alt="Cover" className="playlist-cover" />
          )}
          <div className="playlist-details">
            <h2>{currentPlaylist.title}</h2>
            {currentPlaylist.description && (
              <p className="playlist-desc">{currentPlaylist.description}</p>
            )}
            <p className="playlist-count">{currentPlaylist.total} Tracks</p>
          </div>
        </div>
      )}

      {/* Progress */}
      {isProcessing && progress.total > 0 && (
        <div className="progress-section">
          <div className="progress-bar">
            <div className="progress-fill" style={{ width: `${pct}%` }} />
          </div>

          <div className="progress-stats">
            <span className="progress-pct">{pct}%</span>
            <span className="progress-count">
              {progress.current} / {progress.total}
            </span>
          </div>

          <div className="time-info">
            <span>Vergangen: {formatTime(timeInfo.elapsed)}</span>
            {timeInfo.remaining > 0 && (
              <span>Verbleibend: ~{formatTime(timeInfo.remaining)}</span>
            )}
          </div>

          <p className="current-track">{progress.track}</p>
        </div>
      )}

      {/* Loading Spinner */}
      {isProcessing && progress.total === 0 && (
        <div className="loading">
          <div className="spinner" />
          <p>{message || 'Wird geladen...'}</p>
        </div>
      )}

      {/* Downloads */}
      {downloads.length > 0 && (
        <div className="downloads-section">
          <h3>Downloads</h3>
          <ul className="download-list">
            {downloads.map((d, i) => (
              <li key={i}>
                <a href={d.url} className="download-link">
                  {d.filename}
                </a>
                <span className="download-info">
                  {d.downloaded} Songs{d.failed > 0 ? `, ${d.failed} fehlgeschlagen` : ''}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Done */}
      {status === 'done' && (
        <div className="done-section">
          <p className="done-message">Alle Playlists fertig!</p>
          <p className="done-time">Gesamtdauer: {formatTime(timeInfo.elapsed)}</p>
          <button className="start-btn" onClick={() => { setStatus('idle'); setQueue([]); setDownloads([]); setErrors([]); }}>
            Neue Downloads
          </button>
        </div>
      )}

      {/* Error */}
      {status === 'error' && <p className="error-message">{message}</p>}

      {/* Failed Tracks */}
      {errors.length > 0 && (
        <div className="errors">
          <p>Fehlgeschlagene Tracks ({errors.length}):</p>
          <ul>
            {errors.map((e, i) => (
              <li key={i}>{e}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export default App;
