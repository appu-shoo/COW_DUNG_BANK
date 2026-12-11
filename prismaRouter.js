import 'dotenv/config';
import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { PrismaClient, Role, WasteType, ListingStatus, ClusterStatus } from '@prisma/client';
if (!process.env.DATABASE_URL)
    throw new Error('DATABASE_URL must be configured');
if (process.env.VERCEL && !process.env.JWT_SECRET)
    throw new Error('JWT_SECRET must be configured in Vercel environment variables');
const prisma = new PrismaClient();
const router = express.Router();
const JWT_SECRET = process.env.JWT_SECRET || 'dcdb-development-secret-change-in-production';
let seedPromise = null;
async function ensureSeeded() {
    if (seedPromise)
        return seedPromise;
    seedPromise = seedIfEmpty();
    try {
        await seedPromise;
    }
    catch (error) {
        seedPromise = null;
        throw error;
    }
}
async function seedIfEmpty() {
    if (await prisma.user.count() > 0)
        return;
    await prisma.plantSettings.upsert({
        where: { id: 1 },
        update: {},
        create: { id: 1 }
    });
    await prisma.plant.createMany({
        data: [
            { name: 'Bengaluru North Biogas Plant', lat: 13.1986, lng: 77.7066, capacityTpd: 12, processingTpd: 8.6, gasOutputM3: 4100, slurryKg: 18240, status: 'Operational' },
            { name: 'Hoskote Circular Energy Plant', lat: 13.0743, lng: 77.7981, capacityTpd: 10, processingTpd: 7.2, gasOutputM3: 3450, slurryKg: 12680, status: 'Operational' }
        ]
    });
    await prisma.plantMetric.createMany({
        data: [
            { plantName: 'Bengaluru North Biogas Plant', totalBiomassProcessedKg: 18420, biogasGeneratedM3: 921, digesterTempC: 38.4, digesterPh: 7.1, bioSlurryAvailableKg: 18240, activeUptimePercent: 99.2 },
            { plantName: 'Hoskote Circular Energy Plant', totalBiomassProcessedKg: 12650, biogasGeneratedM3: 632.5, digesterTempC: 37.8, digesterPh: 7.3, bioSlurryAvailableKg: 12680, activeUptimePercent: 98.7 }
        ]
    });
    const plants = await prisma.plant.findMany({ orderBy: { id: 'asc' } });
    await prisma.route.createMany({
        data: [
            { name: 'North Milk Run A', cluster: 'North Bengaluru', plantId: plants[0].id, vehicle: 'KA 03 HA 2841', distanceKm: 42.8, loadKg: 2480, status: 'In progress', sequenceJson: '[1,2,4,5,3]' },
            { name: 'South Collection Loop', cluster: 'South Bengaluru', plantId: plants[0].id, vehicle: 'KA 05 LF 7712', distanceKm: 36.4, loadKg: 2190, status: 'Scheduled', sequenceJson: '[6,7,9,8,10]' },
            { name: 'East Corridor 7', cluster: 'East Bengaluru', plantId: plants[1].id, vehicle: 'KA 53 MV 4068', distanceKm: 31.7, loadKg: 1960, status: 'In progress', sequenceJson: '[11,13,15,14,12]' }
        ]
    });
    const farmers = [
        ['Lakshmi Gowda', 'Devanahalli', 'North Bengaluru', 13.2467, 77.7069, 18, '9876501101'],
        ['Ravi Kumar', 'Nelamangala', 'North Bengaluru', 13.0991, 77.3974, 24, '9876501102'],
        ['Suma Patil', 'Yelahanka', 'North Bengaluru', 13.1007, 77.5963, 14, '9876501103'],
        ['Manjunath R', 'Chikkaballapur', 'North Bengaluru', 13.4355, 77.7279, 20, '9876501104'],
        ['Bhavya Shetty', 'Bagalur', 'North Bengaluru', 13.1478, 77.6711, 16, '9876501105'],
        ['Kiran Reddy', 'Anekal', 'South Bengaluru', 12.7110, 77.6950, 22, '9876502101'],
        ['Radha N', 'Sarjapura', 'South Bengaluru', 12.8613, 77.7861, 19, '9876502102'],
        ['Mahesh Gowda', 'Bannerghatta', 'South Bengaluru', 12.8001, 77.5779, 28, '9876502103'],
        ['Geetha P', 'Kanakapura', 'South Bengaluru', 12.5465, 77.4197, 17, '9876502104'],
        ['Nagesh H', 'Attibele', 'South Bengaluru', 12.7785, 77.7638, 21, '9876502105'],
        ['Veeresh Naik', 'Hoskote', 'East Bengaluru', 13.0707, 77.7981, 25, '9876503101'],
        ['Anitha M', 'Whitefield', 'East Bengaluru', 12.9698, 77.7499, 13, '9876503102'],
        ['Prakash S', 'Malur', 'East Bengaluru', 13.0037, 77.9426, 23, '9876503103'],
        ['Shreya Rao', 'Devanagundi', 'East Bengaluru', 13.0878, 77.8342, 15, '9876503104'],
        ['Basavaraj K', 'Varthur', 'East Bengaluru', 12.9400, 77.7395, 27, '9876503105']
    ];
    for (let i = 0; i < farmers.length; i++) {
        const f = farmers[i];
        const farmer = await prisma.farmer.create({
            data: { name: f[0], village: f[1], cluster: f[2], lat: f[3], lng: f[4], herdSize: f[5], phone: f[6], role: Role.FARMER, walletBalance: i * 125, slurryCreditsKg: i * 40 }
        });
        const email = `farmer${i + 1}@cowdungbank.in`;
        await prisma.user.create({
            data: { name: f[0], email, passwordHash: bcrypt.hashSync(`Farmer@${2026 + i}`, 12), role: Role.FARMER, phone: f[6], village: f[1], lat: f[3], lng: f[4], walletBalance: i * 125, slurryCreditsKg: i * 40, cattleCount: f[5], farmSizeAcres: 2.5 + i * 0.4, farmerId: farmer.id }
        });
    }
    await prisma.user.create({ data: { name: 'Operations Administrator', email: 'admin@cowdungbank.in', passwordHash: bcrypt.hashSync('Admin@2026', 12), role: Role.PLANT_ADMIN, village: 'Bengaluru', lat: 12.9716, lng: 77.5946 } });
    await prisma.user.create({ data: { name: 'Arjun K.', email: 'driver1@cowdungbank.in', passwordHash: bcrypt.hashSync('Driver@2026', 12), role: Role.DRIVER, village: 'Bengaluru', lat: 12.9716, lng: 77.5946 } });
    const allFarmers = await prisma.farmer.findMany({ orderBy: { id: 'asc' } });
    await prisma.biomassListing.createMany({
        data: allFarmers.map((f, i) => ({
            farmerId: f.id,
            wasteType: i % 3 === 0 ? WasteType.CROP_RESIDUE : WasteType.COW_DUNG,
            quantityKg: 420 + ((i * 137) % 680),
            lat: f.lat,
            lng: f.lng,
            status: ListingStatus.PENDING
        }))
    });
    const north = await prisma.cluster.create({ data: { regionName: 'North Bengaluru', centerLat: 13.1505, centerLng: 77.6238, totalQuantityKg: 3180, thresholdKg: 3000, status: ClusterStatus.THRESHOLD_MET } });
    const south = await prisma.cluster.create({ data: { regionName: 'South Bengaluru', centerLat: 12.7595, centerLng: 77.6482, totalQuantityKg: 2800, thresholdKg: 3000, status: ClusterStatus.ACCUMULATING } });
    const east = await prisma.cluster.create({ data: { regionName: 'East Bengaluru', centerLat: 13.0272, centerLng: 77.8090, totalQuantityKg: 3520, thresholdKg: 3000, status: ClusterStatus.THRESHOLD_MET } });
    await prisma.biomassListing.updateMany({ where: { farmerId: { in: allFarmers.slice(0, 5).map(f => f.id) } }, data: { clusterId: north.id, status: ListingStatus.CLUSTERED } });
    await prisma.biomassListing.updateMany({ where: { farmerId: { in: allFarmers.slice(5, 10).map(f => f.id) } }, data: { clusterId: south.id } });
    await prisma.biomassListing.updateMany({ where: { farmerId: { in: allFarmers.slice(10).map(f => f.id) } }, data: { clusterId: east.id, status: ListingStatus.CLUSTERED } });
    await prisma.slurryRequest.createMany({
        data: [
            { requester: 'Green Acres Farm', village: 'Nelamangala', quantityKg: 800, purpose: 'Organic rice cultivation', status: 'Approved' },
            { requester: 'Hoysala Horticulture', village: 'Kanakapura', quantityKg: 1200, purpose: 'Vegetable beds', status: 'Pending' }
        ]
    });
}
export { ensureSeeded };
router.use(async (_req, _res, next) => {
    try {
        await ensureSeeded();
        next();
    }
    catch (error) {
        next(error);
    }
});
function publicUser(user) {
    return { id: user.id, name: user.name, email: user.email, role: user.role, phone: user.phone, village: user.village, lat: user.lat, lng: user.lng, cattle_count: user.cattleCount, farm_size_acres: user.farmSizeAcres, wallet_balance: user.walletBalance, slurry_credits_kg: user.slurryCreditsKg, farmer_id: user.farmerId, created_at: user.createdAt };
}
function requireAuth(req, res, next) {
    const header = String(req.headers.authorization || '');
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!token)
        return res.status(401).json({ error: 'Authentication required' });
    try {
        req.auth = jwt.verify(token, JWT_SECRET);
        next();
    }
    catch {
        res.status(401).json({ error: 'Invalid or expired session' });
    }
}
function requireRole(...roles) {
    return async (req, res, next) => {
        const payload = req.auth;
        const user = await prisma.user.findUnique({ where: { id: Number(payload.sub) } });
        if (!user || !roles.includes(user.role))
            return res.status(403).json({ error: 'You do not have permission for this action' });
        req.user = user;
        next();
    };
}
function haversine(a, b) {
    const radians = (value) => value * Math.PI / 180;
    const dLat = radians(b.lat - a.lat);
    const dLng = radians(b.lng - a.lng);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(radians(a.lat)) * Math.cos(radians(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 6371 * 2 * Math.asin(Math.sqrt(h));
}
async function optimizeCluster(clusterId) {
    const cluster = await prisma.cluster.findUnique({ where: { id: clusterId } });
    if (!cluster)
        throw new Error('Cluster not found');
    const listings = await prisma.biomassListing.findMany({
        where: { clusterId, status: { not: ListingStatus.COLLECTED } },
        include: { farmer: true }
    });
    if (!listings.length)
        throw new Error('Cluster has no active listings');
    const plants = await prisma.plant.findMany();
    const clusterCenter = { lat: cluster.centerLat, lng: cluster.centerLng };
    const depot = plants.sort((a, b) => haversine(clusterCenter, a) - haversine(clusterCenter, b))[0];
    if (!depot)
        throw new Error('No biogas plant depot available');
    const ordered = [];
    const remaining = [...listings];
    let current = depot;
    while (remaining.length) {
        remaining.sort((a, b) => haversine(current, a) - haversine(current, b));
        const next = remaining.shift();
        ordered.push(next);
        current = next;
    }
    const routeDistance = (stops) => {
        if (!stops.length)
            return 0;
        let distance = haversine(depot, stops[0]);
        for (let i = 1; i < stops.length; i++)
            distance += haversine(stops[i - 1], stops[i]);
        return distance + haversine(stops[stops.length - 1], depot);
    };
    let bestDistance = routeDistance(ordered);
    for (let start = 0; start < ordered.length - 1; start++) {
        for (let end = start + 1; end < ordered.length; end++) {
            const candidate = [...ordered];
            candidate.splice(start, end - start + 1, ...candidate.slice(start, end + 1).reverse());
            const candidateDistance = routeDistance(candidate);
            if (candidateDistance + 0.0001 < bestDistance) {
                ordered.splice(0, ordered.length, ...candidate);
                bestDistance = candidateDistance;
            }
        }
    }
    const individualRoundTrips = listings.reduce((sum, listing) => sum + 2 * haversine(depot, listing), 0);
    const fuelSavedLitres = Math.max(0, (individualRoundTrips - bestDistance) / 12);
    const route = {
        depot: { id: depot.id, name: depot.name, lat: depot.lat, lng: depot.lng },
        stops: ordered.map((listing, index) => ({
            order: index + 1,
            listing_id: listing.id,
            farmer_id: listing.farmerId,
            farmer_name: listing.farmer.name,
            village: listing.farmer.village,
            lat: listing.lat,
            lng: listing.lng,
            quantity_kg: listing.quantityKg,
            waste_type: listing.wasteType
        })),
        return_depot: { lat: depot.lat, lng: depot.lng },
        total_route_distance_km: Number(bestDistance.toFixed(2)),
        individual_roundtrip_distance_km: Number(individualRoundTrips.toFixed(2)),
        estimated_fuel_saved_litres: Number(fuelSavedLitres.toFixed(2)),
        estimated_cost_saved_inr: Math.round(fuelSavedLitres * 96),
        heuristic: 'Nearest-Neighbor + 2-opt TSP'
    };
    const updated = await prisma.cluster.update({
        where: { id: clusterId },
        data: { optimizedRouteJson: JSON.stringify(route), status: ClusterStatus.THRESHOLD_MET }
    });
    return { cluster: updated, route };
}
async function evaluatePendingListings() {
    const pending = await prisma.biomassListing.findMany({
        where: { status: ListingStatus.PENDING },
        include: { farmer: true },
        orderBy: { id: 'asc' }
    });
    const unassigned = new Set(pending.map(listing => listing.id));
    const settings = await prisma.plantSettings.findUnique({ where: { id: 1 } });
    const threshold = settings?.clusterThresholdKg ?? 3000;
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
        const existingClusterId = component.find(listing => listing.clusterId)?.clusterId;
        const centerLat = component.reduce((sum, listing) => sum + listing.lat, 0) / component.length;
        const centerLng = component.reduce((sum, listing) => sum + listing.lng, 0) / component.length;
        const total = component.reduce((sum, listing) => sum + listing.quantityKg, 0);
        const regionCounts = new Map();
        for (const listing of component)
            regionCounts.set(listing.farmer.cluster, (regionCounts.get(listing.farmer.cluster) || 0) + 1);
        const regionName = [...regionCounts].sort((a, b) => b[1] - a[1])[0][0];
        const allClusterListings = existingClusterId
            ? await prisma.biomassListing.findMany({ where: { clusterId: existingClusterId, status: { not: ListingStatus.COLLECTED } } })
            : [];
        const totalForCluster = existingClusterId
            ? allClusterListings.reduce((sum, listing) => sum + listing.quantityKg, 0) + component.filter(listing => listing.clusterId !== existingClusterId).reduce((sum, listing) => sum + listing.quantityKg, 0)
            : total;
        const status = totalForCluster >= threshold ? ClusterStatus.THRESHOLD_MET : ClusterStatus.ACCUMULATING;
        const cluster = existingClusterId
            ? await prisma.cluster.update({ where: { id: existingClusterId }, data: { centerLat, centerLng, totalQuantityKg: totalForCluster, thresholdKg: threshold, status } })
            : await prisma.cluster.create({ data: { regionName, centerLat, centerLng, totalQuantityKg: totalForCluster, thresholdKg: threshold, status } });
        await prisma.biomassListing.updateMany({
            where: { id: { in: component.map(listing => listing.id) } },
            data: { clusterId: cluster.id, status: status === ClusterStatus.THRESHOLD_MET ? ListingStatus.CLUSTERED : ListingStatus.PENDING }
        });
        if (status === ClusterStatus.THRESHOLD_MET)
            await optimizeCluster(cluster.id);
    }
}
router.get('/health', (_req, res) => res.json({ status: 'ok', service: 'Digital Cow Dung Bank', timestamp: new Date().toISOString() }));
router.post('/auth/register', async (req, res) => {
    const name = String(req.body.name || '').trim();
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const village = String(req.body.village || '').trim();
    if (!name || !email || !password || !village)
        return res.status(400).json({ error: 'Name, email, password and village are required' });
    if (password.length < 8)
        return res.status(400).json({ error: 'Password must be at least 8 characters' });
    if (await prisma.user.findUnique({ where: { email } }))
        return res.status(409).json({ error: 'Email is already registered' });
    const lat = Number(req.body.lat), lng = Number(req.body.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng))
        return res.status(400).json({ error: 'Valid GPS coordinates are required' });
    try {
        const result = await prisma.$transaction(async (tx) => {
            const farmer = await tx.farmer.create({ data: { name, village, cluster: 'New Farmer Cluster', lat, lng, herdSize: Number(req.body.cattle_count || 0), phone: req.body.phone || '', role: Role.FARMER } });
            const user = await tx.user.create({ data: { name, email, passwordHash: bcrypt.hashSync(password, 12), role: Role.FARMER, phone: req.body.phone || '', village, lat, lng, cattleCount: Number(req.body.cattle_count || 0), farmSizeAcres: Number(req.body.farm_size_acres || 0), farmerId: farmer.id } });
            return user;
        });
        const token = jwt.sign({ sub: result.id, email: result.email, role: result.role }, JWT_SECRET, { expiresIn: '7d' });
        res.status(201).json({ token, user: publicUser(result) });
    }
    catch (error) {
        res.status(500).json({ error: error.message || 'Registration failed' });
    }
});
router.post('/auth/login', async (req, res) => {
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user || !bcrypt.compareSync(password, user.passwordHash))
        return res.status(401).json({ error: 'Invalid email or password' });
    const token = jwt.sign({ sub: user.id, email: user.email, role: user.role }, JWT_SECRET, { expiresIn: '7d' });
    res.json({ token, user: publicUser(user) });
});
router.get('/auth/me', requireAuth, async (req, res) => {
    const payload = req.auth;
    const user = await prisma.user.findUnique({ where: { id: Number(payload.sub) } });
    if (!user)
        return res.status(401).json({ error: 'Session user not found' });
    res.json(publicUser(user));
});
router.post('/auth/drivers', requireAuth, requireRole(Role.PLANT_ADMIN), async (req, res) => {
    const name = String(req.body.name || '').trim();
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    if (!name || !email || password.length < 8)
        return res.status(400).json({ error: 'Name, email and an 8-character password are required' });
    if (await prisma.user.findUnique({ where: { email } }))
        return res.status(409).json({ error: 'Email is already assigned' });
    const user = await prisma.user.create({ data: { name, email, passwordHash: bcrypt.hashSync(password, 12), role: Role.DRIVER, phone: req.body.phone || '', village: req.body.village || 'Bengaluru', lat: 12.9716, lng: 77.5946 } });
    res.status(201).json(publicUser(user));
});
router.get('/farmers', async (_req, res) => {
    const rows = await prisma.farmer.findMany({ orderBy: { id: 'asc' } });
    res.json(rows.map(f => ({ id: f.id, name: f.name, village: f.village, cluster: f.cluster, lat: f.lat, lng: f.lng, herd_size: f.herdSize, phone: f.phone, status: f.status, wallet_balance: f.walletBalance, slurry_credits_kg: f.slurryCreditsKg })));
});
router.get('/listings', async (_req, res) => {
    const rows = await prisma.biomassListing.findMany({ include: { farmer: true }, orderBy: { id: 'desc' } });
    res.json(rows.map(l => ({ id: l.id, farmer_id: l.farmerId, waste_type: l.wasteType, quantity_kg: l.quantityKg, lat: l.lat, lng: l.lng, status: l.status, cluster_id: l.clusterId, created_at: l.createdAt, farmer_name: l.farmer.name, village: l.farmer.village })));
});
router.post('/listings', requireAuth, requireRole(Role.FARMER), async (req, res) => {
    const quantity = Number(req.body.quantity_kg);
    const wasteType = String(req.body.waste_type || 'COW_DUNG').toUpperCase();
    if (!Number.isFinite(quantity) || quantity <= 0)
        return res.status(400).json({ error: 'A positive quantity_kg is required' });
    if (!Object.values(WasteType).includes(wasteType))
        return res.status(400).json({ error: 'Invalid waste_type' });
    if (!req.user.farmerId)
        return res.status(400).json({ error: 'Farmer account is missing its farmer profile' });
    const lat = Number(req.body.lat ?? req.user.lat ?? 12.9716);
    const lng = Number(req.body.lng ?? req.user.lng ?? 77.5946);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180)
        return res.status(400).json({ error: 'Valid latitude and longitude are required' });
    const listing = await prisma.biomassListing.create({ data: { farmerId: req.user.farmerId, wasteType, quantityKg: quantity, lat, lng, status: ListingStatus.PENDING } });
    await evaluatePendingListings();
    const created = await prisma.biomassListing.findUnique({ where: { id: listing.id }, include: { farmer: true } });
    res.status(201).json({
        id: created.id,
        farmer_id: created.farmerId,
        waste_type: created.wasteType,
        quantity_kg: created.quantityKg,
        lat: created.lat,
        lng: created.lng,
        status: created.status,
        cluster_id: created.clusterId,
        created_at: created.createdAt,
        farmer_name: created.farmer.name,
        village: created.farmer.village
    });
});
router.get('/biomass', async (_req, res) => {
    const rows = await prisma.biomassListing.findMany({ include: { farmer: true }, orderBy: { id: 'asc' } });
    res.json(rows.map(l => ({ id: l.id, farmer_id: l.farmerId, available_kg: l.quantityKg, waste_type: l.wasteType, status: l.status, listed_at: l.createdAt, farmer_name: l.farmer.name, village: l.farmer.village, cluster: l.farmer.cluster, lat: l.lat, lng: l.lng })));
});
router.get('/clusters', async (_req, res) => {
    const rows = await prisma.cluster.findMany({ orderBy: { id: 'asc' } });
    res.json(rows.map(c => ({ id: c.id, region_name: c.regionName, center_lat: c.centerLat, center_lng: c.centerLng, total_quantity_kg: c.totalQuantityKg, threshold_kg: c.thresholdKg, status: c.status, optimized_route: c.optimizedRouteJson ? JSON.parse(c.optimizedRouteJson) : null })));
});
router.post('/clusters/:id/optimize', requireAuth, requireRole(Role.DRIVER, Role.PLANT_ADMIN), async (req, res) => {
    try {
        res.json(await optimizeCluster(Number(req.params.id)));
    }
    catch (error) {
        res.status(400).json({ error: error.message || 'Route optimization failed' });
    }
});
router.post('/clusters/:id/complete', requireAuth, requireRole(Role.DRIVER, Role.PLANT_ADMIN), async (req, res) => {
    const clusterId = Number(req.params.id);
    const result = await prisma.$transaction(async (tx) => {
        const cluster = await tx.cluster.findUnique({ where: { id: clusterId } });
        if (!cluster)
            return { error: 'Cluster not found', statusCode: 404 };
        if (cluster.status === ClusterStatus.COMPLETED)
            return { error: 'Cluster already completed', statusCode: 409 };
        const listings = await tx.biomassListing.findMany({
            where: { clusterId, status: { not: ListingStatus.COLLECTED } },
            include: { farmer: true }
        });
        if (!listings.length)
            return { error: 'Cluster has no listings', statusCode: 400 };
        if (listings.some(listing => listing.status !== ListingStatus.PICKED_UP))
            return { error: 'All route pickups must be confirmed before delivery', statusCode: 409 };
        const settings = await tx.plantSettings.findUnique({ where: { id: 1 } });
        const cowRate = settings?.cowDungPayoutPerKg ?? 2.5;
        const cropRate = settings?.cropResiduePayoutPerKg ?? 1.8;
        const credits = [];
        let total = 0;
        let biogas = 0;
        let slurry = 0;
        for (const listing of listings) {
            const weight = listing.actualWeightKg ?? listing.quantityKg;
            const rate = listing.wasteType === WasteType.CROP_RESIDUE ? cropRate : cowRate;
            const walletCredit = Number((weight * rate).toFixed(2));
            const slurryCredit = Number((weight * 0.4).toFixed(2));
            await tx.farmer.update({
                where: { id: listing.farmerId },
                data: { walletBalance: { increment: walletCredit }, slurryCreditsKg: { increment: slurryCredit } }
            });
            await tx.user.updateMany({
                where: { farmerId: listing.farmerId },
                data: { walletBalance: { increment: walletCredit }, slurryCreditsKg: { increment: slurryCredit } }
            });
            await tx.biomassListing.update({ where: { id: listing.id }, data: { status: ListingStatus.COLLECTED } });
            total += weight;
            biogas += weight * 0.05;
            slurry += slurryCredit;
            credits.push({ listing_id: listing.id, farmer_id: listing.farmerId, wallet_credit_inr: walletCredit, slurry_credit_kg: slurryCredit });
        }
        const route = cluster.optimizedRouteJson ? JSON.parse(cluster.optimizedRouteJson) : null;
        const plant = route?.depot?.id
            ? await tx.plant.findUnique({ where: { id: Number(route.depot.id) } })
            : await tx.plant.findFirst({ orderBy: { id: 'asc' } });
        if (plant) {
            const metric = await tx.plantMetric.findFirst({ where: { plantName: plant.name } });
            if (metric) {
                await tx.plantMetric.update({
                    where: { id: metric.id },
                    data: {
                        totalBiomassProcessedKg: { increment: total },
                        biogasGeneratedM3: { increment: biogas },
                        bioSlurryAvailableKg: { increment: slurry }
                    }
                });
            }
            await tx.plant.update({ where: { id: plant.id }, data: { slurryKg: { increment: slurry } } });
        }
        await tx.cluster.update({ where: { id: clusterId }, data: { status: ClusterStatus.COMPLETED } });
        return { cluster_id: clusterId, status: ClusterStatus.COMPLETED, collected_biomass_kg: Number(total.toFixed(2)), biogas_generated_m3: Number(biogas.toFixed(2)), bio_slurry_added_kg: Number(slurry.toFixed(2)), credits_applied: credits };
    });
    if ('error' in result)
        return res.status(result.statusCode ?? 500).json({ error: result.error });
    res.json(result);
});
router.get('/plants', async (_req, res) => {
    const [plants, metrics] = await Promise.all([prisma.plant.findMany({ orderBy: { id: 'asc' } }), prisma.plantMetric.findMany({ orderBy: { id: 'asc' } })]);
    res.json({
        plants: plants.map(p => ({ id: p.id, name: p.name, lat: p.lat, lng: p.lng, capacity_tpd: p.capacityTpd, processing_tpd: p.processingTpd, gas_output_m3: p.gasOutputM3, slurry_kg: p.slurryKg, status: p.status })),
        metrics: metrics.map(m => ({ id: m.id, plant_name: m.plantName, total_biomass_processed_kg: m.totalBiomassProcessedKg, biogas_generated_m3: m.biogasGeneratedM3, digester_temp_c: m.digesterTempC, digester_ph: m.digesterPh, bio_slurry_available_kg: m.bioSlurryAvailableKg, active_uptime_percent: m.activeUptimePercent }))
    });
});
router.get('/plant-metrics', async (_req, res) => {
    const rows = await prisma.plantMetric.findMany({ orderBy: { id: 'asc' } });
    res.json(rows.map(m => ({ id: m.id, plant_name: m.plantName, total_biomass_processed_kg: m.totalBiomassProcessedKg, biogas_generated_m3: m.biogasGeneratedM3, digester_temp_c: m.digesterTempC, digester_ph: m.digesterPh, bio_slurry_available_kg: m.bioSlurryAvailableKg, active_uptime_percent: m.activeUptimePercent })));
});
router.get('/slurry-requests', async (_req, res) => {
    const rows = await prisma.slurryRequest.findMany({ orderBy: { id: 'desc' } });
    res.json(rows.map(r => ({ id: r.id, requester: r.requester, village: r.village, quantity_kg: r.quantityKg, purpose: r.purpose, status: r.status, requested_at: r.requestedAt, farmer_id: r.farmerId })));
});
router.post('/slurry-requests', requireAuth, requireRole(Role.FARMER), async (req, res) => {
    const quantity = Number(req.body.quantity_kg);
    if (!Number.isFinite(quantity) || quantity <= 0)
        return res.status(400).json({ error: 'A positive quantity_kg is required' });
    const row = await prisma.$transaction(async (tx) => {
        const reservation = await tx.user.updateMany({
            where: { id: req.user.id, slurryCreditsKg: { gte: quantity } },
            data: { slurryCreditsKg: { decrement: quantity } }
        });
        if (!reservation.count)
            return null;
        if (req.user.farmerId) {
            await tx.farmer.update({ where: { id: req.user.farmerId }, data: { slurryCreditsKg: { decrement: quantity } } });
        }
        return tx.slurryRequest.create({
            data: { requester: req.user.name, village: req.user.village || '', quantityKg: quantity, purpose: String(req.body.purpose || 'Crop nutrition'), status: 'REQUESTED', farmerId: req.user.farmerId }
        });
    });
    if (!row)
        return res.status(400).json({ error: 'Requested quantity exceeds available slurry credits' });
    res.status(201).json(row);
});
router.patch('/slurry-requests/:id/deliver', requireAuth, requireRole(Role.PLANT_ADMIN), async (req, res) => {
    const id = Number(req.params.id);
    const row = await prisma.slurryRequest.findUnique({ where: { id } });
    if (!row)
        return res.status(404).json({ error: 'Slurry request not found' });
    if (row.status === 'Fulfilled')
        return res.status(409).json({ error: 'Slurry request has already been fulfilled' });
    await prisma.slurryRequest.update({ where: { id }, data: { status: 'Fulfilled' } });
    res.json(await prisma.slurryRequest.findUnique({ where: { id } }));
});
router.patch('/listings/:id/pickup', requireAuth, requireRole(Role.DRIVER, Role.PLANT_ADMIN), async (req, res) => {
    const weight = Number(req.body.actual_weight_kg);
    if (!Number.isFinite(weight) || weight <= 0)
        return res.status(400).json({ error: 'A positive actual_weight_kg is required' });
    const row = await prisma.biomassListing.update({ where: { id: Number(req.params.id) }, data: { status: ListingStatus.PICKED_UP, actualWeightKg: weight, pickedUpAt: new Date() } });
    res.json(row);
});
router.patch('/pickups/:id/status', requireAuth, requireRole(Role.DRIVER, Role.PLANT_ADMIN), async (req, res) => {
    const status = String(req.body.status || '');
    const nextStatus = status === 'Scheduled' ? ListingStatus.DISPATCHED : status === 'Available' ? ListingStatus.PENDING : null;
    if (!nextStatus)
        return res.status(400).json({ error: 'Unsupported pickup status' });
    const row = await prisma.biomassListing.update({
        where: { id: Number(req.params.id) },
        data: { status: nextStatus, ...(nextStatus === ListingStatus.PENDING ? { clusterId: null } : {}) }
    });
    if (nextStatus === ListingStatus.PENDING)
        await evaluatePendingListings();
    res.json({ id: row.id, status: row.status });
});
router.post('/plant/simulate', requireAuth, requireRole(Role.PLANT_ADMIN), async (req, res) => {
    const biomass = Number(req.body.biomass_kg || 1250);
    if (!Number.isFinite(biomass) || biomass <= 0)
        return res.status(400).json({ error: 'biomass_kg must be positive' });
    const gas = biomass * 0.05;
    const slurry = biomass * 0.4;
    const metric = await prisma.plantMetric.findFirst({ orderBy: { id: 'asc' } });
    if (!metric)
        return res.status(404).json({ error: 'Plant metrics are not initialized' });
    const updated = await prisma.$transaction(async (tx) => {
        const updatedMetric = await tx.plantMetric.update({
            where: { id: metric.id },
            data: {
                totalBiomassProcessedKg: { increment: biomass },
                biogasGeneratedM3: { increment: gas },
                bioSlurryAvailableKg: { increment: slurry }
            }
        });
        await tx.plant.updateMany({ where: { name: metric.plantName }, data: { slurryKg: { increment: slurry } } });
        return updatedMetric;
    });
    res.json({ estimatedBiogasVolumeM3: gas, estimatedSlurryKg: slurry, plantMetrics: updated, biogas_generated_m3: gas, bio_slurry_added_kg: slurry, simulationOutput: { biogas_volume_m3: gas, slurry_kg: slurry } });
});
router.get('/routes', async (_req, res) => {
    const rows = await prisma.route.findMany({ include: { plant: true }, orderBy: { id: 'asc' } });
    res.json(rows.map(r => ({ id: r.id, name: r.name, cluster: r.cluster, distance_km: r.distanceKm, load_kg: r.loadKg, status: r.status, sequence: JSON.parse(r.sequenceJson), plant_name: r.plant.name })));
});
router.post('/routes/optimize', requireAuth, requireRole(Role.DRIVER, Role.PLANT_ADMIN), async (req, res) => {
    const region = String(req.body.cluster || 'North Bengaluru');
    const cluster = await prisma.cluster.findFirst({ where: { regionName: region }, orderBy: { id: 'desc' } });
    if (!cluster)
        return res.status(404).json({ error: 'Cluster not found' });
    try {
        const optimized = await optimizeCluster(cluster.id);
        res.json(optimized.route);
    }
    catch (error) {
        res.status(400).json({ error: error.message || 'Route optimization failed' });
    }
});
router.get('/plant/settings', requireAuth, requireRole(Role.PLANT_ADMIN), async (_req, res) => {
    const settings = await prisma.plantSettings.findUnique({ where: { id: 1 } });
    res.json(settings);
});
router.patch('/plant/settings', requireAuth, requireRole(Role.PLANT_ADMIN), async (req, res) => {
    const current = await prisma.plantSettings.findUnique({ where: { id: 1 } });
    if (!current)
        return res.status(404).json({ error: 'Plant settings are not initialized' });
    const threshold = req.body.cluster_threshold_kg === undefined ? current.clusterThresholdKg : Number(req.body.cluster_threshold_kg);
    const cowRate = req.body.cow_dung_payout_per_kg === undefined ? current.cowDungPayoutPerKg : Number(req.body.cow_dung_payout_per_kg);
    const cropRate = req.body.crop_residue_payout_per_kg === undefined ? current.cropResiduePayoutPerKg : Number(req.body.crop_residue_payout_per_kg);
    if (![threshold, cowRate, cropRate].every(Number.isFinite) || threshold <= 0 || cowRate < 0 || cropRate < 0) {
        return res.status(400).json({ error: 'Threshold must be positive and payout rates cannot be negative' });
    }
    const settings = await prisma.plantSettings.update({
        where: { id: 1 },
        data: { clusterThresholdKg: threshold, cowDungPayoutPerKg: cowRate, cropResiduePayoutPerKg: cropRate }
    });
    await prisma.cluster.updateMany({ where: { status: { not: ClusterStatus.COMPLETED } }, data: { thresholdKg: threshold } });
    res.json(settings);
});
router.use((_req, res) => res.status(404).json({ error: 'API route not found' }));
router.use((error, _req, res, _next) => {
    console.error(error);
    res.status(500).json({ error: error.message || 'Database unavailable' });
});
export default router;
