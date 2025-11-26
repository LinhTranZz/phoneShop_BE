// routes/users.js
import { Router } from 'express';
import bcrypt from 'bcrypt';
import { body, validationResult } from 'express-validator';
import { getPool, sql } from '../config/db.js';
import { requireAuth, requireAdmin } from '../middleware/auth.js';

const router = Router();

/**
 * @swagger
 * tags:
 *   name: Users
 *   description: Quản lý người dùng (chỉ admin)
 */

/**
 * @swagger
 * /api/users:
 *   get:
 *     summary: Lấy danh sách tất cả người dùng
 *     tags: [Users]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: q
 *         schema:
 *           type: string
 *         description: Tìm kiếm theo tên hoặc email
 *     responses:
 *       200:
 *         description: Danh sách người dùng
 *       401:
 *         description: Không có quyền truy cập
 */
router.get('/', requireAuth, requireAdmin, async (req, res) => {
  const { q = '' } = req.query;
  try {
    const pool = await getPool();
    let query = `
      SELECT id, name, email, role, created_at
      FROM Users
      WHERE 1=1
    `;
    const request = pool.request();
    if (q) {
      query += ' AND (name LIKE @q OR email LIKE @q)';
      request.input('q', sql.NVarChar(255), `%${q}%`);
    }
    query += ' ORDER BY created_at DESC';
    const rs = await request.query(query);
    res.status(200).json({ users: rs.recordset });
  } catch (err) {
    console.error('❌ GET /users error:', err);
    res.status(500).json({ message: 'Lỗi máy chủ' });
  }
});

/**
 * @swagger
 * /api/users/{id}:
 *   get:
 *     summary: Lấy thông tin chi tiết người dùng
 *     tags: [Users]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: integer
 *     responses:
 *       200:
 *         description: Thông tin người dùng
 *       404:
 *         description: Không tìm thấy người dùng
 */
router.get('/:id', requireAuth, requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  if (!id) return res.status(400).json({ message: 'ID không hợp lệ' });
  try {
    const pool = await getPool();
    const rs = await pool
      .request()
      .input('id', sql.Int, id)
      .query('SELECT id, name, email, role, created_at FROM Users WHERE id = @id');
    if (rs.recordset.length === 0)
      return res.status(404).json({ message: 'Không tìm thấy người dùng' });
    res.status(200).json(rs.recordset[0]);
  } catch (err) {
    console.error('❌ GET /users/:id error:', err);
    res.status(500).json({ message: 'Lỗi máy chủ' });
  }
});

/**
 * @swagger
 * /api/users:
 *   post:
 *     summary: Tạo tài khoản người dùng mới (Admin)
 *     tags: [Users]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               name:
 *                 type: string
 *                 example: Tran Van B
 *               email:
 *                 type: string
 *                 example: user2@example.com
 *               password:
 *                 type: string
 *                 example: 123456
 *               role:
 *                 type: string
 *                 enum: [user, admin]
 *     responses:
 *       201:
 *         description: Tạo người dùng thành công
 *       400:
 *         description: Dữ liệu không hợp lệ
 *       409:
 *         description: Email đã tồn tại
 */
router.post(
  '/',
  requireAuth,
  requireAdmin,
  [
    body('name').notEmpty(),
    body('email').isEmail(),
    body('password').isLength({ min: 6 }),
    body('role').optional().isIn(['user', 'admin']),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty())
      return res.status(400).json({ message: 'Dữ liệu không hợp lệ', errors: errors.array() });

    const { name, email, password, role = 'user' } = req.body;

    try {
      const pool = await getPool();

      // Check email tồn tại
      const exists = await pool
        .request()
        .input('email', sql.NVarChar(255), email)
        .query('SELECT id FROM Users WHERE email = @email');
      if (exists.recordset.length > 0)
        return res.status(409).json({ message: 'Email đã tồn tại' });

      const hash = await bcrypt.hash(password, 10);

      const rs = await pool
        .request()
        .input('name', sql.NVarChar(120), name)
        .input('email', sql.NVarChar(255), email)
        .input('password_hash', sql.NVarChar(200), hash)
        .input('role', sql.NVarChar(20), role)
        .query(`
          INSERT INTO Users (name, email, password_hash, role)
          OUTPUT INSERTED.id, INSERTED.name, INSERTED.email, INSERTED.role, INSERTED.created_at
          VALUES (@name, @email, @password_hash, @role)
        `);

      res.status(201).json({
        message: 'Tạo người dùng thành công',
        user: rs.recordset[0],
      });
    } catch (err) {
      console.error('❌ POST /users error:', err);
      res.status(500).json({ message: 'Lỗi máy chủ' });
    }
  }
);

/**
 * @swagger
 * /api/users/{id}:
 *   put:
 *     summary: Cập nhật thông tin người dùng (Admin)
 *     tags: [Users]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: integer
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               name:
 *                 type: string
 *               email:
 *                 type: string
 *               password:
 *                 type: string
 *               role:
 *                 type: string
 *                 enum: [user, admin]
 *     responses:
 *       200:
 *         description: Cập nhật thành công
 *       404:
 *         description: Không tìm thấy người dùng
 */
router.put(
  '/:id',
  requireAuth,
  requireAdmin,
  [
    body('name').optional().notEmpty(),
    body('email').optional().isEmail(),
    body('password').optional().isLength({ min: 6 }),
    body('role').optional().isIn(['user', 'admin']),
  ],
  async (req, res) => {
    const id = Number(req.params.id);
    if (!id) return res.status(400).json({ message: 'ID không hợp lệ' });

    const errors = validationResult(req);
    if (!errors.isEmpty())
      return res.status(400).json({ message: 'Dữ liệu không hợp lệ', errors: errors.array() });

    try {
      const pool = await getPool();

      const fields = [];
      const reqDb = pool.request().input('id', sql.Int, id);

      if (req.body.name) {
        fields.push('name=@name');
        reqDb.input('name', sql.NVarChar(120), req.body.name);
      }
      if (req.body.email) {
        fields.push('email=@email');
        reqDb.input('email', sql.NVarChar(255), req.body.email);
      }
      if (req.body.role) {
        fields.push('role=@role');
        reqDb.input('role', sql.NVarChar(20), req.body.role);
      }
      if (req.body.password) {
        const hash = await bcrypt.hash(req.body.password, 10);
        fields.push('password_hash=@password_hash');
        reqDb.input('password_hash', sql.NVarChar(200), hash);
      }

      if (fields.length === 0)
        return res.status(400).json({ message: 'Không có trường nào để cập nhật' });

      const rs = await reqDb.query(`
        UPDATE Users
        SET ${fields.join(', ')}
        OUTPUT INSERTED.id, INSERTED.name, INSERTED.email, INSERTED.role, INSERTED.created_at
        WHERE id=@id
      `);

      if (rs.recordset.length === 0)
        return res.status(404).json({ message: 'Không tìm thấy người dùng' });

      res.status(200).json({
        message: 'Cập nhật người dùng thành công',
        user: rs.recordset[0],
      });
    } catch (err) {
      console.error('❌ PUT /users/:id error:', err);
      res.status(500).json({ message: 'Lỗi máy chủ' });
    }
  }
);

/**
 * @swagger
 * /api/users/{id}:
 *   delete:
 *     summary: Xóa người dùng (Admin)
 *     tags: [Users]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: integer
 *     responses:
 *       200:
 *         description: Đã xóa người dùng thành công
 *       404:
 *         description: Không tìm thấy người dùng
 */
router.delete('/:id', requireAuth, requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  if (!id) return res.status(400).json({ message: 'ID không hợp lệ' });
  try {
    const pool = await getPool();
    const rs = await pool
      .request()
      .input('id', sql.Int, id)
      .query('DELETE FROM Users OUTPUT DELETED.id WHERE id=@id');

    if (rs.recordset.length === 0)
      return res.status(404).json({ message: 'Không tìm thấy người dùng' });

    res.status(200).json({
      message: 'Đã xóa người dùng thành công',
      deleted_id: rs.recordset[0].id,
    });
  } catch (err) {
    console.error('❌ DELETE /users/:id error:', err);
    res.status(500).json({ message: 'Lỗi máy chủ' });
  }
});

export default router;
