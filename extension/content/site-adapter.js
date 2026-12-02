// Claude 5 — Chess.com & Lichess DOM Adapter
// Authoritative board, move-list replay, clock, orientation, native-premove, health & move execution adapter
(function (root) {
  "use strict";

  const STD_START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
  const CHESSCOM_TYPE_MAP = { p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king" };
  const PIECE_FEN_CHAR = {
    white: { pawn: "P", knight: "N", bishop: "B", rook: "R", queen: "Q", king: "K" },
    black: { pawn: "p", knight: "n", bishop: "b", rook: "r", queen: "q", king: "k" },
  };

  function detectSite() {
    const host = (location && location.hostname ? location.hostname : "").toLowerCase();
    if (host.includes("chess.com")) return "chess.com";
    if (host.includes("lichess.org")) return "lichess.org";
    return "unknown";
  }

  function findBoardElement(site) {
    if (site === "chess.com") {
      return (
        document.querySelector("wc-chess-board") ||
        document.querySelector("chess-board") ||
        document.querySelector("#board-single") ||
        document.querySelector(".board")
      );
    }
    if (site === "lichess.org") {
      return document.querySelector("cg-board");
    }
    return null;
  }

  function isBoardFlipped(site, boardEl) {
    if (!boardEl) return false;
    if (site === "chess.com") {
      if (
        boardEl.classList.contains("flipped") ||
        boardEl.hasAttribute("flipped") ||
        boardEl.flipped === true ||
        boardEl.closest(".flipped")
      ) {
        return true;
      }
      // Coordinate fallback: if rank "1" sits near top of board SVG coordinates, board is flipped for Black
      const coordSvg = boardEl.querySelector("svg.coordinates, .coordinates");
      if (coordSvg) {
        const texts = coordSvg.querySelectorAll("text");
        for (const t of texts) {
          if ((t.textContent || "").trim() === "1") {
            const y = parseFloat(t.getAttribute("y") || "");
            if (!Number.isNaN(y) && y < 25) return true;
          }
        }
      }
      // Geometric rank-Y fallback from DOM piece positions (handles rematch/re-mounted boards)
      const pieces = boardEl.querySelectorAll(".piece");
      let lowRank = 9, highRank = 0;
      let lowEl = null, highEl = null;
      for (const p of pieces) {
        for (const cls of p.classList) {
          const m = cls.match(/^square-([1-8])([1-8])$/);
          if (m) {
            const rk = parseInt(m[2], 10);
            if (rk < lowRank) { lowRank = rk; lowEl = p; }
            if (rk > highRank) { highRank = rk; highEl = p; }
            break;
          }
        }
      }
      if (lowEl && highEl && lowRank < highRank) {
        const yLow = lowEl.getBoundingClientRect().top;
        const yHigh = highEl.getBoundingClientRect().top;
        if (yLow > 0 && yHigh > 0 && Math.abs(yLow - yHigh) > 8) {
          return yLow < yHigh;
        }
      }
      return false;
    }
    if (site === "lichess.org") {
      const wrap = boardEl.closest(".cg-wrap");
      if (wrap) {
        if (wrap.classList.contains("orientation-black")) return true;
        if (wrap.classList.contains("orientation-white")) return false;
      }
      // Geometric fallback comparing White vs Black starting piece Y coords on early boards
      const whites = boardEl.querySelectorAll("piece.white");
      const blacks = boardEl.querySelectorAll("piece.black");
      if (whites.length >= 10 && blacks.length >= 10) {
        let wSum = 0, wCnt = 0, bSum = 0, bCnt = 0;
        for (const el of whites) { wSum += el.getBoundingClientRect().top; wCnt++; }
        for (const el of blacks) { bSum += el.getBoundingClientRect().top; bCnt++; }
        if (wCnt > 0 && bCnt > 0 && Math.abs((wSum / wCnt) - (bSum / bCnt)) > 20) {
          return (wSum / wCnt) < (bSum / bCnt);
        }
      }
      return false;
    }
    return false;
  }

  function parseChessComPieces(boardEl) {
    const grid = Array.from({ length: 8 }, () => Array(8).fill(null));
    let count = 0;
    let dragging = false;
    const pieces = boardEl.querySelectorAll(".piece");
    for (const el of pieces) {
      if (el.classList.contains("dragging")) {
        dragging = true;
      }
      if (el.classList.contains("fading") || el.classList.contains("ghost")) continue;
      if (el.style && (el.style.display === "none" || el.style.opacity === "0")) continue;

      let color = null;
      let kind = null;
      let sq = null;
      for (const cls of el.classList) {
        if (/^[wb][pnbrqk]$/.test(cls)) {
          color = cls[0] === "w" ? "white" : "black";
          kind = CHESSCOM_TYPE_MAP[cls[1]];
        } else if (/^square-[1-8][1-8]$/.test(cls)) {
          const f = parseInt(cls[7], 10); // 1..8
          const r = parseInt(cls[8], 10); // 1..8
          sq = { f, r };
        }
      }
      if (color && kind && sq) {
        grid[8 - sq.r][sq.f - 1] = { color, kind };
        count++;
      }
    }
    return { grid, count, dragging };
  }

  function parseLichessPieces(boardEl, flipped) {
    const grid = Array.from({ length: 8 }, () => Array(8).fill(null));
    let count = 0;
    let dragging = false;
    const rect = boardEl.getBoundingClientRect();
    if (!rect || rect.width < 40) return { grid, count, dragging };
    const sqSize = rect.width / 8;
    const pieces = boardEl.querySelectorAll("piece:not(.ghost)");
    for (const el of pieces) {
      if (el.classList.contains("dragging")) {
        dragging = true;
      }
      if (el.classList.contains("fading")) continue;
      const color = el.classList.contains("white") ? "white" : (el.classList.contains("black") ? "black" : null);
      let kind = null;
      for (const k of ["pawn", "knight", "bishop", "rook", "queen", "king"]) {
        if (el.classList.contains(k)) { kind = k; break; }
      }
      if (!color || !kind) continue;

      let col = -1, row = -1;
      const tr = el.style.transform || "";
      const mPx = tr.match(/translate\(([-\d.]+)px,\s*([-\d.]+)px\)/);
      const mPct = tr.match(/translate\(([-\d.]+)%,\s*([-\d.]+)%\)/);
      if (mPx) {
        col = Math.round(parseFloat(mPx[1]) / sqSize);
        row = Math.round(parseFloat(mPx[2]) / sqSize);
      } else if (mPct) {
        col = Math.round(parseFloat(mPct[1]) / 100);
        row = Math.round(parseFloat(mPct[2]) / 100);
      } else {
        const pRect = el.getBoundingClientRect();
        col = Math.round((pRect.left - rect.left) / sqSize);
        row = Math.round((pRect.top - rect.top) / sqSize);
      }
      if (col < 0 || col > 7 || row < 0 || row > 7) continue;
      const fileIdx = flipped ? (7 - col) : col;
      const rankIdxFromTop = flipped ? (7 - row) : row; // 0 = rank 8
      grid[rankIdxFromTop][fileIdx] = { color, kind };
      count++;
    }
    return { grid, count, dragging };
  }

  function gridToPlacement(grid) {
    const rows = [];
    for (let r = 0; r < 8; r++) {
      let row = "";
      let empty = 0;
      for (let f = 0; f < 8; f++) {
        const p = grid[r][f];
        if (!p) {
          empty++;
        } else {
          if (empty > 0) { row += empty; empty = 0; }
          row += PIECE_FEN_CHAR[p.color][p.kind];
        }
      }
      if (empty > 0) row += empty;
      rows.push(row);
    }
    return rows.join("/");
  }

  function extractSanListChessCom() {
    const moveNodes = document.querySelectorAll(
      "wc-simple-move-list .node, .move-list-component .node, vertical-move-list .node, [data-ply].node"
    );
    const sans = [];
    let selectedIdx = -1;
    for (const node of moveNodes) {
      if (node.closest(".result-row") || node.classList.contains("result")) continue;
      let san = "";
      const fig = node.querySelector("[data-figurine]");
      if (fig) {
        const prefix = fig.getAttribute("data-figurine") || "";
        const txt = (node.textContent || "").replace(/\s+/g, "").trim();
        san = prefix && !txt.startsWith(prefix) ? prefix + txt : txt;
      } else {
        san = (node.textContent || "").replace(/\s+/g, "").trim();
      }
      san = san.replace(/[!?]+$/, "");
      if (!san || /^\d+\.{1,3}$/.test(san)) continue;
      if (node.classList.contains("selected") || node.getAttribute("aria-selected") === "true") {
        selectedIdx = sans.length;
      }
      sans.push(san);
    }
    const viewPly = selectedIdx >= 0 && selectedIdx < sans.length - 1 ? selectedIdx + 1 : null;
    return { sans, viewPly };
  }

  function extractSanListLichess() {
    const nodes = document.querySelectorAll("l4x kwdb, rm6 kwdb, .tview2 move");
    const sans = [];
    let selectedIdx = -1;
    for (const node of nodes) {
      const san = (node.textContent || "").replace(/\s+/g, "").replace(/[!?]+$/, "").trim();
      if (!san) continue;
      if (node.classList.contains("active") || node.classList.contains("a1t")) {
        selectedIdx = sans.length;
      }
      sans.push(san);
    }
    const viewPly = selectedIdx >= 0 && selectedIdx < sans.length - 1 ? selectedIdx + 1 : null;
    return { sans, viewPly };
  }

  function matchSanToUci(fen, rawSan) {
    const C1 = root.Claude1;
    if (!C1 || !rawSan) return null;
    const legal = C1.legalMoves(fen);
    if (!legal || legal.length === 0) return null;
    const cleanTarget = rawSan.replace(/[+#!?]/g, "").replace(/0-0-0/g, "O-O-O").replace(/0-0/g, "O-O");

    for (const uci of legal) {
      const san = C1.moveToSan(fen, uci);
      if (san && san.replace(/[+#!?]/g, "") === cleanTarget) {
        return { uci, san };
      }
    }
    return null;
  }

  let replayCache = { key: "", startFen: STD_START_FEN, ucis: [], sans: [], endFen: STD_START_FEN, ok: false };

  function resetReplayCache() {
    replayCache = { key: "", startFen: STD_START_FEN, ucis: [], sans: [], endFen: STD_START_FEN, ok: false };
  }

  function replayMovesFromStart(sans) {
    const C1 = root.Claude1;
    if (!C1 || !sans || sans.length === 0) return null;
    const cacheKey = sans.join("|");
    if (replayCache.key === cacheKey && replayCache.ok) {
      return replayCache;
    }

    // Incremental extension if new SAN was simply appended to cached prefix
    if (
      replayCache.ok &&
      sans.length === replayCache.sans.length + 1 &&
      sans.slice(0, replayCache.sans.length).join("|") === replayCache.key
    ) {
      const matched = matchSanToUci(replayCache.endFen, sans[sans.length - 1]);
      if (matched) {
        const nextFen = C1.applyMove(replayCache.endFen, matched.uci);
        if (nextFen) {
          replayCache = {
            key: cacheKey,
            startFen: STD_START_FEN,
            ucis: replayCache.ucis.concat([matched.uci]),
            sans: replayCache.sans.concat([matched.san]),
            endFen: nextFen,
            ok: true,
          };
          return replayCache;
        }
      }
    }

    let curFen = STD_START_FEN;
    const ucis = [];
    const cleanSans = [];
    for (let i = 0; i < sans.length; i++) {
      const matched = matchSanToUci(curFen, sans[i]);
      if (!matched) {
        return null;
      }
      const nextFen = C1.applyMove(curFen, matched.uci);
      if (!nextFen) return null;
      ucis.push(matched.uci);
      cleanSans.push(matched.san);
      curFen = nextFen;
    }

    replayCache = { key: cacheKey, startFen: STD_START_FEN, ucis, sans: cleanSans, endFen: curFen, ok: true };
    return replayCache;
  }

  // If DOM board pieces render 1 tick before SAN move list updates, bridge cleanly via 1 legal move
  function resolveNextStepFromBase(baseFen, baseUcis, baseSans, domPlacement) {
    const C1 = root.Claude1;
    if (!C1 || !baseFen || !domPlacement) return null;
    const legal = C1.legalMoves(baseFen);
    if (!legal) return null;
    let found = null;
    for (const uci of legal) {
      const nextFen = C1.applyMove(baseFen, uci);
      if (nextFen && nextFen.split(" ")[0] === domPlacement) {
        // Avoid ambiguity if two underpromotions produce identical placement? Take queen/first
        if (!found || uci.endsWith("q")) {
          const san = C1.moveToSan(baseFen, uci) || uci;
          found = {
            endFen: nextFen,
            ucis: baseUcis.concat([uci]),
            sans: baseSans.concat([san]),
          };
          if (!uci[4] || uci[4] === "q") break;
        }
      }
    }
    return found;
  }

  function hasNativePremove(site, boardEl) {
    if (!boardEl) return false;
    if (site === "chess.com") {
      const hls = boardEl.querySelectorAll(".highlight, .premove");
      for (const hl of hls) {
        if (hl.classList.contains("premove")) return true;
        const styleBg = (hl.style && hl.style.backgroundColor ? hl.style.backgroundColor : "").toLowerCase();
        // Chess.com native premove highlight uses crimson/red tones
        if (styleBg.includes("244, 42") || styleBg.includes("236, 64") || styleBg.includes("224, 40")) {
          return true;
        }
      }
      return false;
    }
    if (site === "lichess.org") {
      return !!boardEl.querySelector("square.premove-dest, square.current-premove");
    }
    return false;
  }

  function inferTurnFromHighlights(site, boardEl, grid) {
    if (site === "chess.com") {
      const hls = boardEl.querySelectorAll(".highlight");
      for (const hl of hls) {
        if (hl.classList.contains("premove")) continue;
        const styleBg = (hl.style && hl.style.backgroundColor ? hl.style.backgroundColor : "").toLowerCase();
        if (styleBg.includes("244, 42") || styleBg.includes("236, 64")) continue;
        for (const cls of hl.classList) {
          const m = cls.match(/^square-([1-8])([1-8])$/);
          if (m) {
            const f = parseInt(m[1], 10) - 1;
            const r = 8 - parseInt(m[2], 10);
            const p = grid[r] && grid[r][f];
            if (p) return p.color === "white" ? "black" : "white";
          }
        }
      }
    } else if (site === "lichess.org") {
      const lm = boardEl.querySelectorAll("square.last-move");
      const rect = boardEl.getBoundingClientRect();
      if (lm.length > 0 && rect.width > 40) {
        const sqSize = rect.width / 8;
        const flipped = isBoardFlipped(site, boardEl);
        for (const s of lm) {
          const rRect = s.getBoundingClientRect();
          const col = Math.round((rRect.left - rect.left) / sqSize);
          const row = Math.round((rRect.top - rect.top) / sqSize);
          if (col >= 0 && col < 8 && row >= 0 && row < 8) {
            const fileIdx = flipped ? 7 - col : col;
            const rankIdx = flipped ? 7 - row : row;
            const p = grid[rankIdx] && grid[rankIdx][fileIdx];
            if (p) return p.color === "white" ? "black" : "white";
          }
        }
      }
    }
    return null;
  }

  function parseClockText(txt) {
    if (!txt) return null;
    const clean = txt.trim();
    const parts = clean.split(":").map((x) => parseFloat(x));
    if (parts.some(Number.isNaN)) return null;
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    if (parts.length === 1) return parts[0];
    return null;
  }

  function readClocks(site, flipped) {
    let bottomText = null;
    let topText = null;
    if (site === "chess.com") {
      const bot = document.querySelector(".clock-bottom .clock-time-monospace, #board-layout-player-bottom .clock-time-monospace");
      const top = document.querySelector(".clock-top .clock-time-monospace, #board-layout-player-top .clock-time-monospace");
      bottomText = bot ? bot.textContent : null;
      topText = top ? top.textContent : null;
    } else if (site === "lichess.org") {
      const bot = document.querySelector(".rclock-bottom .time");
      const top = document.querySelector(".rclock-top .time");
      bottomText = bot ? bot.textContent : null;
      topText = top ? top.textContent : null;
    }
    const bottomSec = parseClockText(bottomText);
    const topSec = parseClockText(topText);
    return {
      whiteClock: flipped ? topSec : bottomSec,
      blackClock: flipped ? bottomSec : topSec,
      clockOk: bottomSec !== null || topSec !== null,
    };
  }

  function inferCastlingFromPlacement(grid) {
    let c = "";
    const wK = grid[7][4] && grid[7][4].color === "white" && grid[7][4].kind === "king";
    if (wK && grid[7][7] && grid[7][7].color === "white" && grid[7][7].kind === "rook") c += "K";
    if (wK && grid[7][0] && grid[7][0].color === "white" && grid[7][0].kind === "rook") c += "Q";
    const bK = grid[0][4] && grid[0][4].color === "black" && grid[0][4].kind === "king";
    if (bK && grid[0][7] && grid[0][7].color === "black" && grid[0][7].kind === "rook") c += "k";
    if (bK && grid[0][0] && grid[0][0].color === "black" && grid[0][0].kind === "rook") c += "q";
    return c || "-";
  }

  function getSnapshot(sideOverride) {
    const site = detectSite();
    const boardEl = findBoardElement(site);
    if (!boardEl) return null;

    const rect = boardEl.getBoundingClientRect();
    if (!rect || rect.width < 80 || rect.height < 80) return null;

    const flipped = isBoardFlipped(site, boardEl);
    const myColor = flipped ? "black" : "white";
    const parsed = site === "chess.com" ? parseChessComPieces(boardEl) : parseLichessPieces(boardEl, flipped);
    if (parsed.count < 2) return null;

    const domPlacement = gridToPlacement(parsed.grid);
    const extracted = site === "chess.com" ? extractSanListChessCom() : extractSanListLichess();

    if (extracted.sans.length === 0 && domPlacement === STD_START_FEN.split(" ")[0]) {
      replayCache = { key: "", startFen: STD_START_FEN, ucis: [], sans: [], endFen: STD_START_FEN, ok: true };
    }

    const replayed = extracted.sans.length > 0 ? replayMovesFromStart(extracted.sans) : null;

    let fen = null;
    let ucis = [];
    let sans = [];
    let ply = 0;

    if (replayed && replayed.endFen.split(" ")[0] === domPlacement) {
      fen = replayed.endFen;
      ucis = replayed.ucis;
      sans = replayed.sans;
      ply = ucis.length;
    } else if (domPlacement === STD_START_FEN.split(" ")[0] && extracted.sans.length === 0) {
      fen = STD_START_FEN;
      ply = 0;
    } else {
      // Check if piece layer moved 1 ply ahead of the DOM move-list
      const baseFen = replayed && replayed.ok ? replayed.endFen : (replayCache.ok ? replayCache.endFen : null);
      const baseUcis = replayed && replayed.ok ? replayed.ucis : (replayCache.ok ? replayCache.ucis : []);
      const baseSans = replayed && replayed.ok ? replayed.sans : (replayCache.ok ? replayCache.sans : []);
      const stepped = baseFen ? resolveNextStepFromBase(baseFen, baseUcis, baseSans, domPlacement) : null;

      if (stepped) {
        fen = stepped.endFen;
        ucis = stepped.ucis;
        sans = stepped.sans;
        ply = ucis.length;
      } else {
        let turn = inferTurnFromHighlights(site, boardEl, parsed.grid);
        if (!turn && extracted.sans.length > 0) {
          turn = extracted.sans.length % 2 === 1 ? "black" : "white";
        }
        if (!turn) turn = sideOverride || myColor || "white";
        const castling = inferCastlingFromPlacement(parsed.grid);
        const fullmove = extracted.sans.length > 0 ? Math.floor(extracted.sans.length / 2) + 1 : 1;
        fen = `${domPlacement} ${turn === "black" ? "b" : "w"} ${castling} - 0 ${fullmove}`;
        ply = extracted.sans.length;
        sans = extracted.sans;
      }
    }

    const turnChar = (fen.split(" ")[1] || "w");
    const turn = turnChar === "b" ? "black" : "white";
    const clocks = readClocks(site, flipped);

    const gameOverEl = document.querySelector(
      ".game-over-modal-component, .board-modal-container-container, .rcontrols .result-wrap .status"
    );
    const over = !!(gameOverEl && gameOverEl.offsetParent !== null);

    return {
      site,
      boardEl,
      rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
      flipped,
      myColor,
      turn,
      fen,
      placement: domPlacement,
      pieceCount: parsed.count,
      dragging: !!parsed.dragging,
      nativePremove: hasNativePremove(site, boardEl),
      ply,
      viewPly: extracted.viewPly,
      ucis,
      sans,
      startFen: STD_START_FEN,
      whiteClock: clocks.whiteClock,
      blackClock: clocks.blackClock,
      clockOk: clocks.clockOk,
      over,
      sessionId: `${site}:${myColor}:${location.pathname}`,
    };
  }

  function getHealth() {
    const site = detectSite();
    if (site === "unknown") {
      return { ok: false, status: "warn", site: "other", boardDetected: false, label: "Open Chess.com or Lichess" };
    }
    const snap = getSnapshot();
    if (!snap) {
      return { ok: false, status: "warn", site, boardDetected: false, label: `${site}: waiting for board` };
    }
    return {
      ok: true,
      status: "ok",
      site,
      boardDetected: true,
      pieceCount: snap.pieceCount,
      turn: snap.turn,
      myColor: snap.myColor,
      flipped: snap.flipped,
      ply: snap.ply,
      clockOk: snap.clockOk,
      label: `${site} connected • ${snap.pieceCount} pcs • ${snap.turn.toUpperCase()}`,
    };
  }

  function squareCenterClient(boardEl, sq, flipped) {
    const rect = boardEl.getBoundingClientRect();
    const file = sq.charCodeAt(0) - 97; // 0..7
    const rank = parseInt(sq[1], 10) - 1; // 0..7
    const col = flipped ? 7 - file : file;
    const row = flipped ? rank : 7 - rank;
    const sqW = rect.width / 8;
    const sqH = rect.height / 8;
    return {
      x: rect.left + (col + 0.5) * sqW,
      y: rect.top + (row + 0.5) * sqH,
    };
  }

  function dispatchPointer(target, type, x, y, buttons) {
    if (!target) return;
    const pOpts = {
      bubbles: true,
      cancelable: true,
      composed: true,
      view: window,
      clientX: x,
      clientY: y,
      button: 0,
      buttons,
      pointerId: 1,
      pointerType: "mouse",
      isPrimary: true,
    };
    try {
      target.dispatchEvent(new PointerEvent(type, pOpts));
    } catch (_) {}
  }

  function dispatchMouse(target, type, x, y, buttons) {
    if (!target) return;
    const mOpts = {
      bubbles: true,
      cancelable: true,
      composed: true,
      view: window,
      clientX: x,
      clientY: y,
      button: 0,
      buttons,
    };
    try {
      target.dispatchEvent(new MouseEvent(type, mOpts));
    } catch (_) {}
  }

  function clickPromotionChoice(site, moverColor, promo) {
    if (!promo) return false;
    if (site === "chess.com") {
      const pColor = moverColor === "black" ? "b" : "w";
      const promoEl =
        document.querySelector(`.promotion-window .promotion-piece.${pColor}${promo}`) ||
        document.querySelector(`.promotion-piece.${pColor}${promo}`) ||
        document.querySelector(`[data-piece="${pColor}${promo}"]`);
      if (promoEl) {
        promoEl.click();
        return true;
      }
    } else if (site === "lichess.org") {
      const roleMap = { q: "queen", r: "rook", b: "bishop", n: "knight" };
      const role = roleMap[promo] || "queen";
      const promoEl = document.querySelector(
        `#promotion-choice .${role}, .promotion-choice square[data-role="${role}"]`
      );
      if (promoEl) {
        promoEl.click();
        return true;
      }
    }
    return false;
  }

  function pickBoardTarget(boardEl, x, y) {
    const el = document.elementFromPoint(x, y);
    if (el && (boardEl.contains(el) || el === boardEl)) return el;
    return boardEl;
  }

  function executeMove(uci, snapshot, onDone) {
    if (!uci || uci.length < 4 || !snapshot || !snapshot.boardEl) {
      if (onDone) onDone(false);
      return false;
    }
    const boardEl = snapshot.boardEl;
    const site = snapshot.site;
    const fromSq = uci.slice(0, 2).toLowerCase();
    const toSq = uci.slice(2, 4).toLowerCase();
    const promo = uci[4] || "";
    const moverColor = snapshot.turn === "black" ? "black" : "white";
    const expectedFen = snapshot.fen;

    const fromPt = squareCenterClient(boardEl, fromSq, snapshot.flipped);
    const toPt = squareCenterClient(boardEl, toSq, snapshot.flipped);
    const midPt = { x: (fromPt.x + toPt.x) * 0.5, y: (fromPt.y + toPt.y) * 0.5 };

    // 1) Atomic Pointer + Mouse Drag sequence (works across Chess.com wc-chess-board & Lichess cg-board)
    const fromTarget = pickBoardTarget(boardEl, fromPt.x, fromPt.y);
    dispatchPointer(fromTarget, "pointerdown", fromPt.x, fromPt.y, 1);
    dispatchMouse(fromTarget, "mousedown", fromPt.x, fromPt.y, 1);

    setTimeout(() => {
      const midTarget = pickBoardTarget(boardEl, midPt.x, midPt.y);
      dispatchPointer(midTarget, "pointermove", midPt.x, midPt.y, 1);
      dispatchMouse(midTarget, "mousemove", midPt.x, midPt.y, 1);

      setTimeout(() => {
        const toTarget = pickBoardTarget(boardEl, toPt.x, toPt.y);
        dispatchPointer(toTarget, "pointermove", toPt.x, toPt.y, 1);
        dispatchMouse(toTarget, "mousemove", toPt.x, toPt.y, 1);
        dispatchPointer(toTarget, "pointerup", toPt.x, toPt.y, 0);
        dispatchMouse(toTarget, "mouseup", toPt.x, toPt.y, 0);
        dispatchMouse(toTarget, "click", toPt.x, toPt.y, 0);

        const handlePromotion = () => {
          if (!promo) return;
          if (!clickPromotionChoice(site, moverColor, promo)) {
            setTimeout(() => {
              if (!clickPromotionChoice(site, moverColor, promo)) {
                setTimeout(() => clickPromotionChoice(site, moverColor, promo), 55);
              }
            }, 45);
          }
        };

        // 2) Verify if move applied; only if board ignored drag and still on exact same FEN, run click-click fallback
        setTimeout(() => {
          const checkSnap = getSnapshot();
          if (checkSnap && checkSnap.fen === expectedFen && !checkSnap.nativePremove && checkSnap.turn === moverColor) {
            const ft = pickBoardTarget(boardEl, fromPt.x, fromPt.y);
            dispatchPointer(ft, "pointerdown", fromPt.x, fromPt.y, 1);
            dispatchMouse(ft, "mousedown", fromPt.x, fromPt.y, 1);
            dispatchPointer(ft, "pointerup", fromPt.x, fromPt.y, 0);
            dispatchMouse(ft, "mouseup", fromPt.x, fromPt.y, 0);
            dispatchMouse(ft, "click", fromPt.x, fromPt.y, 0);

            setTimeout(() => {
              const tt = pickBoardTarget(boardEl, toPt.x, toPt.y);
              dispatchPointer(tt, "pointerdown", toPt.x, toPt.y, 1);
              dispatchMouse(tt, "mousedown", toPt.x, toPt.y, 1);
              dispatchPointer(tt, "pointerup", toPt.x, toPt.y, 0);
              dispatchMouse(tt, "mouseup", toPt.x, toPt.y, 0);
              dispatchMouse(tt, "click", toPt.x, toPt.y, 0);
              handlePromotion();
              setTimeout(() => onDone && onDone(true), 45);
            }, 32);
          } else {
            handlePromotion();
            setTimeout(() => onDone && onDone(true), promo ? 65 : 10);
          }
        }, 36);
      }, 12);
    }, 10);

    return true;
  }

  root.ClaudeSiteAdapter = {
    detectSite,
    findBoardElement,
    getSnapshot,
    getHealth,
    hasNativePremove,
    resetReplayCache,
    executeMove,
    squareCenterClient,
  };
})(typeof globalThis !== "undefined" ? globalThis : self);
