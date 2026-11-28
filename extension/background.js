// Claude 7 — Background Service Worker (100% Free & Local Engine, Stockfish & Lichess Live Eval Relay)
"use strict";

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

const DEAD_HOST_COOLDOWN_MS = 5 * 60 * 1000;
let chessApiDeadUntil = 0;

chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.get(["claudeSettings"], (res) => {
    const merged = Object.assign({}, DEFAULT_SETTINGS, (res && res.claudeSettings) || {});
    chrome.storage.local.set({ claudeSettings: merged });
  });
});

async function fetchJsonWithTimeout(url, options, timeoutMs = 2400) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, Object.assign({}, options || {}, { signal: controller.signal }));
    if (!resp.ok) return { ok: false, status: resp.status };
    const json = await resp.json();
    return { ok: true, data: json };
  } catch (err) {
    return { ok: false, error: String(err && err.message ? err.message : err) };
  } finally {
    clearTimeout(timer);
  }
}

async function queryChessApi(fen, searchmoves) {
  if (Date.now() < chessApiDeadUntil) return { ok: false };
  const payload = { fen, depth: 13, variants: searchmoves ? 1 : 3 };
  if (searchmoves) payload.searchmoves = searchmoves;
  const res = await fetchJsonWithTimeout("https://chess-api.com/v1", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  }, 1800);
  if (res.ok && res.data) {
    return { ok: true, provider: "Stockfish API", data: res.data };
  }
  if (!res.status) {
    chessApiDeadUntil = Date.now() + DEAD_HOST_COOLDOWN_MS;
  }
  return { ok: false };
}

async function queryStockfishApi(fen, searchmoves) {
  if (searchmoves) {
    return queryChessApi(fen, searchmoves);
  }

  // stockfish.online responds reliably in ~500-900ms without hitting dead chess-api.com first
  const url = "https://stockfish.online/api/s/v2.php?fen=" + encodeURIComponent(fen) + "&depth=13";
  const primary = await fetchJsonWithTimeout(url, { method: "GET" }, 2600);
  if (primary.ok && primary.data && primary.data.success) {
    return { ok: true, provider: "Stockfish Online API", data: primary.data };
  }

  return queryChessApi(fen, null);
}

async function queryLichessApi(fen) {
  const url = "https://lichess.org/api/cloud-eval?fen=" + encodeURIComponent(fen) + "&multiPv=3";
  const res = await fetchJsonWithTimeout(url, { method: "GET" }, 1600);
  if (res.ok && res.data && Array.isArray(res.data.pvs) && res.data.pvs.length > 0) {
    return { ok: true, provider: "Lichess Cloud", data: res.data };
  }
  return { ok: false };
}

async function queryAutoStockfish(fen, searchmoves) {
  if (!searchmoves) {
    const lichess = await queryLichessApi(fen);
    if (lichess.ok) return lichess;
  }
  return queryStockfishApi(fen, searchmoves);
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || !msg.type) return false;

  if (msg.type === "CLAUDE_GET_DEFAULTS") {
    sendResponse({ defaults: DEFAULT_SETTINGS });
    return false;
  }

  if (msg.type === "CLAUDE_API_FETCH") {
    const { backend, fen, searchmoves } = msg.payload || {};
    (async () => {
      if (backend === "lichess") {
        sendResponse(await queryLichessApi(fen));
      } else if (backend === "auto") {
        sendResponse(await queryAutoStockfish(fen, searchmoves));
      } else {
        sendResponse(await queryStockfishApi(fen, searchmoves));
      }
    })();
    return true;
  }

  if (msg.type === "CLAUDE_RELAY_TO_ACTIVE_TAB") {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const tab = tabs && tabs[0];
      if (!tab || !tab.id) {
        sendResponse({ ok: false, error: "No active tab" });
        return;
      }
      chrome.tabs.sendMessage(tab.id, msg.payload, (resp) => {
        if (chrome.runtime.lastError) {
          sendResponse({ ok: false, error: chrome.runtime.lastError.message });
          return;
        }
        sendResponse(resp || { ok: true });
      });
    });
    return true;
  }

  return false;
});
