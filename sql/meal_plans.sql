-- Nutrition planner (Nov 30 2026). One row per member per plan week.
-- plan holds the generated week (days, slots, meals, prep sheet); prefs is the
-- intake answers the plan was built from, so a later prefs change can be
-- detected. The fcf-meal-plan edge function writes rows as the signed-in
-- member (RLS below), the app reads them directly.

CREATE TABLE IF NOT EXISTS meal_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) NOT NULL,
  week_start date NOT NULL,
  plan jsonb NOT NULL,
  prefs jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'ready',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, week_start)
);

ALTER TABLE meal_plans ENABLE ROW LEVEL SECURITY;

CREATE POLICY "users can view own meal plans" ON meal_plans
  FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "users can insert own meal plans" ON meal_plans
  FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "users can update own meal plans" ON meal_plans
  FOR UPDATE USING (auth.uid() = user_id);
CREATE POLICY "users can delete own meal plans" ON meal_plans
  FOR DELETE USING (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS idx_meal_plans_user_week ON meal_plans(user_id, week_start DESC);
