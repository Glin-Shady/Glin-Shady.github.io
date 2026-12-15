(() => {
  "use strict";

  // ============================================================
  // 1. ファミコン風 基本設定 (256x240 ネイティブ解像度)
  // ============================================================
  const SCREEN_W = 256;
  const SCREEN_H = 240;
  const HUD_TOP_H = 22;

  // 自機の移動範囲:
  // 横: 画面幅 100% (0 ～ SCREEN_W - playerWidth)
  // 縦: 下から画面の 25% (SCREEN_H * 0.75 ～ SCREEN_H)
  const PLAYER_AREA_TOP_Y = Math.round(SCREEN_H * 0.75); // 180px (下から60px = 25%)

  const PALETTE = {
    black:    "#000000",
    white:    "#fcfcfc",
    gray:     "#bcbcbc",
    darkGray: "#545454",
    red:      "#f83800",
    orange:   "#fca044",
    yellow:   "#f8d878",
    green:    "#00e800",
    cyan:     "#3cbcfc",
    blue:     "#0058f8",
    darkBlue: "#0000bc",
    magenta:  "#f878f8",
    purple:   "#940084",
  };

  // ============================================================
  // 1.5. 2D Simplex Noise（敵・ボス・発電塔の有機的なランダム移動）
  // ============================================================
  const SIMPLEX_F2 = 0.5 * (Math.sqrt(3) - 1);
  const SIMPLEX_G2 = (3 - Math.sqrt(3)) / 6;
  const SIMPLEX_GRAD2 = [
    [1, 1], [-1, 1], [1, -1], [-1, -1],
    [1, 0], [-1, 0], [1, 0], [-1, 0],
    [0, 1], [0, -1], [0, 1], [0, -1],
  ];

  class SimplexNoise2D {
    constructor(seed = Math.random() * 65536) {
      const p = new Uint8Array(256);
      for (let i = 0; i < 256; i++) p[i] = i;

      let s = (Math.floor(seed) >>> 0) || 1;
      for (let i = 255; i > 0; i--) {
        s = (s + 0x6d2b79f5) | 0;
        let t = Math.imul(s ^ (s >>> 15), 1 | s);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        const r = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        const j = Math.floor(r * (i + 1));
        const tmp = p[i];
        p[i] = p[j];
        p[j] = tmp;
      }

      this.perm = new Uint8Array(512);
      this.permMod12 = new Uint8Array(512);
      for (let i = 0; i < 512; i++) {
        this.perm[i] = p[i & 255];
        this.permMod12[i] = this.perm[i] % 12;
      }
    }

    noise2D(xin, yin) {
      const s = (xin + yin) * SIMPLEX_F2;
      const i = Math.floor(xin + s);
      const j = Math.floor(yin + s);
      const t = (i + j) * SIMPLEX_G2;
      const X0 = i - t;
      const Y0 = j - t;
      const x0 = xin - X0;
      const y0 = yin - Y0;

      const i1 = x0 > y0 ? 1 : 0;
      const j1 = x0 > y0 ? 0 : 1;

      const x1 = x0 - i1 + SIMPLEX_G2;
      const y1 = y0 - j1 + SIMPLEX_G2;
      const x2 = x0 - 1 + 2 * SIMPLEX_G2;
      const y2 = y0 - 1 + 2 * SIMPLEX_G2;

      const ii = i & 255;
      const jj = j & 255;
      const gi0 = this.permMod12[ii + this.perm[jj]];
      const gi1 = this.permMod12[ii + i1 + this.perm[jj + j1]];
      const gi2 = this.permMod12[ii + 1 + this.perm[jj + 1]];

      let n0 = 0;
      let n1 = 0;
      let n2 = 0;

      let t0 = 0.5 - x0 * x0 - y0 * y0;
      if (t0 >= 0) {
        t0 *= t0;
        n0 = t0 * t0 * (SIMPLEX_GRAD2[gi0][0] * x0 + SIMPLEX_GRAD2[gi0][1] * y0);
      }

      let t1 = 0.5 - x1 * x1 - y1 * y1;
      if (t1 >= 0) {
        t1 *= t1;
        n1 = t1 * t1 * (SIMPLEX_GRAD2[gi1][0] * x1 + SIMPLEX_GRAD2[gi1][1] * y1);
      }

      let t2 = 0.5 - x2 * x2 - y2 * y2;
      if (t2 >= 0) {
        t2 *= t2;
        n2 = t2 * t2 * (SIMPLEX_GRAD2[gi2][0] * x2 + SIMPLEX_GRAD2[gi2][1] * y2);
      }

      return 70 * (n0 + n1 + n2);
    }
  }

  // ============================================================
  // 2. ステージ & ボス定義（全3ステージ・上級の下バランス）
  // ============================================================
  const STAGES = [
    {
      stageNumber: 1,
      title: "STAGE 1",
      subtitle: "THE OLD BORDER",
      rows: 2,
      cols: 6,
      startY: 42,
      spacingX: 34,
      spacingY: 26,
      noiseSpeedX: 60,
      noiseSpeedY: 38,
      noiseFreqX: 0.44,
      noiseFreqY: 0.35,
      maxSpeedBoost: 0.52,
      enemyFireInterval: 1.4,
      enemyBulletSpeed: 96,
      maxEnemyBullets: 10,
      topEnemyHp: 1,
      botEnemyHp: 1,
      clearBonus: 500,
      lifeReward: 1, // ステージ1ボス撃破で残機 +1
      bossId: "seraph",
    },
    {
      stageNumber: 2,
      title: "STAGE 2",
      subtitle: "LIMINAL RAIN CITY",
      rows: 2,
      cols: 8,
      startY: 38,
      spacingX: 27,
      spacingY: 26,
      noiseSpeedX: 70,
      noiseSpeedY: 46,
      noiseFreqX: 0.5,
      noiseFreqY: 0.4,
      maxSpeedBoost: 0.6,
      enemyFireInterval: 1.15,
      enemyBulletSpeed: 106,
      maxEnemyBullets: 14,
      topEnemyHp: 1,
      botEnemyHp: 1,
      clearBonus: 1500,
      lifeReward: 1, // ステージ終了ごとに残機 +1
      bossId: "garageBang",
    },
    {
      stageNumber: 3,
      title: "STAGE 3",
      subtitle: "CALDERA SPIRE",
      rows: 2,
      cols: 6,
      startY: 38,
      spacingX: 34,
      spacingY: 26,
      noiseSpeedX: 76,
      noiseSpeedY: 50,
      noiseFreqX: 0.54,
      noiseFreqY: 0.44,
      maxSpeedBoost: 0.64,
      enemyFireInterval: 1.05,
      enemyBulletSpeed: 114,
      maxEnemyBullets: 18,
      topEnemyHp: 1,
      botEnemyHp: 1,
      clearBonus: 5000,
      lifeReward: 2, // 胸肉撃破後、ムネアメ戦へ向けて残機 +2 回復！
      bossId: "muneKing",
    },
    {
      stageNumber: 4,
      title: "TRUE FINAL",
      subtitle: "BEYOND THE ECLIPSE",
      bossOnly: true, // 胸肉撃破後の真・最終決戦（直行）
      rows: 0,
      cols: 0,
      startY: 38,
      spacingX: 34,
      spacingY: 26,
      noiseSpeedX: 98,
      noiseSpeedY: 64,
      noiseFreqX: 0.54,
      noiseFreqY: 0.44,
      maxSpeedBoost: 0.72,
      enemyFireInterval: 0.7,
      enemyBulletSpeed: 114,
      maxEnemyBullets: 18,
      topEnemyHp: 3,
      botEnemyHp: 2,
      clearBonus: 15000,
      lifeReward: 0,
      bossId: "eclipseKing",
    },
  ];

  const BOSS_CONFIGS = {
    seraph: {
      id: "seraph",
      name: "ASTRAL SERAPH",
      bgmTrack: "boss1",
      width: 20,           // 通常敵 (10x8) の2倍
      height: 16,
      maxHp: 175,          // 従来の1.75倍 (100 * 1.75)
      hitScore: 10,
      defeatBonus: 3000,
      phase2Hp: 116,
      phase3Hp: 58,
      patternCooldown: 2.0,
      initialCooldown: 1.4,
      introDuration: 2.0,
      targetY: 54,
      speakerColor: PALETTE.cyan,
    },
    garageBang: {
      id: "garageBang",
      name: "AMEY [GARAGE-BANG]",
      bgmTrack: "boss2",
      // 白い正方形 (52x52) + 下辺の頂角120°二等辺三角形 (底辺52, 高さ15) = 52x67
      squareSize: 52,
      chinHeight: 15,      // 2 * atan(26 / 15) = 120.02°
      width: 52,
      height: 67,
      maxHp: 600,
      hitScore: 15,
      defeatBonus: 8000,
      phase2Hp: 400,
      phase3Hp: 200,
      patternCooldown: 2.5,
      initialCooldown: 1.6,
      introDuration: 2.2,
      targetY: 54,
      barrierInterval: 13.0,
      barrierDuration: 5.5,
      ultimateChargeDuration: 90.0, // チャージ時間 1分30秒
      towerCount: 4,
      towerHp: 30,
      speakerColor: PALETTE.yellow,
    },
    muneKing: {
      id: "muneKing",
      name: "SOVEREIGN MUNE",
      phase3Name: "OVERLORD MUNE",
      bgmTrack: "boss3a",        // 全形態共通: 最終独想曲-Checkmate-to-You.mp3
      width: 64,
      height: 54,
      maxHp: 800,
      hitScore: 20,
      defeatBonus: 20000,
      phase2Hp: 535,
      phase3Hp: 265,
      ultimateTriggerHp: 495,    // 第2形態から「ウィザー・ウェザー」を使用可能！
      patternCooldown: 2.1,
      phase3Cooldown: 1.95,
      initialCooldown: 1.5,
      introDuration: 2.5,
      targetY: 50,
      barrierInterval: 18.0,
      barrierDuration: 3.2,
      ultimateChargeDuration: 45.0,
      towerCount: 2,
      towerHp: 22,
      speakerColor: PALETTE.orange,
    },
    eclipseKing: {
      id: "eclipseKing",
      name: "RAIN-KING MUNE",
      phase3Name: "ABSOLUTE ECLIPSE",
      bgmTrack: "boss4",         // 第1・第2形態: 希望と滅望の対消滅 ／ Glin1002.mp3
      phase3BgmTrack: "boss3b",  // 第3形態: 轟王の行進 ／ famol64.mp3
      width: 72,                 // 胸肉×雨 完全合体の超巨大神格要塞
      height: 68,
      maxHp: 1000,               // 初期体力 1000（第3形態「ダゴラ・ムネア」で30000/表記∞へ神化）
      godMaxHp: 30000,
      hitScore: 25,
      defeatBonus: 50000,
      phase2Hp: 670,
      phase3Hp: 330,
      ultimateTriggerHp: 600,    // 第2形態から「絶対残響」を使用可能！
      patternCooldown: 1.95,
      phase3Cooldown: 1.8,
      initialCooldown: 1.5,
      introDuration: 2.6,
      targetY: 46,
      barrierInterval: 17.0,
      barrierDuration: 3.6,
      ultimateChargeDuration: 60.0, // 絶対残響チャージ 1分（発電塔2＋ウィザー核1）
      towerCount: 3,
      towerHp: 22,
      speakerColor: PALETTE.magenta,
    },
  };

  const PLAYER_CONFIG = {
    width: 11,
    height: 10,
    speed: 136,
    fireCooldown: 0.11,   // 連射間隔
    burstMax: 15,         // フルオート連続15発
    burstCooldown: 0.5,   // 15発連射後のクールダウン 0.5秒
    maxBullets: 10,
    bulletSpeed: 363,     // 弾速 1.5倍 (242 * 1.5)
    initialLives: 3,
  };

  // ============================================================
  // 3. ピクセルアート スプライト定義
  // ============================================================
  const COLOR_MAP = {
    W: PALETTE.white,
    R: PALETTE.red,
    O: PALETTE.orange,
    Y: PALETTE.yellow,
    G: PALETTE.green,
    C: PALETTE.cyan,
    B: PALETTE.blue,
    M: PALETTE.magenta,
    K: PALETTE.darkGray,
  };

  const SPRITES = {
    player: [
      ".....W.....",
      "....WWW....",
      "....WCW....",
      "...WWCWW...",
      "..WWWWWWW..",
      ".WRWWWWWRW.",
      "WRRWWWWWRRW",
      "WRWWWWWWWRW",
      "W..WRRRW..W",
      "....R.R....",
    ],
    thrusterA: [
      "....Y.Y....",
      "....O.O....",
    ],
    thrusterB: [
      "....O.O....",
      ".....R.....",
    ],
    enemyTopA: [
      "..C....C..",
      "...C..C...",
      "..CCCCCC..",
      ".CCWCCWCC.",
      "CCCCCCCCCC",
      "C.CCCCCC.C",
      "C.C....C.C",
      "...CC.CC..",
    ],
    enemyTopB: [
      "..C....C..",
      "C..C..C..C",
      "C.CCCCCC.C",
      "CCCWCCWCCC",
      ".CCCCCCCC.",
      "..CCCCCC..",
      "..C....C..",
      ".C......C.",
    ],
    enemyBotA: [
      "...GGGG...",
      ".GGGGGGGG.",
      "GGYGGGGYGG",
      "GGGGGGGGGG",
      "..GG..GG..",
      ".GG.GG.GG.",
      "GG......GG",
      ".G......G.",
    ],
    enemyBotB: [
      "...GGGG...",
      ".GGGGGGGG.",
      "GGYGGGGYGG",
      "GGGGGGGGGG",
      "..GG..GG..",
      ".G..GG..G.",
      "..G....G..",
      ".G......G.",
    ],
    enemy2TopA: [
      ".YY....YY.",
      "YRRRRRRRRY",
      "RRWRRRRWRR",
      "RRRRYYRRRR",
      ".RRRRRRRR.",
      "R.RRYYRR.R",
      "R..R..R..R",
      "..Y....Y..",
    ],
    enemy2TopB: [
      "YY......YY",
      ".RRRRRRRR.",
      "RRWRRRRWRR",
      "RRRRYYRRRR",
      "RRRRRRRRRR",
      ".R.RYYR.R.",
      "..R....R..",
      ".Y......Y.",
    ],
    enemy2BotA: [
      "....MM....",
      "...MMMM...",
      ".MMCMMCMM.",
      "MMMMMMMMMM",
      ".MMWWWWMM.",
      "..MM..MM..",
      ".M..MM..M.",
      "M........M",
    ],
    enemy2BotB: [
      "....MM....",
      "..MMMMMM..",
      ".MMCMMCMM.",
      "MMMMMMMMMM",
      "..MWWWWM..",
      ".MM....MM.",
      "M...MM...M",
      ".M......M.",
    ],
    // ステージ3 胸軍エリート敵（重装キャノン兵 / 機動ウィザー兵）
    enemy3TopA: [
      ".Y..YY..Y.",
      "YYKKKKKKYY",
      "KRRWKKWRRK",
      "KRYYYYYYRK",
      ".KKRRRRKK.",
      "K.KYYYYK.K",
      "R..K..K..R",
      "..Y....Y..",
    ],
    enemy3TopB: [
      "Y...YY...Y",
      ".YKKKKKKY.",
      "KRRWKKWRRK",
      "KRYYYYYYRK",
      "KKKRRRRKKK",
      ".K.KYYK.K.",
      "..R....R..",
      ".Y......Y.",
    ],
    enemy3BotA: [
      "..K....K..",
      ".KKRRRRKK.",
      "KROORROORK",
      "KKRRRRRRKK",
      ".KKWWWWKK.",
      "..K.RR.K..",
      ".R..KK..R.",
      "O........O",
    ],
    enemy3BotB: [
      "..K....K..",
      "KKKRRRRKKK",
      "KROORROORK",
      ".KRRRRRRK.",
      "..KWWWWK..",
      ".K..RR..K.",
      "O..K..K..O",
      ".R......R.",
    ],
    // 胸肉最終必殺「カルデラ崩壊砲」ウィザー核（黒曜石×金×真紅コア）
    witherCoreA: [
      "...YYYY...",
      "..YKKKKY..",
      ".YKRRRRKY.",
      "YKRWWWWKRY",
      "KRRWYYWRRK",
      "KRWYYYYWRK",
      "KRRWYYWRRK",
      "YKRWWWWKRY",
      ".YKRRRRKY.",
      "..YKKKKY..",
      "...K..K...",
      "..O....O..",
    ],
    witherCoreB: [
      "..Y....Y..",
      "..YKKKKY..",
      ".YKOOOOYK.",
      "YKOWWWWOKY",
      "KOOWRRWOOK",
      "KOWRRRRWOK",
      "KOOWRRWOOK",
      "YKOWWWWOKY",
      ".YKOOOOYK.",
      "..YKKKKY..",
      "..O.KK.O..",
      ".Y......Y.",
    ],
    // 通常戦・最終ウェーブの中隊長機（16x12 ミニボス）
    captainA: [
      ".....Y....Y.....",
      "....YYWWWWYY....",
      "..CC.WCCCCW.CC..",
      ".CCCWWCRRCWWCCC.",
      "CCCCWWRYYRWWCCCC",
      "CCWWWRYYYYRWWWCC",
      ".CWWWRRWWWRWWWC.",
      "..CCWWCCCCWWCC..",
      "...CWWR..RWWC...",
      "....CW.YY.WC....",
      ".....W.OO.W.....",
      ".......OO.......",
    ],
    captainB: [
      "....Y......Y....",
      "....YYWWWWYY....",
      "...C.WCCCCW.C...",
      "..CCWWCRRCWWCC..",
      "CCCCWWRYYRWWCCCC",
      "CCWWWRWWWWWRWWCC",
      "CCWWWRRYYRRWWWCC",
      ".CCCWWCCCCWWCCC.",
      "..CCWWR..RWWCC..",
      "....CW.OO.WC....",
      ".....W.RR.W.....",
      ".......RR.......",
    ],
    towerA: [
      "....YY....",
      "...YWWY...",
      "....CC....",
      "..CCCCCC..",
      "...CKKC...",
      "..CCYYCC..",
      "...CKKC...",
      "..CCCCCC..",
      "..CWWWWC..",
      ".CCKKKKCC.",
      ".C.C..C.C.",
      "C........C",
    ],
    towerB: [
      "...Y..Y...",
      "....WW....",
      "...YCCY...",
      "..CCCCCC..",
      "...CKKC...",
      "..CCWWCC..",
      "...CKKC...",
      "..CCCCCC..",
      "..CYYYYC..",
      ".CCKKKKCC.",
      "..CC..CC..",
      ".C......C.",
    ],
    miniShip: [
      "...W...",
      "..WCW..",
      ".WWWWW.",
      "WRWWWRW",
      "W.RRR.W",
      "..R.R..",
    ],
    explosion0: [
      "....Y....",
      "..Y.W.Y..",
      "...WWW...",
      ".YWWWWW..",
      "YWWWWWWWY",
      "..WWWWWY.",
      "...WWW...",
      "..Y.W.Y..",
      "....Y....",
    ],
    explosion1: [
      ".O..Y..O.",
      "..O...O..",
      "O..Y.Y..O",
      "..Y.O.Y..",
      "Y..O.O..Y",
      "..Y.O.Y..",
      "O..Y.Y..O",
      "..O...O..",
      ".O..Y..O.",
    ],
    explosion2: [
      "R.......R",
      "...R.R...",
      ".........",
      ".R.....R.",
      "....R....",
      ".R.....R.",
      ".........",
      "...R.R...",
      "R.......R",
    ],
    bossA: [
      ".......Y....Y.......",
      "......YYWWWWYY......",
      "..C....YWWWWY....C..",
      ".CCC..WWRRRRWW..CCC.",
      "CCCCC.WRYWWYRW.CCCCC",
      "CCWWCCWWYCCYWWCCWWCC",
      ".CWWWCWRCCCCRWCWWWC.",
      "..CWWCWRCMMCRWCWWC..",
      "...CCWWRCCCCRWWCC...",
      "..M.CWWRYWWYRWWC.M..",
      ".MM..CWWWRRWWWC..MM.",
      "..M...CWWWWWWC...M..",
      "......CWYWWYWC......",
      ".....C.WYWWYW.C.....",
      ".......W.YY.W.......",
      ".........YY.........",
    ],
    bossB: [
      "......Y......Y......",
      "......YYWWWWYY......",
      ".......YWWWWY.......",
      "..CC..WWRRRRWW..CC..",
      ".CCCC.WRYWWYRW.CCCC.",
      "CCWWCCWWYMMYWWCCWWCC",
      "CCWWWCWRCMMCRWCWWWCC",
      ".CCWWCWRCCCCRWCWWCC.",
      "..CCCWWRCCCCRWWCCC..",
      ".M..CWWRYWWYRWWC..M.",
      "MM...CWWWRRWWWC...MM",
      ".M....CWWWWWWC....M.",
      "......CWYWWYWC......",
      "....C..WYWWYW..C....",
      ".......W.OO.W.......",
      ".........OO.........",
    ],
  };

  const BOSS1_PHASE_COLORS = {
    1: COLOR_MAP,
    2: { ...COLOR_MAP, C: PALETTE.magenta, M: PALETTE.orange },
    3: { ...COLOR_MAP, C: PALETTE.red, M: PALETTE.yellow, R: PALETTE.orange },
  };

  const CAPTAIN_STAGE_COLORS = {
    1: COLOR_MAP,
    2: { ...COLOR_MAP, C: PALETTE.magenta, R: PALETTE.cyan, Y: PALETTE.yellow },
    3: { ...COLOR_MAP, C: PALETTE.red, W: PALETTE.yellow, R: PALETTE.darkGray },
  };

  // ============================================================
  // 4. 5x7 レトロピクセルフォント
  // ============================================================
  const FONT_5X7 = {
    "0": ["01110","10001","10011","10101","11001","10001","01110"],
    "1": ["00100","01100","00100","00100","00100","00100","01110"],
    "2": ["01110","10001","00001","00110","01000","10000","11111"],
    "3": ["11110","00001","00001","01110","00001","00001","11110"],
    "4": ["00010","00110","01010","10010","11111","00010","00010"],
    "5": ["11111","10000","11110","00001","00001","10001","01110"],
    "6": ["01110","10000","11110","10001","10001","10001","01110"],
    "7": ["11111","00001","00010","00100","01000","01000","01000"],
    "8": ["01110","10001","10001","01110","10001","10001","01110"],
    "9": ["01110","10001","10001","01111","00001","00010","01100"],
    "A": ["01110","10001","10001","11111","10001","10001","10001"],
    "B": ["11110","10001","10001","11110","10001","10001","11110"],
    "C": ["01110","10001","10000","10000","10000","10001","01110"],
    "D": ["11110","10001","10001","10001","10001","10001","11110"],
    "E": ["11111","10000","10000","11110","10000","10000","11111"],
    "F": ["11111","10000","10000","11110","10000","10000","10000"],
    "G": ["01110","10001","10000","10111","10001","10001","01110"],
    "H": ["10001","10001","10001","11111","10001","10001","10001"],
    "I": ["01110","00100","00100","00100","00100","00100","01110"],
    "J": ["00111","00010","00010","00010","10010","10010","01100"],
    "K": ["10001","10010","10100","11000","10100","10010","10001"],
    "L": ["10000","10000","10000","10000","10000","10000","11111"],
    "M": ["10001","11011","10101","10101","10001","10001","10001"],
    "N": ["10001","11001","10101","10011","10001","10001","10001"],
    "O": ["01110","10001","10001","10001","10001","10001","01110"],
    "P": ["11110","10001","10001","11110","10000","10000","10000"],
    "Q": ["01110","10001","10001","10001","10101","10010","01101"],
    "R": ["11110","10001","10001","11110","10100","10010","10001"],
    "S": ["01111","10000","10000","01110","00001","00001","11110"],
    "T": ["11111","00100","00100","00100","00100","00100","00100"],
    "U": ["10001","10001","10001","10001","10001","10001","01110"],
    "V": ["10001","10001","10001","10001","10001","01010","00100"],
    "W": ["10001","10001","10001","10101","10101","11011","10001"],
    "X": ["10001","10001","01010","00100","01010","10001","10001"],
    "Y": ["10001","10001","01010","00100","00100","00100","00100"],
    "Z": ["11111","00001","00010","00100","01000","10000","11111"],
    "!": ["00100","00100","00100","00100","00100","00000","00100"],
    "-": ["00000","00000","00000","11111","00000","00000","00000"],
    "=": ["00000","00000","11111","00000","11111","00000","00000"],
    "+": ["00000","00100","00100","11111","00100","00100","00000"],
    ":": ["00000","00100","00100","00000","00100","00100","00000"],
    ".": ["00000","00000","00000","00000","00000","00110","00110"],
    "/": ["00001","00010","00010","00100","01000","01000","10000"],
    "<": ["00010","00100","01000","10000","01000","00100","00010"],
    ">": ["01000","00100","00010","00001","00010","00100","01000"],
    "[": ["01110","01000","01000","01000","01000","01000","01110"],
    "]": ["01110","00010","00010","00010","00010","00010","01110"],
    ",": ["00000","00000","00000","00000","00110","00010","00100"],
    "?": ["01110","10001","00001","00110","00100","00000","00100"],
    "&": ["01100","10010","10100","01000","10101","10010","01101"],
    "∞": ["00000","01010","10101","10101","01010","00000","00000"],
    " ": ["00000","00000","00000","00000","00000","00000","00000"],
  };

  // ============================================================
  // 5. 8bit ファミコン風サウンド (Web Audio API) & BGM管理
  // ============================================================
  const BGM_SOURCES = {
    battle: "bgm/" + encodeURIComponent("対不世ノ王 ／ Glin1002.mp3"),
    boss1:  "bgm/" + encodeURIComponent("artemis.mp3"),
    boss2:  "bgm/" + encodeURIComponent("Garage-BANG_.mp3"),
    boss3a: "bgm/" + encodeURIComponent("最終独想曲-Checkmate-to-You.mp3"),
    boss3b: "bgm/" + encodeURIComponent("轟王の行進 ／ famol64.mp3"),
    boss4:  "bgm/" + encodeURIComponent("希望と滅望の対消滅 ／ Glin1002.mp3"),
  };

  class RetroSound {
    constructor() {
      this.enabled = true;
      this.bgmEnabled = true;
      this.bgmVolume = 0.15;      // 初期全体音量を直前の6割に設定 (0.25 * 0.6)
      this.sfxVolumeScale = 0.27; // 効果音も直前の6割に設定 (0.45 * 0.6)
      this.bgmScale = 1.0;
      this.ctx = null;
      this.activeTrack = null;

      this.tracks = {};
      for (const [key, src] of Object.entries(BGM_SOURCES)) {
        const audio = new Audio(src);
        audio.loop = true;
        audio.preload = "auto";
        audio.volume = this.getEffectiveVolume(key);
        this.tracks[key] = audio;
      }
    }

    getEffectiveVolume(trackName) {
      let scale = this.bgmScale;
      if (trackName === "boss1") {
        scale = Math.min(scale, 0.6); // ステージ1ボス戦 BGM は現在の6割に調整
      } else if (trackName === "boss2") {
        scale = Math.min(scale, 0.8); // ステージ2ボス戦 BGM は8割に調整
      }
      return Math.max(0, Math.min(1, this.bgmVolume * scale));
    }

    applyVolumes() {
      for (const [name, audio] of Object.entries(this.tracks)) {
        audio.volume = this.getEffectiveVolume(name);
      }
    }

    setBgmScale(scale) {
      this.bgmScale = Math.max(0, Math.min(1, scale));
      this.applyVolumes();
    }

    setBgmVolume(vol) {
      this.bgmVolume = Math.max(0, Math.min(1, vol));
      this.applyVolumes();
    }

    playBgm(trackName, restart = false) {
      const next = this.tracks[trackName];
      if (!next) return;
      for (const [name, audio] of Object.entries(this.tracks)) {
        if (name !== trackName) {
          audio.pause();
          audio.currentTime = 0;
        }
      }
      this.activeTrack = trackName;
      if (!this.bgmEnabled) return;
      if (restart) next.currentTime = 0;
      next.volume = this.getEffectiveVolume(trackName);
      const promise = next.play();
      if (promise && typeof promise.catch === "function") {
        promise.catch(() => {});
      }
    }

    pauseBgm() {
      if (this.activeTrack && this.tracks[this.activeTrack]) {
        this.tracks[this.activeTrack].pause();
      }
    }

    resumeBgm() {
      if (!this.bgmEnabled || !this.activeTrack) return;
      const audio = this.tracks[this.activeTrack];
      if (!audio) return;
      audio.volume = this.getEffectiveVolume(this.activeTrack);
      const promise = audio.play();
      if (promise && typeof promise.catch === "function") {
        promise.catch(() => {});
      }
    }

    stopBgm() {
      for (const audio of Object.values(this.tracks)) {
        audio.pause();
        audio.currentTime = 0;
      }
      this.activeTrack = null;
    }

    ensureContext() {
      if (!this.enabled) return null;
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) this.ctx = new AudioCtx();
      }
      if (this.ctx && this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    playTone({ freqStart, freqEnd, duration, type = "square", volume = 0.08, delay = 0 }) {
      const ctx = this.ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freqStart, now);
      if (freqEnd && freqEnd !== freqStart) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);
      }
      gain.gain.setValueAtTime(volume * this.sfxVolumeScale, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + duration);
    }

    playNoise(duration = 0.16, volume = 0.1, delay = 0) {
      const ctx = this.ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime + delay;
      const bufferSize = Math.floor(ctx.sampleRate * duration);
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      const noise = ctx.createBufferSource();
      noise.buffer = buffer;

      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.setValueAtTime(700, now);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(volume * this.sfxVolumeScale, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

      noise.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      noise.start(now);
      noise.stop(now + duration);
    }

    shoot() {
      this.playTone({ freqStart: 980, freqEnd: 260, duration: 0.075, type: "square", volume: 0.05 });
    }

    overheat() {
      this.playTone({ freqStart: 360, freqEnd: 180, duration: 0.12, type: "triangle", volume: 0.065 });
    }

    dialogueBlip() {
      this.playTone({ freqStart: 760, freqEnd: 920, duration: 0.045, type: "square", volume: 0.04 });
    }

    dashWhoosh() {
      this.playTone({ freqStart: 620, freqEnd: 210, duration: 0.11, type: "triangle", volume: 0.055 });
    }

    enemyHit() {
      this.playTone({ freqStart: 320, freqEnd: 90, duration: 0.11, type: "square", volume: 0.07 });
      this.playNoise(0.11, 0.07);
    }

    bossHit() {
      this.playTone({ freqStart: 540, freqEnd: 340, duration: 0.04, type: "square", volume: 0.032 });
    }

    barrierBlock() {
      this.playTone({ freqStart: 1240, freqEnd: 1680, duration: 0.05, type: "triangle", volume: 0.065 });
    }

    barrierUp() {
      this.playTone({ freqStart: 420, freqEnd: 980, duration: 0.22, type: "triangle", volume: 0.08 });
    }

    towerDown() {
      this.playTone({ freqStart: 580, freqEnd: 140, duration: 0.25, type: "square", volume: 0.08 });
      this.playNoise(0.24, 0.09);
    }

    ultimateBreak() {
      const notes = [523, 659, 784, 1046];
      notes.forEach((n, i) => {
        this.playTone({ freqStart: n, freqEnd: n, duration: 0.12, type: "square", volume: 0.075, delay: i * 0.07 });
      });
    }

    ultimateBeam() {
      this.playTone({ freqStart: 120, freqEnd: 40, duration: 1.4, type: "sawtooth", volume: 0.13 });
      this.playNoise(1.3, 0.14);
    }

    lifeUp() {
      const notes = [523, 659, 784, 1046, 1318];
      notes.forEach((n, i) => {
        this.playTone({ freqStart: n, freqEnd: n, duration: 0.1, type: "square", volume: 0.07, delay: i * 0.07 });
      });
    }

    bossWarning() {
      this.playTone({ freqStart: 660, freqEnd: 440, duration: 0.18, type: "sawtooth", volume: 0.055, delay: 0 });
      this.playTone({ freqStart: 660, freqEnd: 440, duration: 0.18, type: "sawtooth", volume: 0.055, delay: 0.28 });
    }

    bossPhaseShift() {
      const notes = [440, 554, 659, 880];
      notes.forEach((n, idx) => {
        this.playTone({ freqStart: n, freqEnd: n * 1.05, duration: 0.12, type: "square", volume: 0.06, delay: idx * 0.06 });
      });
      this.playNoise(0.22, 0.08);
    }

    roaringAwaken() {
      const notes = [261, 329, 392, 523, 659, 784, 1046];
      notes.forEach((n, idx) => {
        this.playTone({ freqStart: n, freqEnd: n * 1.03, duration: 0.14, type: "sawtooth", volume: 0.075, delay: idx * 0.055 });
      });
      this.playNoise(0.35, 0.11);
    }

    tntExplode() {
      this.playTone({ freqStart: 190, freqEnd: 55, duration: 0.18, type: "sawtooth", volume: 0.075 });
      this.playNoise(0.18, 0.09);
    }

    beamLockTick() {
      this.playTone({ freqStart: 1080, freqEnd: 740, duration: 0.06, type: "square", volume: 0.05 });
    }

    waveAdvance() {
      const notes = [440, 554, 659];
      notes.forEach((n, idx) => {
        this.playTone({ freqStart: n, freqEnd: n, duration: 0.08, type: "square", volume: 0.055, delay: idx * 0.065 });
      });
    }

    laserCharge() {
      this.playTone({ freqStart: 300, freqEnd: 1200, duration: 0.35, type: "triangle", volume: 0.07 });
    }

    laserFire() {
      this.playTone({ freqStart: 180, freqEnd: 95, duration: 0.45, type: "sawtooth", volume: 0.085 });
      this.playNoise(0.35, 0.09);
    }

    bossDefeatBurst() {
      this.playTone({ freqStart: 240, freqEnd: 50, duration: 0.22, type: "sawtooth", volume: 0.08 });
      this.playNoise(0.24, 0.1);
    }

    playerHit() {
      this.playTone({ freqStart: 220, freqEnd: 55, duration: 0.35, type: "sawtooth", volume: 0.09 });
      this.playNoise(0.32, 0.11);
    }

    stageStart() {
      const notes = [330, 392, 523, 659];
      notes.forEach((n, idx) => {
        this.playTone({ freqStart: n, freqEnd: n, duration: 0.09, type: "square", volume: 0.06, delay: idx * 0.08 });
      });
    }

    stageClear() {
      const notes = [523, 659, 784, 659, 784, 1046];
      const times = [0, 0.09, 0.18, 0.27, 0.36, 0.45];
      const durs  = [0.08, 0.08, 0.08, 0.08, 0.08, 0.28];
      notes.forEach((n, i) => {
        this.playTone({ freqStart: n, freqEnd: n, duration: durs[i], type: "square", volume: 0.07, delay: times[i] });
      });
    }

    gameOver() {
      const notes = [392, 349, 330, 261];
      notes.forEach((n, idx) => {
        this.playTone({ freqStart: n, freqEnd: n * 0.96, duration: 0.2, type: "triangle", volume: 0.11, delay: idx * 0.2 });
      });
    }
  }

  const sound = new RetroSound();

  // ============================================================
  // 6. DOM要素・キー送りセリフシステム・チャージHUD
  // ============================================================
  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = false;

  const screenFrameEl = document.querySelector(".screen-frame");
  const skillBannerEl = document.getElementById("skillBanner");
  const stageTagEl = document.getElementById("stageTag");
  const battleDialogueBoxEl = document.getElementById("battleDialogueBox");
  const battleDialogueSpeakerEl = document.getElementById("battleDialogueSpeaker");
  const battleDialogueTextEl = document.getElementById("battleDialogueText");
  const centerDialogueBoxEl = document.getElementById("centerDialogueBox");
  const centerDialogueSpeakerEl = document.getElementById("centerDialogueSpeaker");
  const centerDialoguePromptEl = document.getElementById("centerDialoguePrompt");
  const centerDialogueTextEl = document.getElementById("centerDialogueText");
  const dialogueIdleEl = document.getElementById("dialogueIdle");
  const chargeBannerEl = document.getElementById("chargeBanner");
  const chargeTitleEl = document.getElementById("chargeTitle");
  const chargeClockEl = document.getElementById("chargeClock");
  const chargeBarFillEl = document.getElementById("chargeBarFill");
  const towerCountEl = document.getElementById("towerCount");
  const titleStageSelectEl = document.getElementById("titleStageSelect");
  const pauseMenuEl = document.getElementById("pauseMenu");
  const gameOverMenuEl = document.getElementById("gameOverMenu");
  let titleStageSelectVisible = true;
  let pauseMenuVisible = false;
  let gameOverMenuVisible = false;

  function syncTitleStageSelect() {
    if (titleStageSelectEl) {
      const showTitle = state.mode === "TITLE";
      if (showTitle !== titleStageSelectVisible) {
        titleStageSelectVisible = showTitle;
        titleStageSelectEl.classList.toggle("hidden", !showTitle);
      }
    }
    if (pauseMenuEl) {
      const showPause = state.mode === "PAUSED";
      if (showPause !== pauseMenuVisible) {
        pauseMenuVisible = showPause;
        pauseMenuEl.classList.toggle("hidden", !showPause);
      }
    }
    if (gameOverMenuEl) {
      const showGameOver = state.mode === "GAME_OVER";
      if (showGameOver !== gameOverMenuVisible) {
        gameOverMenuVisible = showGameOver;
        gameOverMenuEl.classList.toggle("hidden", !showGameOver);
      }
    }
    if (skillBannerEl) {
      const canShowSkill = state.skillBannerTimer > 0 && state.mode === "BOSS_FIGHT";
      skillBannerEl.classList.toggle("hidden", !canShowSkill);
    }
  }

  // 演出中（プロローグ・戦闘前・撃破後・エンディング）はキー送り、戦闘中は3.2秒で自動消去
  const dialogueState = {
    queue: [],
    current: null,
    isCutscene: false,
    autoTimer: 0,
  };

  function syncDialoguePosition() {
    // セリフウィンドウはフィールド外に独立配置しているため重なり調整不要
  }

  function clearDialogue() {
    dialogueState.queue = [];
    dialogueState.current = null;
    dialogueState.isCutscene = false;
    dialogueState.autoTimer = 0;
    if (battleDialogueBoxEl) battleDialogueBoxEl.classList.add("hidden");
    if (centerDialogueBoxEl) centerDialogueBoxEl.classList.add("hidden");
    if (dialogueIdleEl) dialogueIdleEl.classList.remove("hidden");
  }

  function hasActiveDialogue() {
    return dialogueState.current !== null || dialogueState.queue.length > 0;
  }

  function showDialogue(speaker, lines, color = PALETTE.cyan, isCutscene = false, replace = true) {
    const arr = Array.isArray(lines) ? lines : [lines];
    showDialogueSequence(
      arr.map((text) => ({ speaker, text, color })),
      isCutscene,
      replace
    );
  }

  function showDialogueSequence(entries, isCutscene = true, replace = true) {
    if (replace) {
      dialogueState.queue = [];
      dialogueState.current = null;
      dialogueState.autoTimer = 0;
    }
    dialogueState.isCutscene = isCutscene;
    for (const item of entries) {
      dialogueState.queue.push({
        speaker: item.speaker,
        text: item.text,
        color: item.color || PALETTE.cyan,
        scene: item.scene || null,
        isCutscene,
      });
    }
    if (!dialogueState.current) {
      advanceDialogue(false);
    }
  }

  function advanceDialogue(playSfx = true) {
    if (dialogueState.queue.length === 0) {
      dialogueState.current = null;
      dialogueState.isCutscene = false;
      dialogueState.autoTimer = 0;
      if (battleDialogueBoxEl) battleDialogueBoxEl.classList.add("hidden");
      if (centerDialogueBoxEl) centerDialogueBoxEl.classList.add("hidden");
      if (dialogueIdleEl) dialogueIdleEl.classList.remove("hidden");
      if (playSfx) sound.dialogueBlip();
      return;
    }
    const next = dialogueState.queue.shift();
    dialogueState.current = next;
    dialogueState.isCutscene = Boolean(next.isCutscene);
    dialogueState.autoTimer = next.isCutscene ? 0 : 3.2; // 戦闘中セリフは自動で消える

    if (next.isCutscene) {
      // カットシーン・形態変化ポーズ中のセリフ：画面中央に表示！
      if (centerDialogueSpeakerEl) {
        centerDialogueSpeakerEl.textContent = next.speaker;
        centerDialogueSpeakerEl.style.color = next.color;
      }
      if (centerDialogueTextEl) {
        centerDialogueTextEl.textContent = next.text;
      }
      if (centerDialoguePromptEl) {
        centerDialoguePromptEl.textContent = "▼ SPACE / ENTER / クリックで次へ";
      }
      if (centerDialogueBoxEl) centerDialogueBoxEl.classList.remove("hidden");
      if (battleDialogueBoxEl) battleDialogueBoxEl.classList.add("hidden");
      if (dialogueIdleEl) dialogueIdleEl.classList.remove("hidden");
    } else {
      // 戦闘中の攻撃・バリアセリフ：フィールド外（上部ドック）に表示！
      if (battleDialogueSpeakerEl) {
        battleDialogueSpeakerEl.textContent = next.speaker;
        battleDialogueSpeakerEl.style.color = next.color;
      }
      if (battleDialogueTextEl) {
        battleDialogueTextEl.textContent = next.text;
      }
      if (battleDialogueBoxEl) battleDialogueBoxEl.classList.remove("hidden");
      if (centerDialogueBoxEl) centerDialogueBoxEl.classList.add("hidden");
      if (dialogueIdleEl) dialogueIdleEl.classList.add("hidden");
    }

    if (playSfx) sound.dialogueBlip();
  }

  function showPersistentHint(speaker, text, color = PALETTE.green) {
    dialogueState.queue = [];
    dialogueState.current = { speaker, text, color, isCutscene: false, persist: true };
    dialogueState.isCutscene = false;
    dialogueState.autoTimer = 0;
    if (battleDialogueSpeakerEl) {
      battleDialogueSpeakerEl.textContent = speaker;
      battleDialogueSpeakerEl.style.color = color;
    }
    if (battleDialogueTextEl) {
      battleDialogueTextEl.textContent = text;
    }
    if (battleDialogueBoxEl) battleDialogueBoxEl.classList.remove("hidden");
    if (centerDialogueBoxEl) centerDialogueBoxEl.classList.add("hidden");
    if (dialogueIdleEl) dialogueIdleEl.classList.add("hidden");
  }

  function updateDialogue(dt) {
    if (!dialogueState.current || dialogueState.isCutscene || dialogueState.current.persist) return;
    dialogueState.autoTimer -= dt;
    if (dialogueState.autoTimer <= 0) {
      advanceDialogue(false);
    }
  }

  // チャージHUD（値が変わったときだけDOM更新して描画負荷を抑える）
  const chargeHudCache = {
    visible: false,
    title: "",
    imperial: false,
    clock: "",
    pct: "",
    towers: "",
    milestoneBlink: false,
    dangerBlink: false,
  };

  function updateChargeHud() {
    if (!chargeBannerEl) return;
    const boss = state.boss;
    const isChargeBoss =
      boss && (boss.id === "garageBang" || boss.id === "muneKing" || boss.id === "eclipseKing");
    const show = Boolean(
      isChargeBoss &&
      boss.ultimateCharging &&
      (state.mode === "BOSS_FIGHT" ||
        state.mode === "BOSS_PHASE_CUTSCENE" ||
        state.mode === "PAUSED" ||
        state.mode === "ULTIMATE_BEAM")
    );

    if (show !== chargeHudCache.visible) {
      chargeHudCache.visible = show;
      chargeBannerEl.classList.toggle("hidden", !show);
      syncDialoguePosition();
    }
    if (!show) {
      if (chargeHudCache.milestoneBlink) {
        chargeHudCache.milestoneBlink = false;
        chargeBannerEl.classList.remove("milestone-blink");
      }
      if (chargeHudCache.dangerBlink) {
        chargeHudCache.dangerBlink = false;
        chargeBannerEl.classList.remove("danger-blink");
      }
      return;
    }

    const isImperial = boss.id === "muneKing" || boss.id === "eclipseKing";
    if (isImperial !== chargeHudCache.imperial) {
      chargeHudCache.imperial = isImperial;
      chargeBannerEl.classList.toggle("imperial", isImperial);
    }

    const titleStr =
      boss.id === "eclipseKing"
        ? "絶対残響　臨界チャージ"
        : boss.id === "muneKing"
          ? "ウィザー・ウェザー　チャージ時間"
          : "雨の残響　チャージ時間";
    if (titleStr !== chargeHudCache.title) {
      chargeHudCache.title = titleStr;
      if (chargeTitleEl) chargeTitleEl.textContent = titleStr;
    }

    const rem = Math.max(0, boss.ultimateTimer);
    const mins = Math.floor(rem / 60);
    const secs = Math.floor(rem % 60);
    const clockStr = `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
    if (clockStr !== chargeHudCache.clock) {
      chargeHudCache.clock = clockStr;
      if (chargeClockEl) chargeClockEl.textContent = clockStr;
    }

    const total = boss.cfg.ultimateChargeDuration || 120;
    const elapsed = Math.max(0, total - rem);
    const pctStr = `${Math.min(100, Math.max(0, (elapsed / total) * 100)).toFixed(1)}%`;
    if (pctStr !== chargeHudCache.pct) {
      chargeHudCache.pct = pctStr;
      if (chargeBarFillEl) chargeBarFillEl.style.width = pctStr;
    }

    // 残り30秒以下で赤く点滅、それ以前は30秒経過ごとに点滅
    const isDanger = rem <= 30.0;
    const isMilestone = !isDanger && elapsed >= 30.0 && (elapsed % 30.0) < 2.4;
    if (isDanger !== chargeHudCache.dangerBlink) {
      chargeHudCache.dangerBlink = isDanger;
      chargeBannerEl.classList.toggle("danger-blink", isDanger);
    }
    if (isMilestone !== chargeHudCache.milestoneBlink) {
      chargeHudCache.milestoneBlink = isMilestone;
      chargeBannerEl.classList.toggle("milestone-blink", isMilestone);
    }

    const aliveTowers = state.powerTowers.filter((t) => t.alive).length;
    const towerStr = isImperial ? `◆×${aliveTowers}` : `⚡×${aliveTowers}`;
    if (towerStr !== chargeHudCache.towers) {
      chargeHudCache.towers = towerStr;
      if (towerCountEl) towerCountEl.textContent = towerStr;
    }
  }

  // ============================================================
  // 7. Canvas 描画ヘルパー
  // ============================================================
  function drawSprite(sprite, x, y, scale = 1, paletteMap = COLOR_MAP, flashWhite = false) {
    const px = Math.round(x);
    const py = Math.round(y);
    for (let r = 0; r < sprite.length; r++) {
      const row = sprite[r];
      for (let c = 0; c < row.length; c++) {
        const ch = row[c];
        if (ch === ".") continue;
        ctx.fillStyle = flashWhite ? PALETTE.white : (paletteMap[ch] || PALETTE.white);
        ctx.fillRect(px + c * scale, py + r * scale, scale, scale);
      }
    }
  }

  function drawPixelText(text, x, y, color = PALETTE.white, scale = 1, align = "left") {
    const str = String(text).toUpperCase();
    const charStep = 6 * scale;
    const totalW = str.length * charStep - scale;
    let startX = Math.round(x);
    if (align === "center") startX = Math.round(x - totalW / 2);
    else if (align === "right") startX = Math.round(x - totalW);

    ctx.fillStyle = color;
    for (let i = 0; i < str.length; i++) {
      const glyph = FONT_5X7[str[i]] || FONT_5X7[" "];
      const gx = startX + i * charStep;
      for (let r = 0; r < 7; r++) {
        const line = glyph[r];
        for (let c = 0; c < 5; c++) {
          if (line[c] === "1") {
            ctx.fillRect(gx + c * scale, Math.round(y) + r * scale, scale, scale);
          }
        }
      }
    }
  }

  // ============================================================
  // 8. ゲーム状態と入力管理
  // ============================================================
  let highScore = 0;
  try {
    highScore = Number(localStorage.getItem("preshooting_hiscore") || 0) || 0;
  } catch (_) {
    highScore = 0;
  }

  const stars = Array.from({ length: 44 }, (_, i) => ({
    x: Math.floor(Math.random() * SCREEN_W),
    y: Math.floor(Math.random() * SCREEN_H),
    speed: i % 3 === 0 ? 34 : i % 3 === 1 ? 20 : 11,
    color: i % 3 === 0 ? "#9aa6c8" : i % 3 === 1 ? "#558ab0" : "#46506e",
    blinkOffset: Math.random() * Math.PI * 2,
  }));

  function getPlayerSpawnPos() {
    return {
      x: (SCREEN_W - PLAYER_CONFIG.width) / 2,
      y: SCREEN_H - PLAYER_CONFIG.height - 6,
    };
  }

  const initialPos = getPlayerSpawnPos();
  const state = {
    mode: "TITLE",
    pausedFrom: "PLAYING",
    stageIndex: 0,
    score: 0,
    lives: PLAYER_CONFIG.initialLives,
    infiniteLives: false,
    time: 0,
    phaseTimer: 0,
    screenFlash: 0,
    player: {
      x: initialPos.x,
      y: initialPos.y,
      fireTimer: 0,
      burstCount: 0,      // フルオート連続発射カウント (0～15 / 覚醒時30)
      overheatTimer: 0,   // 連射後の 0.5秒クールダウン
      burstIdleTimer: 0,  // 撃っていない時間でマガジンリセット
      invincibleTimer: 0,
      alive: true,
      awakened: false,    // amey＆胸肉の加勢によるくりん覚醒状態
    },
    bullets: [],
    enemyBullets: [],
    enemies: [],
    boss: null,
    bossMinions: [],      // ステージ3 最終フェーズで1分に1回・最大2体召喚される手下
    powerTowers: [],
    towerFireTimer: 1.5,
    towerFireStep: 0,
    bossBeams: [],        // 前方直線・薙ぎ払いビーム
    rotBeams: [],         // X字クロス・回転・間欠停止・飛来X字ビーム
    afterimages: [],      // 敵・ボスの瞬間高速移動の残像
    shockwaves: [],
    ultimateBeamTimer: 0,
    noise: new SimplexNoise2D(),
    stageElapsed: 0,
    waveIndex: 0,          // 各ステージ 0 -> 1 の全2ウェーブ構成！
    waveCount: 2,
    waveBannerTimer: 0,
    waveBannerText: "",
    enemyAnimTimer: 0,
    enemyAnimFrame: 0,
    enemyFireTimer: 1.0,
    explosions: [],
    scorePopups: [],
    worldTheme: "space",   // 世界再創造の背景テーマ（space / ocean / sunsetCity / meadowSky / rainyNeon / clockMeadow）
    worldAccel: 0,         // 空間加速の強さ (0～1)
    worldWarpScroll: 0,    // 空間加速エフェクトの累積スクロール位相（加速ほど猛スピードで増える）
    worldLabelTimer: 0,    // 世界書き換え時のバナー表示タイマー
    worldLabelText: "",
    worldCycleIndex: 0,
    skillBannerTimer: 0,   // フィールド上部・技名バナー表示タイマー
    magicCircle: null,     // 終末電子幻想フィールドの巨大魔方陣描画状態
    worldShatter: null,    // ダゴラ・ムネア撃破時の卵の殻割れ＆世界再生演出
    witherStormTimer: 0,
  };

  function showSkillBanner(label, color = PALETTE.cyan, duration = 2.0) {
    state.skillBannerTimer = duration;
    if (skillBannerEl) {
      skillBannerEl.textContent = label;
      skillBannerEl.style.borderColor = color;
      skillBannerEl.style.color = color;
      skillBannerEl.classList.toggle("hidden", state.mode !== "BOSS_FIGHT");
    }
  }

  function hideSkillBanner() {
    state.skillBannerTimer = 0;
    if (skillBannerEl) {
      skillBannerEl.classList.add("hidden");
    }
  }

  const input = {
    up: false,
    down: false,
    left: false,
    right: false,
    stickX: 0,
    stickY: 0,
    dragDx: 0,
    dragDy: 0,
    shootKey: false,
    shootMouse: false,
    shootTouch: false,
    autoFire: false,
  };

  function isShooting() {
    return input.shootKey || input.shootMouse || input.shootTouch || input.autoFire;
  }

  function saveHighScore() {
    if (state.score > highScore) {
      highScore = state.score;
      try {
        localStorage.setItem("preshooting_hiscore", String(highScore));
      } catch (_) {}
    }
  }

  // 通常戦：各ステージ3ウェーブ構成（多彩な敵ロール＋ウェーブ3は中隊長ミニボス強襲！）
  function createEnemyUnit({ stageNum, x, targetY, role, hp, points, isCaptain = false, delay = 0 }) {
    const w = isCaptain ? 16 : 10;
    const h = isCaptain ? 12 : 8;
    const clampedX = Math.max(8, Math.min(SCREEN_W - w - 8, x));
    const clampedY = Math.max(HUD_TOP_H + 10, Math.min(126, targetY));
    return {
      x: clampedX,
      y: -h - 14 - delay * 42,
      startY: -h - 14 - delay * 42,
      targetY: clampedY,
      entryTimer: 0,
      entryDuration: 0.55 + delay * 0.14,
      vx: 0,
      vy: 0,
      w,
      h,
      hp,
      maxHp: hp,
      hitFlash: 0,
      stageNum,
      role, // "grunt" | "spread" | "sniper" | "bomber" | "captain"
      isCaptain,
      type: role === "spread" || role === "sniper" || role === "bomber" || isCaptain ? "top" : "bot",
      points,
      seedX: Math.random() * 200,
      seedY: Math.random() * 200 + 500,
      timeOffset: Math.random() * 20,
      speedMul: isCaptain ? 0.78 : role === "sniper" ? 1.24 : role === "spread" ? 1.08 : 0.96,
      freqMul: isCaptain ? 0.85 : role === "sniper" ? 1.2 : 1.0,
      // 個別攻撃タイマー（クールダウンを従来の1.5倍に緩和）
      fireTimer: isCaptain ? 2.0 : 1.35 + Math.random() * 2.1,
      attackStep: 0,
      // 一瞬だけ素早く移動するダッシュ機構
      dashCooldown: isCaptain ? 4.2 + Math.random() * 2.0 : role === "sniper" ? 2.4 + Math.random() * 2.4 : 3.4 + Math.random() * 4.2,
      dashTelegraph: 0,
      dashTimer: 0,
      dashVx: 0,
      dashVy: 0,
      ghostTimer: 0,
      alive: true,
    };
  }

  function spawnStageWave(stageCfg, waveIdx) {
    state.enemies = [];
    state.waveIndex = waveIdx;
    state.noise = new SimplexNoise2D(Math.random() * 1000000);
    state.stageElapsed = 0;

    const st = stageCfg.stageNumber;
    const basePts = st === 3 ? 320 : st === 2 ? 220 : 140;

    if (waveIdx === 0) {
      // WAVE 1：混成突撃編隊（敵体力を1.5倍 → 小さい敵HP 2）
      const topRoles =
        st === 3
          ? ["bomber", "sniper", "spread", "bomber"]
          : ["bomber", "spread", "sniper", "bomber"];
      const topStep = (SCREEN_W - 52) / Math.max(1, topRoles.length - 1);
      topRoles.forEach((role, i) => {
        const vOffset = Math.abs(i - (topRoles.length - 1) / 2) * 7;
        state.enemies.push(
          createEnemyUnit({
            stageNum: st,
            x: 22 + i * topStep,
            targetY: 40 + vOffset,
            role,
            hp: 2,
            points: basePts + (role === "bomber" ? 160 : 90),
            delay: i * 0.16,
          })
        );
      });
      const botCount = st === 2 ? 7 : 6;
      const botStep = (SCREEN_W - 44) / Math.max(1, botCount - 1);
      for (let i = 0; i < botCount; i++) {
        const role = i % 2 === 1 ? "sniper" : "grunt";
        state.enemies.push(
          createEnemyUnit({
            stageNum: st,
            x: 18 + i * botStep,
            targetY: 74 + (i % 2) * 10,
            role,
            hp: 2,
            points: basePts + 20,
            delay: 0.35 + i * 0.12,
          })
        );
      }
      state.waveBannerText = "WAVE 1 / 2";
      state.waveBannerTimer = 1.25;
    } else {
      // WAVE 2：中隊長機（HPを直前の1.5倍: 18/27/36）＋護衛隊7体（HP 2）
      const captainHp = st === 3 ? 36 : st === 2 ? 27 : 18;
      state.enemies.push(
        createEnemyUnit({
          stageNum: st,
          x: SCREEN_W / 2 - 8,
          targetY: 46,
          role: "captain",
          hp: captainHp,
          points: st === 3 ? 2000 : st === 2 ? 1500 : 1000,
          isCaptain: true,
          delay: 0.1,
        })
      );
      const escorts = [
        { x: 28, y: 54, role: "spread" },
        { x: 218, y: 54, role: "spread" },
        { x: 68, y: 74, role: "sniper" },
        { x: 178, y: 74, role: "sniper" },
        { x: 48, y: 92, role: "bomber" },
        { x: 198, y: 92, role: "bomber" },
        { x: 123, y: 88, role: "grunt" },
      ];
      escorts.forEach((esc, idx) => {
        state.enemies.push(
          createEnemyUnit({
            stageNum: st,
            x: esc.x,
            targetY: esc.y,
            role: esc.role,
            hp: 2,
            points: basePts + 120,
            delay: 0.25 + idx * 0.12,
          })
        );
      });
      state.waveBannerText = "WAVE 2 / 2 : ELITE SQUAD!";
      state.waveBannerTimer = 1.65;
      sound.bossWarning();
    }

    state.enemyAnimTimer = 0;
    state.enemyAnimFrame = 0;
    state.enemyFireTimer = stageCfg.enemyFireInterval;
  }

  function startStage(stageIndex, resetScoreAndLives = false) {
    sound.ensureContext();
    clearDialogue();

    state.stageIndex = stageIndex;
    const stageCfg = STAGES[state.stageIndex];
    if (stageTagEl) stageTagEl.textContent = stageCfg.title;

    if (resetScoreAndLives) {
      state.score = 0;
      state.lives = PLAYER_CONFIG.initialLives;
      state.infiniteLives = false;
    }
    state.infiniteLives = false;

    state.bullets = [];
    state.enemyBullets = [];
    state.explosions = [];
    state.scorePopups = [];
    state.boss = null;
    state.bossMinions = [];
    state.powerTowers = [];
    state.bossBeams = [];
    state.rotBeams = [];
    state.afterimages = [];
    state.shockwaves = [];
    state.screenFlash = 0;
    state.ultimateBeamTimer = 0;
    state.worldTheme = "space";
    state.worldAccel = 0;
    state.worldLabelTimer = 0;
    state.worldLabelText = "";
    state.worldCycleIndex = 0;
    state.magicCircle = null;
    state.worldShatter = null;
    hideSkillBanner();

    const pos = getPlayerSpawnPos();
    state.player.x = pos.x;
    state.player.y = pos.y;
    state.player.fireTimer = 0;
    state.player.burstCount = 0;
    state.player.overheatTimer = 0;
    state.player.burstIdleTimer = 0;
    state.player.invincibleTimer = 0;
    state.player.alive = true;
    state.player.awakened = false;

    if (!stageCfg.bossOnly) {
      spawnStageWave(stageCfg, 0);
    } else {
      state.enemies = [];
    }
    state.mode = "STAGE_INTRO";
    state.phaseTimer = stageCfg.bossOnly ? 1.6 : 1.4;
    sound.setBgmScale(stageIndex === 1 ? 0.8 : 1.0); // ステージ2はBGM音量を8割に抑える
    sound.stageStart();
    if (!stageCfg.bossOnly) {
      sound.playBgm("battle", true);
    } else {
      sound.stopBgm();
    }
    updateChargeHud();
  }

  // ステージ1前のプロローグ（シナリオ.txtベース）
  function startPrologue() {
    sound.ensureContext();
    sound.stopBgm();
    clearDialogue();

    state.score = 0;
    state.lives = PLAYER_CONFIG.initialLives;
    state.infiniteLives = false;
    state.player.awakened = false;
    state.worldShatter = null;
    state.stageIndex = 0;
    state.bullets = [];
    state.enemyBullets = [];
    state.enemies = [];
    state.boss = null;
    state.bossMinions = [];
    state.powerTowers = [];
    state.bossBeams = [];
    state.rotBeams = [];
    state.afterimages = [];
    state.shockwaves = [];
    state.explosions = [];
    state.scorePopups = [];
    state.screenFlash = 0;
    state.phaseTimer = 0.25;
    state.mode = "STORY_INTRO";
    if (stageTagEl) stageTagEl.textContent = "PROLOGUE";
    updateChargeHud();

    showDialogueSequence(
      [
        {
          speaker: "記録Ⅰ：初代皇帝と掲げた理想",
          text: "かつて、くりんは相棒の胸肉と共に荒廃した大地をまとめ上げ、一大帝国を築いた。くりんが掲げた理想はただ一つ――『誰にも怯えず、誰にも縛られず、自分の手で明日を選べる世界』だった。",
          color: PALETTE.yellow,
          scene: "golden",
        },
        {
          speaker: "記録Ⅱ：銀の懐中時計",
          text: "建国の祝いの夜、くりんと胸肉は同じ時刻を刻む銀の懐中時計を分け合った。どれだけ時代が移ろっても、自分たちの足で前へ進み続けるための、ささやかな目印だった。",
          color: PALETTE.cyan,
          scene: "golden",
        },
        {
          speaker: "記録Ⅲ：肥大する帝国と迫られた選択",
          text: "だが国が大きくなるにつれ、外からの略奪や内部の反乱が絶えなくなった。秩序を保つため、評議会も軍も『圧倒的な武力と監視による完全な統制』を求め始める。",
          color: PALETTE.orange,
          scene: "golden",
        },
        {
          speaker: "記録Ⅳ：針が止まった夜",
          text: "大規模な反乱の鎮圧で自らの手が血と灰に汚れた夜、くりんの懐中時計は衝撃で砕け、針がぴたりと止まった。このまま玉座に座り続ければ、自分自身が恐怖で人を従わせる独裁者になると、くりんは悟った。",
          color: PALETTE.cyan,
          scene: "coldwar",
        },
        {
          speaker: "記録Ⅴ：退位と、交わした約束",
          text: "帝国を支配の道具にしないため、くりんは帝位を胸肉へ託し、止まった懐中時計だけを胸にしまって表舞台を去った。『いつか針がまた動き出す日が来たら、誰の命令でもない空の下で会おう』と残して。",
          color: PALETTE.yellow,
          scene: "coldwar",
        },
        {
          speaker: "記録Ⅵ：抑止の帝国と『むえマジック』",
          text: "だが残された胸肉は『くりんが捨てた力による抑止こそが、人を守る唯一の答えだ』と結論づけた。彼は世界を石と水へ書き換える異変『むえマジック』を解き放ち、争いの余地ごと世界を作り変え始める。",
          color: PALETTE.cyan,
          scene: "munemagic",
        },
        {
          speaker: "記録Ⅶ：雨帝国の台頭",
          text: "その混乱に乗じ、境界の街では第三勢力『雨帝国』を率いる指揮官・ameyが蜂起した。誰にも属さず『強いものに従うのみ』と掲げ、止むことのない雨のもとで勢力を広げている。",
          color: PALETTE.magenta,
          scene: "coldwar",
        },
        {
          speaker: "記録Ⅷ：止まった雲と、空からの響き",
          text: "やがて奇妙な噂が辺境まで届き始めた。カルデラの空を覆う雲がここ数か月まるで動かず、嵐の奥から『巨大な時計の針が軋むような音』が響いているというのだ。",
          color: PALETTE.cyan,
          scene: "caldera",
        },
        {
          speaker: "記録Ⅸ：対消滅の滓",
          text: "誰かの願いと、誰かの絶望がぶつかり合うたび、行き場を失った怨念と執着が空の裂け目へ沈殿していく。胸肉もameyも、自分たちの力が何かに吸い上げられていることに、まだ気づいていなかった。",
          color: PALETTE.magenta,
          scene: "munemagic",
        },
        {
          speaker: "記録Ⅹ：カルデラの境界へ",
          text: "玉座を降りた自分の選択が、結果として胸肉にすべてを背負わせ、世界の針を狂わせる引き金になった。ならばこの異変を終わらせる責任も、また自分にある。",
          color: PALETTE.orange,
          scene: "caldera",
        },
        {
          speaker: "くりん",
          text: "……胸ポケットの懐中時計は、あの夜から一秒も動いていない。けれど空の向こうで、誰かが無理やり時を縛りつけている気配がする。",
          color: PALETTE.green,
          scene: "sortie",
        },
        {
          speaker: "くりん",
          text: "恐怖で人を縛ることを『自然の摂理』と呼ぶなら、俺はそれに逆らうだけだ。……もう一度、あいつと話をつけに行くか。",
          color: PALETTE.green,
          scene: "sortie",
        },
      ],
      true,
      true
    );
  }

  // ステージ4撃破後の壮大な新エンディング（旧世界の終焉と、くりんの理想が芽吹く新しい時代）
  function startEnding() {
    clearDialogue();
    sound.stopBgm();
    sound.stageClear();

    state.bullets = [];
    state.enemyBullets = [];
    state.enemies = [];
    state.boss = null;
    state.bossMinions = [];
    state.powerTowers = [];
    state.bossBeams = [];
    state.rotBeams = [];
    state.afterimages = [];
    state.shockwaves = [];
    state.screenFlash = 0.45;
    state.phaseTimer = 0.3;
    state.worldTheme = "space";
    state.worldAccel = 0;
    state.worldLabelTimer = 0;
    state.mode = "ENDING";
    if (stageTagEl) stageTagEl.textContent = "EPILOGUE";
    updateChargeHud();

    showDialogueSequence(
      [
        {
          speaker: "EPILOGUE：砕けた殻と、動き出す針",
          text: "ダゴラ・ムネアの消失とともに、世界を閉じ込めていた透明な殻は跡形もなく砕け散った。石と水の異変も、境界の街を沈め続けた冷たい雨も、朝焼けの風に溶けて消えていく。",
          color: PALETTE.cyan,
          scene: "eclipse_break",
        },
        {
          speaker: "EPILOGUE：銀の懐中時計",
          text: "静まり返ったコックピットの中で、かすかな金属音が響いた。――カチリ。あの反乱の夜からずっと止まったままだった銀の懐中時計の針が、誰の手も借りずに再び動き始めていた。",
          color: PALETTE.yellow,
          scene: "eclipse_break",
        },
        {
          speaker: "EPILOGUE：対消滅の果てに",
          text: "胸肉の抑止とameyの武力、そして人々が抱いた恐怖と怨念が結晶した偽りの神はもういない。世界を過去の一点へ釘付けにしていた呪縛は、確かにここで断ち切られたのだ。",
          color: PALETTE.cyan,
          scene: "two_crowns",
        },
        {
          speaker: "EPILOGUE：冠を置いた胸肉",
          text: "崩れ落ちたカルデラの塔の麓で、胸肉は割れた黄金の冠を地面へ置いた。誰かを縛るために背負い続けた重荷を下ろし、彼はただ一人の男として、初めて澄み渡る空を見上げた。",
          color: PALETTE.yellow,
          scene: "two_crowns",
        },
        {
          speaker: "EPILOGUE：雨上がりのamey",
          text: "境界の街では、何年ぶりかに雲が割れ、乾いた光が石畳を照らしていた。サングラスを外したameyは、ただ一言『強いものに従うのみ、か』と呟き、晴れ渡った地平線の先へ歩み出す。",
          color: PALETTE.magenta,
          scene: "two_crowns",
        },
        {
          speaker: "EPILOGUE：選ばれる明日",
          text: "もはや玉座も、恐怖による抑止も、終わらない雨もここにはない。崩れた街のあちこちで、人々が誰の命令でもなく、自分たちの意思で新しい暮らしを築き始めていた。",
          color: PALETTE.orange,
          scene: "horizon",
        },
        {
          speaker: "EPILOGUE：理想の続き",
          text: "『誰にも怯えず、自分の手で明日を選べる世界』――かつてくりんが帝位と引き換えに守ろうとした理想は、長い遠回りと痛みの果てに、ようやくこの星へ根を下ろし始めた。",
          color: PALETTE.cyan,
          scene: "horizon",
        },
        {
          speaker: "EPILOGUE：約束の空の下で",
          text: "数週間後、カルデラの丘に吹き抜ける穏やかな風の中で、くりんは二人の懐かしい姿と向き合っていた。玉座も軍勢もない、ただの開けた空の下で。",
          color: PALETTE.yellow,
          scene: "finale",
        },
        {
          speaker: "胸肉",
          text: "……本当に、針がまた動き出したんだな、くりん。ずいぶん遠回りさせたが、約束通りここで会えたな。",
          color: PALETTE.orange,
          scene: "finale",
        },
        {
          speaker: "amey",
          text: "雨の止んだ空というのも、悪くない。……次に退屈したら、また相手をしてもらうぞ。",
          color: PALETTE.cyan,
          scene: "finale",
        },
        {
          speaker: "くりん",
          text: "……ああ、その時はまた付き合うよ。……さて、ようやく明日の話を始められそうだな。",
          color: PALETTE.green,
          scene: "finale",
        },
      ],
      true,
      true
    );
  }

  function startNewGame(startStageIndex = 0, withPrologue = true) {
    if (startStageIndex === 0 && withPrologue) {
      startPrologue();
    } else {
      startStage(startStageIndex, true);
    }
  }

  function startBossIntro() {
    const stageCfg = STAGES[state.stageIndex];
    const cfg = BOSS_CONFIGS[stageCfg.bossId];

    state.enemyBullets = [];
    state.bossBeams = [];
    state.rotBeams = [];
    state.bossMinions = [];
    state.powerTowers = [];
    state.afterimages = [];

    state.boss = {
      id: cfg.id,
      cfg,
      name: cfg.name,
      x: (SCREEN_W - cfg.width) / 2,
      y: -cfg.height - 10,
      targetY: cfg.targetY,
      vx: 0,
      vy: 0,
      w: cfg.width,
      h: cfg.height,
      hp: cfg.maxHp,
      maxHp: cfg.maxHp,
      displayHp: 0,
      phase: 1,
      hitFlash: 0,
      animTimer: 0,
      animFrame: 0,
      seedX: Math.random() * 200 + 800,
      seedY: Math.random() * 200 + 1100,
      elapsed: 0,
      // 攻撃管理
      pattern: null,
      lastPattern: null,
      patternIndex: 0,
      patternTimer: 0,
      patternStep: 0,
      patternAngle: 0,
      cooldown: cfg.initialCooldown,
      beamLock: false,
      centerLock: false,
      megaBeamToggle: false, // 前方超極太ビームの頻度を他攻撃の半分にするトグル
      minionTimer: 60.0,     // 最終フェーズで1分に1回・最大2体召喚するタイマー
      phaseBannerTimer: 0,
      defeatBurstTimer: 0,
      // 一瞬の高速移動（ダッシュ）
      dashCooldown: 5.0 + Math.random() * 2.5,
      dashTimer: 0,
      dashVx: 0,
      dashVy: 0,
      ghostTimer: 0,
      // バリア & 必殺技管理（ステージ2 amey / ステージ3 胸肉 / ステージ4 絶対王）
      barrierActive: false,
      barrierTimer: 0,
      barrierCooldown:
        cfg.id === "garageBang"
          ? 8.5
          : cfg.id === "muneKing"
            ? 16.0
            : cfg.id === "eclipseKing"
              ? 14.0
              : 9999,
      barrierSayCount: 0,
      invulnAction: false,
      witherWeatherCooldown: 32.0, // 胸肉 第2・第3形態「ウィザー・ウェザー」再発動クールダウン
      worldRecCooldown: 14.0,      // ムネアメ「世界再創造」クールダウン（発動後は60秒＝1分に1回）
      worldLocked: false,          // 第3形態「時計草原」以降は世界再創造を封印
      phase3EventDone: false,      // ムネアメ第3形態 30秒イベント完了フラグ
      ultimateCharging: false,
      ultimateTriggered: false,
      ultimateBroken: false,
      ultimateTimer: cfg.ultimateChargeDuration || 90,
      stunTimer: 0,
      sunglassFlash: 0,
      oneTowerWarned: false,
      midBattleLineSaid: false,
    };

    state.mode = "BOSS_INTRO";
    state.phaseTimer = cfg.introDuration;
    sound.stopBgm(); // 戦闘開始までは静寂＋警告音のみ（セリフ終了でボスBGM開始！）
    sound.bossWarning();

    // 戦闘前セリフ（キー押しで進行）
    if (cfg.id === "seraph") {
      showDialogueSequence(
        [
          {
            speaker: "境界の番人・セラフ",
            text: "……自ら玉座を降りた初代皇帝、くりんか。この先の境界は、すでに胸肉の石と水に呑まれ始めている。",
            color: PALETTE.cyan,
          },
          {
            speaker: "境界の番人・セラフ",
            text: "お前の懐から、止まった時計の気配がするな。――奇妙なことに、この境界の空もまた、同じ時刻で縫い止められている。",
            color: PALETTE.cyan,
          },
          {
            speaker: "くりん",
            text: "……同じ時刻だと？ 胸肉の仕業じゃないのか。",
            color: PALETTE.green,
          },
          {
            speaker: "境界の番人・セラフ",
            text: "確かめたければ先へ進むがいい。一度は帝国を離れたお前の覚悟が本物ならば、まずは我が刃を越えてみせよ。",
            color: PALETTE.cyan,
          },
          {
            speaker: "くりん",
            text: "取り戻しに来たんじゃない。俺が置き去りにした後始末をつけに来た。……先へ進ませてもらう。",
            color: PALETTE.green,
          },
        ],
        true,
        true
      );
    } else if (cfg.id === "garageBang") {
      showDialogueSequence(
        [
          {
            speaker: "雨帝国・amey",
            text: "……やはり来たか、くりん。この雨に煙る境界の街は、いま俺の『雨帝国』が制圧している。",
            color: PALETTE.yellow,
          },
          {
            speaker: "くりん",
            text: "ameyか。……お前まで胸肉のやり方に乗るつもりなのか。この街の雨も、もう何日も止んでいないらしいな。",
            color: PALETTE.green,
          },
          {
            speaker: "雨帝国・amey",
            text: "勘違いするな。俺は誰にも媚びない。ただ――『強いものに従うのみ』だ。",
            color: PALETTE.yellow,
          },
          {
            speaker: "雨帝国・amey",
            text: "もっとも、最近はこの雨の響きが少し妙でな。俺が呼んだ以上に、雲の奥から重く跳ね返ってくる気がする。",
            color: PALETTE.yellow,
          },
          {
            speaker: "くりん",
            text: "……境界の番人も同じことを言っていた。空の上で、何かがおかしくなっている。",
            color: PALETTE.green,
          },
          {
            speaker: "雨帝国・amey",
            text: "なら確かめる前に、まず俺を越えろ。玉座を降りてまで守ろうとしたお前の自由か、力で世界を縛る胸肉の抑止か――ここで見定めさせてもらう。",
            color: PALETTE.yellow,
          },
        ],
        true,
        true
      );
    } else if (cfg.id === "muneKing") {
      showDialogueSequence(
        [
          {
            speaker: "胸肉",
            text: "……来たか、くりん。雨帝国を退けてここまで上がってくるとは、余計な手間をかけさせるな。",
            color: PALETTE.orange,
          },
          {
            speaker: "くりん",
            text: "胸肉。……お前がやっているのは秩序じゃない、ただの破壊だ。一緒に築いた場所を、どうして石と水に沈める。",
            color: PALETTE.green,
          },
          {
            speaker: "胸肉",
            text: "忘れたのか、くりん。お前が手を汚すのを嫌って玉座を降りた夜、俺は決めたんだ――お前が捨てた『力による抑止』を、俺が代わりに全部引き受けるとな！",
            color: PALETTE.orange,
          },
          {
            speaker: "胸肉",
            text: "……それにお前は気づいていない。あの夜お前が懐中時計を止めて去ってから、この星の空に『澱み』が溜まり続けていたことを。",
            color: PALETTE.orange,
          },
          {
            speaker: "くりん",
            text: "澱み……？ セラフもameyも、空の奥に別の気配があると言っていた。お前はそれを知っていたのか。",
            color: PALETTE.green,
          },
          {
            speaker: "胸肉",
            text: "ああ。争う者たちの恐怖と絶望が、空の裂け目で何か別のものへ変わりつつある。だからこそ俺はカルデラの塔で世界ごと封じ込めようとしたんだ！",
            color: PALETTE.orange,
          },
          {
            speaker: "くりん",
            text: "……お前に全部背負わせたのは、俺の落ち度だ。だが、誰かを怯えさせて殻に閉じ込めるやり方では、何も解決しない。",
            color: PALETTE.green,
          },
          {
            speaker: "胸肉",
            text: "『我々は抑止力を必要とする』――綺麗事だけでは誰も救えない。さあ、かつての皇帝よ。どちらが正しかったか、この盤上で決着をつけよう。チェックメイトだ。",
            color: PALETTE.red,
          },
        ],
        true,
        true
      );
    } else {
      showDialogueSequence(
        [
          {
            speaker: "覇雨王・ムネアメ",
            text: "……虫けらが這い上がってきたか、くりん。胸肉の抑止と雨帝国の武力を呑み込んだこの俺に、誰も逆らうことはできん。",
            color: PALETTE.magenta,
          },
          {
            speaker: "くりん",
            text: "……胸肉でも、ameyでもないな。お前が、境界の空の裏側で二人の力を吸い上げていた正体か。",
            color: PALETTE.green,
          },
          {
            speaker: "覇雨王・ムネアメ",
            text: "いかにも。お前が玉座を捨てた日から降り積もった、恐怖と怨念と支配欲の結晶――それが俺だ。愚かな二人の戦いが、俺に完全な器を与えてくれた。",
            color: PALETTE.magenta,
          },
          {
            speaker: "覇雨王・ムネアメ",
            text: "お前が懐に抱えた止まった時計も、とうに俺が奪い取った。世界をあの崩壊の瞬間ごと殻に閉じ込め、永遠に俺の支配下へ置いてやる。",
            color: PALETTE.cyan,
          },
          {
            speaker: "覇雨王・ムネアメ",
            text: "誰も縛られない自由な世界だと？ くだらん戯言は、この俺の支配で跡形もなく踏み潰してやる。消え去れ、過去の遺物め。",
            color: PALETTE.cyan,
          },
          {
            speaker: "くりん",
            text: "……なるほどな。止まったままの時間に閉じ込めておくのが、お前の望みか。",
            color: PALETTE.green,
          },
          {
            speaker: "くりん",
            text: "胸肉もameyも、こんな化け物の踏み台になるために戦っていたわけじゃない。……ここで終わらせる。",
            color: PALETTE.green,
          },
        ],
        true,
        true
      );
    }
  }

  function spawnPowerTowers(boss = state.boss) {
    const isEclipse = boss && boss.id === "eclipseKing";
    const isMune = boss && boss.id === "muneKing";
    const cfg = isEclipse
      ? BOSS_CONFIGS.eclipseKing
      : isMune
        ? BOSS_CONFIGS.muneKing
        : BOSS_CONFIGS.garageBang;
    state.powerTowers = [];
    state.towerFireTimer = isMune ? 2.0 : 0.75;
    state.towerFireStep = 0;

    const positions = isMune
      ? [
          { x: 52, y: 132 },
          { x: 194, y: 132 },
        ]
      : isEclipse
        ? [
            { x: 38, y: 128 },
            { x: 123, y: 146 },
            { x: 208, y: 128 },
          ]
        : [
            { x: 24, y: 126 },
            { x: 82, y: 146 },
            { x: 164, y: 146 },
            { x: 222, y: 126 },
          ];

    for (let i = 0; i < cfg.towerCount; i++) {
      const p = positions[i];
      const kind = isEclipse
        ? (i % 2 === 0 ? "rainTower" : "witherCore")
        : isMune
          ? "witherCore"
          : "rainTower";
      state.powerTowers.push({
        kind,
        x: p.x,
        y: p.y,
        vx: 0,
        vy: 0,
        w: 10,
        h: 12,
        hp: cfg.towerHp,
        maxHp: cfg.towerHp,
        hitFlash: 0,
        seedX: Math.random() * 120 + 20 + i * 31,
        seedY: Math.random() * 120 + 180 + i * 47,
        timeOffset: Math.random() * 15,
        fireTimer: 1.8 + i * 0.65,
        dashCooldown: isMune ? 3.5 + Math.random() * 2.5 : 4.5 + Math.random() * 3.5,
        dashTimer: 0,
        dashVx: 0,
        dashVy: 0,
        ghostTimer: 0,
        alive: true,
      });
    }
    updateChargeHud();
  }

  function handleStartOrRetry() {
    if (state.phaseTimer > 0) return;
    if (state.mode === "TITLE") {
      startNewGame(0, true);
    } else if (state.mode === "ALL_CLEAR") {
      returnToTitle();
    }
  }

  function retryCurrentStage() {
    input.shootKey = false;
    input.shootMouse = false;
    input.shootTouch = false;
    input.dragDx = 0;
    input.dragDy = 0;
    sound.ensureContext();
    startStage(state.stageIndex, true);
    syncTitleStageSelect();
  }

  function togglePause() {
    if (state.mode === "PLAYING" || state.mode === "BOSS_FIGHT") {
      state.pausedFrom = state.mode;
      state.mode = "PAUSED";
      sound.pauseBgm();
    } else if (state.mode === "PAUSED") {
      state.mode = state.pausedFrom || "PLAYING";
      sound.resumeBgm();
    }
  }

  function returnToTitle() {
    sound.stopBgm();
    clearDialogue();
    state.mode = "TITLE";
    state.stageIndex = 0;
    state.boss = null;
    state.enemies = [];
    state.bullets = [];
    state.enemyBullets = [];
    state.powerTowers = [];
    state.bossMinions = [];
    state.bossBeams = [];
    state.rotBeams = [];
    state.afterimages = [];
    state.shockwaves = [];
    state.explosions = [];
    state.scorePopups = [];
    state.screenFlash = 0;
    state.phaseTimer = 0;
    state.worldTheme = "space";
    state.worldAccel = 0;
    state.worldLabelTimer = 0;
    state.worldLabelText = "";
    state.magicCircle = null;
    state.worldShatter = null;
    state.infiniteLives = false;
    state.player.awakened = false;
    hideSkillBanner();
    input.shootKey = false;
    input.shootMouse = false;
    input.shootTouch = false;
    input.stickX = 0;
    input.stickY = 0;
    input.dragDx = 0;
    input.dragDy = 0;
    if (stageTagEl) stageTagEl.textContent = "PROLOGUE";
    updateChargeHud();
    syncTitleStageSelect();
  }

  // 自機ショット：通常 連続15発 / 覚醒時 連続30発・弾速2倍・幅広発光弾・50ダメージ
  function firePlayerBullet() {
    if (state.player.overheatTimer > 0) return;
    if (state.player.fireTimer > 0) return;
    const awakened = !!state.player.awakened;
    const maxBullets = awakened ? 24 : PLAYER_CONFIG.maxBullets;
    const burstMax = awakened ? 30 : PLAYER_CONFIG.burstMax;
    if (state.bullets.length >= maxBullets) return;

    const bw = awakened ? 6 : 2;
    const bh = awakened ? 12 : 6;
    const speed = awakened ? PLAYER_CONFIG.bulletSpeed * 2 : PLAYER_CONFIG.bulletSpeed;
    state.bullets.push({
      x: state.player.x + Math.floor(PLAYER_CONFIG.width / 2) - Math.floor(bw / 2),
      y: state.player.y - (awakened ? 9 : 5),
      w: bw,
      h: bh,
      vy: -speed,
      damage: awakened ? 50 : 1,
      awakened,
    });
    state.player.fireTimer = PLAYER_CONFIG.fireCooldown;
    state.player.burstCount += 1;
    state.player.burstIdleTimer = 0;
    sound.shoot();

    if (state.player.burstCount >= burstMax) {
      state.player.burstCount = 0;
      state.player.overheatTimer = PLAYER_CONFIG.burstCooldown; // 0.5秒クールダウン
      sound.overheat();
    }
  }

  function addExplosion(cx, cy, duration = 0.28) {
    state.explosions.push({ x: cx - 4, y: cy - 4, timer: 0, duration });
  }

  function addScorePopup(x, y, text, color = PALETTE.yellow) {
    state.scorePopups.push({ x, y, text, color, timer: 0.65 });
  }

  function addShockwave(cx, cy, color = PALETTE.cyan, maxRadius = 110, duration = 0.5) {
    state.shockwaves.push({ cx, cy, color, maxRadius, timer: 0, duration });
  }

  function addAfterimage(x, y, w, h, color = PALETTE.cyan, kind = "rect") {
    state.afterimages.push({ x, y, w, h, color, kind, timer: 0, duration: 0.22 });
  }

  // ボス戦闘中セリフ：ダゴラ・ムネア戦闘中および第3形態ビームイベント中は毎回ポーズして画面中央に表示！
  function showBossDialogue(boss, speaker, text, color = PALETTE.yellow) {
    if (boss && (boss.isGodForm || boss.pattern === "eclipsePhase3Event")) {
      state.mode = "BOSS_PHASE_CUTSCENE";
      state.phaseTimer = 0.28;
      showDialogue(speaker, text, color, true, true);
    } else {
      showDialogue(speaker, text, color, false, true);
    }
  }

  // 「ダゴラ・ムネアとなる」セリフの直後に発動する神化変身！
  function triggerDagoraMuneaTransform(boss) {
    const cx = boss.x + boss.w / 2;
    const cy = boss.y + boss.h / 2;
    boss.pendingGodTransform = false;
    boss.isGodForm = true;
    boss.infiniteHpDisplay = true;
    boss.hpSpotlightTimer = 6.0; // HPバーが∞になったことに注目させる強調演出！
    boss.godDmgMilestone = 0;
    boss.name = "DAGORA MUNEA";
    boss.maxHp = boss.cfg.godMaxHp || 30000;
    boss.hp = boss.maxHp;
    boss.displayHp = 0; // カットシーン中にバーが一気に満タンへ駆け上がる演出
    state.screenFlash = 0.92;
    sound.ultimateBreak();
    sound.roaringAwaken();
    addShockwave(cx, cy + 4, PALETTE.yellow, 240, 0.95);
    addShockwave(cx, cy + 4, PALETTE.magenta, 180, 0.75);
    showSkillBanner("神化：ダゴラ・ムネア", PALETTE.yellow, 3.2);
    state.mode = "BOSS_PHASE_CUTSCENE";
    state.phaseTimer = 0.42;
    showDialogueSequence(
      [
        {
          speaker: "くりん",
          text: "……姿が変わったな。桁が違う――体力の底が見えない。",
          color: PALETTE.green,
        },
        {
          speaker: "ダゴラ・ムネア",
          text: "神に抗う無意味さを、その身で知るがいい。",
          color: PALETTE.yellow,
        },
      ],
      true,
      true
    );
  }

  function spawnBossBullet(x, y, vx, vy, color = PALETTE.cyan, kind = "orb", extra = null) {
    // ダゴラ・ムネアの弾幕はすべて黄色味のある神々しい黄金パレットへ統一！
    let finalColor = color;
    if (state.boss && state.boss.isGodForm) {
      if (color === PALETTE.cyan || color === PALETTE.blue) finalColor = "#fff4b8";
      else if (color === PALETTE.magenta || color === PALETTE.purple) finalColor = PALETTE.yellow;
      else if (color === PALETTE.red || color === PALETTE.orange) finalColor = "#ffd24c";
      else if (color === PALETTE.white) finalColor = "#fffbe0";
      else if (color === PALETTE.gray) finalColor = "#e8c96b";
      else finalColor = PALETTE.yellow;
    }
    const isNeedle = kind === "needle";
    const isStone = kind === "stone";
    const isTnt = kind === "tnt";
    const isChess = kind === "chess";
    const w = isTnt ? 6 : isStone ? 5 : isChess ? 4 : isNeedle ? 2 : 3;
    const h = isTnt ? 6 : isStone ? 5 : isChess ? 4 : isNeedle ? 5 : 3;
    const bullet = {
      x: x - w / 2,
      y: y - h / 2,
      vx,
      vy,
      w,
      h,
      color: finalColor,
      kind,
      age: 0,
    };
    if (extra) Object.assign(bullet, extra);
    state.enemyBullets.push(bullet);
  }

  // 回転しながら広がる円形弾幕ヘルパー（花弁波形・逆回転にも対応）
  function spawnRotatingRing({
    cx,
    cy,
    count,
    baseAngle = 0,
    radialSpeed = 62,
    angVel = 0.72,
    color = PALETTE.cyan,
    kind = "orb",
    petals = 0,
    petalAmp = 0,
    startR = 6,
  }) {
    for (let i = 0; i < count; i++) {
      const a = baseAngle + (i / count) * Math.PI * 2;
      const spd = petals > 0 ? radialSpeed + Math.sin((i / count) * Math.PI * 2 * petals) * petalAmp : radialSpeed;
      spawnBossBullet(
        cx + Math.cos(a) * startR,
        cy + Math.sin(a) * startR,
        0,
        0,
        color,
        kind,
        {
          orbit: true,
          orbitCx: cx,
          orbitCy: cy,
          orbitR: startR,
          orbitAngle: a,
          orbitRadialSpeed: spd,
          orbitAngVel: angVel * 0.28, // 視認しやすいよう円形弾幕の回転速度をかなり遅めに調整
        }
      );
    }
  }

  // 前方直線薙ぎ払いビーム（両端の中もすべて埋まった極太ソリッドビーム）
  function spawnSweepBeam({ centerX, startY, width, color, sweepDir, sweepSpeed, telegraphDur = 0.85, activeDur = 1.15, followBoss = true, isMegaCenter = false }) {
    state.bossBeams.push({
      centerX,
      y: startY,
      width,
      color,
      sweepDir,
      sweepSpeed,
      followBoss,
      isMegaCenter,
      timer: 0,
      telegraphDur,
      activeDur,
      fadeDur: 0.25,
      firedSfx: false,
    });
  }

  // X字クロス / 回転X字 / 間欠停止回転X字 / 飛来X字ビーム
  function spawnRotBeam({
    ox,
    oy,
    vx = 0,
    vy = 0,
    flying = false,
    followBoss = false,
    angles = [Math.PI * 0.25, Math.PI * 0.75, Math.PI * 1.25, Math.PI * 1.75],
    baseRot = 0,
    rotSpeed = 0,
    rotDir = 1,
    stopGo = false,
    moveDur = 0.65,
    pauseDur = 0.45,
    reverseOnResume = false,
    width = 14,
    length = 340,
    color = PALETTE.cyan,
    telegraphDur = 0.9,
    activeDur = 2.4,
    fadeDur = 0.24,
  }) {
    state.rotBeams.push({
      ox,
      oy,
      vx,
      vy,
      flying,
      followBoss,
      angles,
      baseRot,
      rotSpeed,
      rotDir,
      stopGo,
      moveDur,
      pauseDur,
      reverseOnResume,
      cycleTimer: 0,
      isPaused: false,
      width,
      length,
      color,
      telegraphDur,
      activeDur,
      fadeDur,
      timer: 0,
      firedSfx: false,
    });
  }

  function rectsOverlap(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  }

  function damagePlayer(instantKill = false) {
    if (!instantKill && state.player.invincibleTimer > 0) return;

    sound.playerHit();
    addExplosion(
      state.player.x + PLAYER_CONFIG.width / 2,
      state.player.y + PLAYER_CONFIG.height / 2,
      0.45
    );

    if (state.infiniteLives) {
      // amey＆胸肉の加勢により残機∞：被弾しても残機は減らず、その場で無敵復帰
    } else if (instantKill) {
      state.lives = 0;
    } else {
      state.lives -= 1;
    }

    if (state.mode === "BOSS_FIGHT" && (!instantKill || state.infiniteLives)) {
      const px = state.player.x + PLAYER_CONFIG.width / 2;
      const py = state.player.y + PLAYER_CONFIG.height / 2;
      state.enemyBullets = state.enemyBullets.filter((eb) => {
        const dx = eb.x - px;
        const dy = eb.y - py;
        return dx * dx + dy * dy > 56 * 56;
      });
    } else if (!instantKill) {
      state.enemyBullets = [];
    }

    if (!state.infiniteLives && state.lives <= 0) {
      state.player.alive = false;
      saveHighScore();
      clearDialogue();
      state.mode = "GAME_OVER";
      state.phaseTimer = 0.85;
      sound.stopBgm();
      sound.gameOver();
      updateChargeHud();
      if (instantKill) {
        // amey「雨の残響」またはムネアメ「絶対残響」で倒れた時のヒント
        const isEclipseHint = state.boss && state.boss.id === "eclipseKing";
        showPersistentHint(
          "くりん",
          isEclipseHint
            ? "……避けきれないか。チャージしている間に、周りの三基を壊すといいかもしれない。"
            : "……避けきれないか。チャージしている間に、発電塔を壊すといいかもしれない。",
          PALETTE.green
        );
      }
    } else {
      // 残機が減っても中央へ戻さず、現在位置のまま無敵時間で復帰
      state.player.invincibleTimer = 2.2;
    }
  }

  // ============================================================
  // 9. 更新ループ
  // ============================================================
  function updateStars(dt) {
    const a = state.worldAccel || 0;
    const accelMul = 1 + Math.pow(a, 2.2) * 36;
    for (const s of stars) {
      s.y += s.speed * accelMul * dt;
      if (s.y >= SCREEN_H) {
        s.y = HUD_TOP_H;
        s.x = Math.floor(Math.random() * SCREEN_W);
      }
    }
  }

  function updatePlayer(dt, allowFire = true) {
    let dx = 0;
    let dy = 0;
    if (input.left) dx -= 1;
    if (input.right) dx += 1;
    if (input.up) dy -= 1;
    if (input.down) dy += 1;

    // キーボード入力がない場合はスマホ仮想スティックのアナログ方向を使用
    if (dx === 0 && dy === 0 && (input.stickX !== 0 || input.stickY !== 0)) {
      dx = input.stickX;
      dy = input.stickY;
    }

    const mag = Math.hypot(dx, dy);
    if (mag > 1) {
      dx /= mag;
      dy /= mag;
    }

    state.player.x += dx * PLAYER_CONFIG.speed * dt + input.dragDx;
    state.player.y += dy * PLAYER_CONFIG.speed * dt + input.dragDy;
    input.dragDx = 0;
    input.dragDy = 0;

    const minX = 0;
    const maxX = SCREEN_W - PLAYER_CONFIG.width;
    const minY = PLAYER_AREA_TOP_Y;
    const maxY = SCREEN_H - PLAYER_CONFIG.height;

    state.player.x = Math.max(minX, Math.min(maxX, state.player.x));
    state.player.y = Math.max(minY, Math.min(maxY, state.player.y));

    if (state.player.fireTimer > 0) state.player.fireTimer -= dt;
    if (state.player.overheatTimer > 0) {
      state.player.overheatTimer = Math.max(0, state.player.overheatTimer - dt);
    }
    if (state.player.invincibleTimer > 0) state.player.invincibleTimer -= dt;

    if (allowFire && isShooting()) {
      firePlayerBullet();
    } else if (state.player.burstCount > 0 && state.player.overheatTimer <= 0) {
      // 射撃を0.5秒止めれば残弾カウントも自然にリセット
      state.player.burstIdleTimer += dt;
      if (state.player.burstIdleTimer >= PLAYER_CONFIG.burstCooldown) {
        state.player.burstCount = 0;
        state.player.burstIdleTimer = 0;
      }
    }
  }

  function updatePlayerBullets(dt) {
    for (let i = state.bullets.length - 1; i >= 0; i--) {
      const b = state.bullets[i];
      b.y += b.vy * dt;
      if (b.y + b.h < HUD_TOP_H) {
        state.bullets.splice(i, 1);
      }
    }
  }

  function getPlayerHitbox() {
    return {
      x: state.player.x + 4,
      y: state.player.y + 4,
      w: 3,
      h: 3,
    };
  }

  function updateEnemyBulletsAndBeams(dt) {
    const playerHitbox = getPlayerHitbox();
    const activeMode = state.mode;

    for (let i = state.enemyBullets.length - 1; i >= 0; i--) {
      const eb = state.enemyBullets[i];
      eb.age = (eb.age || 0) + dt;

      // 回転円形弾幕（中心から回転しながら広がる）
      if (eb.orbit) {
        eb.orbitR += eb.orbitRadialSpeed * dt;
        eb.orbitAngle += eb.orbitAngVel * dt;
        eb.x = eb.orbitCx + Math.cos(eb.orbitAngle) * eb.orbitR - eb.w / 2;
        eb.y = eb.orbitCy + Math.sin(eb.orbitAngle) * eb.orbitR - eb.h / 2;
        if (eb.orbitR > 295) {
          state.enemyBullets.splice(i, 1);
          continue;
        }
      } else if (eb.turnRate) {
        // 旋回カーブ弾幕
        const c = Math.cos(eb.turnRate * dt);
        const s = Math.sin(eb.turnRate * dt);
        const nvx = eb.vx * c - eb.vy * s;
        const nvy = eb.vx * s + eb.vy * c;
        eb.vx = nvx;
        eb.vy = nvy;
        eb.x += eb.vx * dt;
        eb.y += eb.vy * dt;
      } else {
        // むえマジック水弾の波打ち軌道
        if (eb.kind === "water" && eb.waveAmp) {
          const sway = Math.cos(eb.age * (eb.waveFreq || 5.2) + (eb.wavePhase || 0)) * eb.waveAmp;
          eb.x += ((eb.vx || 0) + sway) * dt;
        } else {
          eb.x += (eb.vx || 0) * dt;
        }
        eb.y += eb.vy * dt;
      }

      // TNTウィザー儀式の時限起爆弾（中段で8方向炸裂！）
      if (eb.kind === "tnt" && eb.age >= (eb.fuseDur || 1.15)) {
        const bx = eb.x + eb.w / 2;
        const by = eb.y + eb.h / 2;
        state.enemyBullets.splice(i, 1);
        sound.tntExplode();
        addExplosion(bx, by, 0.32);
        addShockwave(bx, by, PALETTE.orange, 32, 0.28);
        const burstCount = eb.burstCount || 8;
        const burstSpd = eb.burstSpeed || 78;
        const rot = eb.burstRot || 0;
        for (let k = 0; k < burstCount; k++) {
          const a = rot + (k / burstCount) * Math.PI * 2;
          spawnBossBullet(
            bx,
            by,
            Math.cos(a) * burstSpd,
            Math.sin(a) * burstSpd,
            k % 2 === 0 ? PALETTE.orange : PALETTE.yellow,
            "orb"
          );
        }
        continue;
      }

      if (!eb.orbit && (eb.x < -14 || eb.x > SCREEN_W + 14 || eb.y < HUD_TOP_H - 14 || eb.y > SCREEN_H + 14)) {
        state.enemyBullets.splice(i, 1);
        continue;
      }
      if (rectsOverlap(eb, playerHitbox)) {
        state.enemyBullets.splice(i, 1);
        damagePlayer(false);
        if (state.mode !== activeMode) return false;
      }
    }

    // 前方直線薙ぎ払いビームの更新・移動・当たり判定
    for (let i = state.bossBeams.length - 1; i >= 0; i--) {
      const bm = state.bossBeams[i];
      bm.timer += dt;
      const activeStart = bm.telegraphDur;
      const activeEnd = bm.telegraphDur + bm.activeDur;
      const totalEnd = activeEnd + bm.fadeDur;

      if (bm.timer >= activeStart && !bm.firedSfx) {
        bm.firedSfx = true;
        sound.laserFire();
      }

      // 照射中：sweepSpeed > 0 なら横へ直線薙ぎ払い、0 なら動かない前方直線ビーム
      if (bm.timer >= activeStart && bm.timer <= activeEnd) {
        const halfW = bm.width / 2;
        if (bm.sweepSpeed > 0) {
          bm.centerX += bm.sweepDir * bm.sweepSpeed * dt;
          const minC = halfW + 6;
          const maxC = SCREEN_W - halfW - 6;
          if (bm.centerX <= minC) {
            bm.centerX = minC;
            bm.sweepDir = 1;
          } else if (bm.centerX >= maxC) {
            bm.centerX = maxC;
            bm.sweepDir = -1;
          }
          if (bm.followBoss && state.boss) {
            state.boss.x = Math.max(6, Math.min(SCREEN_W - state.boss.w - 6, bm.centerX - state.boss.w / 2));
            bm.y =
              state.boss.id === "garageBang"
                ? state.boss.y + 22
                : state.boss.id === "eclipseKing"
                  ? state.boss.y + 32
                  : state.boss.id === "muneKing"
                    ? state.boss.y + state.boss.h - 10
                    : state.boss.y + state.boss.h - 2;
          }
        }

        // ビーム両端の中も含めて全体が当たり判定！
        const beamBox = {
          x: bm.centerX - halfW + 2,
          y: bm.y,
          w: Math.max(4, bm.width - 4),
          h: SCREEN_H - bm.y,
        };
        if (rectsOverlap(beamBox, playerHitbox)) {
          damagePlayer(false);
          if (state.mode !== activeMode) return false;
        }
      } else if (bm.followBoss && state.boss) {
        bm.centerX = state.boss.x + state.boss.w / 2;
        bm.y =
          state.boss.id === "garageBang"
            ? state.boss.y + 22
            : state.boss.id === "eclipseKing"
              ? state.boss.y + 32
              : state.boss.id === "muneKing"
                ? state.boss.y + state.boss.h - 10
                : state.boss.y + state.boss.h - 2;
      }

      if (bm.timer >= totalEnd) {
        state.bossBeams.splice(i, 1);
      }
    }

    // X字クロス・回転・間欠停止・飛来X字ビームの更新 & 当たり判定
    const pcx = state.player.x + PLAYER_CONFIG.width / 2;
    const pcy = state.player.y + PLAYER_CONFIG.height / 2;
    const playerCoreR = 1.5;

    for (let i = state.rotBeams.length - 1; i >= 0; i--) {
      const rb = state.rotBeams[i];
      rb.timer += dt;
      const activeStart = rb.telegraphDur;
      const activeEnd = rb.telegraphDur + rb.activeDur;
      const totalEnd = activeEnd + rb.fadeDur;

      if (rb.followBoss && state.boss && !rb.flying) {
        rb.ox = state.boss.x + state.boss.w / 2;
        rb.oy = state.boss.y + state.boss.h / 2;
      }

      if (rb.timer >= activeStart && !rb.firedSfx) {
        rb.firedSfx = true;
        sound.laserFire();
      }

      if (rb.timer >= activeStart && rb.timer <= activeEnd) {
        // 飛来X字ビームの移動
        if (rb.flying) {
          rb.ox += rb.vx * dt;
          rb.oy += rb.vy * dt;
        }

        // 回転・間欠停止ロジック（途中で止まり、1秒間ビームを消してから再回転！）
        if (rb.rotSpeed > 0) {
          if (rb.stopGo) {
            rb.cycleTimer += dt;
            if (!rb.isPaused && rb.cycleTimer >= rb.moveDur) {
              rb.isPaused = true;
              rb.cycleTimer = 0;
              sound.beamLockTick();
            } else if (rb.isPaused && rb.cycleTimer >= rb.pauseDur) {
              rb.isPaused = false;
              rb.cycleTimer = 0;
              if (rb.reverseOnResume) rb.rotDir = -rb.rotDir;
              sound.laserFire();
            }
          }
          if (!rb.isPaused) {
            rb.baseRot += rb.rotDir * rb.rotSpeed * dt;
          }
        }

        // 停止中（ビーム消灯中）は当たり判定なし！
        if (!rb.isPaused) {
          // 各レイ線分との距離で正確な当たり判定（外縁2pxの親切マージンあり）
          const hitHalfW = Math.max(2, rb.width * 0.5 - 2) + playerCoreR;
          let hitPlayer = false;
          for (let aIdx = 0; aIdx < rb.angles.length; aIdx++) {
            const theta = rb.angles[aIdx] + rb.baseRot;
            const dx = Math.cos(theta);
            const dy = Math.sin(theta);
            const vx = pcx - rb.ox;
            const vy = pcy - rb.oy;
            const proj = vx * dx + vy * dy;
            if (proj >= -2 && proj <= rb.length) {
              const perp = Math.abs(vx * dy - vy * dx);
              if (perp <= hitHalfW) {
                hitPlayer = true;
                break;
              }
            }
          }

          if (hitPlayer) {
            damagePlayer(false);
            if (state.mode !== activeMode) return false;
          }
        }
      }

      const outOfBounds =
        rb.flying &&
        (rb.oy - rb.length > SCREEN_H + 18 ||
          rb.ox + rb.length < -24 ||
          rb.ox - rb.length > SCREEN_W + 24);
      if (rb.timer >= totalEnd || outOfBounds) {
        state.rotBeams.splice(i, 1);
      }
    }
    return true;
  }

  // ============================================================
  // 9.5. ボス攻撃パターン
  // ============================================================
  const SERAPH_PATTERNS = {
    1: ["omniRing", "aimedFan", "twinSpiral", "seraphOrbitVortex"],
    2: ["omniRing", "crossSpiral", "pianoRain", "omniAimedCombo", "seraphOrbitVortex", "seraphStarCross"],
    3: ["petalBloom", "fixedBeam", "quadSpiral", "omniAimedCombo", "pianoRain", "seraphOrbitVortex", "seraphStarCross"],
  };

  const GARAGE_PATTERNS = {
    1: ["bassDropShock", "garageRainVortex", "garageFlyingX", "garageXCrossBeam", "garageFixedBeam", "garageBangBurst", "garageSweepBeam"],
    2: ["glitchSpiral", "garageRainVortex", "garageRhythmWall", "garageCrossXSpin", "garageXCrossBeam", "garageXRotateBeam", "chordCurtain", "garageSweepBeam", "bassDropShock"],
    3: ["overdriveNova", "garageRainVortex", "garageRhythmWall", "garageCrossXSpin", "garageStopGoXBeam", "garageXCrossBeam", "glitchSpiral", "garageFixedBeam", "garageSweepBeam"],
  };

  // ステージ3 ラスボス「轟王・胸肉」攻撃テーブル（muneMegaCenterBeamは他攻撃の半分の確率・X-Beam系を豊富に発動）
  const MUNE_PATTERNS = {
    1: ["checkmateGrid", "muneCrownVortex", "muneXCrossBeam", "muneMegaCenterBeam", "armsRaceSalvo", "calderaFixedBeam", "witherTntDrop"],
    2: ["muneMagicWarp", "muneCrownVortex", "muneChessCascade", "muneStopGoXBeam", "muneFlyingX", "muneMegaCenterBeam", "checkmateSweep", "witherTntDrop", "checkmateSpiral", "muneXCrossBeam"],
    3: ["roaringMarchSalvo", "muneCrownVortex", "muneChessCascade", "muneStopGoXBeam", "muneMegaCenterBeam", "imperialTwinBeam", "muneMagicOverdrive", "calderaSweepBeam", "muneXCrossBeam"],
  };

  // ステージ4 真・ラスボス「覇雨王・ムネアメ / 絶対王」攻撃テーブル（世界再創造＋終末電子幻想フィールド＋3大必殺技＋回転銀河弾幕）
  const ECLIPSE_PATTERNS = {
    1: [
      "worldRecreation",
      "eclipseXCross",
      "eclipseCrossXSpin",
      "absoluteBuster",
      "absoluteInfiniteOrbit",
      "eclipseSixStageBarrage",
      "evizaZion",
      "eclipseDualGalaxy",
      "eclipseRainMagic",
      "eclipseMegaCenterBeam",
    ],
    2: [
      "worldRecreation",
      "cyberFantasiaField",
      "eclipseXCross",
      "eclipseCrossXSpin",
      "eclipseSixStageBarrage",
      "absoluteBuster",
      "absoluteInfiniteOrbit",
      "evizaZion",
      "eclipseDualGalaxy",
      "eclipseStarfallPrison",
      "eclipseClusterRain",
      "eclipseDualSweep",
      "eclipseMegaCenterBeam",
    ],
    3: [
      // 第3形態「時計草原」移行後は世界再創造を行わず、神化必殺技「ゴッド・エコー」を使用！
      "godEcho",
      "cyberFantasiaField",
      "eclipseXCross",
      "eclipseCrossXSpin",
      "eclipseSixStageBarrage",
      "absoluteBuster",
      "absoluteInfiniteOrbit",
      "evizaZion",
      "eclipseDualGalaxy",
      "eclipseStarfallPrison",
      "eclipseRainMagic",
      "eclipseClusterRain",
      "eclipseDualSweep",
      "eclipseMegaCenterBeam",
    ],
  };

  function pickNextBossPattern(boss) {
    const map =
      boss.id === "seraph"
        ? SERAPH_PATTERNS
        : boss.id === "garageBang"
          ? GARAGE_PATTERNS
          : boss.id === "muneKing"
            ? MUNE_PATTERNS
            : ECLIPSE_PATTERNS;
    let list = map[boss.phase] || map[1];

    // ムネアメの「世界再創造」は1分に1回・第3形態(時計草原)以降は封印
    if (boss.id === "eclipseKing") {
      list = list.filter((p) => {
        if (p === "worldRecreation" && (boss.worldLocked || boss.worldRecCooldown > 0 || boss.phase >= 3)) {
          return false;
        }
        return true;
      });
    }

    // 順番ではなくランダム抽選（直前と同じ技の2連続を回避）
    const candidates = list.length > 1 ? list.filter((p) => p !== boss.lastPattern) : list;
    const pool = candidates.length > 0 ? candidates : list;

    // 重み付きランダム：左右端専用の超極太ビームは他の通常攻撃のちょうど半分の確率 (0.5)
    let totalWeight = 0;
    const weights = pool.map((p) => {
      let w = 1.0;
      if (p === "muneMegaCenterBeam" || p === "eclipseMegaCenterBeam") {
        w = 0.5;
      } else if (p === "muneXCrossBeam" || p === "muneStopGoXBeam") {
        w = 1.8;
      } else if (p === "muneFlyingX") {
        w = 1.2;
      } else if (p === "worldRecreation") {
        w = 4.0; // クールダウン完了(1分経過)したら確実に発動しやすい重み
      } else if (p === "eclipseXCross" || p === "eclipseCrossXSpin") {
        w = 2.6; // ムネアメのXビーム系を通常弾幕より高頻度で発動させる
      } else if (p === "cyberFantasiaField") {
        w = 1.5;
      } else if (p === "godEcho") {
        w = 1.7;
      }
      totalWeight += w;
      return w;
    });

    let r = Math.random() * totalWeight;
    let chosen = pool[pool.length - 1];
    for (let i = 0; i < pool.length; i++) {
      r -= weights[i];
      if (r <= 0) {
        chosen = pool[i];
        break;
      }
    }

    boss.pattern = chosen;
    boss.lastPattern = chosen;
    boss.patternTimer = 0;
    boss.patternStep = 0;
    boss.patternAngle = Math.random() * Math.PI * 2;
    boss.centerLock =
      boss.pattern === "muneMegaCenterBeam" ||
      boss.pattern === "eclipseMegaCenterBeam" ||
      boss.pattern === "evizaZion" ||
      boss.pattern === "worldRecreation" ||
      boss.pattern === "cyberFantasiaField" ||
      boss.pattern === "godEcho";
    boss.invulnAction = boss.pattern === "worldRecreation";
    boss.beamLock =
      boss.pattern === "fixedBeam" ||
      boss.pattern === "garageFixedBeam" ||
      boss.pattern === "garageSweepBeam" ||
      boss.pattern === "garageXCrossBeam" ||
      boss.pattern === "garageCrossXSpin" ||
      boss.pattern === "garageXRotateBeam" ||
      boss.pattern === "garageStopGoXBeam" ||
      boss.pattern === "calderaFixedBeam" ||
      boss.pattern === "muneXCrossBeam" ||
      boss.pattern === "muneMegaCenterBeam" ||
      boss.pattern === "checkmateSweep" ||
      boss.pattern === "imperialTwinBeam" ||
      boss.pattern === "muneStopGoXBeam" ||
      boss.pattern === "calderaSweepBeam" ||
      boss.pattern === "calderaJudgment" ||
      boss.pattern === "absoluteBuster" ||
      boss.pattern === "evizaZion" ||
      boss.pattern === "worldRecreation" ||
      boss.pattern === "cyberFantasiaField" ||
      boss.pattern === "godEcho" ||
      boss.pattern === "eclipsePhase3Event" ||
      boss.pattern === "eclipseXCross" ||
      boss.pattern === "eclipseCrossXSpin" ||
      boss.pattern === "eclipseDualSweep" ||
      boss.pattern === "eclipseMegaCenterBeam";
  }

  function finishBossPattern(boss, restSec = null) {
    boss.pattern = null;
    boss.beamLock = false;
    boss.centerLock = false;
    boss.invulnAction = false;
    let cd;
    if (restSec !== null) {
      cd = restSec;
    } else if ((boss.id === "muneKing" || boss.id === "eclipseKing") && boss.phase === 3) {
      cd = boss.cfg.phase3Cooldown || boss.cfg.patternCooldown;
    } else {
      cd = boss.cfg.patternCooldown;
    }
    // ダゴラ・ムネアは攻撃頻度を1.3倍（クールダウンを1/1.3倍）へ強化！
    boss.cooldown = boss.isGodForm ? cd / 1.3 : cd;
  }

  function updateSeraphAttacks(boss, cx, cy, aimAngle) {
    switch (boss.pattern) {
      case "omniRing": {
        const waves = 3;
        const interval = boss.phase === 1 ? 0.54 : 0.42;
        const count = boss.phase === 1 ? 10 : boss.phase === 2 ? 12 : 14;
        const speed = boss.phase === 1 ? 62 : 70;
        if (boss.patternTimer >= boss.patternStep * interval) {
          const offset = boss.patternAngle + boss.patternStep * (Math.PI / count);
          const color = boss.patternStep % 2 === 0 ? PALETTE.cyan : PALETTE.yellow;
          const spinDir = boss.patternStep % 2 === 0 ? 1 : -1;
          spawnRotatingRing({
            cx,
            cy,
            count,
            baseAngle: offset,
            radialSpeed: speed,
            angVel: spinDir * 0.72,
            color,
            kind: "orb",
          });
          sound.shoot();
          boss.patternStep += 1;
          if (boss.patternStep >= waves) finishBossPattern(boss);
        }
        break;
      }
      case "aimedFan": {
        const interval = 0.46;
        if (boss.patternTimer >= boss.patternStep * interval) {
          const ways = boss.patternStep % 2 === 0 ? 4 : 3;
          const spread = 0.21;
          const speed = 90;
          const color = boss.patternStep % 2 === 0 ? PALETTE.yellow : PALETTE.orange;
          for (let i = 0; i < ways; i++) {
            const a = aimAngle + (i - (ways - 1) / 2) * spread;
            spawnBossBullet(cx, cy + 4, Math.cos(a) * speed, Math.sin(a) * speed, color, "needle");
          }
          sound.shoot();
          boss.patternStep += 1;
          if (boss.patternStep >= 3) finishBossPattern(boss);
        }
        break;
      }
      case "twinSpiral": {
        const interval = 0.15;
        const totalSteps = 15;
        if (boss.patternTimer >= boss.patternStep * interval) {
          const base = boss.patternAngle + boss.patternStep * 0.36;
          for (let arm = 0; arm < 2; arm++) {
            const a = base + arm * Math.PI;
            spawnBossBullet(cx, cy, Math.cos(a) * 68, Math.sin(a) * 68, arm === 0 ? PALETTE.cyan : PALETTE.magenta, "orb");
          }
          boss.patternStep += 1;
          if (boss.patternStep >= totalSteps) finishBossPattern(boss);
        }
        break;
      }
      case "crossSpiral": {
        const interval = 0.17;
        const totalSteps = 15;
        if (boss.patternTimer >= boss.patternStep * interval) {
          const cw = boss.patternAngle + boss.patternStep * 0.31;
          const ccw = -boss.patternAngle - boss.patternStep * 0.31;
          for (let arm = 0; arm < 2; arm++) {
            const a1 = cw + arm * Math.PI;
            const a2 = ccw + arm * Math.PI;
            spawnBossBullet(cx, cy, Math.cos(a1) * 70, Math.sin(a1) * 70, PALETTE.magenta, "orb");
            spawnBossBullet(cx, cy, Math.cos(a2) * 62, Math.sin(a2) * 62, PALETTE.cyan, "orb");
          }
          boss.patternStep += 1;
          if (boss.patternStep >= totalSteps) finishBossPattern(boss);
        }
        break;
      }
      case "pianoRain": {
        const interval = 0.18;
        const totalSteps = 12;
        if (boss.patternTimer >= boss.patternStep * interval) {
          const t = boss.patternStep / (totalSteps - 1);
          const sweepX = 16 + (SCREEN_W - 32) * (boss.patternStep % 2 === 0 ? t : 1 - t);
          const speed = 78 + (boss.patternStep % 3) * 8;
          spawnBossBullet(sweepX, HUD_TOP_H + 6, (Math.random() - 0.5) * 14, speed, PALETTE.white, "star");
          spawnBossBullet(SCREEN_W - sweepX, HUD_TOP_H + 6, (Math.random() - 0.5) * 14, speed * 0.92, PALETTE.cyan, "star");
          if (boss.patternStep % 3 === 0) {
            for (let k = -1; k <= 1; k++) {
              const a = Math.PI / 2 + k * 0.36;
              spawnBossBullet(cx, cy + 5, Math.cos(a) * 74, Math.sin(a) * 74, PALETTE.yellow, "orb");
            }
          }
          boss.patternStep += 1;
          if (boss.patternStep >= totalSteps) finishBossPattern(boss);
        }
        break;
      }
      case "omniAimedCombo": {
        const interval = 0.52;
        if (boss.patternTimer >= boss.patternStep * interval) {
          const ringCount = boss.phase === 3 ? 14 : 10;
          const ringAngle = boss.patternAngle + boss.patternStep * 0.25;
          const spinDir = boss.patternStep % 2 === 0 ? 1 : -1;
          spawnRotatingRing({
            cx,
            cy,
            count: ringCount,
            baseAngle: ringAngle,
            radialSpeed: 62,
            angVel: spinDir * 0.65,
            color: PALETTE.orange,
            kind: "orb",
          });
          for (let k = -1; k <= 1; k++) {
            const a = aimAngle + k * 0.18;
            spawnBossBullet(cx, cy + 4, Math.cos(a) * 96, Math.sin(a) * 96, PALETTE.red, "needle");
          }
          sound.shoot();
          boss.patternStep += 1;
          if (boss.patternStep >= 3) finishBossPattern(boss);
        }
        break;
      }
      case "petalBloom": {
        const interval = 0.68;
        if (boss.patternTimer >= boss.patternStep * interval) {
          const count = 16;
          const petals = 4;
          const rot = boss.patternAngle + boss.patternStep * 0.31;
          const col = boss.patternStep % 2 === 0 ? PALETTE.red : PALETTE.yellow;
          const spinDir = boss.patternStep % 2 === 0 ? 1 : -1;
          spawnRotatingRing({
            cx,
            cy,
            count,
            baseAngle: rot,
            radialSpeed: 60,
            angVel: spinDir * 0.78,
            color: col,
            kind: "orb",
            petals,
            petalAmp: 18,
          });
          addShockwave(cx, cy, col, 48, 0.35);
          sound.shoot();
          boss.patternStep += 1;
          if (boss.patternStep >= 3) finishBossPattern(boss);
        }
        break;
      }
      // ステージ1ボスは薙ぎ払いなし：動かない前方直線極太ビーム
      case "fixedBeam": {
        if (boss.patternStep === 0) {
          sound.laserCharge();
          spawnSweepBeam({
            centerX: cx,
            startY: boss.y + boss.h - 2,
            width: 28,
            color: PALETTE.red,
            sweepDir: 0,
            sweepSpeed: 0,
            telegraphDur: 0.82,
            activeDur: 0.95,
            followBoss: false,
          });
          boss.patternStep = 1;
        } else if (boss.patternTimer >= 2.05) {
          finishBossPattern(boss);
        }
        break;
      }
      case "quadSpiral": {
        const interval = 0.16;
        if (boss.patternTimer >= boss.patternStep * interval) {
          const base = boss.patternAngle + boss.patternStep * 0.26;
          const colors = [PALETTE.red, PALETTE.yellow, PALETTE.magenta, PALETTE.cyan];
          for (let arm = 0; arm < 4; arm++) {
            const a = base + (arm * Math.PI) / 2;
            spawnBossBullet(cx, cy, Math.cos(a) * 68, Math.sin(a) * 68, colors[arm], "orb");
          }
          boss.patternStep += 1;
          if (boss.patternStep >= 17) finishBossPattern(boss);
        }
        break;
      }
      // 新規弾幕①：二重逆回転リング弾幕（シアンとマゼンタが逆回転で交差展開！）
      case "seraphOrbitVortex": {
        const interval = 0.66;
        const waves = 3;
        if (boss.patternTimer >= boss.patternStep * interval) {
          const count = boss.phase === 3 ? 12 : 10;
          const base = boss.patternAngle + boss.patternStep * 0.3;
          spawnRotatingRing({
            cx,
            cy,
            count,
            baseAngle: base,
            radialSpeed: 58,
            angVel: 0.85,
            color: PALETTE.cyan,
            kind: "orb",
          });
          spawnRotatingRing({
            cx,
            cy,
            count,
            baseAngle: base + Math.PI / count,
            radialSpeed: 50,
            angVel: -0.85,
            color: PALETTE.magenta,
            kind: "star",
          });
          addShockwave(cx, cy, PALETTE.cyan, 44, 0.32);
          sound.shoot();
          boss.patternStep += 1;
          if (boss.patternStep >= waves) finishBossPattern(boss);
        }
        break;
      }
      // 新規弾幕②：交差流星カーブ弾幕（左右上空から弧を描いて交差＋狙い針弾）
      case "seraphStarCross": {
        const interval = 0.28;
        const waves = 6;
        if (boss.patternTimer >= boss.patternStep * interval) {
          const leftX = 24 + (boss.patternStep % 3) * 28;
          const rightX = SCREEN_W - leftX;
          spawnBossBullet(leftX, HUD_TOP_H + 10, 34, 72, PALETTE.yellow, "star", { turnRate: -0.35 });
          spawnBossBullet(rightX, HUD_TOP_H + 10, -34, 72, PALETTE.cyan, "star", { turnRate: 0.35 });
          if (boss.patternStep % 2 === 1) {
            for (let k = -1; k <= 1; k++) {
              const a = aimAngle + k * 0.22;
              spawnBossBullet(cx, cy + 4, Math.cos(a) * 92, Math.sin(a) * 92, PALETTE.orange, "needle");
            }
          }
          sound.shoot();
          boss.patternStep += 1;
          if (boss.patternStep >= waves) finishBossPattern(boss);
        }
        break;
      }
      default:
        finishBossPattern(boss);
        break;
    }
  }

  function updateGarageBangAttacks(boss, cx, cy, aimAngle) {
    const chinY = boss.y + boss.h - 2;
    const chargeScale = boss.ultimateCharging ? 0.72 : 1.0;

    switch (boss.pattern) {
      case "bassDropShock": {
        const interval = 0.42;
        const waves = 4;
        if (boss.patternTimer >= boss.patternStep * interval) {
          const count = Math.max(8, Math.round((boss.phase === 1 ? 12 : 14) * chargeScale));
          const rot = boss.patternAngle + boss.patternStep * 0.26;
          const col = boss.patternStep % 2 === 0 ? PALETTE.yellow : PALETTE.cyan;
          const spinDir = boss.patternStep % 2 === 0 ? 1 : -1;
          spawnRotatingRing({
            cx,
            cy: chinY - 12,
            count,
            baseAngle: rot,
            radialSpeed: 64,
            angVel: spinDir * 0.76,
            color: col,
            kind: "orb",
          });
          if (boss.patternStep === 3) {
            addShockwave(cx, cy, PALETTE.yellow, 62, 0.35);
          }
          sound.shoot();
          boss.patternStep += 1;
          if (boss.patternStep >= waves) finishBossPattern(boss);
        }
        break;
      }

      case "garageBangBurst": {
        const interval = 0.4;
        const waves = 3;
        if (boss.patternTimer >= boss.patternStep * interval) {
          const ways = boss.patternStep % 2 === 0 ? 5 : 4;
          const spread = 0.19;
          const speed = boss.phase === 3 ? 102 : 94;
          const col = boss.patternStep % 2 === 0 ? PALETTE.green : PALETTE.yellow;
          for (let i = 0; i < ways; i++) {
            const a = aimAngle + (i - (ways - 1) / 2) * spread;
            spawnBossBullet(cx, chinY, Math.cos(a) * speed, Math.sin(a) * speed, col, "needle");
          }
          sound.shoot();
          boss.patternStep += 1;
          if (boss.patternStep >= waves) finishBossPattern(boss);
        }
        break;
      }

      // 動かない前方直線極太ビーム（固定照射）
      case "garageFixedBeam": {
        if (boss.patternStep === 0) {
          boss.sunglassFlash = 0.85;
          sound.laserCharge();
          spawnSweepBeam({
            centerX: cx,
            startY: boss.y + 22,
            width: boss.w, // 顔幅いっぱい 52px の動かない前方直線ビーム
            color: boss.phase === 3 ? PALETTE.red : PALETTE.magenta,
            sweepDir: 0,
            sweepSpeed: 0,
            telegraphDur: 0.85,
            activeDur: 1.05,
            followBoss: false,
          });
          boss.patternStep = 1;
        } else if (boss.patternTimer >= 2.15) {
          finishBossPattern(boss);
        }
        break;
      }

      // 前方直線薙ぎ払い極太ビーム（顔幅いっぱいの両端＋中すべてがビーム！）
      case "garageSweepBeam": {
        if (boss.patternStep === 0) {
          boss.sunglassFlash = 0.85;
          sound.laserCharge();
          const dir = cx < SCREEN_W / 2 ? 1 : -1;
          spawnSweepBeam({
            centerX: cx,
            startY: boss.y + 22,
            width: boss.w, // 顔の両端すべてを含む極太 52px ソリッドビーム！
            color: boss.phase === 3 ? PALETTE.red : PALETTE.cyan,
            sweepDir: dir,
            sweepSpeed: boss.phase === 3 ? 78 : 66,
            telegraphDur: 0.88,
            activeDur: 1.15,
            followBoss: true,
          });
          boss.patternStep = 1;
        } else if (boss.patternTimer >= 2.3) {
          finishBossPattern(boss);
        }
        break;
      }

      // AmeyのX字交差薙ぎ払いビーム（X字を形成してから交差しながらボスの前方を薙ぎ払う！）
      case "garageXCrossBeam": {
        if (boss.patternStep === 0) {
          boss.sunglassFlash = 0.9;
          sound.laserCharge();
          const sy = boss.y + 26;
          const offsetX = 46;
          // 左ビーム：右下へX字を形成してから下方向へ交差しながら前方を薙ぎ払う！
          spawnRotBeam({
            ox: cx - offsetX,
            oy: sy,
            followBoss: false,
            angles: [Math.PI * 0.5 - 0.78],
            baseRot: 0,
            rotSpeed: 0.56,
            rotDir: 1,
            stopGo: false,
            width: 15,
            length: 300,
            color: boss.phase === 3 ? PALETTE.red : PALETTE.cyan,
            telegraphDur: 1.08, // チャージ時間を従来の1.2倍 (0.9 * 1.2)
            activeDur: 1.45,
            fadeDur: 0.24,
          });
          // 右ビーム：左下へX字を形成してから下方向へ交差しながら前方を薙ぎ払う！
          spawnRotBeam({
            ox: cx + offsetX,
            oy: sy,
            followBoss: false,
            angles: [Math.PI * 0.5 + 0.78],
            baseRot: 0,
            rotSpeed: 0.56,
            rotDir: -1,
            stopGo: false,
            width: 15,
            length: 300,
            color: boss.phase === 3 ? PALETTE.red : PALETTE.cyan,
            telegraphDur: 1.08,
            activeDur: 1.45,
            fadeDur: 0.24,
          });
          boss.patternStep = 1;
        } else if (boss.patternStep === 1 && boss.patternTimer >= 1.73) {
          addShockwave(cx, 206, boss.phase === 3 ? PALETTE.red : PALETTE.cyan, 46, 0.34);
          boss.patternStep = 2;
        } else if (boss.patternTimer >= 2.83) {
          finishBossPattern(boss);
        }
        break;
      }

      // Ameyの交差X-spin（左右2基のX字回転ビームが逆回転しながら交差し、1秒消灯停止→再回転！）
      case "garageCrossXSpin": {
        if (boss.patternStep === 0) {
          boss.sunglassFlash = 0.95;
          sound.laserCharge();
          const sy = cy + 6;
          const offsetX = 52;
          // 左X-spin（時計回り・1秒消灯停止つき）
          spawnRotBeam({
            ox: Math.max(24, cx - offsetX),
            oy: sy,
            followBoss: false,
            angles: [Math.PI * 0.25, Math.PI * 0.75, Math.PI * 1.25, Math.PI * 1.75],
            baseRot: 0,
            rotSpeed: 0.64,
            rotDir: 1,
            stopGo: true,
            moveDur: 0.85,
            pauseDur: 1.0,
            reverseOnResume: false,
            width: 12,
            length: 320,
            color: boss.phase === 3 ? PALETTE.red : PALETTE.cyan,
            telegraphDur: 1.5, // X-spin チャージ時間 1.5秒
            activeDur: 4.55,
            fadeDur: 0.24,
          });
          // 右X-spin（反時計回り・中央で交差しながら1秒消灯停止つき）
          spawnRotBeam({
            ox: Math.min(SCREEN_W - 24, cx + offsetX),
            oy: sy,
            followBoss: false,
            angles: [Math.PI * 0.25, Math.PI * 0.75, Math.PI * 1.25, Math.PI * 1.75],
            baseRot: 0,
            rotSpeed: 0.64,
            rotDir: -1,
            stopGo: true,
            moveDur: 0.85,
            pauseDur: 1.0,
            reverseOnResume: false,
            width: 12,
            length: 320,
            color: boss.phase === 3 ? PALETTE.yellow : PALETTE.magenta,
            telegraphDur: 1.5, // X-spin チャージ時間 1.5秒
            activeDur: 4.55,
            fadeDur: 0.24,
          });
          boss.patternStep = 1;
        } else if (boss.patternTimer >= 6.35) {
          finishBossPattern(boss);
        }
        break;
      }

      // 飛んでくるX字形ビーム（クロスレーザー斬撃が連続飛来！）
      case "garageFlyingX": {
        const interval = 0.62;
        const waves = boss.phase >= 2 ? 3 : 2;
        if (boss.patternTimer >= boss.patternStep * interval) {
          boss.sunglassFlash = 0.5;
          sound.laserCharge();
          const px = state.player.x + PLAYER_CONFIG.width / 2;
          const spawnX =
            boss.patternStep === 0
              ? cx
              : boss.patternStep === 1
                ? Math.max(44, Math.min(SCREEN_W - 44, px))
                : SCREEN_W - Math.max(44, Math.min(SCREEN_W - 44, px));
          const driftX = (px - spawnX) * 0.22;
          spawnRotBeam({
            ox: spawnX,
            oy: Math.min(110, boss.y + boss.h - 10),
            vx: driftX,
            vy: boss.phase >= 2 ? 98 : 88,
            flying: true,
            followBoss: false,
            angles: [Math.PI * 0.25, Math.PI * 0.75, Math.PI * 1.25, Math.PI * 1.75],
            baseRot: 0,
            rotSpeed: boss.phase >= 2 ? 1.55 : 0.7,
            rotDir: boss.patternStep % 2 === 0 ? 1 : -1,
            width: 9,
            length: 28,
            color: boss.patternStep % 2 === 0 ? PALETTE.cyan : PALETTE.yellow,
            telegraphDur: 0.36,
            activeDur: 3.0,
            fadeDur: 0.16,
          });
          boss.patternStep += 1;
          if (boss.patternStep >= waves) finishBossPattern(boss);
        }
        break;
      }

      // X字回転ビーム（回転→1秒停止＆ビーム消灯→再回転！）
      case "garageXRotateBeam": {
        if (boss.patternStep === 0) {
          boss.sunglassFlash = 0.9;
          sound.laserCharge();
          const dir = cx < SCREEN_W / 2 ? 1 : -1;
          spawnRotBeam({
            ox: cx,
            oy: cy + 4,
            followBoss: true,
            angles: [Math.PI * 0.25, Math.PI * 0.75, Math.PI * 1.25, Math.PI * 1.75],
            baseRot: 0,
            rotSpeed: 0.62,
            rotDir: dir,
            stopGo: true,
            moveDur: 0.85,
            pauseDur: 1.0, // 止まっている1秒間はビームを消す
            reverseOnResume: false,
            width: 14,
            length: 340,
            color: PALETTE.cyan,
            telegraphDur: 1.5, // X-spin チャージ時間 1.5秒
            activeDur: 4.55,
            fadeDur: 0.24,
          });
          boss.patternStep = 1;
        } else if (boss.patternTimer >= 6.35) {
          finishBossPattern(boss);
        }
        break;
      }

      // 間欠X字回転ビーム（回転→1秒停止＆ビーム消灯→再回転！）
      case "garageStopGoXBeam": {
        if (boss.patternStep === 0) {
          boss.sunglassFlash = 0.95;
          sound.laserCharge();
          const dir = cx < SCREEN_W / 2 ? 1 : -1;
          spawnRotBeam({
            ox: cx,
            oy: cy + 4,
            followBoss: true,
            angles: [Math.PI * 0.25, Math.PI * 0.75, Math.PI * 1.25, Math.PI * 1.75],
            baseRot: 0.12,
            rotSpeed: 0.72,
            rotDir: dir,
            stopGo: true,
            moveDur: 0.85,
            pauseDur: 1.0, // 止まっている1秒間はビームを消す
            reverseOnResume: false,
            width: 14,
            length: 340,
            color: PALETTE.red,
            telegraphDur: 1.5, // X-spin チャージ時間 1.5秒
            activeDur: 4.55,
            fadeDur: 0.24,
          });
          boss.patternStep = 1;
        } else if (boss.patternTimer >= 6.35) {
          finishBossPattern(boss);
        }
        break;
      }

      case "glitchSpiral": {
        const interval = 0.16;
        const totalSteps = boss.ultimateCharging ? 12 : 16;
        if (boss.patternTimer >= boss.patternStep * interval) {
          const half = Math.floor(totalSteps / 2);
          const dir = boss.patternStep < half ? 1 : -1;
          const stepOffset = boss.patternStep < half ? boss.patternStep : (2 * half - boss.patternStep);
          const base = boss.patternAngle + stepOffset * 0.34 * dir;
          const arms = boss.phase === 3 && !boss.ultimateCharging ? 3 : 2;
          for (let arm = 0; arm < arms; arm++) {
            const a = base + (arm / arms) * Math.PI * 2;
            const col = dir > 0 ? PALETTE.magenta : PALETTE.cyan;
            spawnBossBullet(cx, cy + 6, Math.cos(a) * 70, Math.sin(a) * 70, col, "orb");
          }
          boss.patternStep += 1;
          if (boss.patternStep >= totalSteps) finishBossPattern(boss);
        }
        break;
      }

      case "chordCurtain": {
        const interval = 0.48;
        const waves = 3;
        if (boss.patternTimer >= boss.patternStep * interval) {
          const cols = boss.ultimateCharging ? 6 : 8;
          const gapIdx = (boss.patternStep * 2 + Math.floor(boss.patternAngle * 3)) % cols;
          const stepX = (SCREEN_W - 24) / (cols - 1);
          for (let i = 0; i < cols; i++) {
            if (i === gapIdx) continue;
            const bx = 12 + i * stepX;
            const col = boss.patternStep % 2 === 0 ? PALETTE.cyan : PALETTE.yellow;
            spawnBossBullet(bx, HUD_TOP_H + 14, 0, 74 + (i % 2) * 10, col, "star");
          }
          sound.shoot();
          boss.patternStep += 1;
          if (boss.patternStep >= waves) finishBossPattern(boss);
        }
        break;
      }

      case "overdriveNova": {
        const interval = 0.62;
        const waves = 3;
        if (boss.patternTimer >= boss.patternStep * interval) {
          const count = Math.max(10, Math.round(16 * chargeScale));
          const rot = boss.patternAngle + boss.patternStep * 0.28;
          const col = boss.patternStep % 2 === 0 ? PALETTE.red : PALETTE.yellow;
          const spinDir = boss.patternStep % 2 === 0 ? 1 : -1;
          spawnRotatingRing({
            cx,
            cy: cy + 8,
            count,
            baseAngle: rot,
            radialSpeed: 58,
            angVel: spinDir * 0.88,
            color: col,
            kind: "orb",
            petals: 4,
            petalAmp: 16,
          });
          for (let k = -1; k <= 1; k++) {
            const a = aimAngle + k * 0.2;
            spawnBossBullet(cx, chinY, Math.cos(a) * 96, Math.sin(a) * 96, PALETTE.white, "needle");
          }
          addShockwave(cx, cy + 8, col, 56, 0.36);
          sound.shoot();
          boss.patternStep += 1;
          if (boss.patternStep >= waves) finishBossPattern(boss);
        }
        break;
      }

      // 新規弾幕①：雨渦・回転円形弾幕（二重逆回転の雨リング＋狙い撃ち針弾）
      case "garageRainVortex": {
        const interval = 0.58;
        const waves = 3;
        if (boss.patternTimer >= boss.patternStep * interval) {
          const count = boss.phase === 3 ? 14 : 12;
          const base = boss.patternAngle + boss.patternStep * 0.24;
          spawnRotatingRing({
            cx,
            cy: cy + 10,
            count,
            baseAngle: base,
            radialSpeed: 64,
            angVel: 0.9,
            color: PALETTE.cyan,
            kind: "water",
          });
          spawnRotatingRing({
            cx,
            cy: cy + 10,
            count: Math.max(8, count - 2),
            baseAngle: base + 0.15,
            radialSpeed: 52,
            angVel: -0.9,
            color: PALETTE.yellow,
            kind: "star",
          });
          addShockwave(cx, cy + 10, PALETTE.cyan, 58, 0.34);
          sound.shoot();
          boss.patternStep += 1;
          if (boss.patternStep >= waves) finishBossPattern(boss);
        }
        break;
      }

      // 新規弾幕②：ビート波状カーテン（左右交互に弧を描いて流れ込むカーブ雨弾）
      case "garageRhythmWall": {
        const interval = 0.34;
        const waves = 6;
        if (boss.patternTimer >= boss.patternStep * interval) {
          const fromLeft = boss.patternStep % 2 === 0;
          const startX = fromLeft ? 18 : SCREEN_W - 18;
          const dir = fromLeft ? 1 : -1;
          for (let i = 0; i < 4; i++) {
            const bx = startX + dir * i * 28;
            spawnBossBullet(bx, HUD_TOP_H + 14, dir * 24, 72 + i * 4, fromLeft ? PALETTE.cyan : PALETTE.magenta, "star", {
              turnRate: -dir * 0.38,
            });
          }
          if (boss.patternStep % 2 === 1) {
            spawnBossBullet(cx, chinY, Math.cos(aimAngle) * 102, Math.sin(aimAngle) * 102, PALETTE.yellow, "needle");
          }
          sound.shoot();
          boss.patternStep += 1;
          if (boss.patternStep >= waves) finishBossPattern(boss);
        }
        break;
      }

      default:
        finishBossPattern(boss);
        break;
    }
  }

  // ステージ3 ラスボス「轟王・胸肉」攻撃パターン（チェックメイト / むえマジック / 轟王の行進）
  function updateMuneKingAttacks(boss, cx, cy, aimAngle) {
    const gunY = boss.y + boss.h - 8;
    const leftGunX = boss.x + 10;
    const rightGunX = boss.x + boss.w - 10;

    switch (boss.pattern) {
      // Phase 1: チェックメイト・グリッド（盤上の縦横交差弾幕）
      case "checkmateGrid": {
        const interval = 0.5;
        const waves = 4;
        if (boss.patternTimer >= boss.patternStep * interval) {
          const cols = 9;
          const stepX = (SCREEN_W - 24) / (cols - 1);
          const gapA = (boss.patternStep * 2 + 1) % cols;
          const gapB = (gapA + 4) % cols;
          for (let i = 0; i < cols; i++) {
            if (i === gapA || i === gapB) continue;
            const bx = 12 + i * stepX;
            const isLight = (i + boss.patternStep) % 2 === 0;
            spawnBossBullet(bx, HUD_TOP_H + 14, 0, isLight ? 86 : 74, isLight ? PALETTE.white : PALETTE.yellow, "chess");
          }
          // 両肩からクイーンの斜め刺突
          for (const side of [-1, 1]) {
            const sx = side < 0 ? leftGunX : rightGunX;
            const a = aimAngle + side * 0.22;
            spawnBossBullet(sx, gunY, Math.cos(a) * 102, Math.sin(a) * 102, PALETTE.red, "needle");
          }
          sound.shoot();
          boss.patternStep += 1;
          if (boss.patternStep >= waves) finishBossPattern(boss);
        }
        break;
      }

      // Phase 1: 軍拡競争・要塞斉射（むえコーポレーション砲火）
      case "armsRaceSalvo": {
        const interval = 0.42;
        const waves = 4;
        if (boss.patternTimer >= boss.patternStep * interval) {
          const ways = 5;
          const spread = 0.2;
          const speed = 96;
          const sx = boss.patternStep % 2 === 0 ? leftGunX : rightGunX;
          const baseAng = Math.atan2(
            state.player.y + PLAYER_CONFIG.height / 2 - gunY,
            state.player.x + PLAYER_CONFIG.width / 2 - sx
          );
          const col = boss.patternStep % 2 === 0 ? PALETTE.orange : PALETTE.yellow;
          for (let i = 0; i < ways; i++) {
            const a = baseAng + (i - (ways - 1) / 2) * spread;
            spawnBossBullet(sx, gunY, Math.cos(a) * speed, Math.sin(a) * speed, col, "needle");
          }
          // 中央からリングのアクセント
          if (boss.patternStep % 2 === 1) {
            for (let k = 0; k < 10; k++) {
              const a = boss.patternAngle + (k / 10) * Math.PI * 2;
              spawnBossBullet(cx, cy + 4, Math.cos(a) * 68, Math.sin(a) * 68, PALETTE.white, "orb");
            }
          }
          sound.shoot();
          boss.patternStep += 1;
          if (boss.patternStep >= waves) finishBossPattern(boss);
        }
        break;
      }

      // Phase 1: カルデラ拠点固定砲（前方固定極太ビーム＋両翼星弾）
      case "calderaFixedBeam": {
        if (boss.patternStep === 0) {
          sound.laserCharge();
          spawnSweepBeam({
            centerX: cx,
            startY: boss.y + boss.h - 10,
            width: 50,
            color: PALETTE.orange,
            sweepDir: 0,
            sweepSpeed: 0,
            telegraphDur: 0.85,
            activeDur: 1.05,
            followBoss: false,
          });
          boss.patternStep = 1;
        } else if (boss.patternStep === 1 && boss.patternTimer >= 0.9) {
          for (let k = -1; k <= 1; k++) {
            const aL = Math.PI / 2 + 0.35 + k * 0.22;
            const aR = Math.PI / 2 - 0.35 + k * 0.22;
            spawnBossBullet(leftGunX, gunY, Math.cos(aL) * 76, Math.sin(aL) * 76, PALETTE.yellow, "star");
            spawnBossBullet(rightGunX, gunY, Math.cos(aR) * 76, Math.sin(aR) * 76, PALETTE.yellow, "star");
          }
          boss.patternStep = 2;
        } else if (boss.patternTimer >= 2.2) {
          finishBossPattern(boss);
        }
        break;
      }

      // Phase 1 & 2: TNTウィザー破壊儀式（落下後に起爆してリング弾炸裂・弾量を6割程度に調整）
      case "witherTntDrop": {
        const interval = 0.68;
        const waves = boss.phase >= 2 ? 3 : 2;
        if (boss.patternTimer >= boss.patternStep * interval) {
          const count = 2;
          const burstCount = boss.phase >= 2 ? 8 : 5;
          for (let i = 0; i < count; i++) {
            const tx = 64 + (SCREEN_W - 128) * i + (Math.random() - 0.5) * 20;
            const tntVx = Math.max(-56, Math.min(56, (tx - cx) * 0.63));
            spawnBossBullet(cx, gunY, tntVx, 60, PALETTE.red, "tnt", {
              fuseDur: 0.98 + i * 0.16,
              burstCount,
              burstSpeed: 58, // 最高速度を従来の約7割に統一
              burstRot: boss.patternAngle + i * 0.45,
            });
          }
          sound.shoot();
          boss.patternStep += 1;
          if (boss.patternStep >= waves) finishBossPattern(boss, 2.35);
        }
        break;
      }

      // Phase 2: むえマジック（ネザーを石と水へ書き換える改変弾幕！）
      case "muneMagicWarp": {
        const interval = 0.56;
        const waves = 4;
        if (boss.patternTimer >= boss.patternStep * interval) {
          if (boss.patternStep === 0) {
            showSkillBanner("むえマジック", PALETTE.cyan, 1.4);
          }
          if (boss.patternStep % 2 === 0) {
            // 石ブロックの重厚な壁（2レーン安全隙間あり）
            const cols = 9;
            const stepX = (SCREEN_W - 24) / (cols - 1);
            const gap = 1 + ((boss.patternStep * 2 + Math.floor(boss.patternAngle * 4)) % (cols - 2));
            for (let i = 0; i < cols; i++) {
              if (i === gap || i === gap + 1) continue;
              spawnBossBullet(12 + i * stepX, HUD_TOP_H + 14, 0, 74, PALETTE.gray, "stone");
            }
          } else {
            // うねる水のカーテン（サイン波で揺らぐシアン水弾）
            const count = 8;
            const stepX = (SCREEN_W - 36) / (count - 1);
            for (let i = 0; i < count; i++) {
              spawnBossBullet(18 + i * stepX, HUD_TOP_H + 14, 0, 72, PALETTE.cyan, "water", {
                waveAmp: 46,
                waveFreq: 4.8,
                wavePhase: i * 0.75 + boss.patternStep,
              });
            }
          }
          addShockwave(cx, cy, boss.patternStep % 2 === 0 ? PALETTE.gray : PALETTE.cyan, 58, 0.34);
          sound.shoot();
          boss.patternStep += 1;
          if (boss.patternStep >= waves) finishBossPattern(boss);
        }
        break;
      }

      // Phase 2: カルデラ直接破壊・薙ぎ払い砲
      case "checkmateSweep": {
        if (boss.patternStep === 0) {
          sound.laserCharge();
          const dir = cx < SCREEN_W / 2 ? 1 : -1;
          spawnSweepBeam({
            centerX: cx,
            startY: boss.y + boss.h - 10,
            width: 56,
            color: PALETTE.magenta,
            sweepDir: dir,
            sweepSpeed: 74,
            telegraphDur: 0.85,
            activeDur: 1.15,
            followBoss: true,
          });
          boss.patternStep = 1;
        } else if (boss.patternTimer >= 2.28) {
          finishBossPattern(boss);
        }
        break;
      }

      // Phase 2: 独想曲・反転4連螺旋（Checkmate-to-You の旋律に呼応）
      case "checkmateSpiral": {
        const interval = 0.14;
        const totalSteps = 18;
        if (boss.patternTimer >= boss.patternStep * interval) {
          const half = Math.floor(totalSteps / 2);
          const dir = boss.patternStep < half ? 1 : -1;
          const idx = boss.patternStep < half ? boss.patternStep : (2 * half - boss.patternStep);
          const base = boss.patternAngle + idx * 0.29 * dir;
          const colors = [PALETTE.white, PALETTE.cyan, PALETTE.yellow, PALETTE.magenta];
          for (let arm = 0; arm < 4; arm++) {
            const a = base + (arm * Math.PI) / 2;
            spawnBossBullet(cx, cy + 4, Math.cos(a) * 76, Math.sin(a) * 76, colors[arm], "orb");
          }
          if (boss.patternStep % 5 === 0) {
            spawnBossBullet(cx, gunY, Math.cos(aimAngle) * 106, Math.sin(aimAngle) * 106, PALETTE.red, "needle");
          }
          boss.patternStep += 1;
          if (boss.patternStep >= totalSteps) finishBossPattern(boss);
        }
        break;
      }

      // Phase 3 (轟王の行進): 凱旋回転フラワー斉射＋抑止の狙撃
      case "roaringMarchSalvo": {
        const interval = 0.56;
        const waves = 4;
        if (boss.patternTimer >= boss.patternStep * interval) {
          const count = 18;
          const petals = 5;
          const rot = boss.patternAngle + boss.patternStep * 0.25;
          const col = boss.patternStep % 2 === 0 ? PALETTE.yellow : PALETTE.red;
          const spinDir = boss.patternStep % 2 === 0 ? 1 : -1;
          spawnRotatingRing({
            cx,
            cy: cy + 2,
            count,
            baseAngle: rot,
            radialSpeed: 64,
            angVel: spinDir * 0.85,
            color: col,
            kind: "orb",
            petals,
            petalAmp: 18,
          });
          for (let k = -1; k <= 1; k++) {
            const a = aimAngle + k * 0.19;
            spawnBossBullet(cx, gunY, Math.cos(a) * 104, Math.sin(a) * 104, PALETTE.white, "needle");
          }
          addShockwave(cx, cy, PALETTE.yellow, 68, 0.36);
          sound.shoot();
          boss.patternStep += 1;
          if (boss.patternStep >= waves) finishBossPattern(boss);
        }
        break;
      }

      // 新規弾幕①：轟王・回転円環弾幕（黄金×真紅の多重逆回転リング＋チェス弾追撃）
      case "muneCrownVortex": {
        const interval = 0.56;
        const waves = 3;
        if (boss.patternTimer >= boss.patternStep * interval) {
          const count = boss.phase === 3 ? 16 : 14;
          const base = boss.patternAngle + boss.patternStep * 0.28;
          spawnRotatingRing({
            cx,
            cy: cy + 4,
            count,
            baseAngle: base,
            radialSpeed: 64,
            angVel: 0.92,
            color: PALETTE.yellow,
            kind: "chess",
          });
          spawnRotatingRing({
            cx,
            cy: cy + 4,
            count: count - 2,
            baseAngle: base + 0.14,
            radialSpeed: 52,
            angVel: -0.92,
            color: PALETTE.red,
            kind: "orb",
          });
          addShockwave(cx, cy + 4, PALETTE.yellow, 66, 0.36);
          sound.shoot();
          boss.patternStep += 1;
          if (boss.patternStep >= waves) finishBossPattern(boss);
        }
        break;
      }

      // 新規弾幕②：チェックメイト斜行ウェーブ（両翼から交差カーブするチェス弾＋中央波状水弾）
      case "muneChessCascade": {
        const interval = 0.34;
        const waves = 5;
        if (boss.patternTimer >= boss.patternStep * interval) {
          for (let k = 0; k < 3; k++) {
            const aL = 0.32 * Math.PI + k * 0.12;
            const aR = 0.68 * Math.PI - k * 0.12;
            spawnBossBullet(leftGunX, gunY, Math.cos(aL) * 82, Math.sin(aL) * 82, PALETTE.white, "chess", { turnRate: 0.32 });
            spawnBossBullet(rightGunX, gunY, Math.cos(aR) * 82, Math.sin(aR) * 82, PALETTE.yellow, "chess", { turnRate: -0.32 });
          }
          spawnBossBullet(cx, gunY, 0, 74, PALETTE.cyan, "water", {
            waveAmp: 42,
            waveFreq: 5.4,
            wavePhase: boss.patternStep * 1.4,
          });
          sound.shoot();
          boss.patternStep += 1;
          if (boss.patternStep >= waves) finishBossPattern(boss);
        }
        break;
      }

      // Phase 3 (轟王の行進): 帝国双翼ビーム（左右挟撃→中央超極太の2段構え）
      case "imperialTwinBeam": {
        if (boss.patternStep === 0) {
          sound.laserCharge();
          spawnSweepBeam({
            centerX: 50,
            startY: HUD_TOP_H + 18,
            width: 48,
            color: PALETTE.yellow,
            sweepDir: 0,
            sweepSpeed: 0,
            telegraphDur: 0.78,
            activeDur: 0.8,
            followBoss: false,
          });
          spawnSweepBeam({
            centerX: SCREEN_W - 50,
            startY: HUD_TOP_H + 18,
            width: 48,
            color: PALETTE.yellow,
            sweepDir: 0,
            sweepSpeed: 0,
            telegraphDur: 0.78,
            activeDur: 0.8,
            followBoss: false,
          });
          boss.patternStep = 1;
        } else if (boss.patternStep === 1 && boss.patternTimer >= 1.55) {
          sound.laserCharge();
          spawnSweepBeam({
            centerX: SCREEN_W / 2,
            startY: boss.y + boss.h - 10,
            width: 68,
            color: PALETTE.red,
            sweepDir: 0,
            sweepSpeed: 0,
            telegraphDur: 0.78,
            activeDur: 0.9,
            followBoss: false,
          });
          boss.patternStep = 2;
        } else if (boss.patternTimer >= 3.45) {
          finishBossPattern(boss);
        }
        break;
      }

      // Phase 3 (轟王の行進): むえマジック・終焉改変（石・水・TNT複合）
      case "muneMagicOverdrive": {
        const interval = 0.58;
        const waves = 3;
        if (boss.patternTimer >= boss.patternStep * interval) {
          if (boss.patternStep === 0) {
            showSkillBanner("むえマジック・極", PALETTE.orange, 1.4);
          }
          const cols = 8;
          const stepX = (SCREEN_W - 28) / (cols - 1);
          const gap = (boss.patternStep * 3 + 2) % cols;
          for (let i = 0; i < cols; i++) {
            if (i === gap || i === (gap + 1) % cols) continue;
            const bx = 14 + i * stepX;
            if (i % 2 === 0) {
              spawnBossBullet(bx, HUD_TOP_H + 14, 0, 78, PALETTE.gray, "stone");
            } else {
              spawnBossBullet(bx, HUD_TOP_H + 14, 0, 76, PALETTE.cyan, "water", {
                waveAmp: 38,
                waveFreq: 5.0,
                wavePhase: i + boss.patternStep,
              });
            }
          }
          // 中央TNTは弾量を抑えて偶数波のみ投下（最高速度を従来の約7割に統一）
          if (boss.patternStep % 2 === 0) {
            const overTntVx = Math.max(-52, Math.min(52, (state.player.x - cx) * 0.32));
            spawnBossBullet(cx, gunY, overTntVx, 60, PALETTE.red, "tnt", {
              fuseDur: 0.92,
              burstCount: 6,
              burstSpeed: 58,
              burstRot: boss.patternAngle + boss.patternStep * 0.5,
            });
          }
          sound.shoot();
          boss.patternStep += 1;
          if (boss.patternStep >= waves) finishBossPattern(boss);
        }
        break;
      }

      // Phase 3 (轟王の行進): 轟王薙ぎ払い砲
      case "calderaSweepBeam": {
        if (boss.patternStep === 0) {
          sound.laserCharge();
          const dir = cx < SCREEN_W / 2 ? 1 : -1;
          spawnSweepBeam({
            centerX: cx,
            startY: boss.y + boss.h - 10,
            width: 58,
            color: PALETTE.red,
            sweepDir: dir,
            sweepSpeed: 84,
            telegraphDur: 0.82,
            activeDur: 1.15,
            followBoss: true,
          });
          boss.patternStep = 1;
        } else if (boss.patternTimer >= 2.25) {
          finishBossPattern(boss);
        }
        break;
      }

      // Phase 1: シザーズ交差X字ビーム（X字を形成した2本がボスの前方へ向かって交差しながら閉じ、正面を薙ぎ払う！）
      case "muneXCrossBeam": {
        if (boss.patternStep === 0) {
          sound.laserCharge();
          const sy = boss.y + boss.h - 10;
          const offsetX = 46;
          spawnRotBeam({
            ox: cx - offsetX,
            oy: sy,
            followBoss: false,
            angles: [Math.PI * 0.5 - 0.78],
            baseRot: 0,
            rotSpeed: 0.56,
            rotDir: 1,
            stopGo: false,
            width: 16,
            length: 300,
            color: PALETTE.yellow,
            telegraphDur: 1.08, // チャージ時間を従来の1.2倍 (0.9 * 1.2)
            activeDur: 1.45,
            fadeDur: 0.24,
          });
          spawnRotBeam({
            ox: cx + offsetX,
            oy: sy,
            followBoss: false,
            angles: [Math.PI * 0.5 + 0.78],
            baseRot: 0,
            rotSpeed: 0.56,
            rotDir: -1,
            stopGo: false,
            width: 16,
            length: 300,
            color: PALETTE.yellow,
            telegraphDur: 1.08,
            activeDur: 1.45,
            fadeDur: 0.24,
          });
          boss.patternStep = 1;
        } else if (boss.patternStep === 1 && boss.patternTimer >= 1.73) {
          addShockwave(cx, 206, PALETTE.yellow, 48, 0.34);
          boss.patternStep = 2;
        } else if (boss.patternTimer >= 2.83) {
          finishBossPattern(boss);
        }
        break;
      }

      // 通常攻撃（頻度1/2）：画面中央から段階別チャージ(3秒/2秒/1秒) → 左右端の自機テクスチャ(11px)にちょうど重ならない超極太ビーム(幅232px)！
      case "muneMegaCenterBeam": {
        const chargeDur = boss.phase === 1 ? 3.0 : boss.phase === 2 ? 2.0 : 1.0;
        if (boss.patternStep === 0) {
          sound.laserCharge();
          spawnSweepBeam({
            centerX: SCREEN_W / 2,
            startY: 48 + boss.h - 10,
            width: 232, // x = 12 ～ 244 がテクスチャ全面！左右端の自機(0..11 / 245..256)とちょうど重ならない幅！
            color: PALETTE.red,
            sweepDir: 0,
            sweepSpeed: 0,
            telegraphDur: chargeDur, // 第1形態 3秒 / 第2形態 2秒 / 第3形態 1秒
            activeDur: 1.25,
            followBoss: false,
            isMegaCenter: true,
          });
          boss.patternStep = 1;
        } else if (boss.patternStep === 1 && boss.patternTimer >= chargeDur * 0.5) {
          sound.beamLockTick();
          boss.patternStep = 2;
        } else if (boss.patternStep === 2 && boss.patternTimer >= chargeDur) {
          state.screenFlash = 0.35;
          addShockwave(SCREEN_W / 2, 48 + boss.h - 10, PALETTE.yellow, 120, 0.45);
          boss.patternStep = 3;
        } else if (boss.patternTimer >= chargeDur + 1.55) {
          finishBossPattern(boss, 2.3);
        }
        break;
      }

      // Phase 2: 飛来X字形クロスビーム（左右＋中央から3連続の回転Xビーム投下！）
      case "muneFlyingX": {
        const interval = 0.55;
        const waves = 3;
        if (boss.patternTimer >= boss.patternStep * interval) {
          sound.laserCharge();
          const px = state.player.x + PLAYER_CONFIG.width / 2;
          const lanes = [56, 200, Math.max(46, Math.min(SCREEN_W - 46, px))];
          const sx = lanes[boss.patternStep % lanes.length];
          spawnRotBeam({
            ox: sx,
            oy: Math.min(102, boss.y + boss.h - 4),
            vx: (px - sx) * 0.16,
            vy: 96,
            flying: true,
            followBoss: false,
            angles: [Math.PI * 0.25, Math.PI * 0.75, Math.PI * 1.25, Math.PI * 1.75],
            baseRot: 0,
            rotSpeed: 1.8,
            rotDir: boss.patternStep % 2 === 0 ? 1 : -1,
            width: 10,
            length: 30,
            color: boss.patternStep === 2 ? PALETTE.magenta : PALETTE.cyan,
            telegraphDur: 0.34,
            activeDur: 3.0,
            fadeDur: 0.16,
          });
          boss.patternStep += 1;
          if (boss.patternStep >= waves) finishBossPattern(boss);
        }
        break;
      }

      // Phase 3 (轟王の行進): 間欠停止X字回転ビーム（回転→1秒停止＆ビーム消灯→同方向で再回転！）
      case "muneStopGoXBeam": {
        if (boss.patternStep === 0) {
          sound.laserCharge();
          const dir = cx < SCREEN_W / 2 ? 1 : -1;
          spawnRotBeam({
            ox: cx,
            oy: cy + 4,
            followBoss: true,
            angles: [Math.PI * 0.25, Math.PI * 0.75, Math.PI * 1.25, Math.PI * 1.75],
            baseRot: 0,
            rotSpeed: 0.74,
            rotDir: dir,
            stopGo: true,
            moveDur: 0.85,
            pauseDur: 1.0, // 止まっている1秒間はビームを消す
            reverseOnResume: false, // 止まっても回転の向きは入れ替えない
            width: 16,
            length: 340,
            color: PALETTE.yellow,
            telegraphDur: 1.5, // X-spin チャージ時間 1.5秒
            activeDur: 4.55,
            fadeDur: 0.24,
          });
          boss.patternStep = 1;
        } else if (boss.patternTimer >= 6.35) {
          finishBossPattern(boss);
        }
        break;
      }

      // 第2・第3形態 必殺技「ウィザー・ウェザー」（核破壊失敗時に炸裂する4段階の超極太掃射＋交差X稲妻＋5連格子＋黒嵐！）
      case "calderaJudgment": {
        if (boss.patternStep === 0) {
          showSkillBanner("ウィザー・ウェザー", PALETTE.red, 2.8);
          sound.ultimateBeam();
          state.screenFlash = 0.52;
          // 第1波：左右超極太ビーム(幅64)＋左右交差X字稲妻レーザー＋回転ウィザーリング
          spawnSweepBeam({ centerX: 32, startY: HUD_TOP_H + 16, width: 64, color: PALETTE.red, sweepDir: 0, sweepSpeed: 0, telegraphDur: 0.85, activeDur: 0.9, followBoss: false });
          spawnSweepBeam({ centerX: SCREEN_W - 32, startY: HUD_TOP_H + 16, width: 64, color: PALETTE.red, sweepDir: 0, sweepSpeed: 0, telegraphDur: 0.85, activeDur: 0.9, followBoss: false });
          spawnRotBeam({ ox: 44, oy: cy, followBoss: false, angles: [Math.PI * 0.34], width: 16, length: 320, color: PALETTE.yellow, telegraphDur: 0.9, activeDur: 0.85, fadeDur: 0.2 });
          spawnRotBeam({ ox: SCREEN_W - 44, oy: cy, followBoss: false, angles: [Math.PI * 0.66], width: 16, length: 320, color: PALETTE.yellow, telegraphDur: 0.9, activeDur: 0.85, fadeDur: 0.2 });
          spawnRotatingRing({ cx, cy: cy + 4, count: 16, baseAngle: boss.patternAngle, radialSpeed: 56, angVel: 0.85, color: PALETTE.yellow, kind: "star" });
          boss.patternStep = 1;
        } else if (boss.patternStep === 1 && boss.patternTimer >= 1.45) {
          sound.laserCharge();
          // 第2波：内側ツイン超極太ビーム(幅60)＋石嵐＆TNT2連投下
          spawnSweepBeam({ centerX: 82, startY: HUD_TOP_H + 16, width: 60, color: PALETTE.yellow, sweepDir: 0, sweepSpeed: 0, telegraphDur: 0.82, activeDur: 0.9, followBoss: false });
          spawnSweepBeam({ centerX: SCREEN_W - 82, startY: HUD_TOP_H + 16, width: 60, color: PALETTE.yellow, sweepDir: 0, sweepSpeed: 0, telegraphDur: 0.82, activeDur: 0.9, followBoss: false });
          for (let i = 0; i < 6; i++) {
            const bx = 22 + i * 42;
            spawnBossBullet(bx, HUD_TOP_H + 12, (Math.random() - 0.5) * 16, 78, i % 2 === 0 ? PALETTE.gray : PALETTE.orange, i % 2 === 0 ? "stone" : "star");
          }
          spawnBossBullet(cx - 24, gunY, -32, 58, PALETTE.red, "tnt", { fuseDur: 0.95, burstCount: 6, burstSpeed: 58, burstRot: boss.patternAngle });
          spawnBossBullet(cx + 24, gunY, 32, 58, PALETTE.red, "tnt", { fuseDur: 1.05, burstCount: 6, burstSpeed: 58, burstRot: boss.patternAngle + 0.4 });
          boss.patternStep = 2;
        } else if (boss.patternStep === 2 && boss.patternTimer >= 2.95) {
          sound.laserCharge();
          addShockwave(cx, cy, PALETTE.yellow, 165, 0.6);
          // 第3波：中央超極太ビーム(幅118)＋両肩からの斜め稲妻レーザー＋逆回転ウィザーリング
          spawnSweepBeam({ centerX: SCREEN_W / 2, startY: boss.y + boss.h - 10, width: 118, color: PALETTE.red, sweepDir: 0, sweepSpeed: 0, telegraphDur: 0.88, activeDur: 1.0, followBoss: false });
          spawnRotBeam({ ox: 14, oy: HUD_TOP_H + 22, followBoss: false, angles: [Math.PI * 0.42], width: 14, length: 300, color: PALETTE.orange, telegraphDur: 0.88, activeDur: 0.85, fadeDur: 0.2 });
          spawnRotBeam({ ox: SCREEN_W - 14, oy: HUD_TOP_H + 22, followBoss: false, angles: [Math.PI * 0.58], width: 14, length: 300, color: PALETTE.orange, telegraphDur: 0.88, activeDur: 0.85, fadeDur: 0.2 });
          spawnRotatingRing({ cx, cy: cy + 4, count: 16, baseAngle: boss.patternAngle + 0.25, radialSpeed: 58, angVel: -0.9, color: PALETTE.orange, kind: "orb" });
          boss.patternStep = 3;
        } else if (boss.patternStep === 3 && boss.patternTimer >= 4.5) {
          sound.laserCharge();
          state.screenFlash = 0.35;
          // 第4波（締め）：5本同時縦レーザー格子＋巨大X字稲妻レーザー！
          for (const bx of [20, 74, 128, 182, 236]) {
            spawnSweepBeam({ centerX: bx, startY: HUD_TOP_H + 16, width: 24, color: PALETTE.yellow, sweepDir: 0, sweepSpeed: 0, telegraphDur: 0.9, activeDur: 0.9, followBoss: false });
          }
          spawnRotBeam({
            ox: cx,
            oy: cy + 4,
            followBoss: false,
            angles: [Math.PI * 0.25, Math.PI * 0.75, Math.PI * 1.25, Math.PI * 1.75],
            baseRot: 0,
            rotSpeed: 0.35,
            rotDir: 1,
            width: 18,
            length: 340,
            color: PALETTE.red,
            telegraphDur: 0.9,
            activeDur: 1.0,
            fadeDur: 0.24,
          });
          boss.patternStep = 4;
        } else if (boss.patternTimer >= 6.8) {
          boss.witherWeatherCooldown = 32.0; // 再発動クールダウン
          finishBossPattern(boss, 2.2);
        }
        break;
      }

      default:
        finishBossPattern(boss);
        break;
    }
  }

  // ステージ4 真・ラスボス「覇雨王・ムネアメ / 神化ダゴラ・ムネア」攻撃パターン
  function updateEclipseKingAttacks(boss, cx, cy, aimAngle) {
    const gunY = boss.y + boss.h - 10;
    const bossSpeaker = boss.isGodForm
      ? "ダゴラ・ムネア"
      : boss.phase === 3
        ? "絶対王・ムネアメ"
        : "覇雨王・ムネアメ";

    switch (boss.pattern) {
      // 固有技①：絶対バスター（1.5秒チャージ後に、くりん追従ビーム連射＋円形に広がる6連弾幕！）
      case "absoluteBuster": {
        const chargeDur = 1.5;
        const shots = boss.phase === 1 ? 6 : boss.phase === 2 ? 8 : 10;
        const interval = 0.34;
        if (boss.patternStep === 0) {
          boss.sunglassFlash = chargeDur;
          sound.laserCharge();
          addShockwave(cx, cy + 4, PALETTE.cyan, 92, 0.72);
          showSkillBanner("絶対バスター", PALETTE.cyan, chargeDur);
          showDialogue(bossSpeaker, "絶対バスター！", PALETTE.cyan, false, true);
          boss.patternStep = 1;
        } else if (boss.patternStep === 1 && boss.patternTimer >= 0.75) {
          sound.beamLockTick();
          addShockwave(cx, cy + 4, PALETTE.magenta, 112, 0.68);
          boss.patternStep = 2;
        } else if (boss.patternStep >= 2) {
          const fired = boss.patternStep - 2;
          if (fired < shots && boss.patternTimer >= chargeDur + fired * interval) {
            sound.laserCharge();
            const colors = [PALETTE.red, PALETTE.magenta, PALETTE.cyan, PALETTE.yellow];
            const col = colors[fired % colors.length];
            // くりんの現在位置を狙い撃つ追従ビームを連射！
            const px = state.player.x + PLAYER_CONFIG.width / 2;
            const py = state.player.y + PLAYER_CONFIG.height / 2;
            const trackAngle = Math.atan2(py - (cy + 6), px - cx);
            spawnRotBeam({
              ox: cx,
              oy: cy + 6,
              followBoss: false,
              angles: [trackAngle],
              baseRot: 0,
              rotSpeed: 0,
              width: 13,
              length: 340,
              color: col,
              telegraphDur: 0.72,
              activeDur: 0.54,
              fadeDur: 0.18,
            });
            // 円形に広がる6連弾幕を同時展開！
            if (fired < 6) {
              const ringCount = 14;
              const ringSpeed = 56 + (fired % 3) * 8;
              const ringOffset = boss.patternAngle + fired * (Math.PI / ringCount);
              const ringCol = fired % 3 === 0 ? PALETTE.cyan : fired % 3 === 1 ? PALETTE.yellow : PALETTE.magenta;
              const ringKind = fired % 2 === 0 ? "orb" : "star";
              for (let i = 0; i < ringCount; i++) {
                const a = ringOffset + (i / ringCount) * Math.PI * 2;
                spawnBossBullet(cx, cy + 6, Math.cos(a) * ringSpeed, Math.sin(a) * ringSpeed, ringCol, ringKind);
              }
            }
            boss.patternStep += 1;
          } else if (fired >= shots && boss.patternTimer >= chargeDur + (shots - 1) * interval + 1.5) {
            finishBossPattern(boss);
          }
        }
        break;
      }

      // 固有技②：絶対無限軌道（全方向に何段階も回転しながら波状・多重展開される無限円形弾幕！）
      case "absoluteInfiniteOrbit": {
        const stages = boss.phase === 1 ? 5 : boss.phase === 2 ? 6 : 7;
        const interval = 0.36;
        if (boss.patternStep === 0) {
          showSkillBanner("絶対無限軌道", PALETTE.yellow, 2.0);
          showDialogue(bossSpeaker, "絶対無限軌道！", PALETTE.yellow, false, true);
        }
        if (boss.patternTimer >= boss.patternStep * interval) {
          const count = boss.phase === 3 ? 20 : boss.phase === 2 ? 18 : 16;
          const dir = boss.patternStep % 2 === 0 ? 1 : -1;
          const base = boss.patternAngle + boss.patternStep * 0.22 * dir;
          const spd = 54 + (boss.patternStep % 3) * 11;
          const colors = [PALETTE.cyan, PALETTE.yellow, PALETTE.magenta, PALETTE.red, PALETTE.white];
          const col = colors[boss.patternStep % colors.length];
          const kind = boss.patternStep % 3 === 0 ? "orb" : boss.patternStep % 3 === 1 ? "star" : "chess";
          spawnRotatingRing({
            cx,
            cy: cy + 4,
            count,
            baseAngle: base,
            radialSpeed: spd,
            angVel: dir * (0.78 + (boss.patternStep % 3) * 0.14),
            color: col,
            kind,
            petals: 4,
            petalAmp: 10,
          });
          addShockwave(cx, cy + 4, col, 64 + boss.patternStep * 8, 0.35);
          sound.shoot();
          boss.patternStep += 1;
          if (boss.patternStep >= stages) finishBossPattern(boss, 2.2);
        }
        break;
      }

      // 固有技④：世界再創造（約5秒間、どんどん加速していく空間演出後に背景を書き換える！1分に1回・発動中は無敵・弾幕なし）
      case "worldRecreation": {
        const accelDur = 5.0;
        const themes = [
          { id: "ocean", label: "WORLD : OCEAN HORIZON", jp: "世界再創造：大海原" },
          { id: "meadowSky", label: "WORLD : CLEAR MEADOW", jp: "世界再創造：青空と草原" },
          { id: "rainyNeon", label: "WORLD : RAINY METROPOLIS", jp: "世界再創造：雨の都会" },
        ];
        if (boss.patternStep === 0) {
          boss.sunglassFlash = accelDur;
          boss.invulnAction = true;
          boss.worldRecCooldown = 60.0; // 次回発動まで1分間クールダウン
          sound.roaringAwaken();
          addShockwave(cx, cy + 4, PALETTE.cyan, 145, 0.7);
          showSkillBanner("世界再創造", PALETTE.cyan, accelDur);
          showDialogue(bossSpeaker, "世界再創造！", PALETTE.cyan, false, true);
          boss.patternStep = 1;
        }
        // 0.0s ～ 5.0s：5秒かけて指数関数的に加速し続ける空間演出！（衝撃波の間隔もどんどん短くなる・弾幕なし）
        if (boss.patternTimer < accelDur) {
          const p = boss.patternTimer / accelDur;
          state.worldAccel = Math.min(1, 0.06 + Math.pow(p, 1.35) * 0.94);
          // 加速するテンポのパルス（1.1s -> 2.05s -> 2.85s -> 3.55s -> 4.1s -> 4.5s -> 4.8s）
          const pulseTimes = [1.1, 2.05, 2.85, 3.55, 4.1, 4.5, 4.8];
          const nextPulseIdx = boss.patternStep - 1;
          if (nextPulseIdx < pulseTimes.length && boss.patternTimer >= pulseTimes[nextPulseIdx]) {
            const pCol = nextPulseIdx % 3 === 0 ? PALETTE.cyan : nextPulseIdx % 3 === 1 ? PALETTE.magenta : PALETTE.white;
            addShockwave(cx, cy + 4, pCol, 130 + nextPulseIdx * 14, Math.max(0.26, 0.6 - nextPulseIdx * 0.05));
            if (nextPulseIdx >= 4) {
              sound.beamLockTick();
              state.screenFlash = Math.max(state.screenFlash, 0.14 + (nextPulseIdx - 4) * 0.07);
            } else {
              sound.laserCharge();
            }
            boss.patternStep += 1;
          }
        } else if (boss.patternStep <= 8) {
          // 5.0s：極限加速からの空間ブレイク！新しい背景世界へ切替！（弾幕なし）
          const next = themes[state.worldCycleIndex % themes.length];
          state.worldCycleIndex += 1;
          state.worldTheme = next.id;
          state.worldLabelText = next.label;
          state.worldLabelTimer = 2.8;
          state.screenFlash = 0.78;
          sound.ultimateBreak();
          addShockwave(cx, cy + 4, PALETTE.yellow, 210, 0.8);
          showSkillBanner(next.jp, PALETTE.yellow, 2.4);
          boss.patternStep = 9;
        }
        // 世界書き換え後はワープ光線を滑らかにフェードアウトして新世界をはっきり見せる
        if (boss.patternTimer >= accelDur) {
          state.worldAccel = Math.max(0, 1 - (boss.patternTimer - accelDur) / 1.2);
        }
        if (boss.patternTimer >= accelDur + 1.5) {
          state.worldAccel = 0;
          finishBossPattern(boss, 2.0);
        }
        break;
      }

      // 固有技⑤：終末電子幻想フィールド（第2形態以降：魔方陣ビーム中は弾幕なし、終了時に最後の9本ビーム形状がそのまま弾幕化！）
      case "cyberFantasiaField": {
        const mcx = SCREEN_W / 2;
        const mcy = 134;
        const mr = 94;
        const baseRot = -Math.PI / 6 + boss.patternAngle * 0.2;
        const verts = [];
        for (let i = 0; i < 6; i++) {
          const a = baseRot + (i * Math.PI) / 3;
          verts.push({ x: mcx + Math.cos(a) * mr, y: mcy + Math.sin(a) * mr });
        }
        // 魔方陣の辺の形のまま、両方向とも魔方陣の外（画面端）まで貫通して伸ばす直線ビーム！
        const spawnExtendedLineBeam = (p1, p2, col, width = 9, telegraph = 0.92, active = 0.72) => {
          const ang = Math.atan2(p2.y - p1.y, p2.x - p1.x);
          const len = Math.hypot(p2.x - p1.x, p2.y - p1.y);
          const ext = 220;
          spawnRotBeam({
            ox: p1.x - Math.cos(ang) * ext,
            oy: p1.y - Math.sin(ang) * ext,
            followBoss: false,
            angles: [ang],
            baseRot: 0,
            rotSpeed: 0,
            width,
            length: len + ext * 2,
            color: col,
            telegraphDur: telegraph,
            activeDur: active,
            fadeDur: 0.2,
          });
        };

        if (boss.patternStep === 0) {
          boss.sunglassFlash = 1.2;
          sound.roaringAwaken();
          showSkillBanner("終末電子幻想フィールド", PALETTE.magenta, 3.0);
          showDialogue(bossSpeaker, "終末電子幻想フィールド！", PALETTE.magenta, false, true);
          state.magicCircle = { cx: mcx, cy: mcy, r: mr, rot: baseRot, stage: 1, timer: 0, alpha: 1 };
          // 第1段階：魔方陣の三角形（3本）を画面外まで貫通させて照射（弾幕なし）
          spawnExtendedLineBeam(verts[0], verts[2], PALETTE.cyan, 8, 0.94, 0.72);
          spawnExtendedLineBeam(verts[2], verts[4], PALETTE.cyan, 8, 0.94, 0.72);
          spawnExtendedLineBeam(verts[4], verts[0], PALETTE.cyan, 8, 0.94, 0.72);
          boss.patternStep = 1;
        } else if (boss.patternStep === 1 && boss.patternTimer >= 1.95) {
          sound.laserCharge();
          if (state.magicCircle) state.magicCircle.stage = 2;
          // 第2段階：六芒星全体（6本）を魔方陣の外まで貫通照射！（弾幕なし）
          spawnExtendedLineBeam(verts[0], verts[2], PALETTE.cyan, 8, 0.94, 0.72);
          spawnExtendedLineBeam(verts[2], verts[4], PALETTE.cyan, 8, 0.94, 0.72);
          spawnExtendedLineBeam(verts[4], verts[0], PALETTE.cyan, 8, 0.94, 0.72);
          spawnExtendedLineBeam(verts[1], verts[3], PALETTE.magenta, 8, 0.94, 0.72);
          spawnExtendedLineBeam(verts[3], verts[5], PALETTE.magenta, 8, 0.94, 0.72);
          spawnExtendedLineBeam(verts[5], verts[1], PALETTE.magenta, 8, 0.94, 0.72);
          boss.patternStep = 2;
        } else if (boss.patternStep === 2 && boss.patternTimer >= 3.9) {
          sound.laserCharge();
          if (state.magicCircle) state.magicCircle.stage = 3;
          // 第3段階：六芒星＋中央貫通ライン（9本）を画面端まで全貫通！（弾幕なし）
          spawnExtendedLineBeam(verts[0], verts[2], PALETTE.yellow, 8, 0.98, 0.74);
          spawnExtendedLineBeam(verts[2], verts[4], PALETTE.yellow, 8, 0.98, 0.74);
          spawnExtendedLineBeam(verts[4], verts[0], PALETTE.yellow, 8, 0.98, 0.74);
          spawnExtendedLineBeam(verts[1], verts[3], PALETTE.magenta, 8, 0.98, 0.74);
          spawnExtendedLineBeam(verts[3], verts[5], PALETTE.magenta, 8, 0.98, 0.74);
          spawnExtendedLineBeam(verts[5], verts[1], PALETTE.magenta, 8, 0.98, 0.74);
          spawnExtendedLineBeam(verts[0], verts[3], PALETTE.cyan, 8, 0.98, 0.74);
          spawnExtendedLineBeam(verts[1], verts[4], PALETTE.cyan, 8, 0.98, 0.74);
          spawnExtendedLineBeam(verts[2], verts[5], PALETTE.cyan, 8, 0.98, 0.74);
          boss.patternStep = 3;
        } else if (boss.patternStep === 3 && boss.patternTimer >= 5.85) {
          // 魔方陣ビーム終了時：最後の9本ビーム形状そのものが弾幕へ変化して降り注ぐ！（円状弾幕はなし）
          state.screenFlash = 0.45;
          sound.ultimateBreak();
          addShockwave(mcx, mcy, PALETTE.magenta, 165, 0.65);

          const px = state.player.x + PLAYER_CONFIG.width / 2;
          const py = state.player.y + PLAYER_CONFIG.height / 2;
          const finalBeamLines = [
            { p1: verts[0], p2: verts[2], col: PALETTE.yellow, kind: "star" },
            { p1: verts[2], p2: verts[4], col: PALETTE.yellow, kind: "star" },
            { p1: verts[4], p2: verts[0], col: PALETTE.yellow, kind: "star" },
            { p1: verts[1], p2: verts[3], col: PALETTE.magenta, kind: "orb" },
            { p1: verts[3], p2: verts[5], col: PALETTE.magenta, kind: "orb" },
            { p1: verts[5], p2: verts[1], col: PALETTE.magenta, kind: "orb" },
            { p1: verts[0], p2: verts[3], col: PALETTE.cyan, kind: "needle" },
            { p1: verts[1], p2: verts[4], col: PALETTE.cyan, kind: "needle" },
            { p1: verts[2], p2: verts[5], col: PALETTE.cyan, kind: "needle" },
          ];
          finalBeamLines.forEach(({ p1, p2, col, kind }) => {
            const ang = Math.atan2(p2.y - p1.y, p2.x - p1.x);
            const dx = Math.cos(ang);
            const dy = Math.sin(ang);
            const midX = (p1.x + p2.x) * 0.5;
            const midY = (p1.y + p2.y) * 0.5;
            // 各ビーム線に沿って画面内へ等間隔に弾幕を配置（ビーム軌道そのものの形を再現）
            for (let k = -3; k <= 3; k++) {
              const dist = k * 28;
              const bx = midX + dx * dist;
              const by = midY + dy * dist;
              if (bx < 6 || bx > SCREEN_W - 6 || by < HUD_TOP_H + 8 || by > SCREEN_H - 8) continue;
              // 自機の至近距離への不意打ち湧きのみ回避
              if (Math.hypot(bx - px, by - py) < 22) continue;
              const driftX = (bx - mcx) * 0.24;
              const driftY = 50 + (by - mcy) * 0.12;
              spawnBossBullet(bx, by, driftX, driftY, col, kind);
            }
          });

          state.magicCircle = null;
          boss.patternStep = 4;
        } else if (boss.patternTimer >= 7.15) {
          state.magicCircle = null;
          finishBossPattern(boss, 2.3);
        }
        break;
      }

      // 新規技⑥：6段階連続弾幕（形を変えながら6段階連続で弾幕を浴びせる！）
      case "eclipseSixStageBarrage": {
        const interval = 0.46;
        if (boss.patternStep === 0) {
          showSkillBanner("六段連射・星嵐", PALETTE.yellow, 2.2);
        }
        if (boss.patternTimer >= boss.patternStep * interval) {
          const st = boss.patternStep;
          if (st === 0) {
            // 1段階目：14方向シアン回転リング
            spawnRotatingRing({ cx, cy: cy + 4, count: 14, baseAngle: boss.patternAngle, radialSpeed: 58, angVel: 0.85, color: PALETTE.cyan, kind: "orb" });
          } else if (st === 1) {
            // 2段階目：狙い撃ち5-way針弾＋星リング
            for (let k = -2; k <= 2; k++) {
              const a = aimAngle + k * 0.19;
              spawnBossBullet(cx, gunY, Math.cos(a) * 96, Math.sin(a) * 96, PALETTE.yellow, "needle");
            }
            spawnRotatingRing({ cx, cy: cy + 4, count: 12, baseAngle: boss.patternAngle + 0.2, radialSpeed: 54, angVel: -0.8, color: PALETTE.magenta, kind: "star" });
          } else if (st === 2) {
            // 3段階目：左右からのカーブ流星交差弾幕
            for (let i = 0; i < 5; i++) {
              spawnBossBullet(20 + i * 24, HUD_TOP_H + 12, 26, 72, PALETTE.cyan, "star", { turnRate: -0.34 });
              spawnBossBullet(SCREEN_W - 20 - i * 24, HUD_TOP_H + 12, -26, 72, PALETTE.orange, "star", { turnRate: 0.34 });
            }
          } else if (st === 3) {
            // 4段階目：16方向黄金チェス逆回転リング
            spawnRotatingRing({ cx, cy: cy + 4, count: 16, baseAngle: boss.patternAngle + 0.4, radialSpeed: 60, angVel: -0.9, color: PALETTE.yellow, kind: "chess" });
          } else if (st === 4) {
            // 5段階目：7-way扇状針弾＋波打つ水弾の壁
            for (let k = -3; k <= 3; k++) {
              const a = aimAngle + k * 0.16;
              spawnBossBullet(cx, gunY, Math.cos(a) * 92, Math.sin(a) * 92, PALETTE.white, "needle");
            }
            for (let i = 0; i < 6; i++) {
              spawnBossBullet(24 + i * 42, HUD_TOP_H + 14, 0, 74, PALETTE.cyan, "water", { waveAmp: 36, waveFreq: 5.0, wavePhase: i });
            }
          } else if (st === 5) {
            // 6段階目（フィニッシュ）：20方向花弁回転リング＋衝撃波！
            spawnRotatingRing({ cx, cy: cy + 4, count: 20, baseAngle: boss.patternAngle + 0.6, radialSpeed: 62, angVel: 0.92, color: PALETTE.magenta, kind: "orb", petals: 5, petalAmp: 14 });
            addShockwave(cx, cy + 4, PALETTE.yellow, 96, 0.42);
          }
          sound.shoot();
          boss.patternStep += 1;
          if (boss.patternStep >= 6) finishBossPattern(boss, 2.2);
        }
        break;
      }

      // 第3形態突入イベント：強制「世界再創造：時計草原」＋移動フィールド左右端侵入横ビーム＋中央段階的極太ビーム（約30秒・会話進行つき！）
      case "eclipsePhase3Event": {
        const t = boss.patternTimer;
        // Part 0 (0.0s ～ 3.8s)：強制「世界再創造」→『時計草原』へ転移（無敵）
        if (boss.patternStep === 0) {
          boss.eventTargetX = (SCREEN_W - boss.w) / 2;
          boss.eventTargetY = 46;
          boss.invulnAction = true;
          boss.worldLocked = true;
          boss.sunglassFlash = 3.6;
          state.bullets = [];
          sound.roaringAwaken();
          addShockwave(cx, cy + 4, PALETTE.yellow, 165, 0.75);
          showSkillBanner("世界再創造：時計草原", PALETTE.yellow, 3.2);
          showDialogue("絶対王・ムネアメ", "世界再創造――これが最後だ。", PALETTE.yellow, false, true);
          boss.patternStep = 1;
        }
        if (t < 3.6) {
          state.worldAccel = Math.min(1, 0.2 + (t / 3.6) * 0.8);
        } else if (boss.patternStep === 1) {
          // 3.6s：『時計草原』へ到着 → まず「ダゴラ・ムネアになる」と宣言してから神化形態変化へ！
          state.worldTheme = "clockMeadow";
          state.worldLabelText = "WORLD : CLOCK MEADOW";
          state.worldLabelTimer = 3.2;
          state.screenFlash = 0.72;
          sound.ultimateBreak();
          addShockwave(cx, cy + 4, PALETTE.yellow, 200, 0.85);
          showSkillBanner("時計草原", PALETTE.yellow, 2.8);
          boss.pendingGodTransform = true;
          boss.patternStep = 2;
          state.mode = "BOSS_PHASE_CUTSCENE";
          state.phaseTimer = 0.35;
          showDialogueSequence(
            [
              {
                speaker: "くりん",
                text: "……ここが時計草原か。空に浮かぶあの文字盤……俺の止まった懐中時計と、まったく同じ時刻を指しているな。",
                color: PALETTE.green,
              },
              {
                speaker: "絶対王・ムネアメ",
                text: "気づいたか、虫けらめ。ここはお前が逃げ出した夜に時を縫い止めた檻だ。俺は胸肉でも雨でもない――すべての理を束ねる神、『ダゴラ・ムネア』となる！",
                color: PALETTE.yellow,
              },
            ],
            true,
            true
          );
          return;
        }
        if (t >= 3.6 && t < 5.0) {
          state.worldAccel = Math.max(0, 1 - (t - 3.6) / 1.4);
        } else if (t >= 5.0) {
          state.worldAccel = 0;
        }

        // Part 1 (4.6s ～ 13.4s)：移動フィールドの左右端に侵入して横向きビーム連打（下側へ移動した瞬間だけポーズ＆中央表示）
        if (boss.patternStep === 2 && t >= 4.6) {
          // 左端へ侵入！
          boss.eventTargetX = 2;
          boss.eventTargetY = 166;
          sound.dashWhoosh();
          boss.patternStep = 25;
        } else if (boss.patternStep === 25 && t >= 5.05) {
          // 下側へ移動完了：ここでポーズして中央にセリフ表示！
          showBossDialogue(boss, "ダゴラ・ムネア", "まずはその足元から潰してやる。横に逃げ場はないぞ！", PALETTE.magenta);
          boss.patternStep = 3;
          return;
        } else if (boss.patternStep === 3 && t >= 5.3) {
          // 左端から：上段＋下段に横向きビーム（真ん中が安全地帯！）
          sound.laserCharge();
          spawnRotBeam({ ox: 56, oy: 189, followBoss: false, angles: [0], width: 16, length: 210, color: PALETTE.cyan, telegraphDur: 0.62, activeDur: 0.72, fadeDur: 0.18 });
          spawnRotBeam({ ox: 56, oy: 231, followBoss: false, angles: [0], width: 16, length: 210, color: PALETTE.cyan, telegraphDur: 0.62, activeDur: 0.72, fadeDur: 0.18 });
          boss.patternStep = 4;
        } else if (boss.patternStep === 4 && t >= 6.7) {
          // 左端から：真ん中へ横向き極太ビーム（上下が安全地帯！）
          sound.laserCharge();
          spawnRotBeam({ ox: 56, oy: 210, followBoss: false, angles: [0], width: 20, length: 210, color: PALETTE.yellow, telegraphDur: 0.62, activeDur: 0.72, fadeDur: 0.18 });
          boss.patternStep = 5;
        } else if (boss.patternStep === 5 && t >= 8.2) {
          // 右端へ瞬間移動！（途中のセリフは右側表示・ポーズなし）
          boss.eventTargetX = SCREEN_W - boss.w - 2;
          boss.eventTargetY = 166;
          sound.dashWhoosh();
          showDialogue("くりん", "……横から薙いでくるか。上下の隙間を見切ればいい。", PALETTE.green, false, true);
          boss.patternStep = 6;
        } else if (boss.patternStep === 6 && t >= 8.8) {
          // 右端から：上段＋中段に横向きビーム（下段が安全地帯！）
          sound.laserCharge();
          spawnRotBeam({ ox: SCREEN_W - 56, oy: 189, followBoss: false, angles: [Math.PI], width: 16, length: 210, color: PALETTE.magenta, telegraphDur: 0.62, activeDur: 0.72, fadeDur: 0.18 });
          spawnRotBeam({ ox: SCREEN_W - 56, oy: 210, followBoss: false, angles: [Math.PI], width: 16, length: 210, color: PALETTE.magenta, telegraphDur: 0.62, activeDur: 0.72, fadeDur: 0.18 });
          boss.patternStep = 7;
        } else if (boss.patternStep === 7 && t >= 10.3) {
          // 右端から：上段＋下段に横向きビーム（真ん中が安全地帯！）
          sound.laserCharge();
          spawnRotBeam({ ox: SCREEN_W - 56, oy: 189, followBoss: false, angles: [Math.PI], width: 16, length: 210, color: PALETTE.cyan, telegraphDur: 0.6, activeDur: 0.7, fadeDur: 0.18 });
          spawnRotBeam({ ox: SCREEN_W - 56, oy: 231, followBoss: false, angles: [Math.PI], width: 16, length: 210, color: PALETTE.cyan, telegraphDur: 0.6, activeDur: 0.7, fadeDur: 0.18 });
          boss.patternStep = 8;
        } else if (boss.patternStep === 8 && t >= 11.8) {
          // 右端から：真ん中へ横向き極太ビーム！
          sound.laserCharge();
          spawnRotBeam({ ox: SCREEN_W - 56, oy: 210, followBoss: false, angles: [Math.PI], width: 20, length: 210, color: PALETTE.red, telegraphDur: 0.6, activeDur: 0.7, fadeDur: 0.18 });
          boss.patternStep = 9;
        }
        // Part 2 (13.4s ～ 27.8s)：画面中央上部へ移動（上へ移動完了した瞬間だけポーズ＆中央表示、以降の途中セリフは右側表示）
        else if (boss.patternStep === 9 && t >= 13.4) {
          boss.eventTargetX = (SCREEN_W - boss.w) / 2;
          boss.eventTargetY = 46;
          sound.dashWhoosh();
          boss.patternStep = 95;
        } else if (boss.patternStep === 95 && t >= 13.85) {
          // 上側へ移動完了：ここでポーズして中央にセリフ表示！
          showBossDialogue(boss, "ダゴラ・ムネア", "しぶとく這い回るな、虫けらめ。……ならば正面から、この草原ごと灰に変えてやる！", PALETTE.yellow);
          boss.patternStep = 10;
          return;
        } else if (boss.patternStep === 10 && t >= 14.1) {
          // 第1段階：左右両端の極太直線ビーム（中央が安全）
          sound.laserCharge();
          spawnSweepBeam({ centerX: 34, startY: HUD_TOP_H + 18, width: 68, color: PALETTE.cyan, sweepDir: 0, sweepSpeed: 0, telegraphDur: 0.68, activeDur: 0.85, followBoss: false });
          spawnSweepBeam({ centerX: SCREEN_W - 34, startY: HUD_TOP_H + 18, width: 68, color: PALETTE.cyan, sweepDir: 0, sweepSpeed: 0, telegraphDur: 0.68, activeDur: 0.85, followBoss: false });
          boss.patternStep = 11;
        } else if (boss.patternStep === 11 && t >= 16.0) {
          // 第2段階：中央極太直線ビーム（左右が安全・途中セリフは右側表示）
          sound.laserCharge();
          spawnSweepBeam({ centerX: SCREEN_W / 2, startY: 46 + boss.h - 10, width: 124, color: PALETTE.yellow, sweepDir: 0, sweepSpeed: 0, telegraphDur: 0.68, activeDur: 0.85, followBoss: false });
          showDialogue("くりん", "……相変わらず力任せだな。だが、まだ見えてる。", PALETTE.green, false, true);
          boss.patternStep = 12;
        } else if (boss.patternStep === 12 && t >= 17.9) {
          // 第3段階：左半分＋右端（右寄り隙間が安全）
          sound.laserCharge();
          spawnSweepBeam({ centerX: 64, startY: HUD_TOP_H + 18, width: 128, color: PALETTE.magenta, sweepDir: 0, sweepSpeed: 0, telegraphDur: 0.68, activeDur: 0.85, followBoss: false });
          spawnSweepBeam({ centerX: SCREEN_W - 20, startY: HUD_TOP_H + 18, width: 40, color: PALETTE.magenta, sweepDir: 0, sweepSpeed: 0, telegraphDur: 0.68, activeDur: 0.85, followBoss: false });
          boss.patternStep = 13;
        } else if (boss.patternStep === 13 && t >= 19.8) {
          // 第4段階：右半分＋左端（左寄り隙間が安全・途中セリフは右側表示）
          sound.laserCharge();
          spawnSweepBeam({ centerX: SCREEN_W - 64, startY: HUD_TOP_H + 18, width: 128, color: PALETTE.red, sweepDir: 0, sweepSpeed: 0, telegraphDur: 0.68, activeDur: 0.85, followBoss: false });
          spawnSweepBeam({ centerX: 20, startY: HUD_TOP_H + 18, width: 40, color: PALETTE.red, sweepDir: 0, sweepSpeed: 0, telegraphDur: 0.68, activeDur: 0.85, followBoss: false });
          showDialogue("ダゴラ・ムネア", "いつまで無様に足掻くつもりだ……目障りだ、この連撃で跡形もなく消し炭になれ！", PALETTE.red, false, true);
          boss.patternStep = 14;
        } else if (boss.patternStep === 14 && t >= 21.7) {
          // 第5段階A：3本等間隔極太直線ビーム
          sound.laserCharge();
          for (const bx of [32, 128, 224]) {
            spawnSweepBeam({ centerX: bx, startY: HUD_TOP_H + 18, width: 42, color: PALETTE.cyan, sweepDir: 0, sweepSpeed: 0, telegraphDur: 0.62, activeDur: 0.72, followBoss: false });
          }
          boss.patternStep = 15;
        } else if (boss.patternStep === 15 && t >= 23.1) {
          // 第5段階B：隙間を撃ち抜く2本極太直線ビーム
          sound.laserCharge();
          for (const bx of [80, 176]) {
            spawnSweepBeam({ centerX: bx, startY: HUD_TOP_H + 18, width: 46, color: PALETTE.yellow, sweepDir: 0, sweepSpeed: 0, telegraphDur: 0.62, activeDur: 0.72, followBoss: false });
          }
          boss.patternStep = 16;
        } else if (boss.patternStep === 16 && t >= 24.8) {
          // 第6段階（締め）：左右端専用スーパー極太ビーム（途中セリフは右側表示）
          sound.laserCharge();
          spawnSweepBeam({
            centerX: SCREEN_W / 2,
            startY: 46 + boss.h - 10,
            width: 232,
            color: PALETTE.magenta,
            sweepDir: 0,
            sweepSpeed: 0,
            telegraphDur: 1.45,
            activeDur: 1.1,
            followBoss: false,
            isMegaCenter: true,
          });
          showDialogue("くりん", "……これで一区切りか。やり過ごして、決着をつける。", PALETTE.green, false, true);
          boss.patternStep = 17;
        } else if (boss.patternStep === 17 && t >= 27.8) {
          boss.eventTargetX = undefined;
          boss.eventTargetY = undefined;
          boss.invulnAction = false;
          boss.phase3EventDone = true;
          state.worldAccel = 0;
          // ameyと胸肉が加勢 → くりん機体覚醒（白発光・弾速2倍・フルオート30発・幅広発光50ダメージ弾・残機10！）
          state.player.awakened = true;
          state.infiniteLives = false;
          state.lives = 10;
          state.player.overheatTimer = 0;
          state.player.burstCount = 0;
          state.player.invincibleTimer = 2.0;
          state.screenFlash = 0.85;
          addShockwave(state.player.x + PLAYER_CONFIG.width / 2, state.player.y + PLAYER_CONFIG.height / 2, PALETTE.white, 195, 0.8);
          sound.lifeUp();
          sound.roaringAwaken();
          showSkillBanner("覚醒：くりん", PALETTE.white, 3.0);
          finishBossPattern(boss, 1.8);
          state.mode = "BOSS_PHASE_CUTSCENE";
          state.phaseTimer = 0.35;
          showDialogueSequence(
            [
              {
                speaker: "amey",
                text: "……待たせたな、くりん。神を名乗る化け物相手に、一人で背負わせるわけにはいかんだろう。俺も加勢する！",
                color: PALETTE.cyan,
              },
              {
                speaker: "胸肉",
                text: "俺たちの力が、あの暴走を生んだんだ。落とし前は一緒に付ける――くりん、全出力をお前の機体に預ける。あとは任せたぞ！",
                color: PALETTE.yellow,
              },
              {
                speaker: "くりん",
                text: "……二人とも、悪くないタイミングだ。借りるぞ。",
                color: PALETTE.white,
              },
              {
                speaker: "ダゴラ・ムネア",
                text: "……なんだその姿は！？ 胸肉と雨の残滓まで取り込んだというのか……！",
                color: PALETTE.yellow,
              },
              {
                speaker: "AWAKENING",
                text: "くりんが覚醒した。残基が10になった。",
                color: PALETTE.white,
              },
            ],
            true,
            true
          );
          return;
        }
        break;
      }

      // 第3形態「ダゴラ・ムネア」専用必殺技：ゴッド・エコー（チャージ不要・ウィザー・ウェザー超強化5段階神罰嵐！）
      case "godEcho": {
        if (boss.patternStep === 0) {
          boss.sunglassFlash = 1.6;
          sound.roaringAwaken();
          sound.laserCharge();
          state.screenFlash = 0.45;
          addShockwave(cx, cy + 4, PALETTE.yellow, 185, 0.72);
          showSkillBanner("ゴッド・エコー", PALETTE.yellow, 3.2);
          showBossDialogue(boss, bossSpeaker, "神の裁きを受けよ――『ゴッド・エコー』！", PALETTE.yellow);
          // 第1段階：三重X交差神雷ビーム（左・中央・右の6本）＋24方向黄金星弾バースト！
          for (const bx of [44, 128, 212]) {
            spawnRotBeam({ ox: bx, oy: cy, followBoss: false, angles: [Math.PI * 0.34, Math.PI * 0.66], width: 14, length: 340, color: bx === 128 ? PALETTE.yellow : PALETTE.cyan, telegraphDur: 0.85, activeDur: 0.78, fadeDur: 0.2 });
          }
          for (let i = 0; i < 24; i++) {
            const a = boss.patternAngle + (i / 24) * Math.PI * 2;
            spawnBossBullet(cx, cy + 4, Math.cos(a) * 66, Math.sin(a) * 66, i % 2 === 0 ? PALETTE.yellow : PALETTE.white, "star");
          }
          boss.patternStep = 1;
        } else if (boss.patternStep === 1 && boss.patternTimer >= 1.25) {
          // 第2段階：左右交差・双極太薙ぎ払いビーム＋8列神雷降下弾幕！
          sound.laserCharge();
          spawnSweepBeam({ centerX: 28, startY: HUD_TOP_H + 18, width: 42, color: PALETTE.yellow, sweepDir: 1, sweepSpeed: 88, telegraphDur: 0.72, activeDur: 1.25, followBoss: false });
          spawnSweepBeam({ centerX: SCREEN_W - 28, startY: HUD_TOP_H + 18, width: 42, color: PALETTE.magenta, sweepDir: -1, sweepSpeed: 88, telegraphDur: 0.72, activeDur: 1.25, followBoss: false });
          for (let i = 0; i < 8; i++) {
            const bx = 18 + i * 31;
            spawnBossBullet(bx, HUD_TOP_H + 12, (i % 2 === 0 ? 12 : -12), 78, i % 2 === 0 ? PALETTE.yellow : PALETTE.cyan, i % 2 === 0 ? "star" : "stone");
          }
          boss.patternStep = 2;
        } else if (boss.patternStep === 2 && boss.patternTimer >= 2.55) {
          // 第3段階：6連格子神罰レーザー＋5-way高速狙撃針弾！
          sound.laserCharge();
          for (const bx of [24, 68, 112, 144, 188, 232]) {
            spawnSweepBeam({ centerX: bx, startY: HUD_TOP_H + 18, width: 22, color: bx % 4 === 0 ? PALETTE.cyan : PALETTE.yellow, sweepDir: 0, sweepSpeed: 0, telegraphDur: 0.75, activeDur: 0.72, followBoss: false });
          }
          for (let k = -2; k <= 2; k++) {
            const a = aimAngle + k * 0.18;
            spawnBossBullet(cx, gunY, Math.cos(a) * 102, Math.sin(a) * 102, PALETTE.white, "needle");
          }
          boss.patternStep = 3;
        } else if (boss.patternStep === 3 && boss.patternTimer >= 3.85) {
          // 第4段階：左右逆回転・神聖十字回転ビーム＋双極回転銀河リング！
          sound.laserCharge();
          spawnRotBeam({ ox: 56, oy: cy + 8, followBoss: false, angles: [Math.PI * 0.25, Math.PI * 0.75, Math.PI * 1.25, Math.PI * 1.75], baseRot: 0, rotSpeed: 0.52, rotDir: 1, width: 15, length: 340, color: PALETTE.yellow, telegraphDur: 0.8, activeDur: 1.2, fadeDur: 0.22 });
          spawnRotBeam({ ox: SCREEN_W - 56, oy: cy + 8, followBoss: false, angles: [Math.PI * 0.25, Math.PI * 0.75, Math.PI * 1.25, Math.PI * 1.75], baseRot: 0, rotSpeed: 0.52, rotDir: -1, width: 15, length: 340, color: PALETTE.magenta, telegraphDur: 0.8, activeDur: 1.2, fadeDur: 0.22 });
          spawnRotatingRing({ cx: 64, cy: cy + 8, count: 14, baseAngle: boss.patternAngle, radialSpeed: 56, angVel: 0.9, color: PALETTE.cyan, kind: "orb" });
          spawnRotatingRing({ cx: SCREEN_W - 64, cy: cy + 8, count: 14, baseAngle: -boss.patternAngle, radialSpeed: 56, angVel: -0.9, color: PALETTE.yellow, kind: "star" });
          boss.patternStep = 4;
        } else if (boss.patternStep === 4 && boss.patternTimer >= 5.2) {
          // 最終段階：中央極太神罰十字＋28方向ノヴァバースト！
          sound.ultimateBreak();
          state.screenFlash = 0.38;
          addShockwave(cx, cy + 4, PALETTE.white, 175, 0.65);
          spawnSweepBeam({ centerX: SCREEN_W / 2, startY: HUD_TOP_H + 18, width: 62, color: PALETTE.red, sweepDir: 0, sweepSpeed: 0, telegraphDur: 0.72, activeDur: 0.88, followBoss: false });
          spawnRotBeam({ ox: cx, oy: cy + 4, followBoss: false, angles: [0.30 * Math.PI, 0.70 * Math.PI], baseRot: 0, rotSpeed: 0, width: 18, length: 350, color: PALETTE.yellow, telegraphDur: 0.72, activeDur: 0.88, fadeDur: 0.22 });
          for (let i = 0; i < 28; i++) {
            const a = boss.patternAngle + (i / 28) * Math.PI * 2;
            spawnBossBullet(cx, cy + 4, Math.cos(a) * 62, Math.sin(a) * 62, i % 3 === 0 ? PALETTE.white : i % 3 === 1 ? PALETTE.yellow : PALETTE.cyan, "star");
          }
          boss.patternStep = 5;
        } else if (boss.patternTimer >= 6.95) {
          finishBossPattern(boss, 2.2);
        }
        break;
      }

      // 新規弾幕⑤：双極・回転銀河弾幕（左右2つの中心から逆回転円形弾幕が交差展開！）
      case "eclipseDualGalaxy": {
        const interval = 0.62;
        const waves = 3;
        if (boss.patternTimer >= boss.patternStep * interval) {
          const lx = Math.max(36, cx - 52);
          const rx = Math.min(SCREEN_W - 36, cx + 52);
          const count = boss.phase === 3 ? 12 : 10;
          const base = boss.patternAngle + boss.patternStep * 0.35;
          spawnRotatingRing({
            cx: lx,
            cy: cy + 8,
            count,
            baseAngle: base,
            radialSpeed: 58,
            angVel: 0.95,
            color: PALETTE.cyan,
            kind: "orb",
          });
          spawnRotatingRing({
            cx: rx,
            cy: cy + 8,
            count,
            baseAngle: -base,
            radialSpeed: 58,
            angVel: -0.95,
            color: PALETTE.yellow,
            kind: "star",
          });
          addShockwave(lx, cy + 8, PALETTE.cyan, 44, 0.32);
          addShockwave(rx, cy + 8, PALETTE.yellow, 44, 0.32);
          sound.shoot();
          boss.patternStep += 1;
          if (boss.patternStep >= waves) finishBossPattern(boss, 2.1);
        }
        break;
      }

      // 新規弾幕⑥：星雨の牢獄（カーブ星弾の雨＋回転リングの複合弾幕）
      case "eclipseStarfallPrison": {
        const interval = 0.32;
        const waves = 6;
        if (boss.patternTimer >= boss.patternStep * interval) {
          const cols = 5;
          const dir = boss.patternStep % 2 === 0 ? 1 : -1;
          for (let i = 0; i < cols; i++) {
            const bx = 24 + (i / (cols - 1)) * (SCREEN_W - 48);
            spawnBossBullet(bx, HUD_TOP_H + 14, dir * 18, 70, dir > 0 ? PALETTE.cyan : PALETTE.magenta, "star", {
              turnRate: -dir * 0.42,
            });
          }
          if (boss.patternStep % 2 === 1) {
            spawnRotatingRing({
              cx,
              cy: cy + 6,
              count: 12,
              baseAngle: boss.patternAngle + boss.patternStep * 0.3,
              radialSpeed: 62,
              angVel: dir * 0.85,
              color: PALETTE.yellow,
              kind: "chess",
            });
          }
          sound.shoot();
          boss.patternStep += 1;
          if (boss.patternStep >= waves) finishBossPattern(boss, 2.1);
        }
        break;
      }

      // 固有技③：エヴィザ・ジオン（多段階直線極太ビームの連続波状掃射！）
      case "evizaZion": {
        if (boss.patternStep === 0) {
          boss.sunglassFlash = 0.95;
          sound.laserCharge();
          showSkillBanner("エヴィザ・ジオン", PALETTE.magenta, 2.2);
          showDialogue(bossSpeaker, "エヴィザ・ジオン！", PALETTE.magenta, false, true);
          // 第1段階：3本の等間隔直線ビーム
          for (const bx of [32, 128, 224]) {
            spawnSweepBeam({
              centerX: bx,
              startY: HUD_TOP_H + 18,
              width: 34,
              color: PALETTE.cyan,
              sweepDir: 0,
              sweepSpeed: 0,
              telegraphDur: 0.85,
              activeDur: 0.72,
              followBoss: false,
            });
          }
          boss.patternStep = 1;
        } else if (boss.patternStep === 1 && boss.patternTimer >= 1.05) {
          sound.laserCharge();
          // 第2段階：先ほどの安全地帯を撃ち抜く2本の直線ビーム
          for (const bx of [80, 176]) {
            spawnSweepBeam({
              centerX: bx,
              startY: HUD_TOP_H + 18,
              width: 40,
              color: PALETTE.yellow,
              sweepDir: 0,
              sweepSpeed: 0,
              telegraphDur: 0.82,
              activeDur: 0.72,
              followBoss: false,
            });
          }
          boss.patternStep = 2;
        } else if (boss.patternStep === 2 && boss.patternTimer >= 2.1) {
          sound.laserCharge();
          // 第3段階：左右外縁ツイン直線ビーム
          for (const bx of [44, 212]) {
            spawnSweepBeam({
              centerX: bx,
              startY: HUD_TOP_H + 18,
              width: 48,
              color: PALETTE.magenta,
              sweepDir: 0,
              sweepSpeed: 0,
              telegraphDur: 0.8,
              activeDur: 0.75,
              followBoss: false,
            });
          }
          boss.patternStep = 3;
        } else if (boss.patternStep === 3 && boss.patternTimer >= 3.15) {
          sound.laserCharge();
          addShockwave(SCREEN_W / 2, cy, PALETTE.red, 120, 0.45);
          // 第4段階：中央極太直線ビーム
          spawnSweepBeam({
            centerX: SCREEN_W / 2,
            startY: boss.y + boss.h - 10,
            width: 80,
            color: PALETTE.red,
            sweepDir: 0,
            sweepSpeed: 0,
            telegraphDur: 0.82,
            activeDur: 0.85,
            followBoss: false,
          });
          boss.patternStep = 4;
        } else if (boss.patternTimer >= 5.05) {
          finishBossPattern(boss, 2.2);
        }
        break;
      }

      // 強化・むえマジック×雨の残響（石壁＋水波＋斜め雨針弾の複合嵐）
      case "eclipseRainMagic": {
        const interval = 0.54;
        const waves = 4;
        if (boss.patternTimer >= boss.patternStep * interval) {
          const cols = 9;
          const stepX = (SCREEN_W - 24) / (cols - 1);
          const gap = (boss.patternStep * 2 + 2) % (cols - 1);
          for (let i = 0; i < cols; i++) {
            if (i === gap || i === gap + 1) continue;
            const bx = 12 + i * stepX;
            if ((i + boss.patternStep) % 2 === 0) {
              spawnBossBullet(bx, HUD_TOP_H + 14, 0, 76, PALETTE.gray, "stone");
            } else {
              spawnBossBullet(bx, HUD_TOP_H + 14, 0, 74, PALETTE.cyan, "water", {
                waveAmp: 40,
                waveFreq: 5.0,
                wavePhase: i + boss.patternStep,
              });
            }
          }
          // 狙い撃ち3-way雨針弾
          for (let k = -1; k <= 1; k++) {
            const a = aimAngle + k * 0.2;
            spawnBossBullet(cx, gunY, Math.cos(a) * 98, Math.sin(a) * 98, PALETTE.cyan, "needle");
          }
          sound.shoot();
          boss.patternStep += 1;
          if (boss.patternStep >= waves) finishBossPattern(boss);
        }
        break;
      }

      // 強化・シザーズX交差薙ぎ払い
      case "eclipseXCross": {
        if (boss.patternStep === 0) {
          boss.sunglassFlash = 0.9;
          sound.laserCharge();
          const sy = boss.y + 34;
          const offsetX = 48;
          spawnRotBeam({
            ox: cx - offsetX,
            oy: sy,
            followBoss: false,
            angles: [Math.PI * 0.5 - 0.78],
            baseRot: 0,
            rotSpeed: 0.58,
            rotDir: 1,
            stopGo: false,
            width: 17,
            length: 310,
            color: PALETTE.cyan,
            telegraphDur: 1.06, // チャージ時間を従来の1.2倍 (0.88 * 1.2)
            activeDur: 1.45,
            fadeDur: 0.24,
          });
          spawnRotBeam({
            ox: cx + offsetX,
            oy: sy,
            followBoss: false,
            angles: [Math.PI * 0.5 + 0.78],
            baseRot: 0,
            rotSpeed: 0.58,
            rotDir: -1,
            stopGo: false,
            width: 17,
            length: 310,
            color: PALETTE.yellow,
            telegraphDur: 1.06,
            activeDur: 1.45,
            fadeDur: 0.24,
          });
          boss.patternStep = 1;
        } else if (boss.patternStep === 1 && boss.patternTimer >= 1.68) {
          addShockwave(cx, 206, PALETTE.magenta, 54, 0.35);
          for (let k = -1; k <= 1; k++) {
            const a = aimAngle + k * 0.22;
            spawnBossBullet(cx, gunY, Math.cos(a) * 94, Math.sin(a) * 94, PALETTE.white, "needle");
          }
          boss.patternStep = 2;
        } else if (boss.patternTimer >= 2.83) {
          finishBossPattern(boss);
        }
        break;
      }

      // 強化・左右交差X-spin（チャージ1.5秒・1秒消灯停止つき！）
      case "eclipseCrossXSpin": {
        if (boss.patternStep === 0) {
          boss.sunglassFlash = 0.95;
          sound.laserCharge();
          const sy = cy + 6;
          const offsetX = 56;
          spawnRotBeam({
            ox: Math.max(24, cx - offsetX),
            oy: sy,
            followBoss: false,
            angles: [Math.PI * 0.25, Math.PI * 0.75, Math.PI * 1.25, Math.PI * 1.75],
            baseRot: 0,
            rotSpeed: 0.68,
            rotDir: 1,
            stopGo: true,
            moveDur: 0.85,
            pauseDur: 1.0,
            reverseOnResume: false,
            width: 13,
            length: 330,
            color: PALETTE.cyan,
            telegraphDur: 1.5,
            activeDur: 4.55,
            fadeDur: 0.24,
          });
          spawnRotBeam({
            ox: Math.min(SCREEN_W - 24, cx + offsetX),
            oy: sy,
            followBoss: false,
            angles: [Math.PI * 0.25, Math.PI * 0.75, Math.PI * 1.25, Math.PI * 1.75],
            baseRot: 0,
            rotSpeed: 0.68,
            rotDir: -1,
            stopGo: true,
            moveDur: 0.85,
            pauseDur: 1.0,
            reverseOnResume: false,
            width: 13,
            length: 330,
            color: PALETTE.yellow,
            telegraphDur: 1.5,
            activeDur: 4.55,
            fadeDur: 0.24,
          });
          boss.patternStep = 1;
        } else if (boss.patternTimer >= 6.35) {
          finishBossPattern(boss);
        }
        break;
      }

      // 強化・TNTクラスター×雨雷バースト（クラスター速度58・弾量を6割程度に調整）
      case "eclipseClusterRain": {
        const interval = 0.68;
        const waves = 3;
        if (boss.patternTimer >= boss.patternStep * interval) {
          const count = 2;
          for (let i = 0; i < count; i++) {
            const tx = 64 + (SCREEN_W - 128) * i + (Math.random() - 0.5) * 20;
            const tntVx = Math.max(-56, Math.min(56, (tx - cx) * 0.62));
            spawnBossBullet(cx, gunY, tntVx, 60, PALETTE.red, "tnt", {
              fuseDur: 0.96 + i * 0.16,
              burstCount: 8,
              burstSpeed: 58,
              burstRot: boss.patternAngle + i * 0.45,
            });
          }
          for (let k = -1; k <= 1; k++) {
            const a = aimAngle + k * 0.2;
            spawnBossBullet(cx, gunY, Math.cos(a) * 96, Math.sin(a) * 96, PALETTE.cyan, "needle");
          }
          sound.shoot();
          boss.patternStep += 1;
          if (boss.patternStep >= waves) finishBossPattern(boss, 2.3);
        }
        break;
      }

      // 強化・薙ぎ払い極太ビーム＋飛来回転X字ビーム
      case "eclipseDualSweep": {
        if (boss.patternStep === 0) {
          boss.sunglassFlash = 0.9;
          sound.laserCharge();
          const dir = cx < SCREEN_W / 2 ? 1 : -1;
          spawnSweepBeam({
            centerX: cx,
            startY: boss.y + 32,
            width: 58,
            color: PALETTE.magenta,
            sweepDir: dir,
            sweepSpeed: 84,
            telegraphDur: 0.82,
            activeDur: 1.2,
            followBoss: true,
          });
          boss.patternStep = 1;
        } else if (boss.patternStep === 1 && boss.patternTimer >= 0.95) {
          const px = state.player.x + PLAYER_CONFIG.width / 2;
          spawnRotBeam({
            ox: Math.max(46, Math.min(SCREEN_W - 46, px)),
            oy: boss.y + boss.h - 4,
            vx: 0,
            vy: 96,
            flying: true,
            followBoss: false,
            angles: [Math.PI * 0.25, Math.PI * 0.75, Math.PI * 1.25, Math.PI * 1.75],
            baseRot: 0,
            rotSpeed: 1.75,
            rotDir: 1,
            width: 10,
            length: 30,
            color: PALETTE.cyan,
            telegraphDur: 0.34,
            activeDur: 3.0,
            fadeDur: 0.16,
          });
          boss.patternStep = 2;
        } else if (boss.patternTimer >= 2.35) {
          finishBossPattern(boss);
        }
        break;
      }

      // 強化・左右端専用 段階別チャージ(2秒/1.5秒/1.5秒)超極太ビーム（幅232px・確率1/2）
      case "eclipseMegaCenterBeam": {
        const chargeDur = boss.phase === 1 ? 2.0 : 1.5;
        if (boss.patternStep === 0) {
          boss.sunglassFlash = chargeDur;
          sound.laserCharge();
          spawnSweepBeam({
            centerX: SCREEN_W / 2,
            startY: 46 + boss.h - 10,
            width: 232, // x = 12 ～ 244（左右端の自機テクスチャ11pxにちょうど重ならない幅！）
            color: PALETTE.magenta,
            sweepDir: 0,
            sweepSpeed: 0,
            telegraphDur: chargeDur, // 第1形態 2秒 / 第2・第3形態 1.5秒
            activeDur: 1.25,
            followBoss: false,
            isMegaCenter: true,
          });
          boss.patternStep = 1;
        } else if (boss.patternStep === 1 && boss.patternTimer >= chargeDur * 0.5) {
          sound.beamLockTick();
          boss.patternStep = 2;
        } else if (boss.patternStep === 2 && boss.patternTimer >= chargeDur) {
          state.screenFlash = 0.4;
          addShockwave(SCREEN_W / 2, 46 + boss.h - 10, PALETTE.cyan, 130, 0.48);
          boss.patternStep = 3;
        } else if (boss.patternTimer >= chargeDur + 1.55) {
          finishBossPattern(boss, 2.2);
        }
        break;
      }

      default:
        finishBossPattern(boss);
        break;
    }
  }

  function updateBossAttacks(boss, dt) {
    // 必殺技チャージ中はボス本体は攻撃しない！
    if (boss.ultimateCharging) {
      return;
    }

    if (boss.stunTimer > 0) {
      boss.stunTimer -= dt;
      return;
    }

    if (boss.cooldown > 0) {
      boss.cooldown -= dt;
      if (boss.cooldown <= 0) {
        pickNextBossPattern(boss);
      }
      return;
    }

    if (!boss.pattern) {
      pickNextBossPattern(boss);
    }

    boss.patternTimer += dt;
    const cx = boss.x + boss.w / 2;
    const cy = boss.y + boss.h / 2;
    const px = state.player.x + PLAYER_CONFIG.width / 2;
    const py = state.player.y + PLAYER_CONFIG.height / 2;
    const aimAngle = Math.atan2(py - cy, px - cx);

    if (boss.id === "seraph") {
      updateSeraphAttacks(boss, cx, cy, aimAngle);
    } else if (boss.id === "garageBang") {
      updateGarageBangAttacks(boss, cx, cy, aimAngle);
    } else if (boss.id === "muneKing") {
      updateMuneKingAttacks(boss, cx, cy, aimAngle);
    } else {
      updateEclipseKingAttacks(boss, cx, cy, aimAngle);
    }
  }

  function updatePowerTowers(boss, dt) {
    const aliveTowers = state.powerTowers.filter((t) => t.alive);
    if (aliveTowers.length === 0) return;

    const minX = 8;
    const maxX = SCREEN_W - 18;
    const minY = Math.min(136, Math.max(HUD_TOP_H + 58, boss.y + boss.h - 10));
    const maxY = PLAYER_AREA_TOP_Y - 16;

    for (const tw of aliveTowers) {
      if (tw.hitFlash > 0) tw.hitFlash -= dt;

      // 一瞬の高速ダッシュ移動
      if (tw.dashTimer > 0) {
        tw.dashTimer -= dt;
        tw.ghostTimer -= dt;
        if (tw.ghostTimer <= 0) {
          tw.ghostTimer = 0.045;
          addAfterimage(tw.x, tw.y, tw.w, tw.h, PALETTE.cyan);
        }
        tw.x = Math.max(minX, Math.min(maxX, tw.x + tw.dashVx * dt));
        tw.y = Math.max(minY, Math.min(maxY, tw.y + tw.dashVy * dt));
      } else {
        tw.dashCooldown -= dt;
        if (tw.dashCooldown <= 0) {
          tw.dashCooldown = 4.2 + Math.random() * 3.8;
          tw.dashTimer = 0.2;
          const dirX = tw.x < SCREEN_W / 2 ? 1 : -1;
          tw.dashVx = dirX * (150 + Math.random() * 55);
          tw.dashVy = (Math.random() - 0.5) * 60;
          tw.ghostTimer = 0;
        } else {
          const nt = (boss.elapsed + tw.timeOffset) * 0.62;
          const nx = state.noise.noise2D(tw.seedX, nt);
          const ny = state.noise.noise2D(tw.seedY, nt * 0.85);

          let targetVx = nx * 62;
          let targetVy = ny * 40;

          if (tw.x < minX + 16) targetVx += 55;
          if (tw.x > maxX - 16) targetVx -= 55;
          if (tw.y < minY + 10) targetVy += 45;
          if (tw.y > maxY - 10) targetVy -= 45;

          for (const other of aliveTowers) {
            if (other === tw) continue;
            const ox = tw.x - other.x;
            const oy = tw.y - other.y;
            const d2 = ox * ox + oy * oy;
            if (d2 > 0.01 && d2 < 24 * 24) {
              const d = Math.sqrt(d2);
              targetVx += (ox / d) * 48;
              targetVy += (oy / d) * 48;
            }
          }

          const blend = Math.min(1, dt * 5);
          tw.vx += (targetVx - tw.vx) * blend;
          tw.vy += (targetVy - tw.vy) * blend;
          tw.x = Math.max(minX, Math.min(maxX, tw.x + tw.vx * dt));
          tw.y = Math.max(minY, Math.min(maxY, tw.y + tw.vy * dt));
        }
      }
    }

    // 発電塔 / ウィザー核の攻撃
    const isWither = boss.id === "muneKing";
    const px = state.player.x + PLAYER_CONFIG.width / 2;
    const py = state.player.y + PLAYER_CONFIG.height / 2;

    if (isWither) {
      // ウィザー・ウェザー：2基の核からの攻撃（クールダウン2秒）＋上空からの黒嵐（石弾・雷星弾）
      state.towerFireTimer -= dt;
      if (state.towerFireTimer <= 0 && aliveTowers.length > 0 && state.enemyBullets.length < 18) {
        state.towerFireTimer = 2.0;
        const shooter = aliveTowers[state.towerFireStep % aliveTowers.length];
        state.towerFireStep += 1;
        shooter.hitFlash = 0.08;
        const tcx = shooter.x + shooter.w / 2;
        const tcy = shooter.y + shooter.h / 2;
        const ang = Math.atan2(py - tcy, px - tcx);
        for (let k = -1; k <= 1; k++) {
          const a = ang + k * 0.22;
          spawnBossBullet(tcx, tcy, Math.cos(a) * 88, Math.sin(a) * 88, PALETTE.yellow, "star");
        }
        // 上空からのウィザー・ウェザー悪天候（斜めに降る石・星弾）
        const stormX = 20 + Math.random() * (SCREEN_W - 40);
        spawnBossBullet(stormX, HUD_TOP_H + 10, (Math.random() - 0.5) * 24, 80, state.towerFireStep % 2 === 0 ? PALETTE.gray : PALETTE.orange, state.towerFireStep % 2 === 0 ? "stone" : "star");
      }
    } else {
      // ステージ2 amey戦 / ステージ4 絶対王戦：4基それぞれが独立攻撃（ウィザー核は星弾、発電塔は雨針・雨弾）
      for (const tw of aliveTowers) {
        tw.fireTimer -= dt;
        if (tw.fireTimer <= 0 && state.enemyBullets.length < 18) {
          tw.fireTimer = 1.1 + Math.random() * 0.5;
          tw.hitFlash = 0.09;
          const step = state.towerFireStep;
          state.towerFireStep += 1;
          const tcx = tw.x + tw.w / 2;
          const tcy = tw.y + tw.h / 2;
          const ang = Math.atan2(py - tcy, px - tcx);

          if (tw.kind === "witherCore") {
            spawnBossBullet(tcx, tcy, Math.cos(ang - 0.18) * 86, Math.sin(ang - 0.18) * 86, PALETTE.yellow, "star");
            spawnBossBullet(tcx, tcy, Math.cos(ang + 0.18) * 86, Math.sin(ang + 0.18) * 86, PALETTE.orange, "star");
          } else if (step % 2 === 0) {
            // 狙い撃ち針弾
            spawnBossBullet(tcx, tcy, Math.cos(ang) * 84, Math.sin(ang) * 84, PALETTE.cyan, "needle");
          } else {
            // 緩やかな2-way雨弾
            spawnBossBullet(tcx, tcy, Math.cos(ang - 0.16) * 80, Math.sin(ang - 0.16) * 80, PALETTE.yellow, "orb");
            spawnBossBullet(tcx, tcy, Math.cos(ang + 0.16) * 80, Math.sin(ang + 0.16) * 80, PALETTE.cyan, "orb");
          }
        }
      }
    }

    // 自機弾 vs 発電塔 / ウィザー核
    for (let bi = state.bullets.length - 1; bi >= 0; bi--) {
      const b = state.bullets[bi];
      let hit = false;
      for (const tw of aliveTowers) {
        if (!tw.alive) continue;
        if (rectsOverlap(b, tw)) {
          hit = true;
          tw.hp -= b.damage || 1;
          tw.hitFlash = 0.06;
          state.score += 10;
          saveHighScore();
          addExplosion(b.x + 1, b.y + 2, 0.12);
          if (tw.hp <= 0) {
            const popCol = tw.kind === "witherCore" ? PALETTE.yellow : PALETTE.cyan;
            tw.alive = false;
            state.score += 500;
            saveHighScore();
            sound.towerDown();
            addExplosion(tw.x + tw.w / 2, tw.y + tw.h / 2, 0.4);
            addShockwave(tw.x + tw.w / 2, tw.y + tw.h / 2, popCol, 44, 0.35);
            addScorePopup(tw.x + tw.w / 2, tw.y, "500", popCol);
          } else {
            sound.bossHit();
          }
          break;
        }
      }
      if (hit) state.bullets.splice(bi, 1);
    }

    const remaining = state.powerTowers.filter((t) => t.alive).length;
    updateChargeHud();

    if (boss.id === "eclipseKing") {
      if (remaining === 0 && boss.ultimateCharging) {
        boss.ultimateCharging = false;
        boss.ultimateBroken = true;
        boss.barrierActive = false;
        boss.stunTimer = 2.8;
        boss.pattern = null;
        boss.cooldown = 2.0;
        const breakDmg = boss.isGodForm ? 1500 : 80;
        boss.hp = Math.max(1, boss.hp - breakDmg);
        state.enemyBullets = [];
        state.bossBeams = [];
        state.rotBeams = [];
        state.screenFlash = 0.55;
        addShockwave(boss.x + boss.w / 2, boss.y + boss.h / 2, PALETTE.cyan, 175, 0.72);
        addScorePopup(boss.x + boss.w / 2, boss.y + 10, boss.isGodForm ? "BREAK!" : `BREAK -${breakDmg}!`, PALETTE.yellow);
        sound.ultimateBreak();
        updateChargeHud();
        showDialogue(
          boss.isGodForm ? "ダゴラ・ムネア" : "覇雨王・ムネアメ",
          "くっ……三基すべて壊しただと！？ だが、まだ俺は倒れない！",
          PALETTE.magenta,
          false,
          true
        );
      }
      return;
    }

    if (boss.id === "muneKing") {
      if (remaining === 0 && boss.ultimateCharging) {
        boss.ultimateCharging = false;
        boss.ultimateBroken = true;
        boss.barrierActive = false;
        boss.stunTimer = 2.4;
        boss.pattern = null;
        boss.cooldown = 2.0;
        boss.witherWeatherCooldown = 32.0; // 第2・第3形態中は32秒ごとに再発動可能
        // 核2基分の総体力ダメージを胸肉本体へ反映！
        const coreDamage =
          state.powerTowers.reduce((sum, tw) => sum + tw.maxHp, 0) ||
          boss.cfg.towerCount * boss.cfg.towerHp;
        boss.hp = Math.max(1, boss.hp - coreDamage);
        boss.hitFlash = 0.048;
        state.score += coreDamage * boss.cfg.hitScore;
        saveHighScore();
        state.enemyBullets = [];
        state.bossBeams = [];
        state.rotBeams = [];
        state.screenFlash = 0.5;
        addExplosion(boss.x + boss.w / 2, boss.y + boss.h / 2, 0.34);
        addShockwave(boss.x + boss.w / 2, boss.y + boss.h / 2, PALETTE.yellow, 160, 0.68);
        addScorePopup(boss.x + boss.w / 2, boss.y + 10, `BREAK -${coreDamage}!`, PALETTE.yellow);
        sound.ultimateBreak();
        updateChargeHud();
        showDialogue(
          "胸肉",
          "ぐぉっ……！ ウィザー・ウェザーの核をすべて砕かれたか！？ だが嵐は何度でも呼び戻す！！",
          PALETTE.orange,
          false,
          true
        );
      }
      return;
    }

    if (remaining === 1 && !boss.oneTowerWarned) {
      boss.oneTowerWarned = true;
      showDialogue(
        "雨帝国・amey",
        "ちっ、発電塔は残り一基か……だが、まだ間に合うぞ。",
        PALETTE.yellow,
        false,
        true
      );
    } else if (remaining === 0 && boss.ultimateCharging) {
      boss.ultimateCharging = false;
      boss.ultimateBroken = true;
      boss.barrierActive = false;
      boss.stunTimer = 1.6;
      boss.pattern = null;
      boss.cooldown = 2.0;
      state.enemyBullets = [];
      state.bossBeams = [];
      state.rotBeams = [];
      state.screenFlash = 0.45;
      addShockwave(boss.x + boss.w / 2, boss.y + boss.h / 2, PALETTE.cyan, 150, 0.65);
      sound.ultimateBreak();
      updateChargeHud();
      showDialogue(
        "雨帝国・amey",
        "くそっ……『雨の残響』を断ち切りやがったか！ だが、まだ終わりじゃないぞ！",
        PALETTE.yellow,
        false,
        true
      );
    }
  }

  // ステージ3 最終フェーズ：1分に1回、最大2体の親衛手下を召喚＆更新
  function spawnBossMinions(boss) {
    const alive = state.bossMinions.filter((m) => m.alive);
    const needed = Math.max(0, 2 - alive.length);
    if (needed <= 0) return;

    const offsets = [-46, 46];
    for (let i = 0; i < needed; i++) {
      const side = (alive.length + i) % 2;
      const mx = Math.max(12, Math.min(SCREEN_W - 22, boss.x + boss.w / 2 + offsets[side] - 5));
      const my = Math.min(130, boss.y + boss.h + 8);
      state.bossMinions.push({
        x: mx,
        y: my,
        vx: 0,
        vy: 0,
        w: 10,
        h: 8,
        hp: 12,
        maxHp: 12,
        hitFlash: 0,
        seedX: Math.random() * 200 + 300,
        seedY: Math.random() * 200 + 700,
        timeOffset: Math.random() * 20,
        fireTimer: 1.5 + i * 0.7,
        alive: true,
      });
      addShockwave(mx + 5, my + 4, PALETTE.yellow, 36, 0.35);
    }
    sound.waveAdvance();
  }

  function updateBossMinions(boss, dt) {
    // 1分に1回、最大2体まで手下を召喚（胸肉・絶対王の最終フェーズ）
    if ((boss.id === "muneKing" || boss.id === "eclipseKing") && boss.phase === 3 && !boss.ultimateCharging) {
      boss.minionTimer -= dt;
      if (boss.minionTimer <= 0) {
        boss.minionTimer = 60.0; // 次は1分後
        spawnBossMinions(boss);
      }
    }

    const aliveMinions = state.bossMinions.filter((m) => m.alive);
    if (aliveMinions.length === 0) return;

    const minX = 8;
    const maxX = SCREEN_W - 18;
    const minY = Math.min(130, Math.max(HUD_TOP_H + 56, boss.y + boss.h - 4));
    const maxY = PLAYER_AREA_TOP_Y - 18;
    const px = state.player.x + PLAYER_CONFIG.width / 2;
    const py = state.player.y + PLAYER_CONFIG.height / 2;

    for (const m of aliveMinions) {
      if (m.hitFlash > 0) m.hitFlash -= dt;
      const nt = (boss.elapsed + m.timeOffset) * 0.65;
      const nx = state.noise.noise2D(m.seedX, nt);
      const ny = state.noise.noise2D(m.seedY, nt * 0.85);
      let tvx = nx * 74;
      let tvy = ny * 44;

      if (m.x < minX + 16) tvx += 55;
      if (m.x > maxX - 16) tvx -= 55;
      if (m.y < minY + 10) tvy += 45;
      if (m.y > maxY - 10) tvy -= 45;

      const blend = Math.min(1, dt * 5);
      m.vx += (tvx - m.vx) * blend;
      m.vy += (tvy - m.vy) * blend;
      m.x = Math.max(minX, Math.min(maxX, m.x + m.vx * dt));
      m.y = Math.max(minY, Math.min(maxY, m.y + m.vy * dt));

      // 手下の狙い撃ち攻撃
      m.fireTimer -= dt;
      if (m.fireTimer <= 0 && !boss.centerLock && state.enemyBullets.length < 22) {
        m.fireTimer = 1.9 + Math.random() * 0.8;
        m.hitFlash = 0.08;
        const mcx = m.x + m.w / 2;
        const mcy = m.y + m.h;
        const ang = Math.atan2(py - mcy, px - mcx);
        spawnBossBullet(mcx, mcy, Math.cos(ang) * 90, Math.sin(ang) * 90, PALETTE.orange, "needle");
      }
    }

    // 自機弾 vs 手下
    for (let bi = state.bullets.length - 1; bi >= 0; bi--) {
      const b = state.bullets[bi];
      let hit = false;
      for (const m of aliveMinions) {
        if (!m.alive) continue;
        if (rectsOverlap(b, m)) {
          hit = true;
          m.hp -= b.damage || 1;
          m.hitFlash = 0.06;
          if (m.hp <= 0) {
            m.alive = false;
            state.score += 400;
            saveHighScore();
            sound.enemyHit();
            addExplosion(m.x + m.w / 2, m.y + m.h / 2, 0.34);
            addShockwave(m.x + m.w / 2, m.y + m.h / 2, PALETTE.yellow, 34, 0.3);
            addScorePopup(m.x + m.w / 2, m.y, "400", PALETTE.yellow);
          } else {
            sound.bossHit();
            addExplosion(b.x + 1, b.y + 1, 0.1);
          }
          break;
        }
      }
      if (hit) state.bullets.splice(bi, 1);
    }

    state.bossMinions = state.bossMinions.filter((m) => m.alive);
  }

  function updateBossFight(dt) {
    const boss = state.boss;
    if (!boss) return;

    boss.elapsed += dt;
    if (boss.hitFlash > 0) boss.hitFlash -= dt;
    if (boss.phaseBannerTimer > 0) boss.phaseBannerTimer -= dt;
    if (boss.sunglassFlash > 0) boss.sunglassFlash -= dt;
    boss.displayHp += (boss.hp - boss.displayHp) * Math.min(1, dt * 12);
    if (boss.hpSpotlightTimer > 0) {
      boss.hpSpotlightTimer = Math.max(0, boss.hpSpotlightTimer - dt);
    }

    boss.animTimer += dt * (1 + (boss.phase - 1) * 0.45);
    if (boss.animTimer >= 0.22) {
      boss.animTimer = 0;
      boss.animFrame = 1 - boss.animFrame;
    }

    if (boss.id === "seraph" && !boss.midBattleLineSaid && boss.elapsed >= 2.2) {
      boss.midBattleLineSaid = true;
      showDialogue("境界の番人・セラフ", "静寂を破る光よ、その覚悟を測ろう。", PALETTE.cyan, false, true);
    }

    if (boss.id === "garageBang") {
      if (boss.ultimateCharging) {
        boss.ultimateTimer -= dt;
        updateChargeHud();
        updatePowerTowers(boss, dt);

        if (boss.ultimateCharging && boss.ultimateTimer <= 0) {
          boss.ultimateTimer = 0;
          state.enemyBullets = [];
          state.bossBeams = [];
          state.rotBeams = [];
          state.bullets = [];
          state.magicCircle = null;
          state.mode = "ULTIMATE_BEAM";
          state.ultimateBeamTimer = 1.9;
          state.screenFlash = 0.65;
          sound.ultimateBeam();
          updateChargeHud();
          showDialogue(
            "雨帝国・amey",
            "ここまでだ。終わらない雨に沈め――『雨の残響』。",
            PALETTE.red,
            false,
            true
          );
          return;
        }
      } else if (boss.stunTimer <= 0) {
        if (boss.barrierActive) {
          boss.barrierTimer -= dt;
          if (boss.barrierTimer <= 0) {
            boss.barrierActive = false;
            boss.barrierCooldown = boss.cfg.barrierInterval;
          }
        } else {
          boss.barrierCooldown -= dt;
          if (boss.barrierCooldown <= 0) {
            boss.barrierActive = true;
            boss.barrierTimer = boss.cfg.barrierDuration;
            sound.barrierUp();
            addShockwave(boss.x + boss.w / 2, boss.y + boss.h / 2, PALETTE.cyan, 58, 0.35);
            if (boss.barrierSayCount < 2) {
              boss.barrierSayCount += 1;
              showDialogue(
                "雨帝国・amey",
                boss.barrierSayCount === 1
                  ? "雨帝国の防壁発動！ 焦りは隙を生むだけだ。"
                  : "雨帝国の防壁発動！ いくら撃とうが無駄だ。",
                PALETTE.yellow,
                false,
                true
              );
            }
          }
        }
      }
    } else if (boss.id === "muneKing") {
      if (boss.ultimateCharging) {
        boss.ultimateTimer -= dt;
        updateChargeHud();
        updatePowerTowers(boss, dt);

        if (boss.ultimateCharging && boss.ultimateTimer <= 0) {
          // チャージ完了：強化版「ウィザー・ウェザー」4段階嵐＋極太掃射 発動！
          boss.ultimateCharging = false;
          boss.ultimateTimer = 0;
          state.powerTowers = [];
          state.enemyBullets = [];
          state.bossBeams = [];
          state.rotBeams = [];
          boss.pattern = "calderaJudgment";
          boss.patternTimer = 0;
          boss.patternStep = 0;
          boss.cooldown = 0;
          boss.beamLock = true;
          updateChargeHud();
          showDialogue(
            "胸肉",
            "黒雲が満ちた――すべてを呑み込む嵐、『ウィザー・ウェザー』！",
            PALETTE.red,
            false,
            true
          );
        }
      } else {
        // 第2・第3形態で初回発動済みなら、32秒ごとに「ウィザー・ウェザー」を再発動！
        if (boss.phase >= 2 && boss.ultimateTriggered && !boss.beamLock && boss.stunTimer <= 0 && boss.hp > 25) {
          boss.witherWeatherCooldown -= dt;
          if (boss.witherWeatherCooldown <= 0) {
            boss.witherWeatherCooldown = 32.0;
            boss.ultimateCharging = true;
            boss.ultimateTimer = boss.cfg.ultimateChargeDuration;
            boss.pattern = null;
            boss.beamLock = false;
            boss.centerLock = false;
            boss.barrierActive = false;
            state.enemyBullets = [];
            state.bossBeams = [];
            state.rotBeams = [];
            state.screenFlash = 0.32;
            addShockwave(boss.x + boss.w / 2, boss.y + boss.h / 2, PALETTE.orange, 140, 0.55);
            sound.bossWarning();
            spawnPowerTowers(boss);
            showSkillBanner("ウィザー・ウェザー", PALETTE.orange, 2.4);
            showDialogue(
              "胸肉",
              "再び嵐を呼び起こす――『ウィザー・ウェザー』！",
              PALETTE.orange,
              false,
              true
            );
            return;
          }
        }
        if (boss.phase >= 2 && boss.stunTimer <= 0 && !boss.beamLock) {
          if (boss.barrierActive) {
            boss.barrierTimer -= dt;
            if (boss.barrierTimer <= 0) {
              boss.barrierActive = false;
              boss.barrierCooldown = boss.cfg.barrierInterval;
            }
          } else {
            boss.barrierCooldown -= dt;
            if (boss.barrierCooldown <= 0) {
              boss.barrierActive = true;
              boss.barrierTimer = boss.cfg.barrierDuration;
              sound.barrierUp();
              addShockwave(boss.x + boss.w / 2, boss.y + boss.h / 2, PALETTE.yellow, 70, 0.4);
              if (boss.barrierSayCount < 1) {
                boss.barrierSayCount += 1;
                showDialogue(
                  "胸肉",
                  "抑止の防壁を展開する。無力な理想など、ここで砕け散れ。",
                  PALETTE.orange,
                  false,
                  true
                );
              }
            }
          }
        }
      }
    } else if (boss.id === "eclipseKing") {
      if (!boss.worldLocked && boss.phase < 3 && boss.pattern !== "worldRecreation" && !boss.ultimateCharging) {
        boss.worldRecCooldown = Math.max(0, boss.worldRecCooldown - dt);
      }
      if (boss.ultimateCharging) {
        boss.ultimateTimer -= dt;
        updateChargeHud();
        updatePowerTowers(boss, dt);

        if (boss.ultimateCharging && boss.ultimateTimer <= 0) {
          // チャージ完了：全範囲必殺ビーム「絶対残響」発動！
          boss.ultimateCharging = false;
          boss.ultimateTimer = 0;
          state.powerTowers = [];
          state.enemyBullets = [];
          state.bossBeams = [];
          state.rotBeams = [];
          state.bullets = [];
          state.magicCircle = null;
          state.mode = "ULTIMATE_BEAM";
          state.ultimateBeamTimer = 1.9;
          state.screenFlash = 0.72;
          sound.ultimateBeam();
          updateChargeHud();
          showSkillBanner("絶対残響", PALETTE.magenta, 2.2);
          showDialogue(
            boss.isGodForm ? "ダゴラ・ムネア" : "覇雨王・ムネアメ",
            "ここまでだ。すべてを飲み込め――『絶対残響』！",
            PALETTE.red,
            false,
            true
          );
          return;
        }
      } else if (boss.phase >= 2 && boss.stunTimer <= 0 && !boss.beamLock) {
        if (boss.barrierActive) {
          boss.barrierTimer -= dt;
          if (boss.barrierTimer <= 0) {
            boss.barrierActive = false;
            boss.barrierCooldown = boss.cfg.barrierInterval;
          }
        } else {
          boss.barrierCooldown -= dt;
          if (boss.barrierCooldown <= 0) {
            boss.barrierActive = true;
            boss.barrierTimer = boss.cfg.barrierDuration;
            sound.barrierUp();
            addShockwave(boss.x + boss.w / 2, boss.y + boss.h / 2, PALETTE.magenta, 76, 0.42);
            if (boss.barrierSayCount < 2) {
              boss.barrierSayCount += 1;
              showDialogue(
                boss.isGodForm ? "ダゴラ・ムネア" : boss.phase === 3 ? "絶対王・ムネアメ" : "覇雨王・ムネアメ",
                boss.isGodForm
                  ? "神域の防壁だ。その程度の光で貫けると思うな。"
                  : "覇雨防壁、展開！ その程度の弾で俺を止められると思うなよ。",
                boss.isGodForm ? PALETTE.yellow : PALETTE.cyan,
                false,
                true
              );
            }
          }
        }
      }
    }

    // ボス移動（2D Simplex Noise + 一瞬だけ素早く移動するバーストダッシュ）
    const minBx = 10;
    const maxBx = SCREEN_W - boss.w - 10;
    const minBy =
      boss.id === "garageBang"
        ? (boss.ultimateCharging ? 66 : 44)
        : boss.id === "muneKing"
          ? (boss.ultimateCharging ? 56 : 42)
          : boss.id === "eclipseKing"
            ? (boss.ultimateCharging ? 52 : 40)
            : 42;
    const maxBy =
      boss.id === "garageBang"
        ? (boss.ultimateCharging ? 90 : 84)
        : boss.id === "muneKing"
          ? (boss.ultimateCharging ? 78 : 78)
          : boss.id === "eclipseKing"
            ? (boss.ultimateCharging ? 72 : 72)
            : 104;

    if (boss.pattern === "eclipsePhase3Event" && boss.eventTargetX !== undefined) {
      // 第3形態イベント中の移動制御（移動フィールドの左右端侵入〜中央上部帰還まで滑らかに制御）
      boss.x += (boss.eventTargetX - boss.x) * Math.min(1, dt * 8.5);
      boss.y += (boss.eventTargetY - boss.y) * Math.min(1, dt * 8.5);
      boss.vx = 0;
      boss.vy = 0;
      boss.dashTimer = 0;
    } else if (boss.centerLock) {
      // 前方超極太ビーム発射時は画面中央へ素早く移動して固定！
      const centerTargetX = (SCREEN_W - boss.w) / 2;
      const centerTargetY = boss.id === "eclipseKing" ? 46 : 48;
      boss.x += (centerTargetX - boss.x) * Math.min(1, dt * 10);
      boss.y += (centerTargetY - boss.y) * Math.min(1, dt * 10);
      boss.vx = 0;
      boss.vy = 0;
      boss.dashTimer = 0;
    } else if (boss.beamLock || boss.stunTimer > 0) {
      boss.vx *= Math.max(0, 1 - dt * 8);
      boss.vy *= Math.max(0, 1 - dt * 8);
      boss.dashTimer = 0;
    } else if (boss.dashTimer > 0) {
      boss.dashTimer -= dt;
      boss.ghostTimer -= dt;
      if (boss.ghostTimer <= 0) {
        boss.ghostTimer = 0.04;
        addAfterimage(
          boss.x,
          boss.y,
          boss.w,
          boss.h,
          boss.id === "eclipseKing"
            ? (boss.phase === 3 ? PALETTE.yellow : PALETTE.magenta)
            : boss.id === "muneKing"
              ? (boss.phase === 3 ? PALETTE.yellow : PALETTE.red)
              : (boss.phase === 3 ? PALETTE.red : PALETTE.cyan),
          boss.id === "garageBang"
            ? "garage"
            : boss.id === "muneKing"
              ? "muneKing"
              : boss.id === "eclipseKing"
                ? "eclipseKing"
                : "rect"
        );
      }
      boss.x = Math.max(minBx, Math.min(maxBx, boss.x + boss.dashVx * dt));
      boss.y = Math.max(minBy, Math.min(maxBy, boss.y + boss.dashVy * dt));
    } else {
      const godMoveMul = boss.isGodForm ? 1.2 : 1.0;
      boss.dashCooldown -= dt;
      if (boss.dashCooldown <= 0 && !boss.ultimateCharging) {
        boss.dashCooldown =
          boss.id === "eclipseKing"
            ? (4.2 + Math.random() * 2.2) / godMoveMul
            : boss.id === "muneKing"
              ? 4.4 + Math.random() * 2.4
              : 5.2 + Math.random() * 3.0;
        boss.dashTimer = 0.24;
        boss.ghostTimer = 0;
        const dirX = boss.x + boss.w / 2 < SCREEN_W / 2 ? 1 : -1;
        boss.dashVx =
          dirX *
          (boss.id === "garageBang"
            ? 235
            : boss.id === "muneKing"
              ? 255
              : boss.id === "eclipseKing"
                ? 260 * godMoveMul
                : 270);
        boss.dashVy = (Math.random() - 0.5) * 70 * godMoveMul;
        sound.dashWhoosh();
      } else {
        const baseSpdX =
          boss.id === "garageBang"
            ? 66
            : boss.id === "muneKing"
              ? 72
              : boss.id === "eclipseKing"
                ? 70
                : 86;
        const baseSpdY =
          boss.id === "garageBang"
            ? 28
            : boss.id === "muneKing"
              ? 26
              : boss.id === "eclipseKing"
                ? 24
                : 46;
        const phaseMul = (boss.phase === 1 ? 1.0 : boss.phase === 2 ? 1.2 : 1.35) * godMoveMul;
        const nt = boss.elapsed * 0.42 * phaseMul;
        const nx =
          state.noise.noise2D(boss.seedX, nt) * 0.75 +
          state.noise.noise2D(boss.seedX + 29.1, nt * 2.1) * 0.25;
        const ny =
          state.noise.noise2D(boss.seedY, nt * 0.85) * 0.75 +
          state.noise.noise2D(boss.seedY + 61.4, nt * 1.9) * 0.25;

        let targetVx = nx * baseSpdX * phaseMul;
        let targetVy = ny * baseSpdY * phaseMul;

        const soft = 22;
        if (boss.x < minBx + soft) targetVx += ((minBx + soft - boss.x) / soft) * 80;
        if (boss.x > maxBx - soft) targetVx -= ((boss.x - (maxBx - soft)) / soft) * 80;
        if (boss.y < minBy + 12) targetVy += ((minBy + 12 - boss.y) / 12) * 50;
        if (boss.y > maxBy - 12) targetVy -= ((boss.y - (maxBy - 12)) / 12) * 50;

        const blend = Math.min(1, dt * 4.5);
        boss.vx += (targetVx - boss.vx) * blend;
        boss.vy += (targetVy - boss.vy) * blend;

        boss.x = Math.max(minBx, Math.min(maxBx, boss.x + boss.vx * dt));
        boss.y = Math.max(minBy, Math.min(maxBy, boss.y + boss.vy * dt));
      }
    }

    updateBossAttacks(boss, dt);
    updateBossMinions(boss, dt);

    if (!updateEnemyBulletsAndBeams(dt)) return;

    // 自機弾 vs ボス（バリア・チャージ中・世界再創造中は無敵で被弾しない！）
    const shielded = boss.barrierActive || boss.ultimateCharging || boss.invulnAction;
    for (let bi = state.bullets.length - 1; bi >= 0; bi--) {
      const b = state.bullets[bi];
      if (rectsOverlap(b, boss)) {
        state.bullets.splice(bi, 1);

        if (shielded) {
          sound.barrierBlock();
          addExplosion(b.x + 1, b.y + 1, 0.1);
          continue;
        }

        const dmg = b.damage || 1;
        boss.hp = Math.max(0, boss.hp - dmg);
        boss.hitFlash = 0.048;
        state.score += boss.cfg.hitScore;
        saveHighScore();
        sound.bossHit();
        addExplosion(b.x + Math.floor(b.w / 2), b.y + 2, b.awakened ? 0.2 : 0.13);

        // 第3形態「ダゴラ・ムネア」（HP30000・15000以下からバー減少）：体力が削られるたび毎回ポーズ＆画面中央にセリフ表示！
        if (boss.id === "eclipseKing" && boss.isGodForm && boss.hp > 0) {
          const godMilestones = [
            { hp: 24000, text: "……愚かな足掻きだ。どれほど光ろうと、俺の体力は微動だにしない。神の器は無限だ。" },
            { hp: 15000, text: "……なんだと！？ あり得ん……神である俺の体力が、削れ始めたというのか！？" },
            { hp: 11000, text: "どういうことだ……なぜ無限のはずの力が、お前の一撃に押されている！？" },
            { hp: 7000, text: "馬鹿な……！ この俺は『ダゴラ・ムネア』だぞ……なぜ止まらん！！" },
            { hp: 3500, text: "体が崩れていく……！ 胸肉と雨、そしてお前の光……いったい何なんだ……！！" },
            { hp: 1200, text: "やめろ……消えるわけにはいかん……俺が神だ、俺が世界の理だぞ！！" },
          ];
          const idx = boss.godDmgMilestone || 0;
          if (idx < godMilestones.length && boss.hp <= godMilestones[idx].hp) {
            boss.godDmgMilestone = idx + 1;
            showBossDialogue(boss, "ダゴラ・ムネア", godMilestones[idx].text, PALETTE.yellow);
            return;
          }
        }

        // 第2形態（戦闘をポーズして画面中央にセリフ表示！）
        if (boss.hp > 0 && boss.phase === 1 && boss.hp <= boss.cfg.phase2Hp) {
          boss.phase = 2;
          boss.pattern = null;
          boss.patternIndex = 0;
          boss.beamLock = false;
          boss.centerLock = false;
          boss.invulnAction = false;
          boss.barrierActive = false;
          state.worldAccel = 0;
          boss.cooldown = boss.id === "garageBang" ? 2.0 : boss.id === "muneKing" || boss.id === "eclipseKing" ? 1.8 : 1.1;
          boss.phaseBannerTimer = 1.9;
          state.enemyBullets = [];
          state.bossBeams = [];
          state.rotBeams = [];
          state.screenFlash = 0.3;
          addShockwave(boss.x + boss.w / 2, boss.y + boss.h / 2, PALETTE.magenta, 135, 0.55);
          sound.bossPhaseShift();

          state.mode = "BOSS_PHASE_CUTSCENE";
          state.phaseTimer = 0.28; // 連射中の誤スキップ防止

          if (boss.id === "seraph") {
            showDialogue("境界の番人・セラフ", "くっ……この程度では止まらんか。ならば、旋律の速度を上げる。", PALETTE.magenta, true, true);
          } else if (boss.id === "garageBang") {
            showDialogue("雨帝国・amey", "くそ……思ったよりしぶといな。だがまだまだこれからだ、本気を見せてやる。", PALETTE.yellow, true, true);
          } else if (boss.id === "muneKing") {
            showDialogue("胸肉", "まだ退かぬか……ならば見せよう。世界を石と水へ作り変える『むえマジック』の真髄を！", PALETTE.cyan, true, true);
          } else {
            showDialogue(
              "覇雨王・ムネアメ",
              "……目障りな羽虫め。少し調子に乗せすぎたか――その脆弱な機体ごと、今すぐ捻り潰してやる。",
              PALETTE.cyan,
              true,
              true
            );
          }
          return;
        }
        // 第3形態（戦闘をポーズして画面中央にセリフ表示！）
        else if (boss.hp > 0 && boss.phase === 2 && boss.hp <= boss.cfg.phase3Hp) {
          boss.phase = 3;
          boss.pattern = null;
          boss.patternIndex = 0;
          boss.beamLock = false;
          boss.centerLock = false;
          boss.invulnAction = false;
          boss.barrierActive = false;
          state.worldAccel = 0;
          boss.cooldown =
            boss.id === "garageBang"
              ? 2.0
              : boss.id === "muneKing"
                ? 2.1
                : boss.id === "eclipseKing"
                  ? 1.9
                  : 1.1;
          boss.phaseBannerTimer = 2.4;
          state.enemyBullets = [];
          state.bossBeams = [];
          state.rotBeams = [];
          state.screenFlash = 0.45;
          addShockwave(
            boss.x + boss.w / 2,
            boss.y + boss.h / 2,
            boss.id === "muneKing" || boss.id === "eclipseKing" ? PALETTE.yellow : PALETTE.red,
            160,
            0.65
          );

          state.mode = "BOSS_PHASE_CUTSCENE";
          state.phaseTimer = 0.28; // 連射中の誤スキップ防止

          if (boss.id === "seraph") {
            sound.bossPhaseShift();
            showDialogue("境界の番人・セラフ", "くっ、ここまで押し切られるとは……だが退くわけにはいかん。終幕の調べを受け止めよ。", PALETTE.red, true, true);
          } else if (boss.id === "garageBang") {
            sound.bossPhaseShift();
            // 必殺技「雨の残響」チャージ開始 + 発電塔4基出現 + くりんセリフ！
            boss.ultimateCharging = true;
            boss.ultimateTimer = boss.cfg.ultimateChargeDuration;
            spawnPowerTowers(boss);
            showSkillBanner("雨の残響", PALETTE.cyan, 2.6);
            showDialogue("くりん", "なにかまずい予感がする。。。！", PALETTE.green, true, true);
          } else if (boss.id === "muneKing") {
            // ステージ3第3形態：BGMはそのまま継続（轟王表記なし）
            boss.name = boss.cfg.phase3Name || "OVERLORD MUNE";
            boss.minionTimer = 3.0; // 初回召喚後、1分ごとに最大2体召喚
            sound.bossPhaseShift();
            showDialogue(
              "胸肉",
              "くそっ……まだ押し切られるわけにはいかん！ この世界の秩序は誰にも渡さん――全出力で終わらせてやる！",
              PALETTE.yellow,
              true,
              true
            );
          } else {
            // ステージ4第3形態「絶対王覚醒」：BGMを『轟王の行進 ／ famol64.mp3』へ切替（セリフでは触れない）＋必ず『時計草原』イベント開始！
            boss.name = boss.cfg.phase3Name || "ABSOLUTE ECLIPSE";
            boss.minionTimer = 34.0; // イベント終了後に手下召喚を開始
            boss.worldLocked = true;
            boss.pattern = "eclipsePhase3Event";
            boss.patternTimer = 0;
            boss.patternStep = 0;
            boss.cooldown = 0;
            boss.beamLock = true;
            boss.invulnAction = true;
            state.magicCircle = null;
            sound.roaringAwaken();
            sound.playBgm(boss.cfg.phase3BgmTrack, true);
            showDialogue(
              "絶対王・ムネアメ",
              "……忌々しいゴミめ、俺の器に傷をつけおって。もう遊びは終わりだ――存在ごと完全に消し去ってやる。",
              PALETTE.yellow,
              true,
              true
            );
          }
          return;
        }
        // ステージ3(第2形態以降「ウィザー・ウェザー」)・ステージ4(第2形態から「絶対残響」) 初回チャージ開始
        else if (
          ((boss.id === "muneKing" && boss.phase >= 2) ||
            (boss.id === "eclipseKing" && boss.phase === 2)) &&
          !boss.ultimateTriggered &&
          boss.hp > 0 &&
          boss.hp <= boss.cfg.ultimateTriggerHp
        ) {
          boss.ultimateTriggered = true;
          boss.ultimateCharging = true;
          boss.ultimateTimer = boss.cfg.ultimateChargeDuration;
          boss.pattern = null;
          boss.beamLock = false;
          boss.centerLock = false;
          boss.invulnAction = false;
          boss.barrierActive = false;
          state.worldAccel = 0;
          state.magicCircle = null;
          state.enemyBullets = [];
          state.bossBeams = [];
          state.rotBeams = [];
          state.screenFlash = 0.35;
          addShockwave(
            boss.x + boss.w / 2,
            boss.y + boss.h / 2,
            boss.id === "eclipseKing" ? PALETTE.magenta : PALETTE.orange,
            145,
            0.6
          );
          sound.bossWarning();
          spawnPowerTowers(boss);
          state.mode = "BOSS_PHASE_CUTSCENE";
          state.phaseTimer = 0.28;
          showSkillBanner(boss.id === "eclipseKing" ? "絶対残響・臨界" : "ウィザー・ウェザー", PALETTE.orange, 2.6);
          showDialogue(
            "くりん",
            "なにかまずい予感がする。。。！",
            PALETTE.green,
            true,
            true
          );
          return;
        }
        // 撃破！
        else if (boss.hp <= 0) {
          state.enemyBullets = [];
          state.bossBeams = [];
          state.rotBeams = [];
          state.bossMinions = [];
          state.bullets = [];
          state.powerTowers = [];
          state.magicCircle = null;
          hideSkillBanner();
          boss.ultimateCharging = false;
          boss.barrierActive = false;
          updateChargeHud();

          state.mode = "BOSS_DEFEAT";
          state.phaseTimer = boss.id === "eclipseKing" ? 7.6 : 1.6;
          boss.defeatBurstTimer = 0;
          boss.vanishProgress = 0;
          boss.vanished = false;
          state.screenFlash = boss.id === "eclipseKing" ? 0.85 : 0.45;
          sound.stopBgm();
          sound.bossDefeatBurst();
          addShockwave(boss.x + boss.w / 2, boss.y + boss.h / 2, PALETTE.yellow, 165, 0.72);
          if (boss.id === "eclipseKing") {
            startWorldShatter();
          }

          if (boss.id === "seraph") {
            showDialogueSequence(
              [
                {
                  speaker: "境界の番人・セラフ",
                  text: "……見極めた。お前の光はまだ曇っていない。我が残光を託そう。",
                  color: PALETTE.cyan,
                },
                {
                  speaker: "境界の番人・セラフ",
                  text: "だが忘れるな。石と水、そして雨――二つの力を裏で縫い合わせている『第三の影』がいる。空の時計が鳴り止む前に見つけ出せ。",
                  color: PALETTE.cyan,
                },
                {
                  speaker: "くりん",
                  text: "第三の影、か。……受け取った。この先、空が低く垂れ込めている。雨の気配だ。",
                  color: PALETTE.green,
                },
              ],
              true,
              true
            );
          } else if (boss.id === "garageBang") {
            showDialogueSequence(
              [
                {
                  speaker: "雨帝国・amey",
                  text: "くっ……ここまでか。ちっ、真正面から押し切られるとはな。",
                  color: PALETTE.yellow,
                },
                {
                  speaker: "雨帝国・amey",
                  text: "だが妙だな……俺が武器を下ろしたのに、街の雨がまるで止まない。まるで雲の上の誰かが、俺の『雨の残響』を勝手に吸い上げているようだ。",
                  color: PALETTE.yellow,
                },
                {
                  speaker: "くりん",
                  text: "……セラフの言った通りだな。お前と胸肉の戦いの裏で、別の何かが動いている。",
                  color: PALETTE.green,
                },
                {
                  speaker: "雨帝国・amey",
                  text: "『強いものに従うのみ』――その言葉に偽りはない。道は開けよう、くりん。胸肉はカルデラの塔で待っている。気をつけろよ。",
                  color: PALETTE.yellow,
                },
                {
                  speaker: "くりん",
                  text: "……礼を言う、amey。道は確かに借りた。次はカルデラの塔か――胸肉、いい加減に決着をつけよう。",
                  color: PALETTE.green,
                },
              ],
              true,
              true
            );
          } else if (boss.id === "muneKing") {
            showDialogueSequence(
              [
                {
                  speaker: "胸肉",
                  text: "……くっ、俺の抑止力が貫かれたか。お前は結局、一度もその理想を曲げなかったな、くりん。",
                  color: PALETTE.orange,
                },
                {
                  speaker: "くりん",
                  text: "……まだ終わっていないな。塔の封印が割れて、石と水の力と雨の残響が上空へ吸い込まれていく。",
                  color: PALETTE.green,
                },
                {
                  speaker: "胸肉",
                  text: "まずいな……俺がカルデラの塔で抑え込んでいた『澱み』が、俺のむえマジックとameyの雨の残響を丸ごと奪って孵化し始めた！",
                  color: PALETTE.yellow,
                },
                {
                  speaker: "雨帝国・amey",
                  text: "……そういうことか。俺の雨が止まなかったのも、奴が裏で喰らっていたせいだな。俺たちの残滓から、とんでもない化け物が生まれやがった。",
                  color: PALETTE.cyan,
                },
                {
                  speaker: "胸肉",
                  text: "すまない、くりん……俺が力で封じようとしたせいで、かえって奴に力を与えてしまった。今はまだ体が動かんが、必ず後を追う！",
                  color: PALETTE.orange,
                },
                {
                  speaker: "くりん",
                  text: "……ああ、分かった。あの偽りの王を片付けない限り、止まった針も動き出さないらしいな。先に行ってる。",
                  color: PALETTE.green,
                },
              ],
              true,
              true
            );
          } else {
            showDialogueSequence(
              [
                {
                  speaker: "ダゴラ・ムネア",
                  text: "ぐあああああっ！！ なんだこれは……俺の体が、神の器が砕け散っていく……！！",
                  color: PALETTE.yellow,
                },
                {
                  speaker: "ダゴラ・ムネア",
                  text: "あり得ん……神であるこの俺が、たかが人間ごときに……そんな馬鹿なあああああっ！！",
                  color: PALETTE.red,
                },
                {
                  speaker: "ダゴラ・ムネア",
                  text: "消えるな……俺は世界の理そのものだ……やめろ、消えてたまるかああああっ……！！",
                  color: PALETTE.white,
                },
                {
                  speaker: "くりん",
                  text: "……消えたか。新しい空を、静かに見届けるとしよう。",
                  color: PALETTE.green,
                },
              ],
              true,
              true
            );
          }
          return;
        }
      }
    }
  }

  function update(dt) {
    state.time += dt;
    updateStars(dt);
    updateDialogue(dt);

    if (state.worldAccel > 0.01) {
      state.worldWarpScroll += (90 + Math.pow(state.worldAccel, 2.2) * 1850) * dt;
    }
    if (state.worldLabelTimer > 0) {
      state.worldLabelTimer = Math.max(0, state.worldLabelTimer - dt);
    }
    if (state.skillBannerTimer > 0 && state.mode === "BOSS_FIGHT") {
      state.skillBannerTimer = Math.max(0, state.skillBannerTimer - dt);
      if (state.skillBannerTimer <= 0) hideSkillBanner();
    }

    if (state.screenFlash > 0) {
      state.screenFlash = Math.max(0, state.screenFlash - dt * 1.4);
    }

    if (state.mode === "TITLE" || state.mode === "PAUSED") {
      return;
    }

    // ステージ1前 プロローグ（セリフを送り終えたらステージ1開始）
    if (state.mode === "STORY_INTRO") {
      if (state.phaseTimer > 0) state.phaseTimer -= dt;
      if (state.phaseTimer <= 0 && !hasActiveDialogue()) {
        startStage(0, true);
      }
      return;
    }

    // ステージ3撃破後 エンディング（セリフを送り終えたらALL_CLEARへ）
    if (state.mode === "ENDING") {
      if (state.phaseTimer > 0) state.phaseTimer -= dt;
      if (state.phaseTimer <= 0 && !hasActiveDialogue()) {
        state.mode = "ALL_CLEAR";
        state.phaseTimer = 0.6;
        if (stageTagEl) stageTagEl.textContent = "ALL CLEAR";
      }
      return;
    }

    if (state.mode === "BOSS_FIGHT" && state.worldLabelTimer > 0 && state.worldLabelText) {
      const blink = Math.floor(state.time * 12) % 2 === 0;
      ctx.fillStyle = "rgba(6, 10, 24, 0.72)";
      ctx.fillRect(24, 128, SCREEN_W - 48, 17);
      ctx.strokeStyle = blink ? PALETTE.cyan : PALETTE.yellow;
      ctx.lineWidth = 1;
      ctx.strokeRect(24, 128, SCREEN_W - 48, 17);
      drawPixelText(state.worldLabelText, SCREEN_W / 2, 133, blink ? PALETTE.white : PALETTE.cyan, 1, "center");
    }
    if (state.mode === "STAGE_INTRO") {
      state.phaseTimer -= dt;
      if (state.phaseTimer <= 0) {
        if (STAGES[state.stageIndex].bossOnly) {
          startBossIntro();
        } else {
          state.mode = "PLAYING";
        }
      }
      return;
    }

    // 爆発・ポップアップ・衝撃波・残像の更新
    for (let i = state.explosions.length - 1; i >= 0; i--) {
      state.explosions[i].timer += dt;
      if (state.explosions[i].timer >= state.explosions[i].duration) state.explosions.splice(i, 1);
    }
    for (let i = state.scorePopups.length - 1; i >= 0; i--) {
      const p = state.scorePopups[i];
      p.timer -= dt;
      p.y -= 14 * dt;
      if (p.timer <= 0) state.scorePopups.splice(i, 1);
    }
    for (let i = state.shockwaves.length - 1; i >= 0; i--) {
      state.shockwaves[i].timer += dt;
      if (state.shockwaves[i].timer >= state.shockwaves[i].duration) state.shockwaves.splice(i, 1);
    }
    for (let i = state.afterimages.length - 1; i >= 0; i--) {
      state.afterimages[i].timer += dt;
      if (state.afterimages[i].timer >= state.afterimages[i].duration) state.afterimages.splice(i, 1);
    }

    if (state.mode === "ALL_CLEAR" || state.mode === "GAME_OVER") {
      if (state.phaseTimer > 0) state.phaseTimer -= dt;
      return;
    }

    if (state.mode === "STAGE_TRANSITION") {
      updatePlayer(dt, false);
      state.phaseTimer -= dt;
      if (state.phaseTimer <= 0) {
        startStage(state.stageIndex + 1, false);
      }
      return;
    }

    if (state.mode === "ULTIMATE_BEAM") {
      state.ultimateBeamTimer -= dt;
      if (state.ultimateBeamTimer <= 0.7 && state.player.alive && !state.infiniteLives) {
        damagePlayer(true);
      } else if (state.ultimateBeamTimer <= 0 && state.infiniteLives) {
        damagePlayer(false);
        if (state.boss) {
          state.boss.ultimateCharging = false;
          state.boss.pattern = null;
          state.boss.cooldown = 2.0;
        }
        state.mode = "BOSS_FIGHT";
      }
      return;
    }

    // --- BOSS_INTRO（降臨完了＋セリフをキーで送り終えたら戦闘開始） ---
    if (state.mode === "BOSS_INTRO") {
      updatePlayer(dt, false);
      updatePlayerBullets(dt);
      const boss = state.boss;
      if (boss) {
        const dur = boss.cfg.introDuration;
        const progress = 1 - Math.max(0, state.phaseTimer / dur);
        const eased = 1 - Math.pow(1 - Math.min(1, progress * 1.25), 3);
        boss.y = -boss.h - 10 + (boss.targetY + boss.h + 10) * eased;
        boss.displayHp = Math.min(boss.maxHp, boss.maxHp * Math.min(1, progress * 1.15));
        boss.animTimer += dt;
        if (boss.animTimer >= 0.24) {
          boss.animTimer = 0;
          boss.animFrame = 1 - boss.animFrame;
        }
      }
      if (state.phaseTimer > 0) {
        state.phaseTimer -= dt;
      }
      if (state.phaseTimer <= 0 && !hasActiveDialogue()) {
        if (boss) {
          boss.y = boss.targetY;
          boss.displayHp = boss.maxHp;
          sound.playBgm(boss.cfg.bgmTrack, true); // 最初のセリフが終わって戦闘が始まる瞬間にボスBGM開始！
        }
        state.mode = "BOSS_FIGHT";
      }
      return;
    }

    // --- BOSS_DEFEAT（爆発演出＋ダゴラ・ムネア撃破時の消失・卵の殻割れ＆世界再生演出＋撃破後セリフ） ---
    if (state.mode === "BOSS_DEFEAT") {
      updatePlayer(dt, false);
      updateWorldShatter(dt);
      const boss = state.boss;
      if (state.phaseTimer > 0) state.phaseTimer -= dt;
      if (boss && !boss.vanished) {
        boss.defeatBurstTimer -= dt;
        const isEclipseDefeat = boss.id === "eclipseKing";
        if (boss.defeatBurstTimer <= 0) {
          boss.defeatBurstTimer = isEclipseDefeat ? 0.14 : 0.22;
          const rx = boss.x + Math.random() * boss.w;
          const ry = boss.y + Math.random() * boss.h;
          addExplosion(rx, ry, isEclipseDefeat ? 0.44 : 0.34);
          if (isEclipseDefeat && Math.random() < 0.45) {
            addShockwave(rx, ry, Math.random() < 0.5 ? PALETTE.yellow : PALETTE.white, 75, 0.42);
          }
          sound.bossDefeatBurst();
        }
        // ダゴラ・ムネアは殻が割れるのに合わせて光粒へ崩壊し、完全に消失する！
        if (isEclipseDefeat && state.worldShatter) {
          const wt = state.worldShatter.timer;
          if (wt >= 1.8) {
            boss.vanishProgress = Math.min(1, (wt - 1.8) / 1.7);
            if (boss.vanishProgress >= 1) {
              boss.vanished = true;
              addShockwave(boss.x + boss.w / 2, boss.y + boss.h / 2, PALETTE.white, 220, 0.85);
              state.screenFlash = 0.82;
              sound.ultimateBreak();
            }
          }
        }
      }
      if (state.phaseTimer <= 0 && !hasActiveDialogue()) {
        const stageCfg = STAGES[state.stageIndex];
        state.score += (boss ? boss.cfg.defeatBonus : 0) + stageCfg.clearBonus;
        saveHighScore();

        if (boss && !boss.vanished) {
          addShockwave(boss.x + boss.w / 2, boss.y + boss.h / 2, PALETTE.white, 165, 0.65);
        }
        state.boss = null;
        state.worldShatter = null;
        state.screenFlash = 0.55;

        if (stageCfg.lifeReward > 0) {
          state.lives += stageCfg.lifeReward;
          sound.lifeUp();
          addScorePopup(state.player.x + 5, state.player.y - 8, `+${stageCfg.lifeReward} UP!`, PALETTE.green);
        }

        if (state.stageIndex + 1 < STAGES.length) {
          state.mode = "STAGE_TRANSITION";
          state.phaseTimer = 2.6;
          sound.stageClear();
        } else {
          startEnding();
        }
      }
      return;
    }

    // --- BOSS_PHASE_CUTSCENE（形態変化・ダゴラ・ムネア会話中：戦闘を完全ポーズし、セリフ送り完了で再開） ---
    if (state.mode === "BOSS_PHASE_CUTSCENE") {
      if (state.boss && state.boss.isGodForm) {
        state.boss.displayHp += (state.boss.hp - state.boss.displayHp) * Math.min(1, dt * 4.5);
        if (state.boss.hpSpotlightTimer > 0) {
          state.boss.hpSpotlightTimer = Math.max(0, state.boss.hpSpotlightTimer - dt * 0.65);
        }
      }
      if (state.phaseTimer > 0) state.phaseTimer -= dt;
      if (state.phaseTimer <= 0 && !hasActiveDialogue()) {
        if (state.boss && state.boss.pendingGodTransform) {
          triggerDagoraMuneaTransform(state.boss);
          return;
        }
        state.mode = "BOSS_FIGHT";
      }
      return;
    }

    if (state.mode === "BOSS_FIGHT") {
      const inBossEvent = !!(state.boss && state.boss.pattern === "eclipsePhase3Event");
      updatePlayer(dt, !inBossEvent);
      updatePlayerBullets(dt);
      updateBossFight(dt);
      return;
    }

    // --- PLAYING (全3ウェーブ連続制・多彩な敵ロール＋中隊長戦) ---
    const stageCfg = STAGES[state.stageIndex];
    updatePlayer(dt, true);
    updatePlayerBullets(dt);

    state.stageElapsed += dt;
    if (state.waveBannerTimer > 0) state.waveBannerTimer = Math.max(0, state.waveBannerTimer - dt);

    const aliveEnemies = state.enemies.filter((e) => e.alive);
    const totalEnemies = state.enemies.length;
    const defeatedRatio = totalEnemies > 0 ? 1 - aliveEnemies.length / totalEnemies : 0;
    const speedBoost = 1 + stageCfg.maxSpeedBoost * defeatedRatio;

    state.enemyAnimTimer += dt * (1 + defeatedRatio * 1.4);
    if (state.enemyAnimTimer >= 0.32) {
      state.enemyAnimTimer = 0;
      state.enemyAnimFrame = 1 - state.enemyAnimFrame;
    }

    const marginX = 6;
    const minEnemyX = marginX;
    const maxEnemyX = SCREEN_W - marginX;
    const minEnemyY = HUD_TOP_H + 8;
    const dynamicMaxY = Math.min(PLAYER_AREA_TOP_Y - 10, 146 + state.stageElapsed * 1.3);
    const pxCenter = state.player.x + PLAYER_CONFIG.width / 2;
    const pyCenter = state.player.y + PLAYER_CONFIG.height / 2;

    for (const e of aliveEnemies) {
      if (e.hitFlash > 0) e.hitFlash -= dt;

      // 画面上部からの編隊突入アニメーション
      if (e.entryTimer < e.entryDuration) {
        e.entryTimer += dt;
        const t = Math.min(1, e.entryTimer / e.entryDuration);
        const eased = 1 - Math.pow(1 - t, 3);
        e.y = e.startY + (e.targetY - e.startY) * eased;
        continue;
      }

      // 一瞬だけ敵が素早く移動するバーストダッシュ！
      if (e.dashTelegraph > 0) {
        e.dashTelegraph -= dt;
        e.hitFlash = 0.04;
        if (e.dashTelegraph <= 0) {
          e.dashTimer = e.isCaptain ? 0.24 : 0.22;
          e.ghostTimer = 0;
          const ang = Math.random() * Math.PI * 2;
          const dashSpd = e.role === "sniper" ? 195 : 160 + Math.random() * 40;
          e.dashVx = Math.cos(ang) * dashSpd;
          e.dashVy = Math.sin(ang) * (dashSpd * (e.isCaptain ? 0.32 : 0.52));
          if (e.x < 40 && e.dashVx < 0) e.dashVx = -e.dashVx;
          if (e.x > SCREEN_W - 56 && e.dashVx > 0) e.dashVx = -e.dashVx;
          if (e.y < HUD_TOP_H + 28 && e.dashVy < 0) e.dashVy = -e.dashVy;
          if (e.y > dynamicMaxY - 30 && e.dashVy > 0) e.dashVy = -e.dashVy;
        }
        continue;
      }

      if (e.dashTimer > 0) {
        e.dashTimer -= dt;
        e.ghostTimer -= dt;
        if (e.ghostTimer <= 0) {
          e.ghostTimer = 0.04;
          addAfterimage(
            e.x,
            e.y,
            e.w,
            e.h,
            e.isCaptain ? PALETTE.orange : e.role === "sniper" ? PALETTE.red : e.type === "top" ? PALETTE.yellow : PALETTE.cyan
          );
        }
        e.x = Math.max(minEnemyX, Math.min(maxEnemyX - e.w, e.x + e.dashVx * dt));
        e.y = Math.max(minEnemyY, Math.min((e.isCaptain ? 92 : dynamicMaxY) - e.h, e.y + e.dashVy * dt));
        continue;
      }

      e.dashCooldown -= dt;
      if (e.dashCooldown <= 0) {
        e.dashCooldown = e.role === "sniper" ? 2.6 + Math.random() * 2.4 : 3.6 + Math.random() * 4.2;
        e.dashTelegraph = 0.14;
      }

      const maxYForEnemy = e.isCaptain ? 92 : dynamicMaxY;
      const nt = (state.stageElapsed + e.timeOffset) * e.freqMul * (1 + defeatedRatio * 0.25);
      const nx =
        state.noise.noise2D(e.seedX, nt * stageCfg.noiseFreqX) * 0.78 +
        state.noise.noise2D(e.seedX + 37.3, nt * stageCfg.noiseFreqX * 2.1) * 0.22;
      const ny =
        state.noise.noise2D(e.seedY, nt * stageCfg.noiseFreqY) * 0.78 +
        state.noise.noise2D(e.seedY + 71.7, nt * stageCfg.noiseFreqY * 2.1) * 0.22;

      let targetVx = nx * stageCfg.noiseSpeedX * e.speedMul * speedBoost;
      let targetVy = ny * stageCfg.noiseSpeedY * e.speedMul * speedBoost;

      const softZone = 20;
      if (e.x < minEnemyX + softZone) targetVx += ((minEnemyX + softZone - e.x) / softZone) * 75;
      else if (e.x + e.w > maxEnemyX - softZone) targetVx -= ((e.x + e.w - (maxEnemyX - softZone)) / softZone) * 75;

      if (e.y < minEnemyY + softZone) targetVy += ((minEnemyY + softZone - e.y) / softZone) * 65;
      else if (e.y + e.h > maxYForEnemy - softZone) targetVy -= ((e.y + e.h - (maxYForEnemy - softZone)) / softZone) * 65;

      for (const other of aliveEnemies) {
        if (other === e) continue;
        const ox = (e.x + e.w * 0.5) - (other.x + other.w * 0.5);
        const oy = (e.y + e.h * 0.5) - (other.y + other.h * 0.5);
        const distSq = ox * ox + oy * oy;
        const minDist = e.isCaptain || other.isCaptain ? 22 : 16;
        if (distSq > 0.01 && distSq < minDist * minDist) {
          const dist = Math.sqrt(distSq);
          const repel = ((minDist - dist) / minDist) * 58;
          targetVx += (ox / dist) * repel;
          targetVy += (oy / dist) * repel;
        }
      }

      const blend = Math.min(1, dt * 5.5);
      e.vx += (targetVx - e.vx) * blend;
      e.vy += (targetVy - e.vy) * blend;
      e.x = Math.max(minEnemyX, Math.min(maxEnemyX - e.w, e.x + e.vx * dt));
      e.y = Math.max(minEnemyY, Math.min(maxYForEnemy - e.h, e.y + e.vy * dt));

      // 個別ロール攻撃（スナイパー / スプレッド / 重装ボマー / 中隊長ミニボス）
      if (e.y < PLAYER_AREA_TOP_Y - 24) {
        e.fireTimer -= dt;
        if (e.fireTimer <= 0 && (e.isCaptain || state.enemyBullets.length < stageCfg.maxEnemyBullets)) {
          const ecx = e.x + e.w / 2;
          const ecy = e.y + e.h;
          const aim = Math.atan2(pyCenter - ecy, pxCenter - ecx);
          const spd = stageCfg.enemyBulletSpeed;

          if (e.isCaptain) {
            // 中隊長機：ステージ別の豪華なミニボス攻撃！
            const step = e.attackStep % 3;
            e.attackStep += 1;
            if (step === 0) {
              // 5-way扇状狙い撃ち
              for (let k = -2; k <= 2; k++) {
                const a = aim + k * 0.2;
                spawnBossBullet(ecx, ecy, Math.cos(a) * (spd * 0.96), Math.sin(a) * (spd * 0.96), PALETTE.yellow, "needle");
              }
              sound.shoot();
            } else if (step === 1) {
              // 全方向リング弾（ステージ進行で弾数アップ）
              const ringCount = stageCfg.stageNumber === 3 ? 12 : stageCfg.stageNumber === 2 ? 10 : 8;
              const rot = state.time * 1.1;
              for (let k = 0; k < ringCount; k++) {
                const a = rot + (k / ringCount) * Math.PI * 2;
                const col = stageCfg.stageNumber === 3 ? (k % 2 === 0 ? PALETTE.gray : PALETTE.cyan) : PALETTE.cyan;
                const kind = stageCfg.stageNumber === 3 && k % 2 === 0 ? "stone" : "orb";
                spawnBossBullet(ecx, e.y + e.h / 2, Math.cos(a) * 66, Math.sin(a) * 66, col, kind);
              }
              addShockwave(ecx, e.y + e.h / 2, PALETTE.yellow, 36, 0.3);
              sound.shoot();
            } else if (stageCfg.stageNumber >= 2) {
              // Stage 2 / 3 中隊長：予告付き固定前方レーザー！（Stage 3はミニTNTも添える）
              sound.laserCharge();
              spawnSweepBeam({
                centerX: ecx,
                startY: ecy,
                width: stageCfg.stageNumber === 3 ? 22 : 18,
                color: stageCfg.stageNumber === 3 ? PALETTE.red : PALETTE.magenta,
                sweepDir: 0,
                sweepSpeed: 0,
                telegraphDur: 0.78,
                activeDur: 0.75,
                followBoss: false,
              });
              if (stageCfg.stageNumber === 3) {
                spawnBossBullet(ecx, ecy, (pxCenter - ecx) * 0.35, 72, PALETTE.red, "tnt", {
                  fuseDur: 0.95,
                  burstCount: 6,
                  burstSpeed: 74,
                  burstRot: state.time,
                });
              }
            } else {
              // Stage 1 中隊長：クロス連射
              for (let k = -1; k <= 1; k++) {
                const a = aim + k * 0.26;
                spawnBossBullet(ecx, ecy, Math.cos(a) * (spd * 1.05), Math.sin(a) * (spd * 1.05), PALETTE.cyan, "star");
              }
              sound.shoot();
            }
            e.fireTimer = (stageCfg.stageNumber === 3 ? 1.55 : stageCfg.stageNumber === 2 ? 1.7 : 1.85) * 1.5;
          } else if (e.role === "sniper") {
            // 狙撃兵：高速狙い撃ち針弾（Stage 2+はわずかに開く2連）
            spawnBossBullet(ecx, ecy, Math.cos(aim) * (spd * 1.15), Math.sin(aim) * (spd * 1.15), PALETTE.red, "needle");
            if (stageCfg.stageNumber >= 2) {
              spawnBossBullet(ecx, ecy, Math.cos(aim) * (spd * 0.9), Math.sin(aim) * (spd * 0.9), PALETTE.orange, "needle");
            }
            e.fireTimer = (1.8 + Math.random() * 1.2) * 1.5;
          } else if (e.role === "spread") {
            // 拡散兵：3-way扇弾（Stage 1は2-way）
            if (stageCfg.stageNumber === 1) {
              spawnBossBullet(ecx, ecy, -24, spd * 0.88, PALETTE.orange, "orb");
              spawnBossBullet(ecx, ecy, 24, spd * 0.88, PALETTE.orange, "orb");
            } else {
              for (let k = -1; k <= 1; k++) {
                const a = Math.PI / 2 + k * 0.28;
                spawnBossBullet(ecx, ecy, Math.cos(a) * (spd * 0.9), Math.sin(a) * (spd * 0.9), PALETTE.yellow, "orb");
              }
            }
            e.fireTimer = (2.0 + Math.random() * 1.3) * 1.5;
          } else if (e.role === "bomber") {
            // 重装兵：ステージごとに特徴的な弾幕！（Stage 3は石・水弾やミニTNT！）
            if (stageCfg.stageNumber === 3) {
              if (e.attackStep % 2 === 0) {
                spawnBossBullet(ecx, ecy, (pxCenter - ecx) * 0.25, 68, PALETTE.red, "tnt", {
                  fuseDur: 0.95,
                  burstCount: 6,
                  burstSpeed: 72,
                  burstRot: Math.random() * Math.PI,
                });
              } else {
                spawnBossBullet(ecx - 4, ecy, -10, 74, PALETTE.gray, "stone");
                spawnBossBullet(ecx + 4, ecy, 10, 72, PALETTE.cyan, "water", { waveAmp: 30, waveFreq: 5.0, wavePhase: state.time });
              }
              e.attackStep += 1;
            } else {
              const ringCount = 6;
              for (let k = 0; k < ringCount; k++) {
                const a = aim + (k / ringCount) * Math.PI * 2;
                spawnBossBullet(ecx, ecy, Math.cos(a) * 62, Math.sin(a) * 62, stageCfg.stageNumber === 2 ? PALETTE.cyan : PALETTE.magenta, "star");
              }
            }
            e.fireTimer = (2.5 + Math.random() * 1.4) * 1.5;
          } else {
            // 機動兵：自機方向へ少し傾けた単発弾
            const driftX = Math.max(-28, Math.min(28, (pxCenter - ecx) * 0.25));
            spawnBossBullet(ecx, ecy, driftX, spd * 0.92, PALETTE.red, "needle");
            e.fireTimer = (2.2 + Math.random() * 1.6) * 1.5;
          }
        }
      }
    }

    if (!updateEnemyBulletsAndBeams(dt)) return;

    // 自機弾 vs 通常敵・中隊長機
    for (let bi = state.bullets.length - 1; bi >= 0; bi--) {
      const b = state.bullets[bi];
      let hit = false;
      for (const e of aliveEnemies) {
        if (!e.alive) continue;
        if (rectsOverlap(b, e)) {
          hit = true;
          e.hp -= 1;
          e.hitFlash = 0.08;
          if (e.hp <= 0) {
            e.alive = false;
            state.score += e.points;
            saveHighScore();
            if (e.isCaptain) {
              sound.towerDown();
              addExplosion(e.x + e.w / 2, e.y + e.h / 2, 0.42);
              addShockwave(e.x + e.w / 2, e.y + e.h / 2, PALETTE.yellow, 62, 0.42);
              addScorePopup(e.x + e.w / 2, e.y - 4, `${e.points}`, PALETTE.yellow);
            } else {
              sound.enemyHit();
              addExplosion(e.x + e.w / 2, e.y + e.h / 2);
              addScorePopup(e.x + e.w / 2, e.y, String(e.points), e.type === "top" ? PALETTE.cyan : PALETTE.yellow);
            }
          } else {
            sound.bossHit();
            addExplosion(b.x + 1, b.y + 1, 0.1);
          }
          break;
        }
      }
      if (hit) state.bullets.splice(bi, 1);
    }

    const playerHitbox = getPlayerHitbox();
    for (const e of state.enemies) {
      if (!e.alive) continue;
      if (rectsOverlap(e, playerHitbox) || e.y + e.h >= SCREEN_H) {
        e.alive = false;
        damagePlayer(false);
        if (state.mode !== "PLAYING") return;
      }
    }

    // ウェーブ全滅 → 次ウェーブへ（3ウェーブ完了でステージボス降臨！）
    if (state.enemies.every((e) => !e.alive)) {
      state.bossBeams = [];
      state.rotBeams = [];
      if (state.waveIndex + 1 < state.waveCount) {
        spawnStageWave(stageCfg, state.waveIndex + 1);
      } else {
        startBossIntro();
      }
    }
  }

  // ============================================================
  // 10. 描画ループ
  // ============================================================
  function drawHud() {
    ctx.fillStyle = "#080814";
    ctx.fillRect(0, 0, SCREEN_W, HUD_TOP_H);
    ctx.fillStyle = PALETTE.darkBlue;
    ctx.fillRect(0, HUD_TOP_H - 1, SCREEN_W, 1);

    drawPixelText("1UP", 6, 3, PALETTE.red, 1, "left");
    drawPixelText(String(state.score).padStart(6, "0"), 6, 12, PALETTE.white, 1, "left");

    drawPixelText("HI-SCORE", SCREEN_W / 2, 3, PALETTE.yellow, 1, "center");
    drawPixelText(String(Math.max(highScore, state.score)).padStart(6, "0"), SCREEN_W / 2, 12, PALETTE.white, 1, "center");

    const st = STAGES[state.stageIndex];
    const hudStageLabel =
      state.mode === "STORY_INTRO"
        ? "PROLOGUE"
        : state.mode === "ENDING"
          ? "EPILOGUE"
          : st.stageNumber === 4
            ? "FINAL"
            : `STAGE ${st.stageNumber}`;
    drawPixelText(hudStageLabel, SCREEN_W - 6, 3, PALETTE.cyan, 1, "right");

    if (state.infiniteLives) {
      drawSprite(SPRITES.miniShip, SCREEN_W - 26, 12, 1, COLOR_MAP, true);
      drawPixelText("X∞", SCREEN_W - 6, 12, PALETTE.white, 1, "right");
    } else {
      const lives = Math.max(0, state.lives);
      if (lives <= 4) {
        for (let i = 0; i < lives; i++) {
          drawSprite(SPRITES.miniShip, SCREEN_W - 13 - i * 10, 12, 1);
        }
      } else {
        drawSprite(SPRITES.miniShip, SCREEN_W - 32, 12, 1);
        drawPixelText(`X${lives}`, SCREEN_W - 6, 12, PALETTE.green, 1, "right");
      }
    }
  }

  function drawMoveZoneGuide() {
    ctx.fillStyle = "rgba(60, 188, 252, 0.24)";
    for (let x = 0; x < SCREEN_W; x += 6) {
      ctx.fillRect(x, PLAYER_AREA_TOP_Y, 3, 1);
    }
  }

  function drawAfterimages() {
    for (const g of state.afterimages) {
      const alpha = Math.max(0, 0.45 * (1 - g.timer / g.duration));
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = g.color;
      if (g.kind === "garage") {
        const sq = BOSS_CONFIGS.garageBang.squareSize;
        const ch = BOSS_CONFIGS.garageBang.chinHeight;
        const gx = Math.round(g.x);
        const gy = Math.round(g.y);
        ctx.beginPath();
        ctx.moveTo(gx, gy);
        ctx.lineTo(gx + sq, gy);
        ctx.lineTo(gx + sq, gy + sq);
        ctx.lineTo(gx + sq / 2, gy + sq + ch);
        ctx.lineTo(gx, gy + sq);
        ctx.closePath();
        ctx.fill();
      } else if (g.kind === "muneKing") {
        const gx = Math.round(g.x);
        const gy = Math.round(g.y);
        ctx.fillRect(gx + 6, gy + 10, g.w - 12, g.h - 14);
        ctx.fillRect(gx + 18, gy, g.w - 36, 12);
      } else if (g.kind === "eclipseKing") {
        const gx = Math.round(g.x);
        const gy = Math.round(g.y);
        ctx.fillRect(gx + 14, gy + 10, g.w - 28, g.h - 22);
        ctx.fillRect(gx + 22, gy + 1, g.w - 44, 10);
        ctx.beginPath();
        ctx.moveTo(gx + 14, gy + g.h - 14);
        ctx.lineTo(gx + g.w - 14, gy + g.h - 14);
        ctx.lineTo(gx + g.w / 2, gy + g.h);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.fillRect(Math.round(g.x), Math.round(g.y), g.w, g.h);
      }
      ctx.restore();
    }
  }

  // ステージ2ボス「MR. GARAGE-BANG」描画（shadowBlur不使用で常に60fps安定）
  function drawGarageBangBoss(boss) {
    const x = Math.round(boss.x);
    const y = Math.round(boss.y);
    const sq = boss.cfg.squareSize;
    const ch = boss.cfg.chinHeight;
    const cx = x + sq / 2;
    const cy = y + boss.h / 2;

    // 発電塔からのエネルギー供給ライン
    if (boss.ultimateCharging) {
      ctx.save();
      ctx.strokeStyle = Math.floor(state.time * 24) % 2 === 0 ? PALETTE.cyan : PALETTE.yellow;
      ctx.lineWidth = 1;
      for (const tw of state.powerTowers) {
        if (!tw.alive) continue;
        const tx = Math.round(tw.x + tw.w / 2);
        const ty = Math.round(tw.y + 2);
        const mx = Math.round((tx + cx) / 2 + Math.sin(state.time * 28 + tx) * 4);
        const my = Math.round((ty + cy) / 2 + Math.cos(state.time * 26 + ty) * 4);
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(mx, my);
        ctx.lineTo(cx, y + sq + ch - 4);
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.save();
    // 顔ベース：白い正方形 + 下辺の頂角120°二等辺三角形の尖った顎
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + sq, y);
    ctx.lineTo(x + sq, y + sq);
    ctx.lineTo(x + sq / 2, y + sq + ch);
    ctx.lineTo(x, y + sq);
    ctx.closePath();

    ctx.fillStyle = PALETTE.white;
    ctx.fill();
    if (boss.hitFlash > 0) {
      const hitAlpha = Math.min(1, boss.hitFlash / 0.048) * 0.34;
      ctx.fillStyle = `rgba(248, 216, 120, ${hitAlpha.toFixed(3)})`;
      ctx.fill();
    }

    ctx.lineWidth = 2;
    ctx.strokeStyle =
      boss.phase === 3 ? PALETTE.red :
      boss.phase === 2 ? PALETTE.magenta :
                         "#24283b";
    ctx.stroke();

    // 顎の淡い陰影
    ctx.fillStyle = "rgba(200, 210, 230, 0.35)";
    ctx.beginPath();
    ctx.moveTo(x + 1, y + sq);
    ctx.lineTo(x + sq - 1, y + sq);
    ctx.lineTo(x + sq / 2, y + sq + ch - 1);
    ctx.closePath();
    ctx.fill();

    // サングラス（目元を完全に隠す黒サングラス）
    const glassY = y + 14;
    const glassH = 12;
    ctx.fillStyle = "#05050a";
    ctx.fillRect(x, glassY + 3, sq, 3);
    ctx.fillRect(x + 4, glassY, 20, glassH);
    ctx.fillRect(x + sq - 24, glassY, 20, glassH);
    ctx.fillRect(x + 23, glassY + 2, 6, 4);

    // サングラスのハイライト閃光
    const glintX = ((state.time * 36) % 34) - 6;
    const flashBright = boss.sunglassFlash > 0 && Math.floor(state.time * 24) % 2 === 0;
    ctx.fillStyle = flashBright ? PALETTE.white : (boss.phase === 3 ? PALETTE.red : PALETTE.cyan);
    if (flashBright) {
      ctx.fillRect(x + 6, glassY + 2, 16, 3);
      ctx.fillRect(x + sq - 22, glassY + 2, 16, 3);
    } else if (glintX >= 0 && glintX < 16) {
      const gx = Math.floor(glintX);
      ctx.fillRect(x + 6 + gx, glassY + 2, 3, 2);
      ctx.fillRect(x + 5 + gx, glassY + 4, 3, 2);
      ctx.fillRect(x + sq - 22 + gx, glassY + 2, 3, 2);
      ctx.fillRect(x + sq - 23 + gx, glassY + 4, 3, 2);
    }

    // 口（シンプルな線）
    const mouthY = y + 39;
    ctx.fillStyle = "#080810";
    if (boss.stunTimer > 0) {
      ctx.fillRect(cx - 8, mouthY - 1, 16, 3);
    } else if (boss.ultimateCharging) {
      ctx.fillRect(cx - 10, mouthY, 20, 2);
      ctx.fillRect(cx + 9, mouthY - 1, 3, 2);
    } else {
      ctx.fillRect(cx - 9, mouthY, 18, 2);
    }

    // バリア / チャージシールド展開演出（終了直前1秒は点滅）
    if (boss.barrierActive || boss.ultimateCharging) {
      const endingSoon = boss.barrierActive && !boss.ultimateCharging && boss.barrierTimer < 1.0;
      const blinkSkip = endingSoon && Math.floor(state.time * 18) % 2 === 0;
      if (!blinkSkip) {
        const shieldColor = boss.ultimateCharging ? PALETTE.orange : PALETTE.cyan;
        const pulse = 0.55 + Math.sin(state.time * 14) * 0.25;
        ctx.strokeStyle = shieldColor;
        ctx.globalAlpha = pulse;
        ctx.lineWidth = 2;
        const rx = sq / 2 + 7;
        const ry = boss.h / 2 + 5;
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2 + state.time * 0.9;
          const px = cx + Math.cos(a) * rx;
          const py = cy + Math.sin(a) * ry;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.stroke();

        ctx.globalAlpha = 0.14;
        ctx.fillStyle = shieldColor;
        ctx.fill();
        ctx.globalAlpha = 1;

        const badge = boss.ultimateCharging ? "SHIELD" : "BARRIER";
        drawPixelText(badge, cx, y - 9, shieldColor, 1, "center");
      }
    }

    ctx.restore();
  }

  function drawSeraphBoss(boss) {
    const cx = boss.x + boss.w / 2;
    const cy = boss.y + boss.h / 2;
    const auraColor =
      boss.phase === 1 ? "rgba(60, 188, 252, 0.25)" :
      boss.phase === 2 ? "rgba(248, 120, 248, 0.30)" :
                         "rgba(248, 56, 0, 0.35)";

    const orbitCount = boss.phase === 3 ? 6 : 4;
    const orbitR = 13 + Math.sin(state.time * 6) * 1.5;
    for (let i = 0; i < orbitCount; i++) {
      const a = state.time * (boss.phase === 3 ? 3.2 : 2.1) + (i / orbitCount) * Math.PI * 2;
      const ox = Math.round(cx + Math.cos(a) * orbitR);
      const oy = Math.round(cy + Math.sin(a) * (orbitR * 0.72));
      ctx.fillStyle = i % 2 === 0 ? PALETTE.yellow : (boss.phase === 1 ? PALETTE.cyan : boss.phase === 2 ? PALETTE.magenta : PALETTE.red);
      ctx.fillRect(ox, oy, 2, 2);
    }

    ctx.fillStyle = auraColor;
    ctx.fillRect(Math.round(boss.x) - 2, Math.round(boss.y) - 1, boss.w + 4, boss.h + 2);

    const sprite = boss.animFrame === 0 ? SPRITES.bossA : SPRITES.bossB;
    const palette = BOSS1_PHASE_COLORS[boss.phase] || COLOR_MAP;
    drawSprite(sprite, boss.x, boss.y, 1, palette, false);
    if (boss.hitFlash > 0) {
      const hitAlpha = Math.min(1, boss.hitFlash / 0.048) * 0.36;
      ctx.fillStyle = `rgba(255, 255, 255, ${hitAlpha.toFixed(3)})`;
      ctx.fillRect(Math.round(boss.x), Math.round(boss.y), boss.w, boss.h);
    }
  }

  // ステージ3 ラスボス「轟王・胸肉」描画（王冠＋黒曜石要塞＋チェス盤肩装甲＋むえマジック核＋第3形態黄金光翼）
  function drawMuneKingBoss(boss) {
    const x = Math.round(boss.x);
    const y = Math.round(boss.y);
    const w = boss.w; // 64
    const h = boss.h; // 54
    const cx = x + w / 2;
    const cy = y + h / 2;
    const p3 = boss.phase === 3;
    const p2 = boss.phase === 2;

    // ウィザー核からのエネルギー供給ライン（カルデラ崩壊砲チャージ中）
    if (boss.ultimateCharging) {
      ctx.save();
      ctx.strokeStyle = Math.floor(state.time * 22) % 2 === 0 ? PALETTE.yellow : PALETTE.red;
      ctx.lineWidth = 2;
      for (const tw of state.powerTowers) {
        if (!tw.alive) continue;
        const tx = Math.round(tw.x + tw.w / 2);
        const ty = Math.round(tw.y + 3);
        const mx = Math.round((tx + cx) / 2 + Math.sin(state.time * 26 + tx) * 5);
        const my = Math.round((ty + cy) / 2 + Math.cos(state.time * 24 + ty) * 5);
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(mx, my);
        ctx.lineTo(cx, cy + 8);
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.save();

    // 第3形態「轟王覚醒」：背後の黄金×真紅 帝国光翼（ロアリング・ウィング）
    if (p3) {
      const flap = Math.round(Math.sin(state.time * 8) * 4);
      for (const side of [-1, 1]) {
        const baseX = side < 0 ? x + 4 : x + w - 4;
        // 外翼（真紅）
        ctx.fillStyle = PALETTE.red;
        ctx.fillRect(side < 0 ? baseX - 24 : baseX, y + 12 + flap, 24, 8);
        ctx.fillRect(side < 0 ? baseX - 30 : baseX + 4, y + 20 + flap, 26, 7);
        ctx.fillRect(side < 0 ? baseX - 20 : baseX, y + 28 + flap, 20, 6);
        // 内翼（黄金）
        ctx.fillStyle = Math.floor(state.time * 14) % 2 === 0 ? PALETTE.yellow : PALETTE.orange;
        ctx.fillRect(side < 0 ? baseX - 18 : baseX, y + 14 + flap, 18, 4);
        ctx.fillRect(side < 0 ? baseX - 22 : baseX + 2, y + 22 + flap, 20, 4);
      }
    }

    // 第2形態「むえマジック」：周囲を周回する石（灰）＆水（シアン）グリッチ粒子
    if (p2 || p3) {
      const orbCount = p3 ? 8 : 6;
      for (let i = 0; i < orbCount; i++) {
        const a = state.time * (p3 ? 3.0 : 2.2) + (i / orbCount) * Math.PI * 2;
        const ox = Math.round(cx + Math.cos(a) * 39);
        const oy = Math.round(cy + Math.sin(a) * 26);
        ctx.fillStyle = p3
          ? (i % 2 === 0 ? PALETTE.yellow : PALETTE.red)
          : (i % 2 === 0 ? PALETTE.gray : PALETTE.cyan);
        ctx.fillRect(ox - 1, oy - 1, 3, 3);
      }
    }

    // 浮遊する両肩ウィザー／TNTキャノンポッド
    const podBob = Math.round(Math.sin(state.time * 5.5) * 2);
    for (const side of [-1, 1]) {
      const px = side < 0 ? x - 2 : x + w - 10;
      const py = y + 20 + podBob * side;
      ctx.fillStyle = "#242438";
      ctx.fillRect(px, py, 12, 20);
      ctx.fillStyle = p3 ? PALETTE.yellow : PALETTE.red;
      ctx.fillRect(px + 2, py + 2, 8, 4);
      ctx.fillStyle = PALETTE.orange;
      ctx.fillRect(px + 3, py + 17, 6, 4);
    }

    // 主体：黒曜石＆深紅の要塞皇帝フレーム
    ctx.fillStyle = "#141424";
    ctx.fillRect(x + 8, y + 12, w - 16, h - 16);
    // 装甲ライン＆肩張り出し
    ctx.fillStyle = p3 ? "#5a0c0c" : "#2d1428";
    ctx.fillRect(x + 12, y + 15, w - 24, h - 22);
    if (boss.hitFlash > 0) {
      const hitAlpha = Math.min(1, boss.hitFlash / 0.048) * 0.32;
      ctx.fillStyle = `rgba(255, 255, 255, ${hitAlpha.toFixed(3)})`;
      ctx.fillRect(x + 8, y + 12, w - 16, h - 16);
    }
    ctx.strokeStyle = p3 ? PALETTE.yellow : p2 ? PALETTE.cyan : PALETTE.red;
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 8, y + 12, w - 16, h - 16);

    // 両肩のチェス盤アクセント（Checkmate-to-You の象徴）
    for (const sx of [x + 10, x + w - 20]) {
      for (let r = 0; r < 2; r++) {
        for (let c = 0; c < 3; c++) {
          ctx.fillStyle = (r + c) % 2 === 0 ? PALETTE.white : PALETTE.black;
          ctx.fillRect(sx + c * 3, y + 14 + r * 3, 3, 3);
        }
      }
    }

    // 頭頂部の黄金の王冠（轟王の象徴）
    const crownY = y + 2;
    ctx.fillStyle = PALETTE.yellow;
    ctx.fillRect(cx - 14, crownY + 6, 28, 5);
    ctx.fillRect(cx - 14, crownY + 1, 5, 6);
    ctx.fillRect(cx - 3, crownY - 1, 6, 8);
    ctx.fillRect(cx + 9, crownY + 1, 5, 6);
    // 王冠の宝石
    ctx.fillStyle = p3 ? (Math.floor(state.time * 16) % 2 === 0 ? PALETTE.white : PALETTE.red) : PALETTE.red;
    ctx.fillRect(cx - 1, crownY + 7, 2, 3);
    if (p3) {
      // 覚醒時の王冠炎エフェクト
      ctx.fillStyle = Math.floor(state.time * 20) % 2 === 0 ? PALETTE.orange : PALETTE.white;
      ctx.fillRect(cx - 13, crownY - 2, 3, 3);
      ctx.fillRect(cx - 1, crownY - 4, 2, 3);
      ctx.fillRect(cx + 10, crownY - 2, 3, 3);
    }

    // 威圧的な皇帝バイザー＆眼光
    ctx.fillStyle = PALETTE.black;
    ctx.fillRect(cx - 14, y + 21, 28, 7);
    const eyeColor = p3
      ? (Math.floor(state.time * 16) % 2 === 0 ? PALETTE.yellow : PALETTE.white)
      : p2
        ? PALETTE.cyan
        : PALETTE.red;
    ctx.fillStyle = eyeColor;
    ctx.fillRect(cx - 11, y + 23, 8, 3);
    ctx.fillRect(cx + 3, y + 23, 8, 3);

    // 胸部「むえマジック」リアクターコア（石・水・抑止の結晶）
    const coreColor = p3
      ? (Math.floor(state.time * 14) % 2 === 0 ? PALETTE.yellow : PALETTE.red)
      : p2
        ? (Math.floor(state.time * 10) % 2 === 0 ? PALETTE.cyan : PALETTE.gray)
        : PALETTE.orange;
    ctx.fillStyle = coreColor;
    ctx.beginPath();
    ctx.moveTo(cx, y + 31);
    ctx.lineTo(cx + 8, y + 38);
    ctx.lineTo(cx, y + 45);
    ctx.lineTo(cx - 8, y + 38);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = PALETTE.white;
    ctx.fillRect(cx - 2, y + 36, 4, 4);

    // 下部メインチューブ＆主砲口
    ctx.fillStyle = PALETTE.darkGray;
    ctx.fillRect(cx - 10, y + h - 7, 20, 5);
    ctx.fillStyle = p3 ? PALETTE.yellow : PALETTE.red;
    ctx.fillRect(cx - 6, y + h - 5, 12, 3);

    // 抑止力バリア / 最終必殺チャージシールド
    if (boss.barrierActive || boss.ultimateCharging) {
      const endingSoon = boss.barrierActive && !boss.ultimateCharging && boss.barrierTimer < 0.8;
      const blinkSkip = endingSoon && Math.floor(state.time * 18) % 2 === 0;
      if (!blinkSkip) {
        const shieldColor = boss.ultimateCharging ? PALETTE.red : PALETTE.yellow;
        const pulse = 0.55 + Math.sin(state.time * 14) * 0.25;
        ctx.strokeStyle = shieldColor;
        ctx.globalAlpha = pulse;
        ctx.lineWidth = 2;
        const rx = w / 2 + 10;
        const ry = h / 2 + 6;
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2 + state.time * 1.1;
          const px = cx + Math.cos(a) * rx;
          const py = cy + Math.sin(a) * ry;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.stroke();

        ctx.globalAlpha = 0.14;
        ctx.fillStyle = shieldColor;
        ctx.fill();
        ctx.globalAlpha = 1;

        const badge = boss.ultimateCharging ? "CORE SHIELD" : "DETERRENCE";
        drawPixelText(badge, cx, y - 9, shieldColor, 1, "center");
      }
    }

    ctx.restore();
  }

  // 神化最終形態「ダゴラ・ムネア」専用描画（左半分＝神々しい純白・黄金の聖神 / 右半分＝まがまがしい漆黒・深紅・紫の邪神！）
  function drawDagoraMuneaBoss(boss) {
    const x = Math.round(boss.x);
    const y = Math.round(boss.y);
    const w = boss.w; // 72
    const h = boss.h; // 68
    const cx = x + w / 2;
    const cy = y + h / 2;
    const t = state.time;
    const flap = Math.round(Math.sin(t * 7.5) * 4);
    const twitch = Math.round(Math.sin(t * 17) * 2);

    ctx.save();

    // === 1. 背後オーラ（左：神聖な黄金光輪＆後光 / 右：禍々しい深紅・紫の亀裂棘） ===
    const haloR = 46 + Math.sin(t * 4) * 2;
    // 左半円：神聖後光
    ctx.strokeStyle = "rgba(255, 250, 210, 0.78)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, haloR, Math.PI * 0.5, Math.PI * 1.5);
    ctx.stroke();
    ctx.strokeStyle = "rgba(255, 224, 120, 0.48)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, haloR - 7, Math.PI * 0.5, Math.PI * 1.5);
    ctx.stroke();
    for (let r = 0; r < 5; r++) {
      const ra = Math.PI * 0.62 + (r / 4) * Math.PI * 0.76 + Math.sin(t * 1.5) * 0.06;
      ctx.strokeStyle = r % 2 === 0 ? "rgba(255, 248, 190, 0.68)" : "rgba(255, 255, 255, 0.52)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ra) * (haloR - 6), cy + Math.sin(ra) * (haloR - 6));
      ctx.lineTo(cx + Math.cos(ra) * (haloR + 15), cy + Math.sin(ra) * (haloR + 15));
      ctx.stroke();
    }

    // 右半円：禍々しい深紅×紫の邪気棘＆亀裂光輪
    ctx.strokeStyle = "rgba(180, 18, 92, 0.8)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, haloR + 1, -Math.PI * 0.5, Math.PI * 0.5);
    ctx.stroke();
    for (let r = 0; r < 6; r++) {
      const ra = -Math.PI * 0.42 + (r / 5) * Math.PI * 0.84 + Math.cos(t * 4 + r) * 0.05;
      const sx1 = cx + Math.cos(ra) * (haloR - 5);
      const sy1 = cy + Math.sin(ra) * (haloR - 5);
      const sx2 = cx + Math.cos(ra) * (haloR + 16 + (r % 2) * 5);
      const sy2 = cy + Math.sin(ra) * (haloR + 16 + (r % 2) * 5);
      ctx.strokeStyle = r % 2 === 0 ? "#f83800" : "#b800a8";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(sx1, sy1);
      ctx.lineTo(sx2, sy2);
      ctx.stroke();
    }

    // === 2. 左右非対称の翼（左＝純白×黄金の熾天使翼 / 右＝漆黒×深紅×紫の禍々しい骨魔翼） ===
    // 左翼：神々しい3段の天使翼
    ctx.fillStyle = PALETTE.white;
    ctx.beginPath();
    ctx.moveTo(cx - 18, y + 14);
    ctx.lineTo(x - 42, y + 4 + flap);
    ctx.lineTo(x - 34, y + 16 + flap);
    ctx.lineTo(x - 48, y + 23 + flap);
    ctx.lineTo(x - 30, y + 32 + flap);
    ctx.lineTo(x - 36, y + 42 + flap);
    ctx.lineTo(cx - 14, y + 44);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = Math.floor(t * 12) % 2 === 0 ? PALETTE.yellow : "#fff4b8";
    ctx.fillRect(x - 32, y + 12 + flap, 28, 4);
    ctx.fillRect(x - 38, y + 23 + flap, 34, 4);
    ctx.fillRect(x - 26, y + 34 + flap, 24, 3);

    // 右翼：禍々しい漆黒＆深紅の棘魔翼
    ctx.fillStyle = "#16061f";
    ctx.beginPath();
    ctx.moveTo(cx + 18, y + 14);
    ctx.lineTo(x + w + 44, y + 2 + twitch);
    ctx.lineTo(x + w + 28, y + 18 + flap);
    ctx.lineTo(x + w + 48, y + 26 + twitch);
    ctx.lineTo(x + w + 26, y + 36 + flap);
    ctx.lineTo(x + w + 38, y + 48 + twitch);
    ctx.lineTo(cx + 14, y + 44);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = Math.floor(t * 14) % 2 === 0 ? PALETTE.red : PALETTE.magenta;
    ctx.lineWidth = 2;
    ctx.stroke();
    // 右翼の禍々しい発光血管＆目玉模様
    ctx.fillStyle = PALETTE.red;
    ctx.fillRect(x + w + 10, y + 14 + flap, 18, 2);
    ctx.fillRect(x + w + 14, y + 25 + twitch, 22, 2);
    ctx.fillStyle = PALETTE.magenta;
    ctx.fillRect(x + w + 18, y + 17 + flap, 5, 4);
    ctx.fillStyle = PALETTE.white;
    ctx.fillRect(x + w + 20, y + 18 + flap, 2, 2);

    // === 3. 本体シルエット（左半分＝白金の神像装甲 / 右半分＝漆黒＆深紅のひび割れた邪神殻） ===
    // 左半身ボディ（白×金）
    ctx.fillStyle = "#fffdf2";
    ctx.beginPath();
    ctx.moveTo(cx, y + 8);
    ctx.lineTo(cx - 28, y + 14);
    ctx.lineTo(cx - 30, y + 48);
    ctx.lineTo(cx, y + 65);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = PALETTE.yellow;
    ctx.fillRect(cx - 27, y + 16, 4, 30);
    ctx.fillRect(cx - 22, y + 44, 22, 3);
    ctx.strokeStyle = PALETTE.yellow;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // 右半身ボディ（漆黒×深紅の歪な邪神装甲）
    ctx.fillStyle = "#14071c";
    ctx.beginPath();
    ctx.moveTo(cx, y + 8);
    ctx.lineTo(cx + 26, y + 12);
    ctx.lineTo(cx + 32, y + 28);
    ctx.lineTo(cx + 25, y + 46);
    ctx.lineTo(cx + 30, y + 54);
    ctx.lineTo(cx, y + 65);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = PALETTE.red;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    // 右半身に走る禍々しい紫紅の亀裂
    ctx.strokeStyle = Math.floor(t * 16) % 2 === 0 ? PALETTE.magenta : PALETTE.red;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx + 4, y + 20);
    ctx.lineTo(cx + 16, y + 28);
    ctx.lineTo(cx + 26, y + 24);
    ctx.moveTo(cx + 12, y + 42);
    ctx.lineTo(cx + 24, y + 48);
    ctx.stroke();

    // === 4. 頭部・王冠（左＝気高い黄金の聖冠 / 右＝天へ歪に伸びる深紅の魔角） ===
    // 左：黄金の聖冠＆天使光輪
    ctx.fillStyle = PALETTE.yellow;
    ctx.fillRect(cx - 18, y + 4, 18, 6);
    ctx.fillRect(cx - 18, y - 2, 5, 7);
    ctx.fillRect(cx - 8, y - 5, 6, 10);
    ctx.fillStyle = PALETTE.white;
    ctx.fillRect(cx - 11, y + 5, 4, 3);
    ctx.fillRect(cx - 6, y - 7, 2, 3);

    // 右：禍々しい漆黒×真紅の湾曲魔角
    ctx.fillStyle = "#260828";
    ctx.beginPath();
    ctx.moveTo(cx, y + 9);
    ctx.lineTo(cx + 18, y + 9);
    ctx.lineTo(cx + 26, y - 8);
    ctx.lineTo(cx + 16, y + 1);
    ctx.lineTo(cx + 10, y - 9);
    ctx.lineTo(cx + 3, y + 2);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = PALETTE.red;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // === 5. 顔と眼光（左＝神聖な黄金白の静謐な瞳 / 右＝禍々しい真紅縦瞳孔＋額の不気味な複眼） ===
    // 左半分の神聖な瞳
    ctx.fillStyle = "#e8c456";
    ctx.fillRect(cx - 20, y + 22, 16, 8);
    ctx.fillStyle = PALETTE.white;
    ctx.fillRect(cx - 18, y + 24, 12, 4);
    ctx.fillStyle = "#fff4b8";
    ctx.fillRect(cx - 14, y + 25, 4, 2);

    // 右半分の禍々しい複眼＆真紅の縦瞳孔
    ctx.fillStyle = "#050208";
    ctx.fillRect(cx + 4, y + 21, 17, 10);
    const evilFlash = Math.floor(t * 20) % 2 === 0;
    ctx.fillStyle = evilFlash ? PALETTE.red : PALETTE.magenta;
    ctx.fillRect(cx + 6, y + 23, 13, 6);
    ctx.fillStyle = PALETTE.black;
    ctx.fillRect(cx + 12, y + 23, 2, 6); // 縦に裂けた邪神の瞳孔
    ctx.fillStyle = PALETTE.white;
    ctx.fillRect(cx + 12, y + 25, 2, 2);
    // 右額の小さな第二の瞳
    ctx.fillStyle = PALETTE.red;
    ctx.fillRect(cx + 11, y + 14, 5, 3);
    ctx.fillStyle = PALETTE.yellow;
    ctx.fillRect(cx + 13, y + 15, 1, 1);

    // 口元（左は静かな一文字、右は歪に裂けた暗い裂け目）
    ctx.fillStyle = "#8a6d20";
    ctx.fillRect(cx - 11, y + 40, 11, 2);
    ctx.fillStyle = PALETTE.red;
    ctx.fillRect(cx, y + 39, 13, 3);
    ctx.fillStyle = PALETTE.black;
    ctx.fillRect(cx + 2, y + 40, 9, 2);

    // === 6. 中央の境界裂け目＆神邪融合コア ===
    ctx.fillStyle = Math.floor(t * 18) % 2 === 0 ? PALETTE.yellow : PALETTE.white;
    ctx.fillRect(cx - 1, y + 8, 1, 56);
    ctx.fillStyle = Math.floor(t * 18) % 2 === 0 ? PALETTE.red : PALETTE.magenta;
    ctx.fillRect(cx, y + 8, 1, 56);

    // 中央神核（左半分＝黄金光 / 右半分＝深紅魔光）
    ctx.fillStyle = PALETTE.yellow;
    ctx.beginPath();
    ctx.moveTo(cx, y + 46);
    ctx.lineTo(cx - 7, y + 53);
    ctx.lineTo(cx, y + 60);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = PALETTE.red;
    ctx.beginPath();
    ctx.moveTo(cx, y + 46);
    ctx.lineTo(cx + 7, y + 53);
    ctx.lineTo(cx, y + 60);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = PALETTE.white;
    ctx.fillRect(cx - 2, y + 51, 4, 4);

    // 周囲を舞う粒子（左＝黄金光粒 / 右＝深紅・紫の禍気）
    for (let i = 0; i < 6; i++) {
      const ly = y + 6 + (((i * 15 - t * 28) % 54) + 54) % 54;
      ctx.fillStyle = i % 2 === 0 ? "#fff4b8" : PALETTE.yellow;
      ctx.fillRect(cx - 34 - (i % 3) * 5, Math.round(ly), 2, 2);
      const ry = y + 6 + (((i * 17 - t * 34) % 54) + 54) % 54;
      ctx.fillStyle = i % 2 === 0 ? PALETTE.red : PALETTE.magenta;
      ctx.fillRect(cx + 32 + (i % 3) * 5, Math.round(ry), 2, 2);
    }

    // ヒット時の控えめな発光フラッシュ
    if (boss.hitFlash > 0) {
      const hitAlpha = Math.min(1, boss.hitFlash / 0.048) * 0.3;
      ctx.fillStyle = `rgba(255, 255, 255, ${hitAlpha.toFixed(3)})`;
      ctx.fillRect(cx - 28, y + 10, 56, 54);
    }

    // 絶対バスター発動前 1.5秒チャージリング演出
    if (boss.pattern === "absoluteBuster" && boss.patternTimer < 1.5) {
      const prog = Math.min(1, boss.patternTimer / 1.5);
      const blink = Math.floor(t * 22) % 2 === 0;
      const rad = Math.max(8, Math.round(52 * (1 - prog)));
      ctx.strokeStyle = blink ? PALETTE.yellow : PALETTE.white;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy + 4, rad, 0, Math.PI * 2);
      ctx.stroke();
      drawPixelText(`CHARGE ${(1.5 - boss.patternTimer).toFixed(1)}`, cx, y - 10, blink ? PALETTE.yellow : PALETTE.white, 1, "center");
    }

    // 防壁演出
    if (boss.barrierActive) {
      const endingSoon = boss.barrierTimer < 0.8;
      const blinkSkip = endingSoon && Math.floor(t * 18) % 2 === 0;
      if (!blinkSkip) {
        const pulse = 0.58 + Math.sin(t * 14) * 0.25;
        ctx.strokeStyle = PALETTE.yellow;
        ctx.globalAlpha = pulse;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(cx, cy, w / 2 + 16, h / 2 + 12, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
        drawPixelText("DIVINE BARRIER", cx, y - 12, PALETTE.yellow, 1, "center");
      }
    }

    ctx.restore();
  }

  // ステージ4 真・ラスボス「覇雨王・ムネアメ / 絶対王」描画（胸肉の王冠＆要塞装甲 × 雨の白顔・120°顎・サングラス合体！shadowBlur不使用）
  function drawEclipseBoss(boss) {
    if (boss.isGodForm) {
      drawDagoraMuneaBoss(boss);
      return;
    }
    const x = Math.round(boss.x);
    const y = Math.round(boss.y);
    const w = boss.w; // 72
    const h = boss.h; // 68
    const cx = x + w / 2;
    const cy = y + h / 2;
    const p3 = boss.phase === 3;
    const p2 = boss.phase === 2;

    // 発電塔＋ウィザー核からのエネルギー供給ライン
    if (boss.ultimateCharging) {
      ctx.save();
      ctx.lineWidth = 2;
      for (const tw of state.powerTowers) {
        if (!tw.alive) continue;
        const isWither = tw.kind === "witherCore";
        ctx.strokeStyle = isWither
          ? (Math.floor(state.time * 22) % 2 === 0 ? PALETTE.yellow : PALETTE.red)
          : (Math.floor(state.time * 22) % 2 === 0 ? PALETTE.cyan : PALETTE.white);
        const tx = Math.round(tw.x + tw.w / 2);
        const ty = Math.round(tw.y + 3);
        const mx = Math.round((tx + cx) / 2 + Math.sin(state.time * 26 + tx) * 5);
        const my = Math.round((ty + cy) / 2 + Math.cos(state.time * 24 + ty) * 5);
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(mx, my);
        ctx.lineTo(cx, cy + 16);
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.save();

    // 第3形態「絶対王覚醒」：左右非対称の双翼（左＝雨雷のシアン翼、右＝轟王の黄金×真紅翼！）
    if (p3) {
      const flap = Math.round(Math.sin(state.time * 8.5) * 4);
      // 左翼（雨帝国：蒼×白雷光翼）
      ctx.fillStyle = PALETTE.cyan;
      ctx.fillRect(x - 24, y + 14 + flap, 28, 8);
      ctx.fillRect(x - 32, y + 23 + flap, 34, 7);
      ctx.fillRect(x - 20, y + 32 + flap, 24, 6);
      ctx.fillStyle = Math.floor(state.time * 16) % 2 === 0 ? PALETTE.white : PALETTE.blue;
      ctx.fillRect(x - 20, y + 16 + flap, 22, 4);
      ctx.fillRect(x - 26, y + 25 + flap, 26, 3);

      // 右翼（轟王：真紅×黄金帝国翼）
      ctx.fillStyle = PALETTE.red;
      ctx.fillRect(x + w - 4, y + 14 + flap, 28, 8);
      ctx.fillRect(x + w - 2, y + 23 + flap, 34, 7);
      ctx.fillRect(x + w - 4, y + 32 + flap, 24, 6);
      ctx.fillStyle = Math.floor(state.time * 16) % 2 === 0 ? PALETTE.yellow : PALETTE.orange;
      ctx.fillRect(x + w - 2, y + 16 + flap, 22, 4);
      ctx.fillRect(x + w, y + 25 + flap, 26, 3);
    }

    // 第2・第3形態：融合オーブ（石・水・黄金）の周回演出
    if (p2 || p3) {
      const orbCount = p3 ? 10 : 6;
      for (let i = 0; i < orbCount; i++) {
        const a = state.time * (p3 ? 3.2 : 2.3) + (i / orbCount) * Math.PI * 2;
        const ox = Math.round(cx + Math.cos(a) * 44);
        const oy = Math.round(cy + Math.sin(a) * 32);
        ctx.fillStyle = i % 3 === 0 ? PALETTE.cyan : i % 3 === 1 ? PALETTE.yellow : PALETTE.magenta;
        ctx.fillRect(ox - 1, oy - 1, 3, 3);
      }
    }

    // 胸肉側の黒曜石ショルダー装甲＆浮遊キャノンポッド
    const podBob = Math.round(Math.sin(state.time * 6) * 2);
    for (const side of [-1, 1]) {
      const px = side < 0 ? x - 3 : x + w - 9;
      const py = y + 22 + podBob * side;
      ctx.fillStyle = "#18162c";
      ctx.fillRect(px, py, 12, 22);
      ctx.fillStyle = side < 0 ? PALETTE.cyan : PALETTE.red;
      ctx.fillRect(px + 2, py + 2, 8, 4);
      ctx.fillStyle = p3 ? PALETTE.yellow : PALETTE.magenta;
      ctx.fillRect(px + 3, py + 18, 6, 4);
    }

    // 要塞フレーム（チェス盤の肩当て）
    ctx.fillStyle = "#141428";
    ctx.fillRect(x + 4, y + 14, w - 8, 40);
    if (boss.hitFlash > 0) {
      const hitAlpha = Math.min(1, boss.hitFlash / 0.048) * 0.3;
      ctx.fillStyle = `rgba(255, 255, 255, ${hitAlpha.toFixed(3)})`;
      ctx.fillRect(x + 4, y + 14, w - 8, 40);
    }
    ctx.strokeStyle = p3 ? PALETTE.yellow : p2 ? PALETTE.magenta : PALETTE.cyan;
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 4, y + 14, w - 8, 40);

    for (const sx of [x + 6, x + w - 15]) {
      for (let r = 0; r < 2; r++) {
        for (let c = 0; c < 3; c++) {
          ctx.fillStyle = (r + c) % 2 === 0 ? PALETTE.white : PALETTE.black;
          ctx.fillRect(sx + c * 3, y + 16 + r * 3, 3, 3);
        }
      }
    }

    // 中央フェイス：ameyの白い正方形（44×38）＋120°の尖った顎（高さ13px）
    const faceW = 44;
    const faceH = 38;
    const chinH = 13;
    const fx = cx - faceW / 2;
    const fy = y + 12;

    ctx.beginPath();
    ctx.moveTo(fx, fy);
    ctx.lineTo(fx + faceW, fy);
    ctx.lineTo(fx + faceW, fy + faceH);
    ctx.lineTo(cx, fy + faceH + chinH);
    ctx.lineTo(fx, fy + faceH);
    ctx.closePath();

    ctx.fillStyle = PALETTE.white;
    ctx.fill();
    if (boss.hitFlash > 0) {
      const hitAlpha = Math.min(1, boss.hitFlash / 0.048) * 0.32;
      ctx.fillStyle = `rgba(248, 216, 120, ${hitAlpha.toFixed(3)})`;
      ctx.fill();
    }
    ctx.lineWidth = 2;
    ctx.strokeStyle = p3 ? PALETTE.yellow : p2 ? PALETTE.magenta : "#20243a";
    ctx.stroke();

    // 顎の淡い陰影＋融合リアクターコア
    ctx.fillStyle = "rgba(180, 210, 240, 0.35)";
    ctx.beginPath();
    ctx.moveTo(fx + 1, fy + faceH);
    ctx.lineTo(fx + faceW - 1, fy + faceH);
    ctx.lineTo(cx, fy + faceH + chinH - 1);
    ctx.closePath();
    ctx.fill();

    // 顎中央の融合コア（石×水×雷）
    ctx.fillStyle = p3
      ? (Math.floor(state.time * 16) % 2 === 0 ? PALETTE.yellow : PALETTE.cyan)
      : PALETTE.magenta;
    ctx.fillRect(cx - 3, fy + faceH + 2, 6, 5);
    ctx.fillStyle = PALETTE.white;
    ctx.fillRect(cx - 1, fy + faceH + 3, 2, 3);

    // 頭頂部：胸肉の黄金王冠（白顔の上に戴冠！）
    const crownY = y + 1;
    ctx.fillStyle = PALETTE.yellow;
    ctx.fillRect(cx - 16, crownY + 6, 32, 5);
    ctx.fillRect(cx - 16, crownY + 1, 5, 6);
    ctx.fillRect(cx - 3, crownY - 1, 6, 8);
    ctx.fillRect(cx + 11, crownY + 1, 5, 6);
    // 王冠の双宝石（左＝シアン雨宝石、右＝真紅轟王宝石）
    ctx.fillStyle = PALETTE.cyan;
    ctx.fillRect(cx - 8, crownY + 7, 3, 3);
    ctx.fillStyle = PALETTE.red;
    ctx.fillRect(cx + 5, crownY + 7, 3, 3);
    ctx.fillStyle = PALETTE.white;
    ctx.fillRect(cx - 1, crownY + 7, 2, 3);
    if (p3) {
      ctx.fillStyle = Math.floor(state.time * 20) % 2 === 0 ? PALETTE.cyan : PALETTE.yellow;
      ctx.fillRect(cx - 15, crownY - 2, 3, 3);
      ctx.fillRect(cx - 1, crownY - 4, 2, 3);
      ctx.fillRect(cx + 12, crownY - 2, 3, 3);
    }

    // 目元：ameyの黒サングラス（左レンズ＝シアン光、右レンズ＝真紅/黄金オッドアイ閃光！）
    const glassY = fy + 10;
    const glassH = 11;
    ctx.fillStyle = "#05050a";
    ctx.fillRect(fx, glassY + 3, faceW, 3);
    ctx.fillRect(fx + 3, glassY, 17, glassH);
    ctx.fillRect(fx + faceW - 20, glassY, 17, glassH);
    ctx.fillRect(cx - 3, glassY + 2, 6, 4);

    const flashBright = boss.sunglassFlash > 0 && Math.floor(state.time * 24) % 2 === 0;
    ctx.fillStyle = flashBright ? PALETTE.white : PALETTE.cyan;
    ctx.fillRect(fx + 5, glassY + 3, 13, 3);
    ctx.fillStyle = flashBright ? PALETTE.white : (p3 ? PALETTE.yellow : PALETTE.red);
    ctx.fillRect(fx + faceW - 18, glassY + 3, 13, 3);

    // 口（シンプルな線）
    const mouthY = fy + 29;
    ctx.fillStyle = "#080810";
    if (boss.stunTimer > 0) {
      ctx.fillRect(cx - 7, mouthY - 1, 14, 3);
    } else {
      ctx.fillRect(cx - 9, mouthY, 18, 2);
    }

    // 絶対バスター発動前 1.5秒チャージリング演出
    if (boss.pattern === "absoluteBuster" && boss.patternTimer < 1.5) {
      const prog = Math.min(1, boss.patternTimer / 1.5);
      const blink = Math.floor(state.time * 22) % 2 === 0;
      const rad = Math.max(8, Math.round(52 * (1 - prog)));
      ctx.strokeStyle = blink ? PALETTE.cyan : PALETTE.yellow;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy + 4, rad, 0, Math.PI * 2);
      ctx.stroke();
      drawPixelText(`CHARGE ${(1.5 - boss.patternTimer).toFixed(1)}`, cx, y - 9, blink ? PALETTE.cyan : PALETTE.white, 1, "center");
    }

    // 世界再創造中（無敵オーラ＆プリズムリング演出）
    if (boss.invulnAction) {
      const blink = Math.floor(state.time * 18) % 2 === 0;
      const rx = w / 2 + 12 + Math.sin(state.time * 10) * 2;
      const ry = h / 2 + 8 + Math.cos(state.time * 10) * 2;
      ctx.strokeStyle = blink ? PALETTE.cyan : PALETTE.white;
      ctx.globalAlpha = 0.78;
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + state.time * 2.2;
        const px = cx + Math.cos(a) * rx;
        const py = cy + Math.sin(a) * ry;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
      ctx.globalAlpha = 0.14;
      ctx.fillStyle = PALETTE.cyan;
      ctx.fill();
      ctx.globalAlpha = 1;
      drawPixelText("INVINCIBLE", cx, y - 9, blink ? PALETTE.cyan : PALETTE.yellow, 1, "center");
    }

    // 覇雨防壁 / 臨界シールド
    if (boss.barrierActive || boss.ultimateCharging) {
      const endingSoon = boss.barrierActive && !boss.ultimateCharging && boss.barrierTimer < 0.8;
      const blinkSkip = endingSoon && Math.floor(state.time * 18) % 2 === 0;
      if (!blinkSkip) {
        const shieldColor = boss.ultimateCharging
          ? (Math.floor(state.time * 14) % 2 === 0 ? PALETTE.red : PALETTE.cyan)
          : PALETTE.magenta;
        const pulse = 0.58 + Math.sin(state.time * 14) * 0.25;
        ctx.strokeStyle = shieldColor;
        ctx.globalAlpha = pulse;
        ctx.lineWidth = 2;
        const rx = w / 2 + 10;
        const ry = h / 2 + 6;
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2 + state.time * 1.15;
          const px = cx + Math.cos(a) * rx;
          const py = cy + Math.sin(a) * ry;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.stroke();

        ctx.globalAlpha = 0.14;
        ctx.fillStyle = shieldColor;
        ctx.fill();
        ctx.globalAlpha = 1;

        const badge = boss.ultimateCharging ? "CORE SHIELD" : "ECLIPSE BARRIER";
        drawPixelText(badge, cx, y - 9, shieldColor, 1, "center");
      }
    }

    ctx.restore();
  }

  // プロローグ演出イラスト（画面中央セリフの下に綺麗に収まる配置）
  function drawPrologueScene(scene) {
    const panelX = 20;
    const panelY = 142;
    const panelW = SCREEN_W - 40;
    const panelH = 78;

    ctx.fillStyle = "rgba(8, 12, 28, 0.85)";
    ctx.fillRect(panelX, panelY, panelW, panelH);
    ctx.strokeStyle = PALETTE.cyan;
    ctx.lineWidth = 1;
    ctx.strokeRect(panelX, panelY, panelW, panelH);

    const cx = SCREEN_W / 2;
    const cy = panelY + 42;

    if (scene === "golden") {
      drawPixelText("THE OLD EMPIRE", cx, panelY + 7, PALETTE.yellow, 1, "center");
      drawSprite(SPRITES.player, cx - 36, cy - 2, 2);
      ctx.fillStyle = PALETTE.yellow;
      ctx.fillRect(cx + 16, cy - 4, 18, 4);
      ctx.fillRect(cx + 16, cy - 8, 4, 4);
      ctx.fillRect(cx + 23, cy - 10, 4, 6);
      ctx.fillRect(cx + 30, cy - 8, 4, 4);
      ctx.fillStyle = PALETTE.red;
      ctx.fillRect(cx + 14, cy + 1, 22, 16);
      drawPixelText("KURIN", cx - 25, panelY + 69, PALETTE.green, 1, "center");
      drawPixelText("MUNE", cx + 25, panelY + 69, PALETTE.orange, 1, "center");
    } else if (scene === "munemagic") {
      drawPixelText("MUNE MAGIC", cx, panelY + 7, PALETTE.cyan, 1, "center");
      for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 12; c++) {
          const isWater = (r + c + Math.floor(state.time * 3)) % 2 === 0;
          ctx.fillStyle = isWater ? PALETTE.cyan : PALETTE.gray;
          ctx.fillRect(panelX + 20 + c * 15, panelY + 24 + r * 13, 12, 9);
        }
      }
      drawPixelText("STONE & WATER", cx, panelY + 69, PALETTE.white, 1, "center");
    } else if (scene === "coldwar") {
      drawPixelText("THREE FORCES", cx, panelY + 7, PALETTE.magenta, 1, "center");
      ctx.fillStyle = PALETTE.darkGray;
      ctx.fillRect(cx - 2, panelY + 20, 4, 44);
      drawSprite(SPRITES.player, panelX + 28, cy + 2, 1);
      drawSprite(SPRITES.enemy2TopA, cx - 18, panelY + 24, 1);
      drawSprite(SPRITES.enemy3TopA, panelX + panelW - 44, cy + 2, 1);
      drawPixelText("KURIN", panelX + 34, panelY + 69, PALETTE.green, 1, "center");
      drawPixelText("AMEY", cx, panelY + 69, PALETTE.yellow, 1, "center");
      drawPixelText("MUNE", panelX + panelW - 38, panelY + 69, PALETTE.red, 1, "center");
    } else if (scene === "caldera") {
      drawPixelText("CALDERA BORDER", cx, panelY + 7, PALETTE.orange, 1, "center");
      ctx.fillStyle = "rgba(248, 56, 0, 0.25)";
      ctx.fillRect(panelX + 2, panelY + 19, panelW - 4, 46);
      ctx.fillStyle = "#3a1414";
      ctx.beginPath();
      ctx.moveTo(panelX + 8, panelY + 66);
      ctx.lineTo(panelX + 64, panelY + 34);
      ctx.lineTo(cx, panelY + 52);
      ctx.lineTo(panelX + panelW - 64, panelY + 34);
      ctx.lineTo(panelX + panelW - 8, panelY + 66);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = PALETTE.darkGray;
      ctx.fillRect(cx - 5, panelY + 21, 10, 44);
      ctx.fillStyle = Math.floor(state.time * 8) % 2 === 0 ? PALETTE.yellow : PALETTE.red;
      ctx.fillRect(cx - 2, panelY + 24, 4, 4);
      drawPixelText("THE SPIRE AWAITS", cx, panelY + 69, PALETTE.yellow, 1, "center");
    } else {
      drawPixelText("SORTIE : KURIN", cx, panelY + 7, PALETTE.green, 1, "center");
      const bob = Math.round(Math.sin(state.time * 6) * 3);
      drawSprite(SPRITES.player, cx - 11, cy - 8 + bob, 2);
      const thr = Math.floor(state.time * 20) % 2 === 0 ? SPRITES.thrusterA : SPRITES.thrusterB;
      drawSprite(thr, cx - 11, cy + 12 + bob, 2);
      drawPixelText("FOR A QUIET DAWN", cx, panelY + 69, PALETTE.white, 1, "center");
    }

    drawPixelText("PROLOGUE", SCREEN_W / 2, 226, PALETTE.darkGray, 1, "center");
  }

  // エンディング演出イラスト（画面中央セリフの下に綺麗に収まる配置）
  function drawEndingScene(scene) {
    const panelX = 20;
    const panelY = 142;
    const panelW = SCREEN_W - 40;
    const panelH = 78;

    ctx.fillStyle = "rgba(8, 18, 34, 0.85)";
    ctx.fillRect(panelX, panelY, panelW, panelH);
    ctx.strokeStyle = PALETTE.yellow;
    ctx.lineWidth = 1;
    ctx.strokeRect(panelX, panelY, panelW, panelH);

    const cx = SCREEN_W / 2;
    const cy = panelY + 42;

    if (scene === "eclipse_break") {
      drawPixelText("SKY UNBOUND", cx, panelY + 7, PALETTE.cyan, 1, "center");
      // 砕けた境界の空から差し込む光の柱
      ctx.fillStyle = "rgba(60, 188, 252, 0.24)";
      ctx.fillRect(cx - 26, panelY + 18, 52, 46);
      ctx.fillStyle = "rgba(248, 216, 120, 0.35)";
      ctx.fillRect(cx - 10, panelY + 18, 20, 46);
      ctx.fillStyle = PALETTE.white;
      ctx.fillRect(cx - 2, panelY + 18, 4, 46);
      for (let i = 0; i < 10; i++) {
        const a = state.time * 1.8 + (i / 10) * Math.PI * 2;
        const px = Math.round(cx + Math.cos(a) * (24 + (i % 3) * 12));
        const py = Math.round(cy + Math.sin(a) * 14);
        ctx.fillStyle = i % 2 === 0 ? PALETTE.cyan : PALETTE.yellow;
        ctx.fillRect(px, py, 2, 2);
      }
      drawPixelText("THE LONG NIGHT ENDS", cx, panelY + 69, PALETTE.white, 1, "center");
    } else if (scene === "two_crowns") {
      drawPixelText("TWO ECHOES", cx, panelY + 7, PALETTE.yellow, 1, "center");
      // 静かに光へ還る黄金の王冠（胸肉）とサングラス（amey）
      ctx.fillStyle = PALETTE.yellow;
      ctx.fillRect(cx - 40, cy - 2, 22, 5);
      ctx.fillRect(cx - 40, cy - 7, 4, 5);
      ctx.fillRect(cx - 31, cy - 9, 4, 7);
      ctx.fillRect(cx - 22, cy - 7, 4, 5);
      ctx.fillStyle = PALETTE.white;
      ctx.fillRect(cx + 16, cy - 8, 22, 14);
      ctx.fillStyle = PALETTE.black;
      ctx.fillRect(cx + 17, cy - 4, 20, 5);
      ctx.fillStyle = PALETTE.cyan;
      ctx.fillRect(cx + 19, cy - 3, 5, 2);
      ctx.fillRect(cx + 30, cy - 3, 5, 2);
      drawPixelText("MUNE   &   AMEY", cx, panelY + 69, PALETTE.cyan, 1, "center");
    } else if (scene === "horizon") {
      drawPixelText("A NEW WORLD", cx, panelY + 7, PALETTE.orange, 1, "center");
      // 朝焼けの地平線と昇る太陽
      ctx.fillStyle = "rgba(252, 160, 68, 0.28)";
      ctx.fillRect(panelX + 2, panelY + 26, panelW - 4, 24);
      ctx.fillStyle = PALETTE.yellow;
      ctx.beginPath();
      ctx.arc(cx, panelY + 50, 14, Math.PI, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(60, 188, 252, 0.30)";
      ctx.fillRect(panelX + 2, panelY + 50, panelW - 4, 15);
      ctx.fillStyle = PALETTE.white;
      ctx.fillRect(panelX + 2, panelY + 49, panelW - 4, 2);
      drawPixelText("BEYOND THE ASHES", cx, panelY + 69, PALETTE.yellow, 1, "center");
    } else {
      drawPixelText("TRUE DAWN", cx, panelY + 7, PALETTE.green, 1, "center");
      ctx.fillStyle = "rgba(60, 188, 252, 0.25)";
      ctx.fillRect(panelX + 2, panelY + 50, panelW - 4, 15);
      ctx.fillStyle = PALETTE.yellow;
      ctx.fillRect(panelX + 2, panelY + 49, panelW - 4, 2);
      const driftX = cx - 11 + Math.round(Math.sin(state.time * 2.2) * 14);
      const driftY = cy - 12 + Math.round(Math.cos(state.time * 3.1) * 3);
      drawSprite(SPRITES.player, driftX, driftY, 2);
      const thr = Math.floor(state.time * 20) % 2 === 0 ? SPRITES.thrusterA : SPRITES.thrusterB;
      drawSprite(thr, driftX, driftY + 20, 2);
      drawPixelText("MORNING HAS COME", cx, panelY + 69, PALETTE.white, 1, "center");
    }

    drawPixelText("EPILOGUE", SCREEN_W / 2, 226, PALETTE.yellow, 1, "center");
  }

  function drawPowerTowers() {
    for (const tw of state.powerTowers) {
      if (!tw.alive) continue;
      const isWither = tw.kind === "witherCore";
      const sprite = isWither
        ? (Math.floor(state.time * 10) % 2 === 0 ? SPRITES.witherCoreA : SPRITES.witherCoreB)
        : (Math.floor(state.time * 10) % 2 === 0 ? SPRITES.towerA : SPRITES.towerB);
      drawSprite(sprite, tw.x, tw.y, 1, COLOR_MAP, tw.hitFlash > 0);

      const bw = 12;
      const bx = Math.round(tw.x) - 1;
      const by = Math.round(tw.y) - 4;
      ctx.fillStyle = "#111";
      ctx.fillRect(bx, by, bw, 2);
      ctx.fillStyle = isWither
        ? (tw.hp > 8 ? PALETTE.yellow : PALETTE.red)
        : (tw.hp > 10 ? PALETTE.cyan : PALETTE.red);
      ctx.fillRect(bx, by, Math.max(1, Math.round((tw.hp / tw.maxHp) * bw)), 2);
    }
  }

  function drawBossHpBar(boss) {
    const barX = 12;
    const barY = HUD_TOP_H + 10;
    const barW = SCREEN_W - 24;
    const barH = 5;

    ctx.fillStyle = "rgba(8, 8, 20, 0.88)";
    ctx.fillRect(0, HUD_TOP_H, SCREEN_W, 18);

    const isInf = !!boss.infiniteHpDisplay;
    const nameColor = isInf
      ? (Math.floor(state.time * 8) % 2 === 0 ? PALETTE.yellow : PALETTE.white)
      : boss.phase === 1
        ? PALETTE.cyan
        : boss.phase === 2
          ? PALETTE.magenta
          : PALETTE.red;
    drawPixelText(boss.name, barX, HUD_TOP_H + 2, nameColor, 1, "left");
    const hpText = isInf ? "∞" : `${Math.ceil(boss.hp)}/${boss.maxHp}`;
    drawPixelText(hpText, SCREEN_W - barX, HUD_TOP_H + 2, isInf ? PALETTE.yellow : PALETTE.white, 1, "right");

    ctx.fillStyle = "#1c1c30";
    ctx.fillRect(barX, barY, barW, barH);

    // ダゴラ・ムネア（HP30000）は15000を切るまでバーが満タン固定で減らず、15000未満から減少開始！
    const barDenom = boss.isGodForm ? 15000 : boss.maxHp;
    const ratio = Math.max(0, Math.min(1, boss.displayHp / barDenom));
    const fillW = Math.round(barW * ratio);
    ctx.fillStyle = isInf
      ? PALETTE.yellow
      : boss.phase === 1
        ? PALETTE.cyan
        : boss.phase === 2
          ? PALETTE.magenta
          : PALETTE.red;
    ctx.fillRect(barX, barY, fillW, barH);
    ctx.fillStyle = PALETTE.white;
    ctx.fillRect(barX, barY, fillW, 1);

    if (!boss.isGodForm) {
      ctx.fillStyle = PALETTE.black;
      ctx.fillRect(barX + Math.round(barW * (boss.cfg.phase3Hp / boss.maxHp)), barY, 1, barH);
      ctx.fillRect(barX + Math.round(barW * (boss.cfg.phase2Hp / boss.maxHp)), barY, 1, barH);
    }

    // 神化「ダゴラ・ムネア」突入時：体力バーと「∞」表記に注目させる強調演出！
    if (isInf && boss.hpSpotlightTimer > 0) {
      const blink = Math.floor(state.time * 14) % 2 === 0;
      const pulseA = Math.min(1, boss.hpSpotlightTimer / 1.2);
      ctx.save();
      ctx.globalAlpha = pulseA;
      // HPバー全体を囲む黄金の点滅フォーカス枠
      ctx.strokeStyle = blink ? PALETTE.white : PALETTE.yellow;
      ctx.lineWidth = 2;
      ctx.strokeRect(barX - 4, HUD_TOP_H + 1, barW + 8, 16);
      // 「∞」を囲む拡大ハイライト枠
      ctx.strokeStyle = blink ? PALETTE.yellow : PALETTE.cyan;
      ctx.lineWidth = 1;
      ctx.strokeRect(SCREEN_W - barX - 11, HUD_TOP_H + 1, 13, 9);
      // HPバー直下の強調コールアウト＆矢印
      ctx.fillStyle = "rgba(8, 10, 24, 0.82)";
      ctx.fillRect(SCREEN_W - 110, HUD_TOP_H + 19, 102, 13);
      ctx.strokeStyle = blink ? PALETTE.yellow : PALETTE.white;
      ctx.strokeRect(SCREEN_W - 110, HUD_TOP_H + 19, 102, 13);
      drawPixelText("HP : ∞  ^^^", SCREEN_W - 14, HUD_TOP_H + 22, blink ? PALETTE.yellow : PALETTE.white, 1, "right");
      ctx.restore();
    }
  }

  // 前方直線薙ぎ払いソリッドビーム描画（両端の中も全面ビーム！）
  function drawBossBeams() {
    for (const bm of state.bossBeams) {
      const halfW = bm.width / 2;
      const leftX = Math.round(bm.centerX - halfW);
      const w = Math.round(bm.width);
      const ly = Math.round(bm.y);
      const h = SCREEN_H - ly;

      if (bm.timer < bm.telegraphDur) {
        // 発射予報ゾーン（両端＋中全体の危険エリアを点滅表示＋薙ぎ払い方向矢印）
        const blink = Math.floor(state.time * 22) % 2 === 0;
        ctx.fillStyle = blink ? "rgba(248, 56, 0, 0.24)" : "rgba(248, 216, 120, 0.16)";
        ctx.fillRect(leftX, ly, w, h);

        ctx.fillStyle = blink ? PALETTE.red : PALETTE.yellow;
        ctx.fillRect(leftX, ly, 1, h);
        ctx.fillRect(leftX + w - 1, ly, 1, h);

        if (bm.isMegaCenter) {
          const remSec = Math.max(0, bm.telegraphDur - bm.timer).toFixed(1);
          const progress = Math.min(1, bm.timer / bm.telegraphDur);
          // 収束チャージリング
          ctx.strokeStyle = blink ? PALETTE.yellow : PALETTE.red;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(bm.centerX, ly + 4, Math.max(4, 34 * (1 - progress)), 0, Math.PI * 2);
          ctx.stroke();

          drawPixelText(`CHARGE ${remSec}`, bm.centerX, ly + 36, blink ? PALETTE.yellow : PALETTE.white, 2, "center");
          drawPixelText("<<< EDGE!! >>>", bm.centerX, ly + 62, blink ? PALETTE.red : PALETTE.yellow, 1, "center");
        } else {
          const marker = bm.sweepSpeed > 0 ? (bm.sweepDir > 0 ? ">>>" : "<<<") : "!!!";
          drawPixelText(marker, bm.centerX, Math.min(SCREEN_H - 36, ly + 46), blink ? PALETTE.yellow : PALETTE.white, 1, "center");
        }
      } else if (bm.timer <= bm.telegraphDur + bm.activeDur) {
        // 全面ソリッド極太ビーム本照射！
        const pulse = Math.floor(state.time * 32) % 2 === 0;
        // 外縁
        ctx.fillStyle = bm.color;
        ctx.fillRect(leftX, ly, w, h);
        // 中間エネルギー層
        const pad1 = Math.max(2, Math.floor(w * 0.12));
        ctx.fillStyle = pulse ? PALETTE.yellow : PALETTE.cyan;
        ctx.fillRect(leftX + pad1, ly, w - pad1 * 2, h);
        // 中心の眩い白コア（両端の内側をびっしり埋める）
        const pad2 = Math.max(4, Math.floor(w * 0.24));
        ctx.fillStyle = PALETTE.white;
        ctx.fillRect(leftX + pad2, ly, w - pad2 * 2, h);
      } else {
        // フェードアウト
        const fade = Math.max(0, 1 - (bm.timer - (bm.telegraphDur + bm.activeDur)) / bm.fadeDur);
        const curW = Math.max(2, Math.round(w * fade));
        const cx = Math.round(bm.centerX - curW / 2);
        ctx.fillStyle = PALETTE.yellow;
        ctx.fillRect(cx, ly, curW, h);
        if (curW > 4) {
          ctx.fillStyle = PALETTE.white;
          ctx.fillRect(cx + 2, ly, curW - 4, h);
        }
      }
    }
  }

  // X字クロス / 回転X字 / 間欠停止回転X字 / 飛来X字ビーム描画（shadowBlur不使用で60fps安定）
  function drawRotBeams() {
    for (const rb of state.rotBeams) {
      const ox = Math.round(rb.ox);
      const oy = Math.round(rb.oy);
      const activeStart = rb.telegraphDur;
      const activeEnd = rb.telegraphDur + rb.activeDur;

      ctx.save();
      if (rb.timer < activeStart) {
        // 発射予報ライン（点滅＋回転方向・LOCK表示）
        const blink = Math.floor(state.time * 22) % 2 === 0;
        const w = rb.width;
        for (let i = 0; i < rb.angles.length; i++) {
          const theta = rb.angles[i] + rb.baseRot;
          ctx.save();
          ctx.translate(ox, oy);
          ctx.rotate(theta);
          ctx.fillStyle = blink ? "rgba(248, 56, 0, 0.25)" : "rgba(248, 216, 120, 0.16)";
          ctx.fillRect(0, -w / 2, rb.length, w);
          ctx.fillStyle = blink ? PALETTE.red : PALETTE.yellow;
          ctx.fillRect(0, -w / 2, rb.length, 1);
          ctx.fillRect(0, w / 2 - 1, rb.length, 1);
          ctx.restore();
        }
        // 中心チャージリング
        ctx.strokeStyle = blink ? PALETTE.yellow : PALETTE.white;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(ox, oy, rb.flying ? 7 : 10, 0, Math.PI * 2);
        ctx.stroke();

        if (!rb.flying) {
          const tag = rb.stopGo ? "X-LOCK" : rb.rotSpeed > 0 ? "X-SPIN" : "X-BEAM";
          drawPixelText(tag, ox, Math.min(SCREEN_H - 36, oy + 26), blink ? PALETTE.yellow : PALETTE.white, 1, "center");
        }
      } else if (rb.timer <= activeEnd) {
        // 停止中（1秒間）はビーム本体を消灯！再開直前0.32秒だけ薄い点滅予告ラインを表示
        if (rb.isPaused) {
          const aboutToResume = rb.cycleTimer >= rb.pauseDur - 0.32;
          if (aboutToResume) {
            const blink = Math.floor(state.time * 24) % 2 === 0;
            for (let i = 0; i < rb.angles.length; i++) {
              const theta = rb.angles[i] + rb.baseRot;
              ctx.save();
              ctx.translate(ox, oy);
              ctx.rotate(theta);
              ctx.fillStyle = blink ? "rgba(248, 216, 120, 0.22)" : "rgba(248, 56, 0, 0.14)";
              ctx.fillRect(0, -rb.width / 2, rb.length, rb.width);
              ctx.fillStyle = blink ? PALETTE.yellow : PALETTE.red;
              ctx.fillRect(0, -1, rb.length, 1);
              ctx.restore();
            }
          }
          ctx.restore();
          continue;
        }

        // ソリッドX字レーザー本照射！
        const pulse = Math.floor(state.time * 30) % 2 === 0;
        const w = rb.width;
        const midW = Math.max(4, Math.round(w * 0.64));
        const coreW = Math.max(2, Math.round(w * 0.34));

        for (let i = 0; i < rb.angles.length; i++) {
          const theta = rb.angles[i] + rb.baseRot;
          ctx.save();
          ctx.translate(ox, oy);
          ctx.rotate(theta);
          // 外縁
          ctx.fillStyle = rb.color;
          ctx.fillRect(0, -w / 2, rb.length, w);
          // 中間層
          ctx.fillStyle = pulse ? PALETTE.yellow : PALETTE.cyan;
          ctx.fillRect(0, -midW / 2, rb.length, midW);
          // 白コア
          ctx.fillStyle = PALETTE.white;
          ctx.fillRect(0, -coreW / 2, rb.length, coreW);
          ctx.restore();
        }

        // 中心コア（クロス交点）
        const hubR = Math.max(4, Math.round(w * 0.52));
        ctx.fillStyle = rb.color;
        ctx.fillRect(ox - hubR, oy - hubR, hubR * 2, hubR * 2);
        ctx.fillStyle = PALETTE.white;
        ctx.fillRect(ox - hubR + 2, oy - hubR + 2, Math.max(2, hubR * 2 - 4), Math.max(2, hubR * 2 - 4));
      } else {
        // フェードアウト
        const fade = Math.max(0, 1 - (rb.timer - activeEnd) / rb.fadeDur);
        const curW = Math.max(2, Math.round(rb.width * fade));
        for (let i = 0; i < rb.angles.length; i++) {
          const theta = rb.angles[i] + rb.baseRot;
          ctx.save();
          ctx.translate(ox, oy);
          ctx.rotate(theta);
          ctx.fillStyle = PALETTE.yellow;
          ctx.fillRect(0, -curW / 2, rb.length, curW);
          if (curW > 4) {
            ctx.fillStyle = PALETTE.white;
            ctx.fillRect(0, -(curW - 3) / 2, rb.length, curW - 3);
          }
          ctx.restore();
        }
      }
      ctx.restore();
    }
  }

  function drawShockwaves() {
    for (const sw of state.shockwaves) {
      const t = sw.timer / sw.duration;
      const r = Math.max(2, sw.maxRadius * t);
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - t);
      ctx.strokeStyle = sw.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(Math.round(sw.cx), Math.round(sw.cy), r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  // 自機の連射ゲージ / 0.5秒クールダウン表示（自機の真下にコンパクト表示）
  function drawPlayerBurstGauge() {
    if (!state.player.alive) return;
    if (state.mode !== "PLAYING" && state.mode !== "BOSS_FIGHT") return;

    const gx = Math.round(state.player.x) - 1;
    const gy = Math.min(SCREEN_H - 3, Math.round(state.player.y) + 12);
    const gw = 13;

    if (state.player.overheatTimer > 0) {
      const ratio = 1 - state.player.overheatTimer / PLAYER_CONFIG.burstCooldown;
      ctx.fillStyle = "#220808";
      ctx.fillRect(gx, gy, gw, 2);
      ctx.fillStyle = PALETTE.red;
      ctx.fillRect(gx, gy, Math.round(gw * ratio), 2);
    } else if (state.player.burstCount > 0) {
      const burstMax = state.player.awakened ? 30 : PLAYER_CONFIG.burstMax;
      const remain = Math.max(0, (burstMax - state.player.burstCount) / burstMax);
      ctx.fillStyle = "#101824";
      ctx.fillRect(gx, gy, gw, 2);
      ctx.fillStyle = state.player.awakened
        ? (remain > 0.25 ? PALETTE.white : PALETTE.cyan)
        : (remain > 0.3 ? PALETTE.yellow : PALETTE.orange);
      ctx.fillRect(gx, gy, Math.max(1, Math.round(gw * remain)), 2);
    }
  }

  // ムネアメ「世界再創造」：海・夕暮れの都会・青空と草原・雨の夜の街のピクセル背景＆空間加速ワープ演出
  function drawRecreatedWorld() {
    const theme = state.worldTheme;
    if (!theme || theme === "space") return false;
    const t = state.time;

    if (theme === "ocean") {
      // ① 海の景色（青空・流れる白雲・水平線の太陽・波打つ大海原と光の反射）
      const skyBands = [
        { y: HUD_TOP_H, h: 24, col: "#0b2e6b" },
        { y: HUD_TOP_H + 24, h: 24, col: "#14539a" },
        { y: HUD_TOP_H + 48, h: 24, col: "#257ec4" },
        { y: HUD_TOP_H + 72, h: 24, col: "#4ba6de" },
        { y: HUD_TOP_H + 96, h: 16, col: "#7fc8ee" },
      ];
      for (const b of skyBands) {
        ctx.fillStyle = b.col;
        ctx.fillRect(0, b.y, SCREEN_W, b.h);
      }
      // 太陽と淡い光輪
      const sunX = 128;
      const sunY = 124;
      ctx.fillStyle = "rgba(255, 240, 180, 0.25)";
      ctx.fillRect(sunX - 18, sunY - 14, 36, 22);
      ctx.fillStyle = "#fff3b0";
      ctx.fillRect(sunX - 10, sunY - 9, 20, 14);
      ctx.fillStyle = PALETTE.white;
      ctx.fillRect(sunX - 6, sunY - 6, 12, 8);

      // 流れる雲
      ctx.fillStyle = "rgba(255, 255, 255, 0.72)";
      for (let i = 0; i < 4; i++) {
        const cx = ((t * (7 + i * 2) + i * 74) % (SCREEN_W + 64)) - 32;
        const cy = 44 + (i % 3) * 18;
        ctx.fillRect(Math.round(cx), cy, 28, 6);
        ctx.fillRect(Math.round(cx) + 5, cy - 4, 16, 4);
      }

      // 海面（水平線 y = 134 ～ 240）
      const seaBands = [
        { y: 134, h: 18, col: "#0f6ca8" },
        { y: 152, h: 22, col: "#0c568f" },
        { y: 174, h: 28, col: "#094070" },
        { y: 202, h: 38, col: "#062b4f" },
      ];
      for (const b of seaBands) {
        ctx.fillStyle = b.col;
        ctx.fillRect(0, b.y, SCREEN_W, b.h);
      }
      // 水面の太陽反射のきらめき
      for (let row = 0; row < 16; row++) {
        const wy = 136 + row * 6;
        const rw = Math.max(4, 22 - row) + Math.round(Math.sin(t * 5 + row) * 3);
        const rx = sunX - Math.round(rw / 2) + Math.round(Math.sin(t * 3.5 + row * 0.9) * 3);
        ctx.fillStyle = row % 2 === 0 ? "rgba(255, 244, 190, 0.52)" : "rgba(180, 240, 255, 0.38)";
        ctx.fillRect(rx, wy, rw, 2);
      }
      // 流れる白波
      for (let i = 0; i < 18; i++) {
        const wy = 140 + (i * 5.5);
        const speed = 10 + (i % 4) * 5;
        const wx = ((i * 43 + t * speed * (i % 2 === 0 ? 1 : -1)) % SCREEN_W + SCREEN_W) % SCREEN_W;
        ctx.fillStyle = "rgba(200, 242, 255, 0.45)";
        ctx.fillRect(Math.round(wx), Math.round(wy), 10 + (i % 3) * 4, 1);
      }
    } else if (theme === "sunsetCity") {
      // ② 現実っぽい夕暮れの都会（黄昏の空グラデーション・高層ビル群・灯る窓・赤い航空障害灯）
      const skyBands = [
        { y: HUD_TOP_H, h: 26, col: "#181538" },
        { y: HUD_TOP_H + 26, h: 26, col: "#3c1e4a" },
        { y: HUD_TOP_H + 52, h: 26, col: "#7a2e46" },
        { y: HUD_TOP_H + 78, h: 24, col: "#b84f36" },
        { y: HUD_TOP_H + 102, h: 26, col: "#d9823b" },
        { y: HUD_TOP_H + 128, h: 90, col: "#141422" },
      ];
      for (const b of skyBands) {
        ctx.fillStyle = b.col;
        ctx.fillRect(0, b.y, SCREEN_W, b.h);
      }
      // 夕暮れの雲
      ctx.fillStyle = "rgba(255, 196, 130, 0.32)";
      for (let i = 0; i < 4; i++) {
        const cx = ((t * (5 + i) + i * 68) % (SCREEN_W + 70)) - 35;
        ctx.fillRect(Math.round(cx), 54 + i * 16, 36, 4);
      }
      // 遠景ビルシルエット
      const farBuildings = [
        [4, 24, 62], [28, 18, 76], [48, 28, 54], [78, 22, 88], [104, 26, 68],
        [134, 20, 92], [158, 26, 60], [188, 22, 80], [214, 24, 66], [238, 18, 72],
      ];
      ctx.fillStyle = "#221b33";
      for (const [bx, bw, bh] of farBuildings) {
        ctx.fillRect(bx, SCREEN_H - bh - 12, bw, bh + 12);
      }
      // 近景高層ビル＋明かりの灯った窓
      const nearBuildings = [
        [0, 30, 82], [32, 24, 108], [60, 32, 74], [96, 28, 118], [128, 24, 88],
        [156, 34, 102], [194, 26, 90], [224, 32, 112],
      ];
      const blinkRed = Math.floor(t * 2.5) % 2 === 0;
      for (let idx = 0; idx < nearBuildings.length; idx++) {
        const [bx, bw, bh] = nearBuildings[idx];
        const topY = SCREEN_H - bh;
        ctx.fillStyle = "#10121e";
        ctx.fillRect(bx, topY, bw, bh);
        ctx.fillStyle = "#272b42";
        ctx.fillRect(bx, topY, bw, 2);
        // アンテナ＆赤い航空障害灯
        if (idx % 2 === 1) {
          ctx.fillStyle = "#48506e";
          ctx.fillRect(bx + Math.floor(bw / 2), topY - 12, 1, 12);
          ctx.fillStyle = blinkRed ? PALETTE.red : "#551111";
          ctx.fillRect(bx + Math.floor(bw / 2) - 1, topY - 13, 3, 2);
        }
        // 窓の明かり
        for (let wy = topY + 6; wy < SCREEN_H - 8; wy += 7) {
          for (let wx = bx + 4; wx < bx + bw - 5; wx += 6) {
            const lit = ((wx * 7 + wy * 13 + idx * 17) % 5) !== 0;
            if (!lit) continue;
            ctx.fillStyle = ((wx + wy) % 3 === 0) ? "rgba(255, 224, 140, 0.72)" : "rgba(180, 220, 255, 0.45)";
            ctx.fillRect(wx, wy, 3, 4);
          }
        }
      }
    } else if (theme === "meadowSky") {
      // ③ 現実っぽい青空と草原・山並み（澄んだ青空・入道雲・遠い山脈・緑の草原）
      const skyBands = [
        { y: HUD_TOP_H, h: 30, col: "#1459a8" },
        { y: HUD_TOP_H + 30, h: 34, col: "#2b7ec9" },
        { y: HUD_TOP_H + 64, h: 36, col: "#54a7e3" },
        { y: HUD_TOP_H + 100, h: 32, col: "#89ccf0" },
      ];
      for (const b of skyBands) {
        ctx.fillStyle = b.col;
        ctx.fillRect(0, b.y, SCREEN_W, b.h);
      }
      // 入道雲
      for (let i = 0; i < 4; i++) {
        const cx = ((t * (6 + i * 1.5) + i * 70) % (SCREEN_W + 80)) - 40;
        const cy = 54 + (i % 2) * 24;
        ctx.fillStyle = "rgba(255, 255, 255, 0.82)";
        ctx.fillRect(Math.round(cx), cy, 34, 10);
        ctx.fillRect(Math.round(cx) + 6, cy - 6, 20, 8);
        ctx.fillStyle = "rgba(200, 224, 246, 0.55)";
        ctx.fillRect(Math.round(cx) + 2, cy + 8, 30, 3);
      }
      // 遠い山脈
      ctx.fillStyle = "#2b6b68";
      ctx.beginPath();
      ctx.moveTo(0, 174);
      ctx.lineTo(44, 134);
      ctx.lineTo(92, 162);
      ctx.lineTo(148, 128);
      ctx.lineTo(204, 158);
      ctx.lineTo(256, 136);
      ctx.lineTo(256, 180);
      ctx.lineTo(0, 180);
      ctx.closePath();
      ctx.fill();
      // 緑の草原＆風の揺らぎ
      ctx.fillStyle = "#226b36";
      ctx.fillRect(0, 168, SCREEN_W, 24);
      ctx.fillStyle = "#19542a";
      ctx.fillRect(0, 192, SCREEN_W, 48);
      for (let i = 0; i < 20; i++) {
        const gx = ((i * 29 + Math.round(Math.sin(t * 2 + i) * 4)) % SCREEN_W + SCREEN_W) % SCREEN_W;
        const gy = 172 + (i % 6) * 11;
        ctx.fillStyle = "rgba(110, 224, 120, 0.45)";
        ctx.fillRect(gx, gy, 7, 2);
      }
    } else if (theme === "rainyNeon") {
      // ④ 現実っぽい雨の夜の街（高層ビル・ネオン看板・斜めに降る雨）
      ctx.fillStyle = "#080c1c";
      ctx.fillRect(0, HUD_TOP_H, SCREEN_W, SCREEN_H - HUD_TOP_H);
      ctx.fillStyle = "#0e1530";
      ctx.fillRect(0, 110, SCREEN_W, SCREEN_H - 110);

      const towers = [
        [6, 30, 112], [40, 24, 94], [68, 34, 124], [106, 28, 98],
        [138, 32, 120], [174, 26, 102], [204, 34, 116], [240, 16, 86],
      ];
      for (let idx = 0; idx < towers.length; idx++) {
        const [bx, bw, bh] = towers[idx];
        const topY = SCREEN_H - bh;
        ctx.fillStyle = "#0d1020";
        ctx.fillRect(bx, topY, bw, bh);
        // ネオン看板
        ctx.fillStyle = idx % 3 === 0 ? PALETTE.cyan : idx % 3 === 1 ? PALETTE.magenta : PALETTE.yellow;
        ctx.fillRect(bx + 3, topY + 10, bw - 6, 3);
        for (let wy = topY + 20; wy < SCREEN_H - 10; wy += 8) {
          for (let wx = bx + 4; wx < bx + bw - 5; wx += 6) {
            if (((wx + wy + idx) % 3) === 0) {
              ctx.fillStyle = "rgba(120, 210, 255, 0.42)";
              ctx.fillRect(wx, wy, 3, 4);
            }
          }
        }
      }
      // 斜めに降る現実的な雨粒
      ctx.fillStyle = "rgba(160, 225, 255, 0.45)";
      for (let i = 0; i < 34; i++) {
        const rx = ((i * 23 - t * 68) % SCREEN_W + SCREEN_W) % SCREEN_W;
        const ry = HUD_TOP_H + ((i * 31 + t * 230) % (SCREEN_H - HUD_TOP_H));
        ctx.fillRect(Math.round(rx), Math.round(ry), 1, 7);
      }
    } else if (theme === "clockMeadow") {
      // ⑤「時計草原」（澄み渡る快晴の青空＋カルデラの上の開けて厳かな高地草原＋巨大な古代時計盤）
      const skyBands = [
        { y: HUD_TOP_H, h: 28, col: "#1b5ec9" },
        { y: HUD_TOP_H + 28, h: 30, col: "#2b7de9" },
        { y: HUD_TOP_H + 58, h: 30, col: "#4fa3f7" },
        { y: HUD_TOP_H + 88, h: 30, col: "#7ec4fb" },
        { y: HUD_TOP_H + 118, h: 26, col: "#b8e3ff" },
      ];
      for (const b of skyBands) {
        ctx.fillStyle = b.col;
        ctx.fillRect(0, b.y, SCREEN_W, b.h);
      }

      // 快晴の柔らかな太陽の光輪
      const sunX = 208;
      const sunY = HUD_TOP_H + 26;
      ctx.fillStyle = "rgba(255, 250, 214, 0.22)";
      ctx.beginPath();
      ctx.arc(sunX, sunY, 26, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(255, 252, 230, 0.45)";
      ctx.beginPath();
      ctx.arc(sunX, sunY, 13, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#fffde8";
      ctx.beginPath();
      ctx.arc(sunX, sunY, 6, 0, Math.PI * 2);
      ctx.fill();

      // 青空をゆっくり流れる快晴の白雲
      const clouds = [
        { x: 24, y: 42, w: 46, h: 8, spd: 3.5 },
        { x: 118, y: 58, w: 38, h: 7, spd: 2.6 },
        { x: 196, y: 74, w: 50, h: 8, spd: 4.1 },
        { x: 66, y: 96, w: 34, h: 6, spd: 2.2 },
      ];
      for (const cl of clouds) {
        const cxCloud = ((cl.x + t * cl.spd) % (SCREEN_W + cl.w + 20)) - cl.w - 10;
        ctx.fillStyle = "rgba(255, 255, 255, 0.72)";
        ctx.fillRect(Math.round(cxCloud), cl.y, cl.w, cl.h);
        ctx.fillStyle = "rgba(255, 255, 255, 0.88)";
        ctx.fillRect(Math.round(cxCloud) + 6, cl.y - 4, cl.w - 14, 5);
        ctx.fillStyle = "rgba(215, 238, 255, 0.52)";
        ctx.fillRect(Math.round(cxCloud) + 2, cl.y + cl.h - 2, cl.w - 4, 2);
      }

      // 快晴の空に静かに浮かぶ巨大な古代時計盤（時計草原の象徴）
      const clkX = 128;
      const clkY = 114;
      const clkR = 62;
      ctx.save();
      ctx.strokeStyle = "rgba(255, 248, 210, 0.56)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(clkX, clkY, clkR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.lineWidth = 1;
      ctx.strokeStyle = "rgba(255, 255, 255, 0.42)";
      ctx.beginPath();
      ctx.arc(clkX, clkY, clkR - 8, 0, Math.PI * 2);
      ctx.stroke();
      // 12時間の目盛り
      for (let h = 0; h < 12; h++) {
        const a = (h / 12) * Math.PI * 2 - Math.PI / 2;
        const x1 = clkX + Math.cos(a) * (clkR - 9);
        const y1 = clkY + Math.sin(a) * (clkR - 9);
        const x2 = clkX + Math.cos(a) * (clkR - 2);
        const y2 = clkY + Math.sin(a) * (clkR - 2);
        ctx.strokeStyle = h % 3 === 0 ? "rgba(255, 246, 190, 0.78)" : "rgba(255, 255, 255, 0.48)";
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      }
      // ゆっくり進む長針・短針
      const minAng = t * 0.22 - Math.PI / 2;
      const hrAng = t * 0.035 - Math.PI / 3;
      ctx.strokeStyle = "rgba(255, 248, 200, 0.72)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(clkX, clkY);
      ctx.lineTo(clkX + Math.cos(hrAng) * 32, clkY + Math.sin(hrAng) * 32);
      ctx.stroke();
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(clkX, clkY);
      ctx.lineTo(clkX + Math.cos(minAng) * 48, clkY + Math.sin(minAng) * 48);
      ctx.stroke();
      ctx.restore();

      // 水平線から広がる青い海（宙に浮く時計草原の下にどこまでも広がる大海原 y = 142 ～ 240）
      const seaBands = [
        { y: 142, h: 16, col: "#1f82d8" },
        { y: 158, h: 22, col: "#1468be" },
        { y: 180, h: 28, col: "#0e52a3" },
        { y: 208, h: 32, col: "#0a3f84" },
      ];
      for (const sb of seaBands) {
        ctx.fillStyle = sb.col;
        ctx.fillRect(0, sb.y, SCREEN_W, sb.h);
      }
      // 水平線のきらめきライン
      ctx.fillStyle = "rgba(215, 244, 255, 0.72)";
      ctx.fillRect(0, 142, SCREEN_W, 2);
      // 陽光を反射する海の波と光跡（浮島の下までずっと広がる海面）
      for (let i = 0; i < 34; i++) {
        const wy = 146 + (i % 10) * 9;
        const wx = ((i * 31 + Math.round(Math.sin(t * 2.1 + i * 0.9) * 8) + Math.floor(t * (7 + (i % 3) * 3))) % SCREEN_W + SCREEN_W) % SCREEN_W;
        const ww = 7 + (i % 4) * 3;
        ctx.fillStyle = i % 3 === 0 ? "rgba(255, 252, 224, 0.62)" : "rgba(155, 225, 255, 0.45)";
        ctx.fillRect(wx, wy, ww, 1);
      }

      // 海面に落ちる浮遊島の淡い影
      const bobY = Math.round(Math.sin(t * 1.5) * 2.5);
      ctx.fillStyle = "rgba(4, 18, 44, 0.34)";
      ctx.beginPath();
      ctx.ellipse(128, 228, 66, 9, 0, 0, Math.PI * 2);
      ctx.fill();

      // 浮遊島の周囲を漂う小さな雲と浮遊岩片（宙に浮いている空気感！）
      const lowClouds = [
        { x: 12, y: 194, w: 36, h: 5, spd: 2.8 },
        { x: 188, y: 198, w: 42, h: 5, spd: 3.3 },
        { x: 94, y: 210, w: 32, h: 4, spd: 2.1 },
      ];
      for (const lc of lowClouds) {
        const lcx = ((lc.x + t * lc.spd) % (SCREEN_W + lc.w + 16)) - lc.w - 8;
        ctx.fillStyle = "rgba(255, 255, 255, 0.42)";
        ctx.fillRect(Math.round(lcx), lc.y, lc.w, lc.h);
      }
      const miniRocks = [
        { x: 26, y: 176, w: 10, h: 8, ph: 0.4 },
        { x: 220, y: 174, w: 11, h: 9, ph: 2.1 },
        { x: 46, y: 204, w: 7, h: 6, ph: 1.3 },
        { x: 204, y: 202, w: 8, h: 6, ph: 3.4 },
      ];
      for (const mrk of miniRocks) {
        const my = mrk.y + Math.round(Math.sin(t * 2.1 + mrk.ph) * 3);
        ctx.fillStyle = "#566a80";
        ctx.beginPath();
        ctx.moveTo(mrk.x, my);
        ctx.lineTo(mrk.x + mrk.w, my);
        ctx.lineTo(mrk.x + mrk.w * 0.55, my + mrk.h);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = "#48ab5c";
        ctx.fillRect(mrk.x + 1, my - 1, mrk.w - 2, 2);
      }

      // 宙に浮く「時計草原」の逆円錐・岩盤の底面（海の上に浮かぶ浮島！）
      const islY = 166 + bobY;
      ctx.fillStyle = "#3f5166";
      ctx.beginPath();
      ctx.moveTo(42, islY + 6);
      ctx.lineTo(214, islY + 6);
      ctx.lineTo(192, islY + 26);
      ctx.lineTo(164, islY + 38);
      ctx.lineTo(128, islY + 46);
      ctx.lineTo(94, islY + 37);
      ctx.lineTo(66, islY + 25);
      ctx.closePath();
      ctx.fill();

      // 岩盤の明るい面（立体感）
      ctx.fillStyle = "#5d738b";
      ctx.beginPath();
      ctx.moveTo(46, islY + 6);
      ctx.lineTo(140, islY + 6);
      ctx.lineTo(128, islY + 42);
      ctx.lineTo(96, islY + 33);
      ctx.lineTo(68, islY + 22);
      ctx.closePath();
      ctx.fill();

      // 浮島の縁から海へ落ちる光の霧滝
      for (const wx of [78, 174]) {
        ctx.fillStyle = "rgba(210, 245, 255, 0.36)";
        ctx.fillRect(wx, islY + 12, 3, 28 + Math.round(Math.sin(t * 6 + wx) * 4));
      }

      // 浮島の上の石柱（厳かな古代遺跡のシルエット）
      const pillars = [
        [56, islY - 16, 8, 20], [69, islY - 10, 6, 14], [181, islY - 12, 6, 16], [192, islY - 18, 8, 22],
      ];
      for (const [px, py, pw, ph] of pillars) {
        ctx.fillStyle = "#5a6e85";
        ctx.fillRect(px, py, pw, ph);
        ctx.fillStyle = "#c4dcf0";
        ctx.fillRect(px, py, pw, 2);
      }

      // 宙に浮かぶ時計草原の緑の大地（台地上面）
      ctx.fillStyle = "#48b05e";
      ctx.beginPath();
      ctx.moveTo(40, islY + 6);
      ctx.lineTo(66, islY - 3);
      ctx.lineTo(190, islY - 3);
      ctx.lineTo(216, islY + 6);
      ctx.lineTo(194, islY + 13);
      ctx.lineTo(62, islY + 13);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = "#318648";
      ctx.beginPath();
      ctx.moveTo(46, islY + 6);
      ctx.lineTo(210, islY + 6);
      ctx.lineTo(194, islY + 13);
      ctx.lineTo(62, islY + 13);
      ctx.closePath();
      ctx.fill();

      // 浮遊草原の上でなびく明るい草の穂
      for (let i = 0; i < 16; i++) {
        const gy = islY + (i % 3) * 3;
        const gx = 62 + (((i * 23 + Math.round(Math.sin(t * 2.2 + i) * 3)) % 130) + 130) % 130;
        ctx.fillStyle = i % 2 === 0 ? "rgba(210, 248, 160, 0.65)" : "rgba(135, 220, 140, 0.5)";
        ctx.fillRect(Math.round(gx), gy, 6, 1);
      }
      // 快晴の空と浮島の周りに舞う光の粒
      for (let i = 0; i < 18; i++) {
        const lx = ((i * 41 + Math.sin(t * 1.1 + i) * 8) % SCREEN_W + SCREEN_W) % SCREEN_W;
        const ly = HUD_TOP_H + (((180 - t * (12 + (i % 4) * 4) + i * 29) % 190 + 190) % 190);
        ctx.fillStyle = i % 2 === 0 ? "rgba(255, 250, 205, 0.65)" : "rgba(255, 255, 255, 0.55)";
        ctx.fillRect(Math.round(lx), Math.round(ly), 1, 2);
      }
    } else if (theme === "rebornWorld") {
      // ⑥「再生された新世界」（卵の殻が砕け散った先に現れる、澄んだ夜明けの空と穏やかな海・新しい地平線）
      const dawnBands = [
        { y: HUD_TOP_H, h: 30, col: "#1a4d8f" },
        { y: HUD_TOP_H + 30, h: 32, col: "#2f7ec7" },
        { y: HUD_TOP_H + 62, h: 30, col: "#66b8e8" },
        { y: HUD_TOP_H + 92, h: 26, col: "#b5e4f5" },
        { y: HUD_TOP_H + 118, h: 24, col: "#ffe9b8" },
      ];
      for (const b of dawnBands) {
        ctx.fillStyle = b.col;
        ctx.fillRect(0, b.y, SCREEN_W, b.h);
      }
      // 新生世界の穏やかな朝日
      ctx.fillStyle = "rgba(255, 252, 224, 0.36)";
      ctx.beginPath();
      ctx.arc(128, 152, 42, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(255, 255, 240, 0.82)";
      ctx.beginPath();
      ctx.arc(128, 154, 18, 0, Math.PI * 2);
      ctx.fill();
      // 穏やかな海と新しい緑の島影
      ctx.fillStyle = "#1b74b8";
      ctx.fillRect(0, 156, SCREEN_W, 44);
      ctx.fillStyle = "#145792";
      ctx.fillRect(0, 200, SCREEN_W, 40);
      ctx.fillStyle = "rgba(255, 246, 200, 0.72)";
      ctx.fillRect(0, 156, SCREEN_W, 2);
      for (let i = 0; i < 24; i++) {
        const wy = 162 + (i % 7) * 10;
        const wx = ((i * 29 + Math.round(Math.sin(t * 1.8 + i) * 6)) % SCREEN_W + SCREEN_W) % SCREEN_W;
        ctx.fillStyle = i % 2 === 0 ? "rgba(255, 250, 214, 0.65)" : "rgba(170, 232, 255, 0.45)";
        ctx.fillRect(wx, wy, 8, 1);
      }
      // 舞い上がる再生の光粒
      for (let i = 0; i < 28; i++) {
        const lx = ((i * 37 + Math.sin(t * 1.4 + i) * 10) % SCREEN_W + SCREEN_W) % SCREEN_W;
        const ly = HUD_TOP_H + (((210 - t * (16 + (i % 5) * 5) + i * 23) % 210 + 210) % 210);
        ctx.fillStyle = i % 2 === 0 ? "rgba(255, 252, 215, 0.8)" : "rgba(255, 255, 255, 0.75)";
        ctx.fillRect(Math.round(lx), Math.round(ly), 2, 2);
      }
    }

    // 弾幕・レーザーの視認性を保つための控えめなコントラストヴェール
    ctx.fillStyle = "rgba(6, 10, 22, 0.20)";
    ctx.fillRect(0, HUD_TOP_H, SCREEN_W, SCREEN_H - HUD_TOP_H);
    return true;
  }

  function drawWorldAccelOverlay() {
    if (state.worldAccel <= 0.02) return;
    const a = Math.min(1, state.worldAccel);
    const a2 = a * a;
    // 加速が進むほどワープ光線の本数・長さ・速度が指数関数的に増えていく！
    const streakCount = Math.floor(8 + a * 18 + a2 * 30);
    for (let i = 0; i < streakCount; i++) {
      const x = Math.floor(((i * 37.3 + Math.sin(i * 1.7) * 19) % SCREEN_W + SCREEN_W) % SCREEN_W);
      const laneScale = 0.75 + (i % 5) * 0.22;
      const y = HUD_TOP_H + ((state.worldWarpScroll * laneScale + i * 29) % (SCREEN_H - HUD_TOP_H));
      const len = Math.round(8 + a * 26 + a2 * 74 + (i % 3) * 8);
      ctx.fillStyle =
        i % 3 === 0
          ? `rgba(255, 255, 255, ${(0.22 + a * 0.62).toFixed(2)})`
          : i % 3 === 1
            ? `rgba(60, 188, 252, ${(0.2 + a * 0.6).toFixed(2)})`
            : `rgba(248, 120, 248, ${(0.18 + a * 0.55).toFixed(2)})`;
      ctx.fillRect(x, Math.round(y), a > 0.65 && i % 3 === 0 ? 2 : 1, len);
    }
    // 加速終盤（後半4秒〜）：画面左右にワープトンネルの高速閃光帯が出現！
    if (a > 0.45) {
      const edgeA = ((a - 0.45) / 0.55) * 0.26;
      const edgeW = Math.round(10 + (a - 0.45) * 32);
      ctx.fillStyle = `rgba(60, 188, 252, ${edgeA.toFixed(2)})`;
      ctx.fillRect(0, HUD_TOP_H, edgeW, SCREEN_H - HUD_TOP_H);
      ctx.fillRect(SCREEN_W - edgeW, HUD_TOP_H, edgeW, SCREEN_H - HUD_TOP_H);
    }
  }

  // ダゴラ・ムネア撃破時：卵の殻が割れるように世界が破壊され、再生していく演出
  function startWorldShatter() {
    const cx = SCREEN_W / 2;
    const cy = 126;
    const rimPoints = [
      { x: 0, y: HUD_TOP_H },
      { x: 74, y: HUD_TOP_H },
      { x: 146, y: HUD_TOP_H },
      { x: SCREEN_W, y: HUD_TOP_H },
      { x: SCREEN_W, y: 86 },
      { x: SCREEN_W, y: 158 },
      { x: SCREEN_W, y: SCREEN_H },
      { x: 184, y: SCREEN_H },
      { x: 112, y: SCREEN_H },
      { x: 36, y: SCREEN_H },
      { x: 0, y: SCREEN_H },
      { x: 0, y: 154 },
      { x: 0, y: 84 },
    ];
    // 卵の殻のひび割れライン（中心から外周へギザギザに伸びる裂け目）
    const cracks = rimPoints.map((pt, i) => {
      const pts = [{ x: cx, y: cy }];
      const segs = 4;
      const dx = pt.x - cx;
      const dy = pt.y - cy;
      const nx = -dy;
      const ny = dx;
      const nLen = Math.hypot(nx, ny) || 1;
      for (let s = 1; s < segs; s++) {
        const f = s / segs;
        const jag = Math.sin(i * 4.3 + s * 2.9) * 10;
        pts.push({
          x: cx + dx * f + (nx / nLen) * jag,
          y: cy + dy * f + (ny / nLen) * jag,
        });
      }
      pts.push({ x: pt.x, y: pt.y });
      return pts;
    });
    // 割れ落ちる卵の殻の破片（旧・時計草原の空／海／草原の色を持つ多角形シャード）
    const shardColors = [
      "#2b7de9", "#4fa3f7", "#7ec4fb", "#2b7de9",
      "#1f82d8", "#1468be", "#2f8046", "#41a256",
      "#2f8046", "#1468be", "#1f82d8", "#4fa3f7", "#2b7de9",
    ];
    const shards = [];
    for (let i = 0; i < rimPoints.length; i++) {
      const p1 = rimPoints[i];
      const p2 = rimPoints[(i + 1) % rimPoints.length];
      const mx = (cx + p1.x + p2.x) / 3;
      const my = (cy + p1.y + p2.y) / 3;
      const ang = Math.atan2(my - cy, mx - cx);
      const spd = 48 + (i % 4) * 18;
      shards.push({
        verts: [
          { x: cx - mx, y: cy - my },
          { x: p1.x - mx, y: p1.y - my },
          { x: p2.x - mx, y: p2.y - my },
        ],
        x: mx,
        y: my,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 10,
        rot: 0,
        vrot: (i % 2 === 0 ? 1 : -1) * (0.9 + (i % 3) * 0.45),
        color: shardColors[i % shardColors.length],
        delay: (i % 5) * 0.05,
      });
    }
    // 再生の光の星屑パーティクル（殻が割れた後に派手に舞い上がる！）
    const dust = [];
    for (let i = 0; i < 56; i++) {
      const a = (i / 56) * Math.PI * 2 + (i % 3) * 0.17;
      const spd = 22 + (i % 7) * 14;
      dust.push({
        x: cx + (Math.cos(a) * (i % 5) * 6),
        y: cy + (Math.sin(a) * (i % 5) * 6),
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 16,
        col: i % 3 === 0 ? PALETTE.white : i % 3 === 1 ? PALETTE.yellow : PALETTE.cyan,
        size: i % 4 === 0 ? 3 : 2,
      });
    }
    state.worldShatter = {
      timer: 0,
      crackDur: 2.55,
      broken: false,
      soundStep: 0,
      cracks,
      shards,
      dust,
    };
  }

  function updateWorldShatter(dt) {
    const ws = state.worldShatter;
    if (!ws) return;
    ws.timer += dt;

    // ひび割れ段階の連続亀裂音＆衝撃波（長く派手に盛り上げる！）
    if (ws.soundStep === 0 && ws.timer >= 0.3) {
      sound.beamLockTick();
      addShockwave(SCREEN_W / 2, 126, PALETTE.yellow, 95, 0.55);
      ws.soundStep = 1;
    } else if (ws.soundStep === 1 && ws.timer >= 0.9) {
      sound.bossDefeatBurst();
      addShockwave(SCREEN_W / 2, 126, PALETTE.white, 130, 0.6);
      state.screenFlash = Math.max(state.screenFlash, 0.32);
      ws.soundStep = 2;
    } else if (ws.soundStep === 2 && ws.timer >= 1.5) {
      sound.beamLockTick();
      addShockwave(SCREEN_W / 2, 126, PALETTE.cyan, 165, 0.65);
      state.screenFlash = Math.max(state.screenFlash, 0.45);
      ws.soundStep = 3;
    } else if (ws.soundStep === 3 && ws.timer >= 2.05) {
      sound.bossDefeatBurst();
      addShockwave(SCREEN_W / 2, 126, PALETTE.yellow, 195, 0.7);
      state.screenFlash = Math.max(state.screenFlash, 0.58);
      ws.soundStep = 4;
    }

    // 2.55秒：卵の殻が一斉に大崩壊し、再生された新世界へ切り替わる！
    if (!ws.broken && ws.timer >= ws.crackDur) {
      ws.broken = true;
      state.worldTheme = "rebornWorld";
      state.screenFlash = 0.98;
      sound.ultimateBreak();
      sound.roaringAwaken();
      addShockwave(SCREEN_W / 2, 126, PALETTE.white, 260, 1.05);
      addShockwave(SCREEN_W / 2, 126, PALETTE.yellow, 210, 0.85);
    }

    // 割れた殻の破片と再生の光屑が派手に飛び散り、世界が再生していく
    if (ws.broken) {
      const postT = ws.timer - ws.crackDur;
      if (ws.soundStep === 4 && postT >= 0.65) {
        addShockwave(SCREEN_W / 2, 126, PALETTE.cyan, 230, 0.95);
        sound.lifeUp();
        ws.soundStep = 5;
      }
      for (const sh of ws.shards) {
        if (postT < sh.delay) continue;
        sh.x += sh.vx * dt;
        sh.y += sh.vy * dt;
        sh.vy += 36 * dt;
        sh.rot += sh.vrot * dt;
      }
      for (const d of ws.dust) {
        d.x += d.vx * dt;
        d.y += d.vy * dt;
        d.vx *= 0.985;
        d.vy -= 8 * dt;
      }
    }
  }

  function drawWorldShatterEffect() {
    const ws = state.worldShatter;
    if (!ws) return;

    ctx.save();
    if (!ws.broken) {
      // Phase 1：卵の殻に網目状の亀裂が走り、割れ目から再生の黄金光と光条が噴き出す！
      const prog = Math.min(1, ws.timer / ws.crackDur);
      const glowR = 16 + prog * 125;
      ctx.fillStyle = `rgba(255, 252, 224, ${(prog * 0.56).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(SCREEN_W / 2, 126, glowR, 0, Math.PI * 2);
      ctx.fill();

      // 亀裂の隙間から溢れ出す放射状の光条（終盤ほど眩く）
      if (prog > 0.35) {
        const rayA = ((prog - 0.35) / 0.65) * 0.45;
        for (let r = 0; r < 10; r++) {
          const ra = r * (Math.PI / 5) + ws.timer * 0.18;
          ctx.fillStyle = r % 2 === 0
            ? `rgba(255, 255, 255, ${rayA.toFixed(2)})`
            : `rgba(255, 238, 165, ${rayA.toFixed(2)})`;
          ctx.beginPath();
          ctx.moveTo(SCREEN_W / 2, 126);
          ctx.lineTo(SCREEN_W / 2 + Math.cos(ra - 0.05) * 200, 126 + Math.sin(ra - 0.05) * 200);
          ctx.lineTo(SCREEN_W / 2 + Math.cos(ra + 0.05) * 200, 126 + Math.sin(ra + 0.05) * 200);
          ctx.closePath();
          ctx.fill();
        }
      }

      // 放射状に伸びる卵の殻のひび割れ線＋枝分かれ亀裂
      for (let i = 0; i < ws.cracks.length; i++) {
        const pts = ws.cracks[i];
        const crackProg = Math.max(0, Math.min(1, prog * 1.4 - (i % 4) * 0.08));
        if (crackProg <= 0) continue;
        const maxSeg = crackProg * (pts.length - 1);
        ctx.strokeStyle = prog > 0.58 ? PALETTE.white : PALETTE.yellow;
        ctx.lineWidth = prog > 0.68 ? 3 : 1.8;
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let s = 1; s < pts.length; s++) {
          if (s <= maxSeg) {
            ctx.lineTo(pts[s].x, pts[s].y);
          } else {
            const frac = maxSeg - (s - 1);
            if (frac > 0) {
              ctx.lineTo(
                pts[s - 1].x + (pts[s].x - pts[s - 1].x) * frac,
                pts[s - 1].y + (pts[s].y - pts[s - 1].y) * frac
              );
            }
            break;
          }
        }
        ctx.stroke();
      }
    } else {
      // Phase 2：割れた卵の殻の破片が外へ吹き飛び、光の星屑とともに新世界が華やかに再生する！
      const postT = ws.timer - ws.crackDur;
      const alpha = Math.max(0, 1 - postT / 3.1);
      if (alpha > 0.01) {
        for (const sh of ws.shards) {
          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.translate(sh.x, sh.y);
          ctx.rotate(sh.rot);
          ctx.beginPath();
          ctx.moveTo(sh.verts[0].x, sh.verts[0].y);
          ctx.lineTo(sh.verts[1].x, sh.verts[1].y);
          ctx.lineTo(sh.verts[2].x, sh.verts[2].y);
          ctx.closePath();
          ctx.fillStyle = sh.color;
          ctx.fill();
          ctx.strokeStyle = PALETTE.white;
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.restore();
        }
      }
      // 舞い上がる再生の光屑
      const dustA = Math.max(0, 1 - postT / 4.4);
      if (dustA > 0.02) {
        ctx.globalAlpha = dustA;
        for (const d of ws.dust) {
          ctx.fillStyle = d.col;
          ctx.fillRect(Math.round(d.x), Math.round(d.y), d.size, d.size);
        }
        ctx.globalAlpha = 1;
      }
      // 再生の黄金・白光ヴェールがゆっくり晴れていく
      if (postT < 2.2) {
        const veilA = Math.max(0, (1 - postT / 2.2) * 0.65);
        ctx.fillStyle = `rgba(255, 252, 235, ${veilA.toFixed(2)})`;
        ctx.fillRect(0, HUD_TOP_H, SCREEN_W, SCREEN_H - HUD_TOP_H);
      }
    }
    ctx.restore();
  }

  // ダゴラ・ムネア「ゴッド・エコー」発動中の黄金神雷嵐オーバーレイ
  function drawGodEchoOverlay() {
    const boss = state.boss;
    if (!boss || boss.pattern !== "godEcho") return;
    const t = state.time;
    ctx.save();
    ctx.fillStyle = "rgba(42, 18, 52, 0.26)";
    ctx.fillRect(0, HUD_TOP_H, SCREEN_W, SCREEN_H - HUD_TOP_H);
    // 黄金と純白の斜め神雷雨筋
    ctx.fillStyle = "rgba(255, 240, 165, 0.34)";
    for (let i = 0; i < 22; i++) {
      const rx = ((i * 23 - t * 90) % SCREEN_W + SCREEN_W) % SCREEN_W;
      const ry = HUD_TOP_H + ((i * 31 + t * 210) % (SCREEN_H - HUD_TOP_H));
      ctx.fillRect(Math.round(rx), Math.round(ry), 1, 10);
    }
    // 稲妻閃光
    if (Math.floor(t * 10) % 3 === 0) {
      const lx = 36 + ((Math.floor(t * 10) * 67) % (SCREEN_W - 72));
      ctx.strokeStyle = Math.floor(t * 20) % 2 === 0 ? PALETTE.yellow : PALETTE.white;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(lx, HUD_TOP_H);
      ctx.lineTo(lx - 12, HUD_TOP_H + 56);
      ctx.lineTo(lx + 10, HUD_TOP_H + 112);
      ctx.lineTo(lx - 8, SCREEN_H);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 胸肉「ウィザー・ウェザー」発動中・チャージ中の黒嵐＆稲妻エフェクト
  function drawWitherWeatherOverlay() {
    const boss = state.boss;
    if (!boss || boss.id !== "muneKing") return;
    if (!boss.ultimateCharging && boss.pattern !== "calderaJudgment") return;
    const t = state.time;
    const stormBoost = boss.pattern === "calderaJudgment" ? 1.5 : 1.0;

    // 暗雲ヴェール
    ctx.fillStyle = boss.pattern === "calderaJudgment" ? "rgba(18, 6, 12, 0.34)" : "rgba(14, 10, 20, 0.24)";
    ctx.fillRect(0, HUD_TOP_H, SCREEN_W, SCREEN_H - HUD_TOP_H);
    // 激しい斜め黒灰雨
    ctx.fillStyle = "rgba(180, 170, 190, 0.38)";
    const drops = Math.round(28 * stormBoost);
    for (let i = 0; i < drops; i++) {
      const rx = ((i * 29 - t * 88 * stormBoost) % SCREEN_W + SCREEN_W) % SCREEN_W;
      const ry = HUD_TOP_H + ((i * 37 + t * 260 * stormBoost) % (SCREEN_H - HUD_TOP_H));
      ctx.fillRect(Math.round(rx), Math.round(ry), 1, 8);
    }
    // 時折走る稲妻の閃光
    if (Math.floor(t * 7.5) % 9 === 0) {
      const lx = Math.floor(((Math.floor(t * 7.5) * 73) % (SCREEN_W - 40)) + 20);
      ctx.fillStyle = "rgba(248, 216, 120, 0.55)";
      ctx.fillRect(lx, HUD_TOP_H, 2, 70);
      ctx.fillRect(lx + 4, HUD_TOP_H + 66, 2, 55);
    }
  }

  // 「終末電子幻想フィールド」巨大魔方陣の描画（shadowBlur不使用・60fps安定）
  function drawMagicCircle() {
    const mc = state.magicCircle;
    if (!mc) return;
    if (!state.boss || state.boss.pattern !== "cyberFantasiaField" || state.boss.ultimateCharging) {
      state.magicCircle = null;
      return;
    }
    const { cx, cy, r, rot, stage } = mc;
    const pulse = Math.floor(state.time * 18) % 2 === 0;
    const mainCol = stage >= 3 ? PALETTE.yellow : stage === 2 ? PALETTE.magenta : PALETTE.cyan;

    ctx.save();
    // 外周の二重電子リング
    ctx.strokeStyle = mainCol;
    ctx.globalAlpha = 0.65;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = PALETTE.cyan;
    ctx.globalAlpha = 0.45;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, r - 7, 0, Math.PI * 2);
    ctx.stroke();

    // 回転する電子回路目盛り（24本）
    for (let i = 0; i < 24; i++) {
      const a = rot + state.time * 0.4 + (i / 24) * Math.PI * 2;
      const x1 = cx + Math.cos(a) * (r - 7);
      const y1 = cy + Math.sin(a) * (r - 7);
      const x2 = cx + Math.cos(a) * r;
      const y2 = cy + Math.sin(a) * r;
      ctx.strokeStyle = i % 2 === 0 ? PALETTE.cyan : PALETTE.magenta;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }

    // 内周リング
    ctx.strokeStyle = PALETTE.magenta;
    ctx.globalAlpha = 0.5;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.56, 0, Math.PI * 2);
    ctx.stroke();

    // 六芒星の頂点とライン
    const verts = [];
    for (let i = 0; i < 6; i++) {
      const a = rot + (i * Math.PI) / 3;
      verts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
    }

    const drawPoly = (idxs, col, alpha) => {
      ctx.strokeStyle = col;
      ctx.globalAlpha = alpha;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(verts[idxs[0]].x, verts[idxs[0]].y);
      for (let i = 1; i < idxs.length; i++) {
        ctx.lineTo(verts[idxs[i]].x, verts[idxs[i]].y);
      }
      ctx.closePath();
      ctx.stroke();
    };

    drawPoly([0, 2, 4], PALETTE.cyan, stage >= 1 ? 0.8 : 0.35);
    drawPoly([1, 3, 5], PALETTE.magenta, stage >= 2 ? 0.8 : 0.3);

    if (stage >= 3) {
      ctx.strokeStyle = pulse ? PALETTE.yellow : PALETTE.white;
      ctx.globalAlpha = 0.72;
      ctx.lineWidth = 1;
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.moveTo(verts[i].x, verts[i].y);
        ctx.lineTo(verts[i + 3].x, verts[i + 3].y);
        ctx.stroke();
      }
    }

    // 頂点の電子ノード
    ctx.globalAlpha = 0.9;
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = pulse ? PALETTE.white : mainCol;
      ctx.fillRect(Math.round(verts[i].x) - 2, Math.round(verts[i].y) - 2, 4, 4);
    }
    ctx.restore();
  }

  function render() {
    syncTitleStageSelect();
    ctx.fillStyle = PALETTE.black;
    ctx.fillRect(0, 0, SCREEN_W, SCREEN_H);

    const hasRecreatedBg =
      state.mode !== "TITLE" &&
      state.mode !== "STORY_INTRO" &&
      state.mode !== "ENDING" &&
      drawRecreatedWorld();

    if (!hasRecreatedBg) {
      if (state.stageIndex === 1 && state.mode !== "TITLE" && state.mode !== "STORY_INTRO" && state.mode !== "ENDING") {
        ctx.fillStyle = "rgba(28, 10, 42, 0.25)";
        ctx.fillRect(0, HUD_TOP_H, SCREEN_W, SCREEN_H - HUD_TOP_H);
      } else if (state.stageIndex === 2 && state.mode !== "TITLE" && state.mode !== "STORY_INTRO" && state.mode !== "ENDING") {
        ctx.fillStyle = "rgba(52, 8, 16, 0.28)";
        ctx.fillRect(0, HUD_TOP_H, SCREEN_W, SCREEN_H - HUD_TOP_H);
      } else if (state.stageIndex === 3 && state.mode !== "TITLE" && state.mode !== "STORY_INTRO" && state.mode !== "ENDING") {
        ctx.fillStyle = "rgba(42, 8, 56, 0.30)";
        ctx.fillRect(0, HUD_TOP_H, SCREEN_W, SCREEN_H - HUD_TOP_H);
      }
      if (
        state.boss &&
        (state.mode === "BOSS_FIGHT" || state.mode === "BOSS_INTRO" || state.mode === "BOSS_PHASE_CUTSCENE")
      ) {
        let bgTint;
        if (state.boss.id === "eclipseKing") {
          bgTint =
            state.boss.phase === 1
              ? "rgba(24, 16, 62, 0.30)"
              : state.boss.phase === 2
                ? "rgba(64, 12, 74, 0.32)"
                : "rgba(96, 28, 36, 0.36)";
        } else if (state.boss.id === "muneKing") {
          bgTint =
            state.boss.phase === 1
              ? "rgba(44, 12, 24, 0.28)"
              : state.boss.phase === 2
                ? "rgba(12, 48, 68, 0.30)" // むえマジック：石と水の空間歪曲
                : "rgba(96, 36, 4, 0.34)"; // 轟王覚醒：黄金と真紅の覇気
        } else {
          bgTint =
            state.boss.phase === 1
              ? "rgba(0, 40, 96, 0.22)"
              : state.boss.phase === 2
                ? "rgba(72, 0, 84, 0.24)"
                : "rgba(96, 8, 16, 0.30)";
        }
        ctx.fillStyle = bgTint;
        ctx.fillRect(0, HUD_TOP_H, SCREEN_W, SCREEN_H - HUD_TOP_H);
      }

      ctx.save();
      ctx.globalAlpha = state.worldAccel > 0.15 ? 0.78 : 0.62;
      for (const s of stars) {
        const twinkle = Math.sin(state.time * 5 + s.blinkOffset);
        if (twinkle > -0.75) {
          ctx.fillStyle = s.color;
          ctx.fillRect(Math.floor(s.x), Math.floor(s.y), 1, state.worldAccel > 0.15 ? Math.round(2 + state.worldAccel * 12) : 1);
        }
      }
      ctx.restore();
    }

    drawWorldAccelOverlay();
    drawWitherWeatherOverlay();
    drawGodEchoOverlay();
    drawWorldShatterEffect();

    if (state.mode === "TITLE") {
      drawHud();
      drawPixelText("STAR", SCREEN_W / 2, 36, PALETTE.cyan, 3, "center");
      drawPixelText("BLASTER", SCREEN_W / 2, 64, PALETTE.yellow, 2, "center");
      drawPixelText("CALDERA CHRONICLES", SCREEN_W / 2, 86, PALETTE.orange, 1, "center");

      if (Math.floor(state.time * 2.5) % 2 === 0) {
        drawPixelText("PRESS ENTER OR CLICK", SCREEN_W / 2, 128, PALETTE.white, 1, "center");
      }

      drawPixelText("WASD:MOVE  ENTER/CLICK:SHOT", SCREEN_W / 2, 154, PALETTE.gray, 1, "center");
      drawPixelText("STAGE SKIP :", SCREEN_W / 2, 184, PALETTE.green, 1, "center");
      return;
    }

    if (state.mode === "STORY_INTRO") {
      drawHud();
      const scene = dialogueState.current ? dialogueState.current.scene : "golden";
      drawPrologueScene(scene);
      return;
    }

    if (state.mode === "ENDING") {
      drawHud();
      const scene = dialogueState.current ? dialogueState.current.scene : "eclipse_break";
      drawEndingScene(scene);
      return;
    }

    drawMoveZoneGuide();
    drawMagicCircle();
    drawShockwaves();
    drawAfterimages();
    drawBossBeams();
    drawRotBeams();

    // 通常敵 & 中隊長機（ミニHPバー付き）
    for (const e of state.enemies) {
      if (!e.alive) continue;
      if (e.isCaptain) {
        const capSprite = state.enemyAnimFrame === 0 ? SPRITES.captainA : SPRITES.captainB;
        const capPal = CAPTAIN_STAGE_COLORS[e.stageNum] || COLOR_MAP;
        // 中隊長機のオーラ
        ctx.fillStyle = e.stageNum === 3 ? "rgba(248, 56, 0, 0.25)" : e.stageNum === 2 ? "rgba(248, 120, 248, 0.25)" : "rgba(60, 188, 252, 0.25)";
        ctx.fillRect(Math.round(e.x) - 2, Math.round(e.y) - 1, e.w + 4, e.h + 2);
        drawSprite(capSprite, e.x, e.y, 1, capPal, e.hitFlash > 0);

        // 中隊長ミニHPバー
        const bw = 20;
        const bx = Math.round(e.x + e.w / 2 - bw / 2);
        const by = Math.round(e.y) - 5;
        ctx.fillStyle = "#111";
        ctx.fillRect(bx, by, bw, 3);
        ctx.fillStyle = e.hp > e.maxHp * 0.35 ? PALETTE.yellow : PALETTE.red;
        ctx.fillRect(bx, by, Math.max(1, Math.round((e.hp / e.maxHp) * bw)), 2);
        continue;
      }

      let sprite;
      if (e.stageNum === 3) {
        sprite =
          e.type === "top"
            ? state.enemyAnimFrame === 0 ? SPRITES.enemy3TopA : SPRITES.enemy3TopB
            : state.enemyAnimFrame === 0 ? SPRITES.enemy3BotA : SPRITES.enemy3BotB;
      } else if (e.stageNum === 2) {
        sprite =
          e.type === "top"
            ? state.enemyAnimFrame === 0 ? SPRITES.enemy2TopA : SPRITES.enemy2TopB
            : state.enemyAnimFrame === 0 ? SPRITES.enemy2BotA : SPRITES.enemy2BotB;
      } else {
        sprite =
          e.type === "top"
            ? state.enemyAnimFrame === 0 ? SPRITES.enemyTopA : SPRITES.enemyTopB
            : state.enemyAnimFrame === 0 ? SPRITES.enemyBotA : SPRITES.enemyBotB;
      }
      drawSprite(sprite, e.x, e.y, 1, COLOR_MAP, e.hitFlash > 0);
    }

    // ボス（ダゴラ・ムネア撃破時は光粒へ崩壊しながら完全に消失！）
    if (state.boss && !state.boss.vanished) {
      if (state.boss.id === "seraph") drawSeraphBoss(state.boss);
      else if (state.boss.id === "garageBang") drawGarageBangBoss(state.boss);
      else if (state.boss.id === "muneKing") drawMuneKingBoss(state.boss);
      else {
        const vp = state.boss.vanishProgress || 0;
        if (vp > 0) {
          ctx.save();
          ctx.globalAlpha = Math.max(0, 1 - vp);
          const shake = Math.round((Math.random() - 0.5) * 6 * vp);
          ctx.translate(shake, -Math.round(vp * 8));
          drawEclipseBoss(state.boss);
          ctx.restore();
          // 消失していく光の粒子
          ctx.save();
          const b = state.boss;
          for (let i = 0; i < 18; i++) {
            const px = b.x + ((i * 19 + Math.sin(state.time * 9 + i) * 8) % b.w + b.w) % b.w;
            const py = b.y + b.h * (1 - vp * 0.6) - ((state.time * 45 + i * 17) % 44);
            ctx.fillStyle = i % 2 === 0 ? PALETTE.white : PALETTE.yellow;
            ctx.fillRect(Math.round(px), Math.round(py), 2, 2);
          }
          ctx.restore();
        } else {
          drawEclipseBoss(state.boss);
        }
      }
    }

    // 発電塔 / ウィザー核
    if (state.powerTowers.length > 0) {
      drawPowerTowers();
    }

    // ステージ3 最終フェーズの手下（最大2体）
    if (state.bossMinions.length > 0) {
      for (const m of state.bossMinions) {
        if (!m.alive) continue;
        const mSprite = Math.floor(state.time * 8) % 2 === 0 ? SPRITES.enemy3TopA : SPRITES.enemy3TopB;
        ctx.fillStyle = "rgba(248, 216, 120, 0.25)";
        ctx.fillRect(Math.round(m.x) - 1, Math.round(m.y) - 1, m.w + 2, m.h + 2);
        drawSprite(mSprite, m.x, m.y, 1, COLOR_MAP, m.hitFlash > 0);

        const bw = 12;
        const bx = Math.round(m.x) - 1;
        const by = Math.round(m.y) - 4;
        ctx.fillStyle = "#111";
        ctx.fillRect(bx, by, bw, 2);
        ctx.fillStyle = m.hp > 4 ? PALETTE.yellow : PALETTE.red;
        ctx.fillRect(bx, by, Math.max(1, Math.round((m.hp / m.maxHp) * bw)), 2);
      }
    }

    // 自機（くりん：覚醒時は純白に輝く機体＋オーラ！）
    if (state.player.alive) {
      const blinkHide = state.player.invincibleTimer > 0 && Math.floor(state.time * 18) % 2 === 0;
      if (!blinkHide) {
        if (state.player.awakened) {
          const pcx = Math.round(state.player.x + PLAYER_CONFIG.width / 2);
          const pcy = Math.round(state.player.y + PLAYER_CONFIG.height / 2);
          const pulse = 9 + Math.sin(state.time * 14) * 2;
          ctx.fillStyle = "rgba(255, 255, 255, 0.24)";
          ctx.beginPath();
          ctx.arc(pcx, pcy, pulse + 3, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "rgba(180, 245, 255, 0.34)";
          ctx.beginPath();
          ctx.arc(pcx, pcy, pulse - 1, 0, Math.PI * 2);
          ctx.fill();
          // 白く輝く覚醒機体
          drawSprite(SPRITES.player, state.player.x, state.player.y, 1, COLOR_MAP, true);
          ctx.fillStyle = PALETTE.cyan;
          ctx.fillRect(Math.round(state.player.x) + 4, Math.round(state.player.y) + 4, 3, 3);
          ctx.fillStyle = PALETTE.white;
          ctx.fillRect(Math.round(state.player.x) + 5, Math.round(state.player.y) + 5, 1, 1);
          const thruster = Math.floor(state.time * 24) % 2 === 0 ? SPRITES.thrusterA : SPRITES.thrusterB;
          drawSprite(thruster, state.player.x, state.player.y + 10, 1, COLOR_MAP, true);
        } else {
          drawSprite(SPRITES.player, state.player.x, state.player.y, 1);
          const thruster = Math.floor(state.time * 20) % 2 === 0 ? SPRITES.thrusterA : SPRITES.thrusterB;
          drawSprite(thruster, state.player.x, state.player.y + 10, 1);
          if (state.mode === "BOSS_FIGHT" || state.mode === "BOSS_PHASE_CUTSCENE") {
            ctx.fillStyle = Math.floor(state.time * 12) % 2 === 0 ? PALETTE.cyan : PALETTE.white;
            ctx.fillRect(Math.round(state.player.x) + 5, Math.round(state.player.y) + 5, 1, 1);
          }
        }
      }
      drawPlayerBurstGauge();
    }

    // 自機弾（覚醒時は幅広・純白発光プラズマ弾！）
    for (const b of state.bullets) {
      const bx = Math.round(b.x);
      const by = Math.round(b.y);
      if (b.awakened) {
        ctx.fillStyle = "rgba(140, 238, 255, 0.42)";
        ctx.fillRect(bx - 2, by - 2, b.w + 4, b.h + 4);
        ctx.fillStyle = "#b8f4ff";
        ctx.fillRect(bx - 1, by - 1, b.w + 2, b.h + 2);
        ctx.fillStyle = PALETTE.white;
        ctx.fillRect(bx, by, b.w, b.h);
      } else {
        ctx.fillStyle = PALETTE.yellow;
        ctx.fillRect(bx, by, b.w, b.h);
        ctx.fillStyle = PALETTE.white;
        ctx.fillRect(bx, by, b.w, 2);
      }
    }

    // 敵弾（通常弾・むえマジック石/水弾・TNT爆弾・チェス弾）
    for (const eb of state.enemyBullets) {
      const ex = Math.round(eb.x);
      const ey = Math.round(eb.y);
      if (eb.kind === "stone") {
        // むえマジック：石ブロック弾
        ctx.fillStyle = PALETTE.darkGray;
        ctx.fillRect(ex, ey, 5, 5);
        ctx.fillStyle = PALETTE.gray;
        ctx.fillRect(ex + 1, ey + 1, 3, 3);
        ctx.fillStyle = PALETTE.white;
        ctx.fillRect(ex + 1, ey + 1, 2, 1);
      } else if (eb.kind === "water") {
        // むえマジック：波打つ水弾
        ctx.fillStyle = PALETTE.blue;
        ctx.fillRect(ex, ey, 3, 3);
        ctx.fillStyle = PALETTE.cyan;
        ctx.fillRect(ex, ey, 2, 2);
        ctx.fillStyle = PALETTE.white;
        ctx.fillRect(ex + 1, ey + 1, 1, 1);
      } else if (eb.kind === "tnt") {
        // TNTウィザー儀式：点滅する赤白TNTキューブ
        const blink = Math.floor(state.time * 22) % 2 === 0;
        ctx.fillStyle = blink ? PALETTE.white : PALETTE.red;
        ctx.fillRect(ex, ey, 6, 6);
        ctx.fillStyle = blink ? PALETTE.yellow : PALETTE.white;
        ctx.fillRect(ex, ey + 2, 6, 2);
        ctx.fillStyle = PALETTE.black;
        ctx.fillRect(ex + 2, ey + 2, 2, 2);
      } else if (eb.kind === "chess") {
        // チェックメイト・グリッド：白金ダイヤ弾
        ctx.fillStyle = eb.color || PALETTE.white;
        ctx.fillRect(ex + 1, ey, 2, 4);
        ctx.fillRect(ex, ey + 1, 4, 2);
        ctx.fillStyle = PALETTE.black;
        ctx.fillRect(ex + 1, ey + 1, 2, 2);
      } else if (eb.kind === "orb") {
        ctx.fillStyle = eb.color || PALETTE.cyan;
        ctx.fillRect(ex, ey, 3, 3);
        ctx.fillStyle = PALETTE.white;
        ctx.fillRect(ex + 1, ey + 1, 1, 1);
      } else if (eb.kind === "star") {
        const flash = Math.floor(state.time * 16) % 2 === 0;
        ctx.fillStyle = flash ? PALETTE.white : (eb.color || PALETTE.cyan);
        ctx.fillRect(ex + 1, ey, 1, 3);
        ctx.fillRect(ex, ey + 1, 3, 1);
      } else {
        const flash = Math.floor(state.time * 18) % 2 === 0;
        ctx.fillStyle = flash ? (eb.color || PALETTE.red) : PALETTE.orange;
        ctx.fillRect(ex, ey, eb.w, eb.h);
        ctx.fillStyle = PALETTE.white;
        ctx.fillRect(ex, ey + 1, eb.w, 2);
      }
    }

    // 必殺技「雨の残響」／「絶対残響」全範囲ビーム攻撃！
    if (state.mode === "ULTIMATE_BEAM") {
      const pulse = Math.floor(state.time * 30) % 2 === 0;
      const isEclipseBeam = state.boss && state.boss.id === "eclipseKing";
      ctx.fillStyle = isEclipseBeam
        ? (pulse ? "rgba(248, 80, 220, 0.86)" : "rgba(255, 255, 255, 0.94)")
        : (pulse ? "rgba(60, 188, 252, 0.85)" : "rgba(255, 255, 255, 0.92)");
      ctx.fillRect(0, HUD_TOP_H, SCREEN_W, SCREEN_H - HUD_TOP_H);
      for (let x = 0; x < SCREEN_W; x += 8) {
        ctx.fillStyle = isEclipseBeam
          ? ((x / 8) % 3 === 0 ? PALETTE.white : (x / 8) % 3 === 1 ? PALETTE.magenta : PALETTE.cyan)
          : ((x / 8) % 2 === 0 ? PALETTE.white : PALETTE.cyan);
        ctx.fillRect(x, HUD_TOP_H, 3, SCREEN_H - HUD_TOP_H);
      }
    }

    for (const ex of state.explosions) {
      const progress = ex.timer / ex.duration;
      const sprite = progress < 0.33 ? SPRITES.explosion0 : progress < 0.66 ? SPRITES.explosion1 : SPRITES.explosion2;
      drawSprite(sprite, ex.x, ex.y, 1);
    }

    for (const p of state.scorePopups) {
      drawPixelText(p.text, p.x, p.y, p.color, 1, "center");
    }

    drawHud();
    if (
      state.boss &&
      (state.mode === "BOSS_INTRO" ||
        state.mode === "BOSS_FIGHT" ||
        state.mode === "BOSS_PHASE_CUTSCENE" ||
        state.mode === "BOSS_DEFEAT" ||
        state.mode === "ULTIMATE_BEAM")
    ) {
      drawBossHpBar(state.boss);
    }

    if (state.screenFlash > 0) {
      ctx.fillStyle = `rgba(255, 255, 255, ${Math.min(0.65, state.screenFlash)})`;
      ctx.fillRect(0, 0, SCREEN_W, SCREEN_H);
    }

    // 状態オーバーレイ
    if (state.mode === "PLAYING" && state.waveBannerTimer > 0 && state.waveBannerText) {
      const col = state.waveIndex === state.waveCount - 1 ? PALETTE.yellow : PALETTE.cyan;
      drawPixelText(state.waveBannerText, SCREEN_W / 2, 118, col, 1, "center");
    }
    if (state.mode === "BOSS_FIGHT" && state.worldLabelTimer > 0 && state.worldLabelText) {
      const blink = Math.floor(state.time * 12) % 2 === 0;
      ctx.fillStyle = "rgba(6, 10, 24, 0.72)";
      ctx.fillRect(24, 128, SCREEN_W - 48, 17);
      ctx.strokeStyle = blink ? PALETTE.cyan : PALETTE.yellow;
      ctx.lineWidth = 1;
      ctx.strokeRect(24, 128, SCREEN_W - 48, 17);
      drawPixelText(state.worldLabelText, SCREEN_W / 2, 133, blink ? PALETTE.white : PALETTE.cyan, 1, "center");
    }
    if (state.mode === "STAGE_INTRO") {
      const st = STAGES[state.stageIndex];
      drawPixelText(st.title, SCREEN_W / 2, 98, PALETTE.cyan, 2, "center");
      drawPixelText(st.subtitle, SCREEN_W / 2, 120, PALETTE.gray, 1, "center");
      drawPixelText("READY!", SCREEN_W / 2, 136, PALETTE.yellow, 1, "center");
    } else if (state.mode === "BOSS_INTRO" && state.boss && state.phaseTimer > 0) {
      const flash = Math.floor(state.time * 8) % 2 === 0;
      ctx.fillStyle = "rgba(0, 0, 0, 0.52)";
      ctx.fillRect(0, 128, SCREEN_W, 34);
      ctx.fillStyle = flash ? PALETTE.red : PALETTE.yellow;
      ctx.fillRect(0, 128, SCREEN_W, 2);
      ctx.fillRect(0, 160, SCREEN_W, 2);
      drawPixelText("WARNING!!", SCREEN_W / 2, 134, flash ? PALETTE.red : PALETTE.yellow, 2, "center");
      drawPixelText(state.boss.name, SCREEN_W / 2, 151, PALETTE.white, 1, "center");
    } else if (state.mode === "BOSS_PHASE_CUTSCENE" && state.boss) {
      ctx.fillStyle = "rgba(0, 0, 0, 0.34)";
      ctx.fillRect(0, HUD_TOP_H + 18, SCREEN_W, SCREEN_H - (HUD_TOP_H + 18));
    } else if (state.mode === "BOSS_FIGHT" && state.boss && state.boss.phaseBannerTimer > 0) {
      const isP2 = state.boss.phase === 2;
      let label;
      let col = isP2 ? PALETTE.magenta : PALETTE.red;
      if (state.boss.id === "seraph") {
        label = isP2 ? "PHASE 2 : ACCELERANDO!" : "FINAL PHASE : OVERDRIVE!";
      } else if (state.boss.id === "garageBang") {
        label = isP2 ? "PHASE 2 : POWER UP!" : "PHASE 3 : RAIN ECHO!";
      } else if (state.boss.id === "muneKing") {
        label = isP2 ? "PHASE 2 : MUNE MAGIC!" : "PHASE 3 : OVERLORD MUNE!";
        col = isP2 ? PALETTE.cyan : PALETTE.yellow;
      } else {
        label = isP2 ? "PHASE 2 : DUAL ECLIPSE!" : "FINAL : ABSOLUTE ECLIPSE!";
        col = isP2 ? PALETTE.magenta : PALETTE.yellow;
      }
      drawPixelText(label, SCREEN_W / 2, 140, col, 1, "center");
    } else if (state.mode === "STAGE_TRANSITION") {
      const st = STAGES[state.stageIndex];
      const nextSt = STAGES[state.stageIndex + 1];
      ctx.fillStyle = "rgba(0, 0, 0, 0.56)";
      ctx.fillRect(0, HUD_TOP_H, SCREEN_W, SCREEN_H - HUD_TOP_H);
      drawPixelText(`${st.title} CLEAR!`, SCREEN_W / 2, 82, PALETTE.green, 2, "center");
      if (st.lifeReward > 0) {
        drawPixelText(`LIFE +${st.lifeReward} UP!`, SCREEN_W / 2, 112, PALETTE.yellow, 2, "center");
      }
      if (nextSt) {
        drawPixelText(`NEXT : ${nextSt.title}`, SCREEN_W / 2, 144, PALETTE.cyan, 1, "center");
      }
    } else if (state.mode === "PAUSED") {
      ctx.fillStyle = "rgba(0, 0, 0, 0.62)";
      ctx.fillRect(0, HUD_TOP_H, SCREEN_W, SCREEN_H - HUD_TOP_H);
      drawPixelText("PAUSED", SCREEN_W / 2, 52, PALETTE.yellow, 2, "center");
      drawPixelText("P:RESUME   R:RETRY", SCREEN_W / 2, 74, PALETTE.gray, 1, "center");
    } else if (state.mode === "ALL_CLEAR") {
      const rank = state.infiniteLives || state.lives >= 5 ? "S" : state.lives >= 3 ? "A" : "B";
      const rankCol = rank === "S" ? PALETTE.yellow : rank === "A" ? PALETTE.cyan : PALETTE.green;
      ctx.fillStyle = "rgba(0, 0, 0, 0.68)";
      ctx.fillRect(0, HUD_TOP_H, SCREEN_W, SCREEN_H - HUD_TOP_H);
      drawPixelText("ALL CLEAR!!", SCREEN_W / 2, 58, PALETTE.yellow, 2, "center");
      drawPixelText("DAGORA MUNEA DEFEATED!", SCREEN_W / 2, 86, PALETTE.yellow, 1, "center");
      drawPixelText("A NEW DAWN HAS BEGUN", SCREEN_W / 2, 102, PALETTE.cyan, 1, "center");
      drawPixelText(`FINAL SCORE ${state.score}`, SCREEN_W / 2, 124, PALETTE.white, 1, "center");
      drawPixelText(`CLEAR RANK : ${rank}`, SCREEN_W / 2, 142, rankCol, 1, "center");
      if (Math.floor(state.time * 2.5) % 2 === 0) {
        drawPixelText("ENTER OR CLICK FOR MENU", SCREEN_W / 2, 174, PALETTE.green, 1, "center");
      }
    } else if (state.mode === "GAME_OVER") {
      ctx.fillStyle = "rgba(0, 0, 0, 0.68)";
      ctx.fillRect(0, HUD_TOP_H, SCREEN_W, SCREEN_H - HUD_TOP_H);
      drawPixelText("GAME OVER", SCREEN_W / 2, 58, PALETTE.red, 2, "center");
      drawPixelText(`FINAL SCORE ${state.score}`, SCREEN_W / 2, 86, PALETTE.white, 1, "center");
      drawPixelText("CHOOSE AN OPTION BELOW", SCREEN_W / 2, 104, PALETTE.gray, 1, "center");
    }
  }

  // 安全なメインループ（例外が発生しても描画ループが絶対に停止しない）
  let lastTs = performance.now();
  function loop(now) {
    requestAnimationFrame(loop);
    const dt = Math.min(0.05, Math.max(0, (now - lastTs) / 1000));
    lastTs = now;
    try {
      update(dt);
      render();
    } catch (err) {
      console.error("Game loop error:", err);
    }
  }
  requestAnimationFrame(loop);

  // ============================================================
  // 11. 入力イベント（WASD移動 / Enter & 左クリック発射 / セリフ送り）
  // ============================================================
  const DIALOGUE_ADVANCE_KEYS = new Set(["Space", "KeyF", "KeyE", "KeyZ", "KeyX"]);

  window.addEventListener("keydown", (e) => {
    const code = e.code;

    if (code === "KeyW") input.up = true;
    if (code === "KeyS") input.down = true;
    if (code === "KeyA") input.left = true;
    if (code === "KeyD") input.right = true;

    // セリフ送りキー（Space / F / E / Z / X）
    if (DIALOGUE_ADVANCE_KEYS.has(code)) {
      if (code === "Space") e.preventDefault();
      if (!e.repeat && hasActiveDialogue()) {
        if (state.mode === "BOSS_PHASE_CUTSCENE" && state.phaseTimer > 0) return;
        sound.ensureContext();
        advanceDialogue(true);
        return;
      }
    }

    // タイトル画面で「1」「2」「3」を押すと各ステージから直接テスト／練習可能
    if (state.mode === "TITLE" && !e.repeat) {
      if (code === "Digit1" || code === "Numpad1") {
        startNewGame(0, false);
        return;
      }
      if (code === "Digit2" || code === "Numpad2") {
        startNewGame(1, false);
        return;
      }
      if (code === "Digit3" || code === "Numpad3") {
        startNewGame(2, false);
        return;
      }
      if (code === "Digit4" || code === "Numpad4") {
        startNewGame(3, false);
        return;
      }
    }

    if (code === "Enter" || code === "NumpadEnter") {
      e.preventDefault();
      sound.ensureContext();
      // カットシーン（プロローグ・戦闘前・形態変化ポーズ・撃破後・エンディング）中は Enter でもセリフを進められる
      if (
        (state.mode === "STORY_INTRO" ||
          state.mode === "BOSS_INTRO" ||
          state.mode === "BOSS_PHASE_CUTSCENE" ||
          state.mode === "BOSS_DEFEAT" ||
          state.mode === "ENDING") &&
        hasActiveDialogue()
      ) {
        if (state.mode === "BOSS_PHASE_CUTSCENE" && state.phaseTimer > 0) return;
        if (!e.repeat) advanceDialogue(true);
        return;
      }
      if (state.mode === "TITLE" || state.mode === "ALL_CLEAR") {
        if (!e.repeat) handleStartOrRetry();
      } else if (state.mode !== "GAME_OVER" && state.mode !== "PAUSED") {
        input.shootKey = true;
      }
    }

    if ((code === "KeyP" || code === "Escape") && !e.repeat) {
      togglePause();
    }

    if (code === "KeyR" && !e.repeat && state.mode === "PAUSED") {
      retryCurrentStage();
      return;
    }
  });

  window.addEventListener("keyup", (e) => {
    const code = e.code;
    if (code === "KeyW") input.up = false;
    if (code === "KeyS") input.down = false;
    if (code === "KeyA") input.left = false;
    if (code === "KeyD") input.right = false;
    if (code === "Enter" || code === "NumpadEnter") input.shootKey = false;
  });

  let canvasDragPointerId = null;
  let canvasDragLastX = 0;
  let canvasDragLastY = 0;

  window.addEventListener("pointerdown", (e) => {
    if (e.target && e.target.closest("button, input, label, .touch-controls")) return;

    // 右クリックでもセリフ送り可能
    if (e.button === 2) {
      if (hasActiveDialogue()) {
        if (state.mode === "BOSS_PHASE_CUTSCENE" && state.phaseTimer > 0) return;
        sound.ensureContext();
        advanceDialogue(true);
      }
      return;
    }

    if (e.button !== 0 && e.pointerType === "mouse") return;

    sound.ensureContext();
    canvas.focus({ preventScroll: true });

    // カットシーン中はタップ／左クリックでセリフを進められる
    if (
      (state.mode === "STORY_INTRO" ||
        state.mode === "BOSS_INTRO" ||
        state.mode === "BOSS_PHASE_CUTSCENE" ||
        state.mode === "BOSS_DEFEAT" ||
        state.mode === "ENDING") &&
      hasActiveDialogue()
    ) {
      if (state.mode === "BOSS_PHASE_CUTSCENE" && state.phaseTimer > 0) return;
      advanceDialogue(true);
      return;
    }

    if (state.mode === "TITLE" || state.mode === "ALL_CLEAR") {
      handleStartOrRetry();
      return;
    }
    if (state.mode === "GAME_OVER" || state.mode === "PAUSED") {
      return;
    }

    if (e.pointerType === "touch") {
      // スマホで画面を直接ドラッグしても自機を滑らかに移動＆射撃できる！
      if (canvasDragPointerId === null && e.target && e.target.closest(".screen-frame")) {
        canvasDragPointerId = e.pointerId;
        canvasDragLastX = e.clientX;
        canvasDragLastY = e.clientY;
        input.shootMouse = true;
      }
      return;
    }

    input.shootMouse = true;
  });

  window.addEventListener("pointermove", (e) => {
    if (canvasDragPointerId !== null && e.pointerId === canvasDragPointerId) {
      const rect = canvas.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const ddx = ((e.clientX - canvasDragLastX) / rect.width) * SCREEN_W * 1.18;
        const ddy = ((e.clientY - canvasDragLastY) / rect.height) * SCREEN_H * 1.18;
        input.dragDx += ddx;
        input.dragDy += ddy;
      }
      canvasDragLastX = e.clientX;
      canvasDragLastY = e.clientY;
    }
  });

  if (screenFrameEl) {
    screenFrameEl.addEventListener("contextmenu", (e) => {
      e.preventDefault();
    });
  }

  window.addEventListener("pointerup", (e) => {
    if (canvasDragPointerId !== null && e.pointerId === canvasDragPointerId) {
      canvasDragPointerId = null;
      input.shootMouse = false;
    }
    if (e.button === 0) input.shootMouse = false;
  });

  window.addEventListener("pointercancel", (e) => {
    if (canvasDragPointerId !== null && e.pointerId === canvasDragPointerId) {
      canvasDragPointerId = null;
    }
    input.shootMouse = false;
  });

  window.addEventListener("blur", () => {
    input.up = false;
    input.down = false;
    input.left = false;
    input.right = false;
    input.stickX = 0;
    input.stickY = 0;
    input.dragDx = 0;
    input.dragDy = 0;
    input.shootKey = false;
    input.shootMouse = false;
    input.shootTouch = false;
    canvasDragPointerId = null;
  });

  // ツールバー操作
  const btnBgm = document.getElementById("btnBgm");
  btnBgm.addEventListener("click", (e) => {
    e.currentTarget.blur();
    sound.bgmEnabled = !sound.bgmEnabled;
    btnBgm.textContent = sound.bgmEnabled ? "🎵 BGM: ON" : "🔇 BGM: OFF";
    if (sound.bgmEnabled) {
      if (
        state.mode === "PLAYING" ||
        state.mode === "STAGE_INTRO" ||
        state.mode === "BOSS_PHASE_CUTSCENE" ||
        state.mode === "BOSS_FIGHT"
      ) {
        sound.resumeBgm();
      }
    } else {
      sound.pauseBgm();
    }
  });

  const bgmVolumeInput = document.getElementById("bgmVolume");
  bgmVolumeInput.addEventListener("input", (e) => {
    sound.setBgmVolume(Number(e.target.value) / 100);
  });
  bgmVolumeInput.addEventListener("change", (e) => {
    e.currentTarget.blur();
  });

  const btnSound = document.getElementById("btnSound");
  btnSound.addEventListener("click", (e) => {
    e.currentTarget.blur();
    sound.enabled = !sound.enabled;
    btnSound.textContent = sound.enabled ? "🔊 効果音: ON" : "🔇 効果音: OFF";
  });

  const btnCrt = document.getElementById("btnCrt");
  const crtOverlay = document.getElementById("crtOverlay");
  let crtOn = true;
  btnCrt.addEventListener("click", (e) => {
    e.currentTarget.blur();
    crtOn = !crtOn;
    crtOverlay.style.display = crtOn ? "block" : "none";
    btnCrt.textContent = crtOn ? "📺 走査線: ON" : "📺 走査線: OFF";
  });

  document.getElementById("btnPause").addEventListener("click", (e) => {
    e.currentTarget.blur();
    togglePause();
  });

  // ポーズ画面の「続ける」「リトライ」「始めに戻る」ボタン
  const btnResumeGame = document.getElementById("btnResumeGame");
  if (btnResumeGame) {
    btnResumeGame.addEventListener("click", (e) => {
      e.stopPropagation();
      btnResumeGame.blur();
      if (state.mode === "PAUSED") togglePause();
    });
  }
  const btnRetryStage = document.getElementById("btnRetryStage");
  if (btnRetryStage) {
    btnRetryStage.addEventListener("click", (e) => {
      e.stopPropagation();
      btnRetryStage.blur();
      if (state.mode === "PAUSED") retryCurrentStage();
    });
  }
  const btnBackToTitle = document.getElementById("btnBackToTitle");
  if (btnBackToTitle) {
    btnBackToTitle.addEventListener("click", (e) => {
      e.stopPropagation();
      btnBackToTitle.blur();
      returnToTitle();
    });
  }

  // ゲームオーバー画面の「リトライ」「メニューに戻る」ボタン
  const btnGameOverRetry = document.getElementById("btnGameOverRetry");
  if (btnGameOverRetry) {
    btnGameOverRetry.addEventListener("click", (e) => {
      e.stopPropagation();
      btnGameOverRetry.blur();
      if (state.mode === "GAME_OVER") retryCurrentStage();
    });
  }
  const btnGameOverMenu = document.getElementById("btnGameOverMenu");
  if (btnGameOverMenu) {
    btnGameOverMenu.addEventListener("click", (e) => {
      e.stopPropagation();
      btnGameOverMenu.blur();
      if (state.mode === "GAME_OVER") returnToTitle();
    });
  }

  // タイトル画面のステージ1・2・3・FINALスキップボタン
  const bindStageSkip = (id, stageIndex) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener("click", (e) => {
      e.stopPropagation();
      el.blur();
      sound.ensureContext();
      startNewGame(stageIndex, false);
    });
  };
  bindStageSkip("btnSkipStage1", 0);
  bindStageSkip("btnSkipStage2", 1);
  bindStageSkip("btnSkipStage3", 2);
  bindStageSkip("btnSkipStage4", 3);

  // ============================================================
  // 12. スマホ用タッチコントローラー（大きい連動型十字キー・SHOT・AUTO）
  // ============================================================
  const touchDpad = document.getElementById("touchDpad");
  const dpadUpEl = document.getElementById("dpadUp");
  const dpadDownEl = document.getElementById("dpadDown");
  const dpadLeftEl = document.getElementById("dpadLeft");
  const dpadRightEl = document.getElementById("dpadRight");
  const btnTouchFire = document.getElementById("btnTouchFire");
  const btnTouchAuto = document.getElementById("btnTouchAuto");

  if (touchDpad) {
    let dpadPointerId = null;

    const setDpadVisual = (lx, ly) => {
      if (dpadLeftEl) dpadLeftEl.classList.toggle("active", lx < 0);
      if (dpadRightEl) dpadRightEl.classList.toggle("active", lx > 0);
      if (dpadUpEl) dpadUpEl.classList.toggle("active", ly < 0);
      if (dpadDownEl) dpadDownEl.classList.toggle("active", ly > 0);
    };

    const resetDpad = () => {
      dpadPointerId = null;
      input.stickX = 0;
      input.stickY = 0;
      setDpadVisual(0, 0);
    };

    const updateDpadFromEvent = (e) => {
      const rect = touchDpad.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = e.clientX - cx;
      const dy = e.clientY - cy;
      const dist = Math.hypot(dx, dy);
      if (dist < 10) {
        input.stickX = 0;
        input.stickY = 0;
        setDpadVisual(0, 0);
        return;
      }
      // 長押しスライド連動：8方向へスムーズに切り替わり、斜め入力も自然に正規化
      const nx = dx / dist;
      const ny = dy / dist;
      const axisThreshold = 0.36;
      const dirX = nx < -axisThreshold ? -1 : nx > axisThreshold ? 1 : 0;
      const dirY = ny < -axisThreshold ? -1 : ny > axisThreshold ? 1 : 0;
      input.stickX = dirX;
      input.stickY = dirY;
      setDpadVisual(dirX, dirY);
    };

    touchDpad.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      sound.ensureContext();
      if (dpadPointerId !== null) return;
      dpadPointerId = e.pointerId;
      try {
        touchDpad.setPointerCapture(e.pointerId);
      } catch (_) {}
      updateDpadFromEvent(e);
    });

    touchDpad.addEventListener("pointermove", (e) => {
      if (e.pointerId !== dpadPointerId) return;
      e.preventDefault();
      updateDpadFromEvent(e);
    });

    touchDpad.addEventListener("pointerup", (e) => {
      if (e.pointerId !== dpadPointerId) return;
      e.preventDefault();
      resetDpad();
    });

    touchDpad.addEventListener("pointercancel", (e) => {
      if (e.pointerId !== dpadPointerId) return;
      resetDpad();
    });
  }

  if (btnTouchFire) {
    let firePointerId = null;

    const releaseFire = () => {
      firePointerId = null;
      input.shootTouch = false;
      btnTouchFire.classList.remove("pressed");
    };

    btnTouchFire.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      sound.ensureContext();

      // カットシーン中はSHOTボタンでもセリフ送り可能
      if (
        (state.mode === "STORY_INTRO" ||
          state.mode === "BOSS_INTRO" ||
          state.mode === "BOSS_PHASE_CUTSCENE" ||
          state.mode === "BOSS_DEFEAT" ||
          state.mode === "ENDING") &&
        hasActiveDialogue()
      ) {
        if (state.mode === "BOSS_PHASE_CUTSCENE" && state.phaseTimer > 0) return;
        advanceDialogue(true);
        return;
      }
      if (state.mode === "TITLE" || state.mode === "ALL_CLEAR") {
        handleStartOrRetry();
        return;
      }

      firePointerId = e.pointerId;
      input.shootTouch = true;
      btnTouchFire.classList.add("pressed");
      try {
        btnTouchFire.setPointerCapture(e.pointerId);
      } catch (_) {}
    });

    btnTouchFire.addEventListener("pointerup", (e) => {
      if (e.pointerId !== firePointerId) return;
      e.preventDefault();
      releaseFire();
    });

    btnTouchFire.addEventListener("pointercancel", (e) => {
      if (e.pointerId !== firePointerId) return;
      releaseFire();
    });
  }

  if (btnTouchAuto) {
    btnTouchAuto.addEventListener("click", (e) => {
      e.stopPropagation();
      btnTouchAuto.blur();
      sound.ensureContext();
      input.autoFire = !input.autoFire;
      btnTouchAuto.textContent = input.autoFire ? "AUTO: ON" : "AUTO: OFF";
      btnTouchAuto.classList.toggle("active", input.autoFire);
    });
  }
})();
