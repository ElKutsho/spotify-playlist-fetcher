const { execFile } = require('child_process');
const path = require('path');
const fs = require('fs');
const archiver = require('archiver');
const ffmpegPath = require('ffmpeg-static');

const DOWNLOADS_DIR = path.join(__dirname, 'downloads');

function getYtDlpPath() {
  const localPath = path.join(__dirname, 'yt-dlp.exe');
  if (fs.existsSync(localPath)) return localPath;
  return 'yt-dlp';
}

async function ensureYtDlp() {
  const ytDlpPath = getYtDlpPath();
  try {
    const YTDlpWrap = require('yt-dlp-wrap').default;
    if (ytDlpPath === 'yt-dlp') {
      const localExe = path.join(__dirname, 'yt-dlp.exe');
      if (!fs.existsSync(localExe)) {
        console.log('Downloading yt-dlp...');
        await YTDlpWrap.downloadFromGithub(localExe);
        console.log('yt-dlp downloaded!');
      }
    }
  } catch (err) {
    console.warn('Could not auto-download yt-dlp:', err.message);
  }
}

function sanitizeFilename(name) {
  return name.replace(/[<>:"/\\|?*]/g, '_').replace(/\s+/g, ' ').trim();
}

function downloadTrackOnce(youtubeUrl, outputDir, sanitized) {
  const ytDlpPath = getYtDlpPath();
  const outputTemplate = path.join(outputDir, `${sanitized}.%(ext)s`);

  return new Promise((resolve, reject) => {
    const args = [
      youtubeUrl,
      '-f', 'bestaudio',
      '-x',
      '--audio-format', 'mp3',
      '--audio-quality', '0',
      '-o', outputTemplate,
      '--no-playlist',
      '--no-overwrites',
      '--ffmpeg-location', path.dirname(ffmpegPath),
    ];

    execFile(ytDlpPath, args, { timeout: 180000 }, (error, stdout, stderr) => {
      if (error) {
        return reject(new Error(`yt-dlp: ${error.message}`));
      }
      const mp3Path = path.join(outputDir, `${sanitized}.mp3`);
      if (fs.existsSync(mp3Path)) {
        resolve(mp3Path);
      } else {
        // Manchmal hat yt-dlp eine andere Extension, suche nach der Datei
        const files = fs.readdirSync(outputDir);
        const match = files.find((f) => f.startsWith(sanitized));
        if (match) {
          resolve(path.join(outputDir, match));
        } else {
          reject(new Error(`Datei nicht erstellt für: ${sanitized}`));
        }
      }
    });
  });
}

// Download mit bis zu 2 Retries
async function downloadTrack(youtubeUrl, outputDir, filename) {
  const sanitized = sanitizeFilename(filename);
  const maxRetries = 2;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await downloadTrackOnce(youtubeUrl, outputDir, sanitized);
    } catch (err) {
      if (attempt < maxRetries) {
        console.log(`  Retry ${attempt + 1} for: ${filename}`);
        await new Promise((r) => setTimeout(r, 2000)); // 2s warten
      } else {
        throw err;
      }
    }
  }
}

function createZip(filePaths, zipPath) {
  return new Promise((resolve, reject) => {
    const output = fs.createWriteStream(zipPath);
    const archive = archiver('zip', { zlib: { level: 5 } });

    output.on('close', () => resolve(zipPath));
    archive.on('error', reject);

    archive.pipe(output);
    for (const filePath of filePaths) {
      archive.file(filePath, { name: path.basename(filePath) });
    }
    archive.finalize();
  });
}

function ensureDir(dir) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function cleanupDir(dir) {
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch (err) {
    console.warn('Cleanup failed:', err.message);
  }
}

module.exports = {
  ensureYtDlp,
  downloadTrack,
  createZip,
  ensureDir,
  cleanupDir,
  DOWNLOADS_DIR,
};
