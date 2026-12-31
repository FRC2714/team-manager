// Table definitions for the Master Sheet and Restricted Sheet (CLAUDE.md section 6).
// Pure data. Setup creates tabs from this; db.js uses it to find the ID column and prefix.
// Column order here is the order setup creates. Never reorder live tabs; append new columns at the end.

var SCHEMA_TRAILING = ['created_at', 'updated_at', 'updated_by'];

// key: tab name. idPrefix null means the ID is a natural key (email, calendar_key, person_id).
// log: append-only log tab, no trailing columns.
var SCHEMA_TABLES = {
  // ----- Master Sheet -----
  People: { idPrefix: 'P', cols: ['person_id', 'type', 'first', 'last', 'preferred_name', 'pronouns', 'team_email', 'personal_email', 'phone', 'grad_year', 'school', 'subteam', 'status', 'household_id', 'photo_url', 'shirt_size', 'can_drive', 'screening_completed', 'screening_expires', 'discord_user_id', 'trained_machines', 'school_district', 'first_season', 'subteam_interest', 'leadership_interest', 'prior_robotics', 'left_date', 'driver_verified_until', 'employer', 'employer_gives'] },
  Households: { idPrefix: 'H', cols: ['household_id', 'address', 'primary_guardian_id', 'secondary_guardian_id', 'preferred_language', 'payment_contact_id', 'signin_emails'] },
  Accounts: { idPrefix: 'AC', cols: ['account_id', 'person_id', 'service', 'handle', 'external_id', 'status', 'last_checked', 'last_error'] },
  Forms: { idPrefix: 'FO', cols: ['form_id', 'person_id', 'form_type', 'season', 'status', 'file_link', 'received_date', 'expires', 'form_version'] },
  Dues: { idPrefix: 'D', cols: ['dues_id', 'person_id', 'season', 'amount_due', 'amount_paid', 'method', 'paid_date', 'scholarship', 'balance'] },
  Calendars: { idPrefix: null, cols: ['calendar_key', 'calendar_id', 'role', 'discord_channel_id'] },
  Events: { idPrefix: 'E', cols: ['event_id', 'calendar_role', 'gcal_event_id', 'gcal_link', 'title', 'description', 'location', 'start', 'end', 'meeting_type', 'parent_event_id', 'hours', 'required', 'meals', 'status', 'last_synced_snapshot', 'audience', 'help_post'] },
  CheckinPosts: { idPrefix: 'CP', cols: ['post_id', 'event_id', 'channel_id', 'message_id', 'posted_at', 'cutoff_at', 'status', 'last_error', 'shown_snapshot'] },
  Attendance: { idPrefix: 'AT', cols: ['attendance_id', 'event_id', 'person_id', 'rsvp', 'rsvp_source', 'rsvp_at', 'reactions', 'has_clock', 'note', 'checked_in_at', 'checked_out_at', 'hours_credited', 'nudged_at', 'checkin_via', 'checkin_place'] },
  Signups: { idPrefix: 'S', cols: ['slot_id', 'event_id', 'slot_type', 'label', 'person_id', 'household_id', 'notes', 'status', 'seats', 'riders'] },
  WeeklySummaries: { idPrefix: 'WS', cols: ['summary_id', 'kind', 'channel_id', 'message_id', 'window_start', 'window_end', 'shown_snapshot', 'thread_message_id'] },
  Purchases: { idPrefix: 'R', cols: ['req_id', 'requester_id', 'item', 'vendor', 'part_number', 'link', 'qty', 'unit_price', 'shipping', 'total', 'budget_line', 'priority', 'need_by', 'why', 'subteam', 'status', 'approver_id', 'approved_at', 'card_holder_id', 'order_number', 'order_date', 'tracking', 'received_date', 'receipt_link', 'comments', 'group_id'] },
  Budget: { idPrefix: 'B', cols: ['budget_id', 'line', 'season', 'allocated', 'committed', 'spent', 'owner_id'] },
  Reimbursements: { idPrefix: 'RB', cols: ['reimb_id', 'person_id', 'req_id', 'amount', 'receipt_link', 'paid_date'] },
  Projects: { idPrefix: 'PR', cols: ['project_id', 'name', 'archived'] },
  Machines: { idPrefix: 'M', cols: ['machine_id', 'name', 'processes', 'location', 'status', 'maintenance_note', 'reported_by', 'reported_at', 'last_service', 'howto_link', 'photo_url', 'owner_id', 'kind', 'materials', 'max_size', 'notes'] },
  FabJobs: { idPrefix: 'J', cols: ['job_id', 'requester_id', 'project_id', 'name', 'process', 'machine_id', 'qty', 'material', 'color', 'due', 'priority', 'designer_notes', 'file_folder', 'onshape_url', 'onshape_document_id', 'onshape_version_id', 'onshape_element_id', 'onshape_part_id', 'part_number', 'release_checks', 'status', 'queue_position', 'assignee_id', 'bin_location', 'send_back_reason', 'batch_id', 'batch_name', 'print_use', 'thickness', 'qty_done', 'needs_signoff', 'signoff_by'] },
  StatusHistory: { idPrefix: 'SH', cols: ['history_id', 'job_id', 'from_status', 'to_status', 'actor_id', 'reason', 'at'] },
  Inventory: { idPrefix: 'I', cols: ['item_id', 'name', 'vendor', 'part_number', 'bin', 'qty', 'reorder_point', 'cost'] },
  Sponsors: { idPrefix: 'SP', cols: ['sponsor_id', 'org', 'contact_person_id', 'tier', 'amount', 'in_kind', 'thank_you_sent', 'logo_link', 'renewal_date', 'contact_name', 'contact_email', 'notes'] },
  Outreach: { idPrefix: 'O', cols: ['outreach_id', 'event_id', 'person_id', 'hours', 'description', 'date'] },
  Incidents: { idPrefix: 'IN', cols: ['incident_id', 'date', 'event_id', 'people', 'type', 'description', 'action_taken', 'guardian_notified', 'reported_by'] },
  Findings: { idPrefix: 'F', cols: ['finding_id', 'kind', 'subject_key', 'subject_label', 'details', 'first_seen', 'last_seen', 'status', 'closed_by', 'close_reason', 'discord_message_id'] },
  ScreeningHistory: { idPrefix: 'SC', cols: ['screening_id', 'person_id', 'type', 'completed', 'expires', 'recorded_by'] },
  RoleChanges: { idPrefix: 'RC', cols: ['change_id', 'person_id', 'system', 'from', 'to', 'actor', 'at'] },
  Provisioning: { idPrefix: 'PV', cols: ['prov_id', 'person_id', 'service', 'action', 'target', 'reason', 'status', 'approved_by', 'result'] },
  Roles: { idPrefix: null, cols: ['email', 'person_id', 'roles', 'chaperone_from', 'chaperone_to'] },
  Jobs: { idPrefix: 'JR', cols: ['run_id', 'job', 'started', 'finished', 'rows_processed', 'cursor', 'status', 'error'] },
  Audit: { idPrefix: null, log: true, cols: ['timestamp', 'user', 'tab', 'row_id', 'field', 'old', 'new'] },
  SignIns: { idPrefix: null, log: true, cols: ['timestamp', 'email', 'person_id', 'roles', 'event', 'method', 'detail'] },
  Trips: { idPrefix: 'T', cols: ['trip_id', 'event_id', 'name', 'start_date', 'end_date', 'notes', 'status', 'packet_file_id', 'packet_link', 'packet_built_at', 'packet_roster', 'packet_error'] },
  TripPeople: { idPrefix: 'TP', cols: ['trip_person_id', 'trip_id', 'person_id', 'role', 'note'] },
  Batteries: { idPrefix: 'BT', cols: ['battery_id', 'label', 'year', 'status', 'notes'] },
  BatteryLog: { idPrefix: 'BL', cols: ['log_id', 'battery_id', 'at', 'action', 'match', 'voltage', 'resistance', 'note', 'person_id'] },
  PitLog: { idPrefix: 'PL', cols: ['pit_id', 'at', 'event_id', 'match', 'issue', 'fix', 'status', 'person_id', 'fixed_by', 'fixed_at'] },
  Deposits: { idPrefix: 'DP', cols: ['deposit_id', 'date', 'amount', 'description', 'source_key', 'status', 'dues_id', 'matched_by'] },
  MediaChannels: { idPrefix: null, cols: ['channel_id', 'channel', 'thread', 'last_message_id', 'latest_message_id', 'saved', 'not_saved', 'status'] },
  DiscordMedia: { idPrefix: null, log: true, cols: ['attachment_id', 'posted_at', 'channel', 'thread', 'author', 'person_id', 'file_name', 'type', 'size_mb', 'status', 'file_link', 'message_link', 'message_text', 'archived_at'] },
  _config: { idPrefix: null, hidden: true, cols: ['key', 'value'] },

  // ----- Restricted Sheet -----
  Emergency: { restricted: true, idPrefix: null, cols: ['person_id', 'contact1_name', 'contact1_relation', 'contact1_phone', 'contact2_name', 'contact2_relation', 'contact2_phone', 'allergies', 'medications', 'conditions', 'physician', 'preferred_hospital'] },
  Insurance: { restricted: true, idPrefix: null, cols: ['person_id', 'carrier', 'policy_holder', 'member_id', 'group_number', 'card_front_link', 'card_back_link'] },
  Consent: { restricted: true, idPrefix: null, cols: ['person_id', 'season', 'guardian_name', 'guardian_email', 'medical_authorization', 'photo_release', 'travel_consent', 'signed_on', 'form_version', 'document_link', 'expires_on', 'recorded_by'] },
  AccessLog: { restricted: true, idPrefix: null, log: true, cols: ['timestamp', 'viewer_email', 'person_id', 'action'] }
};

// Full header row for a tab, including trailing audit columns where they apply.
function schemaHeaders(tab) {
  var t = SCHEMA_TABLES[tab];
  if (!t) throw new Error('Unknown table: ' + tab);
  return t.log ? t.cols.slice() : t.cols.concat(SCHEMA_TRAILING);
}

function schemaTabs(restricted) {
  return Object.keys(SCHEMA_TABLES).filter(function (k) { return !!SCHEMA_TABLES[k].restricted === !!restricted; });
}

// Columns to add to an existing header row (never reorders, never removes).
function schemaMissingColumns(tab, existingHeaders) {
  var have = {};
  existingHeaders.forEach(function (h) { have[String(h).trim()] = true; });
  return schemaHeaders(tab).filter(function (h) { return !have[h]; });
}

if (typeof module !== 'undefined') module.exports = { SCHEMA_TABLES, SCHEMA_TRAILING, schemaHeaders, schemaTabs, schemaMissingColumns };
