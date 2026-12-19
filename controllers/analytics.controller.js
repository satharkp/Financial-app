const Transaction = require("../models/Transaction");
const { InputError } = require("./validation");
const { transactionStages, categoryStages } = require("./transactionQueries");

// Sum in paise so fractional rupees do not introduce rounding artifacts.
const totalPaise = { $sum: { $round: [{ $multiply: ["$amount", 100] }, 0] } };
const totalAmount = { $divide: ["$paise", 100] };

exports.categoryWiseTransactions = async (req, res) => {
  const result = await Transaction.aggregate([
    ...transactionStages(req, { type: "expense" }),
    { $group: { _id: "$categoryId", paise: totalPaise } },
    { $project: { categoryId: "$_id", paise: 1 } },
    ...categoryStages(req.userId),
    {
      $group: {
        _id: { $ifNull: ["$categoryId.name", "Uncategorized"] },
        paise: { $sum: "$paise" }
      }
    },
    { $project: { _id: 0, category: "$_id", totalAmount } },
    { $sort: { totalAmount: -1, category: 1 } }
  ]);
  res.json(result);
};

exports.monthlyTransactions = async (req, res) => {
  const result = await Transaction.aggregate([
    ...transactionStages(req),
    {
      $group: {
        _id: { year: { $year: "$date" }, month: { $month: "$date" }, type: "$type" },
        paise: totalPaise
      }
    },
    { $project: { totalAmount } },
    { $sort: { "_id.year": -1, "_id.month": -1, "_id.type": 1 } }
  ]);
  res.json(result);
};

exports.dateRangeTransactions = async (req, res) => {
  if (!req.query.from || !req.query.to) throw new InputError("From and to dates are required");
  const [result] = await Transaction.aggregate([
    ...transactionStages(req, { type: "expense" }),
    { $group: { _id: null, paise: totalPaise, count: { $sum: 1 } } },
    { $project: { _id: 0, count: 1, totalAmount } }
  ]);
  res.json(result ?? { totalAmount: 0, count: 0 });
};

exports.netBalance = async (req, res) => {
  const result = await Transaction.aggregate([
    ...transactionStages(req),
    { $group: { _id: "$type", paise: totalPaise } }
  ]);
  const income = result.find(row => row._id === "income")?.paise ?? 0;
  const expense = result.find(row => row._id === "expense")?.paise ?? 0;
  res.json({
    income: income / 100,
    expense: expense / 100,
    netBalance: (income - expense) / 100
  });
};
