// Claude 7 — Dark-Glass Cockpit HUD (Shadow DOM)
// Faithful recreation of the Claude5_RoChess GUI for Chess.com & Lichess
(function (root) {
  "use strict";

  let hostEl = null;
  let shadow = null;
  let els = {};
  let handlers = {};

  let state = {
    visible: true,
    collapsed: false,
    activeTab: "Analyze",
    x: null,
    y: null,
    scale: 0.92,
  };

  function buildStyles() {
    return `
      :host { all: initial; }
      * {
        box-sizing: border-box;
        font-family: 'Plus Jakarta Sans', 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
        user-select: none;
      }
      .launcher {
        position: fixed; right: 18px; bottom: 18px; width: 52px; height: 52px;
        border-radius: 17px; background: #D97757; color: #F6F3EE;
        border: 1px solid rgba(255,255,255,0.16);
        box-shadow: 0 12px 30px rgba(0,0,0,0.45);
        font-size: 24px; cursor: pointer; display: none;
        align-items: center; justify-content: center; z-index: 2147483646;
        transition: transform 0.16s ease, filter 0.15s ease;
      }
      .launcher:hover { transform: translateY(-2px); filter: brightness(1.08); }
      .hub {
        position: fixed; width: 520px; height: 600px; display: flex; flex-direction: column;
        background: rgba(14, 16, 22, 0.96);
        backdrop-filter: blur(16px); -webkit-backdrop-filter: blur(16px);
        border: 1.2px solid rgba(110, 140, 215, 0.58);
        border-radius: 18px; box-shadow: 0 24px 64px rgba(0,0,0,0.68);
        color: #F6F3EE; overflow: hidden; z-index: 2147483645;
        transform-origin: top left;
        transition: opacity 0.18s ease, transform 0.2s cubic-bezier(0.2, 0.85, 0.3, 1.15);
      }
      .hub.collapsed { height: 64px; }
      .hub.hidden { opacity: 0; pointer-events: none; transform: scale(0.86); }
      .header {
        height: 64px; padding: 8px 16px 6px; position: relative; cursor: grab;
        background: linear-gradient(100deg, #242A44 0%, #1A1A24 50%, #12141C 100%);
        border-bottom: 1px solid rgba(122, 162, 247, 0.35);
      }
      .header:active { cursor: grabbing; }
      .title-row { display: flex; align-items: center; justify-content: space-between; }
      .title { font-size: 21px; font-weight: 800; letter-spacing: -0.02em; line-height: 26px; }
      .title .coral { color: #D97757; }
      .title .sub { font-size: 11px; color: #7AA2F7; font-weight: 800; letter-spacing: 0.06em; margin-left: 4px; }
      .win-btns { display: flex; gap: 8px; }
      .win-btn {
        width: 28px; height: 28px; border-radius: 9px; border: 1px solid rgba(255,255,255,0.12);
        background: #34303C; color: #F6F3EE; font-weight: 800; font-size: 16px;
        cursor: pointer; display: flex; align-items: center; justify-content: center;
      }
      .win-btn.close { background: #692E41; }
      .win-btn:hover { filter: brightness(1.12); }
      .pill-strip { display: flex; gap: 6px; margin-top: 5px; }
      .pill {
        height: 18px; padding: 0 8px; border-radius: 6px; font-size: 10px; font-weight: 800;
        display: inline-flex; align-items: center; border: 1px solid rgba(255,255,255,0.12);
        letter-spacing: 0.03em;
      }
      .tabs {
        display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px;
        padding: 10px 14px 8px;
      }
      .tab-btn {
        height: 34px; border-radius: 10px; border: 1px solid rgba(255,255,255,0.12);
        background: #26232C; color: #F6F3EE; font-size: 12px; font-weight: 800;
        cursor: pointer; transition: background 0.14s ease, transform 0.1s ease;
      }
      .tab-btn.active { background: #D97757; }
      .tab-btn:hover { filter: brightness(1.08); }
      .content {
        padding: 0 14px; height: 434px; overflow-y: auto; overflow-x: hidden;
      }
      .content::-webkit-scrollbar { width: 4px; }
      .content::-webkit-scrollbar-thumb { background: rgba(122,162,247,0.7); border-radius: 4px; }
      .page { display: none; flex-direction: column; gap: 8px; padding-bottom: 8px; }
      .page.active { display: flex; }

      .btn {
        border-radius: 10px; border: 1px solid rgba(255,255,255,0.12);
        font-size: 12px; font-weight: 800; color: #F6F3EE; cursor: pointer;
        height: 34px; padding: 0 10px; display: flex; align-items: center; justify-content: center;
        transition: filter 0.12s ease, transform 0.08s ease;
      }
      .btn:hover { filter: brightness(1.08); }
      .btn:active { transform: translateY(1px); }
      .panel {
        background: #1D1B22; border-radius: 13px; border: 1px solid rgba(113, 124, 164, 0.24);
        padding: 8px 12px;
      }
      .ctrl-row { display: grid; grid-template-columns: 22% 28% 28% 22%; gap: 5px; width: 100%; }
      .opening-line { font-size: 12px; color: #A8A199; font-weight: 600; padding: 0 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

      .eval-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 7px; gap: 6px; }
      .eval-title-wrap { display: flex; align-items: center; gap: 5px; min-width: 0; }
      .eval-title { font-size: 10px; font-weight: 800; color: #A8A199; letter-spacing: 0.04em; }
      .eval-src-badge {
        font-size: 9px; font-weight: 800; padding: 1px 5px; border-radius: 5px;
        background: #223E68; color: #7AA2F7; border: 1px solid rgba(122,162,247,0.35);
      }
      .win-pct { font-size: 10px; font-weight: 800; color: #7AA2F7; font-variant-numeric: tabular-nums; }
      .eval-val { font-size: 11px; font-weight: 800; color: #F6F3EE; font-variant-numeric: tabular-nums; }
      .eval-bar { position: relative; height: 16px; background: #1D1F27; border-radius: 8px; overflow: hidden; }
      .eval-fill { position: absolute; top: 0; bottom: 0; right: 0; background: #E8EBF4; transition: width 0.28s ease-out; }
      .eval-marker { position: absolute; top: 0; bottom: 0; width: 2px; background: #7AA2F7; transform: translateX(-50%); transition: left 0.28s ease-out; }

      .best-top { display: flex; justify-content: space-between; align-items: flex-start; }
      .best-badge { font-size: 10px; font-weight: 800; color: #4AC688; letter-spacing: 0.05em; display: flex; align-items: center; gap: 5px; }
      .calc-dot { width: 7px; height: 7px; border-radius: 999px; background: #7AA2F7; display: none; animation: claudePulse 0.9s infinite ease-in-out; }
      .best-badge.calculating .calc-dot { display: inline-block; }
      @keyframes claudePulse { 0%, 100% { opacity: 1; transform: scale(1); } 50% { opacity: 0.35; transform: scale(0.75); } }
      .best-move-main { font-size: 23px; font-weight: 800; line-height: 28px; margin-top: 1px; letter-spacing: -0.02em; }
      .best-san { font-size: 22px; font-weight: 800; color: #7AA2F7; font-family: 'JetBrains Mono', monospace; }
      .expected-reply { font-size: 11px; color: #A8A199; margin-top: 2px; }

      .section-micro { font-size: 10px; font-weight: 800; color: #A8A199; letter-spacing: 0.04em; padding: 0 2px; }
      .move-row {
        height: 32px; width: 100%; border-radius: 10px; border: 1px solid rgba(255,255,255,0.11);
        background: #26232C; color: #F6F3EE; font-family: 'JetBrains Mono', monospace; font-size: 11px; font-weight: 700;
        padding: 0 12px; display: flex; align-items: center; justify-content: space-between; cursor: pointer;
      }
      .move-row.selected { background: #D97757; }
      .move-row.first-idle { background: #34303C; }
      .live-strip {
        display: flex; align-items: center; gap: 8px; height: 32px; background: #161A24;
        border-radius: 11px; border: 1px solid rgba(113,124,164,0.24); padding: 0 8px;
      }
      .live-badge {
        min-width: 58px; height: 20px; border-radius: 6px; background: #7AA2F7; color: #fff;
        font-size: 10px; font-weight: 800; display: flex; align-items: center; justify-content: center; padding: 0 6px;
      }
      .live-info { font-size: 11px; font-weight: 600; color: #F6F3EE; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .analyze-btn {
        height: 38px; width: 100%; border-radius: 10px; border: 1px solid rgba(255,255,255,0.16);
        background: linear-gradient(90deg, #D97757, #7AA2F7); color: #F6F3EE;
        font-size: 13px; font-weight: 800; cursor: pointer; letter-spacing: 0.03em;
      }
      .analyze-btn:disabled { opacity: 0.72; cursor: wait; }

      .threats-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
      .threat-box { min-height: 138px; }
      .threat-title { font-size: 10px; font-weight: 800; margin-bottom: 6px; letter-spacing: 0.04em; }
      .threat-body { font-size: 11px; line-height: 1.45; white-space: pre-line; color: #F6F3EE; }

      .review-top { display: grid; grid-template-columns: 44% 34% 20%; gap: 5px; }
      .review-nav { display: grid; grid-template-columns: 16% 18% 32% 18% 16%; gap: 4px; align-items: center; }
      .ply-counter { text-align: center; font-size: 12px; font-weight: 800; }
      .cls-pill {
        padding: 3px 10px; border-radius: 8px; font-size: 11px; font-weight: 800; color: #fff;
        background: #26232C; white-space: nowrap;
      }
      .review-list {
        height: 168px; overflow-y: auto; display: flex; flex-direction: column; gap: 4px; padding-right: 4px;
      }
      .review-list::-webkit-scrollbar { width: 4px; }
      .review-list::-webkit-scrollbar-thumb { background: #7AA2F7; border-radius: 4px; }
      .review-item {
        height: 26px; flex-shrink: 0; border-radius: 8px; border: 1px solid rgba(255,255,255,0.08);
        background: #26232C; color: #F6F3EE; font-size: 11px; font-weight: 700; padding: 0 8px;
        display: flex; align-items: center; justify-content: space-between; cursor: pointer;
      }
      .review-item.active { background: #D97757; color: #fff !important; }

      .settings-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
      .span-2 { grid-column: 1 / -1; }
      .settings-btn { height: 36px; font-size: 11.5px; }
      .mode-info { font-size: 11px; color: #A8A199; line-height: 1.48; }

      .footer {
        height: 44px; padding: 6px 14px 8px; display: flex; align-items: center; justify-content: space-between; gap: 10px;
      }
      .footer-status { font-size: 11px; color: #A8A199; line-height: 1.25; flex: 1; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
      .copy-log-btn { width: 108px; height: 28px; background: #D97757; font-size: 11px; flex-shrink: 0; }
      .hub.collapsed .tabs, .hub.collapsed .content, .hub.collapsed .footer { display: none; }
    `;
  }

  function createEl(tag, cls, text) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text !== undefined) el.textContent = text;
    return el;
  }

  function computeResponsiveScale() {
    const vw = window.innerWidth || 1280;
    const hScale = (vw - 16) / 520;
    state.scale = Math.max(0.54, Math.min(0.92, hScale));
    if (state.x === null || state.y === null) {
      const visW = 520 * state.scale;
      state.x = Math.max(8, vw - visW - 20);
      state.y = 70;
    }
    clampPosition();
  }

  function clampPosition() {
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 720;
    const w = 520 * state.scale;
    const h = (state.collapsed ? 64 : 600) * state.scale;
    state.x = Math.max(8, Math.min(state.x, Math.max(8, vw - w - 8)));
    state.y = Math.max(8, Math.min(state.y, Math.max(8, vh - h - 8)));
    if (els.hub) {
      els.hub.style.left = `${Math.round(state.x)}px`;
      els.hub.style.top = `${Math.round(state.y)}px`;
      els.hub.style.transform = state.visible ? `scale(${state.scale})` : `scale(${Math.max(0.5, state.scale - 0.08)})`;
    }
  }

  function applyHostStyles() {
    if (!hostEl) return;
    hostEl.style.cssText =
      "all:initial;position:fixed;top:0;left:0;width:0;height:0;overflow:visible;z-index:2147483647;display:block !important;visibility:visible !important;opacity:1 !important;pointer-events:auto;";
  }

  function ensureMounted() {
    if (!hostEl) return false;
    const parent = document.documentElement || document.body;
    if (parent && !parent.contains(hostEl)) {
      applyHostStyles();
      parent.appendChild(hostEl);
      computeResponsiveScale();
    }
    return true;
  }

  function mount(cbHandlers = {}) {
    handlers = cbHandlers;
    if (hostEl) {
      ensureMounted();
      return;
    }

    hostEl = document.createElement("div");
    hostEl.id = "claude5-hud-host";
    applyHostStyles();
    shadow = hostEl.attachShadow({ mode: "open" });

    const style = document.createElement("style");
    style.textContent = buildStyles();
    shadow.appendChild(style);

    // Floating ♞ Launcher
    const launcher = createEl("button", "launcher", "♞");
    launcher.title = "Open Claude 7 Cockpit (Hotkey: H)";
    launcher.addEventListener("click", () => setVisible(true));
    shadow.appendChild(launcher);

    // Hub Window
    const hub = createEl("div", "hub");
    shadow.appendChild(hub);

    // Header
    const header = createEl("div", "header");
    const titleRow = createEl("div", "title-row");
    const title = createEl("div", "title");
    title.innerHTML = 'Claude <span class="coral">7</span> <span class="sub">SPEED &amp; STRENGTH</span>';
    const winBtns = createEl("div", "win-btns");
    const minBtn = createEl("button", "win-btn", "—");
    const closeBtn = createEl("button", "win-btn close", "×");
    winBtns.appendChild(minBtn);
    winBtns.appendChild(closeBtn);
    titleRow.appendChild(title);
    titleRow.appendChild(winBtns);

    const pillStrip = createEl("div", "pill-strip");
    const fpPill = createEl("span", "pill", "FP: OFF");
    const livePill = createEl("span", "pill", "LIVE: ON");
    const engPill = createEl("span", "pill", "BLITZ • NORMAL");
    engPill.style.background = "#26304C";
    engPill.style.color = "#7AA2F7";
    pillStrip.appendChild(fpPill);
    pillStrip.appendChild(livePill);
    pillStrip.appendChild(engPill);

    header.appendChild(titleRow);
    header.appendChild(pillStrip);
    hub.appendChild(header);

    // Drag logic
    let dragging = false, sx = 0, sy = 0, ox = 0, oy = 0;
    header.addEventListener("pointerdown", (e) => {
      if (e.target.closest("button")) return;
      dragging = true; sx = e.clientX; sy = e.clientY; ox = state.x; oy = state.y;
      header.setPointerCapture(e.pointerId);
    });
    header.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      state.x = ox + (e.clientX - sx);
      state.y = oy + (e.clientY - sy);
      clampPosition();
    });
    header.addEventListener("pointerup", () => { dragging = false; });

    minBtn.addEventListener("click", () => {
      state.collapsed = !state.collapsed;
      hub.classList.toggle("collapsed", state.collapsed);
      minBtn.textContent = state.collapsed ? "+" : "—";
      clampPosition();
    });
    closeBtn.addEventListener("click", () => setVisible(false));

    // Tabs
    const tabsBar = createEl("div", "tabs");
    const tabNames = ["Analyze", "Threats", "Review", "Settings"];
    const tabBtns = {};
    for (const name of tabNames) {
      const b = createEl("button", "tab-btn" + (name === "Analyze" ? " active" : ""), name.toUpperCase());
      b.addEventListener("click", () => selectTab(name));
      tabsBar.appendChild(b);
      tabBtns[name] = b;
    }
    hub.appendChild(tabsBar);

    const content = createEl("div", "content");
    hub.appendChild(content);

    // ---- ANALYZE PAGE ----
    const analyzePage = createEl("div", "page active");
    const ctrlRow = createEl("div", "ctrl-row");
    const aiBtn = createEl("button", "btn", "AI: ON");
    const sideBtn = createEl("button", "btn", "SIDE: WHITE");
    const modeBtn = createEl("button", "btn", "MODE: BLITZ");
    const autoBtn = createEl("button", "btn", "AUTO: OFF");
    ctrlRow.append(aiBtn, sideBtn, modeBtn, autoBtn);

    const openingLbl = createEl("div", "opening-line", "Opening: waiting for Chess.com / Lichess board");

    const evalPanel = createEl("div", "panel");
    const evalHead = createEl("div", "eval-head");
    const evalTitleWrap = createEl("div", "eval-title-wrap");
    const evalTitle = createEl("span", "eval-title", "LIVE EVAL BAR");
    const evalSrcBadge = createEl("span", "eval-src-badge", "STOCKFISH");
    evalTitleWrap.append(evalTitle, evalSrcBadge);
    const winPctLbl = createEl("span", "win-pct", "W 50% | B 50%");
    const evalText = createEl("span", "eval-val", "EQUAL");
    evalHead.append(evalTitleWrap, winPctLbl, evalText);
    const evalBar = createEl("div", "eval-bar");
    const evalFill = createEl("div", "eval-fill");
    evalFill.style.width = "50%";
    const evalMarker = createEl("div", "eval-marker");
    evalMarker.style.left = "50%";
    evalBar.append(evalFill, evalMarker);
    evalPanel.append(evalHead, evalBar);

    const bestPanel = createEl("div", "panel");
    const bestTop = createEl("div", "best-top");
    const bestLeft = createEl("div");
    const bestBadge = createEl("div", "best-badge");
    const bestDot = createEl("span", "calc-dot");
    const bestBadgeTxt = createEl("span", "", "READY");
    bestBadge.append(bestDot, bestBadgeTxt);
    const bestMoveTxt = createEl("div", "best-move-main", "-- → --");
    bestLeft.append(bestBadge, bestMoveTxt);
    const bestSanTxt = createEl("div", "best-san", "--");
    bestTop.append(bestLeft, bestSanTxt);
    const expectedReplyTxt = createEl("div", "expected-reply", "Expected reply: --");
    bestPanel.append(bestTop, expectedReplyTxt);

    const topTitle = createEl("div", "section-micro", "TOP 3 CHOICES — click one to preview it");
    const moveRows = [0, 1, 2].map((i) => {
      const r = createEl("button", "move-row" + (i === 0 ? " first-idle" : ""), `${i + 1}. Waiting for analysis...`);
      r.addEventListener("click", () => handlers.onPreviewCandidate && handlers.onPreviewCandidate(i));
      return r;
    });

    const liveStrip = createEl("div", "live-strip");
    const liveBadge = createEl("div", "live-badge", "LIVE");
    const liveInfo = createEl("div", "live-info", "Live Review: waiting for moves...");
    liveStrip.append(liveBadge, liveInfo);

    const analyzeBtn = createEl("button", "analyze-btn", "ANALYZE LIVE BOARD");

    analyzePage.append(ctrlRow, openingLbl, evalPanel, bestPanel, topTitle, ...moveRows, liveStrip, analyzeBtn);
    content.appendChild(analyzePage);

    // ---- THREATS PAGE ----
    const threatsPage = createEl("div", "page");
    const threatHdr = createEl("div", "section-micro", "TACTICAL THREAT SCANNER");
    threatHdr.style.fontSize = "12px"; threatHdr.style.color = "#F6F3EE";
    const checkPanel = createEl("div", "panel");
    const checkStatusLbl = createEl("div", "", "King status: waiting for scan");
    checkStatusLbl.style.cssText = "font-size:13px;font-weight:800;color:#A8A199;";
    checkPanel.appendChild(checkStatusLbl);

    const threatsGrid = createEl("div", "threats-grid");
    const hangBox = createEl("div", "panel threat-box");
    const hangTitle = createEl("div", "threat-title", "HANGING PIECES");
    hangTitle.style.color = "#E85A5A";
    const hangBody = createEl("div", "threat-body", "No scan yet.");
    hangBox.append(hangTitle, hangBody);

    const atkBox = createEl("div", "panel threat-box");
    const atkTitle = createEl("div", "threat-title", "UNDER ATTACK");
    atkTitle.style.color = "#F0B84C";
    const atkBody = createEl("div", "threat-body", "No scan yet.");
    atkBox.append(atkTitle, atkBody);
    threatsGrid.append(hangBox, atkBox);

    const capBox = createEl("div", "panel");
    const capTitle = createEl("div", "threat-title", "BEST AVAILABLE CAPTURE");
    capTitle.style.color = "#4AC688";
    const capBody = createEl("div", "", "No scan yet.");
    capBody.style.cssText = "font-size:14px;font-weight:800;";
    capBox.append(capTitle, capBody);

    const tgtBox = createEl("div", "panel");
    const tgtTitle = createEl("div", "threat-title", "VALUABLE ENEMY TARGETS");
    tgtTitle.style.color = "#7AA2F7";
    const tgtBody = createEl("div", "threat-body", "No scan yet.");
    tgtBox.append(tgtTitle, tgtBody);

    threatsPage.append(threatHdr, checkPanel, threatsGrid, capBox, tgtBox);
    content.appendChild(threatsPage);

    // ---- REVIEW PAGE ----
    const reviewPage = createEl("div", "page");
    const revTop = createEl("div", "review-top");
    const revStartBtn = createEl("button", "btn", "REVIEW GAME");
    revStartBtn.style.background = "#D97757";
    const revSrcBtn = createEl("button", "btn", "ENGINE: AUTO (SF/LI)");
    revSrcBtn.style.background = "#7AA2F7"; revSrcBtn.style.fontSize = "11px";
    const revLiveBtn = createEl("button", "btn", "LIVE: ON");
    revLiveBtn.style.background = "#4AC688";
    revTop.append(revStartBtn, revSrcBtn, revLiveBtn);

    const revStatusLbl = createEl("div", "opening-line", "Finish or play a game, then press REVIEW GAME.");
    const revSummaryPanel = createEl("div", "panel");
    const revAccLbl = createEl("div", "", "White Accuracy: --%   •   Black Accuracy: --%");
    revAccLbl.style.cssText = "font-size:11px;font-weight:800;margin-bottom:3px;";
    const revCountsLbl = createEl("div", "", "!! 0  •  ! 0  •  ★ 0  •  ?! 0  •  ? 0  •  ?? 0");
    revCountsLbl.style.cssText = "font-size:11px;color:#A8A199;font-weight:600;";
    revSummaryPanel.append(revAccLbl, revCountsLbl);

    const revCard = createEl("div", "panel");
    const revCardTop = createEl("div", "best-top");
    const revMoveTitle = createEl("div", "", "Starting Position");
    revMoveTitle.style.cssText = "font-size:15px;font-weight:800;";
    const revClsPill = createEl("div", "cls-pill", "START");
    revCardTop.append(revMoveTitle, revClsPill);
    const revEvalLbl = createEl("div", "", "Eval: +0.00   •   Drop: 0.0%   •   Best: --");
    revEvalLbl.style.cssText = "font-size:11px;font-weight:800;color:#7AA2F7;margin-top:4px;";
    const revSrcLine = createEl("div", "", "Engine: Ready   •   Opening: --");
    revSrcLine.style.cssText = "font-size:10px;color:#A8A199;margin-top:2px;";
    revCard.append(revCardTop, revEvalLbl, revSrcLine);

    const revNav = createEl("div", "review-nav");
    const revFirstBtn = createEl("button", "btn", "|<"); revFirstBtn.style.background = "#34303C";
    const revPrevBtn = createEl("button", "btn", "<"); revPrevBtn.style.background = "#34303C";
    const revPlyLbl = createEl("div", "ply-counter", "Ply 0 / 0");
    const revNextBtn = createEl("button", "btn", ">"); revNextBtn.style.background = "#34303C";
    const revLastBtn = createEl("button", "btn", ">|"); revLastBtn.style.background = "#34303C";
    revNav.append(revFirstBtn, revPrevBtn, revPlyLbl, revNextBtn, revLastBtn);

    const revListPanel = createEl("div", "panel");
    const revMovesScroll = createEl("div", "review-list");
    revListPanel.appendChild(revMovesScroll);

    reviewPage.append(revTop, revStatusLbl, revSummaryPanel, revCard, revNav, revListPanel);
    content.appendChild(reviewPage);

    // ---- SETTINGS PAGE ----
    const settingsPage = createEl("div", "page");
    const setTitle = createEl("div", "section-micro", "HUB SETTINGS");
    setTitle.style.fontSize = "12px"; setTitle.style.color = "#F6F3EE";
    const setPanel = createEl("div", "panel settings-grid");

    const mkSBtn = (txt, span2 = false) => {
      const b = createEl("button", "btn settings-btn" + (span2 ? " span-2" : ""), txt);
      return b;
    };
    const setSideBtn = mkSBtn("PLAYING COLOR: WHITE", true);
    const setModeBtn = mkSBtn("MODE: BLITZ");
    const setStyleBtn = mkSBtn("STYLE: NORMAL");
    const setAutoBtn = mkSBtn("AUTO: OFF");
    const setEloBtn = mkSBtn("ELO SKILL: FULL");
    const setHlBtn = mkSBtn("SQUARE HIGHLIGHTS: ON");
    const setArrowBtn = mkSBtn("MOVE ARROW: ON");
    const setMultiArrowBtn = mkSBtn("TOP 3 ARROWS: OFF");
    const setResetWinBtn = mkSBtn("RESET WINDOW");
    const setBestOnlyBtn = mkSBtn("BEST MOVE ONLY: OFF");
    const setPonderBtn = mkSBtn("PONDER: OFF");
    const setPremoveBtn = mkSBtn("PREMOVE: OFF");
    const setNewGameBtn = mkSBtn("NEW GAME (CLEAR MEMORY)");
    const setCopyLogBtn = mkSBtn("COPY GAME LOG");
    const setClearLogBtn = mkSBtn("CLEAR GAME LOG");
    const setFairPlayBtn = mkSBtn("FAIR PLAY: OFF");
    const setGambitAnyBtn = mkSBtn("GAMBITS (ANY STYLE): ON");
    const setRevSrcBtn = mkSBtn("REVIEW: AUTO (SF/LI)");
    const setFpTestBtn = mkSBtn("TEST FAIR PLAY");
    const setLiveRevBtn = mkSBtn("LIVE REVIEW: ON", true);
    const setAutoplayBtn = mkSBtn("AUTOPLAY EXECUTION: OFF", true);

    setPanel.append(
      setSideBtn, setModeBtn, setStyleBtn, setAutoBtn, setEloBtn,
      setHlBtn, setArrowBtn, setMultiArrowBtn, setResetWinBtn,
      setBestOnlyBtn, setPonderBtn, setPremoveBtn, setNewGameBtn,
      setCopyLogBtn, setClearLogBtn, setFairPlayBtn, setGambitAnyBtn,
      setRevSrcBtn, setFpTestBtn, setLiveRevBtn, setAutoplayBtn
    );

    const modeInfoPanel = createEl("div", "panel mode-info");
    modeInfoPanel.innerHTML =
      "CLAUDE 7 ENGINE • King-Sac Search Extension + Fixed History + Rapid Instant (~200ms)<br>" +
      "INSTANT / BLITZ / DEEP • high-NPS iterative deepening with +200-300 Elo calibrated tiers<br>" +
      "PREMOVE • classifies Forced Mate, Recaptures, Forced Responses &amp; Safe Opening Lines<br>" +
      "LIVE BAR &amp; REVIEW • strictly Stockfish / Lichess Cloud verified (zero local fallback for Live Review)<br>" +
      "BOOK • 221 named opening lines incl. Witty Alien Gambit (7.Bc4+ / 8.Qd3+), Martian &amp; Danish gambits";

    settingsPage.append(setTitle, setPanel, modeInfoPanel);
    content.appendChild(settingsPage);

    // Footer
    const footer = createEl("div", "footer");
    const footerStatus = createEl("div", "footer-status", "Ready — open Chess.com or Lichess and press Analyze.");
    const copyLogFooterBtn = createEl("button", "btn copy-log-btn", "COPY LOG");
    footer.append(footerStatus, copyLogFooterBtn);
    hub.appendChild(footer);

    // Bind interactive actions
    analyzeBtn.addEventListener("click", () => handlers.onAnalyze && handlers.onAnalyze());
    aiBtn.addEventListener("click", () => handlers.onToggleAI && handlers.onToggleAI());
    sideBtn.addEventListener("click", () => handlers.onToggleSide && handlers.onToggleSide());
    setSideBtn.addEventListener("click", () => handlers.onToggleSide && handlers.onToggleSide());
    modeBtn.addEventListener("click", () => handlers.onCycleMode && handlers.onCycleMode());
    setModeBtn.addEventListener("click", () => handlers.onCycleMode && handlers.onCycleMode());
    autoBtn.addEventListener("click", () => handlers.onToggleAuto && handlers.onToggleAuto());
    setAutoBtn.addEventListener("click", () => handlers.onToggleAuto && handlers.onToggleAuto());

    setStyleBtn.addEventListener("click", () => handlers.onCycleStyle && handlers.onCycleStyle());
    setEloBtn.addEventListener("click", () => handlers.onCycleElo && handlers.onCycleElo());
    setHlBtn.addEventListener("click", () => handlers.onToggleHighlights && handlers.onToggleHighlights());
    setArrowBtn.addEventListener("click", () => handlers.onToggleArrows && handlers.onToggleArrows());
    setMultiArrowBtn.addEventListener("click", () => handlers.onToggleMultiArrows && handlers.onToggleMultiArrows());
    setResetWinBtn.addEventListener("click", () => {
      resetWindow();
    });
    setBestOnlyBtn.addEventListener("click", () => handlers.onToggleBestOnly && handlers.onToggleBestOnly());
    setPonderBtn.addEventListener("click", () => handlers.onTogglePonder && handlers.onTogglePonder());
    setPremoveBtn.addEventListener("click", () => handlers.onTogglePremove && handlers.onTogglePremove());
    setNewGameBtn.addEventListener("click", () => handlers.onNewGame && handlers.onNewGame());
    setCopyLogBtn.addEventListener("click", () => handlers.onCopyLog && handlers.onCopyLog());
    copyLogFooterBtn.addEventListener("click", () => handlers.onCopyLog && handlers.onCopyLog());
    setClearLogBtn.addEventListener("click", () => handlers.onClearLog && handlers.onClearLog());
    setFairPlayBtn.addEventListener("click", () => handlers.onCycleFairPlay && handlers.onCycleFairPlay());
    setGambitAnyBtn.addEventListener("click", () => handlers.onToggleGambitsAny && handlers.onToggleGambitsAny());
    setRevSrcBtn.addEventListener("click", () => handlers.onCycleReviewSource && handlers.onCycleReviewSource());
    setFpTestBtn.addEventListener("click", () => handlers.onRunFairPlayTest && handlers.onRunFairPlayTest());
    setLiveRevBtn.addEventListener("click", () => handlers.onToggleLiveReview && handlers.onToggleLiveReview());
    setAutoplayBtn.addEventListener("click", () => handlers.onToggleAutoplay && handlers.onToggleAutoplay());

    revStartBtn.addEventListener("click", () => handlers.onReviewStartStop && handlers.onReviewStartStop());
    revSrcBtn.addEventListener("click", () => handlers.onCycleReviewSource && handlers.onCycleReviewSource());
    revLiveBtn.addEventListener("click", () => handlers.onToggleLiveReview && handlers.onToggleLiveReview());
    revFirstBtn.addEventListener("click", () => handlers.onReviewStep && handlers.onReviewStep("first"));
    revPrevBtn.addEventListener("click", () => handlers.onReviewStep && handlers.onReviewStep("prev"));
    revNextBtn.addEventListener("click", () => handlers.onReviewStep && handlers.onReviewStep("next"));
    revLastBtn.addEventListener("click", () => handlers.onReviewStep && handlers.onReviewStep("last"));

    els = {
      hub, launcher, fpPill, livePill, engPill, tabBtns,
      pages: { Analyze: analyzePage, Threats: threatsPage, Review: reviewPage, Settings: settingsPage },
      aiBtn, sideBtn, modeBtn, autoBtn, openingLbl, evalSrcBadge, winPctLbl, evalText, evalFill, evalMarker,
      bestBadge, bestBadgeTxt, bestMoveTxt, bestSanTxt, expectedReplyTxt, moveRows, liveBadge, liveInfo, analyzeBtn,
      checkStatusLbl, hangBody, atkBody, capBody, tgtBody,
      revStartBtn, revSrcBtn, revLiveBtn, revStatusLbl, revAccLbl, revCountsLbl,
      revMoveTitle, revClsPill, revEvalLbl, revSrcLine, revPlyLbl, revMovesScroll,
      setSideBtn, setModeBtn, setStyleBtn, setAutoBtn, setEloBtn, setHlBtn, setArrowBtn,
      setMultiArrowBtn, setBestOnlyBtn, setPonderBtn, setPremoveBtn, setFairPlayBtn,
      setGambitAnyBtn, setRevSrcBtn, setLiveRevBtn, setAutoplayBtn,
      footerStatus, copyLogFooterBtn,
    };

    window.addEventListener("resize", computeResponsiveScale);
    computeResponsiveScale();
    (document.documentElement || document.body).appendChild(hostEl);
  }

  function selectTab(tabName) {
    state.activeTab = tabName;
    if (!els.tabBtns) return;
    for (const [k, btn] of Object.entries(els.tabBtns)) {
      btn.classList.toggle("active", k === tabName);
    }
    for (const [k, page] of Object.entries(els.pages)) {
      page.classList.toggle("active", k === tabName);
    }
    if (handlers.onTabChange) handlers.onTabChange(tabName);
  }

  function setVisible(v) {
    state.visible = !!v;
    if (!els.hub) return;
    els.hub.classList.toggle("hidden", !state.visible);
    els.launcher.style.display = state.visible ? "none" : "flex";
    clampPosition();
  }

  let lastStatusSig = "";
  let lastOpeningSig = "";
  let lastEvalSig = "";
  let lastThreatSig = "";
  let lastCandSig = "";
  let lastRevHeaderSig = "";

  const uiSnapshot = {
    statusText: "Ready — open Chess.com or Lichess and press Analyze.",
    statusColor: "#A8A199",
    opening: "waiting for Chess.com / Lichess board",
    evalWhiteScore: 0,
    evalSource: "STOCKFISH",
    stockfishEval: { fen: "", whiteCp: null, sourceLabel: "STOCKFISH", pending: false, unavailable: false },
    calculating: false,
    calcDepth: 0,
    keepCommitted: false,
    candidatesPayload: { candidates: [], previewIndex: 0, selectedSide: "white", info: {}, thinking: false, committed: false },
    threats: null,
    threatsSide: "white",
    liveReview: { enabled: true, lastRec: null, statusText: "Live Review: waiting for moves..." },
  };

  function resetWindow() {
    if (!els.hub) return;
    state.x = null; state.y = null; state.collapsed = false; state.visible = true;
    els.hub.classList.remove("collapsed", "hidden");
    els.launcher.style.display = "none";
    const minBtnEl = els.hub.querySelector(".win-btn");
    if (minBtnEl) minBtnEl.textContent = "—";
    computeResponsiveScale();
    setStatus("Window position reset.", "#4AC688");
  }

  function setStatus(text, color = "#A8A199") {
    uiSnapshot.statusText = text;
    uiSnapshot.statusColor = color;
    if (!els.footerStatus) return;
    const sig = `${text}|${color}`;
    if (sig === lastStatusSig) return;
    lastStatusSig = sig;
    els.footerStatus.textContent = text;
    els.footerStatus.style.color = color;
  }

  function setEvalBar(whiteScore, sourceTag) {
    uiSnapshot.evalWhiteScore = Number(whiteScore) || 0;
    if (sourceTag) uiSnapshot.evalSource = sourceTag;
    if (!els.evalFill) return;
    if (els.evalSrcBadge && sourceTag) {
      els.evalSrcBadge.textContent = sourceTag;
      const isSf = /stockfish|lichess|sf/i.test(sourceTag);
      els.evalSrcBadge.style.background = isSf ? "#1C4838" : "#26304C";
      els.evalSrcBadge.style.color = isSf ? "#4AC688" : "#7AA2F7";
    }
    const clampedScore = Math.max(-1100, Math.min(1100, Number(whiteScore) || 0));
    const sig = `${clampedScore}|${sourceTag || ""}`;
    if (sig === lastEvalSig) return;
    lastEvalSig = sig;

    const ratio = Math.max(0.05, Math.min(0.95, 0.5 + clampedScore / 2200));
    const pct = (ratio * 100).toFixed(1) + "%";
    els.evalFill.style.width = pct;
    els.evalMarker.style.left = ((1 - ratio) * 100).toFixed(1) + "%";
    if (root.ClaudeCore) {
      els.evalText.textContent = root.ClaudeCore.formatScore(whiteScore);
      const wPct = Math.round(root.ClaudeCore.ReviewHelpers.winPct(whiteScore));
      els.winPctLbl.textContent = `W ${wPct}% | B ${100 - wPct}%`;
    }
  }

  function setStockfishEval(payload = {}) {
    uiSnapshot.stockfishEval = Object.assign({}, uiSnapshot.stockfishEval, payload);
    if (payload && typeof payload.whiteCp === "number") {
      const label = payload.sourceLabel && /lichess/i.test(payload.sourceLabel) ? "LICHESS SF" : "STOCKFISH";
      setEvalBar(payload.whiteCp, label);
    } else if (payload && payload.pending && els.evalSrcBadge) {
      els.evalSrcBadge.textContent = "SF SYNC...";
      els.evalSrcBadge.style.background = "#26304C";
      els.evalSrcBadge.style.color = "#7AA2F7";
    } else if (payload && payload.unavailable && els.evalSrcBadge) {
      els.evalSrcBadge.textContent = "SF OFFLINE";
      els.evalSrcBadge.style.background = "#3B262C";
      els.evalSrcBadge.style.color = "#F0B84C";
    }
  }

  function syncSettingsUI(cfg) {
    if (!els.hub || !cfg) return;
    const hot = new Set(["Aggressive", "Tal", "Kasparov", "Morphy", "Alien"]);
    const solid = new Set(["Defensive", "Petrosian"]);
    const quiet = new Set(["Passive", "Karpov", "Capablanca"]);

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

    const revLabel = root.ClaudeCore ? root.ClaudeCore.ReviewHelpers.sourceDisplayLabel(cfg.reviewSource) : cfg.reviewSource;
    els.setRevSrcBtn.textContent = "REVIEW: " + revLabel;
    els.setRevSrcBtn.style.background = cfg.reviewSource === "Local" ? "#34303C" : "#7AA2F7";
    els.revSrcBtn.textContent = "ENGINE: " + revLabel;
    els.revSrcBtn.style.background = els.setRevSrcBtn.style.background;

    els.setLiveRevBtn.textContent = cfg.liveReviewEnabled ? "LIVE REVIEW: ON" : "LIVE REVIEW: OFF";
    els.setLiveRevBtn.style.background = cfg.liveReviewEnabled ? "#4AC688" : "#26232C";
    els.revLiveBtn.textContent = cfg.liveReviewEnabled ? "LIVE: ON" : "LIVE: OFF";
    els.revLiveBtn.style.background = els.setLiveRevBtn.style.background;

    els.setAutoplayBtn.textContent = cfg.autoplayEnabled ? "AUTOPLAY EXECUTION: ON" : "AUTOPLAY EXECUTION: OFF";
    els.setAutoplayBtn.style.background = cfg.autoplayEnabled ? "#4AC688" : "#26232C";

    // Header pills
    els.fpPill.textContent = "FP: " + String(cfg.fairPlay).toUpperCase();
    els.fpPill.style.background = cfg.fairPlay === "Off" ? "#222634" : (cfg.fairPlay === "Balanced" ? "#223E68" : "#5C441C");
    els.fpPill.style.color = cfg.fairPlay === "Off" ? "#A8A199" : "#F6F3EE";

    els.livePill.textContent = cfg.liveReviewEnabled ? "LIVE: ON" : "LIVE: OFF";
    els.livePill.style.background = cfg.liveReviewEnabled ? "#1C4838" : "#30262C";
    els.livePill.style.color = cfg.liveReviewEnabled ? "#4AC688" : "#A8A199";

    els.engPill.textContent = `${String(cfg.engineMode).toUpperCase()} • ${String(cfg.style).toUpperCase()}`;
  }

  function setCalculatingState({ calculating, depth, keepCommitted }) {
    uiSnapshot.calculating = !!calculating;
    uiSnapshot.calcDepth = depth || 0;
    uiSnapshot.keepCommitted = !!keepCommitted;
    if (!els.hub) return;
    if (calculating) {
      els.bestBadge.classList.add("calculating");
      const dStr = depth > 0 ? ` • DEPTH ${depth}` : "...";
      if (keepCommitted) {
        els.bestBadgeTxt.textContent = `RE-CALCULATING${dStr}`;
        els.bestBadge.style.color = "#7AA2F7";
      } else {
        els.bestBadgeTxt.textContent = `CALCULATING${dStr}`;
        els.bestBadge.style.color = "#7AA2F7";
        els.bestMoveTxt.textContent = "Calculating...";
        els.bestSanTxt.textContent = "...";
        els.expectedReplyTxt.textContent = "Arrows will lock when decision finalizes";
        for (let i = 0; i < 3; i++) {
          const row = els.moveRows[i];
          row.classList.remove("selected", "first-idle");
          if (i === 0) {
            row.classList.add("first-idle");
            row.textContent = `1. Calculating${depth > 0 ? " (Depth " + depth + ")" : "..."}`;
          } else {
            row.textContent = `${i + 1}. Waiting for decision...`;
          }
        }
        lastCandSig = "";
      }
      setAnalyzingButton(true, depth > 0 ? `CALCULATING D${depth}...` : "CALCULATING...");
    } else {
      els.bestBadge.classList.remove("calculating");
      setAnalyzingButton(false);
    }
  }

  function updateCandidates({ candidates, previewIndex, selectedSide, info, thinking, committed, badgeOverride }) {
    uiSnapshot.candidatesPayload = {
      candidates: candidates || [],
      previewIndex: previewIndex || 0,
      selectedSide: selectedSide || "white",
      info: info || {},
      thinking: !!thinking,
      committed: !!committed,
      badgeOverride: badgeOverride || null,
    };
    if (!els.hub) return;
    const list = candidates || [];
    const idx = Math.max(0, Math.min(previewIndex || 0, Math.max(0, list.length - 1)));
    const isCalc = !!thinking && !committed;

    const sig = `${selectedSide}|${idx}|${isCalc}|${!!committed}|${info ? `${info.depth}:${info.book}` : ""}|${badgeOverride ? badgeOverride.text : ""}|${list.map((c) => `${c.uci}:${c.score}:${c.tag}`).join(",")}`;
    if (sig === lastCandSig) return;
    lastCandSig = sig;

    els.bestBadge.classList.toggle("calculating", isCalc);

    for (let i = 0; i < 3; i++) {
      const row = els.moveRows[i];
      const c = list[i];
      row.classList.remove("selected", "first-idle");
      if (!c) {
        row.textContent = `${i + 1}. No move available`;
        if (i === 0) row.classList.add("first-idle");
      } else {
        const tag = isCalc
          ? ((info && info.depth > 0) ? `DEPTH ${info.depth}` : "THINKING")
          : c.tag;
        const evalStr = root.ClaudeCore ? root.ClaudeCore.formatScoreCompact(c.score, selectedSide) : String(c.score);
        row.innerHTML = `<span>${i + 1}. ${c.display} &nbsp; <b>${c.san}</b></span><span>${tag} &nbsp; ${evalStr}</span>`;
        if (i === idx) row.classList.add("selected");
      }
    }

    const best = list[idx];
    if (!best) {
      els.bestBadgeTxt.textContent = badgeOverride ? badgeOverride.text : (isCalc ? "CALCULATING..." : "READY");
      els.bestBadge.style.color = badgeOverride ? badgeOverride.color : (isCalc ? "#7AA2F7" : "#4AC688");
      els.bestMoveTxt.textContent = "-- → --";
      els.bestSanTxt.textContent = "--";
      els.expectedReplyTxt.textContent = "Expected reply: --";
      if (uiSnapshot.stockfishEval && typeof uiSnapshot.stockfishEval.whiteCp === "number") {
        setEvalBar(uiSnapshot.stockfishEval.whiteCp, uiSnapshot.stockfishEval.sourceLabel && /lichess/i.test(uiSnapshot.stockfishEval.sourceLabel) ? "LICHESS SF" : "STOCKFISH");
      } else {
        setEvalBar(0, "STOCKFISH");
      }
      return;
    }

    if (badgeOverride) {
      els.bestBadgeTxt.textContent = badgeOverride.text;
      els.bestBadge.style.color = badgeOverride.color;
    } else if (isCalc) {
      els.bestBadgeTxt.textContent = (info && info.depth > 0) ? `CALCULATING • DEPTH ${info.depth}` : "CALCULATING";
      els.bestBadge.style.color = "#7AA2F7";
    } else if (info && info.book) {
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
      : (isCalc ? "Expected reply: still calculating" : "Expected reply: not reached at this depth");
    if (uiSnapshot.stockfishEval && typeof uiSnapshot.stockfishEval.whiteCp === "number" && !uiSnapshot.stockfishEval.unavailable) {
      setEvalBar(uiSnapshot.stockfishEval.whiteCp, uiSnapshot.stockfishEval.sourceLabel && /lichess/i.test(uiSnapshot.stockfishEval.sourceLabel) ? "LICHESS SF" : "STOCKFISH");
    } else {
      setEvalBar(best.score, "CLAUDE 7");
    }
  }

  function updateThreats(report, selectedSide) {
    if (report) {
      uiSnapshot.threats = report;
      uiSnapshot.threatsSide = selectedSide || "white";
    }
    if (!els.hub || !report) return;
    const summarize = (arr, empty) => {
      if (!arr || arr.length === 0) return empty;
      const lines = arr.slice(0, 4).map((x) => "• " + x.text);
      if (arr.length > 4) lines.push(`+ ${arr.length - 4} more`);
      return lines.join("\n");
    };
    const hStr = summarize(report.hanging, "No hanging pieces detected.");
    const aStr = summarize(report.attacked, "No pieces are currently attacked.");
    const tStr = summarize(report.targets, "No valuable target is directly attacked.");
    const cStr = report.bestCaptureDisplay || "No legal capture is available.";
    const sig = `${selectedSide}|${report.inCheck}|${hStr}|${aStr}|${tStr}|${cStr}`;
    if (sig === lastThreatSig) return;
    lastThreatSig = sig;

    els.checkStatusLbl.textContent = report.inCheck
      ? `${selectedSide.toUpperCase()} KING IS IN CHECK`
      : `${selectedSide.toUpperCase()} king is currently safe`;
    els.checkStatusLbl.style.color = report.inCheck ? "#E85A5A" : "#4AC688";
    els.hangBody.textContent = hStr;
    els.atkBody.textContent = aStr;
    els.tgtBody.textContent = tStr;
    els.capBody.textContent = cStr;
  }

  function updateLiveReviewStrip(enabled, lastRec, statusText) {
    uiSnapshot.liveReview = {
      enabled: !!enabled,
      lastRec: lastRec || null,
      statusText: statusText || "Live Review: waiting for moves...",
    };
    if (!els.liveBadge) return;
    if (!enabled) {
      els.liveBadge.textContent = "OFF";
      els.liveBadge.style.background = "#34303C";
      els.liveInfo.textContent = "Live Review is paused (enable in REVIEW or SETTINGS).";
      return;
    }
    const cls = lastRec && root.ClaudeCore ? root.ClaudeCore.CLS_STYLES[lastRec.cls] : null;
    els.liveBadge.textContent = (cls && cls.sym) || (cls ? cls.short.toUpperCase() : "LIVE");
    els.liveBadge.style.background = (cls && cls.color) || "#7AA2F7";
    els.liveInfo.textContent = statusText || "Live Review: waiting for moves...";
  }

  function updateReviewUI(rs) {
    if (!els.revStartBtn || !rs) return;
    els.revStartBtn.textContent = rs.reviewing ? "STOP REVIEW" : "REVIEW GAME";
    els.revStartBtn.style.background = rs.reviewing ? "#E85A5A" : "#D97757";
    els.revStatusLbl.textContent = rs.progressText || "Ready";

    const sum = root.ClaudeCore.ReviewHelpers.summarise(rs.plies, rs.myColor || 1);
    const wStr = sum.whiteAcc !== null ? sum.whiteAcc.toFixed(1) + "%" : "--%";
    const bStr = sum.blackAcc !== null ? sum.blackAcc.toFixed(1) + "%" : "--%";
    els.revAccLbl.textContent = `White Accuracy: ${wStr}   •   Black Accuracy: ${bStr}`;
    const ca = sum.countsAll || {};
    els.revCountsLbl.textContent =
      `!! ${ca.brilliant || 0}  •  ! ${ca.great || 0}  •  ★ ${(ca.best || 0) + (ca.excellent || 0)}  •  ?! ${ca.inaccuracy || 0}  •  ? ${(ca.mistake || 0) + (ca.miss || 0)}  •  ?? ${ca.blunder || 0}`;

    const total = rs.moves.length;
    const ply = Math.max(0, Math.min(rs.viewPly || 0, total));
    els.revPlyLbl.textContent = `Ply ${ply} / ${total}`;

    const rec = ply >= 1 ? rs.plies[ply - 1] : null;
    const hdrSig = `${total}|${ply}|${rs.reviewing}|${rs.backendUsed}|${rec ? `${rec.cls}:${rec.evalAfter}:${rec.drop}:${rec.bestUci}` : "none"}`;
    if (hdrSig !== lastRevHeaderSig) {
      lastRevHeaderSig = hdrSig;
      if (ply === 0) {
        els.revMoveTitle.textContent = total > 0 ? "Starting Position" : "No game loaded";
        els.revClsPill.textContent = "START";
        els.revClsPill.style.background = "#26232C";
        els.revEvalLbl.textContent = "Eval: +0.00   •   Drop: 0.0%   •   Best: --";
        els.revSrcLine.textContent = `Engine: ${rs.backendUsed || "Ready"}   •   Step with > or move list`;
      } else {
        const san = (rec && rec.san) || rs.sans[ply - 1] || rs.moves[ply - 1] || "--";
        const mNum = Math.floor((ply + 1) / 2);
        const prefix = ply % 2 === 1 ? `${mNum}. ` : `${mNum}... `;
        const clsStyle = rec ? root.ClaudeCore.CLS_STYLES[rec.cls] : null;
        els.revMoveTitle.textContent = prefix + san + (clsStyle && clsStyle.sym ? "  " + clsStyle.sym : "");
        els.revClsPill.textContent = clsStyle ? clsStyle.label.toUpperCase() : "PENDING";
        els.revClsPill.style.background = clsStyle ? clsStyle.color : "#26232C";
        if (rec) {
          const bestDisp = rec.bestUci && rec.bestUci.length >= 4 ? `${rec.bestUci.slice(0, 2)}->${rec.bestUci.slice(2, 4)}` : "--";
          els.revEvalLbl.textContent = `Eval: ${root.ClaudeCore.ReviewHelpers.formatWhiteEval(rec.evalAfter)}   •   Drop: ${(rec.drop || 0).toFixed(1)}%   •   Best: ${bestDisp}`;
          els.revSrcLine.textContent = `Engine: ${rec.source || rs.backendUsed}   •   Move ${ply} of ${total}`;
        } else {
          els.revEvalLbl.textContent = rs.reviewing ? "Evaluating move..." : "Press REVIEW GAME to evaluate";
          els.revSrcLine.textContent = `Move ${ply} of ${total}`;
        }
      }
    }

    // Incremental Move List update (preserves scroll position & minimizes DOM allocations)
    const prevScroll = els.revMovesScroll.scrollTop;
    const curCount = els.revMovesScroll.children.length;
    if (curCount !== total) {
      els.revMovesScroll.innerHTML = "";
      for (let i = 1; i <= total; i++) {
        const item = createEl("button", "review-item");
        item.dataset.ply = String(i);
        item.addEventListener("click", () => handlers.onReviewStep && handlers.onReviewStep(i));
        els.revMovesScroll.appendChild(item);
      }
    }

    for (let i = 1; i <= total; i++) {
      const item = els.revMovesScroll.children[i - 1];
      if (!item) continue;
      const r = rs.plies[i - 1];
      const sInfo = r ? root.ClaudeCore.CLS_STYLES[r.cls] : null;
      const mNum = Math.floor((i + 1) / 2);
      const mPref = i % 2 === 1 ? `${mNum}. ` : `${mNum}... `;
      const mSan = (r && r.san) || rs.sans[i - 1] || rs.moves[i - 1] || "--";
      const tag = sInfo ? `[${sInfo.short}${sInfo.sym ? " " + sInfo.sym : ""}]` : "[pending]";
      const ev = r ? root.ClaudeCore.ReviewHelpers.formatWhiteEval(r.evalAfter) : "";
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

  function setAnalyzingButton(busy, label) {
    if (!els.analyzeBtn) return;
    els.analyzeBtn.disabled = !!busy;
    els.analyzeBtn.textContent = label || (busy ? "CALCULATING..." : "ANALYZE LIVE BOARD");
  }

  root.ClaudeHUD = {
    mount,
    selectTab,
    setVisible,
    setStatus,
    setEvalBar,
    setStockfishEval,
    syncSettingsUI,
    setCalculatingState,
    updateCandidates,
    updateThreats,
    updateLiveReviewStrip,
    updateReviewUI,
    setOpening: (txt) => {
      uiSnapshot.opening = txt || "waiting for Chess.com / Lichess board";
      if (!els.openingLbl) return;
      const next = "Opening: " + txt;
      if (next !== lastOpeningSig) {
        lastOpeningSig = next;
        els.openingLbl.textContent = next;
      }
    },
    setAnalyzingButton,
    ensureMounted,
    resetWindow,
    getState: () => Object.assign({}, state),
    getUiSnapshot: () => Object.assign({}, uiSnapshot, { hudState: Object.assign({}, state) }),
  };
})(typeof globalThis !== "undefined" ? globalThis : self);
