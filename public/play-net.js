// Online rooms over Supabase Realtime (broadcast + presence). Nothing is stored in the database:
// the host's browser keeps the game and sends the full state after every action.
const SUPABASE_URL = 'https://mifdcgbtiusrjesgjxlz.supabase.co';
const SUPABASE_KEY = 'sb_publishable_ROBXggdUYxIZwIMXwPjU1g_C0J8Y7vO';

let clientPromise;
function client() {
  clientPromise ||= import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm')
    .then(({createClient}) => createClient(SUPABASE_URL, SUPABASE_KEY, {realtime: {params: {eventsPerSecond: 20}}}));
  return clientPromise;
}

export const clientId = (() => {
  try {
    let id = localStorage.getItem('kp-play-client');
    if (!id) { id = Math.random().toString(36).slice(2, 10); localStorage.setItem('kp-play-client', id); }
    return id;
  } catch { return Math.random().toString(36).slice(2, 10); }
})();

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const newRoomCode = () => Array.from({length: 5}, () => ALPHABET[Math.floor(Math.random() * ALPHABET.length)]).join('');

// onMessage(payload), onPeers([{clientId, name, role}]), onStatus('connecting'|'online'|'offline')
export async function joinRoom(code, {name, role, onMessage, onPeers, onStatus}) {
  onStatus?.('connecting');
  const supabase = await client();
  const channel = supabase.channel('kp-play:' + code, {config: {broadcast: {self: false}, presence: {key: clientId}}});
  channel.on('broadcast', {event: 'msg'}, ({payload}) => onMessage(payload));
  channel.on('presence', {event: 'sync'}, () => {
    const peers = Object.values(channel.presenceState()).flat().map(({clientId: id, name: n, role: r}) => ({clientId: id, name: n, role: r}));
    onPeers?.(peers);
  });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), 15000);
    channel.subscribe(async status => {
      if (status === 'SUBSCRIBED') {
        clearTimeout(timer);
        await channel.track({clientId, name, role});
        onStatus?.('online');
        resolve();
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        onStatus?.('offline');
      }
    });
  });
  return {
    send: payload => channel.send({type: 'broadcast', event: 'msg', payload: {...payload, from: clientId}}),
    close: () => supabase.removeChannel(channel),
  };
}
