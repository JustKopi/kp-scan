// Synthetic Riftbound-like data for the deck generator tests: legends, champions, signatures, runes,
// battlefields (one banned), ~70 cards per domain, tournament decks for one Legend and none for another.
export function makeFixture(seed = 7) {
  let a = seed;
  const rnd = () => { a = (a * 1103515245 + 12345) & 0x7fffffff; return a / 0x7fffffff; };
  const pick = list => list[Math.floor(rnd() * list.length)];
  const cards = [], prices = {};
  let n = 0;
  const add = (props) => {
    n++;
    const code = `SYN-${String(n).padStart(3, '0')}`;
    const card = {code, name: props.name || `Card ${n}`, type: 'Unit', supertype: undefined, domain: [], rarity: 'Common', text: '', image: '',
      cmid: String(1000 + n), hasNormal: true, hasFoil: true, cost: null, might: null, power: 0, tags: [], banned: false, promo: false, ...props};
    cards.push(card);
    prices[card.cmid] = [props.price ?? Math.round((0.05 + rnd() * rnd() * 6) * 100) / 100, null];
    return card;
  };
  const DOMAINS = ['Fury', 'Body', 'Mind', 'Calm'];
  const TEXTS = {
    unit: ['[Assault 2]', '[Tank]', 'When I conquer, draw 1.', 'Recruit a 1 :rb_might: unit.', '[Ganking]', '', 'When I move, give me +1 :rb_might: this turn.', '[Deflect]'],
    spell: ['Deal 3 to a unit.', 'Kill a unit with 3 :rb_might: or less.', 'Give a unit +2 :rb_might: this turn.', 'Draw 2.', 'Stun a unit.', 'Move a unit to base.'],
    gear: ['[Equip] :rb_rune_fury: +1 :rb_might:', 'Draw 1 when a unit dies.', '[Add] :rb_energy_1:.'],
  };
  for (const d of DOMAINS) {
    for (let i = 0; i < 70; i++) {
      const type = i < 42 ? 'Unit' : i < 62 ? 'Spell' : 'Gear';
      const cost = Math.max(0, Math.min(8, Math.round(1 + rnd() * 5 + (type === 'Spell' ? -0.6 : 0))));
      add({name: `${d} ${type} ${i}`, type, domain: [d], cost, might: type === 'Unit' ? Math.max(1, cost + Math.round(rnd() * 2 - 1)) : null,
        power: rnd() < 0.35 ? 1 : 0, rarity: pick(['Common', 'Common', 'Uncommon', 'Rare', 'Epic']), text: pick(TEXTS[type.toLowerCase()])});
    }
    add({name: `${d} Rune`, type: 'Rune', domain: [d], price: 0.05});
  }
  add({name: 'Recruit Token', type: 'Token Unit', domain: ['Fury'], cost: 0, might: 1});
  const renekton = add({name: 'Renekton - Butcher of the Sands', type: 'Legend', domain: ['Fury', 'Body'], text: 'When you conquer, recruit a unit.', price: 2});
  const viktor = add({name: 'Viktor - Herald of the Arcane', type: 'Legend', domain: ['Mind', 'Calm'], text: 'Recruit units. Draw cards.', price: 1.5});
  const rChamp = add({name: 'Renekton, Sandstorm', type: 'Unit', supertype: 'Champion', domain: ['Fury'], cost: 5, might: 6, tags: ['Renekton'], rarity: 'Rare', price: 4});
  add({name: 'Renekton, Reckoner', type: 'Unit', supertype: 'Champion', domain: ['Body'], cost: 4, might: 4, tags: ['Renekton'], rarity: 'Rare', price: 1});
  const vChamp = add({name: 'Viktor, Innovator', type: 'Unit', supertype: 'Champion', domain: ['Mind'], cost: 4, might: 3, tags: ['Viktor'], text: 'Recruit a unit.', rarity: 'Rare', price: 3});
  add({name: 'Ruthless Predator', type: 'Spell', supertype: 'Signature', domain: ['Fury'], cost: 3, tags: ['Renekton'], text: 'Deal 4 to a unit.', rarity: 'Epic', price: 6});
  add({name: 'Jinx Signature', type: 'Spell', supertype: 'Signature', domain: ['Fury'], cost: 2, tags: ['Jinx'], text: 'Deal 2.', price: 1});
  const bannedFury = add({name: 'Stellacorn Herder', type: 'Unit', domain: ['Fury'], cost: 2, might: 4, text: '[Assault 2] When I conquer, draw 1.', banned: true, price: 9});
  const bfs = [];
  for (let i = 0; i < 7; i++) bfs.push(add({name: `Battlefield ${i}`, type: 'Battlefield', domain: ['Colorless'], text: i === 2 ? 'Units here with [Tank] have +1 :rb_might:.' : 'Draw 1 when you conquer here.', price: 0.1}));
  bfs[6].banned = true; bfs[6].name = 'Star Spring';
  // Tournament decks for Renekton built from a fixed "core" plus random flex.
  const legal = cards.filter(c => ['Unit', 'Spell', 'Gear'].includes(c.type) && c.domain.every(d => d === 'Fury' || d === 'Body') && !c.supertype && !c.banned);
  const core = legal.slice(0, 9);
  const decks = [];
  for (let r = 1; r <= 8; r++) {
    const list = new Map([[rChamp.code, 1]]);
    for (const c of core) list.set(c.code, 3);
    let size = 1 + 27;
    while (size < 40) { const c = pick(legal); const have = list.get(c.code) || 0; if (have < 3) { list.set(c.code, have + 1); size++; } }
    const furyRune = cards.find(c => c.name === 'Fury Rune'), bodyRune = cards.find(c => c.name === 'Body Rune');
    decks.push({code: 'X' + r, event: r <= 4 ? 'ev-a' : 'ev-b', rank: r, player: 'P' + r, legend: renekton.code, champion: rChamp.code,
      cards: [...list.entries(), [renekton.code, 1], [furyRune.code, 7], [bodyRune.code, 5], [bfs[0].code, 1], [bfs[1].code, 1], [bfs[r % 2 ? 2 : 3].code, 1]],
      sideboard: [[legal[30].code, 2], [legal[31].code, 1]]});
  }
  // Collection: a third of everything, two copies.
  const owned = new Map();
  for (const c of cards) if (rnd() < 0.35) owned.set(c.name.toLowerCase(), 1 + Math.floor(rnd() * 3));
  return {catalog: {cards}, prices, decks: {decks, events: [{slug: 'ev-a'}, {slug: 'ev-b'}]}, owned,
    banlist: [{name: 'Stellacorn Herder', type: 'Unit', date: '2026-11-23', format: 'Constructed'}, {name: 'Star Spring', type: 'Battlefield', date: '2026-11-23', format: 'Constructed'}],
    ids: {renekton, viktor, rChamp, vChamp, bannedFury}};
}
