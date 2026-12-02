// Claude 7 — Board Overlay & ReviewAnimator Renderer (SVG + Review Morph Animations)
(function (root) {
  "use strict";

  const SVG_NS = "http://www.w3.org/2000/svg";
  const THEME = root.ClaudeCore ? root.ClaudeCore.THEME : {
    accent: "#D97757", accent2: "#7AA2F7", success: "#4AC688", warning: "#F0B84C", danger: "#E85A5A", premove: "#EC4038",
  };
  const CLS_STYLES = root.ClaudeCore ? root.ClaudeCore.CLS_STYLES : {};
  const PIECE_UNICODE = {
    white: { king: "♔", queen: "♕", rook: "♖", bishop: "♗", knight: "♘", pawn: "♙" },
    black: { king: "♚", queen: "♛", rook: "♜", bishop: "♝", knight: "♞", pawn: "♟" },
  };

  let hostEl = null;
  let shadowRoot = null;
  let layerEl = null;
  let evalBarEl = null;
  let evalFillEl = null;
  let evalValEl = null;
  let evalSrcEl = null;
  let animToken = 0;
  let animTimers = [];
  let lastVisualSig = "";
  let lastRectSig = "";
  let lastEvalBarSig = "";
  let animUntilMs = 0;

  function ensureHost() {
    if (hostEl && document.documentElement.contains(hostEl)) return shadowRoot;
    hostEl = document.createElement("div");
    hostEl.id = "claude5-board-overlay-host";
    hostEl.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:2147483640;";
    shadowRoot = hostEl.attachShadow({ mode: "open" });

    const style = document.createElement("style");
    style.textContent = `
      * { box-sizing: border-box; font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; }
      #board-layer { position: fixed; pointer-events: none; overflow: visible; display: none; }
      .sq-tint { position: absolute; pointer-events: none; }
      svg.arrows-svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; pointer-events: none; }
      .rank-badge, .cls-badge {
        position: absolute; transform: translate(-50%, -50%); border-radius: 999px;
        display: flex; align-items: center; justify-content: center; font-weight: 800; color: #fff;
        box-shadow: 0 2px 6px rgba(0,0,0,0.45); border: 1.5px solid rgba(255,255,255,0.85); pointer-events: none;
      }
      .rank-badge { color: #0e1016; border: 1px solid rgba(0,0,0,0.55); }
      .floating-pill {
        position: absolute; transform: translate(-50%, -50%); padding: 2px 8px; border-radius: 999px;
        font-size: 10px; font-weight: 800; letter-spacing: 0.03em; white-space: nowrap;
        box-shadow: 0 3px 10px rgba(0,0,0,0.45); border: 1px solid rgba(0,0,0,0.45); pointer-events: none;
      }
      .review-board-wrap { position: absolute; inset: 0; overflow: hidden; background: #1e2028; border-radius: 4px; pointer-events: none; }
      .review-piece {
        position: absolute; display: flex; align-items: center; justify-content: center;
        font-weight: 700; line-height: 1; user-select: none; pointer-events: none;
      }
      .anim-pill {
        position: absolute; transform: translate(-50%, -50%) scale(0.8); opacity: 0.65;
        background: #ffffff; border-radius: 999px; display: flex; align-items: center; overflow: hidden;
        box-shadow: 0 4px 14px rgba(0,0,0,0.28); pointer-events: none; z-index: 60;
        transition: transform 90ms ease-out, opacity 90ms ease-out, left 250ms ease-in-out, top 250ms ease-in-out, width 250ms ease-in-out, height 250ms ease-in-out, background-color 250ms ease-in-out;
      }
      .anim-pill-icon {
        border-radius: 999px; color: #fff; font-weight: 900; display: flex; align-items: center; justify-content: center;
        flex-shrink: 0; margin-left: 5px; transition: opacity 120ms ease-out;
      }
      .anim-pill-label {
        font-weight: 800; padding: 0 10px 0 7px; white-space: nowrap; transition: opacity 120ms ease-out;
      }
      .anim-pill-collapsed-sym {
        position: absolute; inset: 0; display: flex; align-items: center; justify-content: center;
        color: #fff; font-weight: 900; opacity: 0; transition: opacity 180ms ease-in;
      }
      #eval-bar-strip {
        position: fixed; width: 24px; border-radius: 7px; overflow: hidden; display: none;
        background: #1B1D24; border: 1px solid rgba(255,255,255,0.16);
        box-shadow: 0 6px 20px rgba(0,0,0,0.45); pointer-events: none; z-index: 2147483641;
      }
      #eval-bar-fill {
        position: absolute; left: 0; right: 0; background: #F0EFEA;
        transition: height 240ms ease-out;
      }
      #eval-bar-mid {
        position: absolute; left: 0; right: 0; top: 50%; height: 1px;
        background: rgba(122, 162, 247, 0.55); transform: translateY(-50%); z-index: 3;
      }
      #eval-bar-val {
        position: absolute; left: 0; right: 0; text-align: center;
        font-size: 9px; font-weight: 900; letter-spacing: -0.02em; font-variant-numeric: tabular-nums;
        z-index: 4; padding: 0 1px; line-height: 1.1; pointer-events: none;
      }
      #eval-bar-src {
        position: absolute; left: 0; right: 0; text-align: center;
        font-size: 7px; font-weight: 800; letter-spacing: 0.04em; opacity: 0.72; z-index: 4;
        pointer-events: none;
      }
    `;
    shadowRoot.appendChild(style);

    layerEl = document.createElement("div");
    layerEl.id = "board-layer";
    shadowRoot.appendChild(layerEl);

    evalBarEl = document.createElement("div");
    evalBarEl.id = "eval-bar-strip";
    evalFillEl = document.createElement("div");
    evalFillEl.id = "eval-bar-fill";
    const midEl = document.createElement("div");
    midEl.id = "eval-bar-mid";
    evalValEl = document.createElement("div");
    evalValEl.id = "eval-bar-val";
    evalValEl.textContent = "0.0";
    evalSrcEl = document.createElement("div");
    evalSrcEl.id = "eval-bar-src";
    evalSrcEl.textContent = "SF";
    evalBarEl.append(evalFillEl, midEl, evalValEl, evalSrcEl);
    shadowRoot.appendChild(evalBarEl);

    document.documentElement.appendChild(hostEl);
    return shadowRoot;
  }

  function clearAnimTimers() {
    animToken++;
    for (const t of animTimers) clearTimeout(t);
    animTimers = [];
  }

  function clearEvalBar() {
    lastEvalBarSig = "";
    if (evalBarEl) evalBarEl.style.display = "none";
  }

  function clear() {
    clearAnimTimers();
    lastVisualSig = "";
    lastRectSig = "";
    animUntilMs = 0;
    if (layerEl) {
      if (layerEl.childNodes.length > 0) layerEl.innerHTML = "";
      layerEl.style.display = "none";
    }
    clearEvalBar();
  }

  function sqMetrics(rect, sq, flipped) {
    if (!sq || sq.length < 2) return null;
    const file = sq.toLowerCase().charCodeAt(0) - 97; // 0..7
    const rank = parseInt(sq[1], 10) - 1; // 0..7
    if (file < 0 || file > 7 || rank < 0 || rank > 7) return null;
    const col = flipped ? 7 - file : file;
    const row = flipped ? rank : 7 - rank;
    const sqSize = rect.width / 8;
    const left = col * sqSize;
    const top = row * sqSize;
    return {
      col, row, sq: sqSize, left, top,
      cx: left + sqSize * 0.5,
      cy: top + sqSize * 0.5,
      cornerX: left + sqSize * 0.82,
      cornerY: top + sqSize * 0.18,
    };
  }

  function createArrowSvg(rect, arrows) {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("class", "arrows-svg");
    svg.setAttribute("viewBox", `0 0 ${rect.width} ${rect.height}`);

    for (const a of arrows) {
      const dx = a.x2 - a.x1;
      const dy = a.y2 - a.y1;
      const len = Math.hypot(dx, dy);
      if (len < 6) continue;
      const ux = dx / len, uy = dy / len;
      const sq = a.sq;
      const strokeW = Math.max(4, sq * (a.premove ? 0.11 : 0.15));
      const headLen = strokeW * 2.3;
      const headHalf = strokeW * 1.45;
      const tailX = a.x1 + ux * (sq * 0.18);
      const tailY = a.y1 + uy * (sq * 0.18);
      const tipX = a.x2 - ux * (sq * 0.06);
      const tipY = a.y2 - uy * (sq * 0.06);
      const shaftEndX = tipX - ux * (headLen * 0.72);
      const shaftEndY = tipY - uy * (headLen * 0.72);

      const line = document.createElementNS(SVG_NS, "line");
      line.setAttribute("x1", tailX.toFixed(1));
      line.setAttribute("y1", tailY.toFixed(1));
      line.setAttribute("x2", shaftEndX.toFixed(1));
      line.setAttribute("y2", shaftEndY.toFixed(1));
      line.setAttribute("stroke", a.color);
      line.setAttribute("stroke-width", strokeW.toFixed(1));
      line.setAttribute("stroke-linecap", "round");
      line.setAttribute("stroke-opacity", a.opacity != null ? String(a.opacity) : "0.86");
      if (a.dashed) {
        line.setAttribute("stroke-dasharray", `${(strokeW * 1.6).toFixed(1)} ${(strokeW * 1.1).toFixed(1)}`);
      }
      svg.appendChild(line);

      const px = -uy, py = ux;
      const baseX = tipX - ux * headLen;
      const baseY = tipY - uy * headLen;
      const p1 = `${tipX.toFixed(1)},${tipY.toFixed(1)}`;
      const p2 = `${(baseX + px * headHalf).toFixed(1)},${(baseY + py * headHalf).toFixed(1)}`;
      const p3 = `${(baseX - px * headHalf).toFixed(1)},${(baseY - py * headHalf).toFixed(1)}`;
      const poly = document.createElementNS(SVG_NS, "polygon");
      poly.setAttribute("points", `${p1} ${p2} ${p3}`);
      poly.setAttribute("fill", a.color);
      poly.setAttribute("fill-opacity", a.opacity != null ? String(a.opacity) : "0.88");
      svg.appendChild(poly);
    }
    return svg;
  }

  function positionLayer(rect) {
    ensureHost();
    layerEl.style.display = "block";
    layerEl.style.left = `${rect.left}px`;
    layerEl.style.top = `${rect.top}px`;
    layerEl.style.width = `${rect.width}px`;
    layerEl.style.height = `${rect.height}px`;
  }

  function addTint(m, color, alpha, zIndex = 12) {
    const d = document.createElement("div");
    d.className = "sq-tint";
    d.style.left = `${m.left}px`;
    d.style.top = `${m.top}px`;
    d.style.width = `${Math.ceil(m.sq)}px`;
    d.style.height = `${Math.ceil(m.sq)}px`;
    d.style.background = color;
    d.style.opacity = String(alpha);
    d.style.zIndex = String(zIndex);
    layerEl.appendChild(d);
  }

  function addCornerBadge(m, sym, color, isRank, zIndex = 42) {
    const dia = Math.max(15, m.sq * (isRank ? 0.28 : 0.36));
    const el = document.createElement("div");
    el.className = isRank ? "rank-badge" : "cls-badge";
    el.style.left = `${isRank ? m.cx + m.sq * 0.28 : m.cornerX}px`;
    el.style.top = `${isRank ? m.cy - m.sq * 0.28 : m.cornerY}px`;
    el.style.width = `${dia}px`;
    el.style.height = `${dia}px`;
    el.style.background = color;
    el.style.fontSize = `${Math.max(10, Math.round(dia * 0.54))}px`;
    el.style.zIndex = String(zIndex);
    el.textContent = sym || "•";
    layerEl.appendChild(el);
  }

  function playClassificationAnim(rect, flipped, clsName, fromSq, toSq) {
    const cls = String(clsName || "").toLowerCase();
    if (cls !== "great" && cls !== "brilliant") return;
    const mTo = sqMetrics(rect, toSq, flipped);
    if (!mTo) return;

    clearAnimTimers();
    const myToken = animToken;
    const isBrilliant = cls === "brilliant";
    const accentColor = isBrilliant ? "#1CC8B4" : "#5B84B1";
    const textColor = isBrilliant ? "#16A696" : "#4A77A8";
    const sym = isBrilliant ? "!!" : "!";
    const bannerText = isBrilliant ? "Brilliant" : "Great Move";
    const sq = mTo.sq;

    // Destination square glow
    addTint(mTo, accentColor, isBrilliant ? 0.52 : 0.45, 14);

    // Brilliant arrow
    if (isBrilliant && fromSq && toSq && fromSq !== toSq) {
      const mFrom = sqMetrics(rect, fromSq, flipped);
      if (mFrom) {
        const svg = createArrowSvg(rect, [{ x1: mFrom.cx, y1: mFrom.cy, x2: mTo.cx, y2: mTo.cy, sq, color: accentColor, opacity: 0.86 }]);
        svg.style.zIndex = "22";
        layerEl.appendChild(svg);
      }
    }

    const pillW = Math.min(168, Math.max(104, sq * (isBrilliant ? 1.78 : 1.98)));
    const pillH = Math.min(38, Math.max(28, sq * 0.48));
    const finalDia = Math.max(16, sq * 0.36);
    const pillX = Math.max(pillW * 0.5 + 4, Math.min(rect.width - pillW * 0.5 - 4, mTo.cx));
    const pillY = Math.max(pillH * 0.5 + 4, mTo.top - pillH * 0.25);

    const pill = document.createElement("div");
    pill.className = "anim-pill";
    pill.style.left = `${pillX}px`;
    pill.style.top = `${pillY}px`;
    pill.style.width = `${pillW}px`;
    pill.style.height = `${pillH}px`;

    const icon = document.createElement("div");
    icon.className = "anim-pill-icon";
    icon.style.width = `${pillH - 10}px`;
    icon.style.height = `${pillH - 10}px`;
    icon.style.background = accentColor;
    icon.style.fontSize = `${Math.max(11, Math.round((pillH - 10) * 0.58))}px`;
    icon.textContent = sym;

    const label = document.createElement("div");
    label.className = "anim-pill-label";
    label.style.color = textColor;
    label.style.fontSize = `${Math.min(15, Math.max(11, Math.round(pillH * 0.44)))}px`;
    label.textContent = bannerText;

    const cSym = document.createElement("div");
    cSym.className = "anim-pill-collapsed-sym";
    cSym.style.fontSize = `${Math.max(10, Math.round(finalDia * 0.55))}px`;
    cSym.textContent = sym;

    pill.appendChild(icon);
    pill.appendChild(label);
    pill.appendChild(cSym);
    layerEl.appendChild(pill);

    // 0-120ms pop-in
    requestAnimationFrame(() => {
      if (myToken !== animToken) return;
      pill.style.transform = "translate(-50%, -50%) scale(1.05)";
      pill.style.opacity = "0.98";
      animTimers.push(setTimeout(() => {
        if (myToken !== animToken) return;
        pill.style.transform = "translate(-50%, -50%) scale(1)";
      }, 80));

    // 450ms: morph pill into top-right badge
      animTimers.push(setTimeout(() => {
        if (myToken !== animToken) return;
        label.style.opacity = "0";
        icon.style.opacity = "0";
        pill.style.left = `${mTo.cornerX}px`;
        pill.style.top = `${mTo.cornerY}px`;
        pill.style.width = `${finalDia}px`;
        pill.style.height = `${finalDia}px`;
        pill.style.backgroundColor = accentColor;
        pill.style.border = "1.5px solid rgba(255,255,255,0.85)";
        cSym.style.opacity = "1";
      }, 450));
    });
  }

  function buildLiveSignature({ rect, flipped, candidates, previewIndex, highlightsEnabled, arrowEnabled, multiArrowEnabled, bestMoveOnly, premove, openingTag, liveRec }) {
    const cList = (candidates || []).map((c) => (c && c.uci ? `${c.fromSq}-${c.toSq}` : "")).join(",");
    const pStr = premove && premove.uci ? `${premove.fromSq}-${premove.toSq}:${premove.category || ""}` : "";
    const oStr = openingTag && openingTag.text ? `${openingTag.uci || ""}:${openingTag.text}:${!!openingTag.warm}` : "";
    const lStr = liveRec && liveRec.uci ? `${liveRec.uci}:${liveRec.cls}:${liveRec.ply || 0}` : "";
    return `LIVE|${Math.round(rect.width)}x${Math.round(rect.height)}|${!!flipped}|${cList}|${previewIndex || 0}|${!!highlightsEnabled}|${!!arrowEnabled}|${!!multiArrowEnabled}|${!!bestMoveOnly}|${pStr}|${oStr}|${lStr}`;
  }

  function renderLive({ rect, flipped, candidates, previewIndex, highlightsEnabled, arrowEnabled, multiArrowEnabled, bestMoveOnly, premove, openingTag, liveRec, animateNew }) {
    if (!rect || rect.width < 40) {
      clear();
      return;
    }

    const rSig = `${Math.round(rect.left)}:${Math.round(rect.top)}:${Math.round(rect.width)}:${Math.round(rect.height)}`;
    const vSig = buildLiveSignature({ rect, flipped, candidates, previewIndex, highlightsEnabled, arrowEnabled, multiArrowEnabled, bestMoveOnly, premove, openingTag, liveRec });

    if (rSig !== lastRectSig) {
      positionLayer(rect);
      lastRectSig = rSig;
    } else if (layerEl && layerEl.style.display === "none") {
      layerEl.style.display = "block";
    }

    // Do not wipe & flicker identical arrows/overlays OR cut off an active Great/Brilliant collapse animation
    if (vSig === lastVisualSig && !animateNew) {
      return;
    }
    if (!animateNew && animUntilMs > Date.now() && lastVisualSig === vSig) {
      return;
    }

    lastVisualSig = vSig;
    clearAnimTimers();
    if (animateNew) {
      animUntilMs = Date.now() + 900;
    } else {
      animUntilMs = 0;
    }
    layerEl.innerHTML = "";

    const list = candidates || [];
    const previewed = list[previewIndex || 0];

    // Live review square tint & corner badge
    if (liveRec && liveRec.uci && liveRec.uci.length >= 4) {
      const toSq = liveRec.uci.slice(2, 4);
      const fromSq = liveRec.uci.slice(0, 2);
      const clsInfo = CLS_STYLES[liveRec.cls];
      const mTo = sqMetrics(rect, toSq, flipped);
      if (clsInfo && mTo) {
        addTint(mTo, clsInfo.tint, (liveRec.cls === "brilliant" || liveRec.cls === "great") ? 0.36 : 0.26, 11);
        if (animateNew && (liveRec.cls === "great" || liveRec.cls === "brilliant")) {
          playClassificationAnim(rect, flipped, liveRec.cls, fromSq, toSq);
        } else {
          addCornerBadge(mTo, clsInfo.sym, clsInfo.color, false, 36);
        }
      }
    }

    // Source & destination square highlights
    if (highlightsEnabled && previewed && previewed.fromSq && previewed.toSq) {
      const mFrom = sqMetrics(rect, previewed.fromSq, flipped);
      const mTo = sqMetrics(rect, previewed.toSq, flipped);
      if (mFrom) addTint(mFrom, THEME.source, 0.28, 12);
      if (mTo) addTint(mTo, THEME.destination, 0.34, 12);
    }

    // Move arrows
    const arrowSpecs = [];
    const arrowColors = [THEME.success, THEME.accent2, THEME.warning];
    if (arrowEnabled) {
      if (multiArrowEnabled && !bestMoveOnly) {
        const limit = Math.min(3, list.length);
        for (let i = limit - 1; i >= 0; i--) {
          const c = list[i];
          if (!c || !c.fromSq || !c.toSq) continue;
          const mFrom = sqMetrics(rect, c.fromSq, flipped);
          const mTo = sqMetrics(rect, c.toSq, flipped);
          if (mFrom && mTo) {
            arrowSpecs.push({ x1: mFrom.cx, y1: mFrom.cy, x2: mTo.cx, y2: mTo.cy, sq: mTo.sq, color: arrowColors[i], opacity: i === 0 ? 0.90 : 0.72 });
            addCornerBadge(mTo, String(i + 1), arrowColors[i], true, 30 + (3 - i));
          }
        }
      } else if (previewed && previewed.fromSq && previewed.toSq) {
        const mFrom = sqMetrics(rect, previewed.fromSq, flipped);
        const mTo = sqMetrics(rect, previewed.toSq, flipped);
        if (mFrom && mTo) {
          arrowSpecs.push({ x1: mFrom.cx, y1: mFrom.cy, x2: mTo.cx, y2: mTo.cy, sq: mTo.sq, color: arrowColors[0], opacity: 0.90 });
        }
      }
    }

    // Premove dashed red arrow + ring + badge
    if (premove && premove.fromSq && premove.toSq) {
      const mFrom = sqMetrics(rect, premove.fromSq, flipped);
      const mTo = sqMetrics(rect, premove.toSq, flipped);
      if (mFrom && mTo) {
        arrowSpecs.push({ x1: mFrom.cx, y1: mFrom.cy, x2: mTo.cx, y2: mTo.cy, sq: mTo.sq, color: THEME.premove, opacity: 0.92, dashed: true, premove: true });
        const ring = document.createElement("div");
        ring.style.cssText = `position:absolute;left:${mTo.cx}px;top:${mTo.cy}px;width:${mTo.sq * 0.78}px;height:${mTo.sq * 0.78}px;transform:translate(-50%,-50%);border-radius:999px;border:2.5px solid ${THEME.premove};z-index:25;pointer-events:none;`;
        layerEl.appendChild(ring);

        const pill = document.createElement("div");
        pill.className = "floating-pill";
        pill.style.left = `${mTo.cx}px`;
        pill.style.top = `${Math.max(12, mTo.cy - mTo.sq * 0.48)}px`;
        pill.style.background = THEME.premove;
        pill.style.color = "#fff";
        pill.style.zIndex = "35";
        const catMap = {
          FORCED_MATE: "MATE",
          RECAPTURE: "RECAP",
          CAPTURE: "CAP",
          DEVELOPMENT: "DEV",
          STRATEGIC: "STRAT",
          OPENING_BOOK: "BOOK",
        };
        const catShort = premove.category && catMap[premove.category] ? catMap[premove.category] : "";
        pill.textContent = catShort ? `PREMOVE • ${catShort}` : "PREMOVE";
        layerEl.appendChild(pill);
      }
    }

    if (arrowSpecs.length > 0) {
      const svg = createArrowSvg(rect, arrowSpecs);
      svg.style.zIndex = "20";
      layerEl.appendChild(svg);
    }

    // Floating opening / gambit tag (stays visible across both turns & post-book middlegame)
    if (openingTag && openingTag.text) {
      const mStart = (openingTag.uci && openingTag.uci.length >= 4)
        ? sqMetrics(rect, openingTag.uci.slice(0, 2), flipped)
        : null;
      const pill = document.createElement("div");
      pill.className = "floating-pill";
      if (mStart) {
        pill.style.left = `${Math.max(58, Math.min(rect.width - 58, mStart.cx))}px`;
        pill.style.top = `${Math.max(14, mStart.cy - mStart.sq * 0.56)}px`;
      } else {
        pill.style.left = "10px";
        pill.style.top = "10px";
        pill.style.transform = "none";
      }
      pill.style.background = openingTag.warm ? THEME.accent : THEME.accent2;
      pill.style.color = "#100E12";
      pill.style.zIndex = "40";
      pill.textContent = openingTag.text;
      layerEl.appendChild(pill);
    }
  }

  function formatCompactEval(whiteCp) {
    if (typeof whiteCp !== "number" || Number.isNaN(whiteCp)) return "0.0";
    if (Math.abs(whiteCp) >= 29000) {
      const matePlies = Math.max(1, 32000 - Math.abs(whiteCp));
      const mMoves = Math.max(1, Math.ceil(matePlies / 2));
      return (whiteCp > 0 ? "+" : "-") + "M" + mMoves;
    }
    const pawns = whiteCp / 100;
    if (Math.abs(pawns) < 0.05) return "0.0";
    const absStr = Math.abs(pawns) >= 10 ? Math.round(Math.abs(pawns)).toString() : Math.abs(pawns).toFixed(1);
    return (pawns > 0 ? "+" : "-") + absStr;
  }

  function renderEvalBar({ rect, flipped, whiteCp, visible = true, sourceLabel = "SF", pending = false, unavailable = false }) {
    if (!visible || !rect || rect.width < 80 || rect.height < 80) {
      clearEvalBar();
      return;
    }
    ensureHost();
    const cp = typeof whiteCp === "number" ? whiteCp : 0;
    const barW = 24;
    const gap = 8;
    const barLeft = rect.left >= (barW + gap + 6)
      ? Math.round(rect.left - barW - gap)
      : Math.round(rect.left + rect.width + gap);
    const barTop = Math.round(rect.top);
    const barH = Math.round(rect.height);

    const clamped = Math.max(-1100, Math.min(1100, cp));
    let whiteRatio;
    if (Math.abs(cp) >= 29000) {
      whiteRatio = cp > 0 ? 0.98 : 0.02;
    } else {
      whiteRatio = Math.max(0.04, Math.min(0.96, 0.5 + clamped / 2200));
    }

    const sig = `${barLeft}:${barTop}:${barH}|${!!flipped}|${Math.round(whiteRatio * 1000)}|${cp}|${!!pending}|${!!unavailable}|${sourceLabel || ""}`;
    if (sig === lastEvalBarSig) return;
    lastEvalBarSig = sig;

    evalBarEl.style.display = "block";
    evalBarEl.style.left = `${barLeft}px`;
    evalBarEl.style.top = `${barTop}px`;
    evalBarEl.style.height = `${barH}px`;
    evalBarEl.style.width = `${barW}px`;

    const pct = (whiteRatio * 100).toFixed(1) + "%";
    evalFillEl.style.height = pct;
    if (flipped) {
      evalFillEl.style.top = "0";
      evalFillEl.style.bottom = "auto";
    } else {
      evalFillEl.style.bottom = "0";
      evalFillEl.style.top = "auto";
    }

    const whiteAhead = cp >= 0;
    const txt = pending && whiteCp == null ? "..." : (unavailable && whiteCp == null ? "—" : formatCompactEval(cp));
    evalValEl.textContent = txt;

    // Position score label on the advantaged side with contrasting ink
    const whiteAtBottom = !flipped;
    const putBottom = whiteAhead ? whiteAtBottom : !whiteAtBottom;
    if (putBottom) {
      evalValEl.style.bottom = "5px";
      evalValEl.style.top = "auto";
      evalSrcEl.style.top = "4px";
      evalSrcEl.style.bottom = "auto";
    } else {
      evalValEl.style.top = "5px";
      evalValEl.style.bottom = "auto";
      evalSrcEl.style.bottom = "4px";
      evalSrcEl.style.top = "auto";
    }
    evalValEl.style.color = whiteAhead ? "#15171E" : "#F5F2EC";
    evalSrcEl.style.color = whiteAhead ? "#B9BDCB" : "#5B6070";
    evalSrcEl.textContent = /lichess/i.test(sourceLabel || "") ? "LI" : "SF";
  }

  function renderReviewBoard({ rect, flipped, fen, fromSq, toSq, rec }) {
    if (!rect || rect.width < 40 || !fen || !root.ClaudeCore) {
      clear();
      return;
    }
    const rSig = `${Math.round(rect.left)}:${Math.round(rect.top)}:${Math.round(rect.width)}:${Math.round(rect.height)}`;
    const vSig = `REV|${Math.round(rect.width)}x${Math.round(rect.height)}|${!!flipped}|${fen}|${fromSq || ""}|${toSq || ""}|${rec ? `${rec.ply}:${rec.cls}` : ""}`;

    if (rSig !== lastRectSig) {
      positionLayer(rect);
      lastRectSig = rSig;
    } else if (layerEl && layerEl.style.display === "none") {
      layerEl.style.display = "block";
    }

    if (vSig === lastVisualSig) return;
    lastVisualSig = vSig;
    clearAnimTimers();
    layerEl.innerHTML = "";

    const wrap = document.createElement("div");
    wrap.className = "review-board-wrap";
    layerEl.appendChild(wrap);

    const sq = rect.width / 8;
    const state = root.ClaudeCore.fenToBoardState(fen);
    const clsName = rec ? rec.cls : null;
    const clsInfo = clsName ? CLS_STYLES[clsName] : null;
    const fromLow = fromSq ? fromSq.toLowerCase() : null;
    const toLow = toSq ? toSq.toLowerCase() : null;

    // 64 Squares
    for (let r = 1; r <= 8; r++) {
      for (let f = 1; f <= 8; f++) {
        const sqName = root.ClaudeCore.squareName(f, r);
        const col = flipped ? 8 - f : f - 1;
        const row = flipped ? r - 1 : 8 - r;
        const isLight = ((f + r) % 2) === 1;
        const tile = document.createElement("div");
        tile.style.cssText = `position:absolute;left:${col * sq}px;top:${row * sq}px;width:${Math.ceil(sq)}px;height:${Math.ceil(sq)}px;background:${isLight ? "#E8EBE0" : "#738A66"};`;

        if (sqName === fromLow) {
          const hl = document.createElement("div");
          hl.style.cssText = "position:absolute;inset:0;background:rgba(246,232,120,0.45);";
          tile.appendChild(hl);
        } else if (sqName === toLow && clsName !== "great" && clsName !== "brilliant") {
          const hl = document.createElement("div");
          hl.style.cssText = `position:absolute;inset:0;background:${clsInfo ? clsInfo.tint : "#F6E878"};opacity:0.46;`;
          tile.appendChild(hl);
        }
        wrap.appendChild(tile);
      }
    }

    // Move Arrow (under pieces)
    if (fromLow && toLow && fromLow !== toLow && clsName !== "brilliant") {
      const mFrom = sqMetrics(rect, fromLow, flipped);
      const mTo = sqMetrics(rect, toLow, flipped);
      if (mFrom && mTo) {
        const aColor = (clsName === "mistake" || clsName === "blunder" || clsName === "miss")
          ? (clsInfo ? clsInfo.color : THEME.warning)
          : "#66A8E0";
        const svg = createArrowSvg(rect, [{ x1: mFrom.cx, y1: mFrom.cy, x2: mTo.cx, y2: mTo.cy, sq, color: aColor, opacity: 0.76 }]);
        svg.style.zIndex = "20";
        wrap.appendChild(svg);
      }
    }

    // Pieces
    if (state && state.board) {
      for (let r = 1; r <= 8; r++) {
        for (let f = 1; f <= 8; f++) {
          const p = state.board[r][f];
          if (!p) continue;
          const col = flipped ? 8 - f : f - 1;
          const row = flipped ? r - 1 : 8 - r;
          const el = document.createElement("div");
          el.className = "review-piece";
          el.style.left = `${col * sq}px`;
          el.style.top = `${row * sq}px`;
          el.style.width = `${sq}px`;
          el.style.height = `${sq}px`;
          el.style.fontSize = `${Math.max(18, Math.floor(sq * 0.74))}px`;
          el.style.color = p.color === "white" ? "#FCFCFA" : "#1A1C22";
          el.style.textShadow = p.color === "white" ? "0 1px 2px rgba(0,0,0,0.65)" : "0 1px 2px rgba(255,255,255,0.35)";
          el.style.zIndex = "30";
          el.textContent = (PIECE_UNICODE[p.color] && PIECE_UNICODE[p.color][p.kind]) || "?";
          wrap.appendChild(el);
        }
      }
    }

    // Classification badge or animated banner
    if (clsName === "great" || clsName === "brilliant") {
      playClassificationAnim(rect, flipped, clsName, fromLow, toLow);
    } else if (clsInfo && toLow) {
      const mTo = sqMetrics(rect, toLow, flipped);
      if (mTo) addCornerBadge(mTo, clsInfo.sym, clsInfo.color, false, 42);
    }
  }

  root.ClaudeOverlay = {
    renderLive,
    renderReviewBoard,
    renderEvalBar,
    clearEvalBar,
    clear,
  };
})(typeof globalThis !== "undefined" ? globalThis : self);
