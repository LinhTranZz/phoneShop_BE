// middleware/auth.js
import jwt from 'jsonwebtoken';
import dotenv from 'dotenv';
dotenv.config();

export function requireAuth(req, res, next) {
  const raw = (req.headers.authorization || "").toString();

  // Cho phép "Bearer xxx" hoặc "bearer xxx"
  const [scheme, token] = raw.split(" ");

  if (!token || scheme?.toLowerCase() !== "bearer") {
    return res.status(401).json({ message: "Missing or invalid Authorization header" });
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    // Chuẩn hoá id & role từ nhiều key có thể có
    const userId =
      decoded.id ??
      decoded.userId ??
      decoded.user_id ??
      null;

    const role =
      decoded.role ??
      decoded.userRole ??
      decoded.role_name ??
      "user";

    if (!userId) {
      console.error("❌ JWT decoded nhưng KHÔNG CÓ user id:", decoded);
      return res.status(401).json({ message: "Token không chứa thông tin user id hợp lệ" });
    }

    // Gắn lại req.user chuẩn
    req.user = {
      ...decoded,
      id: Number(userId),
      role,
    };

    next();
  } catch (e) {
    console.error("❌ JWT verify error:", e.message);
    return res.status(401).json({ message: "Invalid or expired token" });
  }
}

export function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== "admin") {
    return res.status(403).json({ message: "Admin only" });
  }
  next();
}
