-- CRM v2: prospecting, follow-up and team administration.
-- Additive only: no DROP TABLE, no destructive ALTER. Safe to re-run (every
-- statement is IF NOT EXISTS or guarded by the calling script catching the
-- "duplicate column" error for ALTER TABLE ADD COLUMN, which SQLite has no
-- IF NOT EXISTS for).

-- ---- users: active flag ----
ALTER TABLE users ADD COLUMN active INTEGER NOT NULL DEFAULT 1;

-- ---- leads: extend with CRM fields ----
ALTER TABLE leads ADD COLUMN lead_type TEXT NOT NULL DEFAULT 'institucion'; -- 'individual' | 'institucion'
ALTER TABLE leads ADD COLUMN phone TEXT;
ALTER TABLE leads ADD COLUMN contact_title TEXT;      -- cargo del contacto (si institución)
ALTER TABLE leads ADD COLUMN decision_maker TEXT;     -- quién decide la compra
ALTER TABLE leads ADD COLUMN country TEXT;
ALTER TABLE leads ADD COLUMN interest TEXT;           -- programa/servicio de interés
ALTER TABLE leads ADD COLUMN owner_user_id INTEGER;   -- responsable actual
ALTER TABLE leads ADD COLUMN created_by_user_id INTEGER;
ALTER TABLE leads ADD COLUMN next_follow_up_at TEXT;  -- denormalized cache of the next pending task's due date, kept in sync by the API

CREATE INDEX IF NOT EXISTS idx_leads_owner ON leads(owner_user_id);
CREATE INDEX IF NOT EXISTS idx_leads_next_follow_up ON leads(next_follow_up_at);
CREATE INDEX IF NOT EXISTS idx_leads_phone ON leads(phone);

-- ---- activities: full history per lead ----
CREATE TABLE IF NOT EXISTS activities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id INTEGER NOT NULL REFERENCES leads(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  type TEXT NOT NULL, -- llamada | mensaje | reunion | propuesta | nota | cambio_etapa | no_asistio
  content TEXT DEFAULT '',
  from_status TEXT,
  to_status TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_activities_lead ON activities(lead_id, created_at);

-- ---- tasks: follow-ups / next actions ----
CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id INTEGER NOT NULL REFERENCES leads(id),
  user_id INTEGER NOT NULL REFERENCES users(id), -- assignee
  action_type TEXT NOT NULL, -- llamar | enviar_propuesta | enviar_whatsapp | reunion | otro
  due_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pendiente', -- pendiente | completada | reprogramada | no_asistio
  notes TEXT DEFAULT '',
  rescheduled_from_task_id INTEGER REFERENCES tasks(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_tasks_user_status_due ON tasks(user_id, status, due_at);
CREATE INDEX IF NOT EXISTS idx_tasks_lead ON tasks(lead_id);
