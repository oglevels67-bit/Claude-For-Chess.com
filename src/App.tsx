/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  RotateCw,
  RotateCcw,
  BookOpen,
  Sparkles,
  Check,
  X,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Bot,
  ShieldCheck,
  Zap,
  Copy,
} from 'lucide-react';
import '../extension/engine/opening-book-data.js';
import '../extension/engine/claude-engine.js';
import '../extension/engine/claude-core.js';
import './types/claude.d.ts';
import { ChessPieceSvg } from './components/ChessPieces';
import type {
  FormattedCandidate,
  ReviewRecord,
  ThreatReport,
} from './types/claude.d.ts';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

interface PresetPosition {
  id: string;
  label: string;
  fen: string;
  ucis?: string[];
  tag?: string;
}

const PRESETS: PresetPosition[] = [
  { id: 'start', label: 'Starting Position', fen: START_FEN, ucis: [] },
  {
    id: 'alien',
    label: 'Caro-Kann: Alien Gambit',
    fen: 'rnbqkb1r/pppp1pp1/2p2n1p/4p1N1/3PP3/8/PPP2PPP/RNBQKB1R w KQkq - 0 6',
    ucis: ['e2e4', 'c7c6', 'd2d4', 'd7d5', 'b1c3', 'd5e4', 'c3e4', 'g8f6', 'e4g5', 'h7h6'],
  },
  {
    id: 'fried-liver',
    label: 'Fried Liver Attack',
    fen: 'r1bqkb1r/ppp2ppp/2p5/3np1N1/2B5/8/PPPP1PPP/RNBQK2R w KQkq - 0 6',
    ucis: ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'g8f6', 'f3g5', 'd7d5', 'e4d5', 'f6d5'],
  },
  {
    id: 'najdorf',
    label: 'Sicilian Najdorf',
    fen: 'rnbqkb1r/1p2pppp/p2p1n2/8/3NP3/2N5/PPP2PPP/R1BQKB1R w KQkq - 0 6',
    ucis: ['e2e4', 'c7c5', 'g1f3', 'd7d6', 'd2d4', 'c5d4', 'f3d4', 'g8f6', 'b1c3', 'a7a6'],
  },
  {
    id: 'mate2',
    label: 'Mate-in-2 Tactical',
    fen: 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/5Q2/PPPP1PPP/RNB1K1NR w KQkq - 4 4',
    ucis: [],
  },
];

type TabName = 'Analyze' | 'Threats' | 'Review' | 'Settings';
type BoardTheme = 'chesscom' | 'lichess';

interface AnimBannerState {
  cls: 'great' | 'brilliant';
  fromSq: string;
  toSq: string;
  collapsed: boolean;
}

function sqToCoords(sq: string, flipped: boolean) {
  const file = sq.toLowerCase().charCodeAt(0) - 97;
  const rank = parseInt(sq[1], 10) - 1;
  const col = flipped ? 7 - file : file;
  const row = flipped ? rank : 7 - rank;
  return {
    col,
    row,
    leftPct: col * 12.5,
    topPct: row * 12.5,
    cx: (col + 0.5) * 100,
    cy: (row + 0.5) * 100,
    cornerX: (col + 0.82) * 100,
    cornerY: (row + 0.18) * 100,
  };
}

const PREMOVE_CAT_SHORT: Record<string, string> = {
  FORCED_MATE: 'MATE',
  RECAPTURE: 'RECAP',
  CAPTURE: 'CAP',
  DEVELOPMENT: 'DEV',
  STRATEGIC: 'STRAT',
  OPENING_BOOK: 'BOOK',
};

interface StockfishEvalPayload {
  d0: Record<string, unknown>;
  secondWhiteCp: number | null;
  backendLabel: string;
}

async function fetchWithTimeout(url: string, timeoutMs = 4500): Promise<Response> {
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: ctrl.signal });
  } finally {
    window.clearTimeout(timer);
  }
}

async function fetchLichessCloudEval(fen: string, apiToWhiteScore?: (d: Record<string, unknown>) => number): Promise<StockfishEvalPayload | null> {
  try {
    const resp = await fetchWithTimeout(`https://lichess.org/api/cloud-eval?fen=${encodeURIComponent(fen)}&multiPv=3`, 4000);
    if (!resp.ok) return null;
    const d = await resp.json();
    if (!d || !Array.isArray(d.pvs) || !d.pvs[0]) return null;
    const toApi = (pv: { moves?: string; mate?: number; cp?: number }) => {
      const movesArr = String(pv.moves || '').split(/\s+/).filter(Boolean);
      return {
        move: (movesArr[0] || '').toLowerCase(),
        mate: pv.mate != null ? Number(pv.mate) : undefined,
        centipawns: pv.cp != null ? Number(pv.cp) : undefined,
        pv: movesArr,
        source: 'Lichess Cloud',
      };
    };
    const primary = toApi(d.pvs[0]);
    const secondWhiteCp = d.pvs[1] && apiToWhiteScore ? apiToWhiteScore(toApi(d.pvs[1])) : null;
    return { d0: primary, secondWhiteCp, backendLabel: 'Lichess Cloud' };
  } catch {
    return null;
  }
}

async function fetchStockfishOnlineEval(fen: string): Promise<StockfishEvalPayload | null> {
  try {
    const resp = await fetchWithTimeout(`https://stockfish.online/api/s/v2.php?fen=${encodeURIComponent(fen)}&depth=13`, 5000);
    if (!resp.ok) return null;
    const d = await resp.json();
    if (!d || d.success === false) return null;
    const bestUci = String(d.bestmove ? String(d.bestmove).split(' ')[1] || '' : d.move || '').toLowerCase();
    if (!bestUci) return null;
    const primary: Record<string, unknown> = {
      move: bestUci,
      mate: d.mate != null ? Number(d.mate) : undefined,
      centipawns: typeof d.evaluation === 'number' ? Math.round(d.evaluation * 100) : undefined,
      pv: typeof d.continuation === 'string' ? d.continuation.split(/\s+/).filter(Boolean) : [bestUci],
      source: 'Stockfish.online',
    };
    return { d0: primary, secondWhiteCp: null, backendLabel: 'Stockfish.online' };
  } catch {
    return null;
  }
}

export default function App() {
  const C1 = window.Claude1;
  const Core = window.ClaudeCore;

  // Board & game state
  const [boardTheme, setBoardTheme] = useState<BoardTheme>('chesscom');
  const [flipped, setFlipped] = useState(false);
  const [startFen, setStartFen] = useState(START_FEN);
  const [fen, setFen] = useState(START_FEN);
  const [moveHistory, setMoveHistory] = useState<string[]>([]);
  const [sanHistory, setSanHistory] = useState<string[]>([]);
  const [selectedSq, setSelectedSq] = useState<string | null>(null);
  const [lastMove, setLastMove] = useState<{ from: string; to: string } | null>(null);
  const [fenInput, setFenInput] = useState(START_FEN);
  const [opponentAutoReply, setOpponentAutoReply] = useState(true);
  const [showInstallModal, setShowInstallModal] = useState(false);

  // HUD / Engine configuration state (mirrors extension defaults)
  const [activeTab, setActiveTab] = useState<TabName>('Analyze');
  const [aiEnabled, setAiEnabled] = useState(true);
  const [selectedSide, setSelectedSide] = useState<'white' | 'black'>('white');
  const [engineMode, setEngineMode] = useState('Blitz');
  const [style, setStyle] = useState('Normal');
  const [openingPlan, setOpeningPlan] = useState<string>(() =>
    window.ClaudeCore?.generateOpeningPlan ? window.ClaudeCore.generateOpeningPlan('white', 'Normal') : 'alien'
  );
  const [eloSkill, setEloSkill] = useState('Full');
  const [autoAnalyze, setAutoAnalyze] = useState(true);
  const [highlightsEnabled, setHighlightsEnabled] = useState(true);
  const [arrowEnabled, setArrowEnabled] = useState(true);
  const [multiArrowEnabled, setMultiArrowEnabled] = useState(false);
  const [bestMoveOnly, setBestMoveOnly] = useState(false);
  const [ponderEnabled, setPonderEnabled] = useState(false);
  const [premoveEnabled, setPremoveEnabled] = useState(false);
  const [fairPlay, setFairPlay] = useState('Off');
  const [allowGambitsAnyStyle, setAllowGambitsAnyStyle] = useState(true);
  const [reviewSource, setReviewSource] = useState('Auto');
  const [liveReviewEnabled, setLiveReviewEnabled] = useState(true);
  const [autoplayEnabled, setAutoplayEnabled] = useState(false);

  // Analysis / Ponder / Review / Log states
  const [candidates, setCandidates] = useState<FormattedCandidate[]>([]);
  const [committedFen, setCommittedFen] = useState<string>('');
  const [previewIndex, setPreviewIndex] = useState(0);
  const [searching, setSearching] = useState(false);
  const [analysisInfo, setAnalysisInfo] = useState<{
    depth?: number;
    nodes?: number;
    nps?: number;
    book?: boolean;
    opening?: string;
    isGambit?: boolean;
    openingPlan?: string;
    openingTag?: { text: string; uci: string; warm: boolean; isGambit?: boolean } | null;
    fairPlayHumanized?: boolean;
  }>({});
  const [premove, setPremove] = useState<{
    uci: string;
    fromSq: string;
    toSq: string;
    confidence: number;
    category?: string;
    reason?: string;
    manual?: boolean;
    originFen?: string;
  } | null>(null);
  const [liveRec, setLiveRec] = useState<ReviewRecord | null>(null);
  const [liveReviewStatus, setLiveReviewStatus] = useState<string | null>(null);
  const [stockfishBar, setStockfishBar] = useState<{
    fen: string;
    whiteCp: number | null;
    sourceLabel: string;
    pending: boolean;
    unavailable: boolean;
  }>({ fen: '', whiteCp: null, sourceLabel: 'STOCKFISH', pending: false, unavailable: false });
  const [animBanner, setAnimBanner] = useState<AnimBannerState | null>(null);
  const [statusText, setStatusText] = useState('Ready — make a move or press Analyze.');
  const [statusColor, setStatusColor] = useState('#A8A199');
  const [gameLog, setGameLog] = useState<string[]>(['[BOOT] Claude 7 Speed & Strength engine ready.']);

  // Post-Game Review state
  const [reviewing, setReviewing] = useState(false);
  const [reviewPlies, setReviewPlies] = useState<(ReviewRecord | null)[]>([]);
  const [reviewFens, setReviewFens] = useState<string[]>([]);
  const [reviewMoves, setReviewMoves] = useState<string[]>([]);
  const [reviewSans, setReviewSans] = useState<string[]>([]);
  const [reviewViewPly, setReviewViewPly] = useState(0);
  const [reviewProgress, setReviewProgress] = useState('Play moves or load a game, then press REVIEW GAME.');

  const searchTokenRef = useRef(0);
  const bannerTimerRef = useRef<number | null>(null);
  const reviewCancelRef = useRef(false);
  const evalCacheRef = useRef<Map<string, { primary: Record<string, unknown>; secondWhiteCp: number | null }>>(new Map());
  const stockfishCacheRef = useRef<Map<string, StockfishEvalPayload>>(new Map());
  const inFlightStockfishRef = useRef<Map<string, Promise<StockfishEvalPayload | null>>>(new Map());
  const liveReviewQueueRef = useRef<Array<{ fenBefore: string; fenAfter: string; uci: string; san: string; plyNum: number }>>([]);
  const liveReviewActiveRef = useRef(0);
  const liveReviewQueuedKeysRef = useRef<Set<string>>(new Set());
  const stockfishBarSerialRef = useRef(0);
  const premoveRef = useRef<{
    uci: string;
    fromSq: string;
    toSq: string;
    confidence: number;
    category?: string;
    reason?: string;
    manual?: boolean;
    originFen?: string;
  } | null>(null);
  const executedPremoveKeyRef = useRef<string>('');
  const liveRecsRef = useRef<(ReviewRecord | null)[]>([]);
  const fenRef = useRef(fen);
  fenRef.current = fen;
  const moveHistoryRef = useRef(moveHistory);
  moveHistoryRef.current = moveHistory;
  const openingPlanRef = useRef(openingPlan);
  openingPlanRef.current = openingPlan;

  const appendLog = useCallback((tag: string, msg: string) => {
    const d = new Date();
    const ts = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
    setGameLog((prev) => [...prev.slice(-299), `[${ts}] [${tag}] ${msg}`]);
  }, []);

  const setFooter = useCallback((text: string, color = '#A8A199') => {
    setStatusText(text);
    setStatusColor(color);
  }, []);

  const displayFen = useMemo(() => {
    if (activeTab === 'Review' && reviewFens.length > 0) {
      const idx = Math.max(0, Math.min(reviewViewPly, reviewFens.length - 1));
      return reviewFens[idx];
    }
    return fen;
  }, [activeTab, fen, reviewFens, reviewViewPly]);

  const boardState = useMemo(() => {
    if (!Core) return null;
    return Core.fenToBoardState(displayFen);
  }, [Core, displayFen]);

  const legalMovesForSelected = useMemo(() => {
    if (!C1 || !selectedSq || activeTab === 'Review') return new Set<string>();
    const legal = C1.legalMoves(fen) || [];
    const targets = new Set<string>();
    for (const uci of legal) {
      if (uci.slice(0, 2) === selectedSq) targets.add(uci.slice(2, 4));
    }
    return targets;
  }, [C1, fen, selectedSq, activeTab]);

  const openingInfo = useMemo(() => {
    if (!Core || !boardState) {
      return {
        name: 'Waiting for board',
        isGambit: false,
        openingTag: null as { text: string; uci: string; warm: boolean; isGambit?: boolean } | null,
      };
    }
    const seq = activeTab === 'Review' ? reviewMoves.slice(0, reviewViewPly) : moveHistory;
    if (Core.detectOpeningInfo) {
      return Core.detectOpeningInfo(
        boardState.board,
        selectedSide,
        displayFen,
        seq,
        activeTab === 'Review' ? null : candidates[0] || null,
        activeTab === 'Review' ? null : analysisInfo
      );
    }
    const name = Core.detectOpening(boardState.board, selectedSide, displayFen, seq);
    return { name, isGambit: /gambit|fried liver/i.test(name), openingTag: null };
  }, [Core, boardState, selectedSide, displayFen, activeTab, reviewMoves, reviewViewPly, moveHistory, candidates, analysisInfo]);

  const threats: ThreatReport = useMemo(() => {
    if (!Core || !boardState) {
      return { inCheck: false, attacked: [], hanging: [], targets: [], bestCapture: null, bestCaptureDisplay: null };
    }
    return Core.scanThreats(boardState.board, selectedSide, boardState);
  }, [Core, boardState, selectedSide]);

  const triggerPillAnimation = useCallback((cls: 'great' | 'brilliant', fromSq: string, toSq: string) => {
    if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
    setAnimBanner({ cls, fromSq, toSq, collapsed: false });
    bannerTimerRef.current = window.setTimeout(() => {
      setAnimBanner((cur) => (cur ? { ...cur, collapsed: true } : null));
    }, 450);
  }, []);

  // Strictly Stockfish / Lichess Cloud ONLY — bounded LRU cache + promise deduplication
  const fetchStockfishOnly = useCallback(
    async (targetFen: string, sourcePref = reviewSource): Promise<StockfishEvalPayload | null> => {
      if (!Core || !targetFen) return null;
      const pref = sourcePref === 'Lichess' ? 'Lichess' : sourcePref === 'Stockfish' ? 'Stockfish' : 'Auto';
      const cacheKey = `${targetFen}|${pref}`;
      const hit = stockfishCacheRef.current.get(cacheKey);
      if (hit) {
        stockfishCacheRef.current.delete(cacheKey);
        stockfishCacheRef.current.set(cacheKey, hit);
        return hit;
      }

      const pending = inFlightStockfishRef.current.get(cacheKey);
      if (pending) return pending;

      const apiToWhite = (d: Record<string, unknown>) => Core.ReviewHelpers.apiDataToWhiteScore(d);
      const reqPromise = (async () => {
        try {
          let res: StockfishEvalPayload | null = null;
          if (pref === 'Lichess') {
            res = await fetchLichessCloudEval(targetFen, apiToWhite);
          } else if (pref === 'Stockfish') {
            res = await fetchStockfishOnlineEval(targetFen);
          } else {
            res = (await fetchLichessCloudEval(targetFen, apiToWhite)) || (await fetchStockfishOnlineEval(targetFen));
          }
          if (res) {
            if (stockfishCacheRef.current.size >= 800) {
              const oldest = stockfishCacheRef.current.keys().next().value;
              if (oldest) stockfishCacheRef.current.delete(oldest);
            }
            stockfishCacheRef.current.set(cacheKey, res);
          }
          return res;
        } finally {
          inFlightStockfishRef.current.delete(cacheKey);
        }
      })();

      inFlightStockfishRef.current.set(cacheKey, reqPromise);
      return reqPromise;
    },
    [Core, reviewSource]
  );

  const syncLiveStockfishBar = useCallback(
    async (targetFen: string) => {
      if (!Core || !targetFen || !aiEnabled) return;
      const serial = ++stockfishBarSerialRef.current;
      setStockfishBar({ fen: targetFen, whiteCp: null, sourceLabel: 'STOCKFISH', pending: true, unavailable: false });
      const res = await fetchStockfishOnly(targetFen);
      if (serial !== stockfishBarSerialRef.current || fenRef.current !== targetFen) return;
      if (res && res.d0) {
        const whiteCp = Core.ReviewHelpers.apiDataToWhiteScore(res.d0);
        setStockfishBar({ fen: targetFen, whiteCp, sourceLabel: res.backendLabel, pending: false, unavailable: false });
      } else {
        setStockfishBar({ fen: targetFen, whiteCp: null, sourceLabel: 'STOCKFISH', pending: false, unavailable: true });
      }
    },
    [Core, aiEnabled, fetchStockfishOnly]
  );

  const processSingleLiveReview = useCallback(
    async (item: { fenBefore: string; fenAfter: string; uci: string; san: string; plyNum: number }) => {
      const { fenBefore, fenAfter, uci, san, plyNum } = item;
      if (!Core || !C1 || !liveReviewEnabled) return;
      const legalBefore = (C1.legalMoves(fenBefore) || []).length;
      const legalAfter = (C1.legalMoves(fenAfter) || []).length;
      setLiveReviewStatus(`Stockfish evaluating ${san}...`);

      const [ev0, ev1] = await Promise.all([
        legalBefore > 1 ? fetchStockfishOnly(fenBefore) : Promise.resolve(null),
        legalBefore > 1 && legalAfter > 0 ? fetchStockfishOnly(fenAfter) : Promise.resolve(null),
      ]);

      if ((legalBefore > 1 && !ev0) || (legalBefore > 1 && legalAfter > 0 && !ev1)) {
        setLiveReviewStatus(`Live Review: Stockfish unavailable for ${san}`);
        appendLog('LIVE REVIEW', `Skipped ${san} — Stockfish/Lichess unavailable (no local fallback).`);
        return;
      }

      const rec = Core.ReviewHelpers.classifyPlyWithEvalData({
        ply: plyNum,
        uci,
        fenBefore,
        fenAfter,
        legalBefore,
        legalAfter,
        prevRec: plyNum >= 2 ? liveRecsRef.current[plyNum - 2] : null,
        san,
        d0: ev0 ? ev0.d0 : null,
        d1: ev1 ? ev1.d0 : null,
        secondWhiteCp: ev0 ? ev0.secondWhiteCp : null,
        backendLabel: (ev0 && ev0.backendLabel) || 'Stockfish API',
      });
      if (rec) {
        liveRecsRef.current[plyNum - 1] = rec;
        setLiveRec(rec);
        setLiveReviewStatus(null);
        appendLog('LIVE REVIEW', `${san} -> ${rec.cls.toUpperCase()} (${Core.ReviewHelpers.formatWhiteEval(rec.evalAfter)}) [${rec.source}]`);
        if (rec.cls === 'great' || rec.cls === 'brilliant') {
          triggerPillAnimation(rec.cls, uci.slice(0, 2), uci.slice(2, 4));
        }
      }
    },
    [Core, C1, liveReviewEnabled, fetchStockfishOnly, appendLog, triggerPillAnimation]
  );

  const pumpLiveReviewQueue = useCallback(() => {
    while (liveReviewActiveRef.current < 2 && liveReviewQueueRef.current.length > 0) {
      const nextItem = liveReviewQueueRef.current.pop();
      if (!nextItem) break;
      const key = `${nextItem.plyNum}|${nextItem.uci}|${nextItem.fenAfter}`;
      liveReviewActiveRef.current++;
      void processSingleLiveReview(nextItem).finally(() => {
        liveReviewActiveRef.current--;
        liveReviewQueuedKeysRef.current.delete(key);
        pumpLiveReviewQueue();
      });
    }
  }, [processSingleLiveReview]);

  const runLiveReviewForMove = useCallback(
    (fenBefore: string, fenAfter: string, uci: string, san: string, plyNum: number) => {
      if (!Core || !C1 || !liveReviewEnabled) return;
      const key = `${plyNum}|${uci}|${fenAfter}`;
      if (liveReviewQueuedKeysRef.current.has(key)) return;
      liveReviewQueuedKeysRef.current.add(key);
      if (liveReviewQueueRef.current.length >= 6) {
        const dropped = liveReviewQueueRef.current.shift();
        if (dropped) liveReviewQueuedKeysRef.current.delete(`${dropped.plyNum}|${dropped.uci}|${dropped.fenAfter}`);
      }
      liveReviewQueueRef.current.push({ fenBefore, fenAfter, uci, san, plyNum });
      pumpLiveReviewQueue();
    },
    [Core, C1, liveReviewEnabled, pumpLiveReviewQueue]
  );

  const runAnalysis = useCallback(
    (targetFen = fen, side = selectedSide, planOverride?: string) => {
      if (!Core || !aiEnabled) return;
      const token = ++searchTokenRef.current;
      setSearching(true);
      setFooter(`Calculating ${engineMode} (${style})...`, '#7AA2F7');

      window.setTimeout(() => {
        if (token !== searchTokenRef.current || fenRef.current !== targetFen) {
          if (token === searchTokenRef.current) setSearching(false);
          return;
        }
        try {
          const res = Core.analyzePosition({
            fen: targetFen,
            side,
            mode: engineMode,
            style,
            openingPlan: planOverride || openingPlanRef.current,
            eloSkill,
            fairPlay,
            allowGambitsAnyStyle,
            bestMoveOnly,
            requireMultiPV: multiArrowEnabled,
            skipDiagnostics: true,
            ply: moveHistoryRef.current.length,
            ucis: moveHistoryRef.current,
            timeLimitOverride: engineMode === 'Deep' ? 2.2 : engineMode === 'Blitz' ? 0.95 : 0.35,
            useBook: true,
            alienGambits: true,
          });
          if (token !== searchTokenRef.current || fenRef.current !== targetFen) {
            if (token === searchTokenRef.current) setSearching(false);
            return;
          }
          setSearching(false);

          if (res.error) {
            setFooter(res.error, '#E85A5A');
            return;
          }
          setCommittedFen(targetFen);
          setCandidates(res.candidates || []);
          setPreviewIndex(0);
          setAnalysisInfo(res.info || {});
          const top = res.candidates[0];
          if (top) {
            const depthTxt = res.info.book ? 'Book' : `Depth ${res.info.depth || 0}`;
            const npsTxt = res.info.nps ? ` • ${Math.round(res.info.nps / 1000)}k NPS` : '';
            setFooter(`FINALIZED: ${top.san} (${top.display}) • ${depthTxt}${npsTxt}`, '#4AC688');
            appendLog('FINALIZED', `${top.san} [${top.uci}] ${Core.formatScoreCompact(top.score, side)} (${depthTxt})`);
          } else {
            setFooter('No legal moves in position.', '#F0B84C');
          }
        } catch (err) {
          if (token === searchTokenRef.current) {
            setSearching(false);
            setFooter(`Analysis error: ${err instanceof Error ? err.message : String(err)}`, '#E85A5A');
          }
        }
      }, 15);
    },
    [Core, aiEnabled, fen, selectedSide, engineMode, style, eloSkill, fairPlay, allowGambitsAnyStyle, bestMoveOnly, multiArrowEnabled, appendLog, setFooter]
  );

  // Trigger Turn-Sync & Opponent-turn Ponder / Auto-Reply / Premove Verification & Execution
  const applyBoardMove = useCallback(
    (uci: string, isAutoOpponent = false, sourceFenOverride?: string, plyOverride?: number) => {
      if (!C1 || !Core) return;
      const curFen = sourceFenOverride || fenRef.current;
      const curTurn = (curFen.split(' ')[1] || 'w') === 'b' ? 'black' : 'white';
      const queuedBeforeMove = curTurn !== selectedSide ? premoveRef.current : null;

      const nextFen = C1.applyMove(curFen, uci);
      if (!nextFen) return;
      const san = C1.moveToSan(curFen, uci) || uci;
      const nextPly = plyOverride != null ? plyOverride : moveHistoryRef.current.length + 1;

      searchTokenRef.current++;
      setSearching(false);
      setSelectedSq(null);
      setAnimBanner(null);
      setFen(nextFen);
      fenRef.current = nextFen;
      setFenInput(nextFen);
      const nextHistory = [...moveHistoryRef.current, uci];
      moveHistoryRef.current = nextHistory;
      setMoveHistory(nextHistory);
      setSanHistory((s) => [...s, san]);
      setLastMove({ from: uci.slice(0, 2), to: uci.slice(2, 4) });
      setCommittedFen('');
      setCandidates([]);
      premoveRef.current = null;
      setPremove(null);

      void runLiveReviewForMove(curFen, nextFen, uci, san, nextPly);
      void syncLiveStockfishBar(nextFen);

      // Opponent turn -> ponder / premove verification (without overwriting manual premove) & optional opponentAutoReply
      const nextTurn = (nextFen.split(' ')[1] || 'w') === 'b' ? 'black' : 'white';
      if (nextTurn !== selectedSide) {
        if ((ponderEnabled || premoveEnabled) && aiEnabled) {
          window.setTimeout(() => {
            if (fenRef.current !== nextFen) return;
            if (premoveRef.current?.manual) return;
            const pRes = Core.computePonderPremove(nextFen, selectedSide, { style, openingPlan: openingPlanRef.current });
            if (fenRef.current === nextFen && !premoveRef.current?.manual && pRes && pRes.premove && premoveEnabled) {
              const pmObj = { ...pRes.premove, originFen: nextFen, manual: false };
              premoveRef.current = pmObj;
              setPremove(pmObj);
              appendLog(
                'PONDER',
                `Premove queued: ${pmObj.uci} [${pmObj.category || 'VERIFIED'}] (${pmObj.confidence}%)${pmObj.reason ? ' — ' + pmObj.reason : ''}`
              );
            }
          }, 20);
        }
        if (opponentAutoReply && !isAutoOpponent) {
          const legalOpp = C1.legalMoves(nextFen) || [];
          if (legalOpp.length > 0) {
            window.setTimeout(() => {
              if (fenRef.current !== nextFen) return;
              const replyRes = Core.analyzePosition({
                fen: nextFen,
                side: nextTurn,
                mode: 'Instant',
                style: 'Normal',
                timeLimitOverride: 0.25,
                bestMoveOnly: true,
                skipDiagnostics: true,
                ply: nextPly,
                ucis: moveHistoryRef.current,
              });
              const replyBest = replyRes.candidates[0];
              if (replyBest && fenRef.current === nextFen) {
                const afterReplyFen = C1.applyMove(nextFen, replyBest.uci);
                if (afterReplyFen) {
                  const replySan = C1.moveToSan(nextFen, replyBest.uci) || replyBest.uci;
                  const armedPremove = premoveRef.current;
                  premoveRef.current = null;
                  setPremove(null);

                  setFen(afterReplyFen);
                  fenRef.current = afterReplyFen;
                  setFenInput(afterReplyFen);
                  const afterHistory = [...moveHistoryRef.current, replyBest.uci];
                  moveHistoryRef.current = afterHistory;
                  setMoveHistory(afterHistory);
                  setSanHistory((s) => [...s, replySan]);
                  setLastMove({ from: replyBest.uci.slice(0, 2), to: replyBest.uci.slice(2, 4) });
                  setCommittedFen('');
                  setCandidates([]);
                  void runLiveReviewForMove(nextFen, afterReplyFen, replyBest.uci, replySan, nextPly + 1);
                  void syncLiveStockfishBar(afterReplyFen);

                  const pmKey = `${afterReplyFen}|${armedPremove?.uci || ''}`;
                  const canCheckPm = armedPremove && (armedPremove.manual || premoveEnabled) && (!armedPremove.originFen || armedPremove.originFen !== afterReplyFen) && executedPremoveKeyRef.current !== pmKey;
                  const canAutoExecPm = !!(armedPremove && (armedPremove.manual || premoveEnabled));
                  if (canCheckPm && armedPremove) {
                    const legalReply = C1.legalMoves(afterReplyFen) || [];
                    const afterState = Core.fenToBoardState(afterReplyFen);
                    const normPmUci = afterState && Core.normalizeCastlingUci
                      ? Core.normalizeCastlingUci(afterState.board, selectedSide, armedPremove.uci)
                      : armedPremove.uci;
                    const execPmUci = legalReply.includes(normPmUci) ? normPmUci : (legalReply.includes(armedPremove.uci) ? armedPremove.uci : null);
                    if (execPmUci) {
                      const reval = armedPremove.manual
                        ? { status: 'safe', level: 'success', message: `Premove ${execPmUci} EXECUTED.` }
                        : Core.revalidatePremove(afterReplyFen, execPmUci, selectedSide, { fast: true });
                      appendLog('PREMOVE', reval.message);
                      setFooter(reval.message, reval.status === 'safe' ? '#4AC688' : reval.status === 'caution' ? '#F0B84C' : '#E85A5A');
                      if (canAutoExecPm && (reval.status === 'safe' || (armedPremove.manual && reval.status !== 'cancel'))) {
                        executedPremoveKeyRef.current = pmKey;
                        window.setTimeout(() => {
                          if (fenRef.current === afterReplyFen) {
                            applyBoardMove(execPmUci, true, afterReplyFen, nextPly + 1);
                          }
                        }, 45);
                        return;
                      }
                    } else {
                      const msg = `Premove ${armedPremove.uci} CANCELLED — illegal after ${replySan}.`;
                      appendLog('PREMOVE', msg);
                      setFooter(msg, '#F0B84C');
                    }
                  }

                  if (autoAnalyze && aiEnabled) {
                    window.setTimeout(() => runAnalysis(afterReplyFen, selectedSide), 25);
                  }
                }
              }
            }, 220);
          }
        }
      } else {
        const pmKey = `${nextFen}|${queuedBeforeMove?.uci || ''}`;
        const canCheckQueued = queuedBeforeMove && (queuedBeforeMove.manual || premoveEnabled) && (!queuedBeforeMove.originFen || queuedBeforeMove.originFen !== nextFen) && executedPremoveKeyRef.current !== pmKey;
        const canAutoExecQueued = !!(queuedBeforeMove && (queuedBeforeMove.manual || premoveEnabled));
        if (canCheckQueued && queuedBeforeMove) {
          const legalReply = C1.legalMoves(nextFen) || [];
          const nextState = Core.fenToBoardState(nextFen);
          const normPmUci = nextState && Core.normalizeCastlingUci
            ? Core.normalizeCastlingUci(nextState.board, selectedSide, queuedBeforeMove.uci)
            : queuedBeforeMove.uci;
          const execPmUci = legalReply.includes(normPmUci) ? normPmUci : (legalReply.includes(queuedBeforeMove.uci) ? queuedBeforeMove.uci : null);
          if (execPmUci) {
            const reval = queuedBeforeMove.manual
              ? { status: 'safe', level: 'success', message: `Premove ${execPmUci} EXECUTED.` }
              : Core.revalidatePremove(nextFen, execPmUci, selectedSide, { fast: true });
            appendLog('PREMOVE', reval.message);
            setFooter(reval.message, reval.status === 'safe' ? '#4AC688' : reval.status === 'caution' ? '#F0B84C' : '#E85A5A');
            if (canAutoExecQueued && (reval.status === 'safe' || (queuedBeforeMove.manual && reval.status !== 'cancel'))) {
              executedPremoveKeyRef.current = pmKey;
              window.setTimeout(() => {
                if (fenRef.current === nextFen) {
                  applyBoardMove(execPmUci, true, nextFen, nextPly);
                }
              }, 45);
              return;
            }
          } else {
            const msg = `Premove ${queuedBeforeMove.uci} CANCELLED — illegal after ${san}.`;
            appendLog('PREMOVE', msg);
            setFooter(msg, '#F0B84C');
          }
        }
        if (autoAnalyze && aiEnabled) {
          window.setTimeout(() => runAnalysis(nextFen, selectedSide), 25);
        }
      }
    },
    [C1, Core, moveHistory.length, selectedSide, ponderEnabled, aiEnabled, style, premoveEnabled, opponentAutoReply, autoAnalyze, runAnalysis, runLiveReviewForMove, syncLiveStockfishBar, appendLog, setFooter]
  );

  // Autoplay when enabled and on selectedSide's turn for a committed decision
  useEffect(() => {
    if (!autoplayEnabled || !aiEnabled || activeTab === 'Review' || searching || candidates.length === 0) return;
    if (committedFen !== fen) return;
    const turn = (fen.split(' ')[1] || 'w') === 'b' ? 'black' : 'white';
    if (turn !== selectedSide) return;
    const chosen = candidates[0];
    if (!chosen) return;
    const timer = window.setTimeout(() => {
      if (fenRef.current === fen) applyBoardMove(chosen.uci);
    }, 650);
    return () => window.clearTimeout(timer);
  }, [autoplayEnabled, aiEnabled, activeTab, searching, candidates, committedFen, fen, selectedSide, applyBoardMove]);

  // Initial position auto-analyze + Stockfish Live Eval Bar sync on mount
  useEffect(() => {
    if (aiEnabled && autoAnalyze && candidates.length === 0) {
      runAnalysis(START_FEN, 'white');
    }
    if (aiEnabled) {
      void syncLiveStockfishBar(START_FEN);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSquareClick = (sq: string) => {
    if (activeTab === 'Review' || !C1 || !boardState) return;
    const legal = C1.legalMoves(fen) || [];

    // Normal legal move on active turn
    if (selectedSq && legalMovesForSelected.has(sq)) {
      let chosenUci = legal.find((u) => u.slice(0, 4) === selectedSq + sq);
      const queenPromo = legal.find((u) => u === selectedSq + sq + 'q');
      if (queenPromo) chosenUci = queenPromo;
      if (chosenUci) {
        applyBoardMove(chosenUci);
        return;
      }
    }

    // Queue or replace a manual premove anytime while waiting for opponent (both colors & orientations)
    if (boardState.turn !== selectedSide) {
      if (selectedSq && selectedSq !== sq) {
        const sFile = selectedSq.charCodeAt(0) - 96;
        const sRank = parseInt(selectedSq[1], 10);
        const sPiece = boardState.board[sRank]?.[sFile];
        if (sPiece && sPiece.color === selectedSide) {
          const isPromoRank = sPiece.kind === 'pawn' && ((selectedSide === 'white' && sq[1] === '8') || (selectedSide === 'black' && sq[1] === '1'));
          const rawPmUci = `${selectedSq}${sq}${isPromoRank ? 'q' : ''}`;
          const pmUci = Core?.normalizeCastlingUci
            ? Core.normalizeCastlingUci(boardState.board, selectedSide, rawPmUci)
            : rawPmUci;
          const pmObj = {
            uci: pmUci,
            fromSq: pmUci.slice(0, 2),
            toSq: pmUci.slice(2, 4),
            confidence: 100,
            manual: true,
            originFen: fen,
          };
          premoveRef.current = pmObj;
          setPremove(pmObj);
          setSelectedSq(null);
          appendLog('PREMOVE', `Queued premove ${pmUci} — waiting for opponent.`);
          setFooter(`Premove ${pmUci} queued — will execute on opponent move.`, '#EC4038');
          return;
        }
      }
      const file = sq.charCodeAt(0) - 96;
      const rank = parseInt(sq[1], 10);
      const piece = boardState.board[rank]?.[file];
      if (piece && piece.color === selectedSide) {
        if (selectedSq === sq && premoveRef.current) {
          premoveRef.current = null;
          setPremove(null);
          setSelectedSq(null);
          setFooter('Premove cleared.', '#A8A199');
          return;
        }
        setSelectedSq(sq === selectedSq ? null : sq);
        return;
      }
      if (premoveRef.current && !selectedSq) {
        premoveRef.current = null;
        setPremove(null);
        setFooter('Premove cancelled.', '#A8A199');
        return;
      }
    }

    const file = sq.charCodeAt(0) - 96;
    const rank = parseInt(sq[1], 10);
    const piece = boardState.board[rank]?.[file];
    if (piece && piece.color === boardState.turn) {
      setSelectedSq(sq === selectedSq ? null : sq);
    } else {
      setSelectedSq(null);
    }
  };

  const loadPreset = (preset: PresetPosition) => {
    searchTokenRef.current++;
    setSearching(false);
    setCommittedFen('');
    setCandidates([]);
    setStartFen(preset.ucis && preset.ucis.length > 0 ? START_FEN : preset.fen);
    setFen(preset.fen);
    fenRef.current = preset.fen;
    setFenInput(preset.fen);
    const nextUcis = preset.ucis ? [...preset.ucis] : [];
    moveHistoryRef.current = nextUcis;
    setMoveHistory(nextUcis);
    liveRecsRef.current = [];
    if (C1 && Core && preset.ucis && preset.ucis.length > 0) {
      const built = Core.ReviewHelpers.buildPositions(START_FEN, preset.ucis);
      setSanHistory(built ? built.sans : []);
    } else {
      setSanHistory([]);
    }
    setSelectedSq(null);
    setLastMove(null);
    setAnimBanner(null);
    setLiveRec(null);
    setLiveReviewStatus(null);
    premoveRef.current = null;
    setPremove(null);
    const turn = (preset.fen.split(' ')[1] || 'w') === 'b' ? 'black' : 'white';
    const nextPlan = Core?.generateOpeningPlan ? Core.generateOpeningPlan(turn, style) : 'alien';
    setOpeningPlan(nextPlan);
    openingPlanRef.current = nextPlan;
    setSelectedSide(turn);
    setFlipped(turn === 'black');
    liveReviewQueueRef.current = [];
    liveReviewQueuedKeysRef.current.clear();
    if (aiEnabled && autoAnalyze) {
      window.setTimeout(() => runAnalysis(preset.fen, turn, nextPlan), 25);
    }
    if (aiEnabled) {
      void syncLiveStockfishBar(preset.fen);
    }
    setFooter(`Loaded ${preset.label}.`, '#7AA2F7');
  };

  const handleReviewGame = async () => {
    if (!Core || !C1) return;
    if (reviewing) {
      reviewCancelRef.current = true;
      setReviewing(false);
      setReviewProgress('Review stopped.');
      return;
    }
    const ucisToReview = moveHistory.length > 0 ? moveHistory : ['e2e4', 'c7c6', 'd2d4', 'd7d5', 'b1c3', 'd5e4', 'c3e4', 'g8f6', 'e4g5', 'h7h6', 'g5f7'];
    const baseFen = moveHistory.length > 0 ? startFen : START_FEN;
    const built = Core.ReviewHelpers.buildPositions(baseFen, ucisToReview, moveHistory.length > 0 ? sanHistory : undefined);
    if (!built) return;

    reviewCancelRef.current = false;
    const total = ucisToReview.length;
    setReviewing(true);
    setReviewMoves(ucisToReview);
    setReviewSans(built.sans);
    setReviewFens(built.fens);
    const plies: (ReviewRecord | null)[] = new Array(total).fill(null);

    // Pre-seed with any records already graded by live review
    for (let i = 0; i < total; i++) {
      if (liveRecsRef.current[i] && liveRecsRef.current[i]?.uci === ucisToReview[i]) {
        plies[i] = liveRecsRef.current[i];
      }
    }

    setReviewPlies([...plies]);
    setReviewViewPly(total);
    setActiveTab('Review');

    if (reviewSource !== 'Local') {
      const srcLabel = Core.ReviewHelpers.sourceDisplayLabel(reviewSource);
      setReviewProgress(`Reviewing ${total} plies with ${srcLabel}...`);
      let lastBackend = srcLabel;
      let missingCloud = 0;
      for (let ply = 1; ply <= total; ply++) {
        if (reviewCancelRef.current) return;
        if (!plies[ply - 1]) {
          const legalBefore = built.legalCounts[ply - 1] || 0;
          const legalAfter = built.legalCounts[ply] || 0;
          const ev0 = legalBefore > 1 ? await fetchStockfishOnly(built.fens[ply - 1], reviewSource) : null;
          const ev1 = legalBefore > 1 && legalAfter > 0 ? await fetchStockfishOnly(built.fens[ply], reviewSource) : null;
          if (reviewCancelRef.current) return;
          if ((legalBefore > 1 && !ev0) || (legalBefore > 1 && legalAfter > 0 && !ev1)) {
            missingCloud++;
          } else {
            const rec = Core.ReviewHelpers.classifyPlyWithEvalData({
              ply,
              uci: ucisToReview[ply - 1],
              fenBefore: built.fens[ply - 1],
              fenAfter: built.fens[ply],
              legalBefore,
              legalAfter,
              prevRec: ply >= 2 ? plies[ply - 2] : null,
              san: built.sans[ply - 1],
              d0: ev0 ? ev0.d0 : null,
              d1: ev1 ? ev1.d0 : null,
              secondWhiteCp: ev0 ? ev0.secondWhiteCp : null,
              backendLabel: (ev0 && ev0.backendLabel) || srcLabel,
            });
            if (rec) {
              plies[ply - 1] = rec;
              lastBackend = rec.source || lastBackend;
            }
          }
        }
        setReviewPlies([...plies]);
        setReviewProgress(`Evaluated ${ply} / ${total} (${lastBackend})...`);
      }
      setReviewing(false);
      setReviewProgress(
        missingCloud > 0
          ? `Review complete (${total - missingCloud}/${total} Stockfish verified; ${missingCloud} unavailable)`
          : `Review complete (${total} plies • ${lastBackend})`
      );
      appendLog('REVIEW', `Reviewed ${total} plies via ${lastBackend}.`);
      return;
    }

    setReviewProgress(`Reviewing ${total} plies with LOCAL C7 (FEN-cached)...`);

    const evalPosCached = (fenIdx: number) => {
      const targetFen = built.fens[fenIdx];
      if (!targetFen) return null;
      const hit = evalCacheRef.current.get(targetFen);
      if (hit) return hit;
      const fresh = Core.ReviewHelpers.localEvalPosition(targetFen, null, { fast: true });
      if (fresh) evalCacheRef.current.set(targetFen, fresh);
      return fresh;
    };

    let idx = 1;
    const stepNext = () => {
      if (reviewCancelRef.current) return;
      if (idx > total) {
        setReviewing(false);
        setReviewProgress(`Review complete (${total} plies • Claude 7.0 Local)`);
        appendLog('REVIEW', `Reviewed ${total} plies with FEN deduplication.`);
        return;
      }
      const ply = idx;
      if (!plies[ply - 1]) {
        const legalBefore = built.legalCounts[ply - 1] || 0;
        const legalAfter = built.legalCounts[ply] || 0;
        const ev0 = legalBefore > 1 ? evalPosCached(ply - 1) : null;
        const ev1 = (legalBefore > 1 && legalAfter > 0) ? evalPosCached(ply) : null;
        const rec = Core.ReviewHelpers.classifyPlyWithEvalData({
          ply,
          uci: ucisToReview[ply - 1],
          fenBefore: built.fens[ply - 1],
          fenAfter: built.fens[ply],
          legalBefore,
          legalAfter,
          prevRec: ply >= 2 ? plies[ply - 2] : null,
          san: built.sans[ply - 1],
          d0: ev0 ? ev0.primary : null,
          d1: ev1 ? ev1.primary : null,
          secondWhiteCp: ev0 ? ev0.secondWhiteCp : null,
          backendLabel: 'Claude 7.0 Local',
        });
        plies[ply - 1] = rec;
      }
      setReviewPlies([...plies]);
      setReviewProgress(`Evaluated ${ply} / ${total}...`);
      idx++;
      window.setTimeout(stepNext, 0);
    };
    window.setTimeout(stepNext, 10);
  };

  // Cycle helpers for HUD controls
  const cycleFrom = <T,>(arr: T[], cur: T): T => arr[(arr.indexOf(cur) + 1) % arr.length];

  const reviewSummary = useMemo(() => {
    if (!Core) return { whiteAcc: null, blackAcc: null, countsAll: {} as Record<string, number> };
    return Core.ReviewHelpers.summarise(reviewPlies, selectedSide === 'black' ? -1 : 1);
  }, [Core, reviewPlies, selectedSide]);

  const isCommittedMatch = committedFen === fen && candidates.length > 0;
  const activeCand = isCommittedMatch ? (candidates[previewIndex] || candidates[0]) : undefined;
  const whiteScore = activeCand ? activeCand.score : 0;
  const activeReviewRec = activeTab === 'Review' && reviewViewPly >= 1 ? reviewPlies[reviewViewPly - 1] : null;
  const activeReviewMoveUci = activeTab === 'Review' && reviewViewPly >= 1 ? reviewMoves[reviewViewPly - 1] : null;

  const hasStockfishBar = stockfishBar.fen === fen && typeof stockfishBar.whiteCp === 'number' && !stockfishBar.unavailable;
  const barWhiteScore =
    activeTab === 'Review' && activeReviewRec
      ? activeReviewRec.evalAfter
      : hasStockfishBar
      ? (stockfishBar.whiteCp as number)
      : whiteScore;
  const barSourceBadge =
    activeTab === 'Review' && activeReviewRec
      ? (/lichess/i.test(activeReviewRec.source) ? 'LI' : 'SF')
      : stockfishBar.fen === fen && stockfishBar.pending
      ? '..'
      : hasStockfishBar
      ? (/lichess/i.test(stockfishBar.sourceLabel) ? 'LI' : 'SF')
      : stockfishBar.fen === fen && stockfishBar.unavailable
      ? '--'
      : 'SF';
  const clampedScore = Math.max(-1100, Math.min(1100, barWhiteScore));
  const evalRatio = Math.max(0.05, Math.min(0.95, 0.5 + clampedScore / 2200));
  const formatVerticalBarScore = (cp: number): string => {
    if (Math.abs(cp) >= 90000) {
      const m = Math.max(1, Math.ceil((100000 - Math.abs(cp)) / 2));
      return `${cp >= 0 ? '' : '-'}M${m}`;
    }
    const pawns = cp / 100;
    if (Math.abs(pawns) < 0.05) return '0.0';
    return `${pawns >= 0 ? '+' : ''}${pawns.toFixed(1)}`;
  };
  const verticalBarLabel =
    activeTab !== 'Review' && stockfishBar.fen === fen && stockfishBar.unavailable && !isCommittedMatch
      ? '--'
      : formatVerticalBarScore(barWhiteScore);

  // Arrow vectors to render over the 800x800 SVG coordinate space (only committed decisions render)
  const overlayArrows = useMemo(() => {
    const arrows: { x1: number; y1: number; x2: number; y2: number; color: string; opacity: number; dashed?: boolean; badge?: string; toSq: string }[] = [];
    if (!aiEnabled) return arrows;

    if (activeTab === 'Review') {
      if (activeReviewMoveUci && activeReviewMoveUci.length >= 4 && activeReviewRec?.cls !== 'brilliant') {
        const f = sqToCoords(activeReviewMoveUci.slice(0, 2), flipped);
        const t = sqToCoords(activeReviewMoveUci.slice(2, 4), flipped);
        const clsStyle = activeReviewRec && Core ? Core.CLS_STYLES[activeReviewRec.cls] : null;
        const c = (activeReviewRec?.cls === 'mistake' || activeReviewRec?.cls === 'blunder' || activeReviewRec?.cls === 'miss')
          ? (clsStyle?.color || '#F0B84C')
          : '#66A8E0';
        arrows.push({ x1: f.cx, y1: f.cy, x2: t.cx, y2: t.cy, color: c, opacity: 0.78, toSq: activeReviewMoveUci.slice(2, 4) });
      }
      return arrows;
    }

    if (arrowEnabled && isCommittedMatch) {
      const arrowColors = ['#4AC688', '#7AA2F7', '#F0B84C'];
      if (multiArrowEnabled && !bestMoveOnly) {
        const limit = Math.min(3, candidates.length);
        for (let i = limit - 1; i >= 0; i--) {
          const c = candidates[i];
          if (!c?.fromSq || !c?.toSq) continue;
          const f = sqToCoords(c.fromSq, flipped);
          const t = sqToCoords(c.toSq, flipped);
          arrows.push({
            x1: f.cx,
            y1: f.cy,
            x2: t.cx,
            y2: t.cy,
            color: arrowColors[i],
            opacity: i === 0 ? 0.9 : 0.72,
            badge: String(i + 1),
            toSq: c.toSq,
          });
        }
      } else if (activeCand?.fromSq && activeCand?.toSq) {
        const f = sqToCoords(activeCand.fromSq, flipped);
        const t = sqToCoords(activeCand.toSq, flipped);
        arrows.push({ x1: f.cx, y1: f.cy, x2: t.cx, y2: t.cy, color: '#4AC688', opacity: 0.9, toSq: activeCand.toSq });
      }
    }

    // Synchronized Premove Arrow while waiting for opponent
    if (premove && boardState && boardState.turn !== selectedSide && (!premove.originFen || premove.originFen === fen)) {
      const f = sqToCoords(premove.fromSq, flipped);
      const t = sqToCoords(premove.toSq, flipped);
      arrows.push({ x1: f.cx, y1: f.cy, x2: t.cx, y2: t.cy, color: '#EC4038', opacity: 0.92, dashed: true, toSq: premove.toSq });
    }

    return arrows;
  }, [aiEnabled, activeTab, activeReviewMoveUci, activeReviewRec, Core, flipped, arrowEnabled, isCommittedMatch, multiArrowEnabled, bestMoveOnly, candidates, activeCand, premove, boardState, selectedSide, fen]);

  const lightTile = boardTheme === 'chesscom' ? '#EBECD0' : '#F0D9B5';
  const darkTile = boardTheme === 'chesscom' ? '#739552' : '#B58863';

  return (
    <div className="min-h-screen bg-[#0E1016] text-[#F6F3EE] flex flex-col">
      {/* Top Portal Header */}
      <header className="sticky top-0 z-30 border-b border-[#7AA2F7]/25 bg-gradient-to-r from-[#242A44] via-[#181A24] to-[#12141C] backdrop-blur-md">
        <div className="max-w-[1380px] mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <img
              src="/assets/aistudio/icon128_e383315d.png"
              alt="Claude 5"
              className="w-10 h-10 rounded-xl border border-white/15 shadow-lg"
            />
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight leading-none">
                  Claude <span className="text-[#D97757]">7</span>
                </h1>
                <span className="px-2 py-0.5 rounded-md bg-[#26304C] border border-[#7AA2F7]/40 text-[10px] font-extrabold tracking-wider text-[#7AA2F7]">
                  SPEED &amp; STRENGTH
                </span>
                <span className="hidden md:inline-flex px-2 py-0.5 rounded-md bg-[#1C4838] border border-[#4AC688]/40 text-[10px] font-extrabold tracking-wider text-[#4AC688]">
                  STOCKFISH LIVE EVAL
                </span>
              </div>
              <p className="text-xs text-[#A8A199] mt-0.5">
                Native Chess.com &amp; Lichess Extension • +200–300 Elo Tiers • Smart Premoves • Stockfish Live Review
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setShowInstallModal(true)}
              className="px-3.5 py-2 rounded-xl bg-[#26232C] hover:bg-[#34303C] border border-white/15 text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
            >
              <BookOpen className="w-3.5 h-3.5 text-[#7AA2F7]" />
              Chrome Install Guide
            </button>
            <a
              href="/claude5-extension.zip"
              download="claude5-extension.zip"
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#D97757] to-[#7AA2F7] hover:brightness-110 border border-white/20 text-xs font-extrabold tracking-wide text-white shadow-lg flex items-center gap-2 transition"
            >
              <Download className="w-4 h-4" />
              Download claude5-extension.zip
            </a>
          </div>
        </div>
      </header>

      {/* Main Split Workspace: Interactive Chess.com / Lichess Simulator + Authentic Cockpit HUD */}
      <main className="flex-1 max-w-[1380px] w-full mx-auto px-4 sm:px-6 py-5 grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_520px] gap-6 items-start">
        {/* Left/Center: Interactive Chess Board Sandbox */}
        <section className="flex flex-col gap-3.5">
          {/* Board Toolbar */}
          <div className="bg-[#1D1B22] border border-[#717CA4]/25 rounded-2xl p-3 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-xl bg-[#12141C] p-1 border border-white/10">
                <button
                  type="button"
                  onClick={() => setBoardTheme('chesscom')}
                  className={`px-3 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                    boardTheme === 'chesscom' ? 'bg-[#4AC688] text-[#0E1016]' : 'text-[#A8A199] hover:text-white'
                  }`}
                >
                  Chess.com
                </button>
                <button
                  type="button"
                  onClick={() => setBoardTheme('lichess')}
                  className={`px-3 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                    boardTheme === 'lichess' ? 'bg-[#D97757] text-white' : 'text-[#A8A199] hover:text-white'
                  }`}
                >
                  Lichess
                </button>
              </div>

              <button
                type="button"
                onClick={() => setFlipped((f) => !f)}
                className="px-3 py-1.5 rounded-xl bg-[#26232C] hover:bg-[#34303C] border border-white/10 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCw className="w-3.5 h-3.5 text-[#7AA2F7]" />
                Flip
              </button>

              <button
                type="button"
                onClick={() => loadPreset(PRESETS[0])}
                className="px-3 py-1.5 rounded-xl bg-[#26232C] hover:bg-[#34303C] border border-white/10 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5 text-[#D97757]" />
                Reset
              </button>

              <button
                type="button"
                onClick={() => setOpponentAutoReply((v) => !v)}
                className={`px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer transition ${
                  opponentAutoReply
                    ? 'bg-[#1C4838] border-[#4AC688]/40 text-[#4AC688]'
                    : 'bg-[#26232C] border-white/10 text-[#A8A199]'
                }`}
              >
                <Bot className="w-3.5 h-3.5" />
                Auto-Reply: {opponentAutoReply ? 'ON' : 'OFF'}
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => triggerPillAnimation('brilliant', 'g5', 'f7')}
                className="px-2.5 py-1.5 rounded-xl bg-[#1CC8B4]/15 hover:bg-[#1CC8B4]/25 border border-[#1CC8B4]/40 text-[11px] font-extrabold text-[#1CC8B4] flex items-center gap-1 cursor-pointer"
                title="Preview animated Brilliant (!!) collapse-to-badge morph"
              >
                <Sparkles className="w-3 h-3" />
                Demo !! Anim
              </button>
            </div>
          </div>

          {/* Preset Quick Pills */}
          <div className="flex flex-wrap gap-1.5">
            {PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => loadPreset(p)}
                className="px-3 py-1 rounded-xl bg-[#1D1B22] hover:bg-[#26232C] border border-[#717CA4]/25 text-xs font-bold text-[#F6F3EE] transition cursor-pointer"
              >
                {p.label}
              </button>
            ))}
          </div>

          {/* Chessboard + External Vertical Lichess-Style Stockfish Evaluation Bar */}
          <div className="flex items-stretch justify-center gap-2.5 w-full max-w-[614px] mx-auto">
            {/* External Vertical Stockfish Evaluation Bar */}
            <div
              className="relative w-[26px] shrink-0 rounded-lg overflow-hidden bg-[#1B1D24] border border-white/15 shadow-xl select-none"
              title={`Stockfish Eval: ${verticalBarLabel} (${barSourceBadge})`}
            >
              <div
                className="absolute inset-x-0 bg-[#F0EFEA] transition-all duration-300"
                style={{
                  height: `${(evalRatio * 100).toFixed(1)}%`,
                  top: flipped ? 0 : undefined,
                  bottom: flipped ? undefined : 0,
                }}
              />
              <div className="absolute inset-x-0 top-1/2 h-px bg-[#7AA2F7]/55 -translate-y-1/2 z-10" />
              <div
                className="absolute inset-x-0 text-center text-[9px] font-black tabular-nums leading-none z-20"
                style={{
                  top: (!flipped && barWhiteScore >= 0) || (flipped && barWhiteScore < 0) ? undefined : 6,
                  bottom: (!flipped && barWhiteScore >= 0) || (flipped && barWhiteScore < 0) ? 6 : undefined,
                  color: barWhiteScore >= 0 ? '#141720' : '#F0EFEA',
                }}
              >
                {verticalBarLabel}
              </div>
              <div
                className="absolute inset-x-0 text-center text-[7px] font-extrabold tracking-wider opacity-70 z-20"
                style={{
                  top: (!flipped && barWhiteScore >= 0) || (flipped && barWhiteScore < 0) ? 6 : undefined,
                  bottom: (!flipped && barWhiteScore >= 0) || (flipped && barWhiteScore < 0) ? undefined : 6,
                  color: barWhiteScore >= 0 ? '#A8A199' : '#2E3240',
                }}
              >
                {barSourceBadge}
              </div>
            </div>

            <div className="relative flex-1 max-w-[580px] aspect-square rounded-2xl overflow-hidden shadow-2xl border border-[#7AA2F7]/30 select-none">
              {/* 8x8 Grid */}
              <div className="grid grid-cols-8 grid-rows-8 w-full h-full">
              {Array.from({ length: 64 }).map((_, idx) => {
                const row = Math.floor(idx / 8);
                const col = idx % 8;
                const fileIdx = flipped ? 7 - col : col; // 0..7
                const rankIdx = flipped ? row : 7 - row; // 0..7
                const sqName = String.fromCharCode(97 + fileIdx) + String(rankIdx + 1);
                const isLight = (fileIdx + rankIdx) % 2 === 1;
                const piece = boardState?.board?.[rankIdx + 1]?.[fileIdx + 1] || null;
                const isSelected = selectedSq === sqName;
                const isLegalDest = legalMovesForSelected.has(sqName);
                const isLast = lastMove && (lastMove.from === sqName || lastMove.to === sqName);

                const showSourceTint =
                  aiEnabled && highlightsEnabled && activeTab !== 'Review' && activeCand?.fromSq === sqName;
                const showDestTint =
                  aiEnabled && highlightsEnabled && activeTab !== 'Review' && activeCand?.toSq === sqName;
                const liveMatch = activeTab !== 'Review' && liveRec && liveRec.uci.slice(2, 4) === sqName;
                const revFrom = activeTab === 'Review' && activeReviewMoveUci?.slice(0, 2) === sqName;
                const revTo = activeTab === 'Review' && activeReviewMoveUci?.slice(2, 4) === sqName;
                const revCls = activeReviewRec && Core ? Core.CLS_STYLES[activeReviewRec.cls] : null;
                const liveCls = liveRec && Core ? Core.CLS_STYLES[liveRec.cls] : null;

                return (
                  <button
                    key={sqName}
                    type="button"
                    onClick={() => handleSquareClick(sqName)}
                    style={{ backgroundColor: isLight ? lightTile : darkTile }}
                    className="relative flex items-center justify-center focus:outline-none cursor-pointer"
                  >
                    {/* Coordinates */}
                    {col === 0 && (
                      <span
                        className="absolute top-0.5 left-1 text-[10px] font-extrabold leading-none pointer-events-none"
                        style={{ color: isLight ? darkTile : lightTile }}
                      >
                        {rankIdx + 1}
                      </span>
                    )}
                    {row === 7 && (
                      <span
                        className="absolute bottom-0.5 right-1 text-[10px] font-extrabold leading-none pointer-events-none"
                        style={{ color: isLight ? darkTile : lightTile }}
                      >
                        {String.fromCharCode(97 + fileIdx)}
                      </span>
                    )}

                    {/* Tints */}
                    {(isLast || revFrom) && (
                      <div className="absolute inset-0 bg-[#F6E878]/45 pointer-events-none" />
                    )}
                    {isSelected && <div className="absolute inset-0 bg-[#7AA2F7]/55 pointer-events-none" />}
                    {showSourceTint && <div className="absolute inset-0 bg-[#7AA2F7]/30 pointer-events-none" />}
                    {showDestTint && <div className="absolute inset-0 bg-[#4AC688]/36 pointer-events-none" />}
                    {liveMatch && liveCls && (
                      <div
                        className="absolute inset-0 pointer-events-none"
                        style={{ backgroundColor: liveCls.tint, opacity: 0.32 }}
                      />
                    )}
                    {revTo && activeReviewRec?.cls !== 'great' && activeReviewRec?.cls !== 'brilliant' && (
                      <div
                        className="absolute inset-0 pointer-events-none"
                        style={{ backgroundColor: revCls?.tint || '#F6E878', opacity: 0.45 }}
                      />
                    )}

                    {/* Piece */}
                    {piece && <ChessPieceSvg color={piece.color} kind={piece.kind} />}

                    {/* Legal move indicator */}
                    {isLegalDest && !piece && (
                      <div className="w-[28%] h-[28%] rounded-full bg-black/25 pointer-events-none" />
                    )}
                    {isLegalDest && piece && (
                      <div className="absolute inset-[6%] rounded-full border-4 border-black/25 pointer-events-none" />
                    )}

                    {/* Review/Live corner classification badge */}
                    {revTo && revCls && activeReviewRec?.cls !== 'great' && activeReviewRec?.cls !== 'brilliant' && (
                      <span
                        className="absolute -top-1 -right-1 w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-black text-white shadow border border-white/85 z-20"
                        style={{ backgroundColor: revCls.color }}
                      >
                        {revCls.sym}
                      </span>
                    )}
                    {liveMatch && liveCls && (!animBanner || animBanner.toSq !== sqName) && (
                      <span
                        className="absolute top-0.5 right-0.5 w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-black text-white shadow border border-white/85 z-20"
                        style={{ backgroundColor: liveCls.color }}
                      >
                        {liveCls.sym}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* SVG Arrow Layer */}
            <svg
              viewBox="0 0 800 800"
              className="absolute inset-0 w-full h-full pointer-events-none z-10 overflow-visible"
            >
              {overlayArrows.map((a, idx) => {
                const dx = a.x2 - a.x1;
                const dy = a.y2 - a.y1;
                const len = Math.hypot(dx, dy);
                if (len < 8) return null;
                const ux = dx / len;
                const uy = dy / len;
                const sw = a.dashed ? 11 : 15;
                const headLen = sw * 2.35;
                const headHalf = sw * 1.45;
                const tailX = a.x1 + ux * 18;
                const tailY = a.y1 + uy * 18;
                const tipX = a.x2 - ux * 6;
                const tipY = a.y2 - uy * 6;
                const shaftEndX = tipX - ux * (headLen * 0.72);
                const shaftEndY = tipY - uy * (headLen * 0.72);
                const px = -uy;
                const py = ux;
                const baseX = tipX - ux * headLen;
                const baseY = tipY - uy * headLen;
                const pts = `${tipX},${tipY} ${baseX + px * headHalf},${baseY + py * headHalf} ${baseX - px * headHalf},${baseY - py * headHalf}`;

                return (
                  <g key={`${a.toSq}-${idx}`}>
                    <line
                      x1={tailX}
                      y1={tailY}
                      x2={shaftEndX}
                      y2={shaftEndY}
                      stroke={a.color}
                      strokeWidth={sw}
                      strokeLinecap="round"
                      strokeOpacity={a.opacity}
                      strokeDasharray={a.dashed ? '18 12' : undefined}
                    />
                    <polygon points={pts} fill={a.color} fillOpacity={a.opacity} />
                  </g>
                );
              })}
            </svg>

            {/* Top-3 Move Rank Badges */}
            {aiEnabled &&
              arrowEnabled &&
              isCommittedMatch &&
              multiArrowEnabled &&
              !bestMoveOnly &&
              activeTab !== 'Review' &&
              candidates.slice(0, 3).map((c, i) => {
                if (!c.toSq) return null;
                const pos = sqToCoords(c.toSq, flipped);
                const colors = ['#4AC688', '#7AA2F7', '#F0B84C'];
                return (
                  <div
                    key={`${c.uci}-${i}`}
                    style={{
                      left: `${(pos.col + 0.78) * 12.5}%`,
                      top: `${(pos.row + 0.22) * 12.5}%`,
                      backgroundColor: colors[i],
                    }}
                    className="absolute -translate-x-1/2 -translate-y-1/2 w-5 h-5 rounded-full text-[10px] font-black text-[#0E1016] border border-black/50 shadow flex items-center justify-center z-20 pointer-events-none"
                  >
                    {i + 1}
                  </div>
                );
              })}

            {/* Synchronized Premove Target Ring & Pill (shown while queued on opponent turn; cleared immediately on execution) */}
            {activeTab !== 'Review' && premove && boardState && boardState.turn !== selectedSide && (!premove.originFen || premove.originFen === fen) && (() => {
              const pos = sqToCoords(premove.toSq, flipped);
              const catShort = premove.category ? PREMOVE_CAT_SHORT[premove.category] : null;
              return (
                <>
                  <div
                    style={{ left: `${(pos.col + 0.5) * 12.5}%`, top: `${(pos.row + 0.5) * 12.5}%` }}
                    className="absolute -translate-x-1/2 -translate-y-1/2 w-[9.5%] h-[9.5%] rounded-full border-[2.5px] border-[#EC4038] pointer-events-none z-20"
                  />
                  <div
                    style={{ left: `${(pos.col + 0.5) * 12.5}%`, top: `${Math.max(4, pos.row * 12.5 - 1)}%` }}
                    className="absolute -translate-x-1/2 -translate-y-1/2 px-2 py-0.5 rounded-full bg-[#EC4038] text-[10px] font-black text-white shadow-lg pointer-events-none z-20 whitespace-nowrap"
                  >
                    {catShort ? `PREMOVE • ${catShort}` : 'PREMOVE'}
                  </div>
                </>
              );
            })()}

            {/* Floating Opening / Gambit Tag */}
            {aiEnabled && (() => {
              const boardTag = activeTab !== 'Review' ? (analysisInfo.openingTag || openingInfo.openingTag) : openingInfo.openingTag;
              if (!boardTag || !boardTag.text) return null;
              const hasSq = boardTag.uci && boardTag.uci.length >= 4;
              const sq = hasSq ? sqToCoords(boardTag.uci.slice(0, 2), flipped) : null;
              return (
                <div
                  style={{
                    left: sq ? `${Math.max(15, Math.min(85, (sq.col + 0.5) * 12.5))}%` : '8px',
                    top: sq ? `${Math.max(5, sq.row * 12.5 - 1)}%` : '8px',
                    transform: sq ? 'translate(-50%, -50%)' : 'none',
                    backgroundColor: boardTag.warm ? '#D97757' : '#7AA2F7',
                  }}
                  className="absolute px-2.5 py-0.5 rounded-full text-[10px] font-black text-[#100E12] shadow-lg whitespace-nowrap pointer-events-none z-20"
                >
                  {boardTag.text}
                </div>
              );
            })()}

            {/* Great (!) / Brilliant (!!) Pill -> Collapse-to-Corner Badge Morph */}
            {animBanner && (() => {
              const pos = sqToCoords(animBanner.toSq, flipped);
              const isBri = animBanner.cls === 'brilliant';
              const accent = isBri ? '#1CC8B4' : '#5B84B1';
              const labelTxt = isBri ? 'Brilliant' : 'Great Move';
              const sym = isBri ? '!!' : '!';
              const leftExpanded = Math.max(18, Math.min(82, (pos.col + 0.5) * 12.5));
              const topExpanded = Math.max(6, pos.row * 12.5 - 2.5);
              const leftCollapsed = (pos.col + 0.83) * 12.5;
              const topCollapsed = (pos.row + 0.17) * 12.5;

              return (
                <div
                  style={{
                    left: `${animBanner.collapsed ? leftCollapsed : leftExpanded}%`,
                    top: `${animBanner.collapsed ? topCollapsed : topExpanded}%`,
                    width: animBanner.collapsed ? '24px' : isBri ? '122px' : '136px',
                    height: animBanner.collapsed ? '24px' : '32px',
                    backgroundColor: animBanner.collapsed ? accent : '#FFFFFF',
                    border: animBanner.collapsed ? '1.5px solid rgba(255,255,255,0.9)' : 'none',
                  }}
                  className="claude-pill-enter absolute -translate-x-1/2 -translate-y-1/2 rounded-full shadow-xl flex items-center overflow-hidden pointer-events-none z-30 transition-all duration-300 ease-in-out"
                >
                  {!animBanner.collapsed ? (
                    <>
                      <span
                        style={{ backgroundColor: accent }}
                        className="w-6 h-6 ml-1 rounded-full text-white text-xs font-black flex items-center justify-center shrink-0"
                      >
                        {sym}
                      </span>
                      <span
                        style={{ color: isBri ? '#16A696' : '#4A77A8' }}
                        className="px-2 text-xs font-extrabold whitespace-nowrap"
                      >
                        {labelTxt}
                      </span>
                    </>
                  ) : (
                    <span className="w-full h-full flex items-center justify-center text-[11px] font-black text-white">
                      {sym}
                    </span>
                  )}
                </div>
              );
            })()}
            </div>
          </div>

          {/* Custom FEN Bar */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!Core || !Core.fenToBoardState(fenInput)) {
                setFooter('Invalid FEN string.', '#E85A5A');
                return;
              }
              searchTokenRef.current++;
              setSearching(false);
              setCommittedFen('');
              setCandidates([]);
              setStartFen(fenInput);
              setFen(fenInput);
              fenRef.current = fenInput;
              moveHistoryRef.current = [];
              setMoveHistory([]);
              setSanHistory([]);
              setLastMove(null);
              setLiveRec(null);
              setLiveReviewStatus(null);
              premoveRef.current = null;
              setPremove(null);
              const turn = (fenInput.split(' ')[1] || 'w') === 'b' ? 'black' : 'white';
              const nextPlan = Core?.generateOpeningPlan ? Core.generateOpeningPlan(turn, style) : 'alien';
              setOpeningPlan(nextPlan);
              openingPlanRef.current = nextPlan;
              setSelectedSide(turn);
              runAnalysis(fenInput, turn, nextPlan);
              void syncLiveStockfishBar(fenInput);
            }}
            className="max-w-[580px] w-full mx-auto flex gap-2"
          >
            <input
              type="text"
              value={fenInput}
              onChange={(e) => setFenInput(e.target.value)}
              placeholder="Paste any FEN position..."
              className="flex-1 bg-[#1D1B22] border border-[#717CA4]/30 focus:border-[#7AA2F7] rounded-xl px-3 py-2 text-xs font-mono text-[#F6F3EE] outline-none"
            />
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-[#26232C] hover:bg-[#34303C] border border-white/15 text-xs font-extrabold cursor-pointer"
            >
              Load FEN
            </button>
          </form>
        </section>

        {/* Right Column: Authentic 520px Claude 7 Speed & Strength Cockpit HUD */}
        <aside className="w-full max-w-[520px] mx-auto bg-[#0E1016]/95 border border-[#6E8CD7]/55 rounded-[18px] shadow-[0_24px_64px_rgba(0,0,0,0.68)] overflow-hidden">
          {/* HUD Gradient Header */}
          <div className="h-16 px-4 pt-2 pb-1.5 bg-gradient-to-r from-[#242A44] via-[#1A1A24] to-[#12141C] border-b border-[#7AA2F7]/35">
            <div className="flex items-center justify-between">
              <div className="text-[21px] font-extrabold tracking-tight leading-none">
                Claude <span className="text-[#D97757]">7</span>{' '}
                <span className="text-[11px] text-[#7AA2F7] font-extrabold tracking-wider">SPEED &amp; STRENGTH</span>
              </div>
              <span className="px-2 py-0.5 rounded-md bg-[#1C4838] text-[#4AC688] text-[10px] font-extrabold tracking-wider border border-[#4AC688]/30">
                SANDBOX LIVE
              </span>
            </div>

            <div className="flex gap-1.5 mt-1.5">
              <span
                className={`h-[18px] px-2 rounded-md text-[10px] font-extrabold inline-flex items-center border border-white/12 ${
                  fairPlay === 'Off'
                    ? 'bg-[#222634] text-[#A8A199]'
                    : fairPlay === 'Balanced'
                    ? 'bg-[#223E68] text-white'
                    : 'bg-[#5C441C] text-white'
                }`}
              >
                FP: {fairPlay.toUpperCase()}
              </span>
              <span
                className={`h-[18px] px-2 rounded-md text-[10px] font-extrabold inline-flex items-center border border-white/12 ${
                  liveReviewEnabled ? 'bg-[#1C4838] text-[#4AC688]' : 'bg-[#30262C] text-[#A8A199]'
                }`}
              >
                LIVE: {liveReviewEnabled ? 'ON' : 'OFF'}
              </span>
              <span className="h-[18px] px-2 rounded-md text-[10px] font-extrabold inline-flex items-center border border-white/12 bg-[#26304C] text-[#7AA2F7]">
                {engineMode.toUpperCase()} • {style.toUpperCase()}
              </span>
            </div>
          </div>

          {/* 4 Main Tabs */}
          <div className="grid grid-cols-4 gap-1.5 px-3.5 py-2.5">
            {(['Analyze', 'Threats', 'Review', 'Settings'] as TabName[]).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setActiveTab(tab)}
                className={`h-[34px] rounded-[10px] border border-white/12 text-xs font-extrabold transition cursor-pointer ${
                  activeTab === tab ? 'bg-[#D97757] text-white' : 'bg-[#26232C] hover:bg-[#34303C] text-[#F6F3EE]'
                }`}
              >
                {tab.toUpperCase()}
              </button>
            ))}
          </div>

          {/* Tab Content Body */}
          <div className="px-3.5 h-[438px] overflow-y-auto flex flex-col gap-2 pb-2">
            {/* ANALYZE TAB */}
            {activeTab === 'Analyze' && (
              <>
                <div className="grid grid-cols-[22%_28%_28%_22%] gap-1.5">
                  <button
                    type="button"
                    onClick={() => setAiEnabled((v) => !v)}
                    className={`h-[34px] rounded-[10px] border border-white/12 text-xs font-extrabold cursor-pointer ${
                      aiEnabled ? 'bg-[#4AC688]' : 'bg-[#E85A5A]'
                    }`}
                  >
                    AI: {aiEnabled ? 'ON' : 'OFF'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const next = selectedSide === 'white' ? 'black' : 'white';
                      const nextPlan = Core?.generateOpeningPlan ? Core.generateOpeningPlan(next, style) : 'alien';
                      setOpeningPlan(nextPlan);
                      openingPlanRef.current = nextPlan;
                      setSelectedSide(next);
                      runAnalysis(fen, next, nextPlan);
                    }}
                    className={`h-[34px] rounded-[10px] border border-white/12 text-xs font-extrabold cursor-pointer ${
                      selectedSide === 'white' ? 'bg-[#C4C8D8] text-[#1F2330]' : 'bg-[#2C303E] text-[#F6F3EE]'
                    }`}
                  >
                    SIDE: {selectedSide.toUpperCase()}
                  </button>
                  <button
                    type="button"
                    onClick={() => Core && setEngineMode((m) => cycleFrom(Core.ENGINE_MODE_ORDER, m))}
                    className="h-[34px] rounded-[10px] border border-white/12 bg-[#D97757] text-xs font-extrabold cursor-pointer"
                  >
                    MODE: {engineMode.toUpperCase()}
                  </button>
                  <button
                    type="button"
                    onClick={() => setAutoAnalyze((v) => !v)}
                    className={`h-[34px] rounded-[10px] border border-white/12 text-xs font-extrabold cursor-pointer ${
                      autoAnalyze ? 'bg-[#4AC688]' : 'bg-[#26232C]'
                    }`}
                  >
                    AUTO: {autoAnalyze ? 'ON' : 'OFF'}
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2 px-0.5">
                  <div className="text-xs font-semibold text-[#A8A199] truncate">
                    Opening: {openingInfo.name || analysisInfo.opening || 'Waiting for board'}
                  </div>
                  {openingInfo.name &&
                    openingInfo.name !== 'Unknown / Unclassified' &&
                    openingInfo.name !== 'Waiting for board' && (
                      <span
                        className={`shrink-0 px-2 py-0.5 rounded-md text-[9.5px] font-extrabold tracking-wider border ${
                          openingInfo.isGambit
                            ? 'bg-[#D97757]/20 text-[#D97757] border-[#D97757]/45'
                            : 'bg-[#7AA2F7]/15 text-[#7AA2F7] border-[#7AA2F7]/40'
                        }`}
                      >
                        {openingInfo.isGambit ? 'GAMBIT' : 'OPENING'}
                      </span>
                    )}
                </div>

                {/* Best Move Card */}
                <div className="bg-[#1D1B22] border border-[#717CA4]/24 rounded-[13px] px-3 py-2">
                  <div className="flex items-start justify-between">
                    <div>
                      <div
                        className="text-[10px] font-extrabold tracking-wider flex items-center gap-1.5"
                        style={{
                          color: searching ? '#7AA2F7' : analysisInfo.book ? '#7AA2F7' : '#4AC688',
                        }}
                      >
                        {searching && <span className="w-1.5 h-1.5 rounded-full bg-[#7AA2F7] animate-pulse" />}
                        {searching
                          ? isCommittedMatch
                            ? 'RE-CALCULATING...'
                            : 'CALCULATING...'
                          : isCommittedMatch
                          ? analysisInfo.book
                            ? 'FINALIZED • BOOK MOVE'
                            : 'FINALIZED • BEST MOVE'
                          : 'READY'}
                      </div>
                      <div className="text-[22px] font-extrabold leading-7 tracking-tight mt-0.5">
                        {searching && !isCommittedMatch ? 'Calculating...' : activeCand ? activeCand.display : '-- → --'}
                      </div>
                    </div>
                    <div className="text-[22px] font-extrabold text-[#7AA2F7] font-mono">
                      {searching && !isCommittedMatch ? '...' : activeCand ? activeCand.san : '--'}
                    </div>
                  </div>
                  <div className="text-[11px] text-[#A8A199] mt-0.5">
                    {searching && !isCommittedMatch
                      ? 'Arrows will lock when decision finalizes'
                      : activeCand?.replyDisplay
                      ? `Expected reply: ${activeCand.replyDisplay} (${activeCand.replySan || activeCand.replyUci})`
                      : 'Expected reply: --'}
                  </div>
                </div>

                {/* Top 3 Candidates */}
                <div className="text-[10px] font-extrabold text-[#A8A199] tracking-wider px-0.5">
                  TOP 3 CHOICES — click one to preview it
                </div>
                {[0, 1, 2].map((i) => {
                  const c = candidates[i];
                  const isSel = c && i === previewIndex;
                  return (
                    <button
                      key={i}
                      type="button"
                      onClick={() => c && setPreviewIndex(i)}
                      className={`h-8 w-full rounded-[10px] border border-white/10 px-3 font-mono text-[11px] font-bold flex items-center justify-between cursor-pointer transition ${
                        isSel ? 'bg-[#D97757] text-white' : i === 0 && !c ? 'bg-[#34303C]' : 'bg-[#26232C] hover:bg-[#34303C]'
                      }`}
                    >
                      {c ? (
                        <>
                          <span>
                            {i + 1}. {c.display} &nbsp; <b>{c.san}</b>
                          </span>
                          <span>
                            {c.tag} &nbsp; {Core ? Core.formatScoreCompact(c.score, selectedSide) : c.score}
                          </span>
                        </>
                      ) : (
                        <span className="text-[#A8A199]">{i + 1}. Waiting for analysis...</span>
                      )}
                    </button>
                  );
                })}

                {/* Live Review Strip (Stockfish Only) */}
                <div className="h-8 bg-[#161A24] rounded-[11px] border border-[#717CA4]/24 px-2 flex items-center gap-2">
                  <span
                    className="min-w-[58px] h-5 px-1.5 rounded-md text-[10px] font-extrabold text-white flex items-center justify-center"
                    style={{
                      backgroundColor: !liveReviewEnabled
                        ? '#34303C'
                        : liveRec && Core
                        ? Core.CLS_STYLES[liveRec.cls]?.color || '#7AA2F7'
                        : '#7AA2F7',
                    }}
                  >
                    {!liveReviewEnabled
                      ? 'OFF'
                      : liveRec && Core
                      ? Core.CLS_STYLES[liveRec.cls]?.sym || 'LIVE'
                      : 'SF LIVE'}
                  </span>
                  <span className="text-[11px] font-semibold truncate">
                    {!liveReviewEnabled
                      ? 'Live Review is paused.'
                      : liveRec && Core
                      ? `${liveRec.san} • ${Core.CLS_STYLES[liveRec.cls]?.label || liveRec.cls} (${Core.ReviewHelpers.formatWhiteEval(liveRec.evalAfter)}) [${liveRec.source}]`
                      : liveReviewStatus || 'Live Review (Stockfish only): play a move to grade it live.'}
                  </span>
                </div>

                {/* Analyze CTA */}
                <button
                  type="button"
                  disabled={searching}
                  onClick={() => runAnalysis(fen, selectedSide)}
                  className="h-[38px] w-full rounded-[10px] border border-white/15 bg-gradient-to-r from-[#D97757] to-[#7AA2F7] text-[13px] font-extrabold tracking-wide cursor-pointer disabled:opacity-70"
                >
                  {searching ? 'SEARCHING...' : 'ANALYZE LIVE BOARD'}
                </button>
              </>
            )}

            {/* THREATS TAB */}
            {activeTab === 'Threats' && (
              <>
                <div className="text-xs font-extrabold tracking-wider">TACTICAL THREAT SCANNER</div>
                <div className="bg-[#1D1B22] border border-[#717CA4]/24 rounded-[13px] px-3 py-2.5">
                  <div
                    className="text-[13px] font-extrabold"
                    style={{ color: threats.inCheck ? '#E85A5A' : '#4AC688' }}
                  >
                    {threats.inCheck
                      ? `${selectedSide.toUpperCase()} KING IS IN CHECK`
                      : `${selectedSide.toUpperCase()} king is currently safe`}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="bg-[#1D1B22] border border-[#717CA4]/24 rounded-[13px] px-3 py-2.5 min-h-[142px]">
                    <div className="text-[10px] font-extrabold text-[#E85A5A] mb-1.5 tracking-wider">HANGING PIECES</div>
                    <div className="text-[11px] leading-relaxed whitespace-pre-line">
                      {threats.hanging.length > 0
                        ? threats.hanging.slice(0, 4).map((x) => `• ${x.text}`).join('\n')
                        : 'No hanging pieces detected.'}
                    </div>
                  </div>
                  <div className="bg-[#1D1B22] border border-[#717CA4]/24 rounded-[13px] px-3 py-2.5 min-h-[142px]">
                    <div className="text-[10px] font-extrabold text-[#F0B84C] mb-1.5 tracking-wider">UNDER ATTACK</div>
                    <div className="text-[11px] leading-relaxed whitespace-pre-line">
                      {threats.attacked.length > 0
                        ? threats.attacked.slice(0, 4).map((x) => `• ${x.text}`).join('\n')
                        : 'No pieces are currently attacked.'}
                    </div>
                  </div>
                </div>

                <div className="bg-[#1D1B22] border border-[#717CA4]/24 rounded-[13px] px-3 py-2.5">
                  <div className="text-[10px] font-extrabold text-[#4AC688] mb-1 tracking-wider">BEST AVAILABLE CAPTURE</div>
                  <div className="text-sm font-extrabold">
                    {threats.bestCaptureDisplay || 'No legal capture is available.'}
                  </div>
                </div>

                <div className="bg-[#1D1B22] border border-[#717CA4]/24 rounded-[13px] px-3 py-2.5">
                  <div className="text-[10px] font-extrabold text-[#7AA2F7] mb-1 tracking-wider">VALUABLE ENEMY TARGETS</div>
                  <div className="text-[11px] leading-relaxed whitespace-pre-line">
                    {threats.targets.length > 0
                      ? threats.targets.slice(0, 4).map((x) => `• ${x.text}`).join('\n')
                      : 'No valuable target is directly attacked.'}
                  </div>
                </div>
              </>
            )}

            {/* REVIEW TAB */}
            {activeTab === 'Review' && (
              <>
                <div className="grid grid-cols-[44%_34%_20%] gap-1.5">
                  <button
                    type="button"
                    onClick={handleReviewGame}
                    className={`h-[34px] rounded-[10px] border border-white/12 text-xs font-extrabold cursor-pointer ${
                      reviewing ? 'bg-[#E85A5A]' : 'bg-[#D97757]'
                    }`}
                  >
                    {reviewing ? 'STOP REVIEW' : 'REVIEW GAME'}
                  </button>
                  <button
                    type="button"
                    onClick={() => Core && setReviewSource((s) => cycleFrom(Core.ReviewHelpers.sourceOrder, s))}
                    className="h-[34px] rounded-[10px] border border-white/12 bg-[#7AA2F7] text-[11px] font-extrabold cursor-pointer"
                  >
                    ENGINE: {Core ? Core.ReviewHelpers.sourceDisplayLabel(reviewSource) : reviewSource}
                  </button>
                  <button
                    type="button"
                    onClick={() => setLiveReviewEnabled((v) => !v)}
                    className={`h-[34px] rounded-[10px] border border-white/12 text-xs font-extrabold cursor-pointer ${
                      liveReviewEnabled ? 'bg-[#4AC688]' : 'bg-[#26232C]'
                    }`}
                  >
                    LIVE: {liveReviewEnabled ? 'ON' : 'OFF'}
                  </button>
                </div>

                <div className="text-xs font-semibold text-[#A8A199] truncate">{reviewProgress}</div>

                <div className="bg-[#1D1B22] border border-[#717CA4]/24 rounded-[13px] px-3 py-2">
                  <div className="text-[11px] font-extrabold mb-0.5">
                    White Accuracy: {reviewSummary.whiteAcc !== null ? `${reviewSummary.whiteAcc.toFixed(1)}%` : '--%'} &nbsp;•&nbsp; Black Accuracy:{' '}
                    {reviewSummary.blackAcc !== null ? `${reviewSummary.blackAcc.toFixed(1)}%` : '--%'}
                  </div>
                  <div className="text-[11px] text-[#A8A199] font-semibold">
                    !! {reviewSummary.countsAll.brilliant || 0} &nbsp;•&nbsp; ! {reviewSummary.countsAll.great || 0} &nbsp;•&nbsp; ★{' '}
                    {(reviewSummary.countsAll.best || 0) + (reviewSummary.countsAll.excellent || 0)} &nbsp;•&nbsp; ?!{' '}
                    {reviewSummary.countsAll.inaccuracy || 0} &nbsp;•&nbsp; ?{' '}
                    {(reviewSummary.countsAll.mistake || 0) + (reviewSummary.countsAll.miss || 0)} &nbsp;•&nbsp; ??{' '}
                    {reviewSummary.countsAll.blunder || 0}
                  </div>
                </div>

                {/* Review Move Card */}
                <div className="bg-[#1D1B22] border border-[#717CA4]/24 rounded-[13px] px-3 py-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-[15px] font-extrabold">
                      {reviewViewPly === 0
                        ? 'Starting Position'
                        : `${Math.floor((reviewViewPly + 1) / 2)}${reviewViewPly % 2 === 1 ? '. ' : '... '}${
                            activeReviewRec?.san || reviewSans[reviewViewPly - 1] || '--'
                          }`}
                    </div>
                    <span
                      className="px-2.5 py-0.5 rounded-lg text-[11px] font-extrabold text-white"
                      style={{
                        backgroundColor:
                          activeReviewRec && Core ? Core.CLS_STYLES[activeReviewRec.cls]?.color || '#26232C' : '#26232C',
                      }}
                    >
                      {activeReviewRec && Core
                        ? (Core.CLS_STYLES[activeReviewRec.cls]?.label || activeReviewRec.cls).toUpperCase()
                        : reviewViewPly === 0
                        ? 'START'
                        : 'PENDING'}
                    </span>
                  </div>
                  <div className="text-[11px] font-extrabold text-[#7AA2F7] mt-1">
                    {activeReviewRec && Core
                      ? `Eval: ${Core.ReviewHelpers.formatWhiteEval(activeReviewRec.evalAfter)} • Drop: ${activeReviewRec.drop.toFixed(1)}% • Best: ${
                          activeReviewRec.bestUci ? `${activeReviewRec.bestUci.slice(0, 2)}->${activeReviewRec.bestUci.slice(2, 4)}` : '--'
                        }`
                      : 'Eval: +0.00 • Drop: 0.0% • Best: --'}
                  </div>
                </div>

                {/* Review Nav */}
                <div className="grid grid-cols-[16%_18%_32%_18%_16%] gap-1 items-center">
                  <button
                    type="button"
                    onClick={() => setReviewViewPly(0)}
                    className="h-[34px] rounded-[10px] border border-white/12 bg-[#34303C] flex items-center justify-center cursor-pointer"
                  >
                    <ChevronsLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setReviewViewPly((p) => Math.max(0, p - 1))}
                    className="h-[34px] rounded-[10px] border border-white/12 bg-[#34303C] flex items-center justify-center cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <div className="text-center text-xs font-extrabold">
                    Ply {reviewViewPly} / {reviewMoves.length}
                  </div>
                  <button
                    type="button"
                    onClick={() => setReviewViewPly((p) => Math.min(reviewMoves.length, p + 1))}
                    className="h-[34px] rounded-[10px] border border-white/12 bg-[#34303C] flex items-center justify-center cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setReviewViewPly(reviewMoves.length)}
                    className="h-[34px] rounded-[10px] border border-white/12 bg-[#34303C] flex items-center justify-center cursor-pointer"
                  >
                    <ChevronsRight className="w-4 h-4" />
                  </button>
                </div>

                {/* Move List */}
                <div className="bg-[#1D1B22] border border-[#717CA4]/24 rounded-[13px] p-2">
                  <div className="h-[156px] overflow-y-auto flex flex-col gap-1 pr-1">
                    {reviewMoves.length === 0 ? (
                      <div className="text-xs text-[#A8A199] text-center py-6">
                        Press REVIEW GAME to analyze current game moves or sample Alien Gambit sequence.
                      </div>
                    ) : (
                      reviewMoves.map((u, idx) => {
                        const ply = idx + 1;
                        const r = reviewPlies[idx];
                        const sInfo = r && Core ? Core.CLS_STYLES[r.cls] : null;
                        const mNum = Math.floor((ply + 1) / 2);
                        const pref = ply % 2 === 1 ? `${mNum}. ` : `${mNum}... `;
                        return (
                          <button
                            key={`${u}-${ply}`}
                            type="button"
                            onClick={() => setReviewViewPly(ply)}
                            className={`h-[26px] shrink-0 rounded-lg border border-white/8 px-2 text-[11px] font-bold flex items-center justify-between cursor-pointer ${
                              reviewViewPly === ply ? 'bg-[#D97757] text-white' : 'bg-[#26232C] hover:bg-[#34303C]'
                            }`}
                            style={
                              reviewViewPly !== ply && sInfo && r && ['brilliant', 'great', 'blunder', 'mistake'].includes(r.cls)
                                ? { color: sInfo.color }
                                : undefined
                            }
                          >
                            <span>
                              {pref}
                              {r?.san || reviewSans[idx] || u} &nbsp; {sInfo ? `[${sInfo.short}${sInfo.sym ? ` ${sInfo.sym}` : ''}]` : '[pending]'}
                            </span>
                            <span>{r && Core ? Core.ReviewHelpers.formatWhiteEval(r.evalAfter) : ''}</span>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              </>
            )}

            {/* SETTINGS TAB */}
            {activeTab === 'Settings' && (
              <>
                <div className="text-xs font-extrabold tracking-wider">HUB SETTINGS</div>
                <div className="bg-[#1D1B22] border border-[#717CA4]/24 rounded-[13px] p-2.5 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const next = selectedSide === 'white' ? 'black' : 'white';
                      const nextPlan = Core?.generateOpeningPlan ? Core.generateOpeningPlan(next, style) : 'alien';
                      setOpeningPlan(nextPlan);
                      openingPlanRef.current = nextPlan;
                      setSelectedSide(next);
                    }}
                    className={`col-span-2 h-9 rounded-[10px] border border-white/12 text-[11.5px] font-extrabold cursor-pointer ${
                      selectedSide === 'white' ? 'bg-[#C4C8D8] text-[#1F2330]' : 'bg-[#2C303E] text-[#F6F3EE]'
                    }`}
                  >
                    PLAYING COLOR: {selectedSide.toUpperCase()}
                  </button>

                  <button
                    type="button"
                    onClick={() => Core && setEngineMode((m) => cycleFrom(Core.ENGINE_MODE_ORDER, m))}
                    className="h-9 rounded-[10px] border border-white/12 bg-[#D97757] text-[11.5px] font-extrabold cursor-pointer"
                  >
                    MODE: {engineMode.toUpperCase()}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!C1) return;
                      const nextStyle = cycleFrom(C1.STYLES, style);
                      const nextPlan = Core?.generateOpeningPlan ? Core.generateOpeningPlan(selectedSide, nextStyle) : 'alien';
                      setOpeningPlan(nextPlan);
                      openingPlanRef.current = nextPlan;
                      setStyle(nextStyle);
                    }}
                    className="h-9 rounded-[10px] border border-white/12 bg-[#E85A5A] text-[11.5px] font-extrabold cursor-pointer"
                  >
                    STYLE: {style.toUpperCase()}
                  </button>

                  <button
                    type="button"
                    onClick={() => setAutoAnalyze((v) => !v)}
                    className={`h-9 rounded-[10px] border border-white/12 text-[11.5px] font-extrabold cursor-pointer ${
                      autoAnalyze ? 'bg-[#4AC688]' : 'bg-[#26232C]'
                    }`}
                  >
                    AUTO: {autoAnalyze ? 'ON' : 'OFF'}
                  </button>
                  <button
                    type="button"
                    onClick={() => Core && setEloSkill((e) => cycleFrom(Core.ELO_SKILL_ORDER, e))}
                    className="h-9 rounded-[10px] border border-white/12 bg-[#7AA2F7] text-[11.5px] font-extrabold cursor-pointer"
                  >
                    ELO SKILL: {eloSkill.toUpperCase()}
                  </button>

                  <button
                    type="button"
                    onClick={() => setHighlightsEnabled((v) => !v)}
                    className={`h-9 rounded-[10px] border border-white/12 text-[11.5px] font-extrabold cursor-pointer ${
                      highlightsEnabled ? 'bg-[#4AC688]' : 'bg-[#26232C]'
                    }`}
                  >
                    SQUARE HIGHLIGHTS: {highlightsEnabled ? 'ON' : 'OFF'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setArrowEnabled((v) => !v)}
                    className={`h-9 rounded-[10px] border border-white/12 text-[11.5px] font-extrabold cursor-pointer ${
                      arrowEnabled ? 'bg-[#4AC688]' : 'bg-[#26232C]'
                    }`}
                  >
                    MOVE ARROW: {arrowEnabled ? 'ON' : 'OFF'}
                  </button>

                  <button
                    type="button"
                    onClick={() => setMultiArrowEnabled((v) => !v)}
                    className={`h-9 rounded-[10px] border border-white/12 text-[11.5px] font-extrabold cursor-pointer ${
                      multiArrowEnabled ? 'bg-[#4AC688]' : 'bg-[#26232C]'
                    }`}
                  >
                    TOP 3 ARROWS: {multiArrowEnabled ? 'ON' : 'OFF'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setBestMoveOnly((v) => !v)}
                    className={`h-9 rounded-[10px] border border-white/12 text-[11.5px] font-extrabold cursor-pointer ${
                      bestMoveOnly ? 'bg-[#4AC688]' : 'bg-[#26232C]'
                    }`}
                  >
                    BEST MOVE ONLY: {bestMoveOnly ? 'ON' : 'OFF'}
                  </button>

                  <button
                    type="button"
                    onClick={() => setPonderEnabled((v) => !v)}
                    className={`h-9 rounded-[10px] border border-white/12 text-[11.5px] font-extrabold cursor-pointer ${
                      ponderEnabled ? 'bg-[#4AC688]' : 'bg-[#26232C]'
                    }`}
                  >
                    PONDER: {ponderEnabled ? 'ON' : 'OFF'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPremoveEnabled((v) => {
                      const next = !v;
                      if (!next && premoveRef.current && !premoveRef.current.manual) {
                        premoveRef.current = null;
                        setPremove(null);
                      }
                      return next;
                    })}
                    className={`h-9 rounded-[10px] border border-white/12 text-[11.5px] font-extrabold cursor-pointer ${
                      premoveEnabled ? 'bg-[#EC4038]' : 'bg-[#26232C]'
                    }`}
                  >
                    PREMOVE: {premoveEnabled ? 'ON' : 'OFF'}
                  </button>

                  <button
                    type="button"
                    onClick={() => loadPreset(PRESETS[0])}
                    className="h-9 rounded-[10px] border border-white/12 bg-[#26232C] text-[11.5px] font-extrabold cursor-pointer"
                  >
                    NEW GAME (CLEAR MEMORY)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(gameLog.join('\n'));
                      setFooter(`Copied ${gameLog.length} log entries.`, '#4AC688');
                    }}
                    className="h-9 rounded-[10px] border border-white/12 bg-[#26232C] text-[11.5px] font-extrabold cursor-pointer"
                  >
                    COPY GAME LOG
                  </button>

                  <button
                    type="button"
                    onClick={() => Core && setFairPlay((f) => cycleFrom(Core.FairPlay.modeOrder, f))}
                    className={`h-9 rounded-[10px] border border-white/12 text-[11.5px] font-extrabold cursor-pointer ${
                      fairPlay === 'Off' ? 'bg-[#26232C]' : fairPlay === 'Balanced' ? 'bg-[#7AA2F7]' : 'bg-[#F0B84C] text-[#100E12]'
                    }`}
                  >
                    FAIR PLAY: {fairPlay.toUpperCase()}
                  </button>
                  <button
                    type="button"
                    onClick={() => setAllowGambitsAnyStyle((v) => !v)}
                    className={`h-9 rounded-[10px] border border-white/12 text-[11.5px] font-extrabold cursor-pointer ${
                      allowGambitsAnyStyle ? 'bg-[#4AC688]' : 'bg-[#26232C]'
                    }`}
                  >
                    GAMBITS (ANY STYLE): {allowGambitsAnyStyle ? 'ON' : 'OFF'}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (!Core) return;
                      const res = Core.FairPlay.runSelfTest();
                      setFooter(res.summary, res.passed ? '#4AC688' : '#E85A5A');
                      appendLog('FAIRPLAY TEST', res.summary);
                    }}
                    className="h-9 rounded-[10px] border border-white/12 bg-[#26232C] text-[11.5px] font-extrabold cursor-pointer"
                  >
                    TEST FAIR PLAY
                  </button>
                  <button
                    type="button"
                    onClick={() => setLiveReviewEnabled((v) => !v)}
                    className={`h-9 rounded-[10px] border border-white/12 text-[11.5px] font-extrabold cursor-pointer ${
                      liveReviewEnabled ? 'bg-[#4AC688]' : 'bg-[#26232C]'
                    }`}
                  >
                    LIVE REVIEW: {liveReviewEnabled ? 'ON' : 'OFF'}
                  </button>

                  <button
                    type="button"
                    onClick={() => setAutoplayEnabled((v) => !v)}
                    className={`col-span-2 h-9 rounded-[10px] border border-white/12 text-[11.5px] font-extrabold cursor-pointer ${
                      autoplayEnabled ? 'bg-[#4AC688]' : 'bg-[#26232C]'
                    }`}
                  >
                    AUTOPLAY EXECUTION: {autoplayEnabled ? 'ON' : 'OFF'}
                  </button>
                </div>

                <div className="bg-[#1D1B22] border border-[#717CA4]/24 rounded-[13px] px-3 py-2 text-[11px] text-[#A8A199] leading-relaxed">
                  CLAUDE 7 ENGINE • ProbCut + King-Zone Sac Extension + +200–300 Elo Tiers<br />
                  PREMOVE &amp; LIVE • Smart Categorized Premoves + Strictly Stockfish Live Review<br />
                  BOOK • 221 named opening lines incl. Witty Alien Gambit (7.Bc4+ / 8.Qd3+) &amp; Martian
                </div>
              </>
            )}
          </div>

          {/* HUD Footer */}
          <div className="h-11 px-3.5 flex items-center justify-between gap-2.5 border-t border-white/8">
            <div className="text-[11px] leading-tight line-clamp-2 flex-1" style={{ color: statusColor }}>
              {statusText}
            </div>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(gameLog.join('\n'));
                setFooter(`Copied ${gameLog.length} log entries.`, '#4AC688');
              }}
              className="w-[108px] h-7 rounded-lg bg-[#D97757] hover:brightness-110 border border-white/12 text-[11px] font-extrabold flex items-center justify-center gap-1 shrink-0 cursor-pointer"
            >
              <Copy className="w-3 h-3" />
              COPY LOG
            </button>
          </div>
        </aside>
      </main>

      {/* Chrome Developer Mode Install Guide Modal */}
      {showInstallModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-[#141720] border border-[#7AA2F7]/40 rounded-2xl shadow-2xl overflow-hidden">
            <div className="px-5 py-4 bg-gradient-to-r from-[#242A44] to-[#12141C] border-b border-white/10 flex items-center justify-between">
              <div className="flex items-center gap-2 font-extrabold text-base">
                <ShieldCheck className="w-5 h-5 text-[#4AC688]" />
                Install Claude 7 in Chrome / Edge / Brave
              </div>
              <button
                type="button"
                onClick={() => setShowInstallModal(false)}
                className="w-7 h-7 rounded-lg bg-[#34303C] hover:bg-[#692E41] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3.5 text-sm text-[#D8D3CA]">
              <div className="flex gap-3 items-start">
                <span className="w-6 h-6 rounded-full bg-[#D97757] text-white text-xs font-black flex items-center justify-center shrink-0 mt-0.5">1</span>
                <div>Download and unzip <code className="text-[#7AA2F7]">claude5-extension.zip</code> into any permanent folder.</div>
              </div>
              <div className="flex gap-3 items-start">
                <span className="w-6 h-6 rounded-full bg-[#D97757] text-white text-xs font-black flex items-center justify-center shrink-0 mt-0.5">2</span>
                <div>Open <code className="text-[#7AA2F7]">chrome://extensions</code> and enable <strong>Developer mode</strong> in the top-right corner.</div>
              </div>
              <div className="flex gap-3 items-start">
                <span className="w-6 h-6 rounded-full bg-[#D97757] text-white text-xs font-black flex items-center justify-center shrink-0 mt-0.5">3</span>
                <div>Click <strong>Load unpacked</strong> and select the extracted folder containing <code className="text-[#4AC688]">manifest.json</code>.</div>
              </div>
              <div className="flex gap-3 items-start">
                <span className="w-6 h-6 rounded-full bg-[#4AC688] text-[#0E1016] text-xs font-black flex items-center justify-center shrink-0 mt-0.5">
                  <Check className="w-3.5 h-3.5" />
                </span>
                <div>
                  Visit <strong>Chess.com</strong> or <strong>Lichess.org</strong>. Use hotkeys <kbd className="px-1.5 py-0.5 rounded bg-[#26232C] text-xs font-mono">H</kbd> to show/hide the cockpit and <kbd className="px-1.5 py-0.5 rounded bg-[#26232C] text-xs font-mono">G</kbd> to analyze immediately.
                </div>
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <a
                  href="/claude5-extension.zip"
                  download="claude5-extension.zip"
                  className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#D97757] to-[#7AA2F7] text-xs font-extrabold text-white flex items-center gap-1.5"
                >
                  <Zap className="w-3.5 h-3.5" />
                  Download ZIP
                </a>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
