// server.js
import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import morgan from "morgan";
import fs from "fs";
import path from "path";

import authRoutes from "./routes/auth.js";
import productRoutes from "./routes/products.js";
import cartRoutes from "./routes/cart.js";
import orderRoutes from "./routes/orders.js";
import uploadRoutes from "./routes/upload.js";
import categoriesRoutes from "./routes/categories.js";

// 🔹 THÊM IMPORT USERS ROUTES
import usersRoutes from "./routes/users.js";

import { getPool } from "./config/db.js";
import { setupSwagger } from "./config/swagger.js";

dotenv.config();
const app = express();

/* ================================
   📌 MIDDLEWARE CƠ BẢN
   ================================ */
app.use(cors());
app.use(express.json());

/* ================================
   📌 LOGGING
   ================================ */
const logsDir = path.resolve("logs");
if (!fs.existsSync(logsDir)) fs.mkdirSync(logsDir);

const accessLogStream = fs.createWriteStream(
  path.join(logsDir, "access.log"),
  { flags: "a" }
);

app.use(morgan("dev")); // Console
app.use(morgan("combined", { stream: accessLogStream })); // File

/* ================================
   📌 STATIC UPLOADS (LOCAL)
   ================================ */
if (process.env.UPLOAD_DRIVER !== "s3") {
  const uploadDir = process.env.UPLOAD_DIR || "uploads";

  if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });

  // Public folder để FE lấy ảnh
  app.use("/uploads", express.static(uploadDir));
}

/* ================================
   📌 HEALTH CHECK
   ================================ */
app.get("/api/health", async (req, res) => {
  try {
    await getPool();
    return res.json({ ok: true });
  } catch {
    return res.status(500).json({ ok: false });
  }
});

/* ================================
   📌 ROUTES
   ================================ */
app.use("/api/auth", authRoutes);
app.use("/api/products", productRoutes);
app.use("/api/cart", cartRoutes);
app.use("/api/orders", orderRoutes);
app.use("/api/upload", uploadRoutes);
app.use("/api/categories", categoriesRoutes);

// 🔥 THÊM DÒNG NÀY: USERS API
// -> GET/POST/PUT/DELETE /api/users...
app.use("/api/users", usersRoutes);

/* ================================
   📌 START SERVER
   ================================ */
const PORT = process.env.PORT || 5000;
app.listen(PORT, () =>
  console.log(`🚀 API is running at http://localhost:${PORT}`)
);

/* ================================
   📌 SWAGGER DOCS
   ================================ */
setupSwagger(app);
