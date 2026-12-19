const express = require("express");
const router = express.Router();
const { register, login } = require("../controllers/auth.controller");
const { forgotPassword, resetPassword } = require("../controllers/recovery.controller");
const recoveryLimit = require("../middleware/recoveryLimit");

router.post("/register", register);
router.post("/login", login);
router.post("/forgot-password", recoveryLimit(), forgotPassword);
router.post("/reset-password", recoveryLimit(), resetPassword);

module.exports = router;
