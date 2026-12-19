const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
const { InputError } = require("./controllers/validation");

if (require.main === module) require("dotenv").config({ path: [".env.local", ".env"] });

const app = express();
// Enable only when every request traverses the configured number of trusted proxies.
const proxyHops = Number(process.env.TRUST_PROXY_HOPS);
if (Number.isSafeInteger(proxyHops) && proxyHops > 0) app.set("trust proxy", proxyHops);
const allowedOrigins = [
  /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/,
  "https://fintrack-frontend.vercel.app",
  "https://expense-frontend-five-rouge.vercel.app",
  ...(process.env.FRONTEND_URL ? [process.env.FRONTEND_URL.trim().replace(/\/$/, "")] : []),
  ...(process.env.CLIENT_ORIGINS || "").split(",").map(origin => origin.trim()).filter(Boolean)
];

app.use(cors({
  origin: allowedOrigins,
  credentials: true,
  methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"]
}));
app.use(express.json());

app.use("/api/auth", require("./routes/auth.routes"));
app.use("/api/categories", require("./routes/category.routes"));
app.use("/api/transactions", require("./routes/transaction.routes"));
app.use("/api/analytics", require("./routes/analytics.routes"));
app.use("/api/protected", require("./routes/protected.routes"));

// Express 5 forwards rejected async controller calls here automatically.
app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (error instanceof InputError) return res.status(400).json({ message: error.message });
  if (error.type === "entity.parse.failed") {
    return res.status(400).json({ message: "Invalid JSON" });
  }
  if (error.type === "entity.too.large") {
    return res.status(413).json({ message: "Request too large" });
  }
  if (error.code === 11000) {
    if (error.keyPattern?.email) return res.status(400).json({ message: "Email already registered" });
    return res.status(409).json({ message: "Category name already in use" });
  }
  res.status(500).json({ message: "Server error" });
});

if (require.main === module) {
  if (!process.env.MONGO_URI || !process.env.JWT_SECRET) {
    console.error("MONGO_URI and JWT_SECRET are required");
    process.exit(1);
  }
  const port = process.env.PORT || 4000;
  mongoose.connect(process.env.MONGO_URI).then(() => {
    app.listen(port, () => console.log(`Server running on port ${port}`));
  }).catch(error => {
    // Driver messages can contain connection details. Report only safe diagnostics.
    const reason = {
      ENOTFOUND: "DNS could not find the database host. Check the Atlas cluster status and MONGO_URI in .env.local or .env.",
      EAI_AGAIN: "DNS lookup temporarily failed. Check your connection and retry.",
      18: "Authentication failed. Check the database credentials in MONGO_URI."
    }[error.code] || "Check MONGO_URI, network access and the database availability.";
    console.error("Unable to connect to MongoDB.", reason);
    process.exit(1);
  });
}

module.exports = app;
