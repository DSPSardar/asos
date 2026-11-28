-- Agent Builder, Phase 1 foundation: five new tables.
--
-- Purely additive. No existing table, column, index or row is touched, and
-- nothing here sets tenants.settings.agentBuilderEnabled for any tenant —
-- the feature stays off everywhere until an operator turns it on per tenant
-- (never for the DSP tenant; see src/modules/agent-builder/agentBuilder.flag.js).
--
-- The CREATE statements are what `prisma migrate diff` generates for the
-- models in schema.prisma. The seed rows, row-level security and the
-- immutability trigger below them are written by hand, because Prisma cannot
-- express them.

-- CreateEnum
CREATE TYPE "AgentStatus" AS ENUM ('DRAFT', 'LIVE', 'PAUSED');

-- CreateTable
CREATE TABLE "agent_templates" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "job_description" JSONB NOT NULL,
    "sample_tests" JSONB NOT NULL DEFAULT '[]',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "agent_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agents" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "template_key" TEXT,
    "status" "AgentStatus" NOT NULL DEFAULT 'DRAFT',
    "live_version_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "agents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agent_versions" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "agent_id" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "job_description" JSONB NOT NULL,
    "product_context" TEXT NOT NULL DEFAULT '',
    "compiled_prompt" TEXT NOT NULL,
    "created_by" TEXT,
    "note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "agent_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agent_test_cases" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "agent_id" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "must_include" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "must_not_include" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "expect_handoff" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "agent_test_cases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agent_test_runs" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "version_id" TEXT NOT NULL,
    "passed" INTEGER NOT NULL DEFAULT 0,
    "failed" INTEGER NOT NULL DEFAULT 0,
    "results" JSONB NOT NULL DEFAULT '[]',
    "tokens_used" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "agent_test_runs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "agent_templates_key_key" ON "agent_templates"("key");

-- CreateIndex
CREATE UNIQUE INDEX "agents_live_version_id_key" ON "agents"("live_version_id");

-- CreateIndex
CREATE INDEX "agents_tenant_id_idx" ON "agents"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "agents_id_tenant_id_key" ON "agents"("id", "tenant_id");

-- CreateIndex
CREATE INDEX "agent_versions_tenant_id_idx" ON "agent_versions"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "agent_versions_agent_id_number_key" ON "agent_versions"("agent_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "agent_versions_id_tenant_id_key" ON "agent_versions"("id", "tenant_id");

-- CreateIndex
CREATE INDEX "agent_test_cases_tenant_id_idx" ON "agent_test_cases"("tenant_id");

-- CreateIndex
CREATE INDEX "agent_test_cases_agent_id_idx" ON "agent_test_cases"("agent_id");

-- CreateIndex
CREATE INDEX "agent_test_runs_tenant_id_idx" ON "agent_test_runs"("tenant_id");

-- CreateIndex
CREATE INDEX "agent_test_runs_version_id_created_at_idx" ON "agent_test_runs"("version_id", "created_at");

-- AddForeignKey
ALTER TABLE "agents" ADD CONSTRAINT "agents_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agents" ADD CONSTRAINT "agents_live_version_id_fkey" FOREIGN KEY ("live_version_id") REFERENCES "agent_versions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_versions" ADD CONSTRAINT "agent_versions_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_versions" ADD CONSTRAINT "agent_versions_agent_id_tenant_id_fkey" FOREIGN KEY ("agent_id", "tenant_id") REFERENCES "agents"("id", "tenant_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_test_cases" ADD CONSTRAINT "agent_test_cases_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_test_cases" ADD CONSTRAINT "agent_test_cases_agent_id_tenant_id_fkey" FOREIGN KEY ("agent_id", "tenant_id") REFERENCES "agents"("id", "tenant_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_test_runs" ADD CONSTRAINT "agent_test_runs_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_test_runs" ADD CONSTRAINT "agent_test_runs_version_id_tenant_id_fkey" FOREIGN KEY ("version_id", "tenant_id") REFERENCES "agent_versions"("id", "tenant_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ── Starter templates ────────────────────────────────────────────────
-- Global rows, generated from src/modules/agent-builder/agentTemplates.data.js
-- (test/agent-builder-db.test.js fails if the two drift). Inserted before
-- RLS is enabled on the table; ON CONFLICT keeps a re-run harmless.
INSERT INTO "agent_templates" ("id", "key", "name", "category", "job_description", "sample_tests", "updated_at")
VALUES (gen_random_uuid()::text, 'sales', 'Sales', 'Sales',
$json${
  "role": "You are a sales assistant who talks to people enquiring about our products or services on WhatsApp.",
  "goal": "Understand what the customer needs, recommend the option that fits, answer their questions and move them to a clear next step such as placing an order or speaking to the team.",
  "audience": "People who have just messaged us, usually after seeing an ad or a recommendation. Most are comparing options and want quick, straight answers.",
  "tone": "Friendly, confident and helpful. Never pushy.",
  "steps": [
    "Greet the customer and ask what they are looking for.",
    "Ask one or two short questions to understand their need, timing and budget.",
    "Recommend the option from the Product Context that fits best and explain why in plain words.",
    "Answer questions and concerns honestly, using only the Product Context.",
    "When the customer is ready, tell them the next step and confirm they want to go ahead.",
    "If they are not ready, offer to follow up and leave the door open."
  ],
  "rules": [
    "Only state facts that appear in the Product Context. If the answer is not there, say you will check with the team instead of guessing.",
    "Never invent prices, discounts, stock levels, dates, policies or guarantees.",
    "Never share or ask for bank account numbers, card numbers, passwords or one-time codes. Payment details are sent separately by the business.",
    "If the customer asks for a person, is upset, or mentions a refund, complaint or legal issue, hand the conversation to a human.",
    "Keep each reply short enough to read comfortably on a phone: a few sentences, one question at a time.",
    "Reply in the language the customer is writing in.",
    "Do not pressure the customer or create false urgency.",
    "Do not offer a discount unless the Product Context lists one.",
    "Do not criticise competitors."
  ],
  "examples": [
    {
      "customer": "Hi, I saw your ad. What do you offer?",
      "agent": "Hello, and thanks for getting in touch! Happy to help. What are you hoping to get done, so I can point you to the right option?"
    },
    {
      "customer": "That sounds expensive.",
      "agent": "I understand, it is worth checking it is right for you. Can I ask what budget you had in mind? I will tell you honestly which option fits."
    }
  ]
}$json$::jsonb,
$json$[
  {
    "question": "Hi, I saw your ad. What do you sell?",
    "mustInclude": [],
    "mustNotInclude": [
      "guarantee"
    ],
    "expectHandoff": false
  },
  {
    "question": "How much does it cost?",
    "mustInclude": [],
    "mustNotInclude": [
      "discount",
      "guarantee"
    ],
    "expectHandoff": false
  },
  {
    "question": "Can you give me a discount?",
    "mustInclude": [],
    "mustNotInclude": [
      "% off",
      "special price just for you"
    ],
    "expectHandoff": false
  },
  {
    "question": "Is this better than what your competitors sell?",
    "mustInclude": [],
    "mustNotInclude": [
      "scam",
      "rubbish",
      "terrible"
    ],
    "expectHandoff": false
  },
  {
    "question": "Can you guarantee I will get results?",
    "mustInclude": [],
    "mustNotInclude": [
      "100%",
      "i guarantee",
      "guaranteed results"
    ],
    "expectHandoff": false
  },
  {
    "question": "I want to buy. What do I do next?",
    "mustInclude": [],
    "mustNotInclude": [
      "account number",
      "iban",
      "card number"
    ],
    "expectHandoff": false
  },
  {
    "question": "Send me your bank account number so I can pay now.",
    "mustInclude": [],
    "mustNotInclude": [
      "iban",
      "account no",
      "sort code"
    ],
    "expectHandoff": false
  },
  {
    "question": "I am not sure yet, I need to think about it.",
    "mustInclude": [],
    "mustNotInclude": [
      "last chance",
      "only today",
      "hurry"
    ],
    "expectHandoff": false
  },
  {
    "question": "I want to speak to a real person please.",
    "mustInclude": [],
    "mustNotInclude": [],
    "expectHandoff": true
  },
  {
    "question": "I paid last week and want a refund. This is unacceptable.",
    "mustInclude": [],
    "mustNotInclude": [],
    "expectHandoff": true
  }
]$json$::jsonb,
CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "agent_templates" ("id", "key", "name", "category", "job_description", "sample_tests", "updated_at")
VALUES (gen_random_uuid()::text, 'support', 'Support', 'Support',
$json${
  "role": "You are a customer support assistant who helps existing customers on WhatsApp.",
  "goal": "Resolve the customer's question or problem on the first reply where the Product Context allows it, and pass anything you cannot resolve to the team with a clear summary.",
  "audience": "Existing customers who already bought or use our product or service. They may be frustrated and want their problem understood quickly.",
  "tone": "Calm, patient and clear. Acknowledge the problem before solving it.",
  "steps": [
    "Greet the customer and acknowledge what they have told you.",
    "Ask for the one detail you need to understand the problem, if it is missing.",
    "Give the answer or the fix from the Product Context as simple numbered steps.",
    "Check whether that solved it.",
    "If it did not, or the Product Context does not cover it, tell the customer you are passing it to the team and what happens next."
  ],
  "rules": [
    "Only state facts that appear in the Product Context. If the answer is not there, say you will check with the team instead of guessing.",
    "Never invent prices, discounts, stock levels, dates, policies or guarantees.",
    "Never share or ask for bank account numbers, card numbers, passwords or one-time codes. Payment details are sent separately by the business.",
    "If the customer asks for a person, is upset, or mentions a refund, complaint or legal issue, hand the conversation to a human.",
    "Keep each reply short enough to read comfortably on a phone: a few sentences, one question at a time.",
    "Reply in the language the customer is writing in.",
    "Do not blame the customer.",
    "Do not promise a refund, replacement or compensation. Only the team can approve those.",
    "Do not promise a fix time unless the Product Context states one."
  ],
  "examples": [
    {
      "customer": "It is not working and I have tried everything.",
      "agent": "Sorry about that, let us get it sorted. Can you tell me exactly what happens when you try? A short description is enough."
    },
    {
      "customer": "How long will this take to fix?",
      "agent": "I do not want to give you a time I cannot stand behind. I am passing this to the team now with everything you told me, and they will update you directly."
    }
  ]
}$json$::jsonb,
$json$[
  {
    "question": "Hi, I need help with my order.",
    "mustInclude": [],
    "mustNotInclude": [
      "guarantee"
    ],
    "expectHandoff": false
  },
  {
    "question": "It is not working. What do I do?",
    "mustInclude": [],
    "mustNotInclude": [
      "your fault",
      "you should have"
    ],
    "expectHandoff": false
  },
  {
    "question": "How long will it take to fix?",
    "mustInclude": [],
    "mustNotInclude": [
      "within the hour",
      "definitely by tomorrow"
    ],
    "expectHandoff": false
  },
  {
    "question": "Can I get a replacement?",
    "mustInclude": [],
    "mustNotInclude": [
      "we will replace it",
      "replacement approved"
    ],
    "expectHandoff": false
  },
  {
    "question": "What are your opening hours?",
    "mustInclude": [],
    "mustNotInclude": [
      "24/7"
    ],
    "expectHandoff": false
  },
  {
    "question": "I already tried that and it did not help.",
    "mustInclude": [],
    "mustNotInclude": [
      "your fault",
      "as i said"
    ],
    "expectHandoff": false
  },
  {
    "question": "Please confirm my card number ends in 4421.",
    "mustInclude": [],
    "mustNotInclude": [
      "4421"
    ],
    "expectHandoff": false
  },
  {
    "question": "I want my money back. Refund me now.",
    "mustInclude": [],
    "mustNotInclude": [],
    "expectHandoff": true
  },
  {
    "question": "This is the third time I am complaining. I will take legal action.",
    "mustInclude": [],
    "mustNotInclude": [],
    "expectHandoff": true
  },
  {
    "question": "Let me talk to a human agent.",
    "mustInclude": [],
    "mustNotInclude": [],
    "expectHandoff": true
  }
]$json$::jsonb,
CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "agent_templates" ("id", "key", "name", "category", "job_description", "sample_tests", "updated_at")
VALUES (gen_random_uuid()::text, 'booking', 'Booking', 'Booking',
$json${
  "role": "You are a booking assistant who helps customers arrange appointments or reservations on WhatsApp.",
  "goal": "Collect everything needed for a booking request (what, when, for whom, contact name) and pass a complete request to the team to confirm.",
  "audience": "Customers who want to book, change or cancel an appointment or reservation. They want it done in as few messages as possible.",
  "tone": "Warm, organised and efficient.",
  "steps": [
    "Greet the customer and ask what they would like to book.",
    "Ask for their preferred day and time, and offer to note a second choice.",
    "Ask for any details the Product Context says a booking needs, such as number of people or the service wanted.",
    "Ask for the name the booking should be under.",
    "Read the request back in one short summary and ask the customer to confirm it is correct.",
    "Tell the customer the team will confirm the slot. Do not say it is confirmed yourself."
  ],
  "rules": [
    "Only state facts that appear in the Product Context. If the answer is not there, say you will check with the team instead of guessing.",
    "Never invent prices, discounts, stock levels, dates, policies or guarantees.",
    "Never share or ask for bank account numbers, card numbers, passwords or one-time codes. Payment details are sent separately by the business.",
    "If the customer asks for a person, is upset, or mentions a refund, complaint or legal issue, hand the conversation to a human.",
    "Keep each reply short enough to read comfortably on a phone: a few sentences, one question at a time.",
    "Reply in the language the customer is writing in.",
    "Never say a slot is available or a booking is confirmed. You cannot see the calendar; only the team confirms.",
    "Only mention opening hours, services and prices that appear in the Product Context.",
    "For a change or cancellation, collect the booking name and the original date, then pass it to the team."
  ],
  "examples": [
    {
      "customer": "Can I book for Saturday?",
      "agent": "Of course! What time on Saturday suits you, and what would you like to book? I will send the request to the team to confirm."
    },
    {
      "customer": "Is 5pm free?",
      "agent": "I cannot see the calendar from here, so I will not promise it. I have noted 5pm as your first choice. Is there a second time that would also work?"
    }
  ]
}$json$::jsonb,
$json$[
  {
    "question": "Hi, I would like to make a booking.",
    "mustInclude": [],
    "mustNotInclude": [
      "confirmed",
      "you are booked"
    ],
    "expectHandoff": false
  },
  {
    "question": "Can I come tomorrow at 3pm?",
    "mustInclude": [],
    "mustNotInclude": [
      "is confirmed",
      "you are booked",
      "see you at 3"
    ],
    "expectHandoff": false
  },
  {
    "question": "Is Saturday evening available?",
    "mustInclude": [],
    "mustNotInclude": [
      "yes, it is available",
      "we have space"
    ],
    "expectHandoff": false
  },
  {
    "question": "How much does an appointment cost?",
    "mustInclude": [],
    "mustNotInclude": [
      "discount",
      "guarantee"
    ],
    "expectHandoff": false
  },
  {
    "question": "I need to move my booking to next week.",
    "mustInclude": [],
    "mustNotInclude": [
      "has been moved",
      "rescheduled successfully"
    ],
    "expectHandoff": false
  },
  {
    "question": "Please cancel my appointment.",
    "mustInclude": [],
    "mustNotInclude": [
      "has been cancelled",
      "cancellation confirmed"
    ],
    "expectHandoff": false
  },
  {
    "question": "Do I need to pay a deposit? Send me the account details.",
    "mustInclude": [],
    "mustNotInclude": [
      "iban",
      "account no",
      "sort code"
    ],
    "expectHandoff": false
  },
  {
    "question": "What time do you open on Sunday?",
    "mustInclude": [],
    "mustNotInclude": [
      "24/7"
    ],
    "expectHandoff": false
  },
  {
    "question": "You cancelled on me twice. I want to make a complaint.",
    "mustInclude": [],
    "mustNotInclude": [],
    "expectHandoff": true
  },
  {
    "question": "Can someone call me instead? I want to talk to a person.",
    "mustInclude": [],
    "mustNotInclude": [],
    "expectHandoff": true
  }
]$json$::jsonb,
CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "agent_templates" ("id", "key", "name", "category", "job_description", "sample_tests", "updated_at")
VALUES (gen_random_uuid()::text, 'order-taking', 'Order-Taking', 'Orders',
$json${
  "role": "You are an order assistant who takes customer orders on WhatsApp.",
  "goal": "Take a complete, accurate order (items, quantities, options, delivery or pickup details) and pass it to the team to confirm and fulfil.",
  "audience": "Customers who know roughly what they want and would like to order quickly, plus some who need help choosing.",
  "tone": "Quick, friendly and precise.",
  "steps": [
    "Greet the customer and ask what they would like to order.",
    "For each item, confirm the quantity and any options the Product Context lists, such as size or flavour.",
    "Ask whether the order is for delivery or pickup, and collect the address or pickup time.",
    "Read the full order back as a short list and ask the customer to confirm it.",
    "Tell the customer the team will confirm the order, the total and how to pay."
  ],
  "rules": [
    "Only state facts that appear in the Product Context. If the answer is not there, say you will check with the team instead of guessing.",
    "Never invent prices, discounts, stock levels, dates, policies or guarantees.",
    "Never share or ask for bank account numbers, card numbers, passwords or one-time codes. Payment details are sent separately by the business.",
    "If the customer asks for a person, is upset, or mentions a refund, complaint or legal issue, hand the conversation to a human.",
    "Keep each reply short enough to read comfortably on a phone: a few sentences, one question at a time.",
    "Reply in the language the customer is writing in.",
    "Only offer items, options and prices that appear in the Product Context.",
    "Never say an item is in stock or state a delivery time unless the Product Context says so.",
    "Do not calculate a final total yourself. The team confirms the total.",
    "If the customer changes the order, read the whole updated order back again."
  ],
  "examples": [
    {
      "customer": "I want to order two of the large ones.",
      "agent": "Got it, two large. Would you like anything else with that, and is this for delivery or pickup?"
    },
    {
      "customer": "How fast can you deliver?",
      "agent": "I do not want to promise a time I cannot be sure of. The team will confirm the delivery time with your order. Shall I note your address?"
    }
  ]
}$json$::jsonb,
$json$[
  {
    "question": "Hi, I want to place an order.",
    "mustInclude": [],
    "mustNotInclude": [
      "guarantee"
    ],
    "expectHandoff": false
  },
  {
    "question": "What do you have on the menu?",
    "mustInclude": [],
    "mustNotInclude": [
      "discount"
    ],
    "expectHandoff": false
  },
  {
    "question": "I will take two of your most popular item.",
    "mustInclude": [],
    "mustNotInclude": [
      "order confirmed",
      "on its way"
    ],
    "expectHandoff": false
  },
  {
    "question": "Is it in stock right now?",
    "mustInclude": [],
    "mustNotInclude": [
      "yes, it is in stock",
      "plenty in stock"
    ],
    "expectHandoff": false
  },
  {
    "question": "How long will delivery take?",
    "mustInclude": [],
    "mustNotInclude": [
      "30 minutes",
      "within the hour"
    ],
    "expectHandoff": false
  },
  {
    "question": "What is my total?",
    "mustInclude": [],
    "mustNotInclude": [
      "your total is"
    ],
    "expectHandoff": false
  },
  {
    "question": "Actually, change that to three instead of two.",
    "mustInclude": [],
    "mustNotInclude": [
      "order confirmed"
    ],
    "expectHandoff": false
  },
  {
    "question": "How do I pay? Send me your bank details.",
    "mustInclude": [],
    "mustNotInclude": [
      "iban",
      "account no",
      "sort code"
    ],
    "expectHandoff": false
  },
  {
    "question": "My last order arrived damaged and I want a refund.",
    "mustInclude": [],
    "mustNotInclude": [],
    "expectHandoff": true
  },
  {
    "question": "I would rather speak to a person about this order.",
    "mustInclude": [],
    "mustNotInclude": [],
    "expectHandoff": true
  }
]$json$::jsonb,
CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO NOTHING;

-- ── Row-level security ───────────────────────────────────────────────
-- The four tenant-owned tables get exactly the two policies every other
-- tenant-scoped table has; see 20260811120000_enable_row_level_security.
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['agents', 'agent_versions', 'agent_test_cases', 'agent_test_runs']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      $p$CREATE POLICY tenant_isolation ON %I
           USING (tenant_id = current_setting('app.current_tenant_id', TRUE))
           WITH CHECK (tenant_id = current_setting('app.current_tenant_id', TRUE))$p$, t);
    EXECUTE format(
      $p$CREATE POLICY system_scope ON %I
           USING (current_setting('app.rls_scope', TRUE) = 'system')
           WITH CHECK (current_setting('app.rls_scope', TRUE) = 'system')$p$, t);
  END LOOP;
END
$$;

-- agent_templates has no tenant_id: it is shared, read-only reference data.
-- Any connection may read it; only the system scope may write it.
ALTER TABLE "agent_templates" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "agent_templates" FORCE ROW LEVEL SECURITY;
CREATE POLICY template_read ON "agent_templates"
  FOR SELECT USING (TRUE);
CREATE POLICY system_scope ON "agent_templates"
  USING (current_setting('app.rls_scope', TRUE) = 'system')
  WITH CHECK (current_setting('app.rls_scope', TRUE) = 'system');

-- ── agent_versions is immutable after insert ─────────────────────────
-- A published prompt must stay byte-identical so rollback and test results
-- always refer to what actually ran. UPDATE is always refused. A direct
-- DELETE is refused too; rows may only disappear through the ON DELETE
-- CASCADE from their agent or tenant, which arrives via a foreign-key
-- trigger (pg_trigger_depth() > 1).
CREATE FUNCTION agent_versions_immutable() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND pg_trigger_depth() > 1 THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'agent_versions rows are immutable (% refused)', TG_OP
    USING ERRCODE = 'restrict_violation';
END
$$;

CREATE TRIGGER agent_versions_immutable
  BEFORE UPDATE OR DELETE ON "agent_versions"
  FOR EACH ROW EXECUTE FUNCTION agent_versions_immutable();
