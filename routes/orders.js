// routes/orders.js
import { Router } from "express";
import { body, validationResult } from "express-validator";
import { getPool, sql } from "../config/db.js";
import { requireAuth, requireAdmin } from "../middleware/auth.js";
import PDFDocument from "pdfkit";
import { format } from "date-fns";

const router = Router();

/**
 * @swagger
 * tags:
 *   name: Orders
 *   description: Quản lý đơn hàng (user và admin)
 */

/**
 * @swagger
 * components:
 *   securitySchemes:
 *     bearerAuth:
 *       type: http
 *       scheme: bearer
 *       bearerFormat: JWT
 *
 *   schemas:
 *     Order:
 *       type: object
 *       properties:
 *         id:
 *           type: integer
 *         user_id:
 *           type: integer
 *         fullname:
 *           type: string
 *         phone:
 *           type: string
 *         address:
 *           type: string
 *         note:
 *           type: string
 *         total_price:
 *           type: number
 *           format: double
 *         status:
 *           type: string
 *           enum: [pending, paid, shipped, completed, cancelled]
 *         created_at:
 *           type: string
 *           format: date-time
 *         name:
 *           type: string
 *           description: Tên tài khoản (Users.name)
 *         email:
 *           type: string
 *     OrderItem:
 *       type: object
 *       properties:
 *         product_id:
 *           type: integer
 *         name:
 *           type: string
 *         quantity:
 *           type: integer
 *         unit_price:
 *           type: number
 *           format: double
 *         line_total:
 *           type: number
 *           format: double
 *     CreateOrderInput:
 *       type: object
 *       required: [fullname, phone, address]
 *       properties:
 *         fullname:
 *           type: string
 *         phone:
 *           type: string
 *         address:
 *           type: string
 *         note:
 *           type: string
 *     AdminCreateOrderItemInput:
 *       type: object
 *       required: [product_id, quantity]
 *       properties:
 *         product_id:
 *           type: integer
 *         quantity:
 *           type: integer
 *     AdminCreateOrderInput:
 *       type: object
 *       required: [user_id, items]
 *       properties:
 *         user_id:
 *           type: integer
 *         items:
 *           type: array
 *           items:
 *             $ref: '#/components/schemas/AdminCreateOrderItemInput'
 *         fullname:
 *           type: string
 *         phone:
 *           type: string
 *         address:
 *           type: string
 *         note:
 *           type: string
 *     UpdateOrderStatusInput:
 *       type: object
 *       required: [status]
 *       properties:
 *         status:
 *           type: string
 *           enum: [pending, paid, shipped, completed, cancelled]
 *     UpdateOrderCustomerInput:
 *       type: object
 *       properties:
 *         fullname:
 *           type: string
 *         phone:
 *           type: string
 *         address:
 *           type: string
 *         note:
 *           type: string
 *     RevenueMonth:
 *       type: object
 *       properties:
 *         month:
 *           type: string
 *           example: "2025-01"
 *         revenue:
 *           type: number
 *           format: double
 *         orders:
 *           type: integer
 *     ErrorResponse:
 *       type: object
 *       properties:
 *         message:
 *           type: string
 */

/* ============================================================
   7) REVENUE STATS  (ĐẶT TRƯỚC /:id ĐỂ KHÔNG ĐỤNG ROUTE)
   ============================================================ */
/**
 * @swagger
 * /orders/stats/revenue/month:
 *   get:
 *     summary: Thống kê doanh thu theo tháng
 *     description: Lấy doanh thu và số lượng đơn đã thanh toán/giao/hoàn thành theo từng tháng.
 *     tags: [Orders]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Danh sách doanh thu theo tháng
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items:
 *                 $ref: '#/components/schemas/RevenueMonth'
 *       401:
 *         description: Chưa đăng nhập
 *       403:
 *         description: Không phải admin
 *       500:
 *         description: Lỗi thống kê doanh thu
 */
router.get(
  "/stats/revenue/month",
  requireAuth,
  requireAdmin,
  async (req, res) => {
    try {
      const pool = await getPool();

      const rs = await pool.request().query(`
        SELECT 
          FORMAT(created_at, 'yyyy-MM') AS month,
          SUM(total_price) AS revenue,
          COUNT(*) AS orders
        FROM Orders
        WHERE status IN ('paid', 'shipped', 'completed')
        GROUP BY FORMAT(created_at, 'yyyy-MM')
        ORDER BY month
      `);

      res.json(rs.recordset);
    } catch (err) {
      console.error("❌ REVENUE STATS ERROR:", err);
      res.status(500).json({ message: "Lỗi thống kê doanh thu" });
    }
  }
);

/* ============================================================
   1) USER TẠO ĐƠN HÀNG TỪ GIỎ HÀNG
   ============================================================ */
/**
 * @swagger
 * /orders:
 *   post:
 *     summary: User tạo đơn hàng từ giỏ hàng
 *     description: Tạo đơn từ các sản phẩm hiện có trong giỏ hàng của user, đồng thời trừ tồn kho và xóa giỏ.
 *     tags: [Orders]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/CreateOrderInput'
 *     responses:
 *       201:
 *         description: Tạo đơn hàng thành công
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 message:
 *                   type: string
 *                   example: Đã tạo đơn hàng thành công
 *                 order:
 *                   $ref: '#/components/schemas/Order'
 *       400:
 *         description: Dữ liệu không hợp lệ hoặc giỏ hàng trống
 *       401:
 *         description: Chưa đăng nhập
 *       500:
 *         description: Lỗi máy chủ khi tạo đơn hàng
 */
router.post(
  "/",
  requireAuth,
  [
    body("fullname").trim().notEmpty().withMessage("Họ tên là bắt buộc"),
    body("phone").trim().notEmpty().withMessage("Số điện thoại là bắt buộc"),
    body("address").trim().notEmpty().withMessage("Địa chỉ là bắt buộc"),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty())
      return res.status(400).json({
        message: "Dữ liệu không hợp lệ",
        errors: errors.array(),
      });

    const { fullname, phone, address, note = "" } = req.body;

    let pool;
    let transaction;

    try {
      pool = await getPool();
      transaction = new sql.Transaction(pool);
      await transaction.begin();

      // Lấy giỏ hàng
      const cartReq = new sql.Request(transaction);
      const cartRs = await cartReq
        .input("uid", sql.Int, req.user.id)
        .query(`
          SELECT ci.product_id, ci.quantity, p.price, p.stock, p.name
          FROM CartItems ci
          JOIN Products p ON p.id = ci.product_id
          WHERE ci.user_id = @uid
        `);

      const items = cartRs.recordset;
      if (items.length === 0) {
        await transaction.rollback();
        return res.status(400).json({ message: "Giỏ hàng đang trống" });
      }

      // Kiểm tra tồn kho
      for (const it of items) {
        if (it.quantity > it.stock) {
          await transaction.rollback();
          return res.status(409).json({
            message: `Sản phẩm "${it.name}" không đủ tồn kho`,
          });
        }
      }

      // Tính tổng
      const total = items.reduce(
        (s, it) => s + Number(it.price) * it.quantity,
        0
      );

      // Tạo đơn hàng
      const orderReq = new sql.Request(transaction);
      const orderRs = await orderReq
        .input("uid", sql.Int, req.user.id)
        .input("fullname", sql.NVarChar(150), fullname)
        .input("phone", sql.NVarChar(20), phone)
        .input("address", sql.NVarChar(255), address)
        .input("note", sql.NVarChar(500), note)
        .input("total", sql.Decimal(18, 2), total)
        .query(`
          INSERT INTO Orders (user_id, fullname, phone, address, note, total_price, status)
          OUTPUT INSERTED.*
          VALUES (@uid, @fullname, @phone, @address, @note, @total, 'pending')
        `);

      const order = orderRs.recordset[0];

      // Lưu từng item
      for (const it of items) {
        await new sql.Request(transaction)
          .input("oid", sql.Int, order.id)
          .input("pid", sql.Int, it.product_id)
          .input("q", sql.Int, it.quantity)
          .input("price", sql.Decimal(18, 2), it.price)
          .query(`
            INSERT INTO OrderItems (order_id, product_id, quantity, unit_price)
            VALUES (@oid, @pid, @q, @price)
          `);

        // Trừ tồn kho
        await new sql.Request(transaction)
          .input("pid", sql.Int, it.product_id)
          .input("q", sql.Int, it.quantity)
          .query(`
            UPDATE Products SET stock = stock - @q WHERE id = @pid
          `);
      }

      // Xóa giỏ
      await new sql.Request(transaction)
        .input("uid", sql.Int, req.user.id)
        .query(`DELETE FROM CartItems WHERE user_id=@uid`);

      await transaction.commit();

      res.status(201).json({
        message: "Đã tạo đơn hàng thành công",
        order,
      });
    } catch (err) {
      console.error("❌ CREATE ORDER ERROR:", err);
      if (transaction) {
        try {
          await transaction.rollback();
        } catch (_) {}
      }
      res.status(500).json({ message: "Lỗi máy chủ khi tạo đơn hàng" });
    }
  }
);

/* ============================================================
   2) ADMIN TẠO ĐƠN TRỰC TIẾP (ADMIN-CREATE)
   ============================================================ */
/**
 * @swagger
 * /orders/admin-create:
 *   post:
 *     summary: Admin tạo đơn hàng trực tiếp cho user
 *     tags: [Orders]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/AdminCreateOrderInput'
 *     responses:
 *       201:
 *         description: Admin tạo đơn hàng thành công
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 message:
 *                   type: string
 *                 order:
 *                   $ref: '#/components/schemas/Order'
 *       400:
 *         description: Dữ liệu không hợp lệ
 *       401:
 *         description: Chưa đăng nhập
 *       403:
 *         description: Không phải admin
 *       404:
 *         description: Sản phẩm không tồn tại
 *       409:
 *         description: Sản phẩm không đủ tồn kho
 *       500:
 *         description: Lỗi máy chủ khi admin tạo đơn
 */
router.post(
  "/admin-create",
  requireAuth,
  requireAdmin,
  [body("user_id").isInt({ min: 1 }), body("items").isArray({ min: 1 })],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty())
      return res.status(400).json({ errors: errors.array() });

    const { user_id, items, fullname, phone, address, note = "" } = req.body;

    let pool;
    let transaction;

    try {
      pool = await getPool();
      transaction = new sql.Transaction(pool);
      await transaction.begin();

      // Lấy danh sách product
      const ids = items.map((i) => i.product_id).join(",");

      const pRs = await new sql.Request(transaction)
        .input("ids", sql.NVarChar(sql.MAX), ids)
        .query(`
          SELECT * FROM Products
          WHERE id IN (SELECT value FROM STRING_SPLIT(@ids, ','))
        `);

      const productMap = {};
      pRs.recordset.forEach((p) => (productMap[p.id] = p));

      for (const it of items) {
        const p = productMap[it.product_id];
        if (!p) {
          await transaction.rollback();
          return res
            .status(404)
            .json({ message: `Sản phẩm ID=${it.product_id} không tồn tại` });
        }

        if (it.quantity > p.stock) {
          await transaction.rollback();
          return res.status(409).json({
            message: `Sản phẩm "${p.name}" không đủ tồn kho`,
          });
        }
      }

      // Tính tổng
      const total = items.reduce(
        (s, it) => s + Number(productMap[it.product_id].price) * it.quantity,
        0
      );

      // Tạo đơn cho user (admin tạo hộ)
      const orderRs = await new sql.Request(transaction)
        .input("uid", sql.Int, user_id)
        .input("fullname", sql.NVarChar(150), fullname || null)
        .input("phone", sql.NVarChar(20), phone || null)
        .input("address", sql.NVarChar(255), address || null)
        .input("note", sql.NVarChar(500), note || null)
        .input("total", sql.Decimal(18, 2), total)
        .query(`
          INSERT INTO Orders (user_id, fullname, phone, address, note, total_price, status)
          OUTPUT INSERTED.*
          VALUES (@uid, @fullname, @phone, @address, @note, @total, 'pending')
        `);

      const order = orderRs.recordset[0];

      // Tạo từng item
      for (const it of items) {
        const p = productMap[it.product_id];

        await new sql.Request(transaction)
          .input("oid", sql.Int, order.id)
          .input("pid", sql.Int, p.id)
          .input("q", sql.Int, it.quantity)
          .input("price", sql.Decimal(18, 2), p.price)
          .query(`
            INSERT INTO OrderItems (order_id, product_id, quantity, unit_price)
            VALUES (@oid, @pid, @q, @price)
          `);

        // Trừ tồn kho
        await new sql.Request(transaction)
          .input("pid", sql.Int, p.id)
          .input("q", sql.Int, it.quantity)
          .query(`UPDATE Products SET stock = stock - @q WHERE id=@pid`);
      }

      await transaction.commit();

      res.status(201).json({
        message: "Admin tạo đơn hàng thành công",
        order,
      });
    } catch (err) {
      console.error("❌ ADMIN CREATE ORDER ERROR:", err);
      if (transaction) {
        try {
          await transaction.rollback();
        } catch (_) {}
      }
      res.status(500).json({ message: "Lỗi máy chủ khi admin tạo đơn" });
    }
  }
);

/* ============================================================
   3) LIST ORDERS (User xem đơn mình, Admin xem tất cả)
   ============================================================ */
/**
 * @swagger
 * /orders:
 *   get:
 *     summary: Danh sách đơn hàng
 *     description: |
 *       - User thường: chỉ xem các đơn của chính mình.  
 *       - Admin: nếu query `all=true` thì xem tất cả đơn.
 *     tags: [Orders]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: all
 *         schema:
 *           type: boolean
 *         description: Nếu true và là admin thì trả về tất cả đơn.
 *     responses:
 *       200:
 *         description: Danh sách đơn hàng
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 orders:
 *                   type: array
 *                   items:
 *                     $ref: '#/components/schemas/Order'
 *       401:
 *         description: Chưa đăng nhập
 *       500:
 *         description: Lỗi máy chủ
 */
router.get("/", requireAuth, async (req, res) => {
  const all = String(req.query.all || "") === "true";

  try {
    const pool = await getPool();
    const request = pool.request();

    let query = `
      SELECT 
        o.id,
        o.user_id,
        u.name      AS name,      -- Tên tài khoản
        u.email     AS email,     -- Email đăng nhập (FE dùng dataIndex: "email")
        o.fullname  AS fullname,  -- Người nhận
        o.phone     AS phone,
        o.address   AS address,
        o.total_price,
        o.status,
        o.created_at
      FROM Orders o
      JOIN Users u ON u.id = o.user_id
    `;

    if (all && req.user.role === "admin") {
      query += " ORDER BY o.created_at DESC";
    } else {
      query += " WHERE o.user_id = @uid ORDER BY o.created_at DESC";
      request.input("uid", sql.Int, req.user.id);
    }

    const rs = await request.query(query);

    res.status(200).json({ orders: rs.recordset });
  } catch (err) {
    console.error("❌ FETCH ORDERS ERROR:", err);
    res.status(500).json({ message: "Lỗi máy chủ" });
  }
});

/* ============================================================
   4) ORDER DETAIL
   ============================================================ */
/**
 * @swagger
 * /orders/{id}:
 *   get:
 *     summary: Xem chi tiết một đơn hàng
 *     tags: [Orders]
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
 *         description: Chi tiết đơn hàng và các item
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 order:
 *                   $ref: '#/components/schemas/Order'
 *                 items:
 *                   type: array
 *                   items:
 *                     $ref: '#/components/schemas/OrderItem'
 *       400:
 *         description: ID không hợp lệ
 *       401:
 *         description: Chưa đăng nhập
 *       403:
 *         description: Không có quyền xem đơn này
 *       404:
 *         description: Không tìm thấy đơn hàng
 *       500:
 *         description: Lỗi máy chủ
 */
router.get("/:id", requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  if (!id) return res.status(400).json({ message: "ID không hợp lệ" });

  try {
    const pool = await getPool();

    const oRs = await pool
      .request()
      .input("id", sql.Int, id)
      .query(`
        SELECT 
          o.*,
          u.name  AS name,
          u.email AS email
        FROM Orders o
        JOIN Users u ON u.id = o.user_id
        WHERE o.id=@id
      `);

    if (oRs.recordset.length === 0)
      return res.status(404).json({ message: "Không tìm thấy đơn hàng" });

    const order = oRs.recordset[0];

    if (req.user.role !== "admin" && order.user_id !== req.user.id)
      return res.status(403).json({ message: "Bạn không có quyền xem đơn này" });

    const itemsRs = await pool
      .request()
      .input("id", sql.Int, id)
      .query(`
        SELECT
          oi.product_id,
          p.name,
          oi.quantity,
          oi.unit_price,
          (oi.quantity * oi.unit_price) AS line_total
        FROM OrderItems oi
        JOIN Products p ON p.id = oi.product_id
        WHERE oi.order_id=@id
      `);

    res.status(200).json({
      order,
      items: itemsRs.recordset,
    });
  } catch (err) {
    console.error("❌ ORDER DETAIL ERROR:", err);
    res.status(500).json({ message: "Lỗi máy chủ" });
  }
});

/* ============================================================
   5) ADMIN CẬP NHẬT TRẠNG THÁI ĐƠN HÀNG
   ============================================================ */
/**
 * @swagger
 * /orders/{id}/status:
 *   put:
 *     summary: Admin cập nhật trạng thái đơn hàng
 *     tags: [Orders]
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
 *             $ref: '#/components/schemas/UpdateOrderStatusInput'
 *     responses:
 *       200:
 *         description: Cập nhật trạng thái thành công
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 message:
 *                   type: string
 *                 order:
 *                   $ref: '#/components/schemas/Order'
 *       400:
 *         description: Dữ liệu không hợp lệ
 *       401:
 *         description: Chưa đăng nhập
 *       403:
 *         description: Không phải admin
 *       404:
 *         description: Không tìm thấy đơn hàng
 *       500:
 *         description: Lỗi máy chủ
 */
router.put(
  "/:id/status",
  requireAuth,
  requireAdmin,
  [
    body("status").isIn([
      "pending",
      "paid",
      "shipped",
      "completed",
      "cancelled",
    ]),
  ],
  async (req, res) => {
    const id = Number(req.params.id);
    const errors = validationResult(req);

    if (!errors.isEmpty() || !id)
      return res.status(400).json({ message: "Dữ liệu không hợp lệ" });

    try {
      const pool = await getPool();

      const rs = await pool
        .request()
        .input("id", sql.Int, id)
        .input("status", sql.NVarChar(30), req.body.status)
        .query(`
          UPDATE Orders
          SET status=@status
          OUTPUT INSERTED.*
          WHERE id=@id
        `);

      if (rs.recordset.length === 0)
        return res.status(404).json({ message: "Không tìm thấy đơn hàng" });

      res.status(200).json({
        message: "Cập nhật trạng thái đơn hàng thành công",
        order: rs.recordset[0],
      });
    } catch (err) {
      console.error("❌ UPDATE STATUS ERROR:", err);
      res.status(500).json({ message: "Lỗi máy chủ" });
    }
  }
);

/* ============================================================
   5b) ADMIN CẬP NHẬT THÔNG TIN KHÁCH HÀNG TRONG ĐƠN
   ============================================================ */
/**
 * @swagger
 * /orders/{id}/customer:
 *   put:
 *     summary: Admin cập nhật thông tin khách hàng trong đơn
 *     tags: [Orders]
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
 *             $ref: '#/components/schemas/UpdateOrderCustomerInput'
 *     responses:
 *       200:
 *         description: Cập nhật thông tin khách hàng trong đơn thành công
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 message:
 *                   type: string
 *                 order:
 *                   $ref: '#/components/schemas/Order'
 *       400:
 *         description: Dữ liệu không hợp lệ hoặc không có trường nào để cập nhật
 *       401:
 *         description: Chưa đăng nhập
 *       403:
 *         description: Không phải admin
 *       404:
 *         description: Không tìm thấy đơn hàng
 *       500:
 *         description: Lỗi máy chủ
 */
router.put(
  "/:id/customer",
  requireAuth,
  requireAdmin,
  [
    body("fullname").optional().trim().notEmpty(),
    body("phone").optional().trim().notEmpty(),
    body("address").optional().trim().notEmpty(),
    body("note").optional().trim(),
  ],
  async (req, res) => {
    const id = Number(req.params.id);
    const errors = validationResult(req);

    if (!id || !errors.isEmpty()) {
      return res.status(400).json({ message: "Dữ liệu không hợp lệ" });
    }

    try {
      const pool = await getPool();
      const fields = [];
      const rq = pool.request().input("id", sql.Int, id);

      if (req.body.fullname !== undefined) {
        fields.push("fullname=@fullname");
        rq.input("fullname", sql.NVarChar(150), req.body.fullname);
      }
      if (req.body.phone !== undefined) {
        fields.push("phone=@phone");
        rq.input("phone", sql.NVarChar(20), req.body.phone);
      }
      if (req.body.address !== undefined) {
        fields.push("address=@address");
        rq.input("address", sql.NVarChar(255), req.body.address);
      }
      if (req.body.note !== undefined) {
        fields.push("note=@note");
        rq.input("note", sql.NVarChar(500), req.body.note);
      }

      if (fields.length === 0) {
        return res
          .status(400)
          .json({ message: "Không có trường nào để cập nhật" });
      }

      const rs = await rq.query(`
        UPDATE Orders
        SET ${fields.join(", ")}
        OUTPUT INSERTED.*
        WHERE id=@id
      `);

      if (rs.recordset.length === 0) {
        return res.status(404).json({ message: "Không tìm thấy đơn hàng" });
      }

      res.status(200).json({
        message: "Cập nhật thông tin khách hàng trong đơn thành công",
        order: rs.recordset[0],
      });
    } catch (err) {
      console.error("❌ UPDATE ORDER CUSTOMER ERROR:", err);
      res.status(500).json({ message: "Lỗi máy chủ" });
    }
  }
);

/* ============================================================
   6) EXPORT INVOICE PDF
   ============================================================ */
/**
 * @swagger
 * /orders/{id}/invoice:
 *   get:
 *     summary: Xuất hóa đơn PDF cho đơn hàng
 *     tags: [Orders]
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
 *         description: File PDF hóa đơn
 *         content:
 *           application/pdf:
 *             schema:
 *               type: string
 *               format: binary
 *       400:
 *         description: ID không hợp lệ
 *       401:
 *         description: Chưa đăng nhập
 *       403:
 *         description: Không có quyền
 *       404:
 *         description: Không tìm thấy đơn hàng
 *       500:
 *         description: Lỗi xuất PDF
 */
router.get("/:id/invoice", requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  if (!id) return res.status(400).json({ message: "ID không hợp lệ" });

  try {
    const pool = await getPool();

    const oRs = await pool
      .request()
      .input("id", sql.Int, id)
      .query(`
        SELECT 
          o.*,
          u.name  AS name,
          u.email AS email
        FROM Orders o
        JOIN Users u ON u.id = o.user_id
        WHERE o.id=@id
      `);

    if (oRs.recordset.length === 0)
      return res.status(404).json({ message: "Không tìm thấy đơn hàng" });

    const order = oRs.recordset[0];

    if (req.user.role !== "admin" && order.user_id !== req.user.id)
      return res.status(403).json({ message: "Không có quyền" });

    const itemsRs = await pool
      .request()
      .input("id", sql.Int, id)
      .query(`
        SELECT p.name, oi.quantity, oi.unit_price
        FROM OrderItems oi
        JOIN Products p ON p.id = oi.product_id
        WHERE oi.order_id=@id
      `);

    const items = itemsRs.recordset;

    const doc = new PDFDocument({ margin: 40 });

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename=invoice_${order.id}.pdf`
    );

    doc.pipe(res);

    doc.fontSize(20).text("HÓA ĐƠN THANH TOÁN", { align: "center" });
    doc.moveDown();

    doc.text(`Mã đơn: ${order.id}`);
    doc.text(`Tài khoản: ${order.name || ""} (${order.email || ""})`);
    if (order.fullname || order.phone || order.address) {
      doc.text(
        `Người nhận: ${order.fullname || ""} - ${
          order.phone || ""
        } - ${order.address || ""}`
      );
    }
    doc.text(
      `Ngày tạo: ${format(new Date(order.created_at), "dd/MM/yyyy HH:mm")}`
    );
    doc.text(`Trạng thái: ${order.status}`);

    doc.moveDown().fontSize(14).text("Chi tiết sản phẩm:");

    items.forEach((it) => {
      doc
        .fontSize(12)
        .text(
          `• ${it.name} — SL: ${it.quantity} — Giá: ${it.unit_price} đ — Thành tiền: ${
            it.quantity * it.unit_price
          } đ`
        );
    });

    doc.moveDown();
    doc.fontSize(16).text(`TỔNG TIỀN: ${order.total_price} đ`, {
      align: "right",
    });

    doc.end();
  } catch (err) {
    console.error("❌ EXPORT PDF ERROR:", err);
    res.status(500).json({ message: "Lỗi xuất PDF" });
  }
});

export default router;
