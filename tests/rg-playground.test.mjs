import test from 'node:test';
import assert from 'node:assert/strict';

test('RG Playground catalog defines unique IDs, valid categories, and activates implemented games only', async () => {
  const {
    PLAYGROUND_CATEGORIES,
    PLAYGROUND_GAMES,
    getAvailablePlaygroundGames,
    getPlaygroundGameById,
    getPlaygroundGamesByCategory,
    getVisiblePlaygroundGames,
  } = await import('../lib/playground/catalog.ts');

  const ids = PLAYGROUND_GAMES.map((g) => g.id);
  assert.equal(new Set(ids).size, ids.length, 'Game IDs must be unique');

  const categoryIds = new Set(PLAYGROUND_CATEGORIES.map((c) => c.id));
  for (const game of PLAYGROUND_GAMES) {
    assert.ok(categoryIds.has(game.category), `Invalid category on ${game.id}`);
    if (game.status === 'available') {
      assert.ok(game.route && game.route.startsWith('/playground/'), `Available game ${game.id} needs route`);
    } else {
      assert.equal(game.route, null, `Unimplemented game ${game.id} must not expose a live route`);
    }
  }

  const available = getAvailablePlaygroundGames();
  assert.deepEqual(
    available.map((g) => g.id),
    ['snake', 'daily-puzzle', 'rg-rhythm', 'rg-pitch', 'rg-frequency', 'rg-harmony']
  );

  assert.equal(getPlaygroundGameById('snake')?.route, '/playground/snake');
  assert.equal(getPlaygroundGameById('daily-puzzle')?.route, '/playground/daily-puzzle');
  assert.equal(getPlaygroundGameById('rg-rhythm')?.route, '/playground/rhythm');
  assert.equal(getPlaygroundGameById('rg-pitch')?.route, '/playground/pitch');
  assert.equal(getPlaygroundGameById('rg-frequency')?.route, '/playground/frequency');
  assert.equal(getPlaygroundGameById('rg-harmony')?.route, '/playground/harmony');
  assert.ok(getVisiblePlaygroundGames().length >= 6);
  assert.equal(getPlaygroundGamesByCategory('arcade_relax', { onlyAvailable: true }).length, 2);
  assert.equal(getPlaygroundGamesByCategory('music_games', { onlyAvailable: true }).length, 4);
});

test('RG Pitch, Frequency, and Harmony engines generate progressive valid rounds', async () => {
  const { buildPitchRound, computePitchPoints } = await import(
    '../lib/playground/games/pitch/engine.ts'
  );
  const { buildFrequencyRound, FREQUENCY_BANDS, computeFrequencyPoints } = await import(
    '../lib/playground/games/frequency/engine.ts'
  );
  const { buildHarmonyRound, computeHarmonyPoints } = await import(
    '../lib/playground/games/harmony/engine.ts'
  );

  const p1 = buildPitchRound(1, () => 0.2);
  const p10 = buildPitchRound(10, () => 0.8);
  assert.equal(p1.correctAnswer, p1.targetHz > p1.baseHz ? 'higher' : 'lower');
  assert.equal(p10.correctAnswer, p10.targetHz > p10.baseHz ? 'higher' : 'lower');
  assert.ok(Math.abs(p10.centsDelta) >= 20);
  assert.ok(computePitchPoints(5, 3) > computePitchPoints(1, 0));

  const f1 = buildFrequencyRound(1, () => 0.4);
  const f10 = buildFrequencyRound(10, () => 0.9);
  assert.ok(FREQUENCY_BANDS.some((b) => b.id === f1.targetBand.id));
  assert.ok(f1.boostDb > f10.boostDb && f10.boostDb >= 6);
  assert.ok(computeFrequencyPoints(5, 2) > computeFrequencyPoints(1, 0));

  const h1 = buildHarmonyRound(1, () => 0.1);
  const h5 = buildHarmonyRound(5, () => 0.7);
  const h8 = buildHarmonyRound(8, () => 0.9);
  assert.equal(h1.availableOptions.length, 2);
  assert.equal(h5.availableOptions.length, 3);
  assert.equal(h8.availableOptions.length, 4);
  assert.equal(h8.notesHz.length, h8.target.intervals.length);
  assert.ok(computeHarmonyPoints(6, 2) > computeHarmonyPoints(1, 0));
});

test('RG Daily Puzzle engine computes deterministic daily word, duplicate letters, and share text', async () => {
  const {
    buildDailyPuzzleShareText,
    buildKeyboardStateMap,
    computeDailyPuzzleScore,
    evaluateDailyGuess,
    getDailyWordForKey,
    normalizePuzzleInput,
  } = await import('../lib/playground/games/daily-puzzle/engine.ts');

  const w1 = getDailyWordForKey('2026-12-22');
  const w2 = getDailyWordForKey('2026-12-22');
  assert.equal(w1, w2);
  assert.equal(w1.length, 5);

  assert.equal(normalizePuzzleInput('rítmo!'), 'RITMO');

  // Duplicate letter handling: target "BEATS" has one 'E'; guessing "EEEEE" marks only index 1 correct
  const dupRow = evaluateDailyGuess('EEEEE', 'BEATS');
  assert.deepEqual(
    dupRow.map((t) => t.state),
    ['absent', 'correct', 'absent', 'absent', 'absent']
  );

  const exactRow = evaluateDailyGuess('BEATS', 'BEATS');
  assert.deepEqual(
    exactRow.map((t) => t.state),
    ['correct', 'correct', 'correct', 'correct', 'correct']
  );

  const kb = buildKeyboardStateMap([dupRow, exactRow]);
  assert.equal(kb.E, 'correct');

  assert.equal(computeDailyPuzzleScore(true, 1), 100);
  assert.equal(computeDailyPuzzleScore(true, 6), 25);
  assert.equal(computeDailyPuzzleScore(false, 6), 0);

  const share = buildDailyPuzzleShareText('2026-12-22', [exactRow], true);
  assert.match(share, /2026-12-22 \(1\/6\)/);
  assert.match(share, /🟩🟩🟩🟩🟩/);
});

test('RG Rhythm engine builds progressive rounds and grades timing accurately', async () => {
  const { buildRhythmRound, evaluateRhythmHit } = await import(
    '../lib/playground/games/rhythm/engine.ts'
  );

  const r1 = buildRhythmRound(1, () => 0.5);
  const r6 = buildRhythmRound(6, () => 0.2);

  assert.equal(r1.sequence.length, 3);
  assert.equal(r1.sequence[0].padIndex, 0);
  assert.equal(r1.sequence[0].timeMs, 0);
  assert.ok(r6.bpm > r1.bpm);
  assert.ok(r6.sequence.length > r1.sequence.length);
  assert.ok(r6.toleranceMs < r1.toleranceMs && r6.toleranceMs >= 150);

  // First tap anchors timing
  const first = evaluateRhythmHit({ timeMs: 0, padIndex: 0 }, 0, 999, 250, true);
  assert.equal(first.matched, true);
  assert.equal(first.grade, 'perfect');

  // Perfect timing on step 2
  const perf = evaluateRhythmHit({ timeMs: 600, padIndex: 2 }, 2, 620, 250, false);
  assert.equal(perf.matched, true);
  assert.equal(perf.grade, 'perfect');

  // Good timing within tolerance
  const good = evaluateRhythmHit({ timeMs: 600, padIndex: 2 }, 2, 780, 250, false);
  assert.equal(good.matched, true);
  assert.equal(good.grade, 'good');

  // Wrong pad or out-of-window timing misses
  const wrongPad = evaluateRhythmHit({ timeMs: 600, padIndex: 2 }, 1, 600, 250, false);
  assert.equal(wrongPad.matched, false);
  const late = evaluateRhythmHit({ timeMs: 600, padIndex: 2 }, 2, 950, 250, false);
  assert.equal(late.matched, false);
});

test('RG Playground local score store tracks personal bests safely and independently', async () => {
  const { applyMatchScoreToStore, parsePlaygroundScores } = await import(
    '../lib/playground/scores.ts'
  );

  assert.deepEqual(parsePlaygroundScores(null), {});
  assert.deepEqual(parsePlaygroundScores('{bad json'), {});

  const first = applyMatchScoreToStore({}, {
    gameId: 'snake',
    score: 42,
    mode: 'solo',
    won: false,
    playedAt: '2026-12-22T12:00:00.000Z',
  });
  assert.equal(first.isNewBest, true);
  assert.equal(first.record.bestScore, 42);
  assert.equal(first.record.matchesPlayed, 1);
  assert.equal(first.record.wins, 0);

  const lower = applyMatchScoreToStore(first.next, {
    gameId: 'snake',
    score: 18,
    mode: 'solo',
    won: false,
    playedAt: '2026-12-22T12:05:00.000Z',
  });
  assert.equal(lower.isNewBest, false);
  assert.equal(lower.record.bestScore, 42);
  assert.equal(lower.record.lastScore, 18);
  assert.equal(lower.record.matchesPlayed, 2);

  const higher = applyMatchScoreToStore(lower.next, {
    gameId: 'snake',
    score: 95,
    mode: 'room',
    won: true,
    playedAt: '2026-12-22T12:10:00.000Z',
  });
  assert.equal(higher.isNewBest, true);
  assert.equal(higher.record.bestScore, 95);
  assert.equal(higher.record.wins, 1);

  const roundTripped = parsePlaygroundScores(JSON.stringify(higher.next));
  assert.equal(roundTripped.snake.bestScore, 95);
  assert.equal(roundTripped.snake.matchesPlayed, 3);
});

test('RG Snake engine handles progressive speed, steering, respawn, and solo/multiplayer match end', async () => {
  const {
    SNAKE_BASE_SPEED,
    SNAKE_BOOST_SPEED_MULT,
    SNAKE_MAX_PROGRESSIVE_BONUS,
    SNAKE_WORLD_H,
    SNAKE_WORLD_W,
    computeSnakeStepSpeed,
    createInitialSnakes,
    distSqPointToSegment,
    evaluateSnakeMatchOutcome,
    findSafestRespawnSpot,
    isAnySnakeCrossingWall,
    normalizeAngle,
    steerAngle,
  } = await import('../lib/playground/games/snake/engine.ts');

  // Progressive speed increases with score and caps fairly
  const baseSpd = computeSnakeStepSpeed(0, false);
  const midSpd = computeSnakeStepSpeed(60, false);
  const maxSpd = computeSnakeStepSpeed(999, false);
  const boostSpd = computeSnakeStepSpeed(0, true);
  assert.equal(baseSpd, SNAKE_BASE_SPEED);
  assert.ok(midSpd > baseSpd && midSpd < maxSpd);
  assert.equal(maxSpd, SNAKE_BASE_SPEED + SNAKE_MAX_PROGRESSIVE_BONUS);
  assert.equal(boostSpd, SNAKE_BASE_SPEED * SNAKE_BOOST_SPEED_MULT);

  // Steering clamps smoothly per tick
  const turned = steerAngle(0, Math.PI, 0.3);
  assert.ok(Math.abs(turned) <= 0.3001);
  assert.ok(Math.abs(normalizeAngle(Math.PI * 3) - Math.PI) < 0.0001);

  // Segment distance check (eat/collision accuracy)
  assert.equal(distSqPointToSegment(5, 5, 0, 5, 10, 5), 0);
  assert.equal(distSqPointToSegment(5, 8, 0, 5, 10, 5), 9);

  // Solo + bots creation & immediate Game Over when sole human dies
  const soloSnakes = createInitialSnakes(
    [{ userId: 'u1', name: 'Rafael', joinedAt: 1 }],
    true
  );
  assert.equal(soloSnakes.length, 4);
  assert.equal(soloSnakes.filter((s) => s.isBot).length, 3);
  assert.equal(evaluateSnakeMatchOutcome(soloSnakes).ended, false);

  soloSnakes[0].alive = false;
  const soloDeadOutcome = evaluateSnakeMatchOutcome(soloSnakes);
  assert.equal(soloDeadOutcome.ended, true);

  // Multiplayer (2+ humans): keeps playing if 1 human dies while 2 snakes remain alive
  const mpSnakes = createInitialSnakes(
    [
      { userId: 'u1', name: 'P1', joinedAt: 1 },
      { userId: 'u2', name: 'P2', joinedAt: 2 },
      { userId: 'u3', name: 'P3', joinedAt: 3 },
    ],
    false
  );
  mpSnakes[0].alive = false;
  assert.equal(evaluateSnakeMatchOutcome(mpSnakes).ended, false);
  mpSnakes[1].alive = false;
  const mpWin = evaluateSnakeMatchOutcome(mpSnakes);
  assert.equal(mpWin.ended, true);
  assert.equal(mpWin.winnerId, 'u3');

  // Safest respawn stays strictly inside arena bounds
  const safe = findSafestRespawnSpot(mpSnakes, 'u1');
  assert.ok(safe.x >= 100 && safe.x <= SNAKE_WORLD_W - 100);
  assert.ok(safe.y >= 100 && safe.y <= SNAKE_WORLD_H - 100);

  // Wall crossing detection
  assert.equal(isAnySnakeCrossingWall(mpSnakes), false);
  mpSnakes[2].body = [
    { x: 10, y: 100 },
    { x: SNAKE_WORLD_W - 10, y: 100 },
  ];
  assert.equal(isAnySnakeCrossingWall(mpSnakes), true);
});
