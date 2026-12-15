const express = require('express');
const auth = require('../../middlewares/auth');
const validate = require('../../middlewares/validate');
const catchAsync = require('../../utils/catchAsync');
const supportChatController = require('../../controllers/supportChat.controller');

const router = express.Router();

// User / Guest Chatbot Routes
router.post(
  '/init',
  auth(true),
  validate(supportChatController.initChat.validation),
  catchAsync(supportChatController.initChat.handler)
);

router.get(
  '/messages',
  auth(true),
  catchAsync(supportChatController.getUserMessages.handler)
);

router.post(
  '/send',
  auth(true),
  validate(supportChatController.sendUserMessage.validation),
  catchAsync(supportChatController.sendUserMessage.handler)
);

router.post(
  '/mark-read',
  auth(true),
  validate(supportChatController.markReadByUser.validation),
  catchAsync(supportChatController.markReadByUser.handler)
);

// Vendor Chatbot Routes
router.post(
  '/vendor/init',
  auth(),
  validate(supportChatController.vendorInitChat.validation),
  catchAsync(supportChatController.vendorInitChat.handler)
);

router.get(
  '/vendor/messages',
  auth(),
  catchAsync(supportChatController.getVendorMessages.handler)
);

router.post(
  '/vendor/send',
  auth(),
  validate(supportChatController.sendVendorMessage.validation),
  catchAsync(supportChatController.sendVendorMessage.handler)
);

router.post(
  '/vendor/mark-read',
  auth(),
  catchAsync(supportChatController.markReadByVendor.handler)
);

// Admin Support Chat Routes
router.get(
  '/admin/conversations',
  auth(),
  catchAsync(supportChatController.adminGetConversations.handler)
);

router.get(
  '/admin/conversations/:conversationId/messages',
  auth(),
  catchAsync(supportChatController.adminGetConversationMessages.handler)
);

router.post(
  '/admin/conversations/:conversationId/reply',
  auth(),
  validate(supportChatController.adminSendReply.validation),
  catchAsync(supportChatController.adminSendReply.handler)
);

router.patch(
  '/admin/conversations/:conversationId/status',
  auth(),
  validate(supportChatController.adminUpdateStatus.validation),
  catchAsync(supportChatController.adminUpdateStatus.handler)
);

module.exports = router;
