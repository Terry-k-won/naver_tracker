-- 블로그 자동화 칸 추가 (SQL Editor에서 한 번 실행)
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS sub_keywords TEXT DEFAULT '';
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS title TEXT DEFAULT '';
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS auto_instructions TEXT DEFAULT '';
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS auto_state TEXT DEFAULT '';
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS auto_log TEXT DEFAULT '';
CREATE INDEX IF NOT EXISTS idx_tasks_auto_state ON tasks(auto_state);

-- 2026-12-06 작업 표 정리: 원고 목표 글자수, 올릴 블로그 계정(계정이 여러 개인 병원용)
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS char_target TEXT DEFAULT '';
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS blog_account TEXT DEFAULT '';
