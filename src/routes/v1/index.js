const express = require('express');
const authRoute = require('./auth.route');
const blogsRoute = require('./blogs.route');
const categoriesRoute = require('./categories.route');
const subCategoriesRoute = require('./subcategories.route');
const productsRoute = require('./products.route');
const dropdownsRoute = require('./dropdowns.route');
const faqsRoute = require('./faqs.route');
const getQuoteRoute = require('./getquote.route');
const cartRoute = require('./cart.route');
const wishlistRoute = require('./wishlist.route');
const reviewRoute = require('./review.route');
const vendorKycRoute = require('./vendorKyc.route');
const vendorAuthRoute = require('../../routes/vendor/auth.route');
const adminRoute = require('./admin.route');
const validate = require('../../middlewares/validate');
const catchAsync = require('../../utils/catchAsync');
const upload = require('../../middlewares/upload');
const { productsController } = require('../../controllers');
const listingPlanPurchaseRoute = require('./listingPlanPurchase.route');
const listingPlanRoute = require('./listingPlan.route');
const servicePlanRoute = require('./servicePlan.route');
const serviceListingPlanPurchaseRoute = require('./serviceListingPlanPurchase.route');
const servicePriorityPlanRoute = require('./servicePriorityPlan.route');
const servicePriorityPlanPurchaseRoute = require('./servicePriorityPlanPurchase.route');
const priorityPlanRoute = require('./priorityPlan.route');
const exportRoute = require('./export.route');
const paymentRoute = require('./payment.route');
const vendorOrdersRoute = require('./vendorOrders.route');
const vendorPaymentsRoute = require('./vendorPayments.route');
const servicesRoute = require('./services.route');
const serviceCategoriesRoute = require('./serviceCategories.route');
const walletRoute = require('./wallet.route');
const bannersRoute = require('./banners.route');
const contactsRoute = require('./contacts.route');
const vendorDashboardRoute = require('./vendorDashboard.route');
const rentalBoostPlanRoute = require('./rentalBoostPlan.route');
const adminOrdersRoute = require('./adminOrders.route');
const invoiceRoute = require('./invoice.route');
const notificationRoute = require('./notification.route');
const vendorReportRoute = require('./vendorReport.route');
const appVersionRoute = require('./appVersion.route');
const generalPlanRoute = require('./generalPlan.route');
const dynamicPageRoute = require('./dynamicPage.route');
const settingsRoute = require('./settings.route');
const addressRoute = require('./address.route');
const shippingRoute = require('./shipping.route');
const webhooksRoute = require('./webhooks.route');
const topVendorsRoute = require('../vendor/topVendors.route');
const vendorShiprocketRoute = require('./vendorShiprocket.route');
const sitemapRoute = require('./sitemap.route');
const supportChatRoute = require('./supportChat.route');
const auth = require('../../middlewares/auth');

const router = express.Router();

router.post(
  '/web-product-suggestion-list',
  upload.none(),
  validate(productsController.webProductSuggestionList.validation),
  catchAsync(productsController.webProductSuggestionList.handler)
);

router.post(
  '/web-search-product-list',
  auth(true),
  upload.none(),
  validate(productsController.webSearchProductList.validation),
  catchAsync(productsController.webSearchProductList.handler)
);

const defaultRoutes = [
  {
    path: '/auth',
    route: authRoute,
  },
  {
    path: '/blogs',
    route: blogsRoute,
  },
  {
    path: '/categories',
    route: categoriesRoute,
  },
  {
    path: '/subcategories',
    route: subCategoriesRoute,
  },
  {
    path: '/products',
    route: productsRoute,
  },
  {
    path: '/dropdowns',
    route: dropdownsRoute,
  },
  {
    path: '/faqs',
    route: faqsRoute,
  },
  {
    path: '/',
    route: vendorKycRoute,
  },
  {
    path: '/vendor/auth',
    route: vendorAuthRoute,
  },
  {
    path: '/quote',
    route: getQuoteRoute,
  },
  {
    path: '/cart',
    route: cartRoute,
  },
  {
    path: '/wishlist',
    route: wishlistRoute,
  },
  {
    path: '/sitemap',
    route: sitemapRoute,
  },
  {
    path: '/reviews',
    route: reviewRoute,
  },
  {
    path: '/admin',
    route: adminRoute,
  },
  {
    path: '/listing-plans',
    route: listingPlanPurchaseRoute,
  },
  {
    path: '/plans',
    route: listingPlanRoute,
  },
  {
    path: '/service-plans',
    route: servicePlanRoute,
  },
  {
    path: '/service-listing-plans',
    route: serviceListingPlanPurchaseRoute,
  },
  {
    path: '/service-priority-plans',
    route: servicePriorityPlanRoute,
  },
  {
    path: '/service-priority-purchases',
    route: servicePriorityPlanPurchaseRoute,
  },
  {
    path: '/priority-plans',
    route: priorityPlanRoute,
  },
  {
    path: '/export',
    route: exportRoute,
  },
  {
    path: '/payment',
    route: paymentRoute,
  },
  {
    path: '/vendor/orders',
    route: vendorOrdersRoute,
  },
  {
    path: '/vendor/payments',
    route: vendorPaymentsRoute,
  },
  {
    path: '/services',
    route: servicesRoute,
  },
  {
    path: '/service-categories',
    route: serviceCategoriesRoute,
  },
  {
    path: '/wallet',
    route: walletRoute,
  },
  {
    path: '/banners',
    route: bannersRoute,
  },
  {
    path: '/contacts',
    route: contactsRoute,
  },
  {
    path: '/vendor/dashboard',
    route: vendorDashboardRoute,
  },
  {
    path: '/rental-boost-plans',
    route: rentalBoostPlanRoute,
  },
  {
    path: '/admin/orders',
    route: adminOrdersRoute,
  },
  {
    path: '/invoice',
    route: invoiceRoute,
  },
  {
    path: '/notifications',
    route: notificationRoute,
  },
  {
    path: '/admin/vendor-report',
    route: vendorReportRoute,
  },
  {
    path: '/admin/vendor-plans-report',
    route: require('./vendorPlansReport.route'),
  },
  {
    path: '/admin/service-plans-report',
    route: require('./servicePlansReport.route'),
  },
  {
    path: '/app-version',
    route: appVersionRoute,
  },
  {
    path: '/general-plans',
    route: generalPlanRoute,
  },
  {
    path: '/dynamic-pages',
    route: dynamicPageRoute,
  },
  {
    path: '/settings',
    route: settingsRoute,
  },
  {
    path: '/addresses',
    route: addressRoute,
  },
  {
    path: '/shipping',
    route: shippingRoute,
  },
  {
    path: '/webhooks',
    route: webhooksRoute,
  },
  {
    path: '/vendor',
    route: topVendorsRoute,
  },
  {
    path: '/vendor/shiprocket',
    route: vendorShiprocketRoute,
  },
  {
    path: '/support-chat',
    route: supportChatRoute,
  },
];

defaultRoutes.forEach((route) => {
  router.use(route.path, route.route);
});

module.exports = router;
