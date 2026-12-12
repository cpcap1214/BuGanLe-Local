CREATE SCHEMA IF NOT EXISTS buganle;
SET search_path TO buganle,public;
CREATE TABLE IF NOT EXISTS user_account (
 user_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),username text NOT NULL UNIQUE,
 display_name text NOT NULL CHECK(btrim(display_name)<>''),password_hash text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS user_role (
 user_id uuid REFERENCES user_account ON DELETE CASCADE,role text CHECK(role IN ('User','Admin')),PRIMARY KEY(user_id,role));
CREATE TABLE IF NOT EXISTS career_profile (
 user_id uuid PRIMARY KEY REFERENCES user_account ON DELETE CASCADE,current_title text NOT NULL DEFAULT '',
 experience_range text NOT NULL DEFAULT 'none'
 CHECK(experience_range IN ('none','less_than_one','one_to_two','three_to_five','six_to_ten','more_than_ten')),
 preferred_work_mode text NOT NULL DEFAULT 'any'
 CHECK(preferred_work_mode IN ('any','onsite','hybrid','remote')),revision integer NOT NULL DEFAULT 1,
 updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS company (company_id text PRIMARY KEY,company_name text NOT NULL);
CREATE TABLE IF NOT EXISTS job (
 job_id text PRIMARY KEY,company_id text NOT NULL REFERENCES company ON DELETE RESTRICT,
 source_key text NOT NULL,source_job_id text NOT NULL,title text NOT NULL,description text NOT NULL,
 apply_url text NOT NULL,
 job_type text NOT NULL CHECK(job_type IN ('regular','internship','other','unknown')),
 work_mode text NOT NULL CHECK(work_mode IN ('onsite','hybrid','remote','unknown')),
 experience_level text NOT NULL CHECK(experience_level IN ('intern_apprentice','early','mid','advanced','unknown')),
 status text NOT NULL CHECK(status IN ('active','inactive')),posted_at timestamptz,
 first_seen_at timestamptz NOT NULL,last_seen_at timestamptz NOT NULL,
 revision integer NOT NULL DEFAULT 1,UNIQUE(source_key,source_job_id));
CREATE TABLE IF NOT EXISTS job_location (
 job_id text REFERENCES job ON DELETE CASCADE,city_name text NOT NULL,PRIMARY KEY(job_id,city_name));
CREATE TABLE IF NOT EXISTS skill (skill_id text PRIMARY KEY,skill_name text NOT NULL);
CREATE TABLE IF NOT EXISTS occupation (occupation_id text PRIMARY KEY,occupation_name text NOT NULL);
CREATE TABLE IF NOT EXISTS job_skill (
 job_id text REFERENCES job ON DELETE CASCADE,skill_id text REFERENCES skill ON DELETE RESTRICT,PRIMARY KEY(job_id,skill_id));
CREATE TABLE IF NOT EXISTS job_role (
 job_id text REFERENCES job ON DELETE CASCADE,occupation_id text REFERENCES occupation ON DELETE RESTRICT,PRIMARY KEY(job_id,occupation_id));
CREATE TABLE IF NOT EXISTS user_skill (
 user_id uuid REFERENCES career_profile ON DELETE CASCADE,skill_id text REFERENCES skill ON DELETE RESTRICT,PRIMARY KEY(user_id,skill_id));
CREATE TABLE IF NOT EXISTS user_target_role (
 user_id uuid REFERENCES career_profile ON DELETE CASCADE,occupation_id text REFERENCES occupation ON DELETE RESTRICT,PRIMARY KEY(user_id,occupation_id));
CREATE TABLE IF NOT EXISTS preferred_city (
 user_id uuid REFERENCES career_profile ON DELETE CASCADE,city_name text NOT NULL,PRIMARY KEY(user_id,city_name));
CREATE TABLE IF NOT EXISTS job_preference (
 user_id uuid REFERENCES user_account ON DELETE CASCADE,job_id text REFERENCES job ON DELETE CASCADE,
 state text NOT NULL CHECK(state IN ('saved','hidden')),reason_code text,
 updated_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(user_id,job_id),
 CHECK(reason_code IS NULL OR reason_code IN ('wrong_role','wrong_skills','wrong_location','wrong_seniority','wrong_company','other')),
 CHECK((state='saved' AND reason_code IS NULL) OR (state='hidden' AND reason_code IS NOT NULL)));
CREATE TABLE IF NOT EXISTS company_follow (
 user_id uuid REFERENCES user_account ON DELETE CASCADE,company_id text REFERENCES company ON DELETE RESTRICT,
 followed_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(user_id,company_id));
CREATE TABLE IF NOT EXISTS app_session (
 token_hash text PRIMARY KEY,user_id uuid NOT NULL REFERENCES user_account ON DELETE CASCADE,
 expires_at timestamptz NOT NULL DEFAULT now()+interval '1 day');
CREATE TABLE IF NOT EXISTS event_outbox (
 event_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),actor_id uuid REFERENCES user_account ON DELETE SET NULL,
 event text NOT NULL,properties jsonb NOT NULL DEFAULT '{}',created_at timestamptz NOT NULL DEFAULT now(),
 delivered_at timestamptz);
CREATE TABLE IF NOT EXISTS import_meta (version text PRIMARY KEY,manifest jsonb NOT NULL,imported_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS job_active_seen_idx ON job(first_seen_at DESC,job_id) WHERE status='active';
CREATE INDEX IF NOT EXISTS job_active_type_seen_idx ON job(job_type,first_seen_at DESC,job_id) WHERE status='active';
CREATE INDEX IF NOT EXISTS job_company_status_idx ON job(company_id,status);
CREATE INDEX IF NOT EXISTS job_active_company_seen_idx ON job(company_id,first_seen_at DESC,job_id) WHERE status='active';
CREATE INDEX IF NOT EXISTS job_location_city_idx ON job_location(city_name,job_id);
CREATE INDEX IF NOT EXISTS job_skill_reverse_idx ON job_skill(skill_id,job_id);
CREATE INDEX IF NOT EXISTS job_role_reverse_idx ON job_role(occupation_id,job_id);
CREATE INDEX IF NOT EXISTS preference_user_state_idx ON job_preference(user_id,state,updated_at DESC);
CREATE INDEX IF NOT EXISTS event_pending_idx ON event_outbox(created_at) WHERE delivered_at IS NULL;
CREATE TABLE IF NOT EXISTS web_profile(user_id uuid PRIMARY KEY REFERENCES user_account ON DELETE CASCADE,body jsonb NOT NULL);
CREATE TABLE IF NOT EXISTS web_evidence(user_id uuid PRIMARY KEY REFERENCES user_account ON DELETE CASCADE,revision integer NOT NULL DEFAULT 0,body jsonb NOT NULL DEFAULT '{"entries":[],"confirmations":[]}');
CREATE TABLE IF NOT EXISTS local_plan(user_id uuid PRIMARY KEY REFERENCES user_account ON DELETE CASCADE,tier text NOT NULL CHECK(tier IN ('free','pro','ultra')));
CREATE TABLE IF NOT EXISTS agent_waitlist(email text PRIMARY KEY,created_at timestamptz DEFAULT now());

ALTER TABLE web_evidence ALTER COLUMN body SET DEFAULT '{"entries":[],"confirmations":[]}'::jsonb;
UPDATE web_evidence SET body=body || '{"confirmations":[]}'::jsonb WHERE NOT body ? 'confirmations';

-- 舊版資料庫建立時沒有下列 CHECK；每次啟動補上一次，已存在時略過。名稱與 CREATE TABLE 內自動產生的相同。
DO $$ BEGIN ALTER TABLE job ADD CONSTRAINT job_job_type_check CHECK(job_type IN ('regular','internship','other','unknown'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE job ADD CONSTRAINT job_work_mode_check CHECK(work_mode IN ('onsite','hybrid','remote','unknown'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE job ADD CONSTRAINT job_experience_level_check CHECK(experience_level IN ('intern_apprentice','early','mid','advanced','unknown'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE career_profile ADD CONSTRAINT career_profile_experience_range_check
 CHECK(experience_range IN ('none','less_than_one','one_to_two','three_to_five','six_to_ten','more_than_ten'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
