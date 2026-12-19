const Transaction = require("../models/Transaction");
const Category = require("../models/Category");
const { InputError, objectId, parseDate } = require("./validation");
const { transactionStages, categoryStages } = require("./transactionQueries");

function transactionType(type) {
  if (!["income", "expense"].includes(type)) throw new InputError("Invalid transaction type");
  return type;
}

function money(value) {
  const amount = typeof value === "string" && /^\d+(\.\d+)?$/.test(value.trim())
    ? Number(value)
    : value;
  if (!Number.isFinite(amount) || amount <= 0 || Number(amount.toFixed(2)) !== amount ||
      !Number.isSafeInteger(Math.round(amount * 100))) {
    throw new InputError("Enter a positive amount with at most two decimal places");
  }
  return amount;
}

async function transactionFields(req, creating) {
  const { type, amount, date, categoryId, note } = req.body ?? {};
  const fields = {};
  if (creating || type !== undefined) fields.type = transactionType(type);
  if (creating || amount !== undefined) fields.amount = money(amount);
  if (date != null && date !== "") fields.date = parseDate(date, "date");
  else if (creating) fields.date = new Date();

  if (note !== undefined) {
    if (typeof note !== "string" || note.length > 2000) {
      throw new InputError("Note must be text of at most 2000 characters");
    }
    fields.note = note.trim();
  }
  if (creating || categoryId !== undefined) {
    fields.categoryId = objectId(categoryId, "category ID");
    if (!await Category.exists({ _id: fields.categoryId, userId: req.userId })) {
      throw new InputError("Choose an existing category");
    }
  }
  if (!Object.keys(fields).length) throw new InputError("No transaction fields supplied");
  return fields;
}

function transactionKey(req) {
  return { _id: objectId(req.params.id, "transaction ID"), userId: req.userId };
}

exports.createTransaction = async (req, res) => {
  const fields = await transactionFields(req, true);
  const transaction = await Transaction.create({ ...fields, userId: req.userId });
  res.status(201).json({ message: "Transaction created successfully", transaction });
};

exports.updateTransaction = async (req, res) => {
  const transaction = await Transaction.findOneAndUpdate(
    transactionKey(req),
    { $set: await transactionFields(req, false) },
    { returnDocument: "after", runValidators: true }
  );
  if (!transaction) return res.status(404).json({ message: "Transaction not found" });
  res.json({ message: "Transaction updated successfully", transaction });
};

exports.deleteTransaction = async (req, res) => {
  const transaction = await Transaction.findOneAndDelete(transactionKey(req));
  if (!transaction) return res.status(404).json({ message: "Transaction not found" });
  res.json({ message: "Transaction deleted successfully" });
};

function positiveInteger(value, name) {
  if (typeof value !== "string" || !/^\d+$/.test(value) ||
      !Number.isSafeInteger(Number(value)) || Number(value) < 1) {
    throw new InputError(`Invalid ${name}`);
  }
  return Number(value);
}

exports.getTransactions = async (req, res) => {
  const { categoryId, type, q = "" } = req.query;
  const page = positiveInteger(req.query.page ?? "1", "page");
  const limit = Math.min(positiveInteger(req.query.limit ?? "10", "limit"), 100);
  const skip = (page - 1) * limit;
  if (!Number.isSafeInteger(skip)) throw new InputError("Invalid page");
  const sortBy = req.query.sortBy === "amount" ? "amount" : "date";
  const order = req.query.order === "asc" ? 1 : -1;

  const filters = {};
  if (type) filters.type = transactionType(type);
  if (categoryId) filters.categoryId = objectId(categoryId, "category ID");
  if (typeof q !== "string" || q.length > 200 || q.includes("\0")) {
    throw new InputError("Search must be text of at most 200 characters");
  }
  if (q.trim()) {
    const literal = new RegExp(q.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    const ids = await Category.distinct("_id", { userId: req.userId, name: literal });
    filters.$or = [{ note: literal }, { categoryId: { $in: ids } }];
  }

  // Use one snapshot for the count and visible rows. Only join the requested page.
  const [result] = await Transaction.aggregate([
    ...transactionStages(req, filters),
    {
      $facet: {
        count: [{ $count: "total" }],
        expenses: [
          { $sort: { [sortBy]: order, _id: order } },
          { $skip: skip },
          { $limit: limit },
          ...categoryStages(req.userId)
        ]
      }
    }
  ]);
  const total = result.count[0]?.total ?? 0;
  res.json({
    page,
    limit,
    total,
    totalPages: Math.ceil(total / limit),
    sortBy,
    order: order === 1 ? "asc" : "desc",
    expenses: result.expenses
  });
};
