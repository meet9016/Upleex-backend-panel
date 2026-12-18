const express = require('express');
const validate = require('../../middlewares/validate');
const auth = require('../../middlewares/auth');
const catchAsync = require('../../utils/catchAsync');
const upload = require('../../middlewares/upload');
const { productsController } = require('../../controllers');
const bulkProductController = require('../../controllers/bulkProduct.controller');
const productApprovalController = require('../../controllers/productApproval.controller');

const router = express.Router();

router.post(
  '/generate-sku',
  auth(),
  upload.none(),
  validate(productsController.generateSKUAPI.validation),
  catchAsync(productsController.generateSKUAPI.handler)
);

router.post(
  '/create-product',
  auth(),
  upload.fields([
    { name: 'product_main_image', maxCount: 1 },
    { name: 'image', maxCount: 4 }
  ]),
  validate(productsController.createProduct.validation),
  catchAsync(productsController.createProduct.handler)
);

router.post(
  '/generate-sku',
  auth(),
  validate(productsController.generateSku.validation),
  catchAsync(productsController.generateSku.handler)
);

router.get(
  '/getall',
  auth(true), // Optional auth to detect vendor if logged in
  catchAsync(productsController.getAllProducts.handler)
);

router.get(
  '/related-products',
  auth(true),
  validate(productsController.getRelatedProducts.validation),
  catchAsync(productsController.getRelatedProducts.handler)
);

router.get(
  '/getById/:_id',
  auth(true),
  catchAsync(productsController.getProductById.handler)
);

router.put(
  '/update/:_id',
  auth(),
  upload.fields([
    { name: 'product_main_image', maxCount: 1 },
    { name: 'image', maxCount: 4 }
  ]),
  validate(productsController.updateProduct.validation),
  catchAsync(productsController.updateProduct.handler)
);

router.delete(
  '/delete/:_id',
  auth(),
  catchAsync(productsController.deleteProduct.handler)
);

router.post(
  '/bulk-deactivate',
  auth(),
  upload.none(),
  validate(productsController.bulkDeactivateProducts.validation),
  catchAsync(productsController.bulkDeactivateProducts.handler)
);

router.post(
  '/bulk-delete',
  auth(),
  upload.none(),
  validate(productsController.bulkDeleteProducts.validation),
  catchAsync(productsController.bulkDeleteProducts.handler)
);

router.get(
  '/bulk-template',
  auth(),
  catchAsync(bulkProductController.downloadBulkTemplate.handler)
);

router.post(
  '/parse-bulk-excel',
  auth(),
  upload.single('file'),
  catchAsync(bulkProductController.parseBulkExcel.handler)
);

router.post(
  '/bulk-create',
  auth(),
  upload.any(),
  catchAsync(bulkProductController.bulkCreateProducts.handler)
);

router.get(
  '/bulk-images',
  auth(),
  catchAsync(bulkProductController.getBulkImages.handler)
);

router.post(
  '/bulk-images',
  auth(),
  upload.array('images', 50),
  catchAsync(bulkProductController.uploadBulkImages.handler)
);

router.post(
  '/bulk-images/bulk-delete',
  auth(),
  upload.none(),
  catchAsync(bulkProductController.bulkDeleteBulkImages.handler)
);

router.delete(
  '/bulk-images/:id',
  auth(),
  catchAsync(bulkProductController.deleteBulkImage.handler)
);
router.post(
  '/web-vendor-product-list',
  auth(true),
  upload.none(),
  validate(productsController.getVendorProducts.validation),
  catchAsync(productsController.getVendorProducts.handler)
);

router.post(
  '/web-vendor-products',
  auth(true),
  upload.none(),
  validate(productsController.getVendorProducts.validation),
  catchAsync(productsController.getVendorProducts.handler)
);

// Admin approval routes
router.get(
  '/vendors/getall',
  auth(),
  catchAsync(productApprovalController.getAllVendors.handler)
);

router.get(
  '/vendor/:vendorId',
  auth(),
  catchAsync(productApprovalController.getVendorProducts.handler)
);

router.put(
  '/approve/:productId',
  auth(),
  validate(productApprovalController.approveProduct.validation),
  catchAsync(productApprovalController.approveProduct.handler)
);

// Vendor visibility toggle
router.post(
  '/toggle-visibility',
  auth(),
  upload.none(),
  validate(productsController.toggleProductVisibility.validation),
  catchAsync(productsController.toggleProductVisibility.handler)
);

router.post(
  '/bulk-approve',
  auth(),
  validate(productApprovalController.bulkApproveProducts.validation),
  catchAsync(productApprovalController.bulkApproveProducts.handler)
);

router.post(
  '/bulk-reject',
  auth(),
  validate(productApprovalController.bulkRejectProducts.validation),
  catchAsync(productApprovalController.bulkRejectProducts.handler)
);


// Rent availability (booked dates & latest return date)
router.get(
  '/rent-availability/:productId',
  auth(true),
  catchAsync(productsController.getRentAvailability.handler)
);

module.exports = router;
