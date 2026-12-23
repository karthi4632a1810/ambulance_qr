const Ambulance = require('../models/Ambulance');
const TripAudit = require('../models/TripAudit');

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

  const [ambulances, auditAgg] = await Promise.all([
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
  ]);

  const row = auditAgg[0] || {
    totalAudits: 0,
    totalScore: 0,
    needAction: 0,
    submitted: 0,
    closed: 0,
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
    },
  });
};

module.exports = { getDashboardSummary };
