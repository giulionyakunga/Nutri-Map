const express = require('express');
const path = require('path');
const { body, param } = require('express-validator');
const controller = require('./raw_material_producers.controller');
const { authenticate } = require('../../middleware/auth');
const { requireRole } = require('../../middleware/rbac');
const { validate } = require('../../middleware/errorHandler');

const router = express.Router();
const WRITE_ROLES = ['administrator', 'data_analyst', 'enumerator'];

router.get('/', controller.list);
router.get('/geojson', controller.geojson);

// Declared before '/:id' so it can never be shadowed by the id routes.
router.get('/image/:imageName', (req, res) => {
  // basename() blocks path traversal such as "..%2F..%2Fsecret"
  const imageName = path.basename(req.params.imageName);
  const imagePath = path.resolve(__dirname, '../../../images', imageName);

  res.sendFile(imagePath, (err) => {
    if (err && !res.headersSent) {
      res.status(404).json({ error: 'Image not found' });
    }
  });
});

router.get('/:id', param('id').isInt(), validate, controller.getOne);
router.get('/:id/profile', param('id').isInt(), validate, controller.getProfile);

// Kobo webhook: protected by the X-API-Key / X-Client-Id / X-Client-Secret
// headers checked inside controller.create (Kobo cannot send a user JWT).
router.post('/', controller.create);

router.put( 
  '/:id',
  authenticate,
  requireRole(...WRITE_ROLES),
  [
    param('id').isInt(),
    body('latitude').optional().isFloat({ min: -90, max: 90 }),
    body('longitude').optional().isFloat({ min: -180, max: 180 }),
    body('email').optional({ nullable: true }).isEmail()
  ],
  validate,
  controller.update
);

router.delete(
  '/:id',
  authenticate,
  requireRole('administrator'),
  param('id').isInt(),
  validate,
  controller.remove
);

module.exports = router;
