-- ==============================================================================
-- MEDI GO ROUND - 보안 잠금 (로그인한 사용자만 DB 읽기/쓰기)
--
-- [실행 순서 - 꼭 이 순서대로]
-- 1. Supabase 대시보드 > Authentication > Users > [Add user] 로 마스터 계정 1개 만들기
--    (이메일: master@medigo.cloud / 비밀번호: 팀 공용 비밀번호, "Auto Confirm User" 체크)
-- 2. Authentication > Sign In / Providers 에서 "Allow new users to sign up" 끄기
--    (끄지 않으면 아무나 가입해서 로그인할 수 있음)
-- 3. 새 코드(로그인 화면)를 사이트에 배포하고, 로그인이 되는지 확인
-- 4. 그 다음에 이 파일 전체를 SQL Editor 에 붙여넣고 [Run]
--    (3번 전에 실행하면 기존 사이트가 데이터를 못 읽어서 빈 화면이 됨)
-- ==============================================================================

-- 1. 예전 "누구나 전부 허용" 규칙 삭제
DROP POLICY IF EXISTS "Allow anon all on hospitals" ON hospitals;
DROP POLICY IF EXISTS "Allow anon all on tasks" ON tasks;
DROP POLICY IF EXISTS "Allow anon all on quota_overrides" ON quota_overrides;
DROP POLICY IF EXISTS "Allow anon all on tag_pool" ON tag_pool;

-- 2. 로그인한 사용자만 허용
CREATE POLICY "Authenticated all on hospitals" ON hospitals
  FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "Authenticated all on tasks" ON tasks
  FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "Authenticated all on quota_overrides" ON quota_overrides
  FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "Authenticated all on tag_pool" ON tag_pool
  FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- 3. 키워드 풀(tag_pool)에 검색량/문서수/갭 칸 추가 (여러 명이 키워드 풀을 함께 쓰도록)
ALTER TABLE tag_pool ADD COLUMN IF NOT EXISTS volume NUMERIC;
ALTER TABLE tag_pool ADD COLUMN IF NOT EXISTS docs NUMERIC;
ALTER TABLE tag_pool ADD COLUMN IF NOT EXISTS gap NUMERIC;
DO $$ BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE tag_pool;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 5. 블로그 자동화 칸 (작업별 서브 키워드·제목·지시·진행 상태·기록)
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS sub_keywords TEXT DEFAULT '';
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS title TEXT DEFAULT '';
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS auto_instructions TEXT DEFAULT '';
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS auto_state TEXT DEFAULT '';
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS auto_log TEXT DEFAULT '';
CREATE INDEX IF NOT EXISTS idx_tasks_auto_state ON tasks(auto_state);

-- 6. 작업 표 정리 (2026-12-06): 목표 글자수, 올릴 블로그 계정
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS char_target TEXT DEFAULT '';
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS blog_account TEXT DEFAULT '';
