const Ambulance = require('../models/Ambulance');
const TripAudit = require('../models/TripAudit');
const CorrectiveAction = require('../models/CorrectiveAction');

/**
 * GET /api/dashboard/summary
 * Returns lightweight aggregated KPIs using MongoDB aggregation so the dashboard
 * never downloads the full ambulance or audit collections.
 * Computes a TRUE weighted average compliance across all matching audits.
 */
const getDashboardSummary = async (req, res) => {
  const match = {};
  if (req.user.role === 'EMT') {
    match.emtUserId = req.user._id;
  }

  const now = new Date();

  const [ambulances, auditAgg, actionAgg] = await Promise.all([
    Ambulance.countDocuments({}),
    TripAudit.aggregate([
      { $match: match },
      {
        $group: {
          _id: null,
          totalAudits: { $sum: 1 },
          totalScore: { $sum: '$complianceScore' },
          needAction: {
            $sum: { $cond: [{ $eq: ['$status', 'NEED_ACTION'] }, 1, 0] },
          },
          submitted: {
            $sum: { $cond: [{ $eq: ['$status', 'SUBMITTED'] }, 1, 0] },
          },
          closed: {
            $sum: { $cond: [{ $eq: ['$status', 'CLOSED'] }, 1, 0] },
          },
        },
      },
    ]),
    req.user.role === 'EMT'
      ? Promise.resolve([])
      : CorrectiveAction.aggregate([
          { $unwind: '$issues' },
          {
            $group: {
              _id: null,
              open: { $sum: { $cond: [{ $eq: ['$issues.status', 'OPEN'] }, 1, 0] } },
              inProgress: { $sum: { $cond: [{ $eq: ['$issues.status', 'IN_PROGRESS'] }, 1, 0] } },
              pendingVerification: {
                $sum: { $cond: [{ $eq: ['$issues.status', 'PENDING_VERIFICATION'] }, 1, 0] },
              },
              closed: { $sum: { $cond: [{ $eq: ['$issues.status', 'CLOSED'] }, 1, 0] } },
              overdue: {
                $sum: {
                  $cond: [
                    {
                      $and: [
                        { $ne: ['$issues.status', 'CLOSED'] },
                        { $ne: ['$issues.dueDate', null] },
                        { $lt: ['$issues.dueDate', now] },
                      ],
                    },
                    1,
                    0,
                  ],
                },
              },
            },
          },
        ]),
  ]);

  const row = auditAgg[0] || {
    totalAudits: 0,
    totalScore: 0,
    needAction: 0,
    submitted: 0,
    closed: 0,
  };

  const actions = actionAgg[0] || {
    open: 0,
    inProgress: 0,
    pendingVerification: 0,
    closed: 0,
    overdue: 0,
  };

  const avgScore =
    row.totalAudits > 0 ? Math.round(row.totalScore / row.totalAudits) : 0;

  res.json({
    success: true,
    summary: {
      ambulances,
      audits: row.totalAudits,
      needAction: row.needAction,
      submitted: row.submitted,
      closed: row.closed,
      avgScore,
      correctiveActions: {
        open: actions.open,
        inProgress: actions.inProgress,
        pendingVerification: actions.pendingVerification,
        closed: actions.closed,
        overdue: actions.overdue,
      },
    },
  });
};

module.exports = { getDashboardSummary };
