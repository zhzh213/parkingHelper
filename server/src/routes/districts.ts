import crypto from 'crypto';
import { Router } from 'express';
import { pool } from '../db/pool.js';
import { requireAuth } from '../middleware/auth.js';
import { maskPhone } from '../utils/auth.js';

export const districtsRouter = Router();

// All cloud parking endpoints require login
districtsRouter.use(requireAuth);

interface DistrictRow {
  id: string;
  name: string;
  lat: number | null;
  lng: number | null;
  needs_operation: boolean;
  free_duration: number;
  exit_duration: number;
  billing_cycle_minutes: number;
  payment_account: string;
  qr_code: string;
  note: string;
  created_by: string | null;
  client_id: string | null;
  updated_at: string | number;
  creator_phone?: string | null;
  creator_nickname?: string | null;
}

function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371_000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function mapDistrictRow(
  row: DistrictRow,
  currentUserId: string,
  distanceMeters: number | null = null
) {
  const isOwner = row.created_by !== null && row.created_by === currentUserId;
  const creatorLabel =
    row.created_by === null
      ? '系统预置'
      : isOwner
      ? '我上传的'
      : row.creator_nickname?.trim() || (row.creator_phone ? maskPhone(row.creator_phone) : '其他用户');

  return {
    id: row.id,
    clientId: row.client_id || undefined,
    name: row.name,
    lat: row.lat !== null && Number.isFinite(Number(row.lat)) ? Number(row.lat) : null,
    lng: row.lng !== null && Number.isFinite(Number(row.lng)) ? Number(row.lng) : null,
    needsOperation: Boolean(row.needs_operation),
    freeDuration: Number(row.free_duration) || 0,
    exitDuration: Number(row.exit_duration) || 15,
    billingCycleMinutes: Number(row.billing_cycle_minutes) || 60,
    paymentAccount: row.payment_account || '',
    qrCode: row.qr_code || '',
    note: row.note || '',
    updatedAt: Number(row.updated_at) || Date.now(),
    createdBy: row.created_by,
    creatorLabel,
    isOwner,
    distanceMeters,
  };
}

function parseDistrictPayload(body: any): {
  error?: string;
  data?: {
    clientId: string | null;
    name: string;
    lat: number | null;
    lng: number | null;
    needsOperation: boolean;
    freeDuration: number;
    exitDuration: number;
    billingCycleMinutes: number;
    paymentAccount: string;
    qrCode: string;
    note: string;
  };
} {
  const name = typeof body?.name === 'string' ? body.name.trim() : '';
  if (!name) {
    return { error: '请输入商圈 / 停车场名称' };
  }
  if (name.length > 100) {
    return { error: '名称不能超过 100 个字符' };
  }

  const rawClientId =
    typeof body?.clientId === 'string' && body.clientId.trim()
      ? body.clientId.trim().slice(0, 100)
      : typeof body?.id === 'string' && body.id.trim()
      ? body.id.trim().slice(0, 100)
      : null;

  const rawLat = body?.lat;
  const rawLng = body?.lng;
  const lat =
    rawLat === null || rawLat === undefined || rawLat === '' ? null : Number(rawLat);
  const lng =
    rawLng === null || rawLng === undefined || rawLng === '' ? null : Number(rawLng);

  if (lat !== null && (!Number.isFinite(lat) || Math.abs(lat) > 90)) {
    return { error: '纬度格式无效' };
  }
  if (lng !== null && (!Number.isFinite(lng) || Math.abs(lng) > 180)) {
    return { error: '经度格式无效' };
  }

  const hasBothCoords = lat !== null && lng !== null && !(lat === 0 && lng === 0);

  const freeDuration = Number(body?.freeDuration ?? 0);
  if (!Number.isFinite(freeDuration) || freeDuration < 0 || freeDuration > 72) {
    return { error: '免费停车时长无效' };
  }

  const exitDuration = Math.round(Number(body?.exitDuration ?? 15));
  if (!Number.isFinite(exitDuration) || exitDuration < 1 || exitDuration > 240) {
    return { error: '出场宽限时长无效' };
  }

  const billingCycleMinutes = Math.round(Number(body?.billingCycleMinutes ?? 60));
  if (!Number.isFinite(billingCycleMinutes) || billingCycleMinutes < 10 || billingCycleMinutes > 240) {
    return { error: '计费递增周期无效' };
  }

  const paymentAccount =
    typeof body?.paymentAccount === 'string' ? body.paymentAccount.trim().slice(0, 120) : '';
  const note = typeof body?.note === 'string' ? body.note.trim().slice(0, 500) : '';
  const qrCode = typeof body?.qrCode === 'string' ? body.qrCode : '';
  if (qrCode.length > 2_000_000) {
    return { error: '二维码图片过大，请重新压缩后上传' };
  }

  return {
    data: {
      clientId: rawClientId,
      name,
      lat: hasBothCoords ? lat : null,
      lng: hasBothCoords ? lng : null,
      needsOperation: Boolean(body?.needsOperation),
      freeDuration,
      exitDuration,
      billingCycleMinutes,
      paymentAccount,
      qrCode,
      note,
    },
  };
}

async function queryNearbyDistricts(
  currentUserId: string,
  lat: number | null,
  lng: number | null,
  radiusKm: number | null
) {
  const result = await pool.query<DistrictRow>(
    `
    SELECT
      d.id, d.name, d.lat, d.lng, d.needs_operation, d.free_duration,
      d.exit_duration, d.billing_cycle_minutes, d.payment_account,
      d.qr_code, d.note, d.created_by, d.client_id, d.updated_at,
      u.phone AS creator_phone,
      u.nickname AS creator_nickname
    FROM districts d
    LEFT JOIN users u ON d.created_by = u.id
    ORDER BY d.updated_at DESC
    `
  );

  const mapped = result.rows.map((row) => {
    const rowLat = row.lat !== null && Number.isFinite(Number(row.lat)) ? Number(row.lat) : null;
    const rowLng = row.lng !== null && Number.isFinite(Number(row.lng)) ? Number(row.lng) : null;
    const dist =
      lat !== null && lng !== null && rowLat !== null && rowLng !== null
        ? Math.round(haversineMeters(lat, lng, rowLat, rowLng))
        : null;
    return mapDistrictRow(row, currentUserId, dist);
  });

  const filtered =
    radiusKm !== null && radiusKm > 0 && lat !== null && lng !== null
      ? mapped.filter((d) => d.distanceMeters !== null && d.distanceMeters <= radiusKm * 1000)
      : mapped;

  filtered.sort((a, b) => {
    if (a.distanceMeters === null && b.distanceMeters === null) {
      return (b.updatedAt || 0) - (a.updatedAt || 0);
    }
    if (a.distanceMeters === null) return 1;
    if (b.distanceMeters === null) return -1;
    return a.distanceMeters - b.distanceMeters;
  });

  return filtered;
}

// GET /api/districts/nearby - read-only nearby parking lots sorted by GPS distance
districtsRouter.get('/nearby', async (req, res) => {
  try {
    const rawLat = req.query.lat;
    const rawLng = req.query.lng;
    const rawRadius = req.query.radiusKm;

    const lat = rawLat !== undefined && rawLat !== '' ? Number(rawLat) : null;
    const lng = rawLng !== undefined && rawLng !== '' ? Number(rawLng) : null;
    const validCoords =
      lat !== null &&
      lng !== null &&
      Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      Math.abs(lat) <= 90 &&
      Math.abs(lng) <= 180;

    const radiusNum = rawRadius !== undefined && rawRadius !== '' ? Number(rawRadius) : null;
    const radiusKm =
      radiusNum !== null && Number.isFinite(radiusNum) && radiusNum > 0 ? radiusNum : null;

    const districts = await queryNearbyDistricts(
      req.user!.id,
      validCoords ? lat : null,
      validCoords ? lng : null,
      radiusKm
    );

    res.json({ districts });
  } catch (err) {
    console.error('[districts/nearby] Error:', err);
    res.status(500).json({ error: '读取附近停车场失败' });
  }
});

// GET /api/districts - alias for read-only list
districtsRouter.get('/', async (req, res) => {
  try {
    const districts = await queryNearbyDistricts(req.user!.id, null, null, null);
    res.json({ districts });
  } catch (err) {
    console.error('[districts/GET] Error:', err);
    res.status(500).json({ error: '读取停车场列表失败' });
  }
});

// Helper: insert once (append-only, no edit/delete on server)
async function insertUploadOnly(
  userId: string,
  d: NonNullable<ReturnType<typeof parseDistrictPayload>['data']>
): Promise<{ inserted: boolean; id: string | null }> {
  // Skip system default placeholder if somehow passed
  if (d.clientId === 'default-2' || d.clientId === 'default-skp') {
    return { inserted: false, id: null };
  }

  // Deduplicate by (created_by, client_id) OR same user + exact same name & coords
  if (d.clientId) {
    const existsByClient = await pool.query<{ id: string }>(
      'SELECT id FROM districts WHERE created_by = $1 AND client_id = $2 LIMIT 1',
      [userId, d.clientId]
    );
    if (existsByClient.rows.length > 0) {
      return { inserted: false, id: existsByClient.rows[0].id };
    }
  }

  const existsByName = await pool.query<{ id: string }>(
    `
    SELECT id FROM districts
    WHERE LOWER(TRIM(name)) = LOWER($1)
      AND (
        (lat IS NULL AND $2::double precision IS NULL)
        OR (ABS(lat - $2::double precision) < 0.0005 AND ABS(lng - $3::double precision) < 0.0005)
      )
    LIMIT 1
    `,
    [d.name, d.lat, d.lng]
  );
  if (existsByName.rows.length > 0) {
    return { inserted: false, id: existsByName.rows[0].id };
  }

  const id = crypto.randomUUID();
  const updatedAt = Date.now();
  const res = await pool.query<{ id: string }>(
    `
    INSERT INTO districts (
      id, name, lat, lng, needs_operation, free_duration, exit_duration,
      billing_cycle_minutes, payment_account, qr_code, note, created_by, client_id, updated_at
    ) VALUES (
      $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14
    )
    ON CONFLICT DO NOTHING
    RETURNING id
    `,
    [
      id,
      d.name,
      d.lat,
      d.lng,
      d.needsOperation,
      d.freeDuration,
      d.exitDuration,
      d.billingCycleMinutes,
      d.paymentAccount,
      d.qrCode,
      d.note,
      userId,
      d.clientId,
      updatedAt,
    ]
  );

  return {
    inserted: res.rows.length > 0,
    id: res.rows[0]?.id || null,
  };
}

// POST /api/districts - auto-upload a single parking lot (append-only, no edit/delete)
districtsRouter.post('/', async (req, res) => {
  try {
    const currentUser = req.user!;
    const parsed = parseDistrictPayload(req.body);
    if (parsed.error || !parsed.data) {
      res.status(400).json({ error: parsed.error || '请求参数无效' });
      return;
    }

    const result = await insertUploadOnly(currentUser.id, parsed.data);
    res.status(result.inserted ? 201 : 200).json({
      ok: true,
      uploaded: result.inserted,
      id: result.id,
    });
  } catch (err) {
    console.error('[districts/POST] Error:', err);
    res.status(500).json({ error: '上传停车场失败' });
  }
});

// POST /api/districts/sync - startup batch auto-upload of client's maintained list (append-only)
districtsRouter.post('/sync', async (req, res) => {
  try {
    const currentUser = req.user!;
    const items = Array.isArray(req.body?.districts) ? req.body.districts : null;
    if (!items) {
      res.status(400).json({ error: '缺少 districts 数组参数' });
      return;
    }

    let uploadedCount = 0;
    let skippedCount = 0;
    const limited = items.slice(0, 200);

    for (const raw of limited) {
      const parsed = parseDistrictPayload(raw);
      if (parsed.error || !parsed.data) {
        skippedCount += 1;
        continue;
      }
      const r = await insertUploadOnly(currentUser.id, parsed.data);
      if (r.inserted) {
        uploadedCount += 1;
      } else {
        skippedCount += 1;
      }
    }

    res.json({
      ok: true,
      uploadedCount,
      skippedCount,
    });
  } catch (err) {
    console.error('[districts/sync] Error:', err);
    res.status(500).json({ error: '同步停车场到服务器失败' });
  }
});

// Cloud pool is strictly append-only: editing and deleting on the server are disabled
districtsRouter.put('/:id', (_req, res) => {
  res.status(403).json({ error: '云端停车场库不支持编辑操作' });
});

districtsRouter.delete('/:id', (_req, res) => {
  res.status(403).json({ error: '云端停车场库不支持删除操作' });
});
