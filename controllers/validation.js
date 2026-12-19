const { Types } = require("mongoose");

class InputError extends Error {}

function objectId(value, field) {
  if (typeof value !== "string" || !Types.ObjectId.isValid(value)) {
    throw new InputError(`Invalid ${field}`);
  }
  return new Types.ObjectId(value);
}

function requiredText(value, field, maximum) {
  if (typeof value !== "string" || !value.trim()) {
    throw new InputError(`${field} is required`);
  }
  if (value.trim().length > maximum) {
    throw new InputError(`${field} must be at most ${maximum} characters`);
  }
  return value.trim();
}

function parseDate(value, field) {
  // Check the actual calendar day, since JS normalizes dates like February 30.
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}(T.+(?:Z|[+-]\d{2}:\d{2}))?$/.test(value)) {
    const day = value.slice(0, 10);
    const date = new Date(value);
    if (Number.isFinite(date.getTime()) && new Date(day).toISOString().startsWith(day)) {
      return date;
    }
  }
  throw new InputError(`Invalid ${field}. Use YYYY-MM-DD.`);
}

function dateRange({ from, to }) {
  const range = {};
  if (from) range.$gte = parseDate(from, "from date");
  if (to) {
    range.$lte = parseDate(to, "to date");
    range.$lte.setUTCHours(23, 59, 59, 999);
  }
  if (range.$gte > range.$lte) throw new InputError("From date must be on or before to date");
  return range;
}

function accountEmail(value) {
  const email = requiredText(value, "Email", 254).toLowerCase();
  if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email)) {
    throw new InputError("Enter a valid email address");
  }
  return email;
}

function validatePassword(password) {
  if (typeof password !== "string" || password.length < 6 || !password.trim()) {
    throw new InputError("Password must be at least 6 characters");
  }
  if (Buffer.byteLength(password) > 72) throw new InputError("Password exceeds 72 bytes");
}

module.exports = { InputError, objectId, requiredText, parseDate, dateRange, accountEmail, validatePassword };
