export type Suit = "spade" | "diamond" | "heart" | "club";

export type Player = {
  id: string;
  name: string;
};

export type Round = {
  number: number;
  cards: number;
  trump: Suit;
  starterId: string;
  bids: Record<string, number>;
  results: Record<string, boolean | null>;
  scores: Record<string, number>;
  locked: boolean;
  completed: boolean;
};

export type GameState = {
  decks: number;
  players: Player[];
  rounds: Round[];
  current: number;
  updatedAt: number;
};

export const SUITS: Suit[] = ["spade", "diamond", "heart", "club"];

export const suitSymbol: Record<Suit, string> = {
  spade: "♠",
  diamond: "♦",
  heart: "♥",
  club: "♣",
};

export const suitColor = (s: Suit): "red" | "black" =>
  s === "heart" || s === "diamond" ? "red" : "black";

export function sanitizePlayerName(raw: string): string {
  return raw
    .replace(/[<>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 24);
}

export function requiredDecksForPlayers(playerCount: number, preferredDecks = 1): number {
  const safePlayers = Math.max(2, Math.floor(playerCount));
  const minDecks = Math.max(1, Math.ceil(safePlayers / 52));
  return Math.max(minDecks, Math.min(2, Math.floor(preferredDecks)));
}

export function maxCards(playerCount: number, decks = 1): number {
  const safePlayers = Math.max(2, Math.floor(playerCount));
  const safeDecks = Math.max(1, Math.floor(decks));
  return Math.max(1, Math.floor((52 * safeDecks) / safePlayers));
}

export function roundCards(playerCount: number, decks = 1): number[] {
  const max = maxCards(playerCount, decks);
  const up = Array.from({ length: max }, (_, i) => i + 1);
  const down = Array.from({ length: Math.max(0, max - 1) }, (_, i) => max - 1 - i);
  return up.concat(down);
}

export function makeRounds(players: Player[], decks = 1): Round[] {
  if (players.length < 2) {
    throw new Error("At least 2 players are required.");
  }
  const safeDecks = requiredDecksForPlayers(players.length, decks);
  const seq = roundCards(players.length, safeDecks);

  return seq.map((cards, i) => ({
    number: i + 1,
    cards,
    trump: SUITS[i % 4],
    starterId: players[i % players.length].id,
    bids: Object.fromEntries(players.map((p) => [p.id, 0])),
    results: Object.fromEntries(players.map((p) => [p.id, null])),
    scores: Object.fromEntries(players.map((p) => [p.id, 0])),
    locked: false,
    completed: false,
  }));
}

export function roundScore(bid: number, success: boolean | null): number {
  return success === true ? bid * 10 : 0;
}

export function totals(rounds: Round[], players: Player[]): Record<string, number> {
  return Object.fromEntries(
    players.map((p) => [
      p.id,
      rounds.reduce((sum, r) => sum + (r.scores[p.id] || 0), 0),
    ])
  );
}

export function sumBids(round: Round, players: Player[]): number {
  return players.reduce((n, p) => n + (round.bids[p.id] ?? 0), 0);
}

export function forbiddenBidValue(
  bids: Record<string, number>,
  playerId: string,
  cards: number
): number {
  const others = Object.entries(bids)
    .filter(([id]) => id !== playerId)
    .reduce((n, [, v]) => n + (v ?? 0), 0);
  return cards - others;
}

export function validBids(round: Round, players: Player[]): boolean {
  if (!round || players.length < 2) return false;
  const allInRange = players.every((p) => {
    const b = round.bids[p.id];
    return Number.isInteger(b) && b >= 0 && b <= round.cards;
  });
  return allInRange && sumBids(round, players) !== round.cards;
}

export function validateGameTransition(prev: GameState, next: GameState): { ok: boolean; error?: string } {
  if (next.players.length < 2) {
    return { ok: false, error: "At least 2 players are required." };
  }
  const seen = new Set<string>();
  for (const p of next.players) {
    const clean = sanitizePlayerName(p.name);
    if (!clean) return { ok: false, error: "Player names cannot be empty." };
    const norm = clean.toLowerCase();
    if (seen.has(norm)) return { ok: false, error: "Duplicate player names are not allowed." };
    seen.add(norm);
  }
  if (!Number.isInteger(next.decks) || next.decks < 1) {
    return { ok: false, error: "Invalid deck count." };
  }
  for (let i = 0; i < next.rounds.length; i++) {
    const r = next.rounds[i];
    const prevR = prev.rounds[i];
    for (const p of next.players) {
      const b = r.bids[p.id];
      if (!Number.isInteger(b) || b < 0 || b > r.cards) {
        return { ok: false, error: `Invalid bid in Round ${r.number}.` };
      }
      if (prevR && prevR.locked && r.locked && b !== prevR.bids[p.id]) {
        return { ok: false, error: `Locked bids in Round ${r.number} cannot be altered.` };
      }
      const expectedScore = roundScore(b, r.results[p.id] ?? null);
      if (r.completed && r.scores[p.id] !== expectedScore) {
        return { ok: false, error: `Score mismatch in Round ${r.number}.` };
      }
    }
    if (r.locked && !validBids(r, next.players)) {
      return { ok: false, error: `Forbidden bid total in Round ${r.number}.` };
    }
  }
  return { ok: true };
}
