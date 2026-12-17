-- ==============================================================================
-- MEDI GO ROUND - 키워드 계획 보관 (2026-12-17)
-- Supabase 대시보드 > SQL Editor > New Query 에 전체를 붙여넣고 [Run] 한 번 실행.
-- 여러 번 실행해도 안전합니다.
--
-- 병원·주기별 키워드 계획서를 보관합니다.
--   items  : 계획표의 확정 키워드 행 (마감일·키워드·검색량·근거 등, 정리된 형태)
--   sheets : 가져온 엑셀의 모든 시트 원본 (개요·후보·제외·기존 글 대조 등 근거 자료)
-- ==============================================================================

CREATE TABLE IF NOT EXISTS keyword_plans (
  id TEXT PRIMARY KEY,
  hospital_id TEXT NOT NULL REFERENCES hospitals(id) ON DELETE CASCADE,
  cycle_key TEXT NOT NULL,              -- 예: "2026-12" (병원 주기의 시작 월)
  source_name TEXT DEFAULT '',          -- 가져온 파일 이름
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  sheets JSONB NOT NULL DEFAULT '[]'::jsonb,
  memo TEXT DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_keyword_plans_hospital ON keyword_plans(hospital_id, cycle_key);

ALTER TABLE keyword_plans ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Authenticated all on keyword_plans" ON keyword_plans;
CREATE POLICY "Authenticated all on keyword_plans" ON keyword_plans
  FOR ALL TO authenticated USING (true) WITH CHECK (true);

DROP TRIGGER IF EXISTS update_keyword_plans_updated_at ON keyword_plans;
CREATE TRIGGER update_keyword_plans_updated_at BEFORE UPDATE ON keyword_plans
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
