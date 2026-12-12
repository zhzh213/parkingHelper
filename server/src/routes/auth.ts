import crypto from 'crypto';
import { Router } from 'express';
import { pool } from '../db/pool.js';
import { requireAuth } from '../middleware/auth.js';
import {
  hashPassword,
  isValidChinesePhone,
  maskPhone,
  normalizePhone,
  signToken,
  verifyPassword,
} from '../utils/auth.js';

export const authRouter = Router();

function formatUserResponse(row: {
  id: string;
  phone: string;
  nickname: string;
  createdAt: string;
}) {
  return {
    id: row.id,
    phone: row.phone,
    maskedPhone: maskPhone(row.phone),
    nickname: row.nickname || maskPhone(row.phone),
    createdAt: row.createdAt,
  };
}

authRouter.post('/register', async (req, res) => {
  try {
    const phone = normalizePhone(req.body?.phone);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const nickname =
      typeof req.body?.nickname === 'string' ? req.body.nickname.trim().slice(0, 32) : '';

    if (!isValidChinesePhone(phone)) {
      res.status(400).json({ error: '请输入有效的 11 位中国大陆手机号' });
      return;
    }
    if (password.length < 6 || password.length > 64) {
      res.status(400).json({ error: '密码长度需在 6 到 64 位之间' });
      return;
    }

    const existing = await pool.query('SELECT id FROM users WHERE phone = $1 LIMIT 1', [phone]);
    if (existing.rows.length > 0) {
      res.status(409).json({ error: '该手机号已注册，请直接登录' });
      return;
    }

    const id = crypto.randomUUID();
    const passwordHash = hashPassword(password);
    const finalNickname = nickname || maskPhone(phone);

    const inserted = await pool.query<{
      id: string;
      phone: string;
      nickname: string;
      created_at: Date;
    }>(
      `
      INSERT INTO users (id, phone, nickname, password_hash)
      VALUES ($1, $2, $3, $4)
      RETURNING id, phone, nickname, created_at
      `,
      [id, phone, finalNickname, passwordHash]
    );

    const userRow = inserted.rows[0];
    const token = signToken({ userId: userRow.id, phone: userRow.phone });

    res.status(201).json({
      token,
      user: formatUserResponse({
        id: userRow.id,
        phone: userRow.phone,
        nickname: userRow.nickname,
        createdAt: userRow.created_at.toISOString(),
      }),
    });
  } catch (err: any) {
    if (err?.code === '23505') {
      res.status(409).json({ error: '该手机号已注册，请直接登录' });
      return;
    }
    console.error('[auth/register] Error:', err);
    res.status(500).json({ error: '注册失败，请稍后重试' });
  }
});

authRouter.post('/login', async (req, res) => {
  try {
    const phone = normalizePhone(req.body?.phone);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!isValidChinesePhone(phone)) {
      res.status(400).json({ error: '请输入有效的 11 位手机号' });
      return;
    }
    if (!password) {
      res.status(400).json({ error: '请输入密码' });
      return;
    }

    const result = await pool.query<{
      id: string;
      phone: string;
      nickname: string;
      password_hash: string;
      created_at: Date;
    }>(
      'SELECT id, phone, nickname, password_hash, created_at FROM users WHERE phone = $1 LIMIT 1',
      [phone]
    );

    const userRow = result.rows[0];
    if (!userRow || !verifyPassword(password, userRow.password_hash)) {
      res.status(401).json({ error: '手机号或密码错误' });
      return;
    }

    const token = signToken({ userId: userRow.id, phone: userRow.phone });
    res.json({
      token,
      user: formatUserResponse({
        id: userRow.id,
        phone: userRow.phone,
        nickname: userRow.nickname,
        createdAt: userRow.created_at.toISOString(),
      }),
    });
  } catch (err) {
    console.error('[auth/login] Error:', err);
    res.status(500).json({ error: '登录失败，请稍后重试' });
  }
});

authRouter.get('/me', requireAuth, (req, res) => {
  if (!req.user) {
    res.status(401).json({ error: '未登录' });
    return;
  }
  res.json({
    user: formatUserResponse(req.user),
  });
});
