// src/webhooks/mastery.webhook.js
//
// POST /webhooks/mastery — learning events from the DSP AI Agent Mastery
// dashboard (digitalservicesprogram.com). Authenticated by a shared secret,
// scoped to the single tenant named in MASTERY_TENANT_ID.
//
// Body (JSON): { event, email, data? }
//   event: enrolled | module_complete | badge_earned | capstone_submitted | capstone_approved | inactive
//   data : { module, badge, days, full_name, phone, fee, currency } as relevant
//
// "enrolled" from the course's own PKR page creates/updates the CRM record so
// a student who never messaged WhatsApp still shows up in Leads and Reports
// (as CLOSED_WON at an accepted list price — any other amount is held at
// PROPOSED for manual verification). Every other event becomes a
// SYSTEM activity that the automation engine's `mastery_event` trigger reads.

const { Router } = require('express');
const { z } = require('zod');
const prisma = require('../config/database');
const env = require('../config/env');
const logger = require('../utils/logger');
const masteryService = require('../services/mastery.service');
const whatsappService = require('../services/whatsapp.service');
const { ENROLMENT_FEE_PKR, enrolmentFeeOn, isAcceptedEnrolmentFee } = require('../config/constants');
const { selectMasteryLead } = require('../services/masterySale.select');
const { runWithSystemScope } = require('../middleware/requestContext.middleware');

const router = Router();

const Body = z.object({
  event: z.enum(['enrolled', 'module_complete', 'badge_earned', 'capstone_submitted', 'capstone_approved', 'inactive']),
  email: z.string().email(),
  data: z.record(z.any()).optional().default({}),
});

router.post('/', async (req, res) => {
  if (!env.MASTERY_EVENTS_SECRET || !env.MASTERY_TENANT_ID) return res.status(503).json({ error: 'mastery integration not configured' });
  if (req.get('x-mastery-secret') !== env.MASTERY_EVENTS_SECRET) return res.status(401).json({ error: 'unauthorized' });

  let body;
  try { body = Body.parse(JSON.parse(Buffer.isBuffer(req.body) ? req.body.toString('utf8') : req.body)); }
  catch (err) { return res.status(400).json({ error: 'bad request', detail: err.message }); }

  const tenantId = env.MASTERY_TENANT_ID;
  const email = body.email.trim().toLowerCase();

  try {
    await runWithSystemScope(async () => {
      if (body.event === 'enrolled') {
        // Upsert contact + a MASTERY lead. Won means paid at exactly the list
        // price, same rule as the two in-app paths (leads.service /
        // conversations.service): a USD checkout is recorded as the PKR list price at
        // the point of sale (USD is never stored), a missing fee from the
        // course's own checkout means list price, and any other amount lands
        // at PROPOSED for a human to verify instead of booking a Won.
        let fee = parseFloat(body.data.fee);
        let currency = body.data.currency || 'PKR';
        if (currency === 'USD') { fee = ENROLMENT_FEE_PKR; currency = 'PKR'; }
        if (!Number.isFinite(fee) || fee <= 0) fee = ENROLMENT_FEE_PKR;
        const reported = body.data.enrolled_at ? new Date(body.data.enrolled_at) : null;
        if (fee === ENROLMENT_FEE_PKR && reported && !Number.isNaN(reported.getTime())) fee = enrolmentFeeOn(reported);
        const wonValid = currency === 'PKR' && isAcceptedEnrolmentFee(fee);
        let contact = await prisma.contact.findFirst({ where: { tenantId, email: { equals: email, mode: 'insensitive' } } });
        // Canonical phone form across the system is digits-only (see the note in
        // leads.service). This used to keep the '+' that the enrol form sends, so an
        // existing WhatsApp contact could never be matched and every approval opened a
        // duplicate instead of closing the real lead. One definition, shared.
        const phone = body.data.phone ? whatsappService.normalizePhone(String(body.data.phone)) : null;
        if (!contact && phone) {
          contact = await prisma.contact.findFirst({ where: { tenantId, phone } });
          // Numbers entered in local form (0345…) lose only the country code, and older
          // rows may still carry a '+'. Fall back to the last 10 digits before giving up —
          // tenant-scoped, so this cannot reach across accounts.
          if (!contact && phone.length >= 10) {
            contact = await prisma.contact.findFirst({ where: { tenantId, phone: { endsWith: phone.slice(-10) } } });
          }
        }
        // The name typed on the enrolment form. Kept beside contact.name (the
        // WhatsApp profile name, which conversations use) so the Students page
        // can show who enrolled: the person, not a shop's WhatsApp name.
        const enrolmentName = typeof body.data.full_name === 'string' ? body.data.full_name.trim() : '';
        if (!contact) {
          contact = await prisma.contact.create({ data: { tenantId, email, name: enrolmentName || null,
            phone: phone || `email:${email}`, ...(enrolmentName && { customFields: { enrolmentName } }) } });
        } else {
          const patch = {
            ...(!contact.email && { email }),
            ...(enrolmentName && { customFields: { ...(contact.customFields || {}), enrolmentName } }),
          };
          if (Object.keys(patch).length) contact = await prisma.contact.update({ where: { id: contact.id }, data: patch });
        }
        // Reuse the person's existing lead instead of opening a second pipeline row,
        // so re-running a sync converges instead of accumulating. The exception is a
        // student whose only paid lead is an earlier, different purchase (the
        // bootcamp): this is a second sale and gets its own lead, date and fee.
        // Revenue still counts the person once, at the Mastery price: bootcamp students
        // usually pay the balance, with their 10,000 credited (enrollment.definition.js).
        // Selection rules: services/masterySale.select.js.
        const contactLeads = await prisma.lead.findMany({ where: { tenantId, contactId: contact.id }, orderBy: { createdAt: 'desc' } });
        const { existing, priorSale } = selectMasteryLead(contactLeads);
        // A re-sync of an enrolment that already happened passes its real date.
        // Backdating earns its keep twice: time-in-stage analytics stay honest, and the
        // stage_entered automations (Enrollment Welcome) only scan a recent window — so a
        // backfill can't send "welcome, you're enrolled" to a student from three weeks ago.
        const closedAt = reported && !Number.isNaN(reported.getTime()) ? reported : new Date();
        const landing = wonValid
          ? { stage: 'CLOSED_WON', product: 'MASTERY', closedAt,
              enrollmentFee: fee, dealValue: fee, currency, businessUnit: 'DSP' }
          : { stage: 'PROPOSED', product: 'MASTERY', businessUnit: 'DSP' };
        const lead = existing
          ? await prisma.lead.update({ where: { id: existing.id }, data: existing.stage === 'CLOSED_WON' ? { product: 'MASTERY' } : landing })
          : await prisma.lead.create({ data: { tenantId, contactId: contact.id, ...landing, qualificationData: { source: body.data.source || 'mastery_site' } } });
        if (priorSale?.product === 'MASTERY') {
          // An earlier sync relabelled this bootcamp sale as Mastery. The Mastery
          // sale now has its own lead, so the old one goes back to what it was.
          await prisma.lead.update({ where: { id: priorSale.id }, data: { product: 'BOOTCAMP' } });
        }
        // Repairing an old enrolment of a returning student must stay silent: the
        // admin screen promises a re-sync does not contact them, and a brand-new
        // lead has no record that the welcome already went out.
        const silentRepair = !!priorSale && !!reported;
        if ((!existing || existing.stage !== 'CLOSED_WON') && existing?.stage !== landing.stage) {
          await prisma.leadStageHistory.create({ data: { tenantId, leadId: lead.id, fromStage: existing?.stage || null, toStage: landing.stage, changedBy: null, createdAt: closedAt } }).catch(() => {});
        }
        await prisma.activity.create({ data: { tenantId, leadId: lead.id, type: 'STAGE_CHANGE',
          content: wonValid
            ? `🎓 Enrolled in AI Agent Mastery via ${body.data.source || 'course site'} — ${currency} ${fee}`
            : `⚠️ Mastery enrolment reported at ${currency} ${fee} — not the PKR ${ENROLMENT_FEE_PKR} list price, lead held at PROPOSED for manual verification`,
          metadata: { masteryEvent: 'enrolled', source: body.data.source || 'mastery_site',
            ...(wonValid ? {} : { flag: 'enrolment_fee_mismatch', reportedFee: body.data.fee ?? null, reportedCurrency: body.data.currency ?? null }) } } });

        if (wonValid) {
          // The automation engine's `mastery_event` trigger (Mastery: Welcome to
          // the dashboard) reads SYSTEM activities only — the STAGE_CHANGE row
          // above is for analytics and never matched, which is why that rule sat
          // at "Nothing sent yet". Record the event the way every other Mastery
          // event is recorded (services/mastery.service.js recordEvent).
          if (!silentRepair) await prisma.activity.create({ data: { tenantId, leadId: lead.id, type: 'SYSTEM',
            content: '🎓 Enrolled in AI Agent Mastery',
            metadata: { masteryEvent: 'enrolled', source: body.data.source || 'mastery_site', enrolledAt: closedAt.toISOString() } } });

          // The WhatsApp thread that carried the payment is parked in
          // PENDING_VERIFICATION with AI off. Enrolment approved = verified:
          // close it out so the student's next message opens a fresh thread in
          // enrolled-student (support) mode instead of sitting in the human
          // queue as "payment proof to verify".
          await prisma.conversation.updateMany({
            // A returning student's payment thread hangs on their earlier lead.
            where: { tenantId, leadId: priorSale ? priorSale.id : lead.id, status: { in: ['PENDING_VERIFICATION', 'HUMAN_TAKEOVER', 'ACTIVE', 'AI_HANDLING'] } },
            // On a live approval it moves to the new sale, so the welcome can reach them.
            data: { status: 'CLOSED', aiEnabled: false, handoffReason: 'Enrolment approved in the Mastery admin',
              ...(priorSale && !silentRepair && { leadId: lead.id }) },
          }).catch((err) => logger.warn({ err, leadId: lead.id }, 'Mastery: could not close the payment thread'));
        }
        return;
      }
      const leadId = await masteryService.recordEvent({ tenantId, email, event: body.event, data: body.data });
      if (!leadId) logger.info({ email, event: body.event }, 'Mastery event for unknown contact (no lead) — ignored');
    });
    return res.json({ ok: true });
  } catch (err) {
    logger.error({ err, event: body.event }, 'Mastery webhook failed');
    return res.status(500).json({ error: 'internal' });
  }
});

module.exports = router;
