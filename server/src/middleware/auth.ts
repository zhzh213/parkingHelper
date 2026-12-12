import type { Request, Response, NextFunction } from 'express';
import { pool } from '../db/pool.js';
import { verifyToken } from '../utils/auth.js';

export interface AuthenticatedUser {
  id: string;
  phone: string;
  nickname: string;
  createdAt: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}

export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: '请先登录后再访问云端停车场数据' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: '登录凭证无效，请重新登录' });
    return;
  }

  try {
    const payload = verifyToken(token);
    const result = await pool.query<{
      id: string;
      phone: string;
      nickname: string;
      created_at: Date;
    }>('SELECT id, phone, nickname, created_at FROM users WHERE id = $1 LIMIT 1', [
      payload.userId,
    ]);

    const userRow = result.rows[0];
    if (!userRow) {
      res.status(401).json({ error: '账号不存在或登录已失效，请重新登录' });
      return;
    }

    req.user = {
      id: userRow.id,
      phone: userRow.phone,
      nickname: userRow.nickname,
      createdAt: userRow.created_at.toISOString(),
    };
    next();
  } catch {
    res.status(401).json({ error: '登录已过期或凭证无效，请重新登录' });
  }
}
