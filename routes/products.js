// routes/products.js
import { Router } from 'express';
import { body, validationResult } from 'express-validator';
import { getPool, sql } from '../config/db.js';
import { requireAuth, requireAdmin } from '../middleware/auth.js';

const router = Router();

/**
 * @swagger
 * tags:
 *   name: Products
 *   description: Quản lý và truy xuất thông tin sản phẩm
 */

/**
 * @swagger
 * /api/products:
 *   get:
 *     summary: Lấy danh sách sản phẩm (có thể lọc, tìm kiếm, phân trang)
 *     tags: [Products]
 *     parameters:
 *       - in: query
 *         name: q
 *         schema:
 *           type: string
 *         description: Từ khóa tìm kiếm theo tên hoặc thương hiệu
 *       - in: query
 *         name: brand
 *         schema:
 *           type: string
 *         description: Lọc theo thương hiệu
 *       - in: query
 *         name: category_id
 *         schema:
 *           type: integer
 *         description: Lọc theo loại sản phẩm
 *       - in: query
 *         name: minPrice
 *         schema:
 *           type: number
 *       - in: query
 *         name: maxPrice
 *         schema:
 *           type: number
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *         description: Trang (mặc định = 1)
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *         description: Giới hạn sản phẩm/trang (mặc định = 12)
 *       - in: query
 *         name: sort
 *         schema:
 *           type: string
 *           enum: [price_asc, price_desc, newest]
 *         description: Sắp xếp
 *     responses:
 *       200:
 *         description: Danh sách sản phẩm
 *       500:
 *         description: Lỗi máy chủ
 */
router.get('/', async (req, res) => {
  const {
    q = '',
    brand = '',
    category_id,
    minPrice,
    maxPrice,
    page = 1,
    limit = 12,
    sort = 'newest',
  } = req.query;

  const p = Math.max(parseInt(page) || 1, 1);
  const l = Math.min(Math.max(parseInt(limit) || 12, 1), 100);
  const offset = (p - 1) * l;

  let where = 'WHERE 1=1';
  const inputs = [];

  if (q) {
    where += ' AND (p.name LIKE @q OR p.brand LIKE @q)';
    inputs.push({ k: 'q', t: sql.NVarChar(255), v: `%${q}%` });
  }
  if (brand) {
    where += ' AND p.brand = @brand';
    inputs.push({ k: 'brand', t: sql.NVarChar(80), v: brand });
  }
  if (category_id) {
    where += ' AND p.category_id = @cat';
    inputs.push({ k: 'cat', t: sql.Int, v: Number(category_id) });
  }
  if (minPrice) {
    where += ' AND p.price >= @minPrice';
    inputs.push({ k: 'minPrice', t: sql.Decimal(18, 2), v: Number(minPrice) });
  }
  if (maxPrice) {
    where += ' AND p.price <= @maxPrice';
    inputs.push({ k: 'maxPrice', t: sql.Decimal(18, 2), v: Number(maxPrice) });
  }

  let orderBy = 'ORDER BY p.created_at DESC';
  if (sort === 'price_asc') orderBy = 'ORDER BY p.price ASC';
  if (sort === 'price_desc') orderBy = 'ORDER BY p.price DESC';

  try {
    const pool = await getPool();

    // Đếm tổng sản phẩm
    const reqCount = pool.request();
    inputs.forEach((x) => reqCount.input(x.k, x.t, x.v));
    const totalRs = await reqCount.query(`SELECT COUNT(*) AS total FROM Products p ${where}`);
    const total = totalRs.recordset[0].total;

    // Lấy danh sách sản phẩm kèm tên loại
    const reqList = pool.request();
    inputs.forEach((x) => reqList.input(x.k, x.t, x.v));
    reqList.input('limit', sql.Int, l).input('offset', sql.Int, offset);

    const listRs = await reqList.query(`
      SELECT p.id, p.name, p.brand, p.price, p.description, p.image_url, p.stock,
             p.created_at, p.category_id, c.name AS category_name
      FROM Products p
      LEFT JOIN Categories c ON p.category_id = c.id
      ${where}
      ${orderBy}
      OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
    `);

    res.status(200).json({
      page: p,
      limit: l,
      total,
      items: listRs.recordset,
    });
  } catch (err) {
    console.error('❌ GET /products error:', err);
    res.status(500).json({ message: 'Lỗi máy chủ' });
  }
});

/**
 * @swagger
 * /api/products/{id}:
 *   get:
 *     summary: Lấy chi tiết sản phẩm theo ID (có tên loại)
 *     tags: [Products]
 *     parameters:
 *       - in: path
 *         name: id
 *         schema:
 *           type: integer
 *         required: true
 *     responses:
 *       200:
 *         description: Chi tiết sản phẩm
 *       404:
 *         description: Không tìm thấy sản phẩm
 */
router.get('/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!id) return res.status(400).json({ message: 'ID không hợp lệ' });
  try {
    const pool = await getPool();
    const rs = await pool
      .request()
      .input('id', sql.Int, id)
      .query(`
        SELECT p.*, c.name AS category_name
        FROM Products p
        LEFT JOIN Categories c ON c.id = p.category_id
        WHERE p.id = @id
      `);
    if (rs.recordset.length === 0)
      return res.status(404).json({ message: 'Không tìm thấy sản phẩm' });
    res.status(200).json(rs.recordset[0]);
  } catch (err) {
    console.error('❌ GET /products/:id error:', err);
    res.status(500).json({ message: 'Lỗi máy chủ' });
  }
});

/**
 * @swagger
 * /api/products:
 *   post:
 *     summary: Thêm sản phẩm mới (chỉ admin, có thể gán category_id)
 *     tags: [Products]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               name: { type: string, example: iPhone 15 Pro }
 *               brand: { type: string, example: Apple }
 *               price: { type: number, example: 1200 }
 *               stock: { type: integer, example: 10 }
 *               category_id: { type: integer, example: 1 }
 *               description: { type: string }
 *               image_url: { type: string }
 *     responses:
 *       201:
 *         description: Sản phẩm được tạo thành công
 */
router.post(
  '/',
  requireAuth,
  requireAdmin,
  [
    body('name').trim().notEmpty(),
    body('brand').trim().notEmpty(),
    body('price').isFloat({ min: 0 }),
    body('category_id').optional().isInt({ min: 1 }),
    body('stock').optional().isInt({ min: 0 }),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty())
      return res.status(400).json({ message: 'Dữ liệu không hợp lệ', errors: errors.array() });

    const { name, brand, price, description = '', image_url = '', stock = 0, category_id = null } =
      req.body;

    try {
      const pool = await getPool();
      const rs = await pool
        .request()
        .input('name', sql.NVarChar(200), name)
        .input('brand', sql.NVarChar(80), brand)
        .input('price', sql.Decimal(18, 2), Number(price))
        .input('description', sql.NVarChar(sql.MAX), description)
        .input('image_url', sql.NVarChar(500), image_url)
        .input('stock', sql.Int, Number(stock))
        .input('category_id', sql.Int, category_id)
        .query(`
          INSERT INTO Products (name, brand, price, description, image_url, stock, category_id)
          OUTPUT INSERTED.*
          VALUES (@name, @brand, @price, @description, @image_url, @stock, @category_id)
        `);

      res.status(201).json({
        message: 'Đã thêm sản phẩm thành công',
        product: rs.recordset[0],
      });
    } catch (err) {
      console.error('❌ POST /products error:', err);
      res.status(500).json({ message: 'Lỗi máy chủ' });
    }
  }
);

/**
 * @swagger
 * /api/products/{id}:
 *   put:
 *     summary: Cập nhật thông tin sản phẩm (chỉ admin)
 *     tags: [Products]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *     requestBody:
 *       content:
 *         application/json:
 *           schema:
 *             properties:
 *               name: { type: string }
 *               brand: { type: string }
 *               price: { type: number }
 *               stock: { type: integer }
 *               category_id: { type: integer }
 *               description: { type: string }
 *               image_url: { type: string }
 */
router.put('/:id', requireAuth, requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  if (!id) return res.status(400).json({ message: 'ID không hợp lệ' });

  const fields = ['name', 'brand', 'price', 'description', 'image_url', 'stock', 'category_id'];
  const updates = [];
  const inputs = [];

  fields.forEach((f) => {
    if (req.body[f] !== undefined) {
      updates.push(`${f} = @${f}`);
      if (f === 'price') inputs.push({ k: f, t: sql.Decimal(18, 2), v: Number(req.body[f]) });
      else if (f === 'stock' || f === 'category_id')
        inputs.push({ k: f, t: sql.Int, v: Number(req.body[f]) });
      else if (f === 'description')
        inputs.push({ k: f, t: sql.NVarChar(sql.MAX), v: req.body[f] });
      else if (f === 'image_url')
        inputs.push({ k: f, t: sql.NVarChar(500), v: req.body[f] });
      else inputs.push({ k: f, t: sql.NVarChar(200), v: req.body[f] });
    }
  });

  if (updates.length === 0)
    return res.status(400).json({ message: 'Không có trường nào để cập nhật' });

  try {
    const pool = await getPool();
    const reqDb = pool.request().input('id', sql.Int, id);
    inputs.forEach((x) => reqDb.input(x.k, x.t, x.v));

    const rs = await reqDb.query(`
      UPDATE Products
      SET ${updates.join(', ')}
      OUTPUT INSERTED.*
      WHERE id = @id
    `);

    if (rs.recordset.length === 0)
      return res.status(404).json({ message: 'Không tìm thấy sản phẩm' });

    res.status(200).json({
      message: 'Cập nhật thành công',
      product: rs.recordset[0],
    });
  } catch (err) {
    console.error('❌ PUT /products/:id error:', err);
    res.status(500).json({ message: 'Lỗi máy chủ' });
  }
});

/**
 * @swagger
 * /api/products/{id}:
 *   delete:
 *     summary: Xóa sản phẩm (chỉ admin)
 *     tags: [Products]
 *     security:
 *       - bearerAuth: []
 */
router.delete('/:id', requireAuth, requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  if (!id) return res.status(400).json({ message: 'ID không hợp lệ' });
  try {
    const pool = await getPool();
    const rs = await pool
      .request()
      .input('id', sql.Int, id)
      .query('DELETE FROM Products OUTPUT DELETED.id WHERE id = @id');

    if (rs.recordset.length === 0)
      return res.status(404).json({ message: 'Không tìm thấy sản phẩm' });

    res.status(200).json({
      message: 'Đã xóa sản phẩm thành công',
      deleted_id: rs.recordset[0].id,
    });
  } catch (err) {
    console.error('❌ DELETE /products/:id error:', err);
    res.status(500).json({ message: 'Lỗi máy chủ' });
  }
});

export default router;
