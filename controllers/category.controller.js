const Category = require("../models/Category");
const Transaction = require("../models/Transaction");
const { objectId, requiredText } = require("./validation");

function categoryKey(req) {
  return { _id: objectId(req.params.id, "category ID"), userId: req.userId };
}

exports.createCategory = async (req, res) => {
  const name = requiredText(req.body?.name, "Category name", 100);
  const category = await Category.create({ name, userId: req.userId });
  res.status(201).json({ message: "Category created successfully", category });
};

exports.getCategories = async (req, res) => {
  const categories = await Category.find({ userId: req.userId }).sort({ createdAt: -1, _id: -1 });
  res.json(categories);
};

exports.updateCategory = async (req, res) => {
  const name = requiredText(req.body?.name, "Category name", 100);
  const category = await Category.findOneAndUpdate(
    categoryKey(req),
    { $set: { name } },
    { returnDocument: "after", runValidators: true }
  );
  if (!category) return res.status(404).json({ message: "Category not found" });
  res.json({ message: "Category updated successfully", category });
};

exports.deleteCategory = async (req, res) => {
  const key = categoryKey(req);
  if (await Transaction.exists({ userId: key.userId, categoryId: key._id })) {
    return res.status(400).json({ message: "Move or delete this category’s transactions first" });
  }
  const category = await Category.findOneAndDelete(key);
  if (!category) return res.status(404).json({ message: "Category not found" });
  res.json({ message: "Category deleted successfully" });
};
