# 💰 FinTrack – Full Stack MERN App

A full-stack **FinTrack** app built using the **MERN stack**, featuring authentication, transactions, analytics, charts, and exports.

🔗 **Live Demo**  
Frontend: https://fintrack-frontend.vercel.app  
Default hosted API in the frontend configuration — https://financial-app-g1q4.onrender.com/api

---

## ✨ Features

### 🔐 Authentication
- User registration & login
- JWT-based authentication
- Protected routes
- Email password reset with single-use links

### 💸 Transactions
- Add **Income** & **Expense**
- Category-based transactions
- Notes & date support
- Edit and delete transactions
- Search notes or categories, filter dates and sort across pages

### 📊 Dashboard & Analytics
- Total Income
- Total Expense
- Net Balance
- Cash flow over 3, 6 or 12 months
- Spending by category
- Recent transactions list

### 📂 Categories
- Create custom categories
- Reuse categories across transactions
- User-specific categories

### 📁 Export
- Export all matching transactions across pages as **CSV**

### 📱 Responsive UI
- Mobile-friendly design
- Clean, modern UI using **Tailwind CSS**

---

## 🛠 Tech Stack

### Frontend
- React (Vite)
- React Router
- Axios
- Tailwind CSS
- Recharts

### Backend
- Node.js
- Express.js
- MongoDB & Mongoose
- JWT Authentication
- CORS

### Deployment
- Frontend: **Vercel**
- Backend: **Render**
- Database: **MongoDB Atlas**

---

## Local setup

Use Node.js 22.12 or later. The Express API runs from the repository root. The React and Vite frontend lives in the separate Git repository under `fintrack-frontend/`.

### Frontend and demo

```sh
cd fintrack-frontend
npm install
npm run dev
```

Open the printed Vite URL and choose **Explore demo** to try the app with sample transactions. Demo changes live in the current tab’s session storage. **Exit demo** clears them. No database or email account is required for the demo.

### Backend

Create a private `.env.local` beside `server.js`. Use `.env.example` as a guide. Set `MONGO_URI` to your MongoDB connection string and `JWT_SECRET` to a strong random secret. The server reads the process environment first, then `.env.local`, then the existing `.env`. Keep secrets out of version control. The original project tracks `.env`, so do not put new secrets there.

Run these commands from the repository root in a second terminal.

```sh
npm install
npm run dev
```

The API defaults to `http://localhost:4000/api`. Set `VITE_API_URL` in the frontend environment if the API lives elsewhere. Include the `/api` suffix. Use `npm start` on the server in production.

### Password recovery

Configure these **backend-only** environment variables and restart the API. Use the hosting provider's environment settings for deployment.

| Variable | Value |
| --- | --- |
| `FRONTEND_URL` | The exact web app origin, such as `http://localhost:5173` in development or your HTTPS site in production. No path or query string. |
| `RESEND_API_KEY` | A [Resend](https://resend.com/docs/api-reference/emails/send-email) API key with sending access. |
| `EMAIL_FROM` | A sender from the domain configured in Resend, such as `FinTrack <support@example.com>`. |

1. Choose **Forgot password?** on the sign-in screen. Enter your email and choose **Send reset link**.
2. Open the latest email link within 15 minutes and confirm your new password. If you refresh the reset page, reopen the original link from the email.
3. Sign in again. A successful reset invalidates previous sessions and sends a confirmation email.

Without the mail settings, recovery returns a service-unavailable message. With mail configured, the request gives the same response for registered and unknown addresses. The server sends mail in the background. Check provider logs if delivery fails. Each address has a one-minute cooldown. Each recovery endpoint accepts up to 20 requests per IP every 15 minutes per server process.

The server allows local development origins and the configured frontend. Set `CLIENT_ORIGINS` for extra comma-separated origins. Only set `TRUST_PROXY_HOPS` if every request passes through that exact number of trusted reverse proxies. Route frontend paths such as `/reset-password` to `index.html` as in the included Vercel configuration. Deploy the API and frontend together for password recovery and full transaction search.

### Checks

Run `npm test` in each repository. The API suite uses mock database models and a simulated mail provider. In `fintrack-frontend/`, run `npm run lint` and `npm run build` to check the production bundle.


---

## 🧠 What I Learned
- Building secure REST APIs
- JWT authentication & middleware
- MongoDB aggregation for analytics
- Full deployment (Vercel + Render)
- Responsive UI with Tailwind CSS

---

## 📌 Future Improvements
- CSV import
- Dark mode

---

## 👤 Author

**Sathar KP**  
Aspiring Full-Stack Developer (MERN)

GitHub: https://github.com/satharkp
