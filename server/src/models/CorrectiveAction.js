const mongoose = require('mongoose');

const ISSUE_STATUSES = ['OPEN', 'IN_PROGRESS', 'PENDING_VERIFICATION', 'CLOSED'];
const ISSUE_PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];

const issueHistorySchema = new mongoose.Schema(
  {
    status: { type: String, enum: ISSUE_STATUSES, required: true },
    action: { type: String, required: true, trim: true },
    note: { type: String, default: '', trim: true, maxlength: 1000 },
    actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    actorName: { type: String, default: '' },
    at: { type: Date, default: Date.now },
  },
  { _id: false }
);

const issueSchema = new mongoose.Schema(
  {
    key: { type: String, required: true },
    issueText: { type: String, required: true, trim: true },
    priority: { type: String, enum: ISSUE_PRIORITIES, default: 'MEDIUM' },
    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    dueDate: { type: Date, default: null },
    actionText: { type: String, default: '', trim: true },
    evidenceUrl: { type: String, default: null },
    evidenceId: { type: mongoose.Schema.Types.ObjectId, ref: 'Evidence', default: null },
    status: { type: String, enum: ISSUE_STATUSES, default: 'OPEN' },
    verifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    verifiedAt: { type: Date, default: null },
    closedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    closedAt: { type: Date, default: null },
    history: { type: [issueHistorySchema], default: [] },
  },
  { _id: false }
);

const correctiveActionSchema = new mongoose.Schema(
  {
    tripAuditId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'TripAudit',
      required: true,
      unique: true,
    },
    ambulanceId: { type: mongoose.Schema.Types.ObjectId, ref: 'Ambulance', default: null },
    ambulanceNumberPlate: { type: String, uppercase: true, trim: true, default: null },
    issues: [issueSchema],
    closedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    closedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

correctiveActionSchema.index({ 'issues.status': 1 });
correctiveActionSchema.index({ 'issues.assignedTo': 1, 'issues.status': 1 });
correctiveActionSchema.index({ 'issues.dueDate': 1, 'issues.status': 1 });

module.exports = mongoose.model('CorrectiveAction', correctiveActionSchema);
module.exports.ISSUE_STATUSES = ISSUE_STATUSES;
module.exports.ISSUE_PRIORITIES = ISSUE_PRIORITIES;
