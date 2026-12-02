// Claude 7 — Content Orchestrator
// Coordinates DOM Adapter, Search Web Worker (+ CSP fallback), Threat Scanner,
// FairPlay Pacing, Ponder/Premove Execution, Autoplay, Stockfish Live Eval/Review & Cockpit HUD
(function () {
  "use strict";

  const C1 = globalThis.Claude1;
  const Core = globalThis.ClaudeCore;
  const Adapter = globalThis.ClaudeSiteAdapter;
  const Overlay = globalThis.ClaudeOverlay;
  const HUD = globalThis.ClaudeHUD;

  if (!C1 || !Core || !Adapter || !Overlay || !HUD) return;
  if (globalThis.__claude5Initialized) return;
  globalThis.__claude5Initialized = true;

  const STYLES_ORDER = (C1.STYLES && C1.STYLES.slice()) || [
    "Normal", "Aggressive", "Defensive", "Passive",
    "Tal", "Kasparov", "Fischer", "Morphy",
    "Karpov", "Petrosian", "Capablanca", "Carlsen", "Alien",
  ];

  const DEFAULT_SETTINGS = {
    enabled: true,
    overlayEnabled: true,
    hudVisible: true,
    autoAnalyze: true,
    engineMode: "Blitz",
    style: "Normal",
    eloSkill: "Full",
    fairPlay: "Off",
    sideMode: "auto",
    selectedSide: "white",
    highlightsEnabled: true,
    arrowEnabled: true,
    multiArrowEnabled: false,
    bestMoveOnly: false,
    ponderEnabled: false,
    premoveEnabled: false,
    allowGambitsAnyStyle: true,
    reviewSource: "Auto",
    liveReviewEnabled: true,
    autoplayEnabled: false,
    autoplayDelayMode: "range",
    autoplayVariation: true,
    autoplayMinDelay: 500,
    autoplayMaxDelay: 2000,
    autoplayFixedDelay: 1000,
  };

  let cfg = Object.assign({}, DEFAULT_SETTINGS);
  let lastSnap = null;
  let lastSessionId = "";
  let lastBoardEl = null;
  let lastUci0 = "";
  let lastOver = false;
  let lastFen = "";
  let lastPly = -1;
  let lastAutoSig = "";
  let lastRectSig = "";
  let lastNativePremove = false;
  let activeTab = "Analyze";
  let gameOpeningPlan = Core.generateOpeningPlan(cfg.selectedSide, cfg.style);
  let currentOpeningInfo = { name: "waiting for Chess.com / Lichess board", isGambit: false, openingTag: null };

  // Deterministic Move Decision State (arrows ONLY update on committed decisions)
  let committedAnalysis = null; // { fen, turn, candidates, previewIndex, info, committed: true }
  let calculatingState = { active: false, fen: "", depth: 0, serial: 0 };

  // Ponder & Premove state (visual indicator is never kept on board during opponent turn)
  let ponderState = {
    fenRequested: "",
    plans: {},
    premove: null,
    activePremove: null, // armed internally until opponent moves (execution or invalidation)
  };

  // Execution lock & idempotency guard against duplicate move submissions
  let executionLock = { active: false, fen: "", ply: -1, uci: "", untilMs: 0 };
  const submittedMoveKeys = new Set();

  // Autoplay scheduling
  let autoplayTimer = null;
  let autoplayKey = "";

  let stockfishBarSerial = 0;
  let lastSfEval = { fen: "", whiteCp: null, sourceLabel: "STOCKFISH", pending: false, unavailable: false };
  const inFlightCloudFens = new Map();
  const MAX_LRU_CACHE = 800;

  // Live & Post-Game Review state
  let liveReviewState = {
    lastEvaluatedPly: 0,
    recs: [],
    lastAnimatedPly: 0,
    evalCache: new Map(), // `${fen}|${pref}` -> { d0, secondWhiteCp, backendLabel }
    localRawCache: new Map(), // fen -> { primary, secondWhiteCp }
  };

  let liveQueueState = {
    gen: 0,
    active: 0,
    maxConcurrent: 2,
    queued: new Map(), // ply -> { ply, ucis, sans, startFen, priority }
    inFlight: new Set(), // ply
  };

  let reviewToken = 0;
  let activeReviewBatchId = null;
  let reviewState = {
    reviewing: false,
    cancelFlag: false,
    moves: [],
    sans: [],
    fens: [],
    legalCounts: [],
    plies: [],
    viewPly: 0,
    myColor: 1,
    backendUsed: "Ready",
    progressText: "Finish or play a game, then press REVIEW GAME.",
  };

  // Timestamped Game Log (max 600 entries)
  const gameLog = [];
  function addLog(tag, msg) {
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, "0");
    const mm = String(now.getMinutes()).padStart(2, "0");
    const ss = String(now.getSeconds()).padStart(2, "0");
    gameLog.push(`[${hh}:${mm}:${ss}] [${tag}] ${msg}`);
    if (gameLog.length > 600) gameLog.shift();
  }

  function normalizeCfgJson(obj) {
    try {
      const keys = Object.keys(obj || {}).sort();
      const out = {};
      for (const k of keys) out[k] = obj[k];
      return JSON.stringify(out);
    } catch (_) {
      return "";
    }
  }

  let lastSavedCfgJson = normalizeCfgJson(cfg);

  function saveSettings(patch) {
    cfg = Object.assign({}, cfg, patch || {});
    Core.FairPlay.mode = cfg.fairPlay;
    reviewState.myColor = cfg.selectedSide === "black" ? -1 : 1;
    lastSavedCfgJson = normalizeCfgJson(cfg);
    try {
      chrome.storage.local.set({ claudeSettings: cfg });
    } catch (_) {}
    HUD.syncSettingsUI(cfg);
    renderCurrentOverlay(false);
  }

  // ==========================================================================
  // Dedicated Search Worker Client with Transparent CSP Fallback + Batch Cancel
  // ==========================================================================
  function createWorkerClient() {
    let worker = null;
    let blobUrl = null;
    let workerBroken = false;
    let nextId = 1;
    const pending = new Map();
    const cancelledFallbackBatches = new Set();

    function initWorker() {
      if (worker || workerBroken) return worker;
      try {
        const urls = [
          chrome.runtime.getURL("engine/opening-book-data.js"),
          chrome.runtime.getURL("engine/claude-engine.js"),
          chrome.runtime.getURL("engine/claude-core.js"),
          chrome.runtime.getURL("engine/worker.js"),
        ];
        const bootstrap = `importScripts(${urls.map((u) => JSON.stringify(u)).join(",")});`;
        const blob = new Blob([bootstrap], { type: "application/javascript" });
        blobUrl = URL.createObjectURL(blob);
        worker = new Worker(blobUrl);

        worker.onmessage = (e) => {
          const msg = e && e.data;
          if (!msg || !msg.id) return;
          const entry = pending.get(msg.id);
          if (!entry) return;
          if (msg.type === "progress") {
            if (entry.onProgress) entry.onProgress(msg.data);
          } else if (msg.type === "result") {
            if (entry.timer) clearTimeout(entry.timer);
            pending.delete(msg.id);
            entry.resolve(msg.data);
          } else if (msg.type === "error") {
            if (entry.timer) clearTimeout(entry.timer);
            pending.delete(msg.id);
            entry.reject(new Error(msg.error || "Worker error"));
          }
        };

        worker.onerror = () => {
          workerBroken = true;
          const entries = Array.from(pending.values());
          pending.clear();
          try { worker.terminate(); } catch (_) {}
          worker = null;
          if (blobUrl) { try { URL.revokeObjectURL(blobUrl); } catch (_) {} blobUrl = null; }
          for (const entry of entries) {
            if (entry.timer) clearTimeout(entry.timer);
            runDirectFallback(entry.id, entry.type, entry.payload, entry.onProgress).then(entry.resolve, entry.reject);
          }
        };
      } catch (_) {
        workerBroken = true;
        worker = null;
      }
      return worker;
    }

    function runDirectFallback(id, type, payload, onProgress) {
      return new Promise((resolve, reject) => {
        setTimeout(() => {
          try {
            if (type === "analyze") {
              resolve(Core.analyzePosition(Object.assign({}, payload || {}, { onProgress })));
            } else if (type === "ponder") {
              resolve(Core.computePonderPremove(payload.fenOpponentTurn, payload.selectedSide, payload.options || {}));
            } else if (type === "revalidate") {
              resolve(Core.revalidatePremove(payload.fen, payload.premoveUci, payload.selectedSide, payload.options || {}));
            } else if (type === "cancelPonder") {
              resolve({ ok: true });
            } else if (type === "reviewLocal") {
              resolve(Core.ReviewHelpers.localEvalPosition(payload.fen, payload.onlyMoves || null, payload.evalOpts || { fast: true }));
            } else if (type === "reviewBatch") {
              const res = Core.ReviewHelpers.evalGameBatch(
                payload || {},
                (prog) => onProgress && onProgress(prog),
                () => cancelledFallbackBatches.has(id)
              );
              cancelledFallbackBatches.delete(id);
              resolve(res);
            } else if (type === "cancelBatch") {
              if (payload && payload.batchId != null) cancelledFallbackBatches.add(payload.batchId);
              resolve({ ok: true });
            } else if (type === "clearHash") {
              C1.clearHash();
              resolve({ ok: true });
            } else if (type === "selfTest") {
              resolve(Core.FairPlay.runSelfTest());
            } else {
              reject(new Error("Unknown fallback task: " + type));
            }
          } catch (err) {
            reject(err);
          }
        }, 4);
      });
    }

    function call(type, payload, onProgress, timeoutMs) {
      const id = nextId++;
      const w = initWorker();
      if (!w || workerBroken) {
        return { id, promise: runDirectFallback(id, type, payload, onProgress) };
      }
      const promise = new Promise((resolve, reject) => {
        const effectiveTimeout = typeof timeoutMs === "number"
          ? timeoutMs
          : (type === "analyze" ? 19000 : (type === "revalidate" || type === "reviewLocal" ? 8000 : 0));
        let timer = null;
        if (effectiveTimeout > 0) {
          timer = setTimeout(() => {
            const entry = pending.get(id);
            if (!entry) return;
            pending.delete(id);
            workerBroken = true;
            try { if (worker) worker.terminate(); } catch (_) {}
            worker = null;
            if (blobUrl) { try { URL.revokeObjectURL(blobUrl); } catch (_) {} blobUrl = null; }
            runDirectFallback(id, type, payload, onProgress).then(resolve, reject);
          }, effectiveTimeout);
        }
        pending.set(id, { id, resolve, reject, onProgress, type, payload, timer });
        try {
          w.postMessage({ id, type, payload });
        } catch (_) {
          if (timer) clearTimeout(timer);
          pending.delete(id);
          workerBroken = true;
          runDirectFallback(id, type, payload, onProgress).then(resolve, reject);
        }
      });
      return { id, promise };
    }

    function request(type, payload, onProgress, timeoutMs) {
      return call(type, payload, onProgress, timeoutMs).promise;
    }

    function cancelBatch(batchId) {
      if (batchId == null) return;
      cancelledFallbackBatches.add(batchId);
      if (worker && !workerBroken) {
        try { worker.postMessage({ id: nextId++, type: "cancelBatch", payload: { batchId } }); } catch (_) {}
      }
    }

    function cancelPonder() {
      if (worker && !workerBroken) {
        try { worker.postMessage({ id: nextId++, type: "cancelPonder" }); } catch (_) {}
      }
    }

    return { call, request, cancelBatch, cancelPonder };
  }

  const workerClient = createWorkerClient();
  let analyzeSerial = 0;
  let ponderSerial = 0;
  let premoveSerial = 0;

  // ==========================================================================
  // Cloud / Local Evaluation Helper (with caching & fast fallback)
  // ==========================================================================
  function sendBgMessage(msg) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(msg, (resp) => {
          if (chrome.runtime.lastError) resolve({ ok: false });
          else resolve(resp || { ok: false });
        });
      } catch (_) {
        resolve({ ok: false });
      }
    });
  }

  function parseCloudPayload(r) {
    if (!r || !r.ok || !r.data) return null;
    const d = r.data;
    if (Array.isArray(d.pvs) && d.pvs[0]) {
      const pv0 = d.pvs[0];
      const pv1 = d.pvs[1];
      const toApi = (pv) => {
        const movesArr = String(pv.moves || "").split(/\s+/).filter(Boolean);
        return {
          move: (movesArr[0] || "").toLowerCase(),
          mate: pv.mate != null ? Number(pv.mate) : undefined,
          centipawns: pv.cp != null ? Number(pv.cp) : undefined,
          pv: movesArr,
          source: r.provider || "Lichess Cloud",
        };
      };
      const primary = toApi(pv0);
      const secondWhiteCp = pv1 ? Core.ReviewHelpers.apiDataToWhiteScore(toApi(pv1)) : null;
      return { d0: primary, secondWhiteCp, backendLabel: r.provider || "Lichess Cloud" };
    }
    if (d.move || d.continuation || d.bestmove) {
      const bestUci = String(d.move || (d.bestmove ? String(d.bestmove).split(" ")[1] : "") || "").toLowerCase();
      const primary = {
        move: bestUci,
        mate: d.mate != null ? Number(d.mate) : undefined,
        centipawns: d.centipawns != null ? Number(d.centipawns) : (typeof d.evaluation === "number" ? Math.round(d.evaluation * 100) : undefined),
        eval: typeof d.eval === "number" ? d.eval : undefined,
        pv: typeof d.continuation === "string" ? d.continuation.split(" ") : (Array.isArray(d.continuationArr) ? d.continuationArr : [bestUci]),
        source: r.provider || "Stockfish API",
      };
      return { d0: primary, secondWhiteCp: null, backendLabel: r.provider || "Stockfish API" };
    }
    return null;
  }

  function lruGet(map, key) {
    if (!map.has(key)) return undefined;
    const val = map.get(key);
    map.delete(key);
    map.set(key, val);
    return val;
  }

  function lruSet(map, key, val, limit = MAX_LRU_CACHE) {
    if (map.has(key)) map.delete(key);
    map.set(key, val);
    while (map.size > limit) {
      const oldest = map.keys().next().value;
      if (oldest === undefined) break;
      map.delete(oldest);
    }
  }

  async function evaluateFenCloud(fen, sourcePref) {
    const cacheKey = `${fen}|${sourcePref}`;
    const cached = lruGet(liveReviewState.evalCache, cacheKey);
    if (cached) return cached;

    if (inFlightCloudFens.has(cacheKey)) {
      return inFlightCloudFens.get(cacheKey);
    }

    const tryBackend = async (backend) => {
      const r = await sendBgMessage({
        type: "CLAUDE_API_FETCH",
        payload: { backend, fen },
      });
      return parseCloudPayload(r);
    };

    const reqPromise = (async () => {
      let result = null;
      if (sourcePref === "Stockfish") result = await tryBackend("stockfish");
      else if (sourcePref === "Lichess") result = await tryBackend("lichess");
      else result = await tryBackend("auto");

      if (result) {
        lruSet(liveReviewState.evalCache, cacheKey, result);
      }
      return result;
    })();

    inFlightCloudFens.set(cacheKey, reqPromise);
    try {
      return await reqPromise;
    } finally {
      inFlightCloudFens.delete(cacheKey);
    }
  }

  // Strictly Stockfish / Lichess Cloud ONLY — zero fallback to Claude Local heuristics
  async function evaluateFenLiveStockfishOnly(fen) {
    const pref = cfg.reviewSource === "Lichess" ? "Lichess" : (cfg.reviewSource === "Stockfish" ? "Stockfish" : "Auto");
    return evaluateFenCloud(fen, pref);
  }

  async function updateLiveStockfishBar(fen) {
    if (!fen || !cfg.enabled) return;
    const mySerial = ++stockfishBarSerial;
    lastSfEval = { fen, whiteCp: lastSfEval.whiteCp, sourceLabel: lastSfEval.sourceLabel || "STOCKFISH", pending: true, unavailable: false };
    HUD.setStockfishEval(lastSfEval);
    renderCurrentOverlay(false);

    const res = await evaluateFenLiveStockfishOnly(fen);
    if (mySerial !== stockfishBarSerial || !lastSnap || lastSnap.fen !== fen) return;
    if (res && res.d0) {
      const whiteCp = Core.ReviewHelpers.apiDataToWhiteScore(res.d0);
      lastSfEval = { fen, whiteCp, sourceLabel: res.backendLabel || "STOCKFISH", pending: false, unavailable: false };
    } else {
      lastSfEval = { fen, whiteCp: lastSfEval.whiteCp, sourceLabel: "STOCKFISH", pending: false, unavailable: true };
    }
    HUD.setStockfishEval(lastSfEval);
    renderCurrentOverlay(false);
  }

  async function evaluateFenForReview(fen, sourcePref, onlyMoves) {
    const pref = sourcePref || "Auto";
    const cacheKey = `${fen}|${pref}|${onlyMoves ? onlyMoves.join(",") : ""}`;
    if (liveReviewState.evalCache.has(cacheKey)) {
      return liveReviewState.evalCache.get(cacheKey);
    }

    let result = null;
    if (!onlyMoves && pref !== "Local") {
      result = await evaluateFenCloud(fen, pref);
    }
    if (!result) {
      if (!onlyMoves && liveReviewState.localRawCache.has(fen)) {
        const raw = liveReviewState.localRawCache.get(fen);
        result = { d0: raw.primary, secondWhiteCp: raw.secondWhiteCp, backendLabel: "Claude 7.0 Local" };
      } else {
        const local = await workerClient.request("reviewLocal", { fen, onlyMoves: onlyMoves || null, evalOpts: { fast: true } });
        if (local && local.primary) {
          if (!onlyMoves) {
            if (liveReviewState.localRawCache.size > 400) liveReviewState.localRawCache.clear();
            liveReviewState.localRawCache.set(fen, local);
          }
          result = { d0: local.primary, secondWhiteCp: local.secondWhiteCp, backendLabel: "Claude 7.0 Local" };
        }
      }
    }

    if (result) {
      if (liveReviewState.evalCache.size > 400) liveReviewState.evalCache.clear();
      liveReviewState.evalCache.set(cacheKey, result);
    }
    return result;
  }

  // ==========================================================================
  // Safe Locked Move Execution & Autoplay Scheduler (Zero Duplicate Moves)
  // ==========================================================================
  function cancelAutoplay() {
    if (autoplayTimer) {
      clearTimeout(autoplayTimer);
      autoplayTimer = null;
    }
    autoplayKey = "";
  }

  function dispatchMoveLocked(uci, snap, tag, onDone) {
    if (!uci || !snap || !Adapter) return false;
    if (snap.nativePremove) {
      addLog(tag || "MOVE", `Deferred ${uci} — native board premove already present.`);
      return false;
    }

    const now = Date.now();
    if (executionLock.active && now < executionLock.untilMs) {
      addLog(tag || "MOVE", `Blocked ${uci} — move execution already in flight (${executionLock.uci}).`);
      return false;
    }

    const moveKey = `${snap.fen}|${snap.ply}`;
    if (submittedMoveKeys.has(moveKey)) {
      addLog(tag || "MOVE", `Blocked duplicate ${uci} for ply ${snap.ply}.`);
      return false;
    }

    const stateObj = Core.fenToBoardState(snap.fen);
    const legal = C1.legalMoves(snap.fen) || [];
    const normUci = stateObj ? Core.normalizeCastlingUci(stateObj.board, cfg.selectedSide, uci) : String(uci).toLowerCase();
    const execUci = legal.includes(normUci) ? normUci : (legal.includes(uci.toLowerCase()) ? uci.toLowerCase() : null);
    if (!execUci) {
      addLog(tag || "MOVE", `Cancelled ${uci} — not legal in current FEN.`);
      return false;
    }

    if (submittedMoveKeys.size > 120) submittedMoveKeys.clear();
    submittedMoveKeys.add(moveKey);

    executionLock = {
      active: true,
      fen: snap.fen,
      ply: snap.ply,
      uci: execUci,
      untilMs: now + 900,
    };

    const started = Adapter.executeMove(execUci, snap, (ok) => {
      if (!ok) {
        submittedMoveKeys.delete(moveKey);
      }
      if (executionLock.fen === snap.fen && executionLock.ply === snap.ply) {
        executionLock.active = false;
        executionLock.untilMs = 0;
      }
      if (onDone) onDone(ok);
      setTimeout(pollTick, 12);
    });

    if (!started) {
      submittedMoveKeys.delete(moveKey);
      executionLock.active = false;
      executionLock.untilMs = 0;
    }
    return started;
  }

  function computeAutoplayDelayMs(info) {
    let baseMs;
    if (cfg.autoplayDelayMode === "range" && cfg.autoplayVariation !== false) {
      const minMs = Math.max(80, Number(cfg.autoplayMinDelay) || 500);
      const maxMs = Math.max(minMs, Number(cfg.autoplayMaxDelay) || 2000);
      baseMs = minMs + Math.random() * (maxMs - minMs);
    } else {
      baseMs = Math.max(80, Number(cfg.autoplayFixedDelay) || 1000);
    }

    if (cfg.fairPlay !== "Off" && info && typeof info.fairPlayDelaySec === "number" && info.fairPlayDelaySec > 0) {
      baseMs = Math.max(baseMs, info.fairPlayDelaySec * 1000);
    }

    if (lastSnap) {
      const myClk = cfg.selectedSide === "white" ? lastSnap.whiteClock : lastSnap.blackClock;
      if (typeof myClk === "number" && myClk > 0 && myClk < 8) {
        baseMs = Math.min(baseMs, 220);
      }
    }
    return Math.round(baseMs);
  }

  function maybeScheduleAutoplay(fen, ply, candidates, info) {
    if (!cfg.enabled || !cfg.autoplayEnabled || !lastSnap) return;
    if (lastSnap.over || lastSnap.viewPly !== null) return;
    if (lastSnap.turn !== cfg.selectedSide) return;
    if (!committedAnalysis || !committedAnalysis.committed || committedAnalysis.fen !== fen) return;
    if (!candidates || candidates.length === 0) return;

    const chosen = candidates[0];
    if (!chosen || !chosen.uci) return;

    const key = `${fen}|${ply}|${chosen.uci}`;
    if (autoplayKey === key && autoplayTimer) return;
    if (submittedMoveKeys.has(`${fen}|${ply}`)) return;

    cancelAutoplay();
    autoplayKey = key;

    const delayMs = computeAutoplayDelayMs(info);
    HUD.setStatus(`Autoplay playing ${chosen.san} in ${(delayMs / 1000).toFixed(2)}s...`, Core.THEME.accent2);

    autoplayTimer = setTimeout(() => {
      autoplayTimer = null;
      const fresh = Adapter.getSnapshot(cfg.sideMode === "manual" ? cfg.selectedSide : null);
      if (!fresh || !cfg.enabled || !cfg.autoplayEnabled) return;
      if (fresh.fen !== fen || fresh.ply !== ply || fresh.turn !== cfg.selectedSide || fresh.over || fresh.viewPly !== null || fresh.dragging) {
        addLog("AUTOPLAY", `Aborted ${chosen.san} — board changed before execution`);
        return;
      }
      const ok = dispatchMoveLocked(chosen.uci, fresh, "AUTOPLAY", () => {
        HUD.setStatus(`Autoplay moved ${chosen.san}`, Core.THEME.success);
      });
      if (ok) {
        addLog("AUTOPLAY", `Executed ${chosen.san} (${chosen.uci}) in ${delayMs}ms`);
      }
    }, delayMs);
  }

  // ==========================================================================
  // Deterministic Analysis & Ponder/Premove Pipeline
  // ==========================================================================
  async function runAnalysis(manual = false) {
    const snap = Adapter.getSnapshot(cfg.sideMode === "manual" ? cfg.selectedSide : null) || lastSnap;
    if (!snap) {
      HUD.setStatus("No active Chess.com or Lichess board found.", Core.THEME.warning);
      return;
    }
    if (!cfg.enabled) {
      HUD.setStatus("Engine AI is currently OFF (toggle AI: ON).", Core.THEME.warning);
      return;
    }
    if (snap.over) {
      HUD.setStatus("Game over detected.", Core.THEME.muted);
      return;
    }
    if (snap.turn !== cfg.selectedSide && !manual) return;

    const targetFen = snap.fen;
    const targetPly = snap.ply;
    const mySerial = ++analyzeSerial;
    const myClock = cfg.selectedSide === "white" ? snap.whiteClock : snap.blackClock;
    const hasCommittedSameFen = !!(committedAnalysis && committedAnalysis.committed && committedAnalysis.fen === targetFen);

    // Bullet scramble ponder hit: reuse deep pondered plan immediately if style/safety match
    const ponderPlan = !manual && ponderState.plans ? ponderState.plans[targetFen] : null;
    if (
      ponderPlan &&
      ponderPlan.style === cfg.style &&
      ponderPlan.depth >= 5 &&
      myClock && myClock > 0 && myClock < 25 &&
      cfg.eloSkill === "Full" && cfg.fairPlay === "Off" && !cfg.multiArrowEnabled &&
      Array.isArray(ponderPlan.candidates) && ponderPlan.candidates.length > 0
    ) {
      const topP = ponderPlan.candidates[0];
      const stObjHit = Core.fenToBoardState(targetFen);
      const openInfoHit = stObjHit
        ? Core.detectOpeningInfo(stObjHit.board, cfg.selectedSide, targetFen, snap.ucis, topP, { gambit: ponderPlan.gambit })
        : { name: ponderPlan.opening || null, isGambit: false, openingTag: null };
      if (openInfoHit.name) currentOpeningInfo = openInfoHit;
      committedAnalysis = {
        fen: targetFen,
        turn: snap.turn,
        candidates: ponderPlan.candidates,
        previewIndex: 0,
        info: {
          depth: ponderPlan.depth,
          style: cfg.style,
          opening: openInfoHit.name || ponderPlan.opening || null,
          isGambit: openInfoHit.isGambit,
          openingTag: openInfoHit.openingTag,
          gambit: openInfoHit.activeGambit,
          ponderHit: true,
        },
        committed: true,
      };
      HUD.setCalculatingState({ calculating: false });
      HUD.updateCandidates({
        candidates: committedAnalysis.candidates,
        previewIndex: 0,
        selectedSide: cfg.selectedSide,
        info: committedAnalysis.info,
        thinking: false,
        committed: true,
      });
      if (committedAnalysis.info.opening) HUD.setOpening(committedAnalysis.info.opening, committedAnalysis.info.isGambit);
      HUD.setStatus(`FINALIZED (Ponder Hit): ${topP.san} (${topP.display}) • Depth ${ponderPlan.depth}`, Core.THEME.success);
      addLog("FINALIZED", `Ply ${targetPly} (${cfg.selectedSide}): ${topP.san} [${topP.uci}] (Ponder Hit D${ponderPlan.depth})`);
      renderCurrentOverlay(false);
      maybeScheduleAutoplay(targetFen, targetPly, committedAnalysis.candidates, committedAnalysis.info);
      return;
    }

    calculatingState = { active: true, fen: targetFen, depth: 0, serial: mySerial };
    HUD.setCalculatingState({ calculating: true, depth: 0, keepCommitted: hasCommittedSameFen });
    HUD.setStatus(`Calculating ${cfg.engineMode} (${cfg.style})...`, Core.THEME.accent2);

    try {
      const res = await workerClient.request("analyze", {
        fen: targetFen,
        side: cfg.selectedSide,
        mode: cfg.engineMode,
        style: cfg.style,
        eloSkill: cfg.eloSkill,
        fairPlay: cfg.fairPlay,
        allowGambitsAnyStyle: cfg.allowGambitsAnyStyle,
        bestMoveOnly: cfg.bestMoveOnly,
        requireMultiPV: cfg.multiArrowEnabled,
        skipDiagnostics: true,
        myClock,
        ply: targetPly,
        ucis: snap.ucis || [],
        openingPlan: gameOpeningPlan,
        useBook: true,
        alienGambits: true,
      }, (snapProg) => {
        // Strictly ignore stale worker callbacks; NEVER switch arrows mid-search
        if (mySerial !== analyzeSerial) return;
        if (!lastSnap || lastSnap.fen !== targetFen) return;
        const d = (snapProg && snapProg.depth) || 0;
        calculatingState.depth = d;
        HUD.setCalculatingState({
          calculating: true,
          depth: d,
          keepCommitted: !!(committedAnalysis && committedAnalysis.committed && committedAnalysis.fen === targetFen),
        });
      });

      // Strictly discard stale search completions from older FENs or superseded requests
      if (mySerial !== analyzeSerial) return;
      calculatingState.active = false;
      if (!lastSnap || lastSnap.fen !== targetFen) {
        HUD.setCalculatingState({ calculating: false });
        return;
      }

      if (!res || res.error) {
        HUD.setCalculatingState({ calculating: false });
        HUD.setStatus(res && res.error ? res.error : "Analysis error", Core.THEME.danger);
        return;
      }

      // Single atomic commit of finalized decision for targetFen
      committedAnalysis = {
        fen: targetFen,
        turn: snap.turn,
        candidates: res.candidates || [],
        previewIndex: 0,
        info: res.info || {},
        committed: true,
      };

      HUD.setCalculatingState({ calculating: false });
      HUD.updateCandidates({
        candidates: committedAnalysis.candidates,
        previewIndex: 0,
        selectedSide: cfg.selectedSide,
        info: committedAnalysis.info,
        thinking: false,
        committed: true,
      });
      if (res.threats) HUD.updateThreats(res.threats, cfg.selectedSide);
      if (res.info && res.info.opening) {
        currentOpeningInfo = {
          name: res.info.opening,
          isGambit: !!res.info.isGambit,
          openingTag: res.info.openingTag || null,
        };
        HUD.setOpening(res.info.opening, !!res.info.isGambit);
      }

      const top = committedAnalysis.candidates[0];
      const info = committedAnalysis.info;
      const npsTxt = info.nps ? ` • ${Math.round(info.nps / 1000)}k NPS` : "";
      const fpTxt = info.fairPlayHumanized ? " • FairPlay varied" : "";
      const eloTxt = (cfg.eloSkill !== "Full") ? ` • ELO ${cfg.eloSkill}` : "";
      const bookTxt = info.book ? "Book move" : `Depth ${info.depth || 0}${npsTxt}`;
      const statusMsg = top
        ? `FINALIZED: ${top.san} (${top.display}) • ${bookTxt}${eloTxt}${fpTxt}`
        : "No legal moves available.";

      HUD.setStatus(statusMsg, top ? Core.THEME.success : Core.THEME.warning);
      if (top) {
        addLog("FINALIZED", `Ply ${targetPly} (${cfg.selectedSide}): ${top.san} [${top.uci}] score=${Core.formatScoreCompact(top.score, cfg.selectedSide)} (${bookTxt})`);
      }

      renderCurrentOverlay(false);
      maybeScheduleAutoplay(targetFen, targetPly, committedAnalysis.candidates, committedAnalysis.info);
    } catch (err) {
      if (mySerial !== analyzeSerial) return;
      calculatingState.active = false;
      HUD.setCalculatingState({ calculating: false });
      HUD.setStatus("Analysis failed: " + String(err && err.message ? err.message : err), Core.THEME.danger);
    }
  }

  async function runPonder(fenOpponentTurn) {
    if (!cfg.enabled || (!cfg.ponderEnabled && !cfg.premoveEnabled)) return;
    if (ponderState.fenRequested === fenOpponentTurn) return;
    ponderState.fenRequested = fenOpponentTurn;
    const myPonder = ++ponderSerial;

    try {
      const res = await workerClient.request("ponder", {
        fenOpponentTurn,
        selectedSide: cfg.selectedSide,
        options: {
          style: cfg.style,
          openingPlan: gameOpeningPlan,
          requireMultiPV: cfg.multiArrowEnabled,
        },
      });
      if (myPonder !== ponderSerial || !res || res.preempted) return;
      if (!lastSnap || lastSnap.fen !== fenOpponentTurn || lastSnap.turn === cfg.selectedSide || lastSnap.over) return;

      // Replace plans cleanly with current turn's verified branch plans (bounded memory)
      ponderState.plans = res.plans || {};
      const pm = (cfg.premoveEnabled && res.premove)
        ? Object.assign({}, res.premove, { originFen: fenOpponentTurn })
        : null;
      ponderState.premove = pm;
      ponderState.activePremove = pm;
      if (pm) {
        addLog("PONDER", `Premove queued: ${pm.uci} [${pm.category || "VERIFIED"}] (${pm.confidence}%)${pm.reason ? " — " + pm.reason : ""}`);
        renderCurrentOverlay(false);
      }
    } catch (_) {}
  }

  async function handleArrivalPremove(snap, queuedPremove) {
    const myPmSerial = ++premoveSerial;
    const uci = queuedPremove && queuedPremove.uci;
    const targetFen = snap.fen;
    if (!uci || !queuedPremove.originFen || queuedPremove.originFen === targetFen) {
      if (cfg.autoAnalyze && lastSnap && lastSnap.fen === targetFen && lastSnap.turn === cfg.selectedSide && !lastSnap.over) {
        lastAutoSig = `${snap.fen}|${cfg.engineMode}|${cfg.style}|${cfg.eloSkill}|${cfg.fairPlay}|${cfg.allowGambitsAnyStyle}|${cfg.bestMoveOnly}|${cfg.selectedSide}`;
        runAnalysis(false);
      }
      return;
    }

    const fallbackToAnalysis = () => {
      if (cfg.autoAnalyze && lastSnap && lastSnap.fen === targetFen && lastSnap.turn === cfg.selectedSide && !lastSnap.over) {
        lastAutoSig = `${snap.fen}|${cfg.engineMode}|${cfg.style}|${cfg.eloSkill}|${cfg.fairPlay}|${cfg.allowGambitsAnyStyle}|${cfg.bestMoveOnly}|${cfg.selectedSide}`;
        runAnalysis(false);
      }
    };

    if (snap.nativePremove) {
      addLog("PREMOVE", `Skipped ${uci} — native ${snap.site} premove detected.`);
      fallbackToAnalysis();
      return;
    }

    const legal = C1.legalMoves(targetFen) || [];
    const stObj = Core.fenToBoardState(targetFen);
    const normUci = stObj ? Core.normalizeCastlingUci(stObj.board, cfg.selectedSide, uci) : String(uci).toLowerCase();
    const isLegal = legal.includes(normUci) || legal.includes(uci.toLowerCase());

    if (!isLegal) {
      HUD.setStatus(`Premove ${uci} CANCELLED — opponent made it illegal.`, Core.THEME.warning);
      addLog("PREMOVE", `Cancelled illegal premove ${uci}`);
      fallbackToAnalysis();
      return;
    }

    const canExecutePremove = !!(cfg.enabled && cfg.premoveEnabled && lastSnap && lastSnap.viewPly === null);

    // Fast path: if ponder already verified this exact arrival FEN & best move, execute immediately
    const hitPlan = ponderState.plans && ponderState.plans[targetFen];
    const hitTop = hitPlan && Array.isArray(hitPlan.candidates) && hitPlan.candidates[0];
    if (hitTop && hitTop.uci === normUci) {
      const msg = `Premove ${normUci} verified via Ponder Hit (SAFE).`;
      HUD.setStatus(msg, Core.THEME.success);
      addLog("PREMOVE", msg);
      if (canExecutePremove) {
        const fresh = Adapter.getSnapshot(cfg.sideMode === "manual" ? cfg.selectedSide : null) || lastSnap;
        if (fresh && fresh.fen === targetFen && fresh.turn === cfg.selectedSide && !fresh.over && !fresh.dragging) {
          const san = hitTop.san || C1.moveToSan(targetFen, normUci) || normUci;
          const ok = dispatchMoveLocked(normUci, fresh, "PREMOVE", (didRun) => {
            if (didRun) {
              HUD.setStatus(`Premove EXECUTED: ${san}`, Core.THEME.success);
            } else {
              fallbackToAnalysis();
            }
          });
          if (ok) {
            addLog("PREMOVE", `Executed premove ${san} (${normUci}) immediately!`);
            return;
          }
        }
      }
      fallbackToAnalysis();
      return;
    }

    const myClock = cfg.selectedSide === "white" ? snap.whiteClock : snap.blackClock;
    const isBullet = typeof myClock === "number" && myClock > 0 && myClock < 75;

    try {
      const res = await workerClient.request("revalidate", {
        fen: targetFen,
        premoveUci: normUci,
        selectedSide: cfg.selectedSide,
        options: { fast: isBullet },
      });
      if (myPmSerial !== premoveSerial || !res) return;
      if (!lastSnap || lastSnap.fen !== targetFen || lastSnap.turn !== cfg.selectedSide || lastSnap.over) return;

      const color = res.level === "success" ? Core.THEME.success : (res.level === "warning" ? Core.THEME.warning : Core.THEME.danger);
      HUD.setStatus(res.message, color);
      addLog("PREMOVE", res.message);

      if (res.status === "safe" && canExecutePremove) {
        const fresh = Adapter.getSnapshot(cfg.sideMode === "manual" ? cfg.selectedSide : null) || lastSnap;
        if (fresh && fresh.fen === targetFen && fresh.turn === cfg.selectedSide && !fresh.over && !fresh.dragging) {
          const san = C1.moveToSan(targetFen, normUci) || normUci;
          const ok = dispatchMoveLocked(normUci, fresh, "PREMOVE", (didRun) => {
            if (didRun) {
              HUD.setStatus(`Premove EXECUTED: ${san}`, Core.THEME.success);
            } else {
              fallbackToAnalysis();
            }
          });
          if (ok) {
            addLog("PREMOVE", `Executed premove ${san} (${normUci}) immediately!`);
            return;
          }
        }
      }
    } catch (_) {}

    fallbackToAnalysis();
  }

  // ==========================================================================
  // Live Review & Optimized Game Review Pipelines
  // ==========================================================================
  function drainLiveReviewQueue() {
    if (!cfg.liveReviewEnabled || !cfg.enabled) return;
    while (liveQueueState.active < liveQueueState.maxConcurrent && liveQueueState.queued.size > 0) {
      let bestJob = null;
      for (const job of liveQueueState.queued.values()) {
        if (!bestJob || job.priority > bestJob.priority) bestJob = job;
      }
      if (!bestJob) break;
      liveQueueState.queued.delete(bestJob.ply);
      liveQueueState.inFlight.add(bestJob.ply);
      liveQueueState.active++;
      const myGen = liveQueueState.gen;

      (async (item) => {
        try {
          if (myGen !== liveQueueState.gen || !cfg.liveReviewEnabled || !cfg.enabled) return;
          const built = Core.ReviewHelpers.buildPositions(item.startFen, item.ucis, item.sans);
          if (!built || built.fens.length <= item.ply) return;

          const ply = item.ply;
          const fenBefore = built.fens[ply - 1];
          const fenAfter = built.fens[ply];
          const legalBefore = built.legalCounts[ply - 1] || 0;
          const legalAfter = built.legalCounts[ply] || 0;
          const uci = item.ucis[ply - 1];
          const san = built.sans[ply - 1] || uci;
          const prevRec = ply >= 2 ? liveReviewState.recs[ply - 2] : null;

          if (item.isLatest) {
            HUD.updateLiveReviewStrip(true, null, `Stockfish evaluating ${san}...`);
          }

          const [beforeRes, afterRes] = await Promise.all([
            legalBefore > 1 ? evaluateFenLiveStockfishOnly(fenBefore) : Promise.resolve(null),
            (legalBefore > 1 && legalAfter > 0) ? evaluateFenLiveStockfishOnly(fenAfter) : Promise.resolve(null),
          ]);

          if (myGen !== liveQueueState.gen) return;
          if ((legalBefore > 1 && !beforeRes) || (legalBefore > 1 && legalAfter > 0 && !afterRes)) {
            if (item.isLatest) {
              HUD.updateLiveReviewStrip(true, null, `Live Review: Stockfish unavailable for ${san}`);
            }
            addLog("LIVE REVIEW", `Skipped ${san} — Stockfish/Lichess unavailable (no local fallback).`);
            return;
          }

          const rec = Core.ReviewHelpers.classifyPlyWithEvalData({
            ply,
            uci,
            fenBefore,
            fenAfter,
            legalBefore,
            legalAfter,
            prevRec,
            san,
            d0: beforeRes && beforeRes.d0,
            d1: afterRes ? afterRes.d0 : null,
            secondWhiteCp: beforeRes ? beforeRes.secondWhiteCp : null,
            backendLabel: (beforeRes && beforeRes.backendLabel) || "Stockfish API",
          });

          if (rec) {
            liveReviewState.recs[ply - 1] = rec;
            liveReviewState.lastEvaluatedPly = Math.max(liveReviewState.lastEvaluatedPly, ply);
            const clsStyle = Core.CLS_STYLES[rec.cls];
            const mNum = Math.floor((ply + 1) / 2);
            const prefix = ply % 2 === 1 ? `${mNum}. ` : `${mNum}... `;
            const txt = `${prefix}${rec.san} • ${clsStyle ? clsStyle.label : rec.cls} (${Core.ReviewHelpers.formatWhiteEval(rec.evalAfter)}) [${rec.source}]`;
            if (item.isLatest || ply >= (lastSnap ? lastSnap.ply : 0)) {
              HUD.updateLiveReviewStrip(true, rec, txt);
            }
            addLog("LIVE REVIEW", txt);

            if (lastSnap && ply === lastSnap.ply) {
              const isNewAnim = ply > liveReviewState.lastAnimatedPly && (rec.cls === "great" || rec.cls === "brilliant");
              if (isNewAnim) liveReviewState.lastAnimatedPly = ply;
              renderCurrentOverlay(isNewAnim);
            }
          }
        } finally {
          liveQueueState.inFlight.delete(item.ply);
          liveQueueState.active = Math.max(0, liveQueueState.active - 1);
          if (myGen === liveQueueState.gen && liveQueueState.queued.size > 0) {
            setTimeout(drainLiveReviewQueue, 0);
          }
        }
      })(bestJob);
    }
  }

  function enqueueLiveReview(snap) {
    if (!cfg.liveReviewEnabled || !cfg.enabled || !snap || !snap.ucis || snap.ply <= 0) return;
    const total = Math.min(snap.ply, snap.ucis.length);
    for (let p = 1; p <= total; p++) {
      if (liveReviewState.recs[p - 1] && liveReviewState.recs[p - 1].uci === snap.ucis[p - 1]) continue;
      if (liveQueueState.inFlight.has(p)) continue;
      const sanText = (snap.sans && snap.sans[p - 1]) || "";
      const isTactical = /[x+#=]/.test(sanText);
      const priority = (p === total ? 10000 : 0) + (isTactical ? 500 : 0) + p;
      liveQueueState.queued.set(p, {
        ply: p,
        ucis: snap.ucis.slice(0, p),
        sans: (snap.sans || []).slice(0, p),
        startFen: snap.startFen || Core.STD_START_FEN,
        isLatest: p === total,
        priority,
      });
    }
    drainLiveReviewQueue();
  }

  function stopActiveReview(statusMsg) {
    reviewToken++;
    reviewState.cancelFlag = true;
    reviewState.reviewing = false;
    if (activeReviewBatchId != null) {
      workerClient.cancelBatch(activeReviewBatchId);
      activeReviewBatchId = null;
    }
    if (statusMsg) reviewState.progressText = statusMsg;
    HUD.updateReviewUI(reviewState);
  }

  async function startFullGameReview() {
    if (reviewState.reviewing) {
      stopActiveReview("Review stopped.");
      return;
    }

    const snap = Adapter.getSnapshot(cfg.sideMode === "manual" ? cfg.selectedSide : null) || lastSnap;
    const ucis = (snap && snap.ucis && snap.ucis.length > 0) ? snap.ucis : reviewState.moves;
    const sans = (snap && snap.sans && snap.sans.length > 0) ? snap.sans : reviewState.sans;
    if (!ucis || ucis.length === 0) {
      reviewState.progressText = "No game moves recorded yet to review.";
      HUD.updateReviewUI(reviewState);
      return;
    }

    const startFen = (snap && snap.startFen) || Core.STD_START_FEN;
    const built = Core.ReviewHelpers.buildPositions(startFen, ucis, sans);
    if (!built) {
      reviewState.progressText = "Could not build move list for review.";
      HUD.updateReviewUI(reviewState);
      return;
    }

    const myToken = ++reviewToken;
    const total = ucis.length;

    reviewState = {
      reviewing: true,
      cancelFlag: false,
      moves: ucis.slice(),
      sans: built.sans,
      fens: built.fens,
      legalCounts: built.legalCounts,
      plies: new Array(total).fill(null),
      viewPly: total,
      myColor: cfg.selectedSide === "black" ? -1 : 1,
      backendUsed: Core.ReviewHelpers.sourceDisplayLabel(cfg.reviewSource),
      progressText: `Reviewing ${total} plies...`,
    };

    // Pre-seed any moves already graded by Live Review
    for (let i = 0; i < total; i++) {
      if (liveReviewState.recs[i] && liveReviewState.recs[i].uci === ucis[i]) {
        reviewState.plies[i] = liveReviewState.recs[i];
      }
    }

    HUD.selectTab("Review");
    HUD.updateReviewUI(reviewState);
    renderCurrentOverlay(false);

    const runLocalBatchForRemaining = async () => {
      if (myToken !== reviewToken || reviewState.cancelFlag) return;
      const cachedObj = {};
      for (const [kFen, val] of liveReviewState.localRawCache.entries()) {
        cachedObj[kFen] = val;
      }

      const task = workerClient.call(
        "reviewBatch",
        {
          startFen,
          ucis,
          sans: built.sans,
          cachedEvals: cachedObj,
          existingPlies: reviewState.plies,
        },
        (prog) => {
          if (myToken !== reviewToken || reviewState.cancelFlag || !prog) return;
          if (prog.beforeRes && prog.fenBefore) liveReviewState.localRawCache.set(prog.fenBefore, prog.beforeRes);
          if (prog.afterRes && prog.fenAfter) liveReviewState.localRawCache.set(prog.fenAfter, prog.afterRes);
          if (prog.rec) {
            reviewState.plies[prog.ply - 1] = prog.rec;
            reviewState.backendUsed = prog.rec.source || "Claude 7.0 Local";
          }
          reviewState.progressText = `Evaluated ${prog.ply} / ${total} (Claude 7.0 Local)...`;
          HUD.updateReviewUI(reviewState);
          if (reviewState.viewPly === prog.ply) renderCurrentOverlay(false);
        }
      );

      activeReviewBatchId = task.id;
      const res = await task.promise;
      if (activeReviewBatchId === task.id) activeReviewBatchId = null;
      if (myToken !== reviewToken || reviewState.cancelFlag || !res) return;

      if (Array.isArray(res.plies)) {
        for (let i = 0; i < total; i++) {
          if (res.plies[i]) reviewState.plies[i] = res.plies[i];
        }
      }
    };

    if (cfg.reviewSource === "Local") {
      await runLocalBatchForRemaining();
    } else {
      // Deduplicate unique FEN indices needed across all un-reviewed plies [0..total]
      const neededIdxSet = new Set();
      for (let ply = 1; ply <= total; ply++) {
        if (reviewState.plies[ply - 1]) continue;
        const lBefore = built.legalCounts[ply - 1] || 0;
        const lAfter = built.legalCounts[ply] || 0;
        if (lBefore > 1) {
          neededIdxSet.add(ply - 1);
          if (lAfter > 0) neededIdxSet.add(ply);
        }
      }

      const neededIndices = Array.from(neededIdxSet).sort((a, b) => a - b);
      const posResults = new Array(total + 1).fill(null);
      let cursor = 0;
      let consecutiveCloudFails = 0;
      let circuitTripped = false;
      let completedPos = 0;
      const totalUnique = neededIndices.length;

      const tryEmitReadyPlies = () => {
        for (let ply = 1; ply <= total; ply++) {
          if (reviewState.plies[ply - 1]) continue;
          const lBefore = built.legalCounts[ply - 1] || 0;
          const lAfter = built.legalCounts[ply] || 0;
          const bRes = posResults[ply - 1];
          const aRes = posResults[ply];
          const readyForced = lBefore <= 1;
          const readyMate = lBefore > 1 && bRes && lAfter === 0;
          const readyNormal = lBefore > 1 && bRes && lAfter > 0 && aRes;
          if (!readyForced && !readyMate && !readyNormal) continue;

          const prevRec = ply >= 2 ? reviewState.plies[ply - 2] : null;
          const rec = Core.ReviewHelpers.classifyPlyWithEvalData({
            ply,
            uci: ucis[ply - 1],
            fenBefore: built.fens[ply - 1],
            fenAfter: built.fens[ply],
            legalBefore: lBefore,
            legalAfter: lAfter,
            prevRec,
            san: built.sans[ply - 1],
            d0: bRes && bRes.d0,
            d1: aRes ? aRes.d0 : null,
            secondWhiteCp: bRes ? bRes.secondWhiteCp : null,
            backendLabel: (bRes && bRes.backendLabel) || "Cloud",
          });
          if (rec) {
            reviewState.plies[ply - 1] = rec;
            reviewState.backendUsed = rec.source || reviewState.backendUsed;
          }
        }
      };

      const workerLane = async () => {
        while (!circuitTripped && !reviewState.cancelFlag && myToken === reviewToken) {
          const i = cursor++;
          if (i >= neededIndices.length) return;
          const fenIdx = neededIndices[i];
          const fen = built.fens[fenIdx];
          const cRes = await evaluateFenCloud(fen, cfg.reviewSource);
          if (myToken !== reviewToken || reviewState.cancelFlag) return;

          if (cRes) {
            consecutiveCloudFails = 0;
            posResults[fenIdx] = cRes;
            completedPos++;
            tryEmitReadyPlies();
            reviewState.progressText = `Evaluated ${completedPos} / ${totalUnique} unique positions (${cRes.backendLabel})...`;
            HUD.updateReviewUI(reviewState);
          } else {
            consecutiveCloudFails++;
            if (consecutiveCloudFails >= 2) {
              circuitTripped = true;
              return;
            }
            const loc = await evaluateFenForReview(fen, "Local", null);
            if (loc) posResults[fenIdx] = loc;
            completedPos++;
            tryEmitReadyPlies();
            HUD.updateReviewUI(reviewState);
          }
        }
      };

      await Promise.all([workerLane(), workerLane(), workerLane(), workerLane()]);

      if (myToken === reviewToken && !reviewState.cancelFlag) {
        tryEmitReadyPlies();
        const hasMissing = reviewState.plies.some((p) => !p);
        if (hasMissing) {
          reviewState.progressText = "Finishing remaining positions with fast Local C7...";
          HUD.updateReviewUI(reviewState);
          await runLocalBatchForRemaining();
        }
      }
    }

    if (myToken !== reviewToken) return;
    reviewState.reviewing = false;
    if (!reviewState.cancelFlag) {
      reviewState.progressText = `Review complete (${total} plies • ${reviewState.backendUsed})`;
      addLog("REVIEW", reviewState.progressText);
    }
    HUD.updateReviewUI(reviewState);
    renderCurrentOverlay(false);
  }

  function stepReview(target) {
    const total = reviewState.moves.length;
    if (total === 0) return;
    let nextPly = reviewState.viewPly || 0;
    if (target === "first") nextPly = 0;
    else if (target === "prev") nextPly = Math.max(0, nextPly - 1);
    else if (target === "next") nextPly = Math.min(total, nextPly + 1);
    else if (target === "last") nextPly = total;
    else if (typeof target === "number") nextPly = Math.max(0, Math.min(total, target));

    reviewState.viewPly = nextPly;
    HUD.updateReviewUI(reviewState);
    renderCurrentOverlay(false);
  }

  // ==========================================================================
  // Overlay Rendering Coordinator (Strict Current-FEN Match Required)
  // ==========================================================================
  function renderCurrentOverlay(animateNew) {
    if (!lastSnap || !cfg.overlayEnabled || !cfg.enabled) {
      Overlay.clear();
      return;
    }

    if (activeTab === "Review" && reviewState.fens.length > 0) {
      const ply = Math.max(0, Math.min(reviewState.viewPly, reviewState.fens.length - 1));
      const fen = reviewState.fens[ply];
      const mvUci = ply >= 1 ? reviewState.moves[ply - 1] : null;
      const rec = ply >= 1 ? reviewState.plies[ply - 1] : null;
      Overlay.renderReviewBoard({
        rect: lastSnap.rect,
        flipped: lastSnap.flipped,
        fen,
        fromSq: mvUci ? mvUci.slice(0, 2) : null,
        toSq: mvUci ? mvUci.slice(2, 4) : null,
        rec,
      });
      Overlay.renderEvalBar({
        rect: lastSnap.rect,
        flipped: lastSnap.flipped,
        whiteCp: rec && typeof rec.evalAfter === "number" ? rec.evalAfter : 0,
        visible: true,
        sourceLabel: (rec && rec.source) || "SF",
      });
      return;
    }

    // Only draw move arrows if Claude 7 has COMMITTED a decision for this exact current FEN
    const isCommittedMatch = !!(committedAnalysis && committedAnalysis.committed && committedAnalysis.fen === lastSnap.fen);
    const candidates = isCommittedMatch ? committedAnalysis.candidates : [];
    const previewIndex = isCommittedMatch ? (committedAnalysis.previewIndex || 0) : 0;
    const openingTag = (isCommittedMatch && committedAnalysis.info && committedAnalysis.info.openingTag)
      ? committedAnalysis.info.openingTag
      : (currentOpeningInfo && currentOpeningInfo.openingTag ? currentOpeningInfo.openingTag : null);

    const activePm = (!lastSnap.over && lastSnap.viewPly === null && lastSnap.turn !== cfg.selectedSide && !lastSnap.nativePremove && cfg.enabled && cfg.premoveEnabled)
      ? (ponderState.activePremove || ponderState.premove)
      : null;
    const premove = (activePm && (!activePm.originFen || activePm.originFen === lastSnap.fen)) ? activePm : null;

    const liveRec = (cfg.liveReviewEnabled && lastSnap.ply >= 1 && liveReviewState.recs[lastSnap.ply - 1])
      ? liveReviewState.recs[lastSnap.ply - 1]
      : null;

    Overlay.renderLive({
      rect: lastSnap.rect,
      flipped: lastSnap.flipped,
      candidates,
      previewIndex,
      highlightsEnabled: cfg.highlightsEnabled,
      arrowEnabled: cfg.arrowEnabled,
      multiArrowEnabled: cfg.multiArrowEnabled,
      bestMoveOnly: cfg.bestMoveOnly,
      premove,
      openingTag,
      liveRec,
      animateNew: !!animateNew,
    });

    const sfForFen = lastSfEval && lastSfEval.fen === lastSnap.fen ? lastSfEval : null;
    const evalCp = (sfForFen && typeof sfForFen.whiteCp === "number")
      ? sfForFen.whiteCp
      : (liveRec && typeof liveRec.evalAfter === "number"
        ? liveRec.evalAfter
        : (typeof lastSfEval.whiteCp === "number" ? lastSfEval.whiteCp : 0));
    Overlay.renderEvalBar({
      rect: lastSnap.rect,
      flipped: lastSnap.flipped,
      whiteCp: evalCp,
      visible: true,
      sourceLabel: (sfForFen && sfForFen.sourceLabel) || lastSfEval.sourceLabel || "SF",
      pending: !!(sfForFen && sfForFen.pending),
      unavailable: !!(sfForFen && sfForFen.unavailable),
    });
  }

  // ==========================================================================
  // Game Reset & 55ms DOM Poll Loop
  // ==========================================================================
  function resetForNewGame(snap, reason) {
    cancelAutoplay();
    analyzeSerial++;
    ponderSerial++;
    premoveSerial++;
    stockfishBarSerial++;
    lastAutoSig = "";
    committedAnalysis = null;
    calculatingState = { active: false, fen: "", depth: 0, serial: analyzeSerial };
    ponderState = { fenRequested: "", plans: {}, premove: null, activePremove: null };
    executionLock = { active: false, fen: "", ply: -1, uci: "", untilMs: 0 };
    submittedMoveKeys.clear();
    if (Adapter && Adapter.resetReplayCache) Adapter.resetReplayCache();
    Overlay.clear();

    // Auto-detect side on every new game so previous game's color never leaks
    if (snap && snap.myColor) {
      cfg.sideMode = "auto";
      cfg.selectedSide = snap.myColor;
      lastSavedCfgJson = normalizeCfgJson(cfg);
      try { chrome.storage.local.set({ claudeSettings: cfg }); } catch (_) {}
    }
    gameOpeningPlan = Core.generateOpeningPlan(cfg.selectedSide, cfg.style);
    currentOpeningInfo = { name: "Starting Position", isGambit: false, openingTag: null };
    lastSfEval = { fen: "", whiteCp: null, sourceLabel: "STOCKFISH", pending: false, unavailable: false };

    liveQueueState.gen++;
    liveQueueState.queued.clear();
    liveQueueState.inFlight.clear();
    liveQueueState.active = 0;

    stopActiveReview("Finish or play a game, then press REVIEW GAME.");
    liveReviewState = {
      lastEvaluatedPly: 0,
      recs: [],
      lastAnimatedPly: 0,
      evalCache: liveReviewState.evalCache,
      localRawCache: liveReviewState.localRawCache,
    };
    reviewState = {
      reviewing: false,
      cancelFlag: false,
      moves: snap ? snap.ucis.slice() : [],
      sans: snap ? snap.sans.slice() : [],
      fens: [],
      legalCounts: [],
      plies: [],
      viewPly: 0,
      myColor: cfg.selectedSide === "black" ? -1 : 1,
      backendUsed: "Ready",
      progressText: "Finish or play a game, then press REVIEW GAME.",
    };

    workerClient.request("clearHash", {}).catch(() => {});
    HUD.syncSettingsUI(cfg);
    HUD.setOpening("Starting Position", false);
    HUD.setCalculatingState({ calculating: false });
    HUD.updateCandidates({ candidates: [], previewIndex: 0, selectedSide: cfg.selectedSide, info: {}, thinking: false, committed: false });
    HUD.updateLiveReviewStrip(cfg.liveReviewEnabled, null, "Live Review: waiting for moves...");
    HUD.updateReviewUI(reviewState);
    if (reason) addLog("SESSION", `${reason} • plan=${gameOpeningPlan}`);
  }

  function pollTick() {
    HUD.ensureMounted();
    const snap = Adapter.getSnapshot(cfg.sideMode === "manual" ? cfg.selectedSide : null);
    if (!snap) {
      if (lastSnap) {
        lastSnap = null;
        committedAnalysis = null;
        Overlay.clear();
        HUD.setOpening("waiting for Chess.com / Lichess board", false);
      }
      return;
    }

    // Ignore transient DOM frames while a piece is mid-drag (prevents phantom board-change triggers)
    if (snap.dragging) {
      return;
    }

    const rectSig = `${Math.round(snap.rect.left)}:${Math.round(snap.rect.top)}:${Math.round(snap.rect.width)}:${snap.flipped}`;
    const sessionChanged = snap.sessionId !== lastSessionId;
    const boardChanged = lastBoardEl !== null && snap.boardEl !== lastBoardEl;
    const curUci0 = snap.ucis && snap.ucis[0] ? snap.ucis[0] : "";
    const firstMoveChanged = lastPly >= 1 && snap.ply >= 1 && lastUci0 && curUci0 && curUci0 !== lastUci0;
    const overCleared = lastOver && !snap.over;
    const isStartPlacement = snap.pieceCount >= 30 && snap.placement === "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR";
    const gameRestarted =
      (lastPly > 0 && snap.ply === 0 && isStartPlacement) ||
      (lastPly > 1 && snap.ply <= 1 && snap.viewPly === null) ||
      firstMoveChanged ||
      overCleared;
    const nativePremoveChanged = snap.nativePremove !== lastNativePremove;
    lastNativePremove = snap.nativePremove;

    lastSnap = snap;

    if (sessionChanged || boardChanged || gameRestarted) {
      lastSessionId = snap.sessionId;
      lastBoardEl = snap.boardEl;
      lastUci0 = curUci0;
      lastOver = !!snap.over;
      lastFen = "";
      lastPly = snap.ply;
      resetForNewGame(snap, `Detected ${snap.site} game (${snap.myColor})`);
    } else {
      lastUci0 = curUci0 || lastUci0;
      lastOver = !!snap.over;
      // Early-ply side-orientation sync before moves progress
      if (cfg.sideMode === "auto" && cfg.selectedSide !== snap.myColor) {
        cfg.selectedSide = snap.myColor;
        reviewState.myColor = cfg.selectedSide === "black" ? -1 : 1;
        gameOpeningPlan = Core.generateOpeningPlan(cfg.selectedSide, cfg.style);
        ponderState = { fenRequested: "", plans: {}, premove: null, activePremove: null };
        committedAnalysis = null;
        analyzeSerial++;
        calculatingState.active = false;
        lastAutoSig = "";
        HUD.setCalculatingState({ calculating: false });
        HUD.syncSettingsUI(cfg);
        addLog("SESSION", `Auto-synced playing color to ${cfg.selectedSide.toUpperCase()} • plan=${gameOpeningPlan}`);
      }
    }

    // Immediately clear any stale board overlay the moment user places a native premove on opponent turn
    if (nativePremoveChanged && snap.nativePremove && snap.turn !== cfg.selectedSide) {
      committedAnalysis = null;
      Overlay.clear();
    }

    const fenChanged = snap.fen !== lastFen;
    let handledByPremove = false;

    if (fenChanged) {
      lastFen = snap.fen;
      lastPly = snap.ply;
      cancelAutoplay();
      executionLock.active = false;

      // Immediately clear outdated committed arrows & invalidate in-flight stale searches
      analyzeSerial++;
      committedAnalysis = null;
      calculatingState.active = false;
      HUD.setCalculatingState({ calculating: false });
      HUD.updateCandidates({ candidates: [], previewIndex: 0, selectedSide: cfg.selectedSide, info: {}, thinking: false, committed: false });

      // Sync review move buffers while playing
      if (!reviewState.reviewing && snap.ucis && snap.ucis.length > 0) {
        reviewState.moves = snap.ucis.slice();
        reviewState.sans = snap.sans.slice();
        if (activeTab === "Review") HUD.updateReviewUI(reviewState);
      }

      // Opening & Threats update once per new FEN (using actual played moves)
      const stateObj = Core.fenToBoardState(snap.fen);
      if (stateObj) {
        currentOpeningInfo = Core.detectOpeningInfo(stateObj.board, cfg.selectedSide, snap.fen, snap.ucis, null, null);
        HUD.setOpening(currentOpeningInfo.name, currentOpeningInfo.isGambit);
        HUD.updateThreats(Core.scanThreats(stateObj.board, cfg.selectedSide, stateObj), cfg.selectedSide);
      }

      // Trigger Live Review & asynchronous Stockfish Eval Bar on FEN change (never blocks move search)
      if (cfg.enabled) {
        updateLiveStockfishBar(snap.fen);
      }
      if (cfg.enabled && cfg.liveReviewEnabled && snap.ply >= 1) {
        enqueueLiveReview(snap);
      }

      // Opponent turn -> clear previous queued premove from older turn and ponder; My turn -> preempt ponder & execute queued premove
      if (snap.turn !== cfg.selectedSide && !snap.over && snap.viewPly === null) {
        ponderState.premove = null;
        ponderState.activePremove = null;
        runPonder(snap.fen);
      } else if (snap.turn === cfg.selectedSide && !snap.over && snap.viewPly === null) {
        workerClient.cancelPonder();
        ponderSerial++;
        const queued = ponderState.activePremove || ponderState.premove;
        ponderState.premove = null;
        ponderState.activePremove = null;
        if (queued && queued.uci && queued.originFen !== snap.fen && cfg.enabled && cfg.premoveEnabled) {
          handledByPremove = true;
          handleArrivalPremove(snap, queued);
        }
      }
    }

    // Trigger opponent-turn pondering/premove scanning if enabled mid-opponent-turn
    if (!fenChanged && cfg.enabled && (cfg.ponderEnabled || cfg.premoveEnabled) && snap.turn !== cfg.selectedSide && !snap.over && snap.viewPly === null && ponderState.fenRequested !== snap.fen) {
      runPonder(snap.fen);
    }

    if (fenChanged || rectSig !== lastRectSig || nativePremoveChanged) {
      lastRectSig = rectSig;
      renderCurrentOverlay(false);
    }

    // Turn-sync Auto Analysis (skipped if premove handler already took control of this FEN)
    if (!handledByPremove && cfg.enabled && cfg.autoAnalyze && snap.turn === cfg.selectedSide && !snap.over && snap.viewPly === null) {
      const autoSig = `${snap.fen}|${cfg.engineMode}|${cfg.style}|${cfg.eloSkill}|${cfg.fairPlay}|${cfg.allowGambitsAnyStyle}|${cfg.bestMoveOnly}|${cfg.selectedSide}`;
      if (autoSig !== lastAutoSig) {
        lastAutoSig = autoSig;
        runAnalysis(false);
      }
    }
  }

  // ==========================================================================
  // Clipboard Helper & HUD Handlers
  // ==========================================================================
  function copyTextToClipboard(txt) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(txt).catch(() => fallbackCopy(txt));
    }
    return Promise.resolve(fallbackCopy(txt));
  }

  function fallbackCopy(txt) {
    const ta = document.createElement("textarea");
    ta.value = txt;
    ta.style.cssText = "position:fixed;left:-9999px;top:-9999px;opacity:0;";
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand("copy"); } catch (_) {}
    ta.remove();
  }

  function cycleFrom(arr, cur) {
    const idx = arr.indexOf(cur);
    return arr[(idx + 1) % arr.length];
  }

  function mountEverything() {
    const hudHandlers = {
      onAnalyze: () => {
        lastAutoSig = "";
        runAnalysis(true);
      },
      onPreviewCandidate: (idx) => {
        if (!committedAnalysis || !committedAnalysis.candidates[idx]) return;
        committedAnalysis.previewIndex = idx;
        HUD.updateCandidates({
          candidates: committedAnalysis.candidates,
          previewIndex: idx,
          selectedSide: cfg.selectedSide,
          info: committedAnalysis.info,
          thinking: false,
          committed: true,
        });
        renderCurrentOverlay(false);
      },
      onToggleAI: () => {
        const next = !cfg.enabled;
        saveSettings({ enabled: next });
        if (!next) {
          cancelAutoplay();
          Overlay.clear();
          HUD.setStatus("Claude AI paused.", Core.THEME.warning);
        } else {
          lastAutoSig = "";
          HUD.setStatus("Claude AI active.", Core.THEME.success);
        }
      },
      onToggleSide: () => {
        const nextSide = cfg.selectedSide === "white" ? "black" : "white";
        lastAutoSig = "";
        ponderState.premove = null;
        ponderState.activePremove = null;
        gameOpeningPlan = Core.generateOpeningPlan(nextSide, cfg.style);
        saveSettings({ sideMode: "manual", selectedSide: nextSide });
        HUD.setStatus(`Playing color set to ${nextSide.toUpperCase()}.`, Core.THEME.accent2);
      },
      onCycleMode: () => {
        const nextMode = cycleFrom(Core.ENGINE_MODE_ORDER, cfg.engineMode);
        lastAutoSig = "";
        saveSettings({ engineMode: nextMode });
        HUD.setStatus(`Engine mode: ${nextMode}`, Core.THEME.accent);
      },
      onCycleStyle: () => {
        const nextStyle = cycleFrom(STYLES_ORDER, cfg.style);
        lastAutoSig = "";
        gameOpeningPlan = Core.generateOpeningPlan(cfg.selectedSide, nextStyle);
        saveSettings({ style: nextStyle });
        const desc = (C1.STYLE_INFO && C1.STYLE_INFO[nextStyle]) || nextStyle;
        HUD.setStatus(`Style: ${nextStyle} — ${desc}`, Core.THEME.accent);
      },
      onCycleElo: () => {
        const nextElo = cycleFrom(Core.ELO_SKILL_ORDER, cfg.eloSkill);
        const prof = Core.ELO_SKILL_PROFILES[nextElo];
        lastAutoSig = "";
        saveSettings({ eloSkill: nextElo });
        HUD.setStatus(`ELO Skill: ${nextElo} (${prof ? prof.estimated : ""})`, Core.THEME.accent2);
      },
      onToggleAuto: () => {
        const next = !cfg.autoAnalyze;
        lastAutoSig = "";
        saveSettings({ autoAnalyze: next });
        HUD.setStatus(next ? "Auto turn-sync ON." : "Auto turn-sync OFF.", next ? Core.THEME.success : Core.THEME.muted);
      },
      onToggleOverlay: () => {
        saveSettings({ overlayEnabled: !cfg.overlayEnabled });
      },
      onToggleHighlights: () => saveSettings({ highlightsEnabled: !cfg.highlightsEnabled }),
      onToggleArrows: () => saveSettings({ arrowEnabled: !cfg.arrowEnabled }),
      onToggleMultiArrows: () => saveSettings({ multiArrowEnabled: !cfg.multiArrowEnabled }),
      onToggleBestOnly: () => {
        lastAutoSig = "";
        saveSettings({ bestMoveOnly: !cfg.bestMoveOnly });
      },
      onTogglePonder: () => {
        const next = !cfg.ponderEnabled;
        ponderState.fenRequested = "";
        saveSettings({ ponderEnabled: next });
        HUD.setStatus(next ? "Opponent-turn pondering enabled." : "Pondering disabled.", Core.THEME.accent2);
      },
      onTogglePremove: () => {
        const next = !cfg.premoveEnabled;
        if (!next) {
          ponderState.premove = null;
          ponderState.activePremove = null;
          saveSettings({ premoveEnabled: false });
          HUD.setStatus("Smart Premoves disabled.", Core.THEME.muted);
        } else {
          ponderState.fenRequested = "";
          saveSettings({ premoveEnabled: true });
          HUD.setStatus(
            "Smart Premoves ON — selective Recaptures, Safe Captures, Development & Strategic moves.",
            Core.THEME.success
          );
        }
      },
      onNewGame: () => {
        resetForNewGame(lastSnap, "Manual New Game reset");
        HUD.setStatus("Engine memory & transposition table cleared.", Core.THEME.success);
      },
      onCopyLog: () => {
        const text = gameLog.length > 0 ? gameLog.join("\n") : "[Claude 7] No game log entries yet.";
        copyTextToClipboard(text).then(() => {
          HUD.setStatus(`Copied ${gameLog.length} log entries to clipboard.`, Core.THEME.success);
        });
        return text;
      },
      onClearLog: () => {
        gameLog.length = 0;
        HUD.setStatus("Game log cleared.", Core.THEME.muted);
      },
      onCycleFairPlay: () => {
        const next = cycleFrom(Core.FairPlay.modeOrder, cfg.fairPlay);
        lastAutoSig = "";
        saveSettings({ fairPlay: next });
        HUD.setStatus(`FairPlay pacing: ${next} (advisory-only).`, Core.THEME.accent2);
      },
      onToggleGambitsAny: () => {
        lastAutoSig = "";
        saveSettings({ allowGambitsAnyStyle: !cfg.allowGambitsAnyStyle });
      },
      onCycleReviewSource: () => {
        const next = cycleFrom(Core.ReviewHelpers.sourceOrder, cfg.reviewSource);
        saveSettings({ reviewSource: next });
        HUD.setStatus(`Review engine: ${Core.ReviewHelpers.sourceDisplayLabel(next)}`, Core.THEME.accent2);
      },
      onRunFairPlayTest: () => {
        workerClient.request("selfTest", {}).then((res) => {
          HUD.setStatus(res.summary, res.passed ? Core.THEME.success : Core.THEME.danger);
          addLog("FAIRPLAY TEST", res.summary);
        });
      },
      onToggleLiveReview: () => {
        const next = !cfg.liveReviewEnabled;
        saveSettings({ liveReviewEnabled: next });
        HUD.updateLiveReviewStrip(next, null, next ? "Live Review active." : "Live Review paused.");
      },
      onToggleAutoplay: () => {
        const next = !cfg.autoplayEnabled;
        if (!next) cancelAutoplay();
        saveSettings({ autoplayEnabled: next });
        HUD.setStatus(next ? "Autoplay execution ON." : "Autoplay execution OFF.", next ? Core.THEME.success : Core.THEME.muted);
      },
      onReviewStartStop: () => startFullGameReview(),
      onReviewStep: (target) => stepReview(target),
      onTabChange: (tabName) => {
        activeTab = tabName;
        renderCurrentOverlay(false);
      },
    };

    HUD.mount(hudHandlers);

    try {
      chrome.storage.local.get(["claudeSettings"], (res) => {
        cfg = Object.assign({}, DEFAULT_SETTINGS, (res && res.claudeSettings) || {});
        Core.FairPlay.mode = cfg.fairPlay;
        reviewState.myColor = cfg.selectedSide === "black" ? -1 : 1;
        HUD.syncSettingsUI(cfg);
        HUD.setVisible(cfg.hudVisible !== false);
        HUD.updateLiveReviewStrip(cfg.liveReviewEnabled, null, "Live Review: waiting for moves...");
      });

      chrome.storage.onChanged.addListener((changes, area) => {
        if (area === "local" && changes.claudeSettings && changes.claudeSettings.newValue) {
          const incoming = Object.assign({}, DEFAULT_SETTINGS, changes.claudeSettings.newValue);
          const incomingJson = normalizeCfgJson(incoming);
          if (incomingJson && incomingJson === lastSavedCfgJson) return;
          lastSavedCfgJson = incomingJson;
          const prevHud = cfg.hudVisible;
          cfg = incoming;
          Core.FairPlay.mode = cfg.fairPlay;
          reviewState.myColor = cfg.selectedSide === "black" ? -1 : 1;
          HUD.syncSettingsUI(cfg);
          if (prevHud !== cfg.hudVisible) HUD.setVisible(cfg.hudVisible !== false);
          if (!cfg.autoplayEnabled || !cfg.enabled) cancelAutoplay();
          if (!cfg.premoveEnabled) {
            ponderState.premove = null;
            ponderState.activePremove = null;
          }
          lastAutoSig = "";
          renderCurrentOverlay(false);
        }
      });
    } catch (_) {
      HUD.syncSettingsUI(cfg);
    }

    try {
      chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
        if (!msg || !msg.type) return false;
        if (msg.type === "CLAUDE_GET_HEALTH") {
          sendResponse(Adapter.getHealth());
          return false;
        }
        if (msg.type === "CLAUDE_GET_STATE") {
          const uiSnap = HUD.getUiSnapshot();
          const sum = Core.ReviewHelpers.summarise(reviewState.plies, reviewState.myColor || 1);
          sendResponse({
            ok: true,
            health: Adapter.getHealth(),
            cfg,
            ui: uiSnap,
            activeTab,
            reviewState: {
              reviewing: reviewState.reviewing,
              progressText: reviewState.progressText,
              backendUsed: reviewState.backendUsed,
              viewPly: reviewState.viewPly,
              myColor: reviewState.myColor,
              moves: reviewState.moves,
              sans: reviewState.sans,
              plies: reviewState.plies,
              summary: sum,
            },
            gameLogCount: gameLog.length,
          });
          return false;
        }
        if (msg.type === "CLAUDE_TOGGLE_HUD") {
          const next = typeof msg.visible === "boolean" ? msg.visible : !HUD.getState().visible;
          HUD.setVisible(next);
          saveSettings({ hudVisible: next });
          sendResponse({ ok: true, visible: next });
          return false;
        }
        if (msg.type === "CLAUDE_RUN_ANALYZE") {
          lastAutoSig = "";
          runAnalysis(true);
          sendResponse({ ok: true });
          return false;
        }
        if (msg.type === "CLAUDE_UPDATE_SETTINGS" && msg.patch) {
          saveSettings(msg.patch);
          sendResponse({ ok: true });
          return false;
        }
        if (msg.type === "CLAUDE_ACTION") {
          const a = msg.action;
          const v = msg.value;
          const map = {
            analyze: () => hudHandlers.onAnalyze(),
            previewCandidate: () => hudHandlers.onPreviewCandidate(Number(v) || 0),
            toggleAI: () => hudHandlers.onToggleAI(),
            toggleSide: () => hudHandlers.onToggleSide(),
            cycleMode: () => hudHandlers.onCycleMode(),
            cycleStyle: () => hudHandlers.onCycleStyle(),
            cycleElo: () => hudHandlers.onCycleElo(),
            toggleAuto: () => hudHandlers.onToggleAuto(),
            toggleOverlay: () => hudHandlers.onToggleOverlay(),
            toggleHighlights: () => hudHandlers.onToggleHighlights(),
            toggleArrows: () => hudHandlers.onToggleArrows(),
            toggleMultiArrows: () => hudHandlers.onToggleMultiArrows(),
            toggleBestOnly: () => hudHandlers.onToggleBestOnly(),
            togglePonder: () => hudHandlers.onTogglePonder(),
            togglePremove: () => hudHandlers.onTogglePremove(),
            newGame: () => hudHandlers.onNewGame(),
            clearLog: () => hudHandlers.onClearLog(),
            cycleFairPlay: () => hudHandlers.onCycleFairPlay(),
            toggleGambitsAny: () => hudHandlers.onToggleGambitsAny(),
            cycleReviewSource: () => hudHandlers.onCycleReviewSource(),
            runFairPlayTest: () => hudHandlers.onRunFairPlayTest(),
            toggleLiveReview: () => hudHandlers.onToggleLiveReview(),
            toggleAutoplay: () => hudHandlers.onToggleAutoplay(),
            reviewStartStop: () => hudHandlers.onReviewStartStop(),
            reviewStep: () => hudHandlers.onReviewStep(v),
            resetWindow: () => HUD.resetWindow(),
            selectTab: () => HUD.selectTab(v),
          };
          if (a === "copyLog") {
            const logText = hudHandlers.onCopyLog();
            sendResponse({ ok: true, logText });
            return false;
          }
          if (a === "toggleHud") {
            const next = typeof v === "boolean" ? v : !HUD.getState().visible;
            HUD.setVisible(next);
            saveSettings({ hudVisible: next });
            sendResponse({ ok: true, visible: next });
            return false;
          }
          if (map[a]) {
            map[a]();
            sendResponse({ ok: true, cfg });
            return false;
          }
          sendResponse({ ok: false, error: "Unknown action" });
          return false;
        }
        return false;
      });
    } catch (_) {}

    document.addEventListener("keydown", (e) => {
      const t = e.target;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      if (e.key === "h" || e.key === "H") {
        const next = !HUD.getState().visible;
        HUD.setVisible(next);
        saveSettings({ hudVisible: next });
      } else if (e.key === "g" || e.key === "G") {
        lastAutoSig = "";
        runAnalysis(true);
      } else if (activeTab === "Review" && reviewState.moves.length > 0) {
        if (e.key === "ArrowLeft") { e.preventDefault(); stepReview("prev"); }
        else if (e.key === "ArrowRight") { e.preventDefault(); stepReview("next"); }
        else if (e.key === "Home") { e.preventDefault(); stepReview("first"); }
        else if (e.key === "End") { e.preventDefault(); stepReview("last"); }
      }
    });

    addLog("BOOT", "Claude 7 (Speed & Strength) mounted (100% local MV3).");
    setInterval(pollTick, 55);
    setTimeout(pollTick, 90);
  }

  mountEverything();
})();
