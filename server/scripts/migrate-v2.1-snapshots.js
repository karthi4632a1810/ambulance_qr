/**
 * Safe, non-destructive backfill migration for v2.1 schema enhancements:
 *  - Backfills TripAudit.ambulanceId, submittedBy, templateName, and response snapshots
 *  - Backfills CorrectiveAction.ambulanceId & ambulanceNumberPlate
 *  - Leaves existing QR token hashes untouched (never rotates stickers)
 *
 * Defaults to DRY RUN. Pass --apply to write changes.
 *
 * Usage:
 *   node scripts/migrate-v2.1-snapshots.js
 *   node scripts/migrate-v2.1-snapshots.js --apply
 */

const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '..', '.env') });
const mongoose = require('mongoose');

const Ambulance = require('../src/models/Ambulance');
const ChecklistTemplate = require('../src/models/ChecklistTemplate');
const TripAudit = require('../src/models/TripAudit');
const CorrectiveAction = require('../src/models/CorrectiveAction');

const APPLY = process.argv.includes('--apply');

async function run() {
  if (!process.env.MONGO_URI) {
    console.error('MONGO_URI is required');
    process.exit(1);
  }
  await mongoose.connect(process.env.MONGO_URI);
  console.log(`Connected. Mode: ${APPLY ? 'APPLY' : 'DRY-RUN (no writes)'}`);

  try {
    const ambulances = await Ambulance.find().select('_id numberPlate').lean();
    const ambByPlate = new Map(ambulances.map((a) => [a.numberPlate, a._id]));

    const templates = await ChecklistTemplate.find().select('_id name questions').lean();
    const tplById = new Map(templates.map((t) => [String(t._id), t]));

    const audits = await TripAudit.find({
      $or: [
        { ambulanceId: null },
        { submittedBy: null },
        { templateName: null },
      ],
    }).lean();

    let auditUpdates = 0;
    for (const a of audits) {
      const tpl = tplById.get(String(a.templateId));
      const qMap = new Map((tpl?.questions || []).map((q) => [q.key, q]));
      const patch = {};
      if (!a.ambulanceId && ambByPlate.has(a.ambulanceNumberPlate)) {
        patch.ambulanceId = ambByPlate.get(a.ambulanceNumberPlate);
      }
      if (!a.submittedBy && a.emtUserId) {
        patch.submittedBy = a.emtUserId;
      }
      if (!a.templateName && tpl?.name) {
        patch.templateName = tpl.name;
      }
      const patchedResponses = (a.responses || []).map((r) => {
        const q = qMap.get(r.key);
        return {
          ...r,
          questionLabel: r.questionLabel || q?.label || r.key,
          questionType: r.questionType || q?.type || null,
          category: r.category || q?.category || 'General',
          evidenceUrls:
            Array.isArray(r.evidenceUrls) && r.evidenceUrls.length > 0
              ? r.evidenceUrls
              : r.evidenceUrl
                ? [r.evidenceUrl]
                : [],
        };
      });

      if (Object.keys(patch).length > 0 || patchedResponses.length > 0) {
        auditUpdates += 1;
        if (APPLY) {
          // Use raw collection updateOne intentionally for one-time historical snapshot backfill
          await TripAudit.collection.updateOne(
            { _id: a._id },
            { $set: { ...patch, responses: patchedResponses } }
          );
        }
      }
    }

    const actions = await CorrectiveAction.find({
      $or: [{ ambulanceId: null }, { ambulanceNumberPlate: null }],
    }).lean();

    let actionUpdates = 0;
    for (const ca of actions) {
      const audit = await TripAudit.findById(ca.tripAuditId)
        .select('ambulanceId ambulanceNumberPlate')
        .lean();
      if (!audit) continue;
      actionUpdates += 1;
      if (APPLY) {
        await CorrectiveAction.updateOne(
          { _id: ca._id },
          {
            $set: {
              ambulanceId: audit.ambulanceId || ambByPlate.get(audit.ambulanceNumberPlate) || null,
              ambulanceNumberPlate: audit.ambulanceNumberPlate || null,
            },
          }
        );
      }
    }

    console.log(`TripAudit docs ${APPLY ? 'updated' : 'to update'}: ${auditUpdates}`);
    console.log(`CorrectiveAction docs ${APPLY ? 'updated' : 'to update'}: ${actionUpdates}`);
  } finally {
    await mongoose.disconnect();
  }
}

run().catch((err) => {
  console.error('Migration failed:', err.message);
  process.exit(1);
});
