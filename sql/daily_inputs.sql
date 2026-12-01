-- Cross-device sync for the "daily inputs" that were previously
-- localStorage-only: water consumed, flight hours, sleep hours, morning
-- readiness. One row per user per calendar day (the user's LOCAL day,
-- not UTC — see localDateStr() in app.js, used consistently here to
-- avoid the exact same local-vs-UTC date bug already fixed elsewhere
-- for the training calendar).
--
-- localStorage remains as an instant-response cache/offline fallback;
-- this table is the actual cross-device source of truth.

CREATE TABLE daily_inputs (
  user_id uuid REFERENCES auth.users(id) NOT NULL,
  date date NOT NULL,
  water_in numeric,
  flight_hrs numeric,
  flight_hrs_touched boolean DEFAULT false,
  sleep_hours numeric,
  readiness integer,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, date)
);

ALTER TABLE daily_inputs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "users can view own daily inputs" ON daily_inputs
  FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "users can insert own daily inputs" ON daily_inputs
  FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "users can update own daily inputs" ON daily_inputs
  FOR UPDATE USING (auth.uid() = user_id);

-- ── Dec 1 2026: Apple Health daily snapshot ──────────────────────────────────
-- Added so members with no Oura ring still get a personal HRV baseline, and
-- so the "HRV below baseline" alert works for Apple Watch (and any device
-- that writes HRV to Apple Health) instead of being Oura-only.
--
-- hrv_ms is HealthKit heartRateVariabilitySDNN in MILLISECONDS. Deliberately
-- a separate column from Oura's hrv_balance (a 0-100 contributor score, held
-- in oura_daily) because the two are different scales and averaging them
-- together would be meaningless.
--
-- hrv_source is the HealthKit source name. SDNN is not comparable between
-- devices, so a baseline is only ever built from days whose source matches
-- today's reading.
ALTER TABLE public.daily_inputs
  ADD COLUMN IF NOT EXISTS hrv_ms     integer,
  ADD COLUMN IF NOT EXISTS resting_hr integer,
  ADD COLUMN IF NOT EXISTS hrv_source text;

-- Wide enough for real outliers, tight enough to reject a unit mix-up
-- rather than letting it quietly poison the baseline average.
ALTER TABLE public.daily_inputs
  ADD CONSTRAINT daily_inputs_hrv_ms_sane
  CHECK (hrv_ms IS NULL OR (hrv_ms > 0 AND hrv_ms < 500));

ALTER TABLE public.daily_inputs
  ADD CONSTRAINT daily_inputs_resting_hr_sane
  CHECK (resting_hr IS NULL OR (resting_hr > 20 AND resting_hr < 200));
