const { randomBytes, createHash } = require("node:crypto");
const bcrypt = require("bcrypt");
const User = require("../models/User");
const { accountEmail, validatePassword } = require("./validation");

const lifetime = 15 * 60 * 1000;
const cooldown = 60 * 1000;
const clearToken = { resetTokenHash: 1, resetExpiresAt: 1 };
const digest = token => createHash("sha256").update(token).digest("hex");

function recoveryConfig() {
  const key = process.env.RESEND_API_KEY?.trim();
  const from = process.env.EMAIL_FROM?.trim();
  if (!key || !from || !process.env.FRONTEND_URL) return null;
  try {
    const url = new URL(process.env.FRONTEND_URL);
    const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (url.protocol !== "https:" && !(loopback && url.protocol === "http:")) return null;
    if (url.username || url.password || url.pathname !== "/" || url.search || url.hash) return null;
    return { key, from, origin: url.origin };
  } catch {
    return null;
  }
}

async function sendMail(config, email, subject, text) {
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(10000),
    headers: {
      Authorization: `Bearer ${config.key}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ from: config.from, to: [email], subject, text })
  });
  await response.body?.cancel();
  if (!response.ok) throw new Error("Delivery failed");
}

async function requestLink(config, email) {
  const token = randomBytes(32).toString("hex");
  const resetTokenHash = digest(token);
  const now = Date.now();
  // A new link atomically replaces any previous one. The cooldown applies
  // even if requests arrive simultaneously on different application hosts.
  const user = await User.findOneAndUpdate(
    { email, $or: [{ resetRequestedAt: null }, { resetRequestedAt: { $lte: new Date(now - cooldown) } }] },
    { $set: { resetTokenHash, resetExpiresAt: new Date(now + lifetime), resetRequestedAt: new Date(now) } },
    { projection: { email: 1 } }
  );
  if (!user) return;

  const link = `${config.origin}/reset-password#token=${token}`;
  try {
    await sendMail(config, user.email, "Reset your FinTrack password", [
      "Use this link to choose a new FinTrack password. It expires in 15 minutes and works once.",
      link,
      "If you did not request this, ignore this email. Your password has not changed."
    ].join("\n\n"));
  } catch {
    // Don't invalidate a newer link if an earlier delivery failed late.
    await User.updateOne({ _id: user._id, resetTokenHash }, { $unset: clearToken });
    throw new Error("Recovery email failed");
  }
}

exports.forgotPassword = (req, res) => {
  const config = recoveryConfig();
  if (!config) return res.status(503).json({ message: "Password recovery is currently unavailable." });
  const email = accountEmail(req.body?.email);
  // Never wait on an account lookup or email provider before responding.
  res.json({ message: "If an account exists, a password reset link will arrive by email." });
  setImmediate(() => {
    requestLink(config, email).catch(() => console.error("Password recovery request failed"));
  });
};

exports.resetPassword = async (req, res) => {
  const { token, password } = req.body ?? {};
  const invalid = () => res.status(400).json({
    code: "INVALID_RESET_TOKEN",
    message: "This reset link is invalid or has expired. Request a new link."
  });
  if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token)) return invalid();

  const resetTokenHash = digest(token);
  const validLink = () => ({ resetTokenHash, resetExpiresAt: { $gt: new Date() } });
  // Avoid expensive password hashing for nonexistent links. Recheck expiry
  // and consume the token in the same write that changes the password.
  if (!await User.exists(validLink())) return invalid();
  validatePassword(password);
  const hashedPassword = await bcrypt.hash(password, 10);
  const user = await User.findOneAndUpdate(validLink(), {
    $set: { password: hashedPassword },
    $unset: { ...clearToken, resetRequestedAt: 1 },
    $inc: { sessionVersion: 1 }
  }, { projection: { email: 1 } });
  if (!user) return invalid();

  res.json({ message: "Password changed. Sign in with your new password." });
  const config = recoveryConfig();
  if (config) {
    sendMail(config, user.email, "Your FinTrack password was changed",
      "Your password was changed and all previous sessions were signed out. " +
      "If you did not make this change, secure your email account and request a new reset link from FinTrack."
    ).catch(() => console.error("Password change notification failed"));
  }
};
