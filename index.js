import express from 'express';
import cors from 'cors';
import { db, initDb } from './db.js';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import prismaRouter from './prismaRouter.js';
const JWT_SECRET = process.env.JWT_SECRET || 'dcdb-development-secret-change-in-production';
if (!process.env.DATABASE_URL)
    initDb();
const app = express();
const allowed = (process.env.CORS_ORIGINS || '*').split(',').map(s => s.trim());
app.use(cors({ origin: allowed.includes('*') ? true : (origin, cb) => cb(null, !origin || allowed.includes(origin)) }));
app.use(express.json());
if (process.env.DATABASE_URL)
    app.use('/api', prismaRouter);
function ensureLockedAccounts() {
    const fixed = [
        { email: 'admin@cowdungbank.in', password: 'Admin@2026', name: 'Operations Administrator', role: 'PLANT_ADMIN', phone: '', village: 'Bengaluru' },
        { email: 'driver1@cowdungbank.in', password: 'Driver@2026', name: 'Arjun K.', role: 'DRIVER', phone: '', village: 'Bengaluru' }
    ];
    for (const account of fixed) {
        const existing = db.prepare('SELECT id FROM users WHERE email=?').get(account.email);
        if (!existing)
            db.prepare(`INSERT INTO users (name,role,phone,village,lat,lng,email,password_hash,cattle_count,farm_size_acres,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(account.name, account.role, account.phone, account.village, 12.9716, 77.5946, account.email, bcrypt.hashSync(account.password, 12), 0, 0, new Date().toISOString());
        else
            db.prepare('UPDATE users SET password_hash=?, role=?, name=? WHERE id=?')
                .run(bcrypt.hashSync(account.password, 12), account.role, account.name, existing.id);
    }
}
if (!process.env.DATABASE_URL)
    ensureLockedAccounts();
const RADIUS_KM = 6371;
function haversine(a, b) {
    const rad = (n) => n * Math.PI / 180;
    const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
    const x = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * RADIUS_KM * Math.asin(Math.sqrt(x));
}
function evaluatePendingListings() {
    const pending = db.prepare(`SELECT bl.*, f.name farmer_name, f.village, f.cluster
    FROM biomass_listings bl JOIN farmers f ON f.id=bl.farmer_id
    WHERE bl.status='PENDING'`).all();
    const unassigned = new Set(pending.map(p => p.id));
    for (const seed of pending) {
        if (!unassigned.has(seed.id))
            continue;
        const component = [seed];
        unassigned.delete(seed.id);
        let changed = true;
        while (changed) {
            changed = false;
            for (const candidate of pending) {
                if (!unassigned.has(candidate.id))
                    continue;
                if (component.some(member => haversine(member, candidate) <= 10)) {
                    component.push(candidate);
                    unassigned.delete(candidate.id);
                    changed = true;
                }
            }
        }
        const centerLat = component.reduce((s, p) => s + p.lat, 0) / component.length;
        const centerLng = component.reduce((s, p) => s + p.lng, 0) / component.length;
        const total = component.reduce((s, p) => s + Number(p.quantity_kg), 0);
        const regionCounts = component.reduce((m, p) => { m[p.cluster] = (m[p.cluster] || 0) + 1; return m; }, {});
        const regionName = Object.entries(regionCounts).sort((a, b) => b[1] - a[1])[0][0];
        const threshold = Number(db.prepare('SELECT cluster_threshold_kg FROM plant_settings WHERE id=1').get()?.cluster_threshold_kg || 3000);
        let status = total >= threshold ? 'THRESHOLD_MET' : 'ACCUMULATING';
        const existingClusterId = component.map(p => p.cluster_id).find((id) => Number.isInteger(id) && id > 0);
        let clusterId;
        if (existingClusterId) {
            clusterId = Number(existingClusterId);
            const attached = db.prepare('SELECT SUM(quantity_kg) total FROM biomass_listings WHERE cluster_id=?').get(clusterId);
            const attachedTotal = Number(attached?.total || 0);
            const totalForCluster = attachedTotal + component.filter(p => !p.cluster_id).reduce((s, p) => s + Number(p.quantity_kg), 0);
            status = totalForCluster >= threshold ? 'THRESHOLD_MET' : 'ACCUMULATING';
            db.prepare(`UPDATE clusters SET center_lat=?, center_lng=?, total_quantity_kg=?, threshold_kg=?, status=? WHERE id=?`)
                .run(centerLat, centerLng, totalForCluster, threshold, status, clusterId);
        }
        else {
            const info = db.prepare(`INSERT INTO clusters
        (region_name,center_lat,center_lng,total_quantity_kg,threshold_kg,status)
        VALUES (?,?,?,?,?,?)`).run(regionName, centerLat, centerLng, total, threshold, status);
            clusterId = Number(info.lastInsertRowid);
        }
        const update = db.prepare("UPDATE biomass_listings SET cluster_id=?, status=? WHERE id=?");
        for (const listing of component)
            update.run(clusterId, total >= threshold ? 'CLUSTERED' : 'PENDING', listing.id);
        if (status === 'THRESHOLD_MET')
            optimizeCluster(clusterId);
    }
}
function optimizeCluster(clusterId) {
    const cluster = db.prepare('SELECT * FROM clusters WHERE id=?').get(clusterId);
    if (!cluster)
        throw new Error('Cluster not found');
    const listings = db.prepare(`SELECT bl.*, f.name farmer_name, f.village
    FROM biomass_listings bl JOIN farmers f ON f.id=bl.farmer_id
    WHERE bl.cluster_id=?`).all(clusterId);
    if (!listings.length)
        throw new Error('Cluster has no listings');
    const plants = db.prepare('SELECT * FROM plants').all();
    const depot = plants.sort((a, b) => haversine({ lat: cluster.center_lat, lng: cluster.center_lng }, a) - haversine({ lat: cluster.center_lat, lng: cluster.center_lng }, b))[0];
    if (!depot)
        throw new Error('No biogas plant depot available');
    let remaining = [...listings];
    const ordered = [];
    let current = { lat: depot.lat, lng: depot.lng };
    while (remaining.length) {
        remaining.sort((a, b) => haversine(current, a) - haversine(current, b));
        const next = remaining.shift();
        ordered.push(next);
        current = next;
    }
    function totalDistance(points) {
        let distance = haversine(depot, points[0] || depot);
        for (let i = 1; i < points.length; i++)
            distance += haversine(points[i - 1], points[i]);
        distance += haversine(points[points.length - 1] || depot, depot);
        return distance;
    }
    let routeDistance = totalDistance(ordered);
    for (let i = 0; i < ordered.length - 1; i++) {
        for (let k = i + 1; k < ordered.length; k++) {
            const candidate = [...ordered];
            const segment = candidate.slice(i, k + 1).reverse();
            candidate.splice(i, k - i + 1, ...segment);
            const candidateDistance = totalDistance(candidate);
            if (candidateDistance + 0.0001 < routeDistance) {
                ordered.splice(0, ordered.length, ...candidate);
                routeDistance = candidateDistance;
            }
        }
    }
    const individualRoundTrips = listings.reduce((sum, l) => sum + haversine(depot, l) * 2, 0);
    const fuelSavedLitres = Math.max(0, (individualRoundTrips - routeDistance) / 12);
    const costSavedInr = Math.round(fuelSavedLitres * 96);
    const routeJson = {
        depot: { id: depot.id, name: depot.name, lat: depot.lat, lng: depot.lng },
        stops: ordered.map((l, i) => ({ order: i + 1, listing_id: l.id, farmer_id: l.farmer_id, farmer_name: l.farmer_name, village: l.village, lat: l.lat, lng: l.lng, quantity_kg: l.quantity_kg, waste_type: l.waste_type })),
        return_depot: { lat: depot.lat, lng: depot.lng },
        total_route_distance_km: Number(routeDistance.toFixed(2)),
        individual_roundtrip_distance_km: Number(individualRoundTrips.toFixed(2)),
        estimated_fuel_saved_litres: Number(fuelSavedLitres.toFixed(2)),
        estimated_cost_saved_inr: costSavedInr,
        heuristic: 'Nearest-Neighbor + 2-opt TSP'
    };
    db.prepare("UPDATE clusters SET optimized_route_json=?, status='THRESHOLD_MET' WHERE id=?").run(JSON.stringify(routeJson), clusterId);
    db.prepare("UPDATE biomass_listings SET status='CLUSTERED' WHERE cluster_id=?").run(clusterId);
    return { cluster: db.prepare('SELECT * FROM clusters WHERE id=?').get(clusterId), route: routeJson };
}
app.get('/api/health', (_req, res) => res.json({ status: 'ok', service: 'Digital Cow Dung Bank', timestamp: new Date().toISOString() }));
app.post('/api/auth/switch-role', (req, res) => {
    const role = String(req.body.role || 'farmer').toUpperCase();
    const normalized = role === 'FARMER' || role === 'DRIVER' || role === 'PLANT_ADMIN' ? role : (String(req.body.role).toLowerCase() === 'operator' ? 'DRIVER' : String(req.body.role).toLowerCase() === 'admin' ? 'PLANT_ADMIN' : 'FARMER');
    if (!['FARMER', 'DRIVER', 'PLANT_ADMIN'].includes(normalized))
        return res.status(400).json({ error: 'Invalid role' });
    res.json({ role: normalized, displayName: normalized === 'PLANT_ADMIN' ? 'Operations Admin' : normalized === 'DRIVER' ? 'Route Operator' : 'Lakshmi Gowda', permissions: normalized === 'FARMER' ? ['view', 'request'] : ['view', 'update', 'request'] });
});
app.get('/api/users', requireAuth, requireRole('PLANT_ADMIN'), (_req, res) => res.json(db.prepare('SELECT id,name,email,role,phone,village,lat,lng,cattle_count,farm_size_acres,wallet_balance,slurry_credits_kg,farmer_id,created_at FROM users ORDER BY id').all()));
app.post('/api/users', requireAuth, requireRole('PLANT_ADMIN'), (req, res) => {
    const name = String(req.body.name || '').trim(), village = String(req.body.village || '').trim();
    const phone = String(req.body.phone || ''), lat = Number(req.body.lat), lng = Number(req.body.lng);
    const role = String(req.body.role || 'FARMER').toUpperCase();
    if (!name || !village || !Number.isFinite(lat) || !Number.isFinite(lng))
        return res.status(400).json({ error: 'name, village, lat and lng are required' });
    if (!['FARMER', 'DRIVER', 'PLANT_ADMIN'].includes(role))
        return res.status(400).json({ error: 'Invalid role' });
    const info = db.prepare(`INSERT INTO users (name,role,phone,village,lat,lng,wallet_balance,slurry_credits_kg)
    VALUES (?,?,?,?,?,?,0,0)`).run(name, role, phone, village, lat, lng);
    const existingFarmer = db.prepare('SELECT id FROM farmers WHERE name=? AND village=?').get(name, village);
    if (role === 'FARMER' && !existingFarmer) {
        db.prepare(`INSERT INTO farmers (name,village,cluster,lat,lng,herd_size,phone,status,role,wallet_balance,slurry_credits_kg)
      VALUES (?,?,?,?,?,0,?,'active','FARMER',0,0)`).run(name, village, 'New Farmer Cluster', lat, lng, phone);
    }
    res.status(201).json(db.prepare('SELECT * FROM users WHERE id=?').get(info.lastInsertRowid));
});
app.get('/api/farmers', (_req, res) => res.json(db.prepare('SELECT * FROM farmers ORDER BY id').all()));
app.get('/api/listings', (_req, res) => {
    res.json(db.prepare(`SELECT bl.*, f.name farmer_name, f.village, f.cluster
    FROM biomass_listings bl JOIN farmers f ON f.id=bl.farmer_id ORDER BY bl.id DESC`).all());
});
app.post('/api/listings', requireAuth, (req, res) => {
    const authPayload = req.auth;
    const user = db.prepare('SELECT * FROM users WHERE id=?').get(Number(authPayload.sub));
    if (!user || user.role !== 'FARMER')
        return res.status(403).json({ error: 'Only farmers can create biomass listings' });
    let farmerId = Number(user.farmer_id || 0);
    if (!farmerId) {
        const farmer = db.prepare('SELECT id FROM farmers WHERE name=? AND village=?').get(user.name, user.village);
        if (farmer)
            farmerId = Number(farmer.id);
    }
    if (!farmerId)
        return res.status(400).json({ error: 'Farmer profile is not linked to this account' });
    const wasteType = String(req.body.waste_type || 'COW_DUNG').toUpperCase();
    const quantity = Number(req.body.quantity_kg);
    if (!Number.isFinite(quantity) || quantity <= 0)
        return res.status(400).json({ error: 'A positive quantity_kg is required' });
    if (!['COW_DUNG', 'CROP_RESIDUE'].includes(wasteType))
        return res.status(400).json({ error: 'Invalid waste_type' });
    const farmer = db.prepare('SELECT * FROM farmers WHERE id=?').get(farmerId);
    if (!farmer)
        return res.status(404).json({ error: 'Farmer not found' });
    const lat = Number(req.body.lat ?? farmer.lat), lng = Number(req.body.lng ?? farmer.lng);
    const info = db.prepare(`INSERT INTO biomass_listings
    (farmer_id,waste_type,quantity_kg,lat,lng,status,created_at)
    VALUES (?,?,?,?,?,'PENDING',?)`).run(farmerId, wasteType, quantity, lat, lng, new Date().toISOString());
    evaluatePendingListings();
    const listing = db.prepare(`SELECT bl.*, f.name farmer_name, f.village FROM biomass_listings bl JOIN farmers f ON f.id=bl.farmer_id WHERE bl.id=?`).get(info.lastInsertRowid);
    res.status(201).json(listing);
});
app.get('/api/biomass', (_req, res) => {
    res.json(db.prepare(`SELECT bl.id, bl.farmer_id, bl.quantity_kg available_kg, bl.waste_type, bl.status,
    bl.created_at listed_at, f.name farmer_name, f.village, f.cluster, f.lat, f.lng
    FROM biomass_listings bl JOIN farmers f ON f.id=bl.farmer_id ORDER BY bl.id`).all());
});
app.get('/api/clusters', (_req, res) => {
    const rows = db.prepare('SELECT * FROM clusters ORDER BY id').all().map(c => ({ ...c, optimized_route: c.optimized_route_json ? JSON.parse(c.optimized_route_json) : null, optimized_route_json: undefined }));
    res.json(rows);
});
app.post('/api/clusters/:id/optimize', requireAuth, requireRole('DRIVER', 'PLANT_ADMIN'), (req, res) => {
    try {
        res.json(optimizeCluster(Number(req.params.id)));
    }
    catch (e) {
        res.status(400).json({ error: e.message });
    }
});
app.patch('/api/listings/:id/pickup', requireAuth, requireRole('DRIVER', 'PLANT_ADMIN'), (req, res) => {
    const id = Number(req.params.id);
    const weight = Number(req.body.actual_weight_kg);
    if (!Number.isFinite(weight) || weight <= 0)
        return res.status(400).json({ error: 'A positive actual_weight_kg is required' });
    const listing = db.prepare('SELECT id FROM biomass_listings WHERE id=?').get(id);
    if (!listing)
        return res.status(404).json({ error: 'Listing not found' });
    db.prepare("UPDATE biomass_listings SET status='PICKED_UP', actual_weight_kg=?, picked_up_at=? WHERE id=?")
        .run(weight, new Date().toISOString(), id);
    res.json(db.prepare('SELECT * FROM biomass_listings WHERE id=?').get(id));
});
app.post('/api/clusters/:id/complete', requireAuth, requireRole('DRIVER', 'PLANT_ADMIN'), (req, res) => {
    const clusterId = Number(req.params.id);
    const cluster = db.prepare('SELECT * FROM clusters WHERE id=?').get(clusterId);
    if (!cluster)
        return res.status(404).json({ error: 'Cluster not found' });
    if (cluster.status === 'COMPLETED')
        return res.status(409).json({ error: 'Cluster already completed' });
    const listings = db.prepare(`SELECT bl.*, f.name FROM biomass_listings bl JOIN farmers f ON f.id=bl.farmer_id WHERE bl.cluster_id=?`).all(clusterId);
    if (!listings.length)
        return res.status(400).json({ error: 'Cluster has no listings' });
    const settings = db.prepare('SELECT * FROM plant_settings WHERE id=1').get();
    db.exec('BEGIN');
    try {
        let total = 0, biogas = 0, slurry = 0;
        const credits = [];
        const credit = db.prepare('UPDATE farmers SET wallet_balance=wallet_balance+?, slurry_credits_kg=slurry_credits_kg+? WHERE id=?');
        const collected = db.prepare("UPDATE biomass_listings SET status='COLLECTED' WHERE id=?");
        for (const listing of listings) {
            const weight = Number(listing.actual_weight_kg || listing.quantity_kg);
            const rate = listing.waste_type === 'CROP_RESIDUE' ? Number(settings.crop_residue_payout_per_kg) : Number(settings.cow_dung_payout_per_kg);
            const slurryCredit = weight * 0.4, walletCredit = weight * rate;
            credit.run(walletCredit, slurryCredit, listing.farmer_id);
            collected.run(listing.id);
            total += weight;
            biogas += weight * 0.05;
            slurry += slurryCredit;
            credits.push({ listing_id: listing.id, farmer_id: listing.farmer_id, wallet_credit_inr: Number(walletCredit.toFixed(2)), slurry_credit_kg: Number(slurryCredit.toFixed(2)) });
        }
        let route = null;
        if (cluster.optimized_route_json)
            route = JSON.parse(cluster.optimized_route_json);
        const depotName = route?.depot?.name;
        const plant = depotName ? db.prepare('SELECT * FROM plants WHERE name=?').get(depotName) : db.prepare('SELECT * FROM plants ORDER BY id LIMIT 1').get();
        if (plant) {
            const metric = db.prepare('SELECT * FROM plant_metrics WHERE plant_name=?').get(plant.name);
            if (metric)
                db.prepare(`UPDATE plant_metrics SET total_biomass_processed_kg=total_biomass_processed_kg+?,
        biogas_generated_m3=biogas_generated_m3+?, bio_slurry_available_kg=bio_slurry_available_kg+? WHERE id=?`).run(total, biogas, slurry, metric.id);
            else
                db.prepare(`INSERT INTO plant_metrics (plant_name,total_biomass_processed_kg,biogas_generated_m3,bio_slurry_available_kg)
        VALUES (?,?,?,?)`).run(plant.name, total, biogas, slurry);
        }
        db.prepare("UPDATE clusters SET status='COMPLETED' WHERE id=?").run(clusterId);
        db.exec('COMMIT');
        res.json({ cluster_id: clusterId, status: 'COMPLETED', collected_biomass_kg: Number(total.toFixed(2)), biogas_generated_m3: Number(biogas.toFixed(2)), bio_slurry_added_kg: Number(slurry.toFixed(2)), credits_applied: credits });
    }
    catch (error) {
        db.exec('ROLLBACK');
        res.status(500).json({ error: error.message || 'Atomic delivery failed' });
    }
});
app.get('/api/slurry-requests', (_req, res) => {
    res.json(db.prepare('SELECT * FROM slurry_requests ORDER BY id DESC').all());
});
app.post('/api/slurry-requests', requireAuth, requireRole('FARMER'), (req, res) => {
    const payload = req.auth;
    const user = db.prepare('SELECT * FROM users WHERE id=?').get(Number(payload.sub));
    if (!user)
        return res.status(401).json({ error: 'Session user not found' });
    const quantity = Number(req.body.quantity_kg);
    const purpose = String(req.body.purpose || 'Crop nutrition').trim();
    if (!Number.isFinite(quantity) || quantity <= 0)
        return res.status(400).json({ error: 'A positive quantity_kg is required' });
    if (quantity > Number(user.slurry_credits_kg || 0))
        return res.status(400).json({ error: 'Requested quantity exceeds available slurry credits' });
    const info = db.prepare(`INSERT INTO slurry_requests (requester,village,quantity_kg,purpose,status,requested_at,farmer_id)
    VALUES (?,?,?,?,?, ?,?)`).run(user.name, user.village, quantity, purpose, 'REQUESTED', new Date().toISOString(), user.farmer_id || null);
    res.status(201).json(db.prepare('SELECT * FROM slurry_requests WHERE id=?').get(info.lastInsertRowid));
});
app.patch('/api/slurry-requests/:id/deliver', requireAuth, requireRole('PLANT_ADMIN'), (req, res) => {
    const id = Number(req.params.id);
    const request = db.prepare('SELECT * FROM slurry_requests WHERE id=?').get(id);
    if (!request)
        return res.status(404).json({ error: 'Slurry request not found' });
    db.exec('BEGIN');
    try {
        if (request.farmer_id) {
            db.prepare('UPDATE farmers SET slurry_credits_kg=MAX(0,slurry_credits_kg-?) WHERE id=?').run(request.quantity_kg, request.farmer_id);
            db.prepare('UPDATE users SET slurry_credits_kg=MAX(0,slurry_credits_kg-?) WHERE farmer_id=?').run(request.quantity_kg, request.farmer_id);
        }
        db.prepare(`UPDATE slurry_requests SET status='FULFILLED' WHERE id=?`).run(id);
        db.exec('COMMIT');
        res.json(db.prepare('SELECT * FROM slurry_requests WHERE id=?').get(id));
    }
    catch (error) {
        db.exec('ROLLBACK');
        res.status(500).json({ error: error.message || 'Slurry delivery failed' });
    }
});
app.patch('/api/pickups/:id/status', (req, res) => {
    const id = Number(req.params.id), status = String(req.body.status || 'Scheduled');
    const result = db.prepare('UPDATE biomass SET status=? WHERE id=?').run(status, id);
    const listing = db.prepare('UPDATE biomass_listings SET status=? WHERE id=?').run(status === 'Collected' ? 'COLLECTED' : status === 'Scheduled' ? 'DISPATCHED' : status, id);
    res.json({ id, status, updated: result.changes > 0 || listing.changes > 0 });
});
app.get('/api/routes', (req, res) => {
    const routes = db.prepare('SELECT r.*, p.name plant_name FROM routes r JOIN plants p ON p.id=r.plant_id').all().map((r) => ({ ...r, sequence: JSON.parse(r.sequence_json) }));
    res.json(routes);
});
app.post('/api/routes/optimize', (req, res) => {
    const clusterName = String(req.body.cluster || 'North Bengaluru');
    const cluster = db.prepare('SELECT * FROM clusters WHERE region_name=? ORDER BY id DESC').get(clusterName);
    if (cluster)
        return res.json(optimizeCluster(cluster.id).route);
    const candidates = db.prepare('SELECT id,name,village,lat,lng FROM farmers WHERE cluster=?').all(clusterName);
    res.json({ cluster: clusterName, stops: candidates, estimatedDistanceKm: Number((candidates.length * 7.4).toFixed(1)), estimatedLoadKg: candidates.length * 470, method: 'Nearest-neighbor seed optimization' });
});
app.get('/api/plants', (req, res) => res.json({ plants: db.prepare('SELECT * FROM plants').all(), metrics: db.prepare('SELECT * FROM plant_metrics').all(), slurry: db.prepare('SELECT status,SUM(quantity_kg) kg FROM slurry_requests GROUP BY status').all() }));
app.get('/api/plant-metrics', (_req, res) => res.json(db.prepare('SELECT * FROM plant_metrics').all()));
app.get('/api/plant/settings', (_req, res) => res.json(db.prepare('SELECT * FROM plant_settings WHERE id=1').get()));
app.patch('/api/plant/settings', requireAuth, requireRole('PLANT_ADMIN'), (req, res) => {
    const threshold = req.body.cluster_threshold_kg === undefined ? null : Number(req.body.cluster_threshold_kg);
    const cow = req.body.cow_dung_payout_per_kg === undefined ? null : Number(req.body.cow_dung_payout_per_kg);
    const crop = req.body.crop_residue_payout_per_kg === undefined ? null : Number(req.body.crop_residue_payout_per_kg);
    const current = db.prepare('SELECT * FROM plant_settings WHERE id=1').get();
    const next = { threshold: threshold !== null && threshold > 0 ? threshold : Number(current.cluster_threshold_kg), cow: cow !== null && cow >= 0 ? cow : Number(current.cow_dung_payout_per_kg), crop: crop !== null && crop >= 0 ? crop : Number(current.crop_residue_payout_per_kg) };
    db.prepare('UPDATE plant_settings SET cluster_threshold_kg=?,cow_dung_payout_per_kg=?,crop_residue_payout_per_kg=? WHERE id=1').run(next.threshold, next.cow, next.crop);
    db.prepare("UPDATE clusters SET threshold_kg=? WHERE status!='COMPLETED'").run(next.threshold);
    res.json(db.prepare('SELECT * FROM plant_settings WHERE id=1').get());
});
app.post('/api/plant/simulate', requireAuth, requireRole('PLANT_ADMIN'), (req, res) => {
    const biomass = Number(req.body.biomass_kg || 1250);
    if (!Number.isFinite(biomass) || biomass <= 0)
        return res.status(400).json({ error: 'biomass_kg must be positive' });
    const gas = biomass * 0.05, slurry = biomass * 0.4;
    const metric = db.prepare('SELECT * FROM plant_metrics ORDER BY id DESC LIMIT 1').get();
    const lastMonth = db.prepare('SELECT SUM(quantity_kg) sm, waste_type FROM biomass_listings WHERE status="COLLECTED" AND created_at>=datetime("now","-30 days") GROUP BY waste_type').all();
    const lastWeek = db.prepare('SELECT SUM(quantity_kg) sm, waste_type FROM biomass_listings WHERE status="COLLECTED" AND created_at>=datetime("now","-7 days") GROUP BY waste_type').all();
    const today = db.prepare('SELECT SUM(quantity_kg) sm, waste_type FROM biomass_listings WHERE status="COLLECTED" AND created_at>=date("now") GROUP BY waste_type').all();
    const response = {
        estimatedBiogasVolumeM3: gas,
        estimatedSlurryKg: slurry,
        plantMetrics: metric,
        lastMonthCollectedBiomassKg: lastMonth.reduce((s, r) => s + r.sm, 0),
        lastMonthBiomassBreakdown: lastMonth.reduce((m, r) => ({ ...m, [r.waste_type]: r.sm }), {}),
        lastWeekCollectedBiomassKg: lastWeek.reduce((s, r) => s + r.sm, 0),
        lastWeekBiomassBreakdown: lastWeek.reduce((m, r) => ({ ...m, [r.waste_type]: r.sm }), {}),
        todayCollectedBiomassKg: today.reduce((s, r) => s + r.sm, 0),
        todayBiomassBreakdown: today.reduce((m, r) => ({ ...m, [r.waste_type]: r.sm }), {}),
        simulationInput: { biomass_kg: biomass },
        simulationOutput: { biogas_volume_m3: gas, slurry_kg: slurry }
    };
    res.json(response);
});
app.post('/api/auth/register', (req, res) => {
    const { name, email, password, phone, village, cattle_count, farm_size_acres, lat, lng } = req.body;
    const normalizedEmail = String(email || '').trim().toLowerCase();
    if (!name || !normalizedEmail || !password || !village)
        return res.status(400).json({ error: 'Name, email, password and village are required' });
    if (String(password).length < 8)
        return res.status(400).json({ error: 'Password must be at least 8 characters' });
    if (db.prepare('SELECT id FROM users WHERE email=?').get(normalizedEmail))
        return res.status(409).json({ error: 'Email is already registered' });
    const latitude = Number(lat), longitude = Number(lng);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude))
        return res.status(400).json({ error: 'Valid GPS coordinates are required' });
    db.exec('BEGIN');
    try {
        const hash = bcrypt.hashSync(String(password), 12), createdAt = new Date().toISOString();
        const info = db.prepare(`INSERT INTO users (name,role,phone,village,lat,lng,email,password_hash,cattle_count,farm_size_acres,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
            .run(String(name).trim(), 'FARMER', phone || '', String(village).trim(), latitude, longitude, normalizedEmail, hash, Number(cattle_count || 0), Number(farm_size_acres || 0), createdAt);
        const newUserId = Number(info.lastInsertRowid);
        const farmerInfo = db.prepare(`INSERT INTO farmers (name,village,cluster,lat,lng,herd_size,phone,status,role,user_id) VALUES (?,?,?,?,?,?,?,?,?,?)`)
            .run(String(name).trim(), String(village).trim(), 'New Farmer Cluster', latitude, longitude, Number(cattle_count || 0), phone || '', 'active', 'FARMER', newUserId);
        const farmerId = Number(farmerInfo.lastInsertRowid);
        db.prepare('UPDATE users SET farmer_id=? WHERE id=?').run(farmerId, newUserId);
        const user = db.prepare('SELECT * FROM users WHERE id=?').get(newUserId);
        db.exec('COMMIT');
        const token = jwt.sign({ sub: user.id, email: user.email, role: user.role }, JWT_SECRET, { expiresIn: '7d' });
        res.status(201).json({ token, user: { id: user.id, name: user.name, email: user.email, role: user.role, phone: user.phone, village: user.village, lat: user.lat, lng: user.lng, cattle_count: user.cattle_count, farm_size_acres: user.farm_size_acres, wallet_balance: user.wallet_balance, slurry_credits_kg: user.slurry_credits_kg, farmer_id: user.farmer_id, created_at: user.created_at } });
    }
    catch (error) {
        db.exec('ROLLBACK');
        res.status(500).json({ error: error.message || 'Registration failed' });
    }
});
app.post('/api/auth/login', (req, res) => {
    const email = String(req.body.email || '').trim().toLowerCase(), password = String(req.body.password || '');
    const user = db.prepare('SELECT * FROM users WHERE email=?').get(email);
    if (!user || !user.password_hash || !bcrypt.compareSync(password, user.password_hash))
        return res.status(401).json({ error: 'Invalid email or password' });
    const token = jwt.sign({ sub: user.id, email: user.email, role: user.role }, JWT_SECRET, { expiresIn: '7d' });
    res.json({ token, user: { id: user.id, name: user.name, email: user.email, role: user.role, phone: user.phone, village: user.village, lat: user.lat, lng: user.lng, cattle_count: user.cattle_count, farm_size_acres: user.farm_size_acres, wallet_balance: user.wallet_balance, slurry_credits_kg: user.slurry_credits_kg, farmer_id: user.farmer_id, created_at: user.created_at } });
});
function requireAuth(req, res, next) {
    const header = String(req.headers.authorization || ''), token = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!token)
        return res.status(401).json({ error: 'Authentication required' });
    try {
        req.auth = jwt.verify(token, JWT_SECRET);
        next();
    }
    catch {
        return res.status(401).json({ error: 'Invalid or expired session' });
    }
}
app.get('/api/auth/me', requireAuth, (req, res) => {
    const payload = req.auth;
    const user = db.prepare('SELECT * FROM users WHERE id=?').get(Number(payload.sub));
    if (!user)
        return res.status(401).json({ error: 'Session user not found' });
    res.json({ id: user.id, name: user.name, email: user.email, role: user.role, phone: user.phone, village: user.village, lat: user.lat, lng: user.lng, cattle_count: user.cattle_count, farm_size_acres: user.farm_size_acres, wallet_balance: user.wallet_balance, slurry_credits_kg: user.slurry_credits_kg, farmer_id: user.farmer_id, created_at: user.created_at });
});
function requireRole(...roles) {
    return (req, res, next) => {
        if (!req.auth)
            return res.status(401).json({ error: 'Authentication required' });
        const payload = req.auth;
        const user = db.prepare('SELECT role FROM users WHERE id=?').get(Number(payload.sub));
        if (!user || !roles.includes(user.role))
            return res.status(403).json({ error: 'You do not have permission for this action' });
        next();
    };
}
app.post('/api/auth/drivers', requireAuth, requireRole('PLANT_ADMIN'), (req, res) => {
    const name = String(req.body.name || '').trim();
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const phone = String(req.body.phone || '').trim();
    const village = String(req.body.village || 'Bengaluru').trim();
    if (!name || !email || password.length < 8)
        return res.status(400).json({ error: 'Name, email and an 8-character password are required' });
    if (db.prepare('SELECT id FROM users WHERE email=?').get(email))
        return res.status(409).json({ error: 'Email is already assigned' });
    const createdAt = new Date().toISOString();
    const info = db.prepare(`INSERT INTO users (name,role,phone,village,lat,lng,email,password_hash,cattle_count,farm_size_acres,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
        .run(name, 'DRIVER', phone, village, 12.9716, 77.5946, email, bcrypt.hashSync(password, 12), 0, 0, createdAt);
    const user = db.prepare('SELECT * FROM users WHERE id=?').get(info.lastInsertRowid);
    res.status(201).json({ id: user.id, name: user.name, email: user.email, role: user.role, phone: user.phone, village: user.village, created_at: user.created_at });
});
app.use((err, req, res, next) => {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
});
const PORT = process.env.PORT ? Number(process.env.PORT) : 4000;
if (!process.env.VERCEL)
    app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
export default app;
