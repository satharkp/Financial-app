// Bound memory and reject bursts before account lookups or password hashing.
// The separate per-account cooldown lives in MongoDB and spans instances.
module.exports = function recoveryLimit() {
  const windowMs = 15 * 60 * 1000;
  const requests = new Map();
  return (req, res, next) => {
    res.set("Cache-Control", "no-store");
    const now = Date.now();
    // Insertion order is also expiration order for fixed windows.
    for (const [ip, entry] of requests) {
      if (entry.until > now) break;
      requests.delete(ip);
    }

    const entry = requests.get(req.ip) || { count: 0, until: now + windowMs };
    if (entry.count >= 20 || (!entry.count && requests.size >= 10000)) {
      res.set("Retry-After", String(Math.ceil((entry.until - now) / 1000)));
      return res.status(429).json({ message: "Too many requests. Please try again later." });
    }
    entry.count++;
    requests.set(req.ip, entry);
    next();
  };
};
