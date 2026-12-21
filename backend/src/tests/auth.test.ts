import request from 'supertest';
import os from 'os';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';

dotenv.config({ path: '.env.example' });
process.env.JWT_ACCESS_SECRET  = 'test-access-secret';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret';

import authRoutes from '../routes/auth';

let mongod: MongoMemoryServer | undefined;

const app = express();
app.use(express.json());
app.use(cors());
app.use('/api/auth', authRoutes);

beforeAll(async () => {
  // mongodb-memory-server's port-finder tries a *fully random* port in
  // 1024–65535 on its first attempt, and its own source confirms that any
  // failure other than EADDRINUSE (including the EACCES that Windows
  // throws for ports inside its Hyper-V/WSL/Docker-reserved dynamic-port
  // ranges) is re-thrown immediately with no retry. A random guess across
  // the full range has a real chance of landing in one of those reserved
  // blocks. Pinning an explicit, low, non-ephemeral port avoids that
  // range entirely. Override with TEST_MONGO_PORT if 27018 is ever taken.
  mongod = await MongoMemoryServer.create({
    instance: {
      ip:   '127.0.0.1',
      port: Number(process.env.TEST_MONGO_PORT) || 27018,
    },
  });
  // MongoDB driver 7.6+ loads 'os' with a dynamic import(), which fails inside
  // Jest, so the handshake goes out without client metadata and the server
  // rejects it. Passing 'os' directly avoids that. Only needed under Jest.
  await mongoose.connect(mongod.getUri(), { runtimeAdapters: { os } });
}, 120_000); // the first run downloads MongoDB, which can take longer than 30 s

afterAll(async () => {
  await mongoose.disconnect();
  await mongod?.stop();
});

afterEach(async () => {
  if (mongoose.connection.readyState !== 1) return; // not connected — nothing to clean up
  const collections = mongoose.connection.collections;
  for (const key in collections) {
    await collections[key].deleteMany({});
  }
});

describe('POST /api/auth/register', () => {
  it('creates a new user and returns tokens', async () => {
    const res = await request(app).post('/api/auth/register').send({
      name:     'Jane Doe',
      email:    'jane@example.com',
      password: 'password123',
    });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.user.email).toBe('jane@example.com');
    expect(res.body.data.accessToken).toBeDefined();
    expect(res.body.data.user.password).toBeUndefined();
  });

  it('rejects duplicate email', async () => {
    await request(app).post('/api/auth/register').send({
      name: 'Jane', email: 'jane@example.com', password: 'password123',
    });
    const res = await request(app).post('/api/auth/register').send({
      name: 'Jane2', email: 'jane@example.com', password: 'password123',
    });
    expect(res.status).toBe(409);
  });

  it('rejects short password', async () => {
    const res = await request(app).post('/api/auth/register').send({
      name: 'Test', email: 'test@example.com', password: 'short',
    });
    expect(res.status).toBe(422);
  });
});

describe('POST /api/auth/login', () => {
  beforeEach(async () => {
    await request(app).post('/api/auth/register').send({
      name: 'Jane', email: 'jane@example.com', password: 'password123',
    });
  });

  it('returns tokens for valid credentials', async () => {
    const res = await request(app).post('/api/auth/login').send({
      email: 'jane@example.com', password: 'password123',
    });
    expect(res.status).toBe(200);
    expect(res.body.data.accessToken).toBeDefined();
    expect(res.body.data.refreshToken).toBeDefined();
  });

  it('rejects wrong password', async () => {
    const res = await request(app).post('/api/auth/login').send({
      email: 'jane@example.com', password: 'wrongpass',
    });
    expect(res.status).toBe(401);
  });

  it('rejects non-existent user', async () => {
    const res = await request(app).post('/api/auth/login').send({
      email: 'ghost@example.com', password: 'password123',
    });
    expect(res.status).toBe(401);
  });
});
