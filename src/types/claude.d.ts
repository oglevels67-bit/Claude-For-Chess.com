export interface ClaudeSearchLine {
  uci: string;
  score: number;
  depth: number;
  pv?: string[];
}

export interface ClaudeSearchResult {
  lines: ClaudeSearchLine[];
  depth: number;
  nodes: number;
  elapsed: number;
  nps?: number;
  timedOut?: boolean;
  book?: boolean;
  opening?: string | null;
  gambit?: { uci: string; name: string } | null;
  gambitPlayed?: boolean;
}

export interface FormattedCandidate {
  uci: string;
  fromSq: string;
  toSq: string;
  display: string;
  san: string;
  replyUci: string | null;
  replyDisplay: string | null;
  replySan: string | null;
  score: number;
  depth: number;
  pv: string[];
  tag: string;
  book: boolean;
  gambit: boolean;
  opening: string | null;
  eloPrimary: boolean;
  eloLoss: number;
  eloSkill: string | null;
  fairPlayAdjusted: boolean;
  safetyWarning: string | null;
  provider: string;
}

export interface ThreatItem {
  value: number;
  text: string;
  square: string;
}

export interface ThreatReport {
  inCheck: boolean;
  attacked: ThreatItem[];
  hanging: ThreatItem[];
  targets: ThreatItem[];
  bestCapture: unknown;
  bestCaptureDisplay: string | null;
}

export interface ReviewRecord {
  ply: number;
  uci: string;
  san: string;
  mover: number;
  drop: number;
  cls: string;
  evalAfter: number;
  evalBefore: number;
  bestUci: string | null;
  pv: string[] | null;
  source: string;
}

export interface BoardCellPiece {
  color: 'white' | 'black';
  kind: 'pawn' | 'knight' | 'bishop' | 'rook' | 'queen' | 'king';
}

export interface BoardState {
  board: (BoardCellPiece | null)[][];
  fen: string;
  turn: 'white' | 'black';
  castling: { K: boolean; Q: boolean; k: boolean; q: boolean };
  enPassant: string | null;
  halfmove: number;
  fullmove: number;
  pieceCount: number;
}

export interface Claude1API {
  VERSION: string;
  STYLES: string[];
  STYLE_INFO: Record<string, string>;
  clearHash: () => void;
  isRunning: () => boolean;
  legalMoves: (fen: string) => string[];
  applyMove: (fen: string, uci: string) => string | null;
  moveToSan: (fen: string, uci: string) => string | null;
  openingName: (fen: string) => string | null;
  evaluate: (fen: string, style?: string) => number;
  search: (opts: Record<string, unknown>) => ClaudeSearchResult;
}

export interface ClaudeCoreAPI {
  STD_START_FEN: string;
  ENGINE_MODE_ORDER: string[];
  ELO_SKILL_ORDER: string[];
  ELO_SKILL_PROFILES: Record<string, { label: string; estimated: string }>;
  THEME: Record<string, string>;
  CLS_STYLES: Record<string, { label: string; short: string; sym: string; color: string; tint: string; textColor?: string }>;
  FairPlay: {
    mode: string;
    modeOrder: string[];
    runSelfTest: () => { passed: boolean; failures: string[]; summary: string };
  };
  ReviewHelpers: {
    sourceOrder: string[];
    winPct: (cp: number) => number;
    apiDataToWhiteScore: (d: Record<string, unknown>) => number;
    sourceDisplayLabel: (mode: string) => string;
    formatWhiteEval: (cp: number) => string;
    buildPositions: (startFen: string, ucis: string[], sans?: string[]) => { fens: string[]; legalCounts: number[]; sans: string[] } | null;
    localEvalPosition: (fen: string, onlyMoves?: string[] | null, evalOpts?: { fast?: boolean }) => { primary: Record<string, unknown>; secondWhiteCp: number | null } | null;
    evalGameBatch: (
      opts: {
        startFen: string;
        ucis: string[];
        sans?: string[];
        cachedEvals?: Record<string, unknown>;
        existingPlies?: (ReviewRecord | null)[];
      },
      onPly?: (prog: { ply: number; total: number; rec: ReviewRecord; fenBefore?: string; fenAfter?: string }) => void,
      shouldCancel?: () => boolean
    ) => { plies: (ReviewRecord | null)[]; fens: string[]; sans: string[]; legalCounts: number[]; cancelled: boolean } | null;
    classifyPlyWithEvalData: (opts: Record<string, unknown>) => ReviewRecord | null;
    summarise: (plies: (ReviewRecord | null)[], myColor?: number) => {
      whiteAcc: number | null;
      blackAcc: number | null;
      countsAll: Record<string, number>;
      countsMine: Record<string, number>;
    };
  };
  fenToBoardState: (fen: string) => BoardState | null;
  normalizeCastlingUci?: (board: (BoardCellPiece | null)[][] | null, color: string | null, uci: string) => string;
  detectOpening: (board: (BoardCellPiece | null)[][], side: string, fen: string, ucis?: string[]) => string;
  generateOpeningPlan?: (side: string, style?: string, seed?: number) => string;
  detectOpeningInfo?: (
    board: (BoardCellPiece | null)[][],
    side: string,
    fen: string,
    ucis?: string[],
    chosen?: FormattedCandidate | null,
    info?: Record<string, unknown> | null
  ) => {
    name: string;
    isGambit: boolean;
    activeGambit: { uci: string; name: string } | null;
    openingTag: { text: string; uci: string; warm: boolean; isGambit?: boolean } | null;
  };
  scanThreats: (board: (BoardCellPiece | null)[][], side: string, meta?: BoardState | null) => ThreatReport;
  formatScore: (score: number) => string;
  formatScoreCompact: (score: number, side: string) => string;
  analyzePosition: (opts: Record<string, unknown>) => {
    fen: string;
    side: string;
    candidates: FormattedCandidate[];
    info: {
      depth?: number;
      nodes?: number;
      elapsed?: number;
      nps?: number;
      book?: boolean;
      opening?: string;
      isGambit?: boolean;
      openingPlan?: string;
      fairPlayHumanized?: boolean;
      fairPlayDelaySec?: number;
      openingTag?: { text: string; uci: string; warm: boolean; isGambit?: boolean } | null;
    };
    threats: ThreatReport;
    error?: string;
  };
  computePonderPremove: (fenOpponentTurn: string, side: string, opts?: Record<string, unknown>) => {
    premove: { uci: string; fromSq: string; toSq: string; confidence: number; category?: string; reason?: string } | null;
    plans: Record<string, { candidates: FormattedCandidate[]; depth: number; opening: string | null; gambit: unknown }>;
  } | null;
  revalidatePremove: (fen: string, uci: string, side: string, opts?: { fast?: boolean }) => {
    status: string;
    level?: string;
    message: string;
  };
}

declare global {
  interface Window {
    Claude1?: Claude1API;
    ClaudeCore?: ClaudeCoreAPI;
    CLAUDE_BOOK?: Record<string, string[]>;
    CLAUDE_BOOKNAMES?: string[];
  }
}

export {};
