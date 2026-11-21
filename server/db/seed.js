require('dotenv').config();
const bcrypt = require('bcryptjs');
const pool = require('./pool');

async function seed() {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;
  const name = process.env.ADMIN_NAME?.trim() || 'EduTech Administrator';
  if (!email || !password || password.length < 12) {
    throw new Error('Set ADMIN_EMAIL and an ADMIN_PASSWORD of at least 12 characters before seeding.');
  }
  const existing = await pool.query('SELECT id FROM administrators WHERE email = $1', [email]);
  if (existing.rowCount) {
    console.log(`Administrator ${email} already exists; no changes made.`);
    return;
  }
  const passwordHash = await bcrypt.hash(password, 12);
  await pool.query(
    `INSERT INTO administrators(name,email,password_hash,role) VALUES($1,$2,$3,'superadmin')`,
    [name, email, passwordHash]
  );
  console.log(`Created initial administrator ${email}.`);
}

seed().catch((error) => {
  console.error('Database seed failed:', error.message);
  process.exitCode = 1;
}).finally(() => pool.end());
