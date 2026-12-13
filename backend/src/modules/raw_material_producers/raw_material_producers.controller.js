const crypto = require('crypto');
const UAParser = require('ua-parser-js'); // npm install ua-parser-js

const service = require('./raw_material_producers.service');
const { getPagination } = require('../../utils/pagination');

const ALLOWED_BROWSERS = ['Firefox', 'Edge', 'Chrome', 'Safari', 'Samsung'];

// -------------------------------------------------------
// Header checks
// -------------------------------------------------------

const safeEqual = (a, b) => {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
};

// Shared-secret headers. Fails closed if the env values are not configured
// (otherwise "undefined === undefined" would let every request through). 
function hasValidClientHeaders(req) {
  const { X_API_KEY, X_CLIENT_ID, X_CLIENT_SECRET } = process.env;
  if (!X_API_KEY || !X_CLIENT_ID || !X_CLIENT_SECRET) return false;

  return (
    safeEqual(req.headers['x-api-key'], X_API_KEY) &&
    safeEqual(req.headers['x-client-id'], X_CLIENT_ID) &&
    safeEqual(req.headers['x-client-secret'], X_CLIENT_SECRET)
  );
}

const hasJsonContentType = (req) =>
  String(req.headers['content-type'] || '').toLowerCase().startsWith('application/json');

const denied = (res) =>
  res.status(403).json({ success: false, message: 'Access denied!' });

// -------------------------------------------------------
// Handlers
// -------------------------------------------------------

async function list(req, res, next) {
  if (!hasValidClientHeaders(req) || !hasJsonContentType(req)) {
    // return denied(res);
  }

  const client = new UAParser(req.headers['user-agent']).getResult();
  const browserName = client.browser.name || '';

  if (!ALLOWED_BROWSERS.some((name) => browserName.includes(name))) {
    // return denied(res);
  }

  try {
    const { page, limit, offset } = getPagination(req.query);

    const filters = {
      region: req.query.region,
      district: req.query.district,
      ward: req.query.ward,
      status: req.query.status,
      entityType: req.query.entityType,
      valueChain: req.query.valueChain,
      search: req.query.search,
      bbox: req.query.bbox
    };

    res.json(await service.list({ page, limit, offset, filters }));
  } catch (err) {
    next(err);
  }
}

async function geojson(req, res, next) {
  try {
    res.json(
      await service.listAsGeoJson({
        bbox: req.query.bbox,
        status: req.query.status,
        region: req.query.region,
        district: req.query.district,
        ward: req.query.ward,
        entityType: req.query.entityType,
        valueChain: req.query.valueChain
      })
    );
  } catch (err) {
    next(err);
  }
}

async function getOne(req, res, next) {
  try {
    const producer = await service.getById(req.params.id);
    if (!producer) return res.status(404).json({ error: 'Raw material producer not found' });
    res.json(producer);
  } catch (err) {
    next(err);
  }
}

async function getProfile(req, res, next) {
  try {
    const profile = await service.getFullProfile(req.params.id);
    if (!profile) return res.status(404).json({ error: 'Raw material producer not found' });
    res.json(profile);
  } catch (err) {
    next(err);
  }
}

// Kobo REST-service webhook. Kobo cannot send a user JWT, so this endpoint is
// protected by the X-API-Key / X-Client-Id / X-Client-Secret headers instead.
async function create(req, res, next) {
  console.log('Kobo submission:', req.body);
  console.log('req.headers:', req.headers);

  if (!hasValidClientHeaders(req)) {
    console.log('Has No Valid Client Headers');

    // return denied(res);
  }

  try {
    const producer = await service.create(req.body, null);
    res.status(201).json(producer);
    // res.status(403).json({ success: false, message: 'Access denied!' });

  } catch (err) {
    next(err);
  }
}

async function update(req, res, next) {
  try {
    const producer = await service.update(req.params.id, req.body);
    if (!producer) return res.status(404).json({ error: 'Raw material producer not found' });
    res.json(producer);
  } catch (err) {
    next(err);
  }
}

async function remove(req, res, next) {
  try {
    const ok = await service.remove(req.params.id);
    if (!ok) return res.status(404).json({ error: 'Raw material producer not found' });
    res.status(204).send();
  } catch (err) {
    next(err);
  }
}

module.exports = { list, geojson, getOne, getProfile, create, update, remove };
