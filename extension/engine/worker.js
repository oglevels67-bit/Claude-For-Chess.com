// Claude 6 Gemini Edition — Dedicated Search Web Worker
// Loaded either directly or via Blob importScripts() inside Chess.com / Lichess tabs
(function () {
  "use strict";

  // Allow direct Worker usage (e.g. from same-origin sandbox) as well as Blob importScripts bootstrap
  if (typeof globalThis.Claude1 === "undefined" && typeof importScripts === "function") {
    try {
      importScripts("./opening-book-data.js", "./claude-engine.js", "./claude-core.js");
    } catch (_) {
      // Fallback: caller already injected dependencies via Blob importScripts URLs
    }
  }

  let activeBatchId = null;
  let cancelledBatches = new Set();
  let ponderSeq = 0;

  self.onmessage = function (event) {
    const msg = event && event.data;
    if (!msg || !msg.type) return;
    const { id, type, payload } = msg;

    try {
      const Core = globalThis.ClaudeCore;
      const Engine = globalThis.Claude1;
      if (!Core || !Engine) {
        self.postMessage({ id, type: "error", error: "Claude engine not initialized in worker" });
        return;
      }

      if (type === "cancelPonder") {
        ponderSeq++;
        if (id != null) self.postMessage({ id, type: "result", data: { ok: true } });
        return;
      }

      if (type === "cancelBatch") {
        if (payload && payload.batchId != null) {
          cancelledBatches.add(payload.batchId);
        } else if (activeBatchId != null) {
          cancelledBatches.add(activeBatchId);
        }
        self.postMessage({ id, type: "result", data: { ok: true } });
        return;
      }

      if (type === "analyze") {
        ponderSeq++;
        const result = Core.analyzePosition(
          Object.assign({}, payload || {}, {
            onProgress: (snap) => {
              self.postMessage({ id, type: "progress", data: snap });
            },
          })
        );
        self.postMessage({ id, type: "result", data: result });
        return;
      }

      if (type === "ponder") {
        const myPonderSeq = ++ponderSeq;
        const fenOpp = payload.fenOpponentTurn;
        const selectedSide = payload.selectedSide;
        const opts = payload.options || {};

        const prep = Core.preparePonder(fenOpp, selectedSide, opts);
        if (!prep || !prep.replies || prep.replies.length === 0) {
          self.postMessage({ id, type: "result", data: null });
          return;
        }
        if (myPonderSeq !== ponderSeq) {
          self.postMessage({ id, type: "result", data: { premove: null, plans: {}, preempted: true } });
          return;
        }

        const plans = {};
        const cover = {};
        let covered = 0;
        let idx = 0;

        const stepReply = () => {
          if (myPonderSeq !== ponderSeq) {
            self.postMessage({ id, type: "result", data: { premove: null, plans: {}, preempted: true } });
            return;
          }
          if (idx >= prep.replies.length) {
            const finalized = Core.finalizePonder(fenOpp, selectedSide, plans, cover, covered);
            self.postMessage({ id, type: "result", data: finalized });
            return;
          }
          covered += Core.stepPonderReply(fenOpp, prep.replies[idx], selectedSide, plans, cover, opts);
          idx++;
          if (myPonderSeq !== ponderSeq) {
            self.postMessage({ id, type: "result", data: { premove: null, plans: {}, preempted: true } });
            return;
          }
          if (idx >= prep.replies.length) {
            const finalized = Core.finalizePonder(fenOpp, selectedSide, plans, cover, covered);
            self.postMessage({ id, type: "result", data: finalized });
          } else {
            setTimeout(stepReply, 0);
          }
        };

        setTimeout(stepReply, 0);
        return;
      }

      if (type === "revalidate") {
        ponderSeq++;
        const res = Core.revalidatePremove(payload.fen, payload.premoveUci, payload.selectedSide, payload.options || {});
        self.postMessage({ id, type: "result", data: res });
        return;
      }

      if (type === "reviewLocal") {
        const res = Core.ReviewHelpers.localEvalPosition(
          payload.fen,
          payload.onlyMoves || null,
          payload.evalOpts || { fast: true }
        );
        self.postMessage({ id, type: "result", data: res });
        return;
      }

      if (type === "reviewBatch") {
        activeBatchId = id;
        const { startFen, ucis, sans, cachedEvals, existingPlies } = payload || {};
        const built = Core.ReviewHelpers.buildPositions(startFen, ucis || [], sans);
        if (!built) {
          self.postMessage({ id, type: "result", data: { plies: [], fens: [], sans: [], cancelled: true } });
          return;
        }

        const total = (ucis || []).length;
        const fens = built.fens;
        const legalCounts = built.legalCounts;
        const cleanSans = built.sans;
        const posCache = new Map(cachedEvals ? Object.entries(cachedEvals) : []);
        const plies = new Array(total).fill(null);

        if (Array.isArray(existingPlies)) {
          for (let i = 0; i < total; i++) {
            if (existingPlies[i] && existingPlies[i].uci === ucis[i]) {
              plies[i] = existingPlies[i];
            }
          }
        }

        const evalPos = (fenIdx) => {
          const fen = fens[fenIdx];
          if (!fen) return null;
          if (posCache.has(fen)) return posCache.get(fen);
          const ev = Core.ReviewHelpers.localEvalPosition(fen, null, { fast: true });
          if (ev) posCache.set(fen, ev);
          return ev;
        };

        let ply = 1;
        const stepBatch = () => {
          if (cancelledBatches.has(id)) {
            cancelledBatches.delete(id);
            if (activeBatchId === id) activeBatchId = null;
            self.postMessage({ id, type: "result", data: { plies, fens, sans: cleanSans, legalCounts, cancelled: true } });
            return;
          }

          if (ply > total) {
            if (activeBatchId === id) activeBatchId = null;
            self.postMessage({ id, type: "result", data: { plies, fens, sans: cleanSans, legalCounts, cancelled: false } });
            return;
          }

          if (plies[ply - 1]) {
            self.postMessage({ id, type: "progress", data: { ply, total, rec: plies[ply - 1] } });
            ply++;
            setTimeout(stepBatch, 0);
            return;
          }

          const fenBefore = fens[ply - 1];
          const fenAfter = fens[ply];
          const legalBefore = legalCounts[ply - 1] || 0;
          const legalAfter = legalCounts[ply] || 0;

          let beforeRes = null;
          let afterRes = null;

          if (legalBefore > 1) {
            beforeRes = evalPos(ply - 1);
            if (legalAfter > 0) {
              afterRes = evalPos(ply);
            }
          } else if (legalAfter > 0 && ply < total && (legalCounts[ply] || 0) > 1) {
            afterRes = posCache.get(fenAfter) || null;
          }

          const prevRec = ply >= 2 ? plies[ply - 2] : null;
          const rec = Core.ReviewHelpers.classifyPlyWithEvalData({
            ply,
            uci: ucis[ply - 1],
            fenBefore,
            fenAfter,
            legalBefore,
            legalAfter,
            prevRec,
            san: cleanSans[ply - 1],
            d0: beforeRes && beforeRes.primary,
            d1: afterRes ? afterRes.primary : null,
            secondWhiteCp: beforeRes ? beforeRes.secondWhiteCp : null,
            backendLabel: "Claude 6.0 Local",
          });

          if (rec) {
            plies[ply - 1] = rec;
            self.postMessage({
              id,
              type: "progress",
              data: { ply, total, rec, fenBefore, fenAfter, beforeRes, afterRes },
            });
          }

          ply++;
          setTimeout(stepBatch, 0);
        };

        stepBatch();
        return;
      }

      if (type === "clearHash") {
        Engine.clearHash();
        self.postMessage({ id, type: "result", data: { ok: true } });
        return;
      }

      if (type === "selfTest") {
        const res = Core.FairPlay.runSelfTest();
        self.postMessage({ id, type: "result", data: res });
        return;
      }

      self.postMessage({ id, type: "error", error: "Unknown worker command: " + type });
    } catch (err) {
      self.postMessage({ id, type: "error", error: String(err && err.message ? err.message : err) });
    }
  };
})();
