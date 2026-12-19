const User = require("../models/User");
const Category = require("../models/Category");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const { InputError, requiredText, accountEmail, validatePassword } = require("./validation");

function credentials(body) {
  const email = requiredText(body?.email, "Email", 254).toLowerCase();
  const password = body?.password;
  if (typeof password !== "string" || !password) throw new InputError("Password is required");
  return { email, password };
}

exports.register = async (req, res) => {
  const email = accountEmail(req.body?.email);
  const name = requiredText(req.body?.name, "Name", 100);
  const password = req.body?.password;
  validatePassword(password);
  if (await User.exists({ email })) throw new InputError("Email already registered");

  const user = await User.create({ name, email, password: await bcrypt.hash(password, 10) });
  const defaults = ["Food", "Travel", "Utilities", "Other"];
  try {
    await Category.insertMany(defaults.map(name => ({ name, userId: user._id })));
  } catch {
    // The account already exists. Retrying registration would now fail.
    return res.status(201).json({ message: "Account created. Add any missing categories after signing in." });
  }
  res.status(201).json({ message: "User registered successfully" });
};

exports.login = async (req, res) => {
  const { email, password } = credentials(req.body);
  const user = await User.findOne({ email });
  if (!user || !await bcrypt.compare(password, user.password)) {
    return res.status(400).json({ message: "Invalid credentials" });
  }
  const token = jwt.sign(
    { userId: user._id, sessionVersion: user.sessionVersion ?? 0 },
    process.env.JWT_SECRET,
    { expiresIn: "7d" }
  );
  res.json({
    message: "Login successful",
    token,
    user: { id: user._id, name: user.name, email: user.email }
  });
};
