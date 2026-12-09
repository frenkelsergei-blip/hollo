const assert = require('node:assert/strict');
const { test } = require('node:test');
const { matchProviders } = require('../dist-electron/connectors/builtin/streamingGuide');
const { foldByShow } = require('../dist-electron/connectors/builtin/netflix');
const { rankTracks } = require('../dist-electron/connectors/builtin/appleMusic');
const { pkcePair, authorizeUrl, SPOTIFY_REDIRECT } = require('../dist-electron/connectors/builtin/spotify');
const { createHash } = require('node:crypto');

const providers = [
  { provider_id: 8, provider_name: 'Netflix' },
  { provider_id: 1796, provider_name: 'Netflix basic with Ads' },
  { provider_id: 350, provider_name: 'Apple TV+' },
  { provider_id: 9, provider_name: 'Amazon Prime Video' },
  { provider_id: 337, provider_name: 'Disney Plus' },
];

test('streaming services typed loosely find TMDB providers, exact name first, no duplicates', () => {
  const got = matchProviders('netflix, Apple TV+, prime video, Disney+, netflix, Hulu', providers).map((p) => p.provider_id);
  assert.deepEqual(got, [8, 350, 9, 337]);
});

test('Netflix episodes fold into one line per show, newest first', () => {
  const shows = foldByShow([
    { date: '8/12/26', title: 'Shrinking: Season 2: Episode 3', show: 'Shrinking' },
    { date: '7/12/26', title: 'Shrinking: Season 2: Episode 2', show: 'Shrinking' },
    { date: '6/12/26', title: 'The Movie' },
  ]);
  assert.deepEqual(shows, [
    { title: 'Shrinking', last: '8/12/26', episodes: 2 },
    { title: 'The Movie', last: '6/12/26', episodes: 1 },
  ]);
});

test('Apple Music: recent sorts by play date, most by count, never-played left out', () => {
  const lib = [
    { name: 'A', artist: 'x', plays: 3, played: '2026-12-01T10:00:00Z' },
    { name: 'B', artist: 'y', plays: 9, played: '2026-11-01T10:00:00Z' },
    { name: 'C', artist: 'z', plays: 0, played: null },
  ];
  assert.deepEqual(rankTracks(lib, 'recent', 5).map((t) => t.name), ['A', 'B']);
  assert.deepEqual(rankTracks(lib, 'most', 1).map((t) => t.name), ['B']);
});

test('Spotify sign-in uses PKCE S256 and the loopback redirect', () => {
  const { verifier, challenge } = pkcePair();
  assert.equal(challenge, createHash('sha256').update(verifier).digest('base64url'));
  const u = new URL(authorizeUrl('abc', challenge, 'st'));
  assert.equal(u.searchParams.get('redirect_uri'), SPOTIFY_REDIRECT);
  assert.equal(u.searchParams.get('code_challenge_method'), 'S256');
  assert.match(SPOTIFY_REDIRECT, /^http:\/\/127\.0\.0\.1:\d+\/callback$/);
  assert.match(u.searchParams.get('scope'), /user-read-recently-played/);
});
