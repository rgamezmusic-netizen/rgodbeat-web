import test from 'node:test';
import assert from 'node:assert/strict';

test('RG Playground catalog defines unique IDs, valid categories, and only Snake as available', async () => {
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
    ['snake']
  );

  assert.equal(getPlaygroundGameById('snake')?.route, '/playground/snake');
  assert.ok(getVisiblePlaygroundGames().length >= 6);
  assert.ok(getPlaygroundGamesByCategory('arcade_relax').some((g) => g.id === 'snake'));
  assert.ok(getPlaygroundGamesByCategory('music_games').some((g) => g.id === 'rg-rhythm'));
  assert.equal(getPlaygroundGamesByCategory('music_games', { onlyAvailable: true }).length, 0);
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
