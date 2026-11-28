// Claude 7 — Full 520x600 Roblox-Inspired Popup Cockpit Controller
"use strict";

(function () {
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

  const ENGINE_MODES = ["Instant", "Blitz", "Deep"];
  const STYLES = [
    "Normal", "Aggressive", "Defensive", "Passive",
    "Tal", "Kasparov", "Fischer", "Morphy",
    "Karpov", "Petrosian", "Capablanca", "Carlsen", "Alien",
  ];
  const ELO_SKILLS = ["Full", "Expert", "Advanced", "Intermediate", "Casual", "Beginner"];
  const FAIR_PLAY_MODES = ["Off", "Balanced", "Strict"];
  const REVIEW_SOURCES = ["Auto", "Stockfish", "Lichess", "Local"];

  const CLS_STYLES = {
    brilliant: { label: "Brilliant", short: "Brilliant", sym: "!!", color: "#1CC8B4" },
    great: { label: "Great Move", short: "Great", sym: "!", color: "#5B84B1" },
    best: { label: "Best", short: "Best", sym: "★", color: "#4AC688" },
    excellent: { label: "Excellent", short: "Excellent", sym: "✓", color: "#6ECF8D" },
    good: { label: "Good", short: "Good", sym: "✓", color: "#80BF7A" },
    book: { label: "Book", short: "Book", sym: "📖", color: "#B89A67" },
    inaccuracy: { label: "Inaccuracy", short: "Inacc.", sym: "?!", color: "#F0B84C" },
    mistake: { label: "Mistake", short: "Mistake", sym: "?", color: "#E68443" },
    miss: { label: "Miss", short: "Miss", sym: "✕", color: "#D9604B" },
    blunder: { label: "Blunder", short: "Blunder", sym: "??", color: "#E85A5A" },
  };

  const $ = (id) => document.getElementById(id);
  const els = {
    hdrHudBtn: $("hdr-hud-btn"),
    fpPill: $("fp-pill"),
    livePill: $("live-pill"),
    engPill: $("eng-pill"),
    tabBtns: Array.from(document.querySelectorAll(".tab-btn")),
    pages: {
      Analyze: $("page-Analyze"),
      Threats: $("page-Threats"),
      Review: $("page-Review"),
      Settings: $("page-Settings"),
    },
    aiBtn: $("ai-btn"),
    sideBtn: $("side-btn"),
    modeBtn: $("mode-btn"),
    autoBtn: $("auto-btn"),
    openingLbl: $("opening-lbl"),
    evalSrcBadge: $("eval-src-badge"),
    winPctLbl: $("win-pct-lbl"),
    evalText: $("eval-text"),
    evalFill: $("eval-fill"),
    evalMarker: $("eval-marker"),
    bestBadge: $("best-badge"),
    bestBadgeTxt: $("best-badge-txt"),
    bestMoveTxt: $("best-move-txt"),
    bestSanTxt: $("best-san-txt"),
    expectedReplyTxt: $("expected-reply-txt"),
    moveRows: Array.from(document.querySelectorAll(".move-row")),
    liveBadge: $("live-badge"),
    liveInfo: $("live-info"),
    analyzeBtn: $("analyze-btn"),
    checkStatusLbl: $("check-status-lbl"),
    hangBody: $("hang-body"),
    atkBody: $("atk-body"),
    capBody: $("cap-body"),
    tgtBody: $("tgt-body"),
    revStartBtn: $("rev-start-btn"),
    revSrcBtn: $("rev-src-btn"),
    revLiveBtn: $("rev-live-btn"),
    revStatusLbl: $("rev-status-lbl"),
    revAccLbl: $("rev-acc-lbl"),
    revCountsLbl: $("rev-counts-lbl"),
    revMoveTitle: $("rev-move-title"),
    revClsPill: $("rev-cls-pill"),
    revEvalLbl: $("rev-eval-lbl"),
    revSrcLine: $("rev-src-line"),
    revPlyLbl: $("rev-ply-lbl"),
    revFirstBtn: $("rev-first-btn"),
    revPrevBtn: $("rev-prev-btn"),
    revNextBtn: $("rev-next-btn"),
    revLastBtn: $("rev-last-btn"),
    revMovesScroll: $("rev-moves-scroll"),
    setSideBtn: $("set-side-btn"),
    setModeBtn: $("set-mode-btn"),
    setStyleBtn: $("set-style-btn"),
    setAutoBtn: $("set-auto-btn"),
    setEloBtn: $("set-elo-btn"),
    setHlBtn: $("set-hl-btn"),
    setArrowBtn: $("set-arrow-btn"),
    setMultiArrowBtn: $("set-multi-arrow-btn"),
    setResetWinBtn: $("set-reset-win-btn"),
    setBestOnlyBtn: $("set-best-only-btn"),
    setPonderBtn: $("set-ponder-btn"),
    setPremoveBtn: $("set-premove-btn"),
    setNewGameBtn: $("set-new-game-btn"),
    setCopyLogBtn: $("set-copy-log-btn"),
    setClearLogBtn: $("set-clear-log-btn"),
    setFairPlayBtn: $("set-fairplay-btn"),
    setGambitAnyBtn: $("set-gambit-any-btn"),
    setRevSrcBtn: $("set-rev-src-btn"),
    setFpTestBtn: $("set-fp-test-btn"),
    setLiveRevBtn: $("set-live-rev-btn"),
    setOverlayBtn: $("set-overlay-btn"),
    setHudBtn: $("set-hud-btn"),
    setAutoplayBtn: $("set-autoplay-btn"),
    autoplayControls: $("autoplay-controls"),
    delayModeSelect: $("delay-mode-select"),
    variationToggle: $("variation-toggle"),
    variationRow: $("variation-row"),
    rangeSliders: $("range-sliders"),
    fixedSlider: $("fixed-slider"),
    minDelayInput: $("min-delay-input"),
    maxDelayInput: $("max-delay-input"),
    fixedDelayInput: $("fixed-delay-input"),
    minDelayVal: $("min-delay-val"),
    maxDelayVal: $("max-delay-val"),
    fixedDelayVal: $("fixed-delay-val"),
    healthDot: $("health-dot"),
    footerStatus: $("footer-status"),
    copyLogFooterBtn: $("copy-log-footer-btn"),
  };

  let cfg = Object.assign({}, DEFAULT_SETTINGS);
  let activeTab = "Analyze";
  let connectedToBoardTab = false;
  let lastLocalStatus = null;

  function cycleFrom(arr, cur) {
    const idx = arr.indexOf(cur);
    return arr[(idx + 1) % arr.length];
  }

  function reviewSourceLabel(src) {
    if (src === "Stockfish") return "STOCKFISH";
    if (src === "Lichess") return "LICHESS CLOUD";
    if (src === "Local") return "LOCAL C7";
    return "AUTO (SF/LI)";
  }

  function formatScore(cp) {
    if (Math.abs(cp) >= 90000) {
      const m = Math.max(1, Math.round((100000 - Math.abs(cp)) / 2));
      return (cp > 0 ? "+M" : "-M") + m;
    }
    const p = cp / 100;
    if (Math.abs(p) < 0.08) return "EQUAL";
    return (p > 0 ? "+" : "") + p.toFixed(2);
  }

  function formatScoreCompact(whiteCp, side) {
    const rel = side === "black" ? -whiteCp : whiteCp;
    if (Math.abs(rel) >= 90000) {
      const m = Math.max(1, Math.round((100000 - Math.abs(rel)) / 2));
      return (rel > 0 ? "+M" : "-M") + m;
    }
    const p = rel / 100;
    return (p > 0 ? "+" : "") + p.toFixed(2);
  }

  function formatWhiteEval(whiteCp) {
    if (Math.abs(whiteCp) >= 90000) {
      const m = Math.max(1, Math.round((100000 - Math.abs(whiteCp)) / 2));
      return (whiteCp > 0 ? "+M" : "-M") + m;
    }
    const p = whiteCp / 100;
    return (p >= 0 ? "+" : "") + p.toFixed(2);
  }

  function winPct(whiteCp) {
    const clamped = Math.max(-1500, Math.min(1500, Number(whiteCp) || 0));
    return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * clamped)) - 1);
  }

  function selectTab(tabName) {
    activeTab = tabName;
    els.tabBtns.forEach((b) => b.classList.toggle("active", b.dataset.tab === tabName));
    for (const [k, page] of Object.entries(els.pages)) {
      page.classList.toggle("active", k === tabName);
    }
    if (connectedToBoardTab) {
      relayMessage({ type: "CLAUDE_ACTION", action: "selectTab", value: tabName });
    }
  }

  function relayMessage(payload, cb) {
    try {
      chrome.runtime.sendMessage({ type: "CLAUDE_RELAY_TO_ACTIVE_TAB", payload }, (resp) => {
        if (chrome.runtime.lastError) {
          if (cb) cb(null);
          return;
        }
        if (cb) cb(resp || null);
      });
    } catch (_) {
      if (cb) cb(null);
    }
  }

  function setFooterStatus(text, color = "#A8A199") {
    els.footerStatus.textContent = text;
    els.footerStatus.style.color = color;
  }

  function renderSettingsUI() {
    const hot = new Set(["Aggressive", "Tal", "Kasparov", "Morphy", "Alien"]);
    const solid = new Set(["Defensive", "Petrosian"]);
    const quiet = new Set(["Passive", "Karpov", "Capablanca"]);

    els.hdrHudBtn.textContent = cfg.hudVisible !== false ? "HUD: ON" : "HUD: OFF";
    els.hdrHudBtn.style.background = cfg.hudVisible !== false ? "#1C4838" : "#34303C";
    els.hdrHudBtn.style.color = cfg.hudVisible !== false ? "#4AC688" : "#A8A199";

    els.aiBtn.textContent = cfg.enabled ? "AI: ON" : "AI: OFF";
    els.aiBtn.style.background = cfg.enabled ? "#4AC688" : "#E85A5A";

    const isWhite = cfg.selectedSide === "white";
    els.sideBtn.textContent = isWhite ? "SIDE: WHITE" : "SIDE: BLACK";
    els.sideBtn.style.background = isWhite ? "#C4C8D8" : "#2C303E";
    els.sideBtn.style.color = isWhite ? "#1F2330" : "#F6F3EE";
    els.setSideBtn.textContent = isWhite ? "PLAYING COLOR: WHITE" : "PLAYING COLOR: BLACK";
    els.setSideBtn.style.background = els.sideBtn.style.background;
    els.setSideBtn.style.color = els.sideBtn.style.color;

    els.modeBtn.textContent = "MODE: " + String(cfg.engineMode).toUpperCase();
    els.modeBtn.style.background = "#D97757";
    els.setModeBtn.textContent = els.modeBtn.textContent;
    els.setModeBtn.style.background = "#D97757";

    els.autoBtn.textContent = cfg.autoAnalyze ? "AUTO: ON" : "AUTO: OFF";
    els.autoBtn.style.background = cfg.autoAnalyze ? "#4AC688" : "#26232C";
    els.setAutoBtn.textContent = els.autoBtn.textContent;
    els.setAutoBtn.style.background = els.autoBtn.style.background;

    els.setStyleBtn.textContent = "STYLE: " + String(cfg.style).toUpperCase();
    els.setStyleBtn.style.background = hot.has(cfg.style) ? "#E85A5A" : (solid.has(cfg.style) ? "#4AC688" : (quiet.has(cfg.style) ? "#F0B84C" : "#D97757"));

    els.setEloBtn.textContent = "ELO SKILL: " + String(cfg.eloSkill).toUpperCase();
    els.setEloBtn.style.background = cfg.eloSkill === "Full" ? "#4AC688" : ((cfg.eloSkill === "Expert" || cfg.eloSkill === "Advanced") ? "#7AA2F7" : (cfg.eloSkill === "Intermediate" ? "#D97757" : "#F0B84C"));

    els.setHlBtn.textContent = cfg.highlightsEnabled ? "SQUARE HIGHLIGHTS: ON" : "SQUARE HIGHLIGHTS: OFF";
    els.setHlBtn.style.background = cfg.highlightsEnabled ? "#4AC688" : "#26232C";
    els.setArrowBtn.textContent = cfg.arrowEnabled ? "MOVE ARROW: ON" : "MOVE ARROW: OFF";
    els.setArrowBtn.style.background = cfg.arrowEnabled ? "#4AC688" : "#26232C";
    els.setMultiArrowBtn.textContent = cfg.multiArrowEnabled ? "TOP 3 ARROWS: ON" : "TOP 3 ARROWS: OFF";
    els.setMultiArrowBtn.style.background = cfg.multiArrowEnabled ? "#4AC688" : "#26232C";

    els.setBestOnlyBtn.textContent = cfg.bestMoveOnly ? "BEST MOVE ONLY: ON" : "BEST MOVE ONLY: OFF";
    els.setBestOnlyBtn.style.background = cfg.bestMoveOnly ? "#4AC688" : "#26232C";
    els.setPonderBtn.textContent = cfg.ponderEnabled ? "PONDER: ON" : "PONDER: OFF";
    els.setPonderBtn.style.background = cfg.ponderEnabled ? "#4AC688" : "#26232C";

    const premoveOn = !!cfg.premoveEnabled;
    els.setPremoveBtn.textContent = premoveOn ? "PREMOVE: ON" : "PREMOVE: OFF";
    els.setPremoveBtn.style.background = premoveOn ? "#EC4038" : "#26232C";
    els.setPremoveBtn.style.opacity = "1";

    els.setFairPlayBtn.textContent = "FAIR PLAY: " + String(cfg.fairPlay).toUpperCase();
    els.setFairPlayBtn.style.background = cfg.fairPlay === "Off" ? "#26232C" : (cfg.fairPlay === "Balanced" ? "#7AA2F7" : "#F0B84C");

    els.setGambitAnyBtn.textContent = cfg.allowGambitsAnyStyle ? "GAMBITS (ANY STYLE): ON" : "GAMBITS (ANY STYLE): OFF";
    els.setGambitAnyBtn.style.background = cfg.allowGambitsAnyStyle ? "#4AC688" : "#26232C";

    const revLabel = reviewSourceLabel(cfg.reviewSource);
    els.setRevSrcBtn.textContent = "REVIEW: " + revLabel;
    els.setRevSrcBtn.style.background = cfg.reviewSource === "Local" ? "#34303C" : "#7AA2F7";
    els.revSrcBtn.textContent = "ENGINE: " + revLabel;
    els.revSrcBtn.style.background = els.setRevSrcBtn.style.background;

    els.setLiveRevBtn.textContent = cfg.liveReviewEnabled ? "LIVE REVIEW: ON" : "LIVE REVIEW: OFF";
    els.setLiveRevBtn.style.background = cfg.liveReviewEnabled ? "#4AC688" : "#26232C";
    els.revLiveBtn.textContent = cfg.liveReviewEnabled ? "LIVE: ON" : "LIVE: OFF";
    els.revLiveBtn.style.background = els.setLiveRevBtn.style.background;

    els.setOverlayBtn.textContent = cfg.overlayEnabled ? "BOARD OVERLAY: ON" : "BOARD OVERLAY: OFF";
    els.setOverlayBtn.style.background = cfg.overlayEnabled ? "#4AC688" : "#26232C";

    els.setHudBtn.textContent = cfg.hudVisible !== false ? "IN-PAGE HUD: ON" : "IN-PAGE HUD: OFF";
    els.setHudBtn.style.background = cfg.hudVisible !== false ? "#4AC688" : "#26232C";

    els.setAutoplayBtn.textContent = cfg.autoplayEnabled ? "AUTOPLAY EXECUTION: ON" : "AUTOPLAY EXECUTION: OFF";
    els.setAutoplayBtn.style.background = cfg.autoplayEnabled ? "#4AC688" : "#26232C";

    els.fpPill.textContent = "FP: " + String(cfg.fairPlay).toUpperCase();
    els.fpPill.style.background = cfg.fairPlay === "Off" ? "#222634" : (cfg.fairPlay === "Balanced" ? "#223E68" : "#5C441C");
    els.fpPill.style.color = cfg.fairPlay === "Off" ? "#A8A199" : "#F6F3EE";

    els.livePill.textContent = cfg.liveReviewEnabled ? "LIVE: ON" : "LIVE: OFF";
    els.livePill.style.background = cfg.liveReviewEnabled ? "#1C4838" : "#30262C";
    els.livePill.style.color = cfg.liveReviewEnabled ? "#4AC688" : "#A8A199";

    els.engPill.textContent = `${String(cfg.engineMode).toUpperCase()} • ${String(cfg.style).toUpperCase()}`;

    // Autoplay delay controls
    els.delayModeSelect.value = cfg.autoplayDelayMode || "range";
    els.variationToggle.checked = cfg.autoplayVariation !== false;
    const minMs = Number(cfg.autoplayMinDelay) || 500;
    const maxMs = Math.max(minMs, Number(cfg.autoplayMaxDelay) || 2000);
    const fixMs = Number(cfg.autoplayFixedDelay) || 1000;
    els.minDelayInput.value = String(minMs);
    els.maxDelayInput.value = String(maxMs);
    els.fixedDelayInput.value = String(fixMs);
    els.minDelayVal.textContent = `${minMs}ms`;
    els.maxDelayVal.textContent = `${maxMs}ms`;
    els.fixedDelayVal.textContent = `${fixMs}ms`;

    const isRange = (cfg.autoplayDelayMode || "range") === "range";
    els.variationRow.style.display = isRange ? "flex" : "none";
    els.rangeSliders.style.display = isRange && cfg.autoplayVariation !== false ? "block" : "none";
    els.fixedSlider.style.display = !isRange || cfg.autoplayVariation === false ? "block" : "none";
    els.autoplayControls.classList.toggle("disabled", !cfg.autoplayEnabled);
  }

  function renderEvalBar(whiteScore, sourceTag) {
    if (els.evalSrcBadge && sourceTag) {
      els.evalSrcBadge.textContent = sourceTag;
      const isSf = /stockfish|lichess|sf/i.test(sourceTag);
      els.evalSrcBadge.style.background = isSf ? "#1C4838" : "#26304C";
      els.evalSrcBadge.style.color = isSf ? "#4AC688" : "#7AA2F7";
    }
    const clampedScore = Math.max(-1100, Math.min(1100, Number(whiteScore) || 0));
    const ratio = Math.max(0.05, Math.min(0.95, 0.5 + clampedScore / 2200));
    els.evalFill.style.width = `${(ratio * 100).toFixed(1)}%`;
    els.evalMarker.style.left = `${((1 - ratio) * 100).toFixed(1)}%`;
    els.evalText.textContent = formatScore(whiteScore || 0);
    const wPct = Math.round(winPct(whiteScore || 0));
    els.winPctLbl.textContent = `W ${wPct}% | B ${100 - wPct}%`;
  }

  function renderRemoteUI(resp) {
    if (!resp || !resp.ok) return;
    if (resp.cfg) {
      cfg = Object.assign({}, DEFAULT_SETTINGS, resp.cfg);
      renderSettingsUI();
    }

    const h = resp.health || {};
    if (h.boardDetected) {
      els.healthDot.className = "dot ok";
    } else if (h.site === "chess.com" || h.site === "lichess.org") {
      els.healthDot.className = "dot warn";
    } else {
      els.healthDot.className = "dot warn";
    }

    const ui = resp.ui || {};
    els.openingLbl.textContent = "Opening: " + (ui.opening || "waiting for Chess.com / Lichess board");

    if (ui.statusText) {
      setFooterStatus(ui.statusText, ui.statusColor || "#A8A199");
    }

    // Calculating vs Committed Candidates
    const cp = ui.candidatesPayload || {};
    const list = cp.candidates || [];
    const idx = Math.max(0, Math.min(cp.previewIndex || 0, Math.max(0, list.length - 1)));
    const side = cp.selectedSide || cfg.selectedSide || "white";
    const info = cp.info || {};

    els.analyzeBtn.disabled = !!ui.calculating;
    els.analyzeBtn.textContent = ui.calculating
      ? (ui.calcDepth > 0 ? `CALCULATING D${ui.calcDepth}...` : "CALCULATING...")
      : "ANALYZE LIVE BOARD";

    if (ui.calculating && !ui.keepCommitted) {
      els.bestBadge.classList.add("calculating");
      els.bestBadgeTxt.textContent = ui.calcDepth > 0 ? `CALCULATING • DEPTH ${ui.calcDepth}` : "CALCULATING...";
      els.bestBadge.style.color = "#7AA2F7";
      els.bestMoveTxt.textContent = "Calculating...";
      els.bestSanTxt.textContent = "...";
      els.expectedReplyTxt.textContent = "Arrows will lock when decision finalizes";
      els.moveRows.forEach((row, i) => {
        row.classList.remove("selected", "first-idle");
        if (i === 0) {
          row.classList.add("first-idle");
          row.textContent = `1. Calculating${ui.calcDepth > 0 ? " (Depth " + ui.calcDepth + ")" : "..."}`;
        } else {
          row.textContent = `${i + 1}. Waiting for decision...`;
        }
      });
    } else {
      els.bestBadge.classList.toggle("calculating", !!ui.calculating);
      els.moveRows.forEach((row, i) => {
        const c = list[i];
        row.classList.remove("selected", "first-idle");
        if (!c) {
          row.textContent = `${i + 1}. No move available`;
          if (i === 0) row.classList.add("first-idle");
        } else {
          const evalStr = formatScoreCompact(c.score, side);
          row.innerHTML = `<span>${i + 1}. ${c.display} &nbsp; <b>${c.san}</b></span><span>${c.tag} &nbsp; ${evalStr}</span>`;
          if (i === idx) row.classList.add("selected");
        }
      });

      const sf = ui.stockfishEval || {};
      const sfScore = typeof sf.whiteCp === "number" ? sf.whiteCp : null;
      const sfTag = sf.sourceLabel && /lichess/i.test(sf.sourceLabel) ? "LICHESS SF" : "STOCKFISH";

      const best = list[idx];
      if (!best) {
        els.bestBadgeTxt.textContent = "READY";
        els.bestBadge.style.color = "#4AC688";
        els.bestMoveTxt.textContent = "-- → --";
        els.bestSanTxt.textContent = "--";
        els.expectedReplyTxt.textContent = "Expected reply: --";
        renderEvalBar(sfScore != null ? sfScore : (ui.evalWhiteScore || 0), sfScore != null ? sfTag : (ui.evalSource || "STOCKFISH"));
      } else {
        if (ui.calculating && ui.keepCommitted) {
          els.bestBadgeTxt.textContent = ui.calcDepth > 0 ? `RE-CALCULATING • DEPTH ${ui.calcDepth}` : "RE-CALCULATING...";
          els.bestBadge.style.color = "#7AA2F7";
        } else if (info.book) {
          els.bestBadgeTxt.textContent = "FINALIZED • BOOK MOVE";
          els.bestBadge.style.color = "#7AA2F7";
        } else if (best.eloSkill && best.eloSkill !== "Full") {
          els.bestBadgeTxt.textContent = "FINALIZED • ELO " + String(best.eloSkill).toUpperCase();
          els.bestBadge.style.color = "#F0B84C";
        } else {
          els.bestBadgeTxt.textContent = "FINALIZED • BEST MOVE";
          els.bestBadge.style.color = "#4AC688";
        }
        els.bestMoveTxt.textContent = best.display;
        els.bestSanTxt.textContent = best.san;
        els.expectedReplyTxt.textContent = best.replyDisplay
          ? `Expected reply: ${best.replyDisplay}  (${best.replySan || best.replyUci})`
          : "Expected reply: not reached at this depth";
        renderEvalBar(sfScore != null && !sf.unavailable ? sfScore : best.score, sfScore != null && !sf.unavailable ? sfTag : "CLAUDE 7");
      }
    }

    // Live Review Strip
    const lr = ui.liveReview || {};
    if (!cfg.liveReviewEnabled || lr.enabled === false) {
      els.liveBadge.textContent = "OFF";
      els.liveBadge.style.background = "#34303C";
      els.liveInfo.textContent = "Live Review is paused (enable in REVIEW or SETTINGS).";
    } else {
      const cls = lr.lastRec ? CLS_STYLES[lr.lastRec.cls] : null;
      els.liveBadge.textContent = (cls && cls.sym) || (cls ? cls.short.toUpperCase() : "LIVE");
      els.liveBadge.style.background = (cls && cls.color) || "#7AA2F7";
      els.liveInfo.textContent = lr.statusText || "Live Review: waiting for moves...";
    }

    // Threats Tab
    if (ui.threats) {
      const r = ui.threats;
      const tSide = ui.threatsSide || cfg.selectedSide || "white";
      const sum = (arr, empty) => {
        if (!arr || arr.length === 0) return empty;
        const lines = arr.slice(0, 4).map((x) => "• " + x.text);
        if (arr.length > 4) lines.push(`+ ${arr.length - 4} more`);
        return lines.join("\n");
      };
      els.checkStatusLbl.textContent = r.inCheck
        ? `${tSide.toUpperCase()} KING IS IN CHECK`
        : `${tSide.toUpperCase()} king is currently safe`;
      els.checkStatusLbl.style.color = r.inCheck ? "#E85A5A" : "#4AC688";
      els.hangBody.textContent = sum(r.hanging, "No hanging pieces detected.");
      els.atkBody.textContent = sum(r.attacked, "No pieces are currently attacked.");
      els.tgtBody.textContent = sum(r.targets, "No valuable target is directly attacked.");
      els.capBody.textContent = r.bestCaptureDisplay || "No legal capture is available.";
    }

    // Review Tab
    if (resp.reviewState) {
      const rs = resp.reviewState;
      els.revStartBtn.textContent = rs.reviewing ? "STOP REVIEW" : "REVIEW GAME";
      els.revStartBtn.style.background = rs.reviewing ? "#E85A5A" : "#D97757";
      els.revStatusLbl.textContent = rs.progressText || "Ready";

      const sum = rs.summary || {};
      const wStr = sum.whiteAcc != null ? sum.whiteAcc.toFixed(1) + "%" : "--%";
      const bStr = sum.blackAcc != null ? sum.blackAcc.toFixed(1) + "%" : "--%";
      els.revAccLbl.textContent = `White Accuracy: ${wStr}   •   Black Accuracy: ${bStr}`;
      const ca = sum.countsAll || {};
      els.revCountsLbl.textContent =
        `!! ${ca.brilliant || 0}  •  ! ${ca.great || 0}  •  ★ ${(ca.best || 0) + (ca.excellent || 0)}  •  ?! ${ca.inaccuracy || 0}  •  ? ${(ca.mistake || 0) + (ca.miss || 0)}  •  ?? ${ca.blunder || 0}`;

      const moves = rs.moves || [];
      const sans = rs.sans || [];
      const plies = rs.plies || [];
      const total = moves.length;
      const ply = Math.max(0, Math.min(rs.viewPly || 0, total));
      els.revPlyLbl.textContent = `Ply ${ply} / ${total}`;

      const rec = ply >= 1 ? plies[ply - 1] : null;
      if (ply === 0) {
        els.revMoveTitle.textContent = total > 0 ? "Starting Position" : "No game loaded";
        els.revClsPill.textContent = "START";
        els.revClsPill.style.background = "#26232C";
        els.revEvalLbl.textContent = "Eval: +0.00   •   Drop: 0.0%   •   Best: --";
        els.revSrcLine.textContent = `Engine: ${rs.backendUsed || "Ready"}   •   Step with > or move list`;
      } else {
        const san = (rec && rec.san) || sans[ply - 1] || moves[ply - 1] || "--";
        const mNum = Math.floor((ply + 1) / 2);
        const prefix = ply % 2 === 1 ? `${mNum}. ` : `${mNum}... `;
        const clsStyle = rec ? CLS_STYLES[rec.cls] : null;
        els.revMoveTitle.textContent = prefix + san + (clsStyle && clsStyle.sym ? "  " + clsStyle.sym : "");
        els.revClsPill.textContent = clsStyle ? clsStyle.label.toUpperCase() : "PENDING";
        els.revClsPill.style.background = clsStyle ? clsStyle.color : "#26232C";
        if (rec) {
          const bestDisp = rec.bestUci && rec.bestUci.length >= 4 ? `${rec.bestUci.slice(0, 2)}->${rec.bestUci.slice(2, 4)}` : "--";
          els.revEvalLbl.textContent = `Eval: ${formatWhiteEval(rec.evalAfter)}   •   Drop: ${(rec.drop || 0).toFixed(1)}%   •   Best: ${bestDisp}`;
          els.revSrcLine.textContent = `Engine: ${rec.source || rs.backendUsed}   •   Move ${ply} of ${total}`;
        } else {
          els.revEvalLbl.textContent = rs.reviewing ? "Evaluating move..." : "Press REVIEW GAME to evaluate";
          els.revSrcLine.textContent = `Move ${ply} of ${total}`;
        }
      }

      const prevScroll = els.revMovesScroll.scrollTop;
      if (els.revMovesScroll.children.length !== total) {
        els.revMovesScroll.innerHTML = "";
        for (let i = 1; i <= total; i++) {
          const item = document.createElement("button");
          item.className = "review-item";
          item.dataset.ply = String(i);
          item.addEventListener("click", () => dispatchAction("reviewStep", i));
          els.revMovesScroll.appendChild(item);
        }
      }
      for (let i = 1; i <= total; i++) {
        const item = els.revMovesScroll.children[i - 1];
        if (!item) continue;
        const r = plies[i - 1];
        const sInfo = r ? CLS_STYLES[r.cls] : null;
        const mNum = Math.floor((i + 1) / 2);
        const mPref = i % 2 === 1 ? `${mNum}. ` : `${mNum}... `;
        const mSan = (r && r.san) || sans[i - 1] || moves[i - 1] || "--";
        const tag = sInfo ? `[${sInfo.short}${sInfo.sym ? " " + sInfo.sym : ""}]` : "[pending]";
        const ev = r ? formatWhiteEval(r.evalAfter) : "";
        const rowSig = `${mPref}${mSan}|${tag}|${ev}|${i === ply}|${sInfo ? sInfo.color : ""}`;
        if (item.dataset.sig !== rowSig) {
          item.dataset.sig = rowSig;
          item.className = "review-item" + (i === ply ? " active" : "");
          item.style.color = (sInfo && r && (r.cls === "brilliant" || r.cls === "great" || r.cls === "blunder" || r.cls === "mistake"))
            ? sInfo.color
            : "";
          item.innerHTML = `<span>${mPref}${mSan} &nbsp; ${tag}</span><span>${ev}</span>`;
        }
      }
      els.revMovesScroll.scrollTop = prevScroll;
    }
  }

  function savePatchLocal(patch, localStatusText) {
    cfg = Object.assign({}, cfg, patch);
    renderSettingsUI();
    try { chrome.storage.local.set({ claudeSettings: cfg }); } catch (_) {}
    if (localStatusText) {
      lastLocalStatus = localStatusText;
      setFooterStatus(localStatusText, "#4AC688");
    }
  }

  function dispatchAction(action, value) {
    if (connectedToBoardTab) {
      relayMessage({ type: "CLAUDE_ACTION", action, value }, (resp) => {
        if (resp && resp.ok) {
          if (action === "copyLog" && resp.logText && navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(resp.logText).catch(() => {});
          }
          pollActiveTab();
        }
      });
      return;
    }

    // Offline / non-board fallback: still apply settings cleanly in chrome.storage.local
    const offlineMap = {
      toggleAI: () => savePatchLocal({ enabled: !cfg.enabled }, !cfg.enabled ? "Claude AI active." : "Claude AI paused."),
      toggleSide: () => {
        const nextSide = cfg.selectedSide === "white" ? "black" : "white";
        savePatchLocal({ sideMode: "manual", selectedSide: nextSide }, `Playing color set to ${nextSide.toUpperCase()}.`);
      },
      cycleMode: () => {
        const next = cycleFrom(ENGINE_MODES, cfg.engineMode);
        savePatchLocal({ engineMode: next }, `Engine mode: ${next}`);
      },
      cycleStyle: () => {
        const next = cycleFrom(STYLES, cfg.style);
        savePatchLocal({ style: next }, `Style set to ${next}`);
      },
      cycleElo: () => {
        const next = cycleFrom(ELO_SKILLS, cfg.eloSkill);
        savePatchLocal({ eloSkill: next }, `ELO Skill set to ${next}`);
      },
      toggleAuto: () => savePatchLocal({ autoAnalyze: !cfg.autoAnalyze }, `Auto turn-sync ${!cfg.autoAnalyze ? "ON" : "OFF"}.`),
      toggleOverlay: () => savePatchLocal({ overlayEnabled: !cfg.overlayEnabled }, `Board overlay ${!cfg.overlayEnabled ? "ON" : "OFF"}.`),
      toggleHighlights: () => savePatchLocal({ highlightsEnabled: !cfg.highlightsEnabled }),
      toggleArrows: () => savePatchLocal({ arrowEnabled: !cfg.arrowEnabled }),
      toggleMultiArrows: () => savePatchLocal({ multiArrowEnabled: !cfg.multiArrowEnabled }),
      toggleBestOnly: () => savePatchLocal({ bestMoveOnly: !cfg.bestMoveOnly }),
      togglePonder: () => {
        const next = !cfg.ponderEnabled;
        savePatchLocal({ ponderEnabled: next }, next ? "Pondering enabled." : "Pondering disabled.");
      },
      togglePremove: () => {
        const next = !cfg.premoveEnabled;
        if (!next) {
          savePatchLocal({ premoveEnabled: false }, "Smart Premoves disabled.");
        } else {
          savePatchLocal({ premoveEnabled: true }, "Smart Premoves ON — verified Forced Mates, Recaptures, Forced Replies & Book lines.");
        }
      },
      cycleFairPlay: () => {
        const next = cycleFrom(FAIR_PLAY_MODES, cfg.fairPlay);
        savePatchLocal({ fairPlay: next }, `FairPlay pacing: ${next}`);
      },
      toggleGambitsAny: () => savePatchLocal({ allowGambitsAnyStyle: !cfg.allowGambitsAnyStyle }),
      cycleReviewSource: () => {
        const next = cycleFrom(REVIEW_SOURCES, cfg.reviewSource);
        savePatchLocal({ reviewSource: next }, `Review engine: ${reviewSourceLabel(next)}`);
      },
      toggleLiveReview: () => savePatchLocal({ liveReviewEnabled: !cfg.liveReviewEnabled }),
      toggleAutoplay: () => savePatchLocal({ autoplayEnabled: !cfg.autoplayEnabled }, `Autoplay execution ${!cfg.autoplayEnabled ? "ON" : "OFF"}.`),
      toggleHud: () => savePatchLocal({ hudVisible: cfg.hudVisible === false }, `In-page HUD ${cfg.hudVisible === false ? "shown" : "hidden"}.`),
    };
    if (offlineMap[action]) {
      offlineMap[action]();
    } else {
      setFooterStatus("Open a Chess.com or Lichess game tab to run live board actions.", "#F0B84C");
    }
  }

  function pollActiveTab() {
    relayMessage({ type: "CLAUDE_GET_STATE" }, (resp) => {
      if (resp && resp.ok) {
        connectedToBoardTab = true;
        renderRemoteUI(resp);
      } else {
        connectedToBoardTab = false;
        els.healthDot.className = "dot warn";
        if (!lastLocalStatus) {
          setFooterStatus("Open Chess.com or Lichess tab — settings still save automatically.", "#A8A199");
        }
      }
    });
  }

  // Tab bindings
  els.tabBtns.forEach((btn) => {
    btn.addEventListener("click", () => selectTab(btn.dataset.tab));
  });

  // Analyze page bindings
  els.aiBtn.addEventListener("click", () => dispatchAction("toggleAI"));
  els.sideBtn.addEventListener("click", () => dispatchAction("toggleSide"));
  els.modeBtn.addEventListener("click", () => dispatchAction("cycleMode"));
  els.autoBtn.addEventListener("click", () => dispatchAction("toggleAuto"));
  els.analyzeBtn.addEventListener("click", () => dispatchAction("analyze"));
  els.moveRows.forEach((row) => {
    row.addEventListener("click", () => dispatchAction("previewCandidate", Number(row.dataset.cand) || 0));
  });

  // Review page bindings
  els.revStartBtn.addEventListener("click", () => dispatchAction("reviewStartStop"));
  els.revSrcBtn.addEventListener("click", () => dispatchAction("cycleReviewSource"));
  els.revLiveBtn.addEventListener("click", () => dispatchAction("toggleLiveReview"));
  els.revFirstBtn.addEventListener("click", () => dispatchAction("reviewStep", "first"));
  els.revPrevBtn.addEventListener("click", () => dispatchAction("reviewStep", "prev"));
  els.revNextBtn.addEventListener("click", () => dispatchAction("reviewStep", "next"));
  els.revLastBtn.addEventListener("click", () => dispatchAction("reviewStep", "last"));

  // Settings grid bindings (all 22 Hub Settings controls)
  els.setSideBtn.addEventListener("click", () => dispatchAction("toggleSide"));
  els.setModeBtn.addEventListener("click", () => dispatchAction("cycleMode"));
  els.setStyleBtn.addEventListener("click", () => dispatchAction("cycleStyle"));
  els.setAutoBtn.addEventListener("click", () => dispatchAction("toggleAuto"));
  els.setEloBtn.addEventListener("click", () => dispatchAction("cycleElo"));
  els.setHlBtn.addEventListener("click", () => dispatchAction("toggleHighlights"));
  els.setArrowBtn.addEventListener("click", () => dispatchAction("toggleArrows"));
  els.setMultiArrowBtn.addEventListener("click", () => dispatchAction("toggleMultiArrows"));
  els.setResetWinBtn.addEventListener("click", () => dispatchAction("resetWindow"));
  els.setBestOnlyBtn.addEventListener("click", () => dispatchAction("toggleBestOnly"));
  els.setPonderBtn.addEventListener("click", () => dispatchAction("togglePonder"));
  els.setPremoveBtn.addEventListener("click", () => dispatchAction("togglePremove"));
  els.setNewGameBtn.addEventListener("click", () => dispatchAction("newGame"));
  els.setCopyLogBtn.addEventListener("click", () => dispatchAction("copyLog"));
  els.copyLogFooterBtn.addEventListener("click", () => dispatchAction("copyLog"));
  els.setClearLogBtn.addEventListener("click", () => dispatchAction("clearLog"));
  els.setFairPlayBtn.addEventListener("click", () => dispatchAction("cycleFairPlay"));
  els.setGambitAnyBtn.addEventListener("click", () => dispatchAction("toggleGambitsAny"));
  els.setRevSrcBtn.addEventListener("click", () => dispatchAction("cycleReviewSource"));
  els.setFpTestBtn.addEventListener("click", () => dispatchAction("runFairPlayTest"));
  els.setLiveRevBtn.addEventListener("click", () => dispatchAction("toggleLiveReview"));
  els.setOverlayBtn.addEventListener("click", () => dispatchAction("toggleOverlay"));
  els.setHudBtn.addEventListener("click", () => dispatchAction("toggleHud"));
  els.hdrHudBtn.addEventListener("click", () => dispatchAction("toggleHud"));
  els.setAutoplayBtn.addEventListener("click", () => dispatchAction("toggleAutoplay"));

  // Autoplay delay controls
  els.delayModeSelect.addEventListener("change", () => savePatchLocal({ autoplayDelayMode: els.delayModeSelect.value }));
  els.variationToggle.addEventListener("change", () => savePatchLocal({ autoplayVariation: els.variationToggle.checked }));
  els.minDelayInput.addEventListener("input", () => {
    const v = Number(els.minDelayInput.value);
    const maxV = Math.max(v, Number(els.maxDelayInput.value));
    savePatchLocal({ autoplayMinDelay: v, autoplayMaxDelay: maxV });
  });
  els.maxDelayInput.addEventListener("input", () => {
    const v = Number(els.maxDelayInput.value);
    const minV = Math.min(v, Number(els.minDelayInput.value));
    savePatchLocal({ autoplayMinDelay: minV, autoplayMaxDelay: v });
  });
  els.fixedDelayInput.addEventListener("input", () => {
    savePatchLocal({ autoplayFixedDelay: Number(els.fixedDelayInput.value) });
  });

  // Boot
  try {
    chrome.storage.local.get(["claudeSettings"], (res) => {
      cfg = Object.assign({}, DEFAULT_SETTINGS, (res && res.claudeSettings) || {});
      renderSettingsUI();
      pollActiveTab();
    });
  } catch (_) {
    renderSettingsUI();
  }

  setInterval(pollActiveTab, 350);
})();
