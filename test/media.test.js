// Discord media archive: the rules, then the real server code against a fake Discord.
const test = require('node:test');
const assert = require('node:assert');
const D = require('./loadDomain')();
const fake = require('./fakeAppsScript');

test('media files only, forwards included, bots left out', () => {
  const m = { author: {}, attachments: [{ id: '1', filename: 'a.jpg', content_type: 'image/jpeg' }, { id: '2', filename: 'plate.step' }, { id: '3', filename: 'B.MOV' }], message_snapshots: [{ message: { attachments: [{ id: '4', filename: 'c.png' }] } }] };
  assert.deepEqual(D.mediaAttachments(m).map((a) => a.id), ['1', '3', '4']);
  assert.deepEqual(D.mediaAttachments(Object.assign({}, m, { author: { bot: true } })), []);
});

test('ids compare as numbers, links must be Discord\'s, names are safe', () => {
  assert.deepEqual(['1000', '999', '1001'].sort(D.mediaIdCompare), ['999', '1000', '1001']);
  assert.ok(D.mediaUrlOk('https://cdn.discordapp.com/attachments/1/2/a.jpg?ex=1'));
  assert.ok(!D.mediaUrlOk('https://cdn.discordapp.com.evil.example/a.jpg'));
  assert.equal(D.mediaFileName(new Date('2026-12-20T00:02:00Z'), 'Kai / Lee', { id: '99994821', filename: 'ro:bot.jpg' }, D.TEAM_TZ), '2026-12-19 1802 Kai Lee 4821 ro bot.jpg');
});

test('channel plan: threads join their channel, finished ones wait again only for newer messages', () => {
  const chans = [{ id: '1', type: 0, name: 'build', last_message_id: '50' }, { id: '2', type: 4, name: 'Category' }, { id: '3', type: 15, name: 'forum', last_message_id: '9' }, { id: '4', type: 0, name: 'empty' }];
  const threads = [{ id: '30', parent_id: '3', name: 'arm', last_message_id: '31' }];
  const p = D.mediaChannelPlan(chans, threads, []);
  assert.deepEqual(p.add.map((r) => [r.channel_id, r.channel, r.thread]), [['1', 'build', ''], ['30', 'forum', 'arm']]);
  const rows = p.add.map((r) => Object.assign({}, r, { status: 'done' }));
  assert.deepEqual(D.mediaChannelPlan(chans, threads, rows), { add: [], change: [] });
  chans[0].last_message_id = '51';
  assert.deepEqual(D.mediaChannelPlan(chans, threads, rows).change, [{ id: '1', patch: { latest_message_id: '51', status: 'waiting' } }]);
});

test('errors: two more tries, then one bad file is passed over, a second one pauses', () => {
  assert.equal(D.mediaAfterError({ on: true, saved: 5 }, 'x', '9').fails, 1);
  const skip = D.mediaAfterError({ on: true, saved: 5, fails: 2 }, 'x', '9');
  assert.equal(skip.skip, '9'); assert.notEqual(skip.on, false);
  assert.equal(D.mediaAfterError(Object.assign({ on: true, saved: 5 }, skip, { fails: 2 }), 'x', '10').on, false);
  assert.equal(D.mediaAfterError({ on: true, saved: 0, fails: 2 }, 'x', '9').on, false, 'nothing ever saved: downloads are blocked');
  assert.equal(D.mediaAfterError({ on: true, saved: 5, fails: 2 }, 'Drive is full', '').on, false);
});

const CDN = 'https://cdn.discordapp.com/attachments/';
function setup() {
  const e = fake('2027-01-12T12:00:00-06:00');
  e.seed('_config', [{ key: 'season', value: '2027' }, { key: 'discord_guild_id', value: '77' }]);
  e.seed('Roles', [{ email: 'boss@team2714.com', roles: 'manager' }, { email: 'kai@team2714.com', person_id: 'P-0001', roles: 'student' }]);
  e.seed('People', [{ person_id: 'P-0001', type: 'student', first: 'Kai', last: 'Lee', status: 'active', team_email: 'kai@team2714.com', discord_user_id: '555555555555555555' }]);
  e.signIn('boss@team2714.com'); e.signIn('kai@team2714.com');
  e.props.FOLDER_DISCORD_MEDIA = 'media';
  const at = '2026-12-20T00:02:00Z', kai = { id: '555555555555555555', username: 'kai' };
  e.discord.get = {
    '/guilds/77/channels': [{ id: '100', type: 0, name: 'build', last_message_id: '1100000000000000003' }, { id: '200', type: 0, name: 'secret', last_message_id: '5' }],
    '/guilds/77/threads/active': { threads: [] },
    '/channels/100/threads/archived': { threads: [], has_more: false },
    '/channels/200/threads/archived': { httpStatus: 403 },
    '/channels/200/messages': { httpStatus: 403 },
    '/channels/100/messages?limit=100&after=': [
      { id: '1100000000000000003', timestamp: at, author: kai, content: 'too big', attachments: [{ id: '1200000000000000003', filename: 'v.mp4', size: 90e6, url: CDN + 'v.mp4' }] },
      { id: '1100000000000000002', timestamp: at, author: { id: '9', username: 'guest' }, content: '=1+1', attachments: [{ id: '1200000000000000002', filename: 'gone.png', size: 10, url: CDN + 'gone.png' }] },
      { id: '1100000000000000001', timestamp: at, author: kai, content: 'arm!', attachments: [{ id: '1200000000000000001', filename: 'arm.jpg', content_type: 'image/jpeg', size: 2e6, url: CDN + 'arm.jpg?ex=1' }] }],
    [CDN + 'arm.jpg']: 'bytes', [CDN + 'gone.png']: { httpStatus: 404 }
  };
  e.props.MEDIA_STATE = JSON.stringify({ on: true, phase: 'scan' });
  return e;
}

test('a run saves, indexes and stops; the next day does not copy again', () => {
  const e = setup();
  e.job('discordMedia');
  const rows = e.rows('DiscordMedia');
  assert.deepEqual(rows.map((r) => [String(r.attachment_id), r.status]), [['1200000000000000001', 'saved'], ['1200000000000000002', 'missing'], ['1200000000000000003', 'too_large']]);
  assert.equal(rows[0].file_name, '2026-12-19 1802 Kai Lee 0001 arm.jpg');
  assert.equal(rows[0].person_id, 'P-0001');
  assert.equal(e.drive.files, 3, 'season folder, channel folder, one file');
  const ch = e.rows('MediaChannels');
  assert.deepEqual(ch.map((r) => [r.channel, r.status, String(r.last_message_id)]), [['build', 'done', '1100000000000000003'], ['secret', 'no_access', '']]);
  assert.equal(JSON.parse(e.props.MEDIA_STATE).phase, 'idle');
  const jobs = e.rows('Jobs').length;
  e.job('discordMedia');
  assert.equal(e.rows('Jobs').length, jobs, 'quiet once caught up');
  e.time('2027-01-13T00:10:00-06:00');
  e.job('discordMedia');
  assert.equal(e.rows('DiscordMedia').length, 3);
  assert.equal(e.mail.length, 0);
  const d = e.ok('boss@team2714.com', 'api_media');
  assert.equal(d.channels[0].saved, 1); assert.equal(d.channels[0].notSaved, 2);
  assert.deepEqual(d.problems.map((p) => p.status), ['too_large', 'missing']);
  assert.equal(e.call('kai@team2714.com', 'api_media').error, 'FORBIDDEN');
  assert.equal(e.call('kai@team2714.com', 'api_mediaStart').error, 'FORBIDDEN');
  assert.equal(e.call('kai@team2714.com', 'api_mediaPause').error, 'FORBIDDEN');
});

test('a run cut off before the channel row was saved never saves a file twice', () => {
  const e = setup();
  e.job('discordMedia');
  e.fresh();
  e.g.db_withLock(() => e.g.db_update('MediaChannels', '100', { status: 'waiting', last_message_id: '' }, 'test'));
  e.props.MEDIA_STATE = JSON.stringify({ on: true, phase: 'read', saved: 1 });
  e.job('discordMedia');
  assert.equal(e.rows('DiscordMedia').length, 3);
});

test('blocked downloads pause the archive after three runs with one email and no link in it', () => {
  const e = setup();
  e.discord.get[CDN + 'arm.jpg'] = { httpStatus: 403 };
  for (let i = 0; i < 5; i++) e.job('discordMedia');
  const s = JSON.parse(e.props.MEDIA_STATE);
  assert.equal(s.on, false);
  assert.match(s.error, /would not download from Discord \(answer 403\)/);
  assert.equal(e.rows('DiscordMedia').length, 0);
  assert.equal(e.rows('Jobs').filter((j) => j.status === 'failed').length, 1);
  assert.ok(!JSON.stringify(e.rows('Jobs')).includes('cdn.discordapp.com'));
});
