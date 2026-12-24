const logger = require('../utils/logger');

const DEFAULT_COUNTRY = (process.env.GEOAPIFY_COUNTRY || 'in').toLowerCase();
const GEOAPIFY_BASE = 'https://api.geoapify.com/v1';

const getApiKey = () => (process.env.GEOAPIFY_API_KEY || '').trim();

const formatDistanceKm = (meters) => Math.round((meters / 1000) * 100) / 100;

const formatDurationText = (seconds) => {
  const totalMin = Math.max(1, Math.round(seconds / 60));
  if (totalMin < 60) return `${totalMin} min`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return m > 0 ? `${h} hr ${m} min` : `${h} hr`;
};

const isValidCoords = (coords) =>
  Boolean(
    coords &&
      Number.isFinite(coords.latitude) &&
      Number.isFinite(coords.longitude) &&
      coords.latitude >= -90 &&
      coords.latitude <= 90 &&
      coords.longitude >= -180 &&
      coords.longitude <= 180
  );

/** Forward-geocode a free-text address via Geoapify Search API when coordinates aren't already known. */
const geocodeAddress = async (text, apiKey) => {
  const url = new URL(`${GEOAPIFY_BASE}/geocode/search`);
  url.searchParams.set('text', String(text).trim());
  url.searchParams.set('filter', `countrycode:${DEFAULT_COUNTRY}`);
  url.searchParams.set('limit', '1');
  url.searchParams.set('apiKey', apiKey);

  const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!response.ok) return null;
  const json = await response.json().catch(() => ({}));
  const props = json.features?.[0]?.properties;
  if (!props || !Number.isFinite(props.lat) || !Number.isFinite(props.lon)) {
    return null;
  }
  return {
    latitude: props.lat,
    longitude: props.lon,
    label: props.formatted || String(text).trim(),
    placeId: props.place_id || null,
  };
};

/**
 * GET /api/maps/autocomplete?input=...
 * Proxies Geoapify Address Autocomplete API (keeps API key strictly server-side).
 */
const autocomplete = async (req, res, next) => {
  const key = getApiKey();
  if (!key) {
    return res.status(503).json({
      success: false,
      code: 'MAPS_NOT_CONFIGURED',
      message: 'Geoapify API key is not configured on the server.',
      suggestions: [],
    });
  }

  const input = typeof req.query.input === 'string' ? req.query.input.trim() : '';
  if (input.length < 2 || input.length > 120) {
    return res.json({ success: true, suggestions: [] });
  }

  try {
    const url = new URL(`${GEOAPIFY_BASE}/geocode/autocomplete`);
    url.searchParams.set('text', input);
    url.searchParams.set('filter', `countrycode:${DEFAULT_COUNTRY}`);
    url.searchParams.set('limit', '6');
    url.searchParams.set('apiKey', key);

    const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
    const json = await response.json().catch(() => ({}));

    if (!response.ok) {
      logger.warn({ requestId: req.id, status: response.status }, 'Geoapify autocomplete failed');
      return res.status(503).json({
        success: false,
        code: 'MAPS_UNAVAILABLE',
        message: 'Location suggestions are temporarily unavailable.',
        suggestions: [],
      });
    }

    const suggestions = (json.features || [])
      .map((f) => f.properties)
      .filter((p) => p && p.formatted)
      .map((p) => ({
        placeId: p.place_id || null,
        label: p.formatted,
        mainText: p.name || p.address_line1 || p.formatted,
        secondaryText: p.address_line2 || [p.city, p.state, p.postcode].filter(Boolean).join(', '),
        latitude: Number.isFinite(p.lat) ? p.lat : null,
        longitude: Number.isFinite(p.lon) ? p.lon : null,
      }));

    return res.json({ success: true, provider: 'geoapify', suggestions });
  } catch (err) {
    logger.warn({ requestId: req.id, err: err.message }, 'Geoapify autocomplete error');
    return next(err);
  }
};

/**
 * GET /api/maps/reverse-geocode?lat=...&lng=...
 * Converts browser GPS coordinates into a readable address via Geoapify.
 */
const reverseGeocode = async (req, res) => {
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180
  ) {
    return res.status(400).json({
      success: false,
      message: 'Valid lat (-90..90) and lng (-180..180) query parameters are required.',
    });
  }

  const formattedCoords = `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
  const key = getApiKey();
  if (!key) {
    return res.status(503).json({
      success: false,
      code: 'MAPS_NOT_CONFIGURED',
      formattedCoords,
      message: 'Geoapify API key is not configured on the server.',
    });
  }

  try {
    const url = new URL(`${GEOAPIFY_BASE}/geocode/reverse`);
    url.searchParams.set('lat', String(lat));
    url.searchParams.set('lon', String(lng));
    url.searchParams.set('apiKey', key);

    const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
    const json = await response.json().catch(() => ({}));

    if (!response.ok) {
      logger.warn({ requestId: req.id, status: response.status }, 'Geoapify reverse geocode failed');
      return res.status(503).json({
        success: false,
        code: 'MAPS_UNAVAILABLE',
        formattedCoords,
        message: 'Unable to resolve address right now; coordinates captured.',
      });
    }

    const top = json.features?.[0]?.properties;
    return res.json({
      success: true,
      provider: 'geoapify',
      address: top?.formatted || formattedCoords,
      placeId: top?.place_id || null,
      lat,
      lng,
      formattedCoords,
    });
  } catch (err) {
    logger.warn({ requestId: req.id, err: err.message }, 'Geoapify reverse geocode error');
    return res.status(503).json({
      success: false,
      code: 'MAPS_UNAVAILABLE',
      formattedCoords,
      message: 'Unable to resolve address right now; coordinates captured.',
    });
  }
};

/**
 * POST /api/maps/distance
 * Computes driving distance & estimated travel time via Geoapify Routing API.
 * Uses provided coordinates directly when available; otherwise forward-geocodes text.
 */
const distanceMatrix = async (req, res, next) => {
  const key = getApiKey();
  if (!key) {
    return res.status(503).json({
      success: false,
      code: 'MAPS_NOT_CONFIGURED',
      message: 'Geoapify API key is not configured on the server.',
    });
  }

  const { origin, destination, originCoords, destinationCoords } = req.body || {};
  const hasOrigin = isValidCoords(originCoords) || (typeof origin === 'string' && origin.trim().length >= 2);
  const hasDest = isValidCoords(destinationCoords) || (typeof destination === 'string' && destination.trim().length >= 2);
  if (!hasOrigin || !hasDest) {
    return res.status(400).json({
      success: false,
      message: 'Both origin and destination are required.',
    });
  }

  try {
    const startCoords = isValidCoords(originCoords)
      ? originCoords
      : await geocodeAddress(origin, key);
    const endCoords = isValidCoords(destinationCoords)
      ? destinationCoords
      : await geocodeAddress(destination, key);

    if (!startCoords || !endCoords) {
      return res.status(404).json({
        success: false,
        code: 'LOCATION_NOT_FOUND',
        message: 'Could not locate one or both addresses. Pick a suggestion from the dropdown.',
      });
    }

    const url = new URL(`${GEOAPIFY_BASE}/routing`);
    url.searchParams.set(
      'waypoints',
      `${startCoords.latitude},${startCoords.longitude}|${endCoords.latitude},${endCoords.longitude}`
    );
    url.searchParams.set('mode', 'drive');
    url.searchParams.set('apiKey', key);

    const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
    const json = await response.json().catch(() => ({}));

    if (!response.ok) {
      logger.warn({ requestId: req.id, status: response.status }, 'Geoapify routing failed');
      return res.status(503).json({
        success: false,
        code: 'MAPS_UNAVAILABLE',
        message: 'Distance calculation is temporarily unavailable.',
      });
    }

    const props = json.features?.[0]?.properties;
    if (!props || typeof props.distance !== 'number') {
      return res.status(404).json({
        success: false,
        code: 'ROUTE_NOT_FOUND',
        message: 'No driving route found between the selected locations.',
      });
    }

    const distanceMeters = Math.round(props.distance);
    const distanceKm = formatDistanceKm(distanceMeters);
    const durationSeconds = Math.round(props.time || 0);
    const durationMinutes = Math.max(1, Math.round(durationSeconds / 60));

    return res.json({
      success: true,
      provider: 'geoapify',
      distanceMeters,
      distanceKm,
      distanceText: `${distanceKm} km`,
      durationSeconds,
      durationMinutes,
      durationText: formatDurationText(durationSeconds),
    });
  } catch (err) {
    logger.warn({ requestId: req.id, err: err.message }, 'Geoapify routing error');
    return next(err);
  }
};

module.exports = {
  autocomplete,
  reverseGeocode,
  distanceMatrix,
  formatDistanceKm,
  formatDurationText,
  isValidCoords,
};
