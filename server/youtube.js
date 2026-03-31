const yts = require('yt-search');

async function searchYouTube(title, artist) {
  // Mehrere Suchversuche mit verschiedenen Queries
  const queries = [
    `${artist} - ${title} official audio`,
    `${artist} ${title}`,
    `${title} ${artist}`,
  ];

  for (const query of queries) {
    try {
      const result = await yts(query);
      if (result.videos && result.videos.length > 0) {
        // Videos filtern: zu kurz (<30s) oder zu lang (>15min) raus
        const good = result.videos.find(
          (v) => v.seconds >= 30 && v.seconds <= 900
        );
        if (good) return good.url;
        // Fallback: erstes Video nehmen
        return result.videos[0].url;
      }
    } catch (err) {
      // Nächsten Query probieren
      continue;
    }
  }

  throw new Error(`Kein YouTube-Ergebnis für: ${artist} - ${title}`);
}

module.exports = { searchYouTube };
