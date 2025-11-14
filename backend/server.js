// server.js
require('dotenv').config();
const express = require('express');
const axios = require('axios');
const cors = require('cors');
const app = express();
app.use(cors());
app.use(express.json());
const PORT = process.env.PORT || 4000;

const emotionMap = {
  happy: ['happy','party','upbeat','dance','feel good'],
  sad: ['sad','acoustic','melancholy','ballad'],
  angry: ['rock','metal','energetic','hard rock'],
  neutral: ['chill','lofi','ambient','background'],
  surprised: ['pop','electronic','indie','bright']
};

async function searchItunes(q, limit = 12) {
  try {
    const url = `https://itunes.apple.com/search?term=${encodeURIComponent(q)}&media=music&limit=${limit}`;
    const r = await axios.get(url, { timeout: 8000 });
    if (!r.data || !r.data.results) return [];
    return r.data.results.map(item => ({
      id: item.trackId || `${item.collectionId}-${item.trackName}`,
      name: item.trackName,
      artist: item.artistName,
      preview_url: item.previewUrl || null,
      external_url: item.trackViewUrl || item.collectionViewUrl || null
    })).filter(t => t.preview_url);
  } catch (e) {
    console.error('iTunes search error', e.message || e);
    return [];
  }
}

app.get('/', (req, res) => res.json({ success: true }));

app.get('/api/recommend', async (req, res) => {
  try {
    const emotion = (req.query.emotion || 'neutral').toLowerCase();
    const keys = emotionMap[emotion] || emotionMap['neutral'];
    let found = [];
    for (const kw of keys) {
      const tracks = await searchItunes(kw, 12);
      for (const t of tracks) {
        if (found.length >= 8) break;
        if (!found.find(x => x.id === t.id)) found.push(t);
      }
      if (found.length >= 6) break;
    }
    return res.json({ success: true, emotion, tracks: found.slice(0,6) });
  } catch (err) {
    console.error('recommend error', err);
    return res.status(500).json({ success:false, error:'internal_error' });
  }
});

app.listen(PORT, () => console.log(`✅ Backend running on http://localhost:${PORT}`));
