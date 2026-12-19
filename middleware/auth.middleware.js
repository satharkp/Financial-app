const jwt = require("jsonwebtoken");
const { Types } = require("mongoose");
const User = require("../models/User");

module.exports = async function authMiddleware(req, res, next) {
  const token = /^Bearer (\S+)$/.exec(req.headers.authorization || "")?.[1];
  const unauthorized = () => res.status(401).json({ message: "Invalid or expired token" });
  if (!token) return unauthorized();

  let claims;
  try {
    claims = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ["HS256"] });
  } catch {
    return unauthorized();
  }
  if (typeof claims.userId !== "string" || !Types.ObjectId.isValid(claims.userId)) {
    return unauthorized();
  }

  // Legacy JWTs and pre-upgrade accounts both start at version zero. A reset
  // increments the stored version, revoking all earlier sessions at once.
  const user = await User.findById(claims.userId, "sessionVersion");
  if (!user || (user.sessionVersion ?? 0) !== (claims.sessionVersion ?? 0)) {
    return unauthorized();
  }

  req.userId = claims.userId;
  next();
};
