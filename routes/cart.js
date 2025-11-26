// routes/cart.js
import { Router } from "express";
import { body, validationResult } from "express-validator";
import { getPool, sql } from "../config/db.js";
import { requireAuth } from "../middleware/auth.js";

const router = Router();

/** 🟦 Debug helper */
function debug(...msg) {
  console.log("🟦 [CART DEBUG]:", ...msg);
}

/* ============================================================
   📌 GET CART ITEMS
============================================================ */
router.get("/", requireAuth, async (req, res) => {
  debug("GET cart của user:", req.user);

  try {
    const pool = await getPool();
    const rs = await pool.request()
      .input("uid", sql.Int, req.user.id)
      .query(`
        SELECT ci.id, ci.product_id, p.name, p.brand, p.price, p.image_url, ci.quantity,
               (p.price * ci.quantity) AS line_total
        FROM CartItems ci
        JOIN Products p ON p.id = ci.product_id
        WHERE ci.user_id = @uid
        ORDER BY ci.id DESC
      `);

    const items = rs.recordset;
    const total = items.reduce((t, i) => t + Number(i.line_total || 0), 0);

    return res.json({ items, total });

  } catch (err) {
    console.error("❌ GET /cart error:", err);
    return res.status(500).json({ message: "Lỗi máy chủ" });
  }
});

/* ============================================================
   📌 ADD TO CART (UPSERT)
============================================================ */
router.post(
  "/",
  requireAuth,
  [
    body("product_id").isInt({ min: 1 }).withMessage("product_id invalid"),
    body("quantity").optional().isInt({ min: 1 }).toInt(),
  ],
  async (req, res) => {

    debug("POST /cart BODY:", req.body);
    debug("USER:", req.user);

    const errors = validationResult(req);
    if (!errors.isEmpty())
      return res
        .status(400)
        .json({ message: "Dữ liệu không hợp lệ", errors: errors.array() });

    const { product_id, quantity = 1 } = req.body;

    try {
      const pool = await getPool();

      /** Kiểm tra sản phẩm tồn tại */
      const product = await pool.request()
        .input("pid", sql.Int, product_id)
        .query("SELECT id, stock FROM Products WHERE id=@pid");

      if (product.recordset.length === 0)
        return res.status(404).json({ message: "Không tìm thấy sản phẩm" });

      const stock = product.recordset[0].stock;

      /** Kiểm tra sản phẩm đã trong giỏ? */
      const exists = await pool.request()
        .input("uid", sql.Int, req.user.id)
        .input("pid", sql.Int, product_id)
        .query(`
          SELECT id, quantity 
          FROM CartItems 
          WHERE user_id=@uid AND product_id=@pid
        `);

      /* Nếu đã tồn tại -> Update quantity */
      if (exists.recordset.length > 0) {
        const currentQty = exists.recordset[0].quantity;
        const newQty = currentQty + quantity;

        if (newQty > stock)
          return res.status(400).json({ message: "Vượt quá số lượng tồn kho" });

        const updated = await pool.request()
          .input("id", sql.Int, exists.recordset[0].id)
          .input("q", sql.Int, newQty)
          .query(`
            UPDATE CartItems 
            SET quantity=@q 
            OUTPUT INSERTED.* 
            WHERE id=@id
          `);

        return res.json({
          message: "Đã cập nhật số lượng",
          item: updated.recordset[0],
        });
      }

      /* Nếu chưa tồn tại -> Insert */
      const inserted = await pool.request()
        .input("uid", sql.Int, req.user.id)
        .input("pid", sql.Int, product_id)
        .input("q", sql.Int, quantity)
        .query(`
          INSERT INTO CartItems (user_id, product_id, quantity)
          OUTPUT INSERTED.*
          VALUES (@uid, @pid, @q)
        `);

      return res.status(201).json({
        message: "Đã thêm vào giỏ hàng",
        item: inserted.recordset[0],
      });

    } catch (err) {
      console.error("❌ POST /cart error:", err);
      return res.status(500).json({ message: "Lỗi máy chủ" });
    }
  }
);

/* ============================================================
   📌 UPDATE CART ITEM
============================================================ */
router.put(
  "/:id",
  requireAuth,
  [body("quantity").isInt({ min: 1 }).toInt()],
  async (req, res) => {

    const id = Number(req.params.id);

    const errors = validationResult(req);
    if (!errors.isEmpty() || !id)
      return res.status(400).json({ message: "Dữ liệu không hợp lệ" });

    try {
      const pool = await getPool();

      const rs = await pool.request()
        .input("id", sql.Int, id)
        .input("uid", sql.Int, req.user.id)
        .input("q", sql.Int, req.body.quantity)
        .query(`
          UPDATE CartItems
          SET quantity=@q
          OUTPUT INSERTED.*
          WHERE id=@id AND user_id=@uid
        `);

      if (rs.recordset.length === 0)
        return res.status(404).json({ message: "Không tìm thấy item" });

      return res.json({
        message: "Đã cập nhật",
        item: rs.recordset[0],
      });

    } catch (err) {
      console.error("❌ PUT /cart/:id error:", err);
      return res.status(500).json({ message: "Lỗi máy chủ" });
    }
  }
);

/* ============================================================
   📌 DELETE A CART ITEM
============================================================ */
router.delete("/:id", requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  if (!id) return res.status(400).json({ message: "ID không hợp lệ" });

  try {
    const pool = await getPool();

    const rs = await pool.request()
      .input("id", sql.Int, id)
      .input("uid", sql.Int, req.user.id)
      .query(`
        DELETE FROM CartItems 
        OUTPUT DELETED.id 
        WHERE id=@id AND user_id=@uid
      `);

    if (rs.recordset.length === 0)
      return res.status(404).json({ message: "Không tìm thấy item" });

    return res.json({
      message: "Đã xóa",
      deleted_id: rs.recordset[0].id,
    });

  } catch (err) {
    console.error("❌ DELETE /cart error:", err);
    return res.status(500).json({ message: "Lỗi máy chủ" });
  }
});

/* ============================================================
   📌 CLEAR ALL CART
============================================================ */
router.delete("/", requireAuth, async (req, res) => {
  try {
    const pool = await getPool();
    await pool.request()
      .input("uid", sql.Int, req.user.id)
      .query("DELETE FROM CartItems WHERE user_id=@uid");

    return res.json({ message: "Đã xóa toàn bộ giỏ", cleared: true });

  } catch (err) {
    console.error("❌ DELETE ALL CART error:", err);
    return res.status(500).json({ message: "Lỗi máy chủ" });
  }
});

export default router;

/**
 * @swagger
 * tags:
 *   name: Cart
 *   description: Quản lý giỏ hàng người dùng
 */

/* ============================================================
   📌 GET CART ITEMS
   ============================================================ */
/**
 * @swagger
 * /api/cart:
 *   get:
 *     summary: Lấy toàn bộ giỏ hàng của người dùng
 *     tags: [Cart]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Danh sách sản phẩm trong giỏ
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 items:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       id:
 *                         type: integer
 *                       product_id:
 *                         type: integer
 *                       name:
 *                         type: string
 *                       brand:
 *                         type: string
 *                       price:
 *                         type: number
 *                       image_url:
 *                         type: string
 *                       quantity:
 *                         type: integer
 *                       line_total:
 *                         type: number
 *                 total:
 *                   type: number
 *       401:
 *         description: Không có token / token không hợp lệ
 */


/* ============================================================
   📌 ADD TO CART (UPSERT)
   ============================================================ */
/**
 * @swagger
 * /api/cart:
 *   post:
 *     summary: Thêm sản phẩm vào giỏ (hoặc tăng số lượng)
 *     tags: [Cart]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - product_id
 *             properties:
 *               product_id:
 *                 type: integer
 *                 example: 12
 *               quantity:
 *                 type: integer
 *                 example: 1
 *     responses:
 *       201:
 *         description: Đã thêm vào giỏ
 *       200:
 *         description: Đã tăng số lượng sản phẩm
 *       400:
 *         description: Dữ liệu không hợp lệ
 *       404:
 *         description: Không tìm thấy sản phẩm
 */


/* ============================================================
   📌 UPDATE CART ITEM
   ============================================================ */
/**
 * @swagger
 * /api/cart/{id}:
 *   put:
 *     summary: Cập nhật số lượng sản phẩm trong giỏ
 *     tags: [Cart]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: integer
 *         description: ID item trong giỏ
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - quantity
 *             properties:
 *               quantity:
 *                 type: integer
 *                 example: 2
 *     responses:
 *       200:
 *         description: Cập nhật thành công
 *       404:
 *         description: Không tìm thấy item
 *       400:
 *         description: Dữ liệu không hợp lệ
 */


/* ============================================================
   📌 DELETE A CART ITEM
   ============================================================ */
/**
 * @swagger
 * /api/cart/{id}:
 *   delete:
 *     summary: Xóa 1 sản phẩm khỏi giỏ hàng
 *     tags: [Cart]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - name: id
 *         in: path
 *         required: true
 *         schema:
 *           type: integer
 *         description: ID item trong giỏ
 *     responses:
 *       200:
 *         description: Xóa thành công
 *       404:
 *         description: Không tìm thấy item
 */


/* ============================================================
   📌 CLEAR ALL CART
   ============================================================ */
/**
 * @swagger
 * /api/cart:
 *   delete:
 *     summary: Xóa toàn bộ giỏ hàng của người dùng
 *     tags: [Cart]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Đã xóa toàn bộ giỏ
 */

