-- Agent Builder step 4: test-sheet runs are queued, so a run needs a status
-- and timestamps, and test cases need a stable order.
--
-- Additive only, and only on two tables the Agent Builder itself introduced
-- (20261128000000_agent_builder). Existing RLS policies on both tables cover
-- the new columns; nothing else in the schema is touched.

CREATE TYPE "AgentTestRunStatus" AS ENUM ('QUEUED', 'RUNNING', 'COMPLETED', 'FAILED');

ALTER TABLE "agent_test_runs"
  ADD COLUMN "status" "AgentTestRunStatus" NOT NULL DEFAULT 'QUEUED',
  ADD COLUMN "total" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "error" TEXT,
  ADD COLUMN "created_by" TEXT,
  ADD COLUMN "started_at" TIMESTAMP(3),
  ADD COLUMN "completed_at" TIMESTAMP(3);

ALTER TABLE "agent_test_cases"
  ADD COLUMN "position" INTEGER NOT NULL DEFAULT 0;
