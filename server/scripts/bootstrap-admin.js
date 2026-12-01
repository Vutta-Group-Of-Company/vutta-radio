'use strict';

const crypto = require('crypto');
const readline = require('readline');
const { db } = require('../src/db');
const { hashPassword } = require('../src/utils/auth');

function ask(rl, q) {
  return new Promise((resolve) => rl.question(q, (a) => resolve(a.trim())));
}

async function main() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  console.log('VUTTA RADIO — bootstrap a Super Administrator account');
  const username = (await ask(rl, 'Username: ')) || 'admin';
  const emailAddr = (await ask(rl, 'Email: ')) || `${username}@vuttaradio.example`;
  const displayName = (await ask(rl, 'Display name: ')) || 'VUTTA Administrator';
  let password = await ask(rl, 'Password (min 10 chars, letters+numbers, blank = generate): ');
  rl.close();

  if (!password) {
    password = crypto.randomBytes(12).toString('base64url');
    console.log(`Generated password: ${password}`);
  }
  if (password.length < 10 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    console.error('Password must be at least 10 characters and contain letters and numbers.');
    process.exit(1);
  }
  const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
  if (existing) {
    db.prepare("UPDATE users SET password_hash = ?, role = 'super_admin', is_active = 1, updated_at = datetime('now') WHERE id = ?")
      .run(hashPassword(password), existing.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(existing.id);
    console.log(`Updated existing user "${username}" to super admin.`);
  } else {
    db.prepare('INSERT INTO users (username, email, password_hash, role, display_name) VALUES (?, ?, ?, ?, ?)')
      .run(username, emailAddr, hashPassword(password), 'super_admin', displayName);
    console.log(`Created super admin "${username}".`);
  }
  console.log('Done. Store the password securely; it is not shown again.');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
