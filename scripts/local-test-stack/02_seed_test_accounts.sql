-- ─────────────────────────────────────────────────────────────────────────────
-- TEST ONLY — dedicated test accounts for the Projects two-session scenarios.
-- leo + pierre are the participants; third + stranger are used to prove the
-- allowlist rejects them. Emails match .env.local allowlist where relevant;
-- passwords left NULL → email-only credentials login, same as production
-- passwordless accounts. Never runs against hosted infrastructure.
-- ─────────────────────────────────────────────────────────────────────────────

INSERT INTO organizations (id, name) VALUES ('00000000-0000-0000-0000-000000000001', 'Capybara Coffee')
ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name;

UPDATE organizations SET name = 'Capybara Coffee'
 WHERE id = '00000000-0000-0000-0000-000000000001';

INSERT INTO users (id, email, name, global_role, organization_id) VALUES
  ('00000000-0000-0000-0000-0000000000a1', 'leo.lecee@gmail.com',                'Leo',        'owner',  '00000000-0000-0000-0000-000000000001'),
  ('00000000-0000-0000-0000-0000000000a2', 'pierre@capybaracoffeethailand.com',  'Pierre',     'member', '00000000-0000-0000-0000-000000000001'),
  ('00000000-0000-0000-0000-0000000000a3', 'third@example.com',                  'Third',      'member', '00000000-0000-0000-0000-000000000001'),
  ('00000000-0000-0000-0000-0000000000a4', 'stranger@example.com',               'Stranger',   'member', '00000000-0000-0000-0000-000000000001')
ON CONFLICT (id) DO UPDATE SET email = EXCLUDED.email, name = EXCLUDED.name, global_role = EXCLUDED.global_role;

INSERT INTO locations (id, organization_id, name, slug) VALUES
  ('00000000-0000-0000-0000-000000000b01', '00000000-0000-0000-0000-000000000001', 'Koh Phangan', 'phangan'),
  ('00000000-0000-0000-0000-000000000b02', '00000000-0000-0000-0000-000000000001', 'Ekkamai',     'ekkamai'),
  ('00000000-0000-0000-0000-000000000b03', '00000000-0000-0000-0000-000000000001', 'Samui',       'samui'),
  ('00000000-0000-0000-0000-000000000b04', '00000000-0000-0000-0000-000000000001', 'Silom',       'silom'),
  ('00000000-0000-0000-0000-000000000b05', '00000000-0000-0000-0000-000000000001', 'Pattaya',     'pattaya'),
  ('00000000-0000-0000-0000-000000000b06', '00000000-0000-0000-0000-000000000001', 'Chiang Mai',  'chiang-mai'),
  ('00000000-0000-0000-0000-000000000b07', '00000000-0000-0000-0000-000000000001', 'Laguna',      'laguna'),
  ('00000000-0000-0000-0000-000000000b08', '00000000-0000-0000-0000-000000000001', 'Karon',       'karon')
ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name;

DELETE FROM project_participants;
INSERT INTO project_participants (user_id) VALUES
  ('00000000-0000-0000-0000-0000000000a1'),
  ('00000000-0000-0000-0000-0000000000a2');

DELETE FROM project_tasks;
DELETE FROM project_task_activity;
DELETE FROM project_task_comments;

INSERT INTO user_module_access (user_id, module_key, can_read, can_write, granted_by, granted_at) VALUES
  ('00000000-0000-0000-0000-0000000000a1', 'projects', true, true, '00000000-0000-0000-0000-0000000000a1', now()),
  ('00000000-0000-0000-0000-0000000000a2', 'projects', true, true, '00000000-0000-0000-0000-0000000000a1', now())
ON CONFLICT (user_id, module_key) DO UPDATE SET can_read = true, can_write = true;
