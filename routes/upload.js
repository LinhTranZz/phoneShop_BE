import { Router } from "express";
import multer from "multer";
import path from "path";
import crypto from "crypto";
import fs from "fs";
import AWS from "aws-sdk";
import { requireAuth, requireAdmin } from "../middleware/auth.js";

const router = Router();

const MAX_SIZE_MB = Number(process.env.MAX_FILE_SIZE_MB || 5);
const MAX_SIZE = MAX_SIZE_MB * 1024 * 1024;

const allowedTypes = new Set(["image/jpeg", "image/png", "image/webp"]);

function getExtFromMime(type) {
  if (type === "image/jpeg") return ".jpg";
  if (type === "image/png") return ".png";
  if (type === "image/webp") return ".webp";
  return "";
}

/* ===========================
   ⭐ LOCAL UPLOAD STORAGE
   =========================== */
function createLocalMulter() {
  const dir = process.env.UPLOAD_DIR || "uploads";

  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

  const storage = multer.diskStorage({
    destination: (_, __, cb) => cb(null, dir),
    filename: (_, file, cb) => {
      const ext =
        getExtFromMime(file.mimetype) || path.extname(file.originalname);
      cb(null, crypto.randomBytes(16).toString("hex") + ext);
    },
  });

  return multer({
    storage,
    limits: { fileSize: MAX_SIZE },
    fileFilter: (_, file, cb) => {
      allowedTypes.has(file.mimetype)
        ? cb(null, true)
        : cb(new Error("File type not allowed"));
    },
  });
}

/* ===========================
   ☁️ S3 MEMORY STORAGE
   =========================== */
function createS3Multer() {
  const storage = multer.memoryStorage();

  return multer({
    storage,
    limits: { fileSize: MAX_SIZE },
    fileFilter: (_, file, cb) => {
      allowedTypes.has(file.mimetype)
        ? cb(null, true)
        : cb(new Error("File type not allowed"));
    },
  });
}

/* ===========================
   CHỌN DRIVER
   =========================== */
const DRIVER = process.env.UPLOAD_DRIVER || "local";
const upload =
  DRIVER === "s3" ? createS3Multer() : createLocalMulter();

/* ===========================
   📤 API UPLOAD
   =========================== */
router.post(
  "/",
  requireAuth,
  requireAdmin,
  upload.single("image"),
  async (req, res) => {
    try {
      if (!req.file)
        return res.status(400).json({ message: "Không có file nào được tải lên" });

      /* ------------ LOCAL UPLOAD -------------- */
      if (DRIVER === "local") {
        const url = `/uploads/${req.file.filename}`;

        return res.status(201).json({
          message: "Upload thành công",
          url,
          storage: "local",
        });
      }

      /* ------------ S3 UPLOAD -------------- */
      const s3 = new AWS.S3({
        region: process.env.AWS_REGION,
        accessKeyId: process.env.AWS_ACCESS_KEY_ID,
        secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
      });

      const ext =
        getExtFromMime(req.file.mimetype) ||
        path.extname(req.file.originalname);
      const fileKey = `images/${crypto.randomBytes(16).toString("hex")}${ext}`;

      await s3
        .putObject({
          Bucket: process.env.S3_BUCKET,
          Key: fileKey,
          Body: req.file.buffer,
          ContentType: req.file.mimetype,
          ACL: "public-read",
        })
        .promise();

      const baseURL =
        process.env.S3_PUBLIC_BASE ||
        `https://${process.env.S3_BUCKET}.s3.${process.env.AWS_REGION}.amazonaws.com`;

      const url = `${baseURL}/${fileKey}`;

      return res.status(201).json({
        message: "Upload thành công",
        url,
        storage: "s3",
      });
    } catch (err) {
      console.error("❌ Upload error:", err);
      return res.status(500).json({ message: "Lỗi khi upload ảnh" });
    }
  }
);

export default router;
