// Claude 6 Gemini Edition — Extension Popup Controller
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

  const els = {
    masterToggle: document.getElementById("master-toggle"),
    overlayToggle: document.getElementById("overlay-toggle"),
    liveReviewToggle: document.getElementById("live-review-toggle"),
    modeSelect: document.getElementById("mode-select"),
    styleSelect: document.getElementById("style-select"),
    eloSelect: document.getElementById("elo-select"),
    fairplaySelect: document.getElementById("fairplay-select"),
    autoplayToggle: document.getElementById("autoplay-toggle"),
    autoplayControls: document.getElementById("autoplay-controls"),
    delayModeSelect: document.getElementById("delay-mode-select"),
    variationToggle: document.getElementById("variation-toggle"),
    variationRow: document.getElementById("variation-row"),
    rangeSliders: document.getElementById("range-sliders"),
    fixedSlider: document.getElementById("fixed-slider"),
    minDelayInput: document.getElementById("min-delay-input"),
    maxDelayInput: document.getElementById("max-delay-input"),
    fixedDelayInput: document.getElementById("fixed-delay-input"),
    minDelayVal: document.getElementById("min-delay-val"),
    maxDelayVal: document.getElementById("max-delay-val"),
    fixedDelayVal: document.getElementById("fixed-delay-val"),
    toggleHudBtn: document.getElementById("toggle-hud-btn"),
    analyzeNowBtn: document.getElementById("analyze-now-btn"),
    healthDot: document.getElementById("health-dot"),
    healthText: document.getElementById("health-text"),
    statusPill: document.getElementById("status-pill"),
  };

  let cfg = Object.assign({}, DEFAULT_SETTINGS);

  function renderUI() {
    els.masterToggle.checked = !!cfg.enabled;
    els.overlayToggle.checked = !!cfg.overlayEnabled;
    els.liveReviewToggle.checked = !!cfg.liveReviewEnabled;
    els.modeSelect.value = cfg.engineMode || "Blitz";
    els.styleSelect.value = cfg.style || "Normal";
    els.eloSelect.value = cfg.eloSkill || "Full";
    els.fairplaySelect.value = cfg.fairPlay || "Off";
    els.autoplayToggle.checked = !!cfg.autoplayEnabled;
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
    els.statusPill.textContent = cfg.enabled ? `${String(cfg.engineMode).toUpperCase()} • ${String(cfg.style).toUpperCase()}` : "PAUSED";
  }

  function savePatch(patch) {
    cfg = Object.assign({}, cfg, patch);
    renderUI();
    chrome.storage.local.set({ claudeSettings: cfg });
  }

  function refreshHealth() {
    chrome.runtime.sendMessage({
      type: "CLAUDE_RELAY_TO_ACTIVE_TAB",
      payload: { type: "CLAUDE_GET_HEALTH" },
    }, (resp) => {
      if (chrome.runtime.lastError || !resp) {
        els.healthDot.className = "dot warn";
        els.healthText.textContent = "Open Chess.com or Lichess tab";
        return;
      }
      if (resp.boardDetected) {
        els.healthDot.className = "dot ok";
        els.healthText.textContent = resp.label || `${resp.site} connected`;
      } else if (resp.site === "chess.com" || resp.site === "lichess.org") {
        els.healthDot.className = "dot warn";
        els.healthText.textContent = resp.label || `${resp.site}: waiting for board`;
      } else {
        els.healthDot.className = "dot warn";
        els.healthText.textContent = "Open Chess.com or Lichess tab";
      }
    });
  }

  // Bind control events
  els.masterToggle.addEventListener("change", () => savePatch({ enabled: els.masterToggle.checked }));
  els.overlayToggle.addEventListener("change", () => savePatch({ overlayEnabled: els.overlayToggle.checked }));
  els.liveReviewToggle.addEventListener("change", () => savePatch({ liveReviewEnabled: els.liveReviewToggle.checked }));
  els.modeSelect.addEventListener("change", () => savePatch({ engineMode: els.modeSelect.value }));
  els.styleSelect.addEventListener("change", () => savePatch({ style: els.styleSelect.value }));
  els.eloSelect.addEventListener("change", () => savePatch({ eloSkill: els.eloSelect.value }));
  els.fairplaySelect.addEventListener("change", () => savePatch({ fairPlay: els.fairplaySelect.value }));
  els.autoplayToggle.addEventListener("change", () => savePatch({ autoplayEnabled: els.autoplayToggle.checked }));
  els.delayModeSelect.addEventListener("change", () => savePatch({ autoplayDelayMode: els.delayModeSelect.value }));
  els.variationToggle.addEventListener("change", () => savePatch({ autoplayVariation: els.variationToggle.checked }));

  els.minDelayInput.addEventListener("input", () => {
    const v = Number(els.minDelayInput.value);
    const maxV = Math.max(v, Number(els.maxDelayInput.value));
    savePatch({ autoplayMinDelay: v, autoplayMaxDelay: maxV });
  });
  els.maxDelayInput.addEventListener("input", () => {
    const v = Number(els.maxDelayInput.value);
    const minV = Math.min(v, Number(els.minDelayInput.value));
    savePatch({ autoplayMinDelay: minV, autoplayMaxDelay: v });
  });
  els.fixedDelayInput.addEventListener("input", () => {
    savePatch({ autoplayFixedDelay: Number(els.fixedDelayInput.value) });
  });

  els.toggleHudBtn.addEventListener("click", () => {
    chrome.runtime.sendMessage({
      type: "CLAUDE_RELAY_TO_ACTIVE_TAB",
      payload: { type: "CLAUDE_TOGGLE_HUD" },
    }, (resp) => {
      if (resp && resp.ok && typeof resp.visible === "boolean") {
        savePatch({ hudVisible: resp.visible });
      }
    });
  });

  els.analyzeNowBtn.addEventListener("click", () => {
    chrome.runtime.sendMessage({
      type: "CLAUDE_RELAY_TO_ACTIVE_TAB",
      payload: { type: "CLAUDE_RUN_ANALYZE" },
    });
  });

  chrome.storage.local.get(["claudeSettings"], (res) => {
    cfg = Object.assign({}, DEFAULT_SETTINGS, (res && res.claudeSettings) || {});
    renderUI();
    refreshHealth();
  });

  setInterval(refreshHealth, 1500);
})();
