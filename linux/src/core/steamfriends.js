'use strict';
// 1.1.3 (demandé) : la liste d'amis Steam dans « Pour toi ». Méthode officielle de Steam (clé API personnelle) ; rien n'est modifié,
// la clé n'est jamais écrite dans un journal ni dans un message.
const API = 'https://api.steampowered.com/ISteamUser/';
const STATES = { 0: 'offline', 1: 'online', 2: 'busy', 3: 'away', 4: 'away', 5: 'online', 6: 'online' };
const ORDER = { ingame: 0, online: 1, busy: 2, away: 3, offline: 4 };

const clean = (s, max) => String(s || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const isId = v => /^\d{17}$/.test(String(v || ''));
const avatarUrl = u => (/^https:\/\/[a-z0-9.-]+\.steamstatic\.com\/[\w./-]+\.jpg$/i.test(String(u || '')) ? String(u) : '');

function toFriend(p) {
  const game = clean(p.gameextrainfo, 80);
  const state = game ? 'ingame' : (STATES[p.personastate] || 'offline');
  return { id: String(p.steamid), name: clean(p.personaname, 64) || '?', state, game, avatar: avatarUrl(p.avatarmedium) };
}

function sortFriends(list) {
  return list.sort((a, b) => ORDER[a.state] - ORDER[b.state] || a.name.localeCompare(b.name));
}

// -> { ok, friends } ou { ok: false, reason: 'key' | 'id' | 'private' | 'refused' | 'busy' | 'offline' }
async function fetchFriends({ apiKey, steamId, fetchImpl, timeoutMs }) {
  if (!/^[0-9A-Fa-f]{32}$/.test(String(apiKey || ''))) return { ok: false, reason: 'key' };
  if (!isId(steamId)) return { ok: false, reason: 'id' };
  const get = async (url) => {
    const signal = typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(timeoutMs || 10000) : undefined;
    return fetchImpl(url, { headers: { Accept: 'application/json' }, signal });
  };
  const failed = res => {
    const code = res ? res.status : 0;
    return { ok: false, reason: code === 401 ? 'private' : code === 403 ? 'refused' : code === 429 ? 'busy' : 'offline' };
  };
  try {
    const res = await get(API + 'GetFriendList/v1/?' + new URLSearchParams({ key: apiKey, steamid: steamId, relationship: 'friend' }));
    if (!res || !res.ok) return failed(res);
    const body = await res.json();
    const ids = ((body && body.friendslist && body.friendslist.friends) || []).map(f => String(f && f.steamid)).filter(isId).slice(0, 500);
    const friends = [];
    for (let i = 0; i < ids.length; i += 100) {
      const r = await get(API + 'GetPlayerSummaries/v2/?' + new URLSearchParams({ key: apiKey, steamids: ids.slice(i, i + 100).join(',') }));
      if (!r || !r.ok) return failed(r);
      const data = await r.json();
      for (const p of (data && data.response && data.response.players) || []) if (p && isId(p.steamid)) friends.push(toFriend(p));
    }
    return { ok: true, friends: sortFriends(friends) };
  } catch (e) {
    return { ok: false, reason: 'offline' };
  }
}

const MESSAGES = {
  key: 'Ajoute ta clé API Steam dans les Options pour voir tes amis ici.',
  id: 'Connecte-toi à Steam (page « Connexion ») ou indique ton identifiant Steam dans les Options.',
  private: 'Ta liste d\'amis Steam est privée. Sur ton profil Steam : Modifier le profil, Confidentialité, Liste d\'amis : Publique.',
  refused: 'Steam refuse ta clé API. Vérifie-la dans les Options.',
  busy: 'Steam reçoit trop de demandes : réessaie dans quelques minutes.',
  offline: 'Steam ne répond pas. Vérifie ta connexion et réessaie.'
};

module.exports = { fetchFriends, toFriend, sortFriends, MESSAGES };
