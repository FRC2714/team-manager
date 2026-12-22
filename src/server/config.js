// Settings: non-secret values from the hidden _config tab, secrets and sheet IDs from Script Properties.
// Never log or return secret values. Error messages name the key only.

var CFG_ = { values: null, sheets: {} };

function cfg_props_() { return PropertiesService.getScriptProperties(); }

// Secret or setup value from Script Properties. Throws if missing (message names the key, never a value).
function cfg_secret(key) {
  // Trim stray spaces, quotes or line breaks picked up when pasting.
  var v = String(cfg_props_().getProperty(key) || '').trim().replace(/^["']|["']$/g, '').trim();
  if (!v) throw new Error('Script Property ' + key + ' is not set. An admin must add it in Project Settings.');
  return v;
}

function cfg_secretOptional(key) { return String(cfg_props_().getProperty(key) || '').trim(); }

// Each spreadsheet is opened once per execution.
function cfg_open_(key) { return CFG_.sheets[key] || (CFG_.sheets[key] = SpreadsheetApp.openById(cfg_secret(key))); }
function cfg_masterSheet() { return cfg_open_('MASTER_SHEET_ID'); }
function cfg_restrictedSheet() { return cfg_open_('RESTRICTED_SHEET_ID'); }

// All _config rows as {key: value}, read once per execution.
function cfg_all() {
  if (!CFG_.values) CFG_.values = tcache_derived_('cfg', ['_config'], '', cfg_read_);
  return CFG_.values;
}

function cfg_read_() {
  var ss = cfg_masterSheet();
  var sheet = ss.getSheetByName('_config');
  var values = sheet.getDataRange().getValues();
  DB_.reads++;
  var tz = ss.getSpreadsheetTimeZone();
  var out = {};
  for (var i = 1; i < values.length; i++) {
    var k = String(values[i][0] || '').trim();
    if (!k) continue;
    var v = values[i][1];
    // Sheets turns "16:00" into a time value. Settings are text, so turn times back into HH:mm
    // in the sheet's own time zone (the zone the cell was typed in).
    if (v instanceof Date) v = v.getFullYear() < 1901 ? Utilities.formatDate(v, tz, 'HH:mm') : Utilities.formatDate(v, tz, 'yyyy-MM-dd');
    out[k] = v;
  }
  return out;
}

function cfg_get(key, fallback) {
  var v = cfg_all()[key];
  if (v === undefined || v === '') {
    if (fallback !== undefined) return fallback;
    throw new Error('Missing _config value: ' + key);
  }
  return v;
}

function cfg_tz() { return cfg_get('timezone', 'America/Chicago'); }

// Admin emails for failure alerts: everyone with the admin role on the Roles tab.
function cfg_adminEmails() {
  return db_all('Roles').filter(function (r) {
    return String(r.roles).split(',').map(function (s) { return s.trim(); }).indexOf('admin') >= 0;
  }).map(function (r) { return r.email; });
}

// Default _config rows (CLAUDE.md section 12). Setup seeds any that are missing; it never overwrites.
var CFG_DEFAULTS = [
  ['season', '2027'],
  ['timezone', 'America/Chicago'],
  ['discord_guild_id', ''],
  ['discord_app_id', ''],
  ['discord_channel_announcements', ''],
  ['discord_channel_mentors', ''],
  ['discord_channel_attendance_report', ''],
  ['discord_channel_compliance_alerts', ''],
  ['discord_channel_fab', ''],
  ['discord_channel_welcome', ''], // "Connect Discord" posts a welcome here when it adds someone to the server (blank = no post)
  ['discord_role_ids', ''],
  ['github_org', 'FRC2714'],
  ['github_teams', '{"student":"students","mentor":"mentors","alumni":"alumni"}'], // role or subteam -> GitHub team slug (docs/provisioning.md)
  ['discord_posting', 'off'],
  ['discord_channel_help', ''], // Help needed posts; blank = the team meetings channel (#announcements)
  ['help_post_days_before', '2'],
  ['meal_slots', 'Vegetarian meal: 20, Meat meal: 20'],
  ['summary_email_parents', 'off'],
  ['discord_relay_url', 'https://team2714-discord-relay.manager-33d.workers.dev'],
  ['app_url', ''], // https://app.team2714.com/ once that site works (docs/web-domain.md); blank = the /exec URL
  ['checkin_hourly_hours_before', '4'],
  ['checkin_all_day_time', '16:00'],
  ['checkin_multi_day_days_before', '2'],
  ['cutoff_late_event_time', '10:00'],
  ['all_day_hours', '8'],
  ['no_response_threshold', '3'],
  ['shop_location', ''], // "lat, lng" of the shop for phone check-in; set it from Shop check-in > Phone check-in (blank = no location check)
  ['shop_radius_m', '150'], // how far from shop_location still counts as at the shop
  ['shop_place_names', 'shop'], // words in an event's location that mean the shop (a blank location counts too)
  ['weekly_summary_time', 'SUN 12:00'],
  ['mentor_summary_time', 'SUN 12:00'],
  ['no_response_alert_time', 'MON 09:00'],
  ['travel_attendance_threshold', ''],
  ['lettering_rules', ''],
  ['laser_approved_materials', 'Plywood, acrylic, MDF, cardboard, paper'],
  ['purchase_vendors', 'REV, AndyMark, WCP, McMaster-Carr, DigiKey, Amazon, Other'],
  ['budget_lines', 'Robot, Spares, Tools, Outreach, Travel, Shop'],
  // Registration
  ['dues_amount', '750'],
  ['registration_due', ''],
  ['subteams', 'Design, Electrical, Fabrication, Programming, Strategy'],
  ['registration_version', '2027.1'],
  ['handbook_version', ''],
  ['handbook_url', ''],
  ['first_join_url', ''], // FIRST dashboard "join team" link shown on registration
  ['zelle_tag', ''], // where families send dues by Zelle
  ['paypal_email', ''], // PayPal account email for dues (blank = PayPal not offered)
  ['code_of_conduct_version', ''],
  ['code_of_conduct_url', ''],
  ['media_release_version', ''],
  ['group_students', 'students@team2714.com'],
  ['group_parents', 'parents@team2714.com'],
  ['readiness_emails', 'off'],
  ['readiness_check_time', 'MON 08:00'],
  ['account_welcome_emails', 'on'], // when a team account is created, email the student (guardians copied) how to sign in
  ['offboard_suspend_days', '30'],
  // Provisioning
  ['group_mentors', 'mentors@team2714.com'],
  ['group_alumni', 'alumni@team2714.com'],
  ['group_alumniparents', 'alumniparents@team2714.com'],
  ['group_leads', ''], // optional Google Group of captains and subteam leads, added as a guest on Student leaders events
  ['group_subteams', '{}'],
  ['workspace_domain', 'team2714.com'],
  ['workspace_student_ou', '/']
];
