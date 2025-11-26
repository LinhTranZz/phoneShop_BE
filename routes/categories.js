// routes/categories.js
import { Router } from 'express';
import { body, validationResult } from 'express-validator';
import { getPool, sql } from '../config/db.js';
import { requireAuth, requireAdmin } from '../middleware/auth.js';

const router = Router();

/**
 * @swagger
 * tags:
 *   name: Categories
 *   description: Quản lý loại sản phẩm (chỉ admin)
 */

/**
 * @swagger
 * /api/categories:
 *   get:
 *     summary: Lấy danh sách tất cả loại sản phẩm
 *     tags: [Categories]
 *     responses:
 *       200:
 *         description: Danh sách loại sản phẩm
 */
router.get('/', async (req, res) => {
  try {
    const pool = await getPool();
    const rs = await pool.request().query(`
      SELECT id, name, description, created_at
      FROM Categories
      ORDER BY created_at DESC
    `);
    res.status(200).json({ categories: rs.recordset });
  } catch (err) {
    console.error('❌ GET /categories error:', err);
    res.status(500).json({ message: 'Lỗi máy chủ' });
  }
});

/**
 * @swagger
 * /api/categories/{id}:
 *   get:
 *     summary: Lấy chi tiết loại sản phẩm
 *     tags: [Categories]
 *     parameters:
 *       - in: path
 *         name: id
 *         schema:
 *           type: integer
 *         required: true
 *     responses:
 *       200:
 *         description: Thông tin loại sản phẩm
 *       404:
 *         description: Không tìm thấy
 */
router.get('/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!id) return res.status(400).json({ message: 'ID không hợp lệ' });
  try {
    const pool = await getPool();
    const rs = await pool.request().input('id', sql.Int, id)
      .query('SELECT * FROM Categories WHERE id=@id');
    if (rs.recordset.length === 0)
      return res.status(404).json({ message: 'Không tìm thấy loại sản phẩm' });
    res.status(200).json(rs.recordset[0]);
  } catch (err) {
    console.error('❌ GET /categories/:id error:', err);
    res.status(500).json({ message: 'Lỗi máy chủ' });
  }
});

/**
 * @swagger
 * /api/categories:
 *   post:
 *     summary: Tạo loại sản phẩm mới (Admin)
 *     tags: [Categories]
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
 *                 example: Smartphone
 *               description:
 *                 type: string
 *     responses:
 *       201:
 *         description: Tạo thành công
 *       400:
 *         description: Dữ liệu không hợp lệ
 *       409:
 *         description: Tên loại đã tồn tại
 */
router.post(
  '/',
  requireAuth,
  requireAdmin,
  [body('name').notEmpty().withMessage('Tên loại sản phẩm là bắt buộc')],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty())
      return res.status(400).json({ message: 'Dữ liệu không hợp lệ', errors: errors.array() });

    const { name, description = '' } = req.body;

    try {
      const pool = await getPool();

      // Kiểm tra trùng tên
      const exists = await pool.request().input('name', sql.NVarChar(100), name)
        .query('SELECT id FROM Categories WHERE name=@name');
      if (exists.recordset.length > 0)
        return res.status(409).json({ message: 'Tên loại đã tồn tại' });

      const rs = await pool.request()
        .input('name', sql.NVarChar(100), name)
        .input('description', sql.NVarChar(500), description)
        .query(`
          INSERT INTO Categories (name, description)
          OUTPUT INSERTED.*
          VALUES (@name, @description)
        `);
      res.status(201).json({
        message: 'Đã tạo loại sản phẩm mới',
        category: rs.recordset[0],
      });
    } catch (err) {
      console.error('❌ POST /categories error:', err);
      res.status(500).json({ message: 'Lỗi máy chủ' });
    }
  }
);

/**
 * @swagger
 * /api/categories/{id}:
 *   put:
 *     summary: Cập nhật loại sản phẩm (Admin)
 *     tags: [Categories]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         schema:
 *           type: integer
 *         required: true
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               name:
 *                 type: string
 *               description:
 *                 type: string
 *     responses:
 *       200:
 *         description: Cập nhật thành công
 *       404:
 *         description: Không tìm thấy loại
 */
router.put(
  '/:id',
  requireAuth,
  requireAdmin,
  [body('name').optional().notEmpty()],
  async (req, res) => {
    const id = Number(req.params.id);
    if (!id) return res.status(400).json({ message: 'ID không hợp lệ' });

    const errors = validationResult(req);
    if (!errors.isEmpty())
      return res.status(400).json({ message: 'Dữ liệu không hợp lệ', errors: errors.array() });

    const { name, description } = req.body;

    try {
      const pool = await getPool();
      const fields = [];
      const reqDb = pool.request().input('id', sql.Int, id);
      if (name) {
        fields.push('name=@name');
        reqDb.input('name', sql.NVarChar(100), name);
      }
      if (description !== undefined) {
        fields.push('description=@description');
        reqDb.input('description', sql.NVarChar(500), description);
      }
      if (fields.length === 0)
        return res.status(400).json({ message: 'Không có trường nào để cập nhật' });

      const rs = await reqDb.query(`
        UPDATE Categories
        SET ${fields.join(', ')}
        OUTPUT INSERTED.*
        WHERE id=@id
      `);

      if (rs.recordset.length === 0)
        return res.status(404).json({ message: 'Không tìm thấy loại sản phẩm' });

      res.status(200).json({
        message: 'Cập nhật thành công',
        category: rs.recordset[0],
      });
    } catch (err) {
      console.error('❌ PUT /categories/:id error:', err);
      res.status(500).json({ message: 'Lỗi máy chủ' });
    }
  }
);

/**
 * @swagger
 * /api/categories/{id}:
 *   delete:
 *     summary: Xóa loại sản phẩm (Admin)
 *     tags: [Categories]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         schema:
 *           type: integer
 *         required: true
 *     responses:
 *       200:
 *         description: Xóa thành công
 *       404:
 *         description: Không tìm thấy loại
 */
router.delete('/:id', requireAuth, requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  if (!id) return res.status(400).json({ message: 'ID không hợp lệ' });
  try {
    const pool = await getPool();
    const rs = await pool.request().input('id', sql.Int, id)
      .query('DELETE FROM Categories OUTPUT DELETED.id WHERE id=@id');

    if (rs.recordset.length === 0)
      return res.status(404).json({ message: 'Không tìm thấy loại sản phẩm' });

    res.status(200).json({
      message: 'Đã xóa loại sản phẩm',
      deleted_id: rs.recordset[0].id,
    });
  } catch (err) {
    console.error('❌ DELETE /categories/:id error:', err);
    res.status(500).json({ message: 'Lỗi máy chủ' });
  }
});

export default router;
