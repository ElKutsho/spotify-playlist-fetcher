require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const { validatePlaylistUrl, getPlaylistData } = require('./spotify');
const { searchYouTube } = require('./youtube');
const { ensureYtDlp, downloadTrack, createZip, ensureDir, cleanupDir, DOWNLOADS_DIR } = require('./downloader');

const app = express();
app.use(cors());
app.use(express.json());

ensureYtDlp();

function sanitizeFilename(name) {
  return name.replace(/[<>:"/\\|?*]/g, '_').replace(/\s+/g, ' ').trim();
}

// === PROCESS ENDPOINT ===

app.post('/api/process', async (req, res) => {
  const { urls } = req.body;

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  const send = (data) => {
    res.write(`data: ${JSON.stringify(data)}\n\n`);
  };

  const playlistUrls = (Array.isArray(urls) ? urls : [urls]).filter(Boolean);

  if (playlistUrls.length === 0) {
    send({ status: 'fatal', message: 'Keine URLs angegeben.' });
    return res.end();
  }

  send({ status: 'queue_start', totalPlaylists: playlistUrls.length });

  for (let pi = 0; pi < playlistUrls.length; pi++) {
    const url = playlistUrls[pi];

    try {
      validatePlaylistUrl(url);
      send({ status: 'playlist_fetching', playlistIndex: pi, message: 'Playlist wird geladen...' });

      const { playlistInfo, tracks } = await getPlaylistData(url);
      if (tracks.length === 0) {
        send({ status: 'playlist_error', playlistIndex: pi, message: 'Playlist ist leer.' });
        continue;
      }

      const playlistName = sanitizeFilename(playlistInfo.title || `Playlist ${pi + 1}`);

      send({
        status: 'playlist_info',
        playlistIndex: pi,
        title: playlistInfo.title,
        description: playlistInfo.description,
        cover: playlistInfo.cover,
        total: tracks.length,
      });

      // Download all tracks
      const tempDir = path.join(DOWNLOADS_DIR, `temp${Date.now()}${pi}`);
      ensureDir(tempDir);
      const downloadedFiles = [];
      const errors = [];

      for (let i = 0; i < tracks.length; i++) {
        const track = tracks[i];
        const trackName = `${track.artist} - ${track.title}`;
        const startTime = Date.now();

        send({
          status: 'downloading',
          playlistIndex: pi,
          current: i + 1,
          total: tracks.length,
          track: trackName,
        });

        try {
          const ytUrl = await searchYouTube(track.title, track.artist);
          const filePath = await downloadTrack(ytUrl, tempDir, trackName);
          downloadedFiles.push(filePath);

          send({
            status: 'track_done',
            playlistIndex: pi,
            current: i + 1,
            total: tracks.length,
            trackTime: Date.now() - startTime,
          });
        } catch (err) {
          errors.push(trackName);
          send({ status: 'track_error', playlistIndex: pi, track: trackName, message: err.message });
        }
      }

      if (downloadedFiles.length === 0) {
        cleanupDir(tempDir);
        send({ status: 'playlist_error', playlistIndex: pi, message: 'Kein Track konnte heruntergeladen werden.' });
        continue;
      }

      // Create ZIP named after playlist
      send({ status: 'zipping', playlistIndex: pi });
      const zipId = `${Date.now()}${pi}`;
      ensureDir(DOWNLOADS_DIR);
      const zipFilename = `${playlistName}.zip`;
      const zipPath = path.join(DOWNLOADS_DIR, `${zipId}.zip`);
      await createZip(downloadedFiles, zipPath);
      cleanupDir(tempDir);

      send({
        status: 'playlist_done',
        playlistIndex: pi,
        title: playlistInfo.title,
        downloadUrl: `/api/download/${zipId}?name=${encodeURIComponent(zipFilename)}`,
        zipFilename,
        downloaded: downloadedFiles.length,
        failed: errors.length,
      });
    } catch (err) {
      send({ status: 'playlist_error', playlistIndex: pi, message: err.message });
    }
  }

  send({ status: 'all_done' });
  res.end();
});

// === DOWNLOAD ENDPOINT ===

app.get('/api/download/:id', (req, res) => {
  const zipPath = path.join(DOWNLOADS_DIR, `${req.params.id}.zip`);
  console.log('Download request for:', zipPath, 'exists:', fs.existsSync(zipPath));
  if (!fs.existsSync(zipPath)) {
    return res.status(404).json({ error: 'Datei nicht gefunden' });
  }
  const filename = req.query.name || 'playlist.zip';
  res.download(zipPath, filename, (err) => {
    if (err) console.error('Download error:', err.message);
    setTimeout(() => {
      try { fs.unlinkSync(zipPath); } catch (e) { /* ignore */ }
    }, 10 * 60 * 1000);
  });
});

const PORT = 8888;
app.listen(PORT, '127.0.0.1', () => {
  console.log(`Server läuft auf http://127.0.0.1:${PORT}`);
});
