const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const {
  formatDistanceKm,
  formatDurationText,
  isValidCoords,
} = require('../src/controllers/mapsController');
const { createAuditSchema } = require('../src/schemas/auditSchemas');

describe('Geoapify maps proxy helpers', () => {
  it('formats distance in km and durations cleanly', () => {
    assert.equal(formatDistanceKm(35300), 35.3);
    assert.equal(formatDistanceKm(850), 0.85);
    assert.equal(formatDurationText(1819), '30 min');
    assert.equal(formatDurationText(3600), '1 hr');
    assert.equal(formatDurationText(5400), '1 hr 30 min');
  });

  it('validates coordinate ranges strictly', () => {
    assert.equal(isValidCoords({ latitude: 12.4265, longitude: 79.8981 }), true);
    assert.equal(isValidCoords({ latitude: 91, longitude: 80 }), false);
    assert.equal(isValidCoords({ latitude: 12, longitude: -181 }), false);
    assert.equal(isValidCoords(null), false);
  });

  it('validates tripMeta distance, duration, and long Geoapify placeId (>256 chars)', () => {
    const longPlaceId = '51' + 'a'.repeat(350);
    const res = createAuditSchema.safeParse({
      ambulanceNumberPlate: 'TN-19-BX-2772',
      templateId: '507f1f77bcf86cd799439011',
      tripMeta: {
        tripType: 'EMERGENCY',
        from: 'Melmaruvathur Adhiparasakthi Institute of Medical Sciences',
        to: 'Chengalpattu GH',
        fromPlaceId: longPlaceId,
        toPlaceId: longPlaceId,
        distanceKm: 35.3,
        distanceText: '35.3 km',
        durationMinutes: 30,
        durationText: '30 min',
      },
      geo: { latitude: 12.43334, longitude: 79.81425 },
      responses: [{ key: 'air_tyre_wheels', value: 'Good' }],
    });
    assert.equal(res.success, true);
  });
});
