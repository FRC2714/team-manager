const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const load = () => import(pathToFileURL(path.join(__dirname, '..', 'relay', 'worker.mjs')).href);
// Fake token shape only: base64 of an id, then two filler parts. Not a real token.
const fake = (id) => Buffer.from(id).toString('base64').replace(/=+$/, '') + '.AAAAAA.' + 'x'.repeat(27);

test('bot id is read from the first token part', async () => {
  const r = await load();
  assert.strictEqual(r.botIdFromToken(fake(r.APP_ID)), r.APP_ID);
  assert.strictEqual(r.botIdFromToken('not a token!'), '');
});

test('our bot may use our guild, channels and its own user', async () => {
  const r = await load();
  const auth = 'Bot ' + fake(r.APP_ID);
  assert.strictEqual(r.checkRequest('GET', '/api/v10/guilds/' + r.GUILD_ID + '/roles', auth), '');
  assert.strictEqual(r.checkRequest('POST', '/api/v10/channels/123/messages', auth), '');
  assert.strictEqual(r.checkRequest('PUT', '/api/v10/channels/1/messages/2/reactions/%F0%9F%91%8D/@me', auth), '');
  assert.strictEqual(r.checkRequest('GET', '/api/v10/channels/1/messages/2/reactions/%F0%9F%91%8D?limit=100&after=5', auth), '');
  assert.strictEqual(r.checkRequest('POST', '/api/v10/users/@me/channels', auth), '');
  assert.strictEqual(r.checkRequest('GET', '/api/v10/guilds/' + r.GUILD_ID + '/members?limit=1000&after=0', auth), '');
});

test('other bots, other guilds and odd paths are refused', async () => {
  const r = await load();
  const auth = 'Bot ' + fake(r.APP_ID);
  assert.strictEqual(r.checkRequest('GET', '/api/v10/users/@me', 'Bot ' + fake('111111111111111111')), 'not our bot');
  assert.strictEqual(r.checkRequest('GET', '/api/v10/users/@me', ''), 'missing bot token');
  assert.strictEqual(r.checkRequest('GET', '/api/v10/guilds/999/roles', auth), 'path not allowed');
  assert.strictEqual(r.checkRequest('GET', '/api/v10/guilds/' + r.GUILD_ID + '9/roles', auth), 'path not allowed');
  assert.strictEqual(r.checkRequest('GET', '/api/v10/channels/../guilds/1', auth), 'bad path');
  assert.strictEqual(r.checkRequest('GET', '/api/v9/users/@me', auth), 'bad path');
  assert.strictEqual(r.checkRequest('OPTIONS', '/api/v10/users/@me', auth), 'method not allowed');
});

test('OAuth: code exchange only for our app; bearer only reads /users/@me', async () => {
  const r = await load();
  assert.strictEqual(r.checkRequest('POST', '/api/v10/oauth2/token', '', 'client_id=' + r.APP_ID + '&grant_type=authorization_code'), '');
  assert.strictEqual(r.checkRequest('POST', '/api/v10/oauth2/token', '', 'client_id=42'), 'not our application');
  assert.strictEqual(r.checkRequest('GET', '/api/v10/users/@me', 'Bearer abc'), '');
  assert.strictEqual(r.checkRequest('GET', '/api/v10/users/@me/guilds', 'Bearer abc'), 'bearer tokens may only read /users/@me');
});
