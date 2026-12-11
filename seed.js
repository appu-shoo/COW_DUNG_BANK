import { db, initDb } from './db.js';
initDb();
const existingUserCount = Number(db.prepare('SELECT COUNT(*) count FROM users').get().count);
const existingFarmerCount = Number(db.prepare('SELECT COUNT(*) count FROM farmers').get().count);
if (existingUserCount > 0 || existingFarmerCount > 0) {
    console.log('Seed skipped: existing live data detected.');
    process.exit(0);
}
const farmers = [
    ['Lakshmi Gowda', 'Devanahalli', 'North Bengaluru', 13.2467, 77.7069, 18, '9876501101'], ['Ravi Kumar', 'Nelamangala', 'North Bengaluru', 13.0991, 77.3974, 24, '9876501102'], ['Suma Patil', 'Yelahanka', 'North Bengaluru', 13.1007, 77.5963, 14, '9876501103'], ['Manjunath R', 'Chikkaballapur', 'North Bengaluru', 13.4355, 77.7279, 20, '9876501104'], ['Bhavya Shetty', 'Bagalur', 'North Bengaluru', 13.1478, 77.6711, 16, '9876501105'],
    ['Kiran Reddy', 'Anekal', 'South Bengaluru', 12.7110, 77.6950, 22, '9876502101'], ['Radha N', 'Sarjapura', 'South Bengaluru', 12.8613, 77.7861, 19, '9876502102'], ['Mahesh Gowda', 'Bannerghatta', 'South Bengaluru', 12.8001, 77.5779, 28, '9876502103'], ['Geetha P', 'Kanakapura', 'South Bengaluru', 12.5465, 77.4197, 17, '9876502104'], ['Nagesh H', 'Attibele', 'South Bengaluru', 12.7785, 77.7638, 21, '9876502105'],
    ['Veeresh Naik', 'Hoskote', 'East Bengaluru', 13.0707, 77.7981, 25, '9876503101'], ['Anitha M', 'Whitefield', 'East Bengaluru', 12.9698, 77.7499, 13, '9876503102'], ['Prakash S', 'Malur', 'East Bengaluru', 13.0037, 77.9426, 23, '9876503103'], ['Shreya Rao', 'Devanagundi', 'East Bengaluru', 13.0878, 77.8342, 15, '9876503104'], ['Basavaraj K', 'Varthur', 'East Bengaluru', 12.9400, 77.7395, 27, '9876503105']
];
db.exec(`DELETE FROM sqlite_sequence; DELETE FROM biomass_listings; DELETE FROM clusters; DELETE FROM plant_metrics;
  DELETE FROM biomass; DELETE FROM routes; DELETE FROM slurry_requests;
  DELETE FROM users; DELETE FROM farmers; DELETE FROM plants;`);
const farmerInsert = db.prepare('INSERT INTO farmers (name,village,cluster,lat,lng,herd_size,phone,status) VALUES (?,?,?,?,?,?,?,?)');
farmers.forEach((f, i) => farmerInsert.run(f[0], f[1], f[2], f[3], f[4], f[5], f[6], i % 7 === 0 ? 'needs_pickup' : 'active'));
const plants = db.prepare('INSERT INTO plants (name,lat,lng,capacity_tpd,processing_tpd,gas_output_m3,slurry_kg,status) VALUES (?,?,?,?,?,?,?,?)');
plants.run('Bengaluru North Biogas Plant', 13.1986, 77.7066, 12, 8.6, 4100, 18240, 'Operational');
plants.run('Hoskote Circular Energy Plant', 13.0743, 77.7978, 10, 7.2, 3450, 12680, 'Operational');
const biomass = db.prepare('INSERT INTO biomass (farmer_id,available_kg,moisture_percent,quality,status,listed_at) VALUES (?,?,?,?,?,?)');
farmers.forEach((_, i) => biomass.run(i + 1, 420 + ((i * 137) % 680), 38 + (i % 9), i % 4 === 0 ? 'Premium' : i % 3 === 0 ? 'Good' : 'Standard', i % 5 === 0 ? 'Scheduled' : 'Available', new Date(Date.now() - i * 86400000).toISOString()));
const routes = db.prepare('INSERT INTO routes (name,cluster,plant_id,vehicle,distance_km,load_kg,status,sequence_json) VALUES (?,?,?,?,?,?,?,?)');
routes.run('North Milk Run A', 'North Bengaluru', 1, 'KA 03 HA 2841', 42.8, 2480, 'In progress', '[1,2,4,5,3]');
routes.run('South Collection Loop', 'South Bengaluru', 1, 'KA 05 LF 7712', 36.4, 2190, 'Scheduled', '[6,7,9,8,10]');
routes.run('East Corridor 7', 'East Bengaluru', 2, 'KA 53 MV 4068', 31.7, 1960, 'In progress', '[11,13,15,14,12]');
const slurry = db.prepare('INSERT INTO slurry_requests (requester,village,quantity_kg,purpose,status,requested_at) VALUES (?,?,?,?,?,?)');
[
    ['Green Acres Farm', 'Nelamangala', 800, 'Organic rice cultivation', 'Approved', '2026-12-09T08:30:00Z'],
    ['Hoysala Horticulture', 'Kanakapura', 1200, 'Vegetable beds', 'Pending', '2026-12-09T10:15:00Z'],
    ['Varthur Panchayat', 'Varthur', 500, 'Community garden', 'Fulfilled', '2026-12-08T14:20:00Z'],
    ['Surya Agro Nursery', 'Hoskote', 650, 'Nursery saplings', 'Approved', '2026-12-10T06:45:00Z']
].forEach(row => slurry.run(...row));
const userInsert = db.prepare('INSERT INTO users (name,role,phone,village,lat,lng,wallet_balance,slurry_credits_kg) VALUES (?,?,?,?,?,?,?,?)');
for (let i = 0; i < farmers.length; i++) {
    const f = farmers[i];
    userInsert.run(f[0], 'FARMER', f[6], f[1], f[3], f[4], i * 125, i * 40);
}
const listingInsert = db.prepare(`INSERT INTO biomass_listings
  (farmer_id,waste_type,quantity_kg,lat,lng,status,created_at)
  VALUES (?,?,?,?,?,?,?)`);
for (let i = 0; i < farmers.length; i++) {
    const f = farmers[i];
    listingInsert.run(i + 1, i % 3 === 0 ? 'CROP_RESIDUE' : 'COW_DUNG', 420 + ((i * 137) % 680), f[3], f[4], i < 6 ? 'PENDING' : 'PENDING', new Date(Date.now() - i * 86400000).toISOString());
}
const north = db.prepare('INSERT INTO clusters (region_name,center_lat,center_lng,total_quantity_kg,threshold_kg,status,optimized_route_json) VALUES (?,?,?,?,?,?,?)');
const northResult = north.run('North Bengaluru', 13.1505, 77.6238, 3180, 3000, 'THRESHOLD_MET', null);
const northClusterId = Number(northResult.lastInsertRowid);
db.prepare("UPDATE biomass_listings SET cluster_id=?, status='CLUSTERED' WHERE farmer_id<=5").run(northClusterId);
const southId = Number(db.prepare(`INSERT INTO clusters
  (region_name,center_lat,center_lng,total_quantity_kg,threshold_kg,status)
  VALUES ('South Bengaluru',12.7595,77.6482,2800,3000,'ACCUMULATING')`).run().lastInsertRowid);
db.prepare("UPDATE biomass_listings SET cluster_id=? WHERE farmer_id>=6 AND farmer_id<=10").run(southId);
const eastId = Number(db.prepare(`INSERT INTO clusters
  (region_name,center_lat,center_lng,total_quantity_kg,threshold_kg,status)
  VALUES ('East Bengaluru',13.0272,77.8090,3520,3000,'THRESHOLD_MET')`).run().lastInsertRowid);
db.prepare("UPDATE biomass_listings SET cluster_id=?, status='CLUSTERED' WHERE farmer_id>=11").run(eastId);
const metrics = db.prepare(`INSERT INTO plant_metrics
  (plant_name,total_biomass_processed_kg,biogas_generated_m3,digester_temp_c,digester_ph,bio_slurry_available_kg,active_uptime_percent)
  VALUES (?,?,?,?,?,?,?)`);
metrics.run('Bengaluru North Biogas Plant', 18420, 921, 38.4, 7.1, 18240, 99.2);
metrics.run('Hoskote Circular Energy Plant', 12650, 632.5, 37.8, 7.3, 12680, 98.7);
console.log('Seeded 15 farmers, 3 clusters, 2 plants, 3 routes, and slurry inventory.');
