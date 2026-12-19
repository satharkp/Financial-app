const { dateRange, objectId } = require("./validation");

// Some older entries have a null date. Show and filter them on their creation
// date consistently across the ledger and analytics, without rewriting records.
function transactionStages(req, filters = {}) {
  const range = dateRange(req.query);
  const userId = objectId(req.userId, "user ID");
  const stages = [
    { $match: { ...filters, userId } },
    { $addFields: { date: { $ifNull: ["$date", "$createdAt"] } } }
  ];
  if (range.$gte || range.$lte) stages.push({ $match: { date: range } });
  return stages;
}

// Keep transactions with deleted or inaccessible categories in the totals.
function categoryStages(userId) {
  return [
    {
      $lookup: {
        from: "categories",
        let: { category: "$categoryId" },
        pipeline: [
          { $match: { userId: objectId(userId, "user ID"), $expr: { $eq: ["$_id", "$$category"] } } },
          { $project: { name: 1 } }
        ],
        as: "categoryId"
      }
    },
    { $addFields: { categoryId: { $ifNull: [{ $arrayElemAt: ["$categoryId", 0] }, null] } } }
  ];
}

module.exports = { transactionStages, categoryStages };
