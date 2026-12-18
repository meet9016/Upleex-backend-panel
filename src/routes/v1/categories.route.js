const express = require('express');
const validate = require('../../middlewares/validate');
const catchAsync = require('../../utils/catchAsync');
const { categoriesController } = require('../../controllers');
const upload = require('../../middlewares/upload');

const router = express.Router();

router.post(
  '/create-category',
  upload.single('image'),
  validate(categoriesController.createCategory.validation),
  catchAsync(categoriesController.createCategory.handler)
);

// Temporary endpoint to easily migrate slugs on the live server
router.get('/migrate-slugs', catchAsync(categoriesController.migrateSlugs.handler));

router.get('/getall', catchAsync(categoriesController.getAllCategories.handler));

router.get('/custom-attributes', catchAsync(categoriesController.getCustomAttributes.handler));

router.put(
  '/custom-attributes',
  validate(categoriesController.updateCustomAttributes.validation),
  catchAsync(categoriesController.updateCustomAttributes.handler)
);

router.get(
  '/getById/:_id',
  catchAsync(categoriesController.getCategoryById.handler)
);

router.put(
  '/update/:_id',
  upload.single('image'),
  validate(categoriesController.updateCategory.validation),
  catchAsync(categoriesController.updateCategory.handler)
);

router.delete(
  '/delete/:_id',
  catchAsync(categoriesController.deleteCategory.handler)
);
router.delete(
  '/bulk-delete',
  validate(categoriesController.bulkDeleteCategories.validation),
  catchAsync(categoriesController.bulkDeleteCategories.handler)
);

module.exports = router;

