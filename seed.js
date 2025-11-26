// seed.js
import dotenv from 'dotenv';
import bcrypt from 'bcrypt';
import { getPool, sql } from './config/db.js';
dotenv.config();

async function seedAdmin() {
  const email = process.env.DEFAULT_ADMIN_EMAIL;
  const password = process.env.DEFAULT_ADMIN_PASSWORD;
  if (!email || !password) {
    console.error('Missing DEFAULT_ADMIN_EMAIL or DEFAULT_ADMIN_PASSWORD in .env');
    process.exit(1);
  }

  const hash = await bcrypt.hash(password, 10);

  const pool = await getPool();

  const exists = await pool
    .request()
    .input('email', sql.NVarChar(255), email)
    .query(`SELECT id FROM Users WHERE email = @email`);

  if (exists.recordset.length > 0) {
    console.log('Admin already exists.');
    process.exit(0);
  }

  const inserted = await pool
    .request()
    .input('name', sql.NVarChar(120), 'Admin')
    .input('email', sql.NVarChar(255), email)
    .input('password_hash', sql.NVarChar(200), hash)
    .input('role', sql.NVarChar(20), 'admin')
    .query(`
      INSERT INTO Users (name, email, password_hash, role)
      OUTPUT INSERTED.id, INSERTED.email, INSERTED.role
      VALUES (@name, @email, @password_hash, @role)
    `);

  console.log('Seeded admin:', inserted.recordset[0]);
  process.exit(0);
}

seedAdmin().catch(e => {
  console.error(e);
  process.exit(1);
});
