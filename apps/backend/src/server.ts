import 'dotenv/config';
import bcrypt from 'bcryptjs';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import jwt from 'jsonwebtoken';
import { randomUUID } from 'node:crypto';
import swaggerUi from 'swagger-ui-express';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { authenticate, allowRoles } from './middleware/auth';
import { prisma } from './prisma';

const app = express();
const port = Number(process.env.PORT ?? 5000);
const jwtSecret = process.env.JWT_SECRET;
if (!jwtSecret || jwtSecret.length < 32) throw new Error('JWT_SECRET must be at least 32 characters.');

app.set('trust proxy', 1);
app.use(helmet({ contentSecurityPolicy: { directives: { styleSrc: ["'self'", "'unsafe-inline'"] } } }));
app.use(cors({
  origin: process.env.FRONTEND_URL?.split(',') ?? ['http://localhost:3000'],
  credentials: true,
}));
app.use(express.json({ limit: '1mb' }));
app.use('/api/auth', rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false }));
const donationLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false });

const openApi = {
  openapi: '3.0.3',
  info: { title: 'Annadaan India API', version: '1.0.0', description: 'Donation coordination API. Authenticate with a Bearer JWT.' },
  servers: [{ url: 'http://localhost:5000/api' }],
  components: {
    securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
  },
  paths: {
    '/health': { get: { summary: 'Service health', responses: { '200': { description: 'Healthy' } } } },
    '/auth/register': { post: { summary: 'Create a donor account', responses: { '201': { description: 'Created' }, '400': { description: 'Invalid request' } } } },
    '/auth/login': { post: { summary: 'Sign in as a donor, NGO, volunteer, or admin', responses: { '200': { description: 'JWT and user' }, '401': { description: 'Invalid credentials' }, '403': { description: 'Account role does not match' } } } },
    '/locations/states': { get: { summary: 'List states and union territories', responses: { '200': { description: 'State list' } } } },
    '/locations/states/{stateId}/districts': { get: { summary: 'List districts', responses: { '200': { description: 'District list' } } } },
    '/locations/districts/{districtId}/cities': { get: { summary: 'List cities', responses: { '200': { description: 'City list' } } } },
    '/admin/inventory': { get: { summary: 'Admin donation inventory', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Inventory' } } } },
    '/donations': {
      get: { summary: 'List visible donations', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Donations' } } },
      post: { summary: 'Create a donation', security: [{ bearerAuth: [] }], responses: { '201': { description: 'Created donation' } } },
    },
    '/donations/guest': { post: { summary: 'Create a donation without an account', responses: { '201': { description: 'Created donation' } } } },
    '/donations/{id}/accept': { post: { summary: 'Accept a donation as a verified NGO', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Accepted' } } } },
    '/donations/{id}/status': { patch: { summary: 'Advance donation tracking', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Updated status' } } } },
    '/notifications': { get: { summary: 'List the current user’s in-app notifications', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Notifications' } } },
    },
    '/admin/ngos/pending': { get: { summary: 'List NGOs awaiting verification', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Pending NGO applications' } } } },
    '/ngos': { get: { summary: 'Search verified NGOs', responses: { '200': { description: 'NGO directory' } } } },
    '/analytics': { get: { summary: 'Public impact statistics', responses: { '200': { description: 'Impact totals' } } } },
  },
};

const asyncRoute = (handler: (req: Request, res: Response) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) => Promise.resolve(handler(req, res)).catch(next);

const emptyToUndefined = (value: unknown) =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

const registrationSchema = z.preprocess((raw) => {
  if (!raw || typeof raw !== 'object') return raw;
  const input = { ...(raw as Record<string, unknown>) };
  for (const key of Object.keys(input)) input[key] = emptyToUndefined(input[key]);
  if (typeof input.panNumber === 'string') input.panNumber = input.panNumber.trim().toUpperCase();
  if (typeof input.email === 'string') input.email = input.email.trim().toLowerCase();
  if (typeof input.contactEmail === 'string') input.contactEmail = input.contactEmail.trim().toLowerCase();
  return input;
}, z.object({
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
  email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
  phone: z.string().trim().regex(/^\+?[0-9 ()-]{8,20}$/),
  password: z.string().min(10).max(128),
  role: z.enum(['DONOR', 'NGO', 'VOLUNTEER']).default('DONOR'),
  address: z.string().trim().min(5).max(400).optional(),
  stateId: z.string().optional(),
  districtId: z.string().optional(),
  cityId: z.string().optional(),
  pinCode: z.string().regex(/^[0-9]{6}$/).optional(),
  ngoName: z.string().trim().min(2).max(160).optional(),
  registrationNo: z.string().trim().min(3).max(80).optional(),
  panNumber: z.string().trim().regex(/^[A-Z]{5}[0-9]{4}[A-Z]$/i).optional(),
  contactPerson: z.string().trim().min(2).max(120).optional(),
  contactEmail: z.string().email().optional(),
  contactPhone: z.string().trim().regex(/^\+?[0-9 ()-]{8,20}$/).optional(),
  ngoId: z.string().optional(),
}).superRefine((input, context) => {
  if (input.role === 'DONOR') return;
  for (const field of ['address', 'stateId', 'districtId', 'cityId', 'pinCode'] as const) {
    if (!input[field]) context.addIssue({ code: z.ZodIssueCode.custom, path: [field], message: `${field} is required for this account type.` });
  }
  if (input.role === 'NGO') {
    for (const field of ['ngoName', 'registrationNo', 'panNumber', 'contactPerson', 'contactEmail', 'contactPhone'] as const) {
      if (!input[field]) context.addIssue({ code: z.ZodIssueCode.custom, path: [field], message: `${field} is required for an NGO application.` });
    }
  }
  if (input.role === 'VOLUNTEER' && !input.ngoId) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['ngoId'], message: 'Select the NGO you volunteer with.' });
  }
}));

app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));
app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(openApi));
app.get('/api/openapi.json', (_req, res) => res.json(openApi));

app.post('/api/auth/register', asyncRoute(async (req, res) => {
  const input = registrationSchema.parse(req.body);
  const isOrganization = input.role !== 'DONOR';
  let location: { stateId: string; districtId: string; cityId: string } | undefined;
  if (isOrganization) {
    const [state, district, city] = await Promise.all([
      prisma.state.findUnique({ where: { id: input.stateId! } }),
      prisma.district.findUnique({ where: { id: input.districtId! } }),
      prisma.city.findUnique({ where: { id: input.cityId! } }),
    ]);
    if (!state || !district || !city || district.stateId !== state.id || city.districtId !== district.id) {
      res.status(400).json({ error: 'The selected state, district, and city do not form a valid location.' });
      return;
    }
    location = { stateId: state.id, districtId: district.id, cityId: city.id };
  }
  if (input.role === 'VOLUNTEER') {
    const ngo = await prisma.nGO.findUnique({ where: { id: input.ngoId }, select: { id: true, isActive: true, verificationStatus: true } });
    if (!ngo || !ngo.isActive || ngo.verificationStatus !== 'APPROVED') {
      res.status(400).json({ error: 'Choose an active, verified NGO.' });
      return;
    }
  }
  const passwordHash = await bcrypt.hash(input.password, 12);
  const user = await prisma.user.create({
    data: {
      firstName: input.firstName,
      lastName: input.lastName,
      email: input.email,
      phone: input.phone,
      passwordHash,
      role: input.role,
      ...(input.role === 'NGO' && location ? {
        ngoProfile: {
          create: {
            ngoName: input.ngoName!,
            registrationNo: input.registrationNo!,
            panNumber: input.panNumber!.toUpperCase(),
            address: input.address!,
            stateId: location.stateId,
            districtId: location.districtId,
            cityId: location.cityId,
            pinCode: input.pinCode!,
            contactPerson: input.contactPerson!,
            contactEmail: input.contactEmail!,
            contactPhone: input.contactPhone!,
          },
        },
      } : {}),
      ...(input.role === 'VOLUNTEER' && location ? {
        volunteerProfile: {
          create: {
            ngoId: input.ngoId!,
            address: input.address!,
            stateId: location.stateId,
            districtId: location.districtId,
            cityId: location.cityId,
            pinCode: input.pinCode!,
          },
        },
      } : {}),
    },
    select: { id: true, firstName: true, lastName: true, email: true, phone: true, role: true },
  });
  const token = jwt.sign({ role: user.role }, jwtSecret!, { subject: user.id, expiresIn: '12h', issuer: 'annadaan-india' });
  res.status(201).json({ token, user });
}));

app.post('/api/auth/login', asyncRoute(async (req, res) => {
  const input = z.object({
    email: z.string().email().transform((value) => value.toLowerCase()),
    password: z.string().min(1),
    role: z.enum(['DONOR', 'NGO', 'VOLUNTEER', 'ADMIN']).optional(),
  }).parse(req.body);
  const user = await prisma.user.findUnique({ where: { email: input.email } });
  if (!user?.passwordHash || !user.isActive || !(await bcrypt.compare(input.password, user.passwordHash))) {
    res.status(401).json({ error: 'Email or password is incorrect.' });
    return;
  }
  const roleMatches = input.role === undefined
    || (input.role === 'ADMIN'
      ? ['ADMIN', 'SUPER_ADMIN'].includes(user.role)
      : user.role === input.role);
  if (input.role && !roleMatches) {
    const roleLabel = input.role === 'ADMIN' ? 'an administrator' : `a ${input.role.toLowerCase()}`;
    res.status(403).json({ error: `This account is not registered as ${roleLabel}.` });
    return;
  }
  const token = jwt.sign({ role: user.role }, jwtSecret!, { subject: user.id, expiresIn: '12h', issuer: 'annadaan-india' });
  res.json({
    token,
    user: { id: user.id, firstName: user.firstName, lastName: user.lastName, email: user.email, phone: user.phone, role: user.role },
  });
}));

app.get('/api/auth/me', authenticate, asyncRoute(async (req, res) => {
  const user = await prisma.user.findUnique({
    where: { id: req.auth!.userId },
    select: {
      id: true, firstName: true, lastName: true, email: true, phone: true, role: true,
      donorProfile: { select: { id: true, address: true, stateId: true, districtId: true, cityId: true, pinCode: true, latitude: true, longitude: true } },
    },
  });
  if (!user) {
    res.status(404).json({ error: 'Account not found.' });
    return;
  }
  res.json({ user });
}));

const profileSchema = z.object({
  address: z.string().trim().min(5).max(400),
  stateId: z.string().min(1),
  districtId: z.string().min(1),
  cityId: z.string().min(1),
  pinCode: z.string().trim().regex(/^[0-9]{6}$/),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
});

app.put('/api/auth/profile', authenticate, allowRoles('DONOR'), asyncRoute(async (req, res) => {
  const input = profileSchema.parse(req.body);
  const [state, district, city] = await Promise.all([
    prisma.state.findUnique({ where: { id: input.stateId } }),
    prisma.district.findUnique({ where: { id: input.districtId } }),
    prisma.city.findUnique({ where: { id: input.cityId } }),
  ]);
  if (!state || !district || !city || district.stateId !== state.id || city.districtId !== district.id) {
    res.status(400).json({ error: 'The selected state, district, and city do not form a valid location.' });
    return;
  }
  const donor = await prisma.donor.upsert({
    where: { userId: req.auth!.userId },
    create: {
      userId: req.auth!.userId, address: input.address, stateId: state.id, districtId: district.id,
      cityId: city.id, pinCode: input.pinCode, latitude: input.latitude, longitude: input.longitude,
    },
    update: {
      address: input.address, stateId: state.id, districtId: district.id, cityId: city.id,
      pinCode: input.pinCode, latitude: input.latitude, longitude: input.longitude,
    },
  });
  res.json({ donor });
}));

app.get('/api/locations/states', asyncRoute(async (_req, res) => {
  const states = await prisma.state.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true, code: true } });
  res.json({ states });
}));

app.get('/api/locations/states/:stateId/districts', asyncRoute(async (req, res) => {
  const districts = await prisma.district.findMany({
    where: { stateId: req.params.stateId },
    orderBy: { name: 'asc' },
    select: { id: true, name: true },
  });
  res.json({ districts });
}));

app.get('/api/locations/districts/:districtId/cities', asyncRoute(async (req, res) => {
  const cities = await prisma.city.findMany({
    where: { districtId: req.params.districtId },
    orderBy: { name: 'asc' },
    select: { id: true, name: true, latitude: true, longitude: true },
  });
  res.json({ cities });
}));

app.get('/api/ngos', asyncRoute(async (req, res) => {
  const query = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const stateId = typeof req.query.stateId === 'string' ? req.query.stateId : undefined;
  const ngos = await prisma.nGO.findMany({
    where: {
      isActive: true,
      verificationStatus: 'APPROVED',
      ...(stateId ? { stateId } : {}),
      ...(query ? { OR: [{ ngoName: { contains: query, mode: 'insensitive' } }, { city: { name: { contains: query, mode: 'insensitive' } } }] } : {}),
    },
    select: {
      id: true, ngoName: true, website: true, contactEmail: true, contactPhone: true,
      address: true, pinCode: true, rating: true, totalDonationsAccepted: true,
      city: { select: { name: true } }, district: { select: { name: true } }, state: { select: { name: true } },
    },
    orderBy: [{ rating: 'desc' }, { totalDonationsAccepted: 'desc' }],
    take: 100,
  });
  res.json({ ngos });
}));

app.get('/api/admin/ngos/pending', authenticate, allowRoles('ADMIN', 'SUPER_ADMIN'), asyncRoute(async (_req, res) => {
  const ngos = await prisma.nGO.findMany({
    where: { verificationStatus: 'PENDING' },
    include: { user: { select: { firstName: true, lastName: true, email: true, phone: true } }, state: true, district: true, city: true },
    orderBy: { createdAt: 'asc' },
  });
  res.json({ ngos });
}));

app.get('/api/admin/inventory', authenticate, allowRoles('ADMIN', 'SUPER_ADMIN'), asyncRoute(async (_req, res) => {
  const records = await prisma.donation.findMany({
    include: {
      items: true,
      claim: { include: { ngo: { select: { ngoName: true, contactPhone: true } } } },
      pickupTracking: {
        include: {
          volunteer: { include: { user: { select: { firstName: true, lastName: true, phone: true } } } },
        },
      },
    },
    orderBy: { createdAt: 'desc' },
    take: 300,
  });
  const stateIds = [...new Set(records.map((item) => item.stateId))];
  const districtIds = [...new Set(records.map((item) => item.districtId))];
  const cityIds = [...new Set(records.map((item) => item.cityId))];
  const [states, districts, cities] = await Promise.all([
    prisma.state.findMany({ where: { id: { in: stateIds } }, select: { id: true, name: true } }),
    prisma.district.findMany({ where: { id: { in: districtIds } }, select: { id: true, name: true } }),
    prisma.city.findMany({ where: { id: { in: cityIds } }, select: { id: true, name: true } }),
  ]);
  const stateMap = Object.fromEntries(states.map((item) => [item.id, item.name]));
  const districtMap = Object.fromEntries(districts.map((item) => [item.id, item.name]));
  const cityMap = Object.fromEntries(cities.map((item) => [item.id, item.name]));
  const inventory = records.map((item) => ({
    id: item.id,
    donationId: item.donationId,
    donorName: item.donorName,
    donorEmail: item.donorEmail,
    donorPhone: item.donorPhone,
    address: item.address,
    pinCode: item.pinCode,
    state: stateMap[item.stateId] ?? '—',
    district: districtMap[item.districtId] ?? '—',
    city: cityMap[item.cityId] ?? '—',
    donationType: item.donationType,
    quantity: item.quantity,
    unit: item.unit,
    description: item.description,
    status: item.status,
    ngoName: item.claim?.ngo.ngoName ?? null,
    volunteerName: item.pickupTracking?.volunteer
      ? `${item.pickupTracking.volunteer.user.firstName} ${item.pickupTracking.volunteer.user.lastName}`.trim()
      : null,
    createdAt: item.createdAt,
  }));
  const summary = {
    total: inventory.length,
    created: inventory.filter((item) => item.status === 'CREATED').length,
    inProgress: inventory.filter((item) => !['CREATED', 'COMPLETED', 'CANCELLED', 'EXPIRED'].includes(item.status)).length,
    completed: inventory.filter((item) => item.status === 'COMPLETED').length,
  };
  res.json({ inventory, summary });
}));

app.patch('/api/admin/ngos/:id/verification', authenticate, allowRoles('ADMIN', 'SUPER_ADMIN'), asyncRoute(async (req, res) => {
  const { status } = z.object({ status: z.enum(['APPROVED', 'REJECTED', 'SUSPENDED']) }).parse(req.body);
  const ngo = await prisma.nGO.update({
    where: { id: req.params.id },
    data: {
      verificationStatus: status,
      approvedBy: status === 'APPROVED' ? req.auth!.userId : null,
      approvalDate: status === 'APPROVED' ? new Date() : null,
    },
    select: { id: true, ngoName: true, verificationStatus: true, approvalDate: true },
  });
  res.json({ ngo });
}));

app.get('/api/volunteers', authenticate, allowRoles('NGO', 'ADMIN', 'SUPER_ADMIN'), asyncRoute(async (req, res) => {
  const ngo = req.auth!.role === 'NGO' ? await prisma.nGO.findUnique({ where: { userId: req.auth!.userId }, select: { id: true } }) : null;
  const ngoId = typeof req.query.ngoId === 'string' ? req.query.ngoId : ngo?.id;
  if (!ngoId) {
    res.status(400).json({ error: 'An NGO must be selected.' });
    return;
  }
  if (req.auth!.role === 'NGO' && ngoId !== ngo?.id) {
    res.status(403).json({ error: 'You may only view volunteers from your organization.' });
    return;
  }
  const volunteers = await prisma.volunteer.findMany({
    where: { ngoId },
    select: { id: true, pickupsCompleted: true, user: { select: { firstName: true, lastName: true, phone: true } } },
    orderBy: { createdAt: 'desc' },
  });
  res.json({ volunteers });
}));

const donationSchema = z.object({
  donationType: z.enum(['COOKED_FOOD', 'PACKED_FOOD', 'FRUITS', 'VEGETABLES', 'MILK_PRODUCTS', 'BAKERY', 'DRY_RATION', 'WATER_BOTTLES', 'RICE', 'WHEAT', 'DAL', 'SUGAR', 'SALT', 'OIL', 'FLOUR', 'CLOTHES', 'BLANKETS', 'BOOKS', 'MEDICINES', 'SCHOOL_SUPPLIES', 'TOYS', 'UTENSILS', 'OTHER']),
  quantity: z.number().positive().max(100000),
  unit: z.enum(['KG', 'GRAM', 'LITER', 'NUMBER', 'BOX', 'PACKAGE', 'OTHER']),
  description: z.string().trim().max(2000).optional(),
  address: z.string().trim().min(5).max(400),
  stateId: z.string().min(1),
  districtId: z.string().min(1),
  cityId: z.string().min(1),
  pinCode: z.string().trim().regex(/^[0-9]{6}$/),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  foodPrepTime: z.string().datetime().optional(),
  expiryTime: z.string().datetime().optional(),
  imageUrls: z.array(z.string().url()).max(5).default([]),
});
const guestDonationSchema = donationSchema.extend({
  donorName: z.string().trim().min(2).max(160),
  donorEmail: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
  donorPhone: z.string().trim().regex(/^\+?[0-9 ()-]{8,20}$/),
});

function distanceKm(latitudeA: number, longitudeA: number, latitudeB: number, longitudeB: number) {
  const radians = (degrees: number) => degrees * Math.PI / 180;
  const dLat = radians(latitudeB - latitudeA);
  const dLon = radians(longitudeB - longitudeA);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(radians(latitudeA)) * Math.cos(radians(latitudeB)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

type DonationInput = z.infer<typeof donationSchema>;
type DonationContact = { donorName: string; donorEmail: string; donorPhone: string };

async function createDonation(
  input: DonationInput,
  contact: DonationContact,
  owner?: { userId: string; donorId: string },
) {
  const [state, district, city] = await Promise.all([
    prisma.state.findUnique({ where: { id: input.stateId } }),
    prisma.district.findUnique({ where: { id: input.districtId } }),
    prisma.city.findUnique({ where: { id: input.cityId } }),
  ]);
  if (!state || !district || !city || district.stateId !== state.id || city.districtId !== district.id) {
    throw Object.assign(new Error('The selected state, district, and city do not form a valid location.'), { status: 400 });
  }

  const donation = await prisma.$transaction(async (tx) => {
    const created = await tx.donation.create({
      data: {
        ...(owner ?? {}),
        donationId: `ANN-${randomUUID().slice(0, 8).toUpperCase()}`,
        donorName: contact.donorName,
        donorPhone: contact.donorPhone,
        donorEmail: contact.donorEmail,
        address: input.address,
        stateId: state.id,
        districtId: district.id,
        cityId: city.id,
        pinCode: input.pinCode,
        latitude: input.latitude,
        longitude: input.longitude,
        donationType: input.donationType,
        quantity: input.quantity,
        unit: input.unit,
        description: input.description,
        imageUrls: input.imageUrls,
        foodPrepTime: input.foodPrepTime ? new Date(input.foodPrepTime) : undefined,
        expiryTime: input.expiryTime ? new Date(input.expiryTime) : undefined,
        expiresAt: input.expiryTime ? new Date(input.expiryTime) : undefined,
        items: { create: { itemType: input.donationType, quantity: input.quantity, unit: input.unit, description: input.description } },
      },
      include: { items: true },
    });
    if (owner) {
      await tx.auditLog.create({
        data: { userId: owner.userId, donationId: created.id, action: 'DONATION_CREATED', resourceType: 'DONATION', resourceId: created.id },
      });
    }
    return created;
  });

  const nearbyNgos = await prisma.nGO.findMany({
    where: { isActive: true, verificationStatus: 'APPROVED', stateId: state.id },
    select: { id: true, userId: true, ngoName: true, districtId: true, cityId: true, latitude: true, longitude: true },
    take: 100,
  });
  const matched = nearbyNgos.filter((ngo) => {
    if (input.latitude === undefined || input.longitude === undefined || ngo.latitude === null || ngo.longitude === null) {
      return ngo.cityId === city.id || ngo.districtId === district.id;
    }
    return distanceKm(input.latitude, input.longitude, ngo.latitude, ngo.longitude) <= 50;
  });
  if (matched.length) {
    await prisma.notification.createMany({
      data: matched.map((ngo) => ({
        userId: ngo.userId,
        donationId: donation.id,
        type: 'DONATION_CREATED',
        channel: 'IN_APP',
        title: 'A nearby donation is available',
        message: `${donation.donationType.replaceAll('_', ' ').toLowerCase()} is available for pickup in ${city.name}.`,
      })),
    });
  }
  return { donation, matchedNgos: matched.length };
}

app.get('/api/donations', authenticate, asyncRoute(async (req, res) => {
  const role = req.auth!.role;
  const ngo = role === 'NGO' ? await prisma.nGO.findUnique({ where: { userId: req.auth!.userId } }) : null;
  const where: Prisma.DonationWhereInput = role === 'DONOR'
    ? { userId: req.auth!.userId }
    : role === 'NGO'
      ? {
        OR: [
          ...(ngo?.isActive && ngo.verificationStatus === 'APPROVED' ? [{ status: 'CREATED' as const, stateId: ngo.stateId }] : []),
          { claim: { is: { ngo: { is: { userId: req.auth!.userId } } } } },
        ],
      }
      : role === 'VOLUNTEER'
        ? { pickupTracking: { is: { volunteer: { is: { userId: req.auth!.userId } } } } }
        : {};
  const records = await prisma.donation.findMany({
    where,
    include: {
      items: true,
      claim: { include: { ngo: { select: { ngoName: true } } } },
      pickupTracking: { include: { volunteer: { include: { user: { select: { firstName: true, lastName: true, phone: true } } } } } },
    },
    orderBy: { createdAt: 'desc' },
    take: 100,
  });
  const donations = role === 'NGO' ? records
    .filter((donation) => {
      if (donation.status !== 'CREATED') return true;
      if (!ngo || !ngo.isActive || ngo.verificationStatus !== 'APPROVED') return false;
      if (ngo.latitude !== null && ngo.longitude !== null && donation.latitude !== null && donation.longitude !== null) {
        return distanceKm(ngo.latitude, ngo.longitude, donation.latitude, donation.longitude) <= 50;
      }
      return donation.cityId === ngo.cityId || donation.districtId === ngo.districtId;
    })
    .map((donation) => donation.status === 'CREATED'
      ? { ...donation, donorName: 'Donor', donorPhone: '', donorEmail: '', address: 'Pickup details shared after acceptance', pinCode: '' }
      : donation)
    : records;
  res.json({ donations });
}));

app.post('/api/donations', donationLimiter, authenticate, allowRoles('DONOR'), asyncRoute(async (req, res) => {
  const input = donationSchema.parse(req.body);
  const donor = await prisma.donor.findUnique({ where: { userId: req.auth!.userId }, include: { user: true } });
  if (!donor) {
    res.status(409).json({ error: 'Complete your donor profile before creating a donation.' });
    return;
  }
  const result = await createDonation(input, {
    donorName: `${donor.user.firstName} ${donor.user.lastName}`,
    donorPhone: donor.user.phone,
    donorEmail: donor.user.email,
  }, { userId: req.auth!.userId, donorId: donor.id });
  res.status(201).json(result);
}));

app.post('/api/donations/guest', donationLimiter, asyncRoute(async (req, res) => {
  const input = guestDonationSchema.parse(req.body);
  const result = await createDonation(input, {
    donorName: input.donorName,
    donorPhone: input.donorPhone,
    donorEmail: input.donorEmail,
  });
  res.status(201).json(result);
}));

app.post('/api/donations/:id/accept', authenticate, allowRoles('NGO'), asyncRoute(async (req, res) => {
  const ngo = await prisma.nGO.findUnique({ where: { userId: req.auth!.userId } });
  if (!ngo || ngo.verificationStatus !== 'APPROVED' || !ngo.isActive) {
    res.status(403).json({ error: 'Only active, verified NGOs can accept donations.' });
    return;
  }
  const candidate = await prisma.donation.findUnique({ where: { id: req.params.id } });
  if (candidate?.status === 'CREATED' && candidate.expiryTime && candidate.expiryTime <= new Date()) {
    await prisma.donation.updateMany({ where: { id: candidate.id, status: 'CREATED' }, data: { status: 'EXPIRED' } });
    res.status(409).json({ error: 'Donation has expired.' });
    return;
  }
  const result = await prisma.$transaction(async (tx) => {
    const donation = await tx.donation.findUnique({ where: { id: req.params.id } });
    if (!donation || donation.status !== 'CREATED') throw Object.assign(new Error('Donation is not available.'), { status: 409 });
    const nearby = donation.stateId === ngo.stateId && (
      ngo.latitude !== null && ngo.longitude !== null && donation.latitude !== null && donation.longitude !== null
        ? distanceKm(ngo.latitude, ngo.longitude, donation.latitude, donation.longitude) <= 50
        : donation.cityId === ngo.cityId || donation.districtId === ngo.districtId
    );
    if (!nearby) throw Object.assign(new Error('Donation is outside your service area.'), { status: 404 });
    const claim = await tx.donationClaim.create({ data: { donationId: donation.id, ngoId: ngo.id, acceptTime: new Date() } });
    const updated = await tx.donation.update({ where: { id: donation.id }, data: { status: 'ACCEPTED' } });
    return { donation: updated, claim };
  });
  if (result.donation.userId) {
    await prisma.notification.create({
      data: {
        userId: result.donation.userId,
        donationId: result.donation.id,
        type: 'NGO_ACCEPTED',
        channel: 'IN_APP',
        title: 'Your donation has been accepted',
        message: `${ngo.ngoName} has accepted donation ${result.donation.donationId}.`,
      },
    });
  }
  res.json(result);
}));

app.post('/api/donations/:id/assign', authenticate, allowRoles('NGO', 'ADMIN', 'SUPER_ADMIN'), asyncRoute(async (req, res) => {
  const input = z.object({ volunteerId: z.string().min(1) }).parse(req.body);
  const donation = await prisma.donation.findUnique({ where: { id: req.params.id }, include: { claim: { include: { ngo: true } } } });
  if (!donation?.claim || donation.claim.ngo.userId !== req.auth!.userId && !['ADMIN', 'SUPER_ADMIN'].includes(req.auth!.role)) {
    res.status(404).json({ error: 'Accepted donation not found for this organization.' });
    return;
  }
  if (!['ACCEPTED', 'VOLUNTEER_ASSIGNED'].includes(donation.status)) {
    res.status(409).json({ error: 'A volunteer can only be assigned to an accepted donation that has not been picked up.' });
    return;
  }
  const volunteer = await prisma.volunteer.findUnique({ where: { id: input.volunteerId } });
  if (!volunteer || volunteer.ngoId !== donation.claim.ngoId) {
    res.status(400).json({ error: 'Volunteer must belong to the accepting NGO.' });
    return;
  }
  const tracking = await prisma.pickupTracking.upsert({
    where: { donationId: donation.id },
    create: { donationId: donation.id, claimId: donation.claim.id, volunteerId: volunteer.id },
    update: { volunteerId: volunteer.id },
  });
  const updated = await prisma.donation.update({ where: { id: donation.id }, data: { status: 'VOLUNTEER_ASSIGNED' } });
  res.json({ donation: updated, tracking });
}));

app.patch('/api/donations/:id/status', authenticate, asyncRoute(async (req, res) => {
  const input = z.object({ status: z.enum(['PICKED_UP', 'DELIVERED', 'COMPLETED']) }).parse(req.body);
  const donation = await prisma.donation.findUnique({
    where: { id: req.params.id },
    include: { claim: { include: { ngo: true } }, pickupTracking: { include: { volunteer: true } } },
  });
  if (!donation) {
    res.status(404).json({ error: 'Donation not found.' });
    return;
  }
  const isAdmin = ['ADMIN', 'SUPER_ADMIN'].includes(req.auth!.role);
  const isAssignedVolunteer = req.auth!.role === 'VOLUNTEER' && donation.pickupTracking?.volunteer?.userId === req.auth!.userId;
  const isClaimingNgo = req.auth!.role === 'NGO' && donation.claim?.ngo.userId === req.auth!.userId;
  if (!isAdmin && !isAssignedVolunteer && !isClaimingNgo) {
    res.status(403).json({ error: 'Only the assigned volunteer, accepting NGO, or admin can update tracking.' });
    return;
  }
  const allowed: Record<string, string[]> = {
    VOLUNTEER_ASSIGNED: ['PICKED_UP'],
    PICKED_UP: ['DELIVERED'],
    DELIVERED: ['COMPLETED'],
  };
  if (!isAdmin && !allowed[donation.status]?.includes(input.status)) {
    res.status(409).json({ error: `Cannot move a ${donation.status} donation to ${input.status}.` });
    return;
  }
  const now = new Date();
  const trackingData = input.status === 'PICKED_UP' ? { pickupStart: now, pickupEnd: now }
    : input.status === 'DELIVERED' ? { deliveryStart: now, deliveryEnd: now } : {};
  const result = await prisma.$transaction([
    prisma.donation.update({ where: { id: donation.id }, data: { status: input.status } }),
    ...(donation.pickupTracking ? [prisma.pickupTracking.update({ where: { donationId: donation.id }, data: trackingData })] : []),
  ]);
  if (donation.claim) {
    const message = `Donation ${donation.donationId} is now ${input.status.replaceAll('_', ' ').toLowerCase()}.`;
    const notifications = [donation.userId, donation.claim.ngo.userId].filter((userId): userId is string => Boolean(userId)).map((userId) => ({
      userId,
      donationId: donation.id,
      type: input.status === 'DELIVERED' || input.status === 'COMPLETED' ? 'DELIVERY_COMPLETED' as const : 'PICKUP_COMPLETED' as const,
      channel: 'IN_APP' as const,
      title: 'Donation tracking updated',
      message,
    }));
    await prisma.notification.createMany({ data: notifications });
  }
  res.json({ donation: result[0] });
}));

app.get('/api/notifications', authenticate, asyncRoute(async (req, res) => {
  const notifications = await prisma.notification.findMany({
    where: { userId: req.auth!.userId },
    orderBy: { createdAt: 'desc' },
    take: 50,
  });
  res.json({ notifications });
}));

app.patch('/api/notifications/:id/read', authenticate, asyncRoute(async (req, res) => {
  const updated = await prisma.notification.updateMany({
    where: { id: req.params.id, userId: req.auth!.userId, isRead: false },
    data: { isRead: true, readAt: new Date() },
  });
  if (!updated.count) {
    res.status(404).json({ error: 'Unread notification not found.' });
    return;
  }
  res.json({ success: true });
}));

app.get('/api/analytics', asyncRoute(async (_req, res) => {
  const foodTypes = ['COOKED_FOOD', 'PACKED_FOOD', 'DRY_RATION', 'RICE', 'WHEAT', 'DAL'] as const;
  const [totalDonations, completed, foodKg, foodGrams, impact, volunteers, ngos] = await Promise.all([
    prisma.donation.count(),
    prisma.donation.count({ where: { status: 'COMPLETED' } }),
    prisma.donation.aggregate({ where: { status: 'COMPLETED', donationType: { in: [...foodTypes] }, unit: 'KG' }, _sum: { quantity: true } }),
    prisma.donation.aggregate({ where: { status: 'COMPLETED', donationType: { in: [...foodTypes] }, unit: 'GRAM' }, _sum: { quantity: true } }),
    prisma.impactMetrics.aggregate({ _sum: { totalMealsServed: true } }),
    prisma.volunteer.count(),
    prisma.nGO.count({ where: { verificationStatus: 'APPROVED', isActive: true } }),
  ]);
  const foodSavedKg = (foodKg._sum.quantity ?? 0) + (foodGrams._sum.quantity ?? 0) / 1000;
  res.json({ totalDonations, completed, foodSavedKg, mealsServed: impact._sum.totalMealsServed ?? 0, volunteers, ngos });
}));

app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (error instanceof z.ZodError) {
    const first = error.issues[0];
    const field = first?.path?.join('.') || 'form';
    res.status(400).json({
      error: first ? `${field}: ${first.message}` : 'Invalid request data.',
      details: error.flatten(),
    });
    return;
  }
  const candidate = error as { code?: string; status?: number; message?: string };
  if (candidate.code === 'P2002') {
    res.status(409).json({ error: 'An account already exists with one of these unique values.' });
    return;
  }
  if (candidate.status) {
    res.status(candidate.status).json({ error: candidate.message ?? 'Request could not be completed.' });
    return;
  }
  console.error('Unhandled API error:', error);
  res.status(500).json({ error: 'Internal server error.' });
});

/** Demo admin for local + production (admin@annadaan.com / Admin, role ADMIN). */
async function ensureDemoAdmin() {
  const passwordHash = await bcrypt.hash('Admin', 12);
  await prisma.user.upsert({
    where: { email: 'admin@annadaan.com' },
    update: {
      passwordHash,
      role: 'ADMIN',
      isActive: true,
      phone: '+919999000001',
      firstName: 'Annadaan',
      lastName: 'Administrator',
    },
    create: {
      email: 'admin@annadaan.com',
      phone: '+919999000001',
      passwordHash,
      firstName: 'Annadaan',
      lastName: 'Administrator',
      role: 'ADMIN',
    },
  });
}

void ensureDemoAdmin().catch((error: unknown) => {
  console.error('Demo admin bootstrap failed:', error);
});

export default app;

if (!process.env.VERCEL) {
  app.listen(port, () => console.log(`Annadaan API listening on port ${port}`));
}
