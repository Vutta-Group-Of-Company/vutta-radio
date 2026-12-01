'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { db } = require('../src/db');
const { hashPassword } = require('../src/utils/auth');

function readSecret(name, fallbackLength = 24) {
  if (process.env[name]) return process.env[name];
  return crypto.randomBytes(fallbackLength).toString('hex');
}

function main() {
  const adminUser = process.env.ADMIN_USERNAME || 'admin';
  const adminEmail = process.env.ADMIN_EMAIL || 'admin@vuttaradio.example';
  const adminPassword = process.env.ADMIN_PASSWORD || readSecret('ADMIN_PASSWORD');

  const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(adminUser);
  if (existing) {
    console.log(`Seed: user "${adminUser}" already exists, skipping creation.`);
  } else {
    db.prepare('INSERT INTO users (username, email, password_hash, role, display_name) VALUES (?, ?, ?, ?, ?)')
      .run(adminUser, adminEmail, hashPassword(adminPassword), 'super_admin', 'VUTTA Administrator');
    console.log(`Seed: created super admin "${adminUser}".`);
  }

  const hasRj = db.prepare("SELECT id FROM users WHERE role = 'rj' LIMIT 1").get();
  if (!hasRj) {
    const rjPass = process.env.RJ_PASSWORD || readSecret('RJ_PASSWORD');
    db.prepare('INSERT INTO users (username, email, password_hash, role, display_name) VALUES (?, ?, ?, ?, ?)')
      .run('rj.demo', 'rj@vuttaradio.example', hashPassword(rjPass), 'rj', 'Demo RJ');
    console.log('Seed: created demo RJ "rj.demo".');
  }

  const presenterCount = db.prepare('SELECT COUNT(*) AS c FROM presenters').get().c;
  if (presenterCount === 0) {
    db.prepare('INSERT INTO presenters (name, bio, shows, social_links) VALUES (?, ?, ?, ?)')
      .run('Demo RJ', 'Host of the demo evening show on VUTTA RADIO.', 'Evening Waves (Mon-Fri, 6-8 PM)', '{}');
    console.log('Seed: created demo presenter profile.');
  }

  const hasFallback = db.prepare('SELECT id FROM playlists WHERE is_fallback = 1').get();
  if (!hasFallback) {
    db.prepare("INSERT INTO playlists (name, slug, mode, crossfade_seconds, is_fallback) VALUES ('VUTTA Rotation', 'vutta-rotation', 'random', 2.0, 1)").run();
    console.log('Seed: created fallback playlist "VUTTA Rotation".');
  }

  const progCount = db.prepare('SELECT COUNT(*) AS c FROM programmes').get().c;
  if (progCount === 0) {
    const rj = db.prepare("SELECT id FROM users WHERE role = 'rj' LIMIT 1").get();
    const insert = db.prepare('INSERT INTO programmes (title, slug, description, language, host_rj_id) VALUES (?, ?, ?, ?, ?)');
    insert.run('Morning Awakening', 'morning-awakening', 'Start your day with uplifting Bengali classics and fresh hits.', 'Bengali', rj ? rj.id : null);
    insert.run('Evening Waves', 'evening-waves', 'Request-driven evening show with your favourite RJ.', 'Bengali', rj ? rj.id : null);
    insert.run('Bollywood Hour', 'bollywood-hour', 'The best of Hindi film music, every night.', 'Hindi', null);
    insert.run('English Top 20', 'english-top-20', 'Global chart-toppers and English favourites.', 'English', null);
    console.log('Seed: created 4 starter programmes.');
  }

  const scheduleCount = db.prepare('SELECT COUNT(*) AS c FROM schedule_slots').get().c;
  if (scheduleCount === 0) {
    const progs = db.prepare('SELECT id, slug FROM programmes').all();
    const bySlug = Object.fromEntries(progs.map((p) => [p.slug, p.id]));
    const fallback = db.prepare('SELECT id FROM playlists WHERE is_fallback = 1').get();
    const rj = db.prepare("SELECT id FROM users WHERE role = 'rj' LIMIT 1").get();
    const insert = db.prepare('INSERT INTO schedule_slots (programme_id, playlist_id, day_of_week, start_time, end_time, live_rj_id, is_live) VALUES (?, ?, ?, ?, ?, ?, ?)');
    for (let d = 1; d <= 5; d++) {
      insert.run(bySlug['morning-awakening'], fallback ? fallback.id : null, d, '07:00', '10:00', null, 0);
      insert.run(bySlug['bollywood-hour'], fallback ? fallback.id : null, d, '14:00', '15:00', null, 0);
      insert.run(bySlug['evening-waves'], fallback ? fallback.id : null, d, '18:00', '20:00', rj ? rj.id : null, 1);
      insert.run(bySlug['english-top-20'], fallback ? fallback.id : null, d, '21:00', '22:00', null, 0);
    }
    for (const d of [0, 6]) {
      insert.run(bySlug['morning-awakening'], fallback ? fallback.id : null, d, '08:00', '11:00', null, 0);
      insert.run(bySlug['bollywood-hour'], fallback ? fallback.id : null, d, '17:00', '19:00', null, 0);
    }
    console.log('Seed: created weekly schedule.');
  }

  const contentCount = db.prepare('SELECT COUNT(*) AS c FROM site_content').get().c;
  if (contentCount === 0) {
    const put = db.prepare('INSERT INTO site_content (page, section, content) VALUES (?, ?, ?)');
    put.run('about', 'story', 'VUTTA RADIO is a digital radio initiative of the VUTTA Group Of Company, built to connect Bengali-speaking listeners across India and the world with music, voices and stories. Our tagline says it all: Your Voice, Your Music, Your World.');
    put.run('about', 'mission', 'To give every listener a voice and every artist a stage — broadcasting Bengali, Hindi and English programmes 24/7 over the internet, free to air for everyone.');
    put.run('privacy', 'body', 'VUTTA RADIO respects your privacy. We collect only the minimum information needed to operate the station: anonymous listener counts, contact form messages you voluntarily send, and account data for staff members. We do not sell listener data. Contact form messages are stored securely and retained only as long as needed. For privacy questions, use the contact page.');
    put.run('terms', 'body', 'By using VUTTA RADIO you agree to use the service lawfully and respectfully. Streams are provided for personal, non-commercial listening. Programme schedules may change without notice. Comments and requests sent to the station must not contain unlawful or abusive content. VUTTA Group Of Company may update these terms at any time; continued use constitutes acceptance.');
    put.run('home', 'welcome', 'Tune in to VUTTA RADIO — Bengali, Hindi and English music, talk and shows, streaming around the clock.');
    console.log('Seed: created starter website content.');
  }

  const hasContactEmail = db.prepare("SELECT value FROM station_settings WHERE key = 'contact_email'").get();
  if (!hasContactEmail) {
    const set = db.prepare("INSERT INTO station_settings (key, value) VALUES (?, ?)");
    set.run('station_name', 'VUTTA RADIO');
    set.run('tagline', 'Your Voice, Your Music, Your World.');
    set.run('contact_email', 'hello@vuttaradio.example');
    set.run('address', 'Kolkata, West Bengal, India');
    console.log('Seed: created station settings.');
  }

  if (!process.env.ADMIN_PASSWORD) {
    const secretPath = path.join(__dirname, '..', 'data', '.bootstrap-admin-password');
    try {
      fs.writeFileSync(secretPath, adminPassword + '\n', { mode: 0o600 });
      console.log(`Seed: generated admin password written to ${secretPath} (chmod 600). Move it into your password manager and delete the file.`);
    } catch (e) {
      console.log('Seed: could not persist generated admin password to disk:', e.message);
    }
  }
  console.log('Seed complete.');
}

main();
