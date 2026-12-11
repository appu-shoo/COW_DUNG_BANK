import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import fs from 'node:fs';
import dotenv from 'dotenv';
const cwdEnv = path.resolve(process.cwd(), '.env');
const parentEnv = path.resolve(process.cwd(), '..', '.env');
dotenv.config({ path: fs.existsSync(cwdEnv) ? cwdEnv : parentEnv });
const dbPath = process.env.DATABASE_URL || process.env.VERCEL
    ? ':memory:'
    : process.env.DATABASE_PATH || path.resolve(process.cwd(), 'data', 'cow-bank.sqlite');
if (dbPath !== ':memory:')
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
export const db = new DatabaseSync(dbPath);
export function initDb() {
    db.exec(`
    CREATE TABLE IF NOT EXISTS farmers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      village TEXT NOT NULL,
      cluster TEXT NOT NULL,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      herd_size INTEGER NOT NULL,
      phone TEXT,
      status TEXT DEFAULT 'active',
      role TEXT DEFAULT 'FARMER',
      wallet_balance REAL NOT NULL DEFAULT 0,
      slurry_credits_kg REAL NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS biomass (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      farmer_id INTEGER NOT NULL,
      available_kg REAL NOT NULL,
      moisture_percent REAL NOT NULL,
      quality TEXT NOT NULL,
      status TEXT NOT NULL,
      listed_at TEXT NOT NULL,
      FOREIGN KEY(farmer_id) REFERENCES farmers(id)
    );
    CREATE TABLE IF NOT EXISTS plants (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      capacity_tpd REAL NOT NULL,
      processing_tpd REAL NOT NULL,
      gas_output_m3 REAL NOT NULL,
      slurry_kg REAL NOT NULL,
      status TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS routes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      cluster TEXT NOT NULL,
      plant_id INTEGER NOT NULL,
      vehicle TEXT NOT NULL,
      distance_km REAL NOT NULL,
      load_kg REAL NOT NULL,
      status TEXT NOT NULL,
      sequence_json TEXT NOT NULL,
      FOREIGN KEY(plant_id) REFERENCES plants(id)
    );
    CREATE TABLE IF NOT EXISTS slurry_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      requester TEXT NOT NULL,
      village TEXT NOT NULL,
      quantity_kg REAL NOT NULL,
      purpose TEXT NOT NULL,
      status TEXT NOT NULL,
      requested_at TEXT NOT NULL,
      farmer_id INTEGER,
      FOREIGN KEY(farmer_id) REFERENCES farmers(id)
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('FARMER','DRIVER','PLANT_ADMIN')),
      phone TEXT,
      village TEXT,
      lat REAL,
      lng REAL,
      wallet_balance REAL NOT NULL DEFAULT 0,
      slurry_credits_kg REAL NOT NULL DEFAULT 0,
      email TEXT,
      password_hash TEXT,
      cattle_count INTEGER NOT NULL DEFAULT 0,
      farm_size_acres REAL NOT NULL DEFAULT 0,
      farmer_id INTEGER,
      created_at TEXT
    );
    CREATE TABLE IF NOT EXISTS biomass_listings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      farmer_id INTEGER NOT NULL,
      waste_type TEXT NOT NULL CHECK(waste_type IN ('COW_DUNG','CROP_RESIDUE')),
      quantity_kg REAL NOT NULL,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','CLUSTERED','DISPATCHED','PICKED_UP','COLLECTED')),
      cluster_id INTEGER,
      created_at TEXT NOT NULL,
      actual_weight_kg REAL,
      picked_up_at TEXT,
      FOREIGN KEY(farmer_id) REFERENCES farmers(id),
      FOREIGN KEY(cluster_id) REFERENCES clusters(id)
    );
    CREATE TABLE IF NOT EXISTS clusters (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      region_name TEXT NOT NULL,
      center_lat REAL NOT NULL,
      center_lng REAL NOT NULL,
      total_quantity_kg REAL NOT NULL DEFAULT 0,
      threshold_kg REAL NOT NULL DEFAULT 3000,
      status TEXT NOT NULL DEFAULT 'ACCUMULATING' CHECK(status IN ('ACCUMULATING','THRESHOLD_MET','IN_TRANSIT','COMPLETED')),
      optimized_route_json TEXT
    );
    CREATE TABLE IF NOT EXISTS plant_metrics (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      plant_name TEXT NOT NULL,
      total_biomass_processed_kg REAL NOT NULL DEFAULT 0,
      biogas_generated_m3 REAL NOT NULL DEFAULT 0,
      digester_temp_c REAL NOT NULL DEFAULT 38,
      digester_ph REAL NOT NULL DEFAULT 7.2,
      bio_slurry_available_kg REAL NOT NULL DEFAULT 0,
      active_uptime_percent REAL NOT NULL DEFAULT 98
    );
    CREATE TABLE IF NOT EXISTS plant_settings (
      id INTEGER PRIMARY KEY CHECK(id=1),
      cluster_threshold_kg REAL NOT NULL DEFAULT 3000,
      cow_dung_payout_per_kg REAL NOT NULL DEFAULT 2.5,
      crop_residue_payout_per_kg REAL NOT NULL DEFAULT 1.8
    );
    INSERT OR IGNORE INTO plant_settings (id) VALUES (1);
  `);
    const columns = (table) => db.prepare(`PRAGMA table_info(${table})`).all();
    const names = new Set(columns('farmers').map(c => c.name));
    if (!names.has('role'))
        db.exec("ALTER TABLE farmers ADD COLUMN role TEXT DEFAULT 'FARMER'");
    if (!names.has('wallet_balance'))
        db.exec('ALTER TABLE farmers ADD COLUMN wallet_balance REAL NOT NULL DEFAULT 0');
    if (!names.has('slurry_credits_kg'))
        db.exec('ALTER TABLE farmers ADD COLUMN slurry_credits_kg REAL NOT NULL DEFAULT 0');
    if (!names.has('user_id'))
        db.exec('ALTER TABLE farmers ADD COLUMN user_id INTEGER');
    const slurryNames = new Set(columns('slurry_requests').map(c => c.name));
    if (!slurryNames.has('farmer_id'))
        db.exec('ALTER TABLE slurry_requests ADD COLUMN farmer_id INTEGER');
    const listingDefinition = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='biomass_listings'").get();
    if (listingDefinition?.sql && !listingDefinition.sql.includes('PICKED_UP')) {
        db.exec(`PRAGMA foreign_keys=OFF;
      ALTER TABLE biomass_listings RENAME TO biomass_listings_legacy;
      CREATE TABLE biomass_listings (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        farmer_id INTEGER NOT NULL,
        waste_type TEXT NOT NULL CHECK(waste_type IN ('COW_DUNG','CROP_RESIDUE')),
        quantity_kg REAL NOT NULL,
        lat REAL NOT NULL,
        lng REAL NOT NULL,
        status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','CLUSTERED','DISPATCHED','PICKED_UP','COLLECTED')),
        cluster_id INTEGER,
        created_at TEXT NOT NULL,
        actual_weight_kg REAL,
        picked_up_at TEXT,
        FOREIGN KEY(farmer_id) REFERENCES farmers(id),
        FOREIGN KEY(cluster_id) REFERENCES clusters(id)
      );
      INSERT INTO biomass_listings (id,farmer_id,waste_type,quantity_kg,lat,lng,status,cluster_id,created_at)
        SELECT id,farmer_id,waste_type,quantity_kg,lat,lng,status,cluster_id,created_at FROM biomass_listings_legacy;
      DROP TABLE biomass_listings_legacy;
      PRAGMA foreign_keys=ON;`);
    }
    const userColumns = new Set(columns('users').map(c => c.name));
    if (!userColumns.has('email'))
        db.exec('ALTER TABLE users ADD COLUMN email TEXT');
    if (!userColumns.has('password_hash'))
        db.exec('ALTER TABLE users ADD COLUMN password_hash TEXT');
    if (!userColumns.has('cattle_count'))
        db.exec('ALTER TABLE users ADD COLUMN cattle_count INTEGER NOT NULL DEFAULT 0');
    if (!userColumns.has('farm_size_acres'))
        db.exec('ALTER TABLE users ADD COLUMN farm_size_acres REAL NOT NULL DEFAULT 0');
    if (!userColumns.has('created_at'))
        db.exec('ALTER TABLE users ADD COLUMN created_at TEXT');
    if (!userColumns.has('farmer_id'))
        db.exec('ALTER TABLE users ADD COLUMN farmer_id INTEGER');
    db.exec('CREATE UNIQUE INDEX IF NOT EXISTS users_email_unique ON users(email)');
}
