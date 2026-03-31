const { getData } = require('spotify-url-info')(fetch);

function validatePlaylistUrl(url) {
  const match = url.match(/playlist\/([a-zA-Z0-9]+)/);
  if (!match) {
    throw new Error('Ungültige Spotify Playlist URL.');
  }
  return match[1];
}

async function getPlaylistData(playlistUrl) {
  validatePlaylistUrl(playlistUrl);

  console.log(`Fetching playlist via scraping: ${playlistUrl}`);
  const data = await getData(playlistUrl);

  const playlistInfo = {
    title: data.name || 'Playlist',
    description: data.description || '',
    cover: data.coverArt?.sources?.[0]?.url || '',
  };

  const trackList = data.trackList || [];
  console.log(`Playlist "${playlistInfo.title}": ${trackList.length} tracks gefunden`);

  const tracks = trackList
    .filter((t) => t.title && t.subtitle)
    .map((t) => ({
      title: t.title,
      artist: t.subtitle,
    }));

  if (tracks.length > 0) {
    console.log(`  Erster Track: ${tracks[0].artist} - ${tracks[0].title}`);
    console.log(`  Letzter Track: ${tracks[tracks.length - 1].artist} - ${tracks[tracks.length - 1].title}`);
  }

  return { playlistInfo, tracks };
}

module.exports = { validatePlaylistUrl, getPlaylistData };
