// routes/auth.js
import { Router } from 'express';
import bcrypt from 'bcrypt';
import { body, validationResult } from 'express-validator';
import { getPool, sql } from '../config/db.js';
import { requireAuth } from '../middleware/auth.js';
import { signToken } from '../utils/jwt.js';

const router = Router();

/**
 * @swagger
 * tags:
 *   name: Auth
 *   description: Các API liên quan đến xác thực và người dùng
 */

/**
 * @swagger
 * /api/auth/register:
 *   post:
 *     summary: Đăng ký tài khoản mới
 *     tags: [Auth]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               name:
 *                 type: string
 *                 example: Nguyen Van A
 *               email:
 *                 type: string
 *                 example: user@example.com
 *               password:
 *                 type: string
 *                 example: 123456
 *     responses:
 *       200:
 *         description: Đăng ký thành công
 *       400:
 *         description: Dữ liệu không hợp lệ
 *       409:
 *         description: Email đã tồn tại
 */
router.post(
  '/register',
  [
    body('name').trim().notEmpty().withMessage('Tên không được để trống'),
    body('email').isEmail().normalizeEmail().withMessage('Email không hợp lệ'),
    body('password')
      .isLength({ min: 6 })
      .withMessage('Mật khẩu phải có ít nhất 6 ký tự'),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res
        .status(400)
        .json({ message: 'Dữ liệu không hợp lệ', errors: errors.array() });
    }

    const { name, email, password } = req.body;

    try {
      const pool = await getPool();

      // Kiểm tra email tồn tại
      const exists = await pool
        .request()
        .input('email', sql.NVarChar(255), email)
        .query('SELECT id FROM Users WHERE email = @email');

      if (exists.recordset.length > 0) {
        return res.status(409).json({ message: 'Email đã được sử dụng' });
      }

      // Hash mật khẩu
      const hash = await bcrypt.hash(password, 10);

      // Thêm user mới
      const insert = await pool
        .request()
        .input('name', sql.NVarChar(120), name)
        .input('email', sql.NVarChar(255), email)
        .input('password_hash', sql.NVarChar(200), hash)
        .input('role', sql.NVarChar(20), 'user')
        .query(`
          INSERT INTO Users (name, email, password_hash, role)
          OUTPUT INSERTED.id, INSERTED.name, INSERTED.email, INSERTED.role, INSERTED.created_at
          VALUES (@name, @email, @password_hash, @role)
        `);

      const user = insert.recordset[0];
      const token = signToken(user);

      res.status(200).json({
        message: 'Đăng ký thành công',
        token,
        user,
      });
    } catch (err) {
      console.error('❌ Register error:', err);
      res.status(500).json({ message: 'Lỗi máy chủ' });
    }
  }
);

/**
 * @swagger
 * /api/auth/login:
 *   post:
 *     summary: Đăng nhập và nhận JWT token
 *     tags: [Auth]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               email:
 *                 type: string
 *                 example: admin@gmail.com
 *               password:
 *                 type: string
 *                 example: admin123
 *     responses:
 *       200:
 *         description: Đăng nhập thành công
 *       401:
 *         description: Sai email hoặc mật khẩu
 *       400:
 *         description: Dữ liệu không hợp lệ
 */
router.post(
  '/login',
  [
    body('email').isEmail().withMessage('Email không hợp lệ'),
    body('password').isString().notEmpty().withMessage('Mật khẩu là bắt buộc'),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res
        .status(400)
        .json({ message: 'Dữ liệu không hợp lệ', errors: errors.array() });
    }

    const { email, password } = req.body;

    try {
      const pool = await getPool();

      const result = await pool
        .request()
        .input('email', sql.NVarChar(255), email)
        .query(
          `SELECT TOP 1 id, name, email, password_hash, role FROM Users WHERE email = @email`
        );

      if (result.recordset.length === 0)
        return res.status(401).json({ message: 'Email hoặc mật khẩu sai' });

      const user = result.recordset[0];
      const ok = await bcrypt.compare(password, user.password_hash);

      if (!ok)
        return res.status(401).json({ message: 'Email hoặc mật khẩu sai' });

      const token = signToken(user);
      delete user.password_hash;

      res.status(200).json({
        message: 'Đăng nhập thành công',
        token,
        user,
      });
    } catch (err) {
      console.error('❌ Login error:', err);
      res.status(500).json({ message: 'Lỗi máy chủ' });
    }
  }
);

/**
 * @swagger
 * /api/auth/profile:
 *   get:
 *     summary: Lấy thông tin người dùng hiện tại
 *     tags: [Auth]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Thông tin user
 *       401:
 *         description: Chưa đăng nhập hoặc token không hợp lệ
 */
router.get('/profile', requireAuth, async (req, res) => {
  try {
    const pool = await getPool();
    const result = await pool
      .request()
      .input('id', sql.Int, req.user.id)
      .query(
        `SELECT id, name, email, role, created_at FROM Users WHERE id = @id`
      );

    if (result.recordset.length === 0)
      return res.status(404).json({ message: 'Không tìm thấy người dùng' });

    res.status(200).json(result.recordset[0]);
  } catch (err) {
    console.error('❌ Profile error:', err);
    res.status(500).json({ message: 'Lỗi máy chủ' });
  }
});

export default router;
