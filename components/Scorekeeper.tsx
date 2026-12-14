"use client";

import { useEffect, useMemo, useState } from "react";
import {
  GameState,
  Player,
  Round,
  makeRounds,
  maxCards,
  requiredDecksForPlayers,
  roundScore,
  sanitizePlayerName,
  suitColor,
  suitSymbol,
  sumBids,
  totals,
  validBids,
} from "@/lib/game";
import { getBrowserSupabase, isSupabaseConfigured } from "@/lib/supabase";

const STORAGE_KEY = "kachuful_active_game_v1";
const GAME_TTL_MS = 12 * 60 * 60 * 1000;

const DEFAULT_PLAYERS: Player[] = [
  { id: "p1", name: "Amit" },
  { id: "p2", name: "Priya" },
  { id: "p3", name: "Rohan" },
  { id: "p4", name: "Sneha" },
];

type TabView = "scoreboard" | "players" | "rules" | "new-game";

export default function Scorekeeper() {
  const [tab, setTab] = useState<TabView>("scoreboard");
  const [decks, setDecks] = useState<number>(1);
  const [players, setPlayers] = useState<Player[]>(DEFAULT_PLAYERS);
  const [rounds, setRounds] = useState<Round[]>(() =>
    makeRounds(DEFAULT_PLAYERS, 1)
  );
  const [current, setCurrent] = useState<number>(0);

  const [resultsModalOpen, setResultsModalOpen] = useState<boolean>(false);
  const [editingRoundIdx, setEditingRoundIdx] = useState<number | null>(null);
  const [draftResults, setDraftResults] = useState<Record<string, boolean | null>>({});
  const [leaderboardOpen, setLeaderboardOpen] = useState<boolean>(false);
  const [authModalOpen, setAuthModalOpen] = useState<boolean>(false);

  const [supabaseReady] = useState<boolean>(() => isSupabaseConfigured());
  const [hostPhone, setHostPhone] = useState<string | null>(null);
  const [phoneInput, setPhoneInput] = useState<string>("");
  const [otpInput, setOtpInput] = useState<string>("");
  const [otpSent, setOtpSent] = useState<boolean>(false);
  const [authStatus, setAuthStatus] = useState<string>("");
  const [savedPlayers, setSavedPlayers] = useState<Player[]>(DEFAULT_PLAYERS);
  const [newSavedName, setNewSavedName] = useState<string>("");

  const [setupDecks, setSetupDecks] = useState<number>(1);
  const [setupPlayers, setSetupPlayers] = useState<Player[]>(DEFAULT_PLAYERS);
  const [setupAddName, setSetupAddName] = useState<string>("");

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed: GameState = JSON.parse(raw);
      if (Date.now() - parsed.updatedAt > GAME_TTL_MS) {
        sessionStorage.removeItem(STORAGE_KEY);
        return;
      }
      if (parsed.players?.length >= 2 && parsed.rounds?.length >= 1) {
        setDecks(parsed.decks || 1);
        setPlayers(parsed.players);
        setRounds(parsed.rounds);
        setCurrent(Math.min(parsed.current || 0, parsed.rounds.length - 1));
      }
    } catch {
      sessionStorage.removeItem(STORAGE_KEY);
    }
  }, []);

  useEffect(() => {
    try {
      const snapshot: GameState = {
        decks,
        players,
        rounds,
        current,
        updatedAt: Date.now(),
      };
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
    } catch {
      // Ignore storage quota errors
    }
  }, [decks, players, rounds, current]);

  useEffect(() => {
    if (!supabaseReady) return;
    const sb = getBrowserSupabase();
    sb.auth.getUser().then(({ data }) => {
      if (data.user) {
        setHostPhone(data.user.phone || "Verified Host");
        fetchSavedPlayers();
      }
    });
  }, [supabaseReady]);

  async function fetchSavedPlayers() {
    try {
      const res = await fetch("/api/players");
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data.players) && data.players.length > 0) {
        setSavedPlayers(data.players);
      }
    } catch {
      // Keep local fallback
    }
  }

  async function sendOtp() {
    if (!supabaseReady) {
      setAuthStatus("Add NEXT_PUBLIC_SUPABASE_URL and ANON_KEY in .env.local to enable SMS OTP.");
      return;
    }
    const cleanPhone = phoneInput.trim();
    if (!cleanPhone.startsWith("+")) {
      setAuthStatus("Include country code, e.g., +919876543210.");
      return;
    }
    setAuthStatus("Sending OTP...");
    const sb = getBrowserSupabase();
    const { error } = await sb.auth.signInWithOtp({ phone: cleanPhone });
    if (error) {
      setAuthStatus(error.message);
      return;
    }
    setOtpSent(true);
    setAuthStatus("OTP sent to your mobile number.");
  }

  async function verifyOtp() {
    if (!supabaseReady) return;
    setAuthStatus("Verifying code...");
    const sb = getBrowserSupabase();
    const { data, error } = await sb.auth.verifyOtp({
      phone: phoneInput.trim(),
      token: otpInput.trim(),
      type: "sms",
    });
    if (error) {
      setAuthStatus(error.message);
      return;
    }
    setHostPhone(data.user?.phone || phoneInput.trim());
    setAuthStatus("Host signed in.");
    setAuthModalOpen(false);
    setOtpSent(false);
    setOtpInput("");
    fetchSavedPlayers();
  }

  async function signOutHost() {
    if (supabaseReady) {
      const sb = getBrowserSupabase();
      await sb.auth.signOut();
    }
    setHostPhone(null);
  }

  const active = rounds[current];
  const cumulativeTotals = useMemo(() => totals(rounds, players), [rounds, players]);
  const liveBidSum = active ? sumBids(active, players) : 0;
  const isBidTotalForbidden = active ? liveBidSum === active.cards : false;

  async function commitState(nextRounds: Round[], nextCurrent = current) {
    const prevSnapshot: GameState = {
      decks,
      players,
      rounds,
      current,
      updatedAt: Date.now(),
    };
    const nextSnapshot: GameState = {
      decks,
      players,
      rounds: nextRounds,
      current: nextCurrent,
      updatedAt: Date.now(),
    };

    if (supabaseReady && hostPhone) {
      try {
        const res = await fetch("/api/state/validate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prev: prevSnapshot, next: nextSnapshot }),
        });
        if (!res.ok) {
          const err = await res.json();
          alert(err.error || "Action rejected by server validation.");
          return;
        }
      } catch {
        // Allow offline continuation if network drops mid-game
      }
    }

    setRounds(nextRounds);
    setCurrent(nextCurrent);
  }

  function stepBid(playerId: string, delta: number) {
    if (!active || active.locked) return;
    const currentBid = active.bids[playerId] ?? 0;
    const nextBid = Math.max(0, Math.min(active.cards, currentBid + delta));
    if (nextBid === currentBid) return;

    const nextRounds = rounds.map((r, i) =>
      i === current
        ? { ...r, bids: { ...r.bids, [playerId]: nextBid } }
        : r
    );
    setRounds(nextRounds);
  }

  async function lockBidsAndStartPlay() {
    if (!active) return;
    if (!validBids(active, players)) {
      alert(
        `Bids must be between 0 and ${active.cards}, and the total cannot equal ${active.cards}.`
      );
      return;
    }
    const nextRounds = rounds.map((r, i) =>
      i === current ? { ...r, locked: true } : r
    );
    await commitState(nextRounds, current);
  }

  function unlockBidsForEdit() {
    if (!active || active.completed) return;
    if (!confirm("Unlock bids for this round to adjust numbers?")) return;
    const nextRounds = rounds.map((r, i) =>
      i === current ? { ...r, locked: false } : r
    );
    setRounds(nextRounds);
  }

  function openResultsModal(roundIdx: number) {
    const target = rounds[roundIdx];
    if (!target) return;
    if (!target.locked) {
      alert("Lock bids before entering results.");
      return;
    }
    setEditingRoundIdx(roundIdx);
    setDraftResults({ ...target.results });
    setResultsModalOpen(true);
  }

  async function saveRoundResults() {
    if (editingRoundIdx === null) return;
    const allMarked = players.every(
      (p) => draftResults[p.id] === true || draftResults[p.id] === false
    );
    if (!allMarked) {
      alert("Please mark Success (✓) or Fail (✕) for every player before confirming.");
      return;
    }
    if (
      rounds[editingRoundIdx].completed &&
      !confirm("Save changes to this completed round and recalculate totals?")
    ) {
      return;
    }

    const nextRounds = rounds.map((r, i) => {
      if (i !== editingRoundIdx) return r;
      const nextScores = Object.fromEntries(
        players.map((p) => [
          p.id,
          roundScore(r.bids[p.id], draftResults[p.id] ?? null),
        ])
      );
      return {
        ...r,
        results: { ...draftResults },
        scores: nextScores,
        completed: true,
        locked: true,
      };
    });

    const nextCurrent =
      editingRoundIdx === current && current < rounds.length - 1
        ? current + 1
        : current;

    await commitState(nextRounds, nextCurrent);
    setResultsModalOpen(false);
    setEditingRoundIdx(null);
  }

  function handleEndGame() {
    if (!active?.completed) {
      alert("Complete and confirm the active round before ending the game.");
      return;
    }
    setLeaderboardOpen(true);
  }

  function discardAndResetGame() {
    if (
      !confirm(
        "Confirm game closure? All current game scores will be discarded while saved player names remain."
      )
    ) {
      return;
    }
    sessionStorage.removeItem(STORAGE_KEY);
    setLeaderboardOpen(false);
    setTab("new-game");
  }

  async function addSavedPlayer() {
    const clean = sanitizePlayerName(newSavedName);
    if (!clean) return;
    if (savedPlayers.some((p) => p.name.toLowerCase() === clean.toLowerCase())) {
      alert("That player name already exists.");
      return;
    }

    if (supabaseReady && hostPhone) {
      const res = await fetch("/api/players", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: clean }),
      });
      const data = await res.json();
      if (!res.ok) {
        alert(data.error || "Could not save player.");
        return;
      }
      setSavedPlayers((prev) => [...prev, data.player]);
    } else {
      setSavedPlayers((prev) => [
        ...prev,
        { id: `sp_${Date.now()}`, name: clean },
      ]);
    }
    setNewSavedName("");
  }

  async function removeSavedPlayer(id: string) {
    if (supabaseReady && hostPhone) {
      await fetch(`/api/players?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
    }
    setSavedPlayers((prev) => prev.filter((p) => p.id !== id));
  }

  function addPlayerToSetup(name: string) {
    const clean = sanitizePlayerName(name);
    if (!clean) return;
    if (setupPlayers.some((p) => p.name.toLowerCase() === clean.toLowerCase())) {
      alert("Duplicate player names are not allowed in the same game.");
      return;
    }
    const nextList = [
      ...setupPlayers,
      {
        id: `gp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: clean,
      },
    ];
    setSetupPlayers(nextList);
    setSetupDecks(requiredDecksForPlayers(nextList.length, setupDecks));
    setSetupAddName("");
  }

  function startNewGame() {
    if (setupPlayers.length < 2) {
      alert("Select or add at least 2 players to start.");
      return;
    }
    const finalDecks = requiredDecksForPlayers(setupPlayers.length, setupDecks);
    const freshRounds = makeRounds(setupPlayers, finalDecks);
    setDecks(finalDecks);
    setPlayers(setupPlayers);
    setRounds(freshRounds);
    setCurrent(0);
    setTab("scoreboard");
  }

  const lastCompletedIdx = rounds
    .map((r, i) => (r.completed ? i : -1))
    .filter((i) => i >= 0)
    .pop();

  const sortedLeaderboard = useMemo(
    () =>
      players
        .slice()
        .sort(
          (a, b) => (cumulativeTotals[b.id] || 0) - (cumulativeTotals[a.id] || 0)
        ),
    [players, cumulativeTotals]
  );

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="topbar-row">
          <div className="brand-wrap">
            <div className="brand-icon" aria-hidden="true">
              ♠
            </div>
            <div>
              <div className="brand-title">KACHUFUL SCOREKEEPER</div>
              <div className="brand-sub">
                {decks} {decks === 1 ? "Deck" : "Decks"} ({decks * 52} cards) •{" "}
                {players.length} Players • Round {current + 1} of {rounds.length}
              </div>
            </div>
          </div>

          <div className="status-group">
            {active && (
              <div
                className={`tally-pill ${
                  isBidTotalForbidden ? "invalid" : ""
                }`}
              >
                Bids: {liveBidSum} / {active.cards} (Forbidden: {active.cards})
              </div>
            )}
            <button
              className="host-badge"
              onClick={() => setAuthModalOpen(true)}
              title="Host OTP Authentication"
            >
              {hostPhone ? `Host: ${hostPhone}` : "Host Sign-In (OTP)"}
            </button>
          </div>
        </div>

        {tab === "scoreboard" && active && (
          <div className="action-strip">
            {!active.locked ? (
              <button
                className="btn primary"
                disabled={isBidTotalForbidden}
                onClick={lockBidsAndStartPlay}
              >
                Lock Bids &amp; Start Play
              </button>
            ) : (
              <button
                className="btn"
                disabled={active.completed}
                onClick={unlockBidsForEdit}
              >
                Edit Bids
              </button>
            )}

            <button
              className="btn primary"
              disabled={!active.locked}
              onClick={() => openResultsModal(current)}
            >
              Enter Results
            </button>

            <button
              className="btn"
              disabled={lastCompletedIdx === undefined}
              onClick={() =>
                lastCompletedIdx !== undefined &&
                openResultsModal(lastCompletedIdx)
              }
            >
              Edit Previous Round
            </button>

            <button
              className="btn danger"
              disabled={!active.completed}
              onClick={handleEndGame}
            >
              End Game
            </button>
          </div>
        )}
      </header>

      {tab === "scoreboard" && (
        <section className="table-wrap" aria-label="Kachuful Scoreboard">
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>RD / TRUMP</th>
                  {players.map((p) => (
                    <th key={p.id}>{p.name}</th>
                  ))}
                  <th>STARTER</th>
                </tr>
              </thead>
              <tbody>
                {rounds.map((r, i) => {
                  const isCurrent = i === current;
                  const isFuture = i > current;
                  const starterName =
                    players.find((p) => p.id === r.starterId)?.name ?? "—";

                  return (
                    <tr
                      key={r.number}
                      className={
                        isCurrent
                          ? "active"
                          : r.completed
                          ? "completed"
                          : isFuture
                          ? "future"
                          : ""
                      }
                      onClick={() => r.completed && openResultsModal(i)}
                    >
                      <td>
                        <div className="round-cell">
                          <div className="round-top">
                            <span>{r.number}</span>
                            <span
                              className={`mini-card ${suitColor(r.trump)}`}
                              title={`Trump: ${r.trump}`}
                            >
                              {suitSymbol[r.trump]}
                            </span>
                          </div>
                          <span className="cards-sub">
                            {r.cards} {r.cards === 1 ? "card" : "cards"}
                          </span>
                          {isCurrent && (
                            <span className="now-badge">NOW PLAYING</span>
                          )}
                        </div>
                      </td>

                      {players.map((p) => {
                        if (r.completed) {
                          return <td key={p.id}>{r.scores[p.id]}</td>;
                        }

                        if (isCurrent) {
                          const bidVal = r.bids[p.id] ?? 0;
                          if (!r.locked) {
                            return (
                              <td key={p.id}>
                                <div className="inline-stepper">
                                  <button
                                    type="button"
                                    className="step-btn"
                                    aria-label={`Decrease ${p.name} bid`}
                                    disabled={bidVal <= 0}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      stepBid(p.id, -1);
                                    }}
                                  >
                                    −
                                  </button>
                                  <span className="step-val">{bidVal}</span>
                                  <button
                                    type="button"
                                    className="step-btn"
                                    aria-label={`Increase ${p.name} bid`}
                                    disabled={bidVal >= r.cards}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      stepBid(p.id, 1);
                                    }}
                                  >
                                    +
                                  </button>
                                </div>
                              </td>
                            );
                          }
                          return (
                            <td key={p.id}>
                              <span className="locked-bid-pill">
                                Bid: {bidVal}
                              </span>
                            </td>
                          );
                        }

                        return <td key={p.id}>—</td>;
                      })}

                      <td>{starterName}</td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td>CUMULATIVE TOTALS</td>
                  {players.map((p) => (
                    <td key={p.id}>{cumulativeTotals[p.id] || 0}</td>
                  ))}
                  <td>—</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>
      )}

      {tab === "players" && (
        <section className="modal" style={{ margin: "0 auto" }}>
          <h2>Saved Players</h2>
          <p className="sub">
            Saved player names persist for future games. Completed game scores
            are never stored.
          </p>
          <div style={{ display: "flex", gap: 8 }}>
            <input
              className="input"
              placeholder="Add player name (max 24 chars)"
              value={newSavedName}
              maxLength={24}
              onChange={(e) => setNewSavedName(e.target.value)}
            />
            <button className="btn primary" onClick={addSavedPlayer}>
              Save
            </button>
          </div>
          <div style={{ marginTop: 12 }}>
            {savedPlayers.map((p) => (
              <div className="player-line" key={p.id}>
                <strong>{p.name}</strong>
                <button
                  className="btn"
                  onClick={() => removeSavedPlayer(p.id)}
                >
                  Remove
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {tab === "rules" && (
        <section className="modal" style={{ margin: "0 auto" }}>
          <h2>Kachuful Rules &amp; Deck Math</h2>
          <div className="notice">
            <strong>Players &amp; Decks:</strong> Minimum 2 players, no upper
            cap. Defaults to 1 standard 52-card deck, with an optional 2nd deck
            (104 cards) for larger groups.
          </div>
          <p className="sub">
            • <strong>Max Cards per Player (M):</strong>{" "}
            <code>floor((52 × Decks) ÷ Players)</code>
            <br />• <strong>Round Sequence:</strong>{" "}
            <code>1, 2, …, M, M−1, …, 1</code> (Total rounds ={" "}
            <code>2M − 1</code>)
            <br />• <strong>Trump Rotation:</strong> Spade (♠) → Diamond (♦) →
            Heart (♥) → Club (♣), repeating continuously.
            <br />• <strong>Bidding Rule:</strong> Each bid is{" "}
            <code>0..cards</code>. Total bids in a round cannot equal cards
            dealt per player.
            <br />• <strong>Scoring:</strong> Exact bid match earns{" "}
            <code>10 × bid</code> points (successful 0 earns 0). Any miss earns{" "}
            <code>0</code>.
          </p>
        </section>
      )}

      {tab === "new-game" && (
        <section className="modal" style={{ margin: "0 auto" }}>
          <h2>Start New Kachuful Game</h2>
          <p className="sub">
            Minimum 2 players (no max limit). Add a 2nd deck when playing with
            larger groups.
          </p>

          <label className="field-label">Number of Card Decks</label>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button
              type="button"
              className={`btn ${setupDecks === 1 ? "primary" : ""}`}
              disabled={setupPlayers.length > 52}
              onClick={() => setSetupDecks(1)}
            >
              1 Deck (52 Cards — Default)
            </button>
            <button
              type="button"
              className={`btn ${setupDecks === 2 ? "primary" : ""}`}
              onClick={() => setSetupDecks(2)}
            >
              2 Decks (104 Cards)
            </button>
          </div>

          <label className="field-label">Quick-Add Saved Players</label>
          <div className="chip-grid">
            {savedPlayers.map((sp) => {
              const selected = setupPlayers.some(
                (p) => p.name.toLowerCase() === sp.name.toLowerCase()
              );
              return (
                <button
                  key={sp.id}
                  type="button"
                  className={`chip ${selected ? "selected" : ""}`}
                  onClick={() =>
                    selected
                      ? setSetupPlayers((prev) =>
                          prev.filter(
                            (p) =>
                              p.name.toLowerCase() !== sp.name.toLowerCase()
                          )
                        )
                      : addPlayerToSetup(sp.name)
                  }
                >
                  {selected ? `✓ ${sp.name}` : `+ ${sp.name}`}
                </button>
              );
            })}
          </div>

          <label className="field-label">Add Another Player</label>
          <div style={{ display: "flex", gap: 8 }}>
            <input
              className="input"
              placeholder="Enter player name"
              value={setupAddName}
              maxLength={24}
              onChange={(e) => setSetupAddName(e.target.value)}
            />
            <button
              type="button"
              className="btn"
              onClick={() => addPlayerToSetup(setupAddName)}
            >
              Add
            </button>
          </div>

          <label className="field-label">
            Seating / Starting Order ({setupPlayers.length} Players)
          </label>
          {setupPlayers.map((p, idx) => (
            <div className="player-line" key={p.id}>
              <span>
                <strong>
                  {idx + 1}. {p.name}
                </strong>
              </span>
              <button
                type="button"
                className="btn"
                onClick={() =>
                  setSetupPlayers((prev) => prev.filter((x) => x.id !== p.id))
                }
              >
                Remove
              </button>
            </div>
          ))}

          {setupPlayers.length >= 2 && (
            <div className="notice">
              <strong>Game Preview:</strong> {setupPlayers.length} players •{" "}
              {requiredDecksForPlayers(setupPlayers.length, setupDecks)}{" "}
              {requiredDecksForPlayers(setupPlayers.length, setupDecks) === 1
                ? "deck"
                : "decks"}{" "}
              • Peak{" "}
              <strong>
                {maxCards(
                  setupPlayers.length,
                  requiredDecksForPlayers(setupPlayers.length, setupDecks)
                )}{" "}
                cards/player
              </strong>{" "}
              •{" "}
              <strong>
                {2 *
                  maxCards(
                    setupPlayers.length,
                    requiredDecksForPlayers(setupPlayers.length, setupDecks)
                  ) -
                  1}{" "}
                total rounds
              </strong>
            </div>
          )}

          <button
            type="button"
            className="btn primary"
            style={{ width: "100%", marginTop: 8 }}
            disabled={setupPlayers.length < 2}
            onClick={startNewGame}
          >
            Start Game
          </button>
        </section>
      )}

      {resultsModalOpen && editingRoundIdx !== null && (
        <div className="modal-backdrop">
          <section className="modal">
            <h2>
              Round {rounds[editingRoundIdx].number} Results (
              {suitSymbol[rounds[editingRoundIdx].trump]}{" "}
              {rounds[editingRoundIdx].trump})
            </h2>
            <p className="sub">
              Bids are locked. Mark whether each player made their exact bid.
            </p>
            {players.map((p) => {
              const bid = rounds[editingRoundIdx].bids[p.id];
              return (
                <div className="player-line" key={p.id}>
                  <div>
                    <strong>{p.name}</strong>
                    <div style={{ fontSize: 12, color: "#555" }}>
                      Locked Bid: {bid} (Success = +{bid * 10} pts)
                    </div>
                  </div>
                  <div className="result-group">
                    <button
                      type="button"
                      className={`result-btn ${
                        draftResults[p.id] === true ? "selected" : ""
                      }`}
                      onClick={() =>
                        setDraftResults((d) => ({ ...d, [p.id]: true }))
                      }
                    >
                      ✓ Success
                    </button>
                    <button
                      type="button"
                      className={`result-btn fail ${
                        draftResults[p.id] === false ? "selected" : ""
                      }`}
                      onClick={() =>
                        setDraftResults((d) => ({ ...d, [p.id]: false }))
                      }
                    >
                      ✕ Fail
                    </button>
                  </div>
                </div>
              );
            })}
            <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
              <button
                type="button"
                className="btn primary"
                style={{ flex: 1 }}
                onClick={saveRoundResults}
              >
                Confirm Results
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setResultsModalOpen(false);
                  setEditingRoundIdx(null);
                }}
              >
                Cancel
              </button>
            </div>
          </section>
        </div>
      )}

      {leaderboardOpen && (
        <div className="modal-backdrop">
          <section className="modal">
            <h2>Final Kachuful Standings</h2>
            <p className="sub">
              Closing this game discards current-game scores permanently while
              keeping saved player names.
            </p>
            {sortedLeaderboard.map((p, idx) => (
              <div
                className="player-line"
                key={p.id}
                style={
                  idx === 0
                    ? {
                        background: "#f9e6a6",
                        padding: "10px 12px",
                        borderRadius: 10,
                      }
                    : undefined
                }
              >
                <strong>
                  {idx === 0 ? "🏆 " : `${idx + 1}. `}
                  {p.name}
                </strong>
                <strong>{cumulativeTotals[p.id] || 0} pts</strong>
              </div>
            ))}
            <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
              <button
                type="button"
                className="btn primary"
                style={{ flex: 1 }}
                onClick={discardAndResetGame}
              >
                Confirm Closure &amp; Discard Scores
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => setLeaderboardOpen(false)}
              >
                Back
              </button>
            </div>
          </section>
        </div>
      )}

      {authModalOpen && (
        <div className="modal-backdrop">
          <section className="modal">
            <h2>Host Mobile OTP Sign-In</h2>
            <p className="sub">
              Only the host signs in to manage saved player names and secure
              game actions.
            </p>
            {hostPhone ? (
              <>
                <div className="notice">Signed in as {hostPhone}</div>
                <button className="btn" onClick={signOutHost}>
                  Sign Out
                </button>
              </>
            ) : (
              <>
                <label className="field-label">Mobile Number (with country code)</label>
                <input
                  className="input"
                  placeholder="+919876543210"
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(e.target.value)}
                />
                {otpSent && (
                  <>
                    <label className="field-label">6-Digit OTP</label>
                    <input
                      className="input"
                      placeholder="123456"
                      value={otpInput}
                      onChange={(e) => setOtpInput(e.target.value)}
                    />
                  </>
                )}
                {authStatus && <div className="notice">{authStatus}</div>}
                <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
                  {!otpSent ? (
                    <button className="btn primary" onClick={sendOtp}>
                      Send OTP
                    </button>
                  ) : (
                    <button className="btn primary" onClick={verifyOtp}>
                      Verify &amp; Sign In
                    </button>
                  )}
                  <button
                    className="btn"
                    onClick={() => setAuthModalOpen(false)}
                  >
                    Close
                  </button>
                </div>
              </>
            )}
          </section>
        </div>
      )}

      <nav className="bottom-nav" aria-label="Primary Navigation">
        <button
          type="button"
          className={`nav-item ${tab === "scoreboard" ? "active" : ""}`}
          onClick={() => setTab("scoreboard")}
        >
          <span>☰</span>
          <span>Scoreboard</span>
        </button>
        <button
          type="button"
          className={`nav-item ${tab === "players" ? "active" : ""}`}
          onClick={() => setTab("players")}
        >
          <span>👥</span>
          <span>Players</span>
        </button>
        <button
          type="button"
          className={`nav-item ${tab === "rules" ? "active" : ""}`}
          onClick={() => setTab("rules")}
        >
          <span>📖</span>
          <span>Rules &amp; Math</span>
        </button>
        <button
          type="button"
          className={`nav-item ${tab === "new-game" ? "active" : ""}`}
          onClick={() => setTab("new-game")}
        >
          <span>＋</span>
          <span>New Game</span>
        </button>
      </nav>
    </main>
  );
}
