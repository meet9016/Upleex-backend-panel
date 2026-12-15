const httpStatus = require('http-status');
const Joi = require('joi');
const mongoose = require('mongoose');
const crypto = require('crypto');
const { SupportConversation, SupportMessage, User, Vendor, VendorKyc } = require('../models');
const { emitToAdmin, emitToChatSession, emitToVendor } = require('../services/socket.service');
const { sendAdminNotification } = require('../services/adminNotification.service');

const USER_POPULATE_FIELDS = 'name first_name last_name full_name email phone mobile profile_photo';
const VENDOR_POPULATE_FIELDS = 'full_name business_name email number vendor_type isVerified';

const getUserDisplayName = (user, conversation) => {
  if (user) {
    return (
      user.full_name ||
      [user.first_name, user.last_name].filter(Boolean).join(' ').trim() ||
      user.name ||
      user.email ||
      user.phone ||
      'Upleex User'
    );
  }
  return conversation?.guestName || conversation?.guestPhone || conversation?.guestEmail || 'Guest User';
};

const getVendorDisplayName = (vendor, kyc, conversation) => {
  if (vendor) {
    return (
      vendor.business_name ||
      kyc?.Identity?.business_name ||
      vendor.full_name ||
      kyc?.ContactDetails?.full_name ||
      vendor.email ||
      vendor.number ||
      'Upleex Vendor'
    );
  }
  return conversation?.guestName || conversation?.guestPhone || conversation?.guestEmail || 'Upleex Vendor';
};

const buildVendorBotResponse = (rawText = '', requestAdmin = false, topic = '', kycStatus = '') => {
  const text = rawText.toLowerCase().trim();

  if (
    requestAdmin ||
    /\b(admin|super\s*admin|human|agent|representative|executive|live support|talk to|person|staff|call me)\b/.test(text)
  ) {
    return {
      switchToAdmin: true,
      reply:
        "I've forwarded your conversation to our Upleex Super Admin Support team. An admin will reply to you right here shortly!",
    };
  }

  if (
    topic === 'kyc' ||
    /\b(kyc|verification|verify|document|documents|pan|pancard|aadhar|aadhaar|gst|bank|cheque|reject|rejected|pending|approve|approval)\b/.test(
      text
    )
  ) {
    const normalizedStatus = String(kycStatus || '').toLowerCase();
    let statusNote = '';
    if (normalizedStatus === 'approved') {
      statusNote = 'Your KYC is currently Approved. ';
    } else if (normalizedStatus === 'rejected') {
      statusNote =
        'Your KYC is currently Rejected. Please review and re-upload clear PAN, Aadhaar, GST/Bank documents in the KYC section. ';
    } else if (normalizedStatus === 'pending') {
      statusNote = 'Your KYC status is currently Pending review. ';
    }

    return {
      switchToAdmin: false,
      reply: `${statusNote}For KYC verification, make sure all 5 steps (Contact Details, PAN/Aadhaar/Business Identity, Bank Details, Clear Document Photos, and Declaration) are submitted accurately. Our Super Admin team has received your KYC query and will assist you here shortly!`,
    };
  }

  if (
    topic === 'product_upload' ||
    /\b(product|upload|listing|list|image|images|photo|photos|sku|price|pricing|rent|sell|category|subcategory|draft|plan|visibility|catalog)\b/.test(
      text
    )
  ) {
    return {
      switchToAdmin: false,
      reply:
        'To upload a product: ensure your KYC is approved, select a Listing Plan if required, fill in Product Name, Category/Subcategory, Rent/Sell pricing, Deposit, SKU, and upload clear product images. Once submitted, our admin team reviews and approves it. Need help with a specific product? Share the Product Name or issue here and our Super Admin will reply!',
    };
  }

  if (/\b(service|services)\b/.test(text)) {
    return {
      switchToAdmin: false,
      reply:
        'You can add services from the Service section in your sidebar (ensure an active Service Listing Plan is selected). Share any service listing query here and our Super Admin team will assist you!',
    };
  }

  if (/\b(payout|wallet|payment|settlement|order|quote|withdraw|commission)\b/.test(text)) {
    return {
      switchToAdmin: false,
      reply:
        'For Wallet, Payout, Order, or Quote queries, please share the Order/Quote ID or transaction details here. Our Super Admin support team has received your message and will review it shortly.',
    };
  }

  if (/^(hi|hello|hey|namaste|kem cho|hii+|good morning|good afternoon|good evening)\b/.test(text)) {
    return {
      switchToAdmin: false,
      reply:
        'Hello! Welcome to Upleex Vendor Support. Need help with KYC verification or Product Upload? Select a quick topic or type your query — our Super Admin team sees your messages in real time!',
    };
  }

  return {
    switchToAdmin: false,
    reply:
      'Thank you for messaging Upleex Vendor Support! Our Super Admin team has received your message and will reply right here shortly. You can also click "Talk to Admin" anytime for direct assistance.',
  };
};

const buildBotResponse = (rawText = '', requestAdmin = false) => {
  const text = rawText.toLowerCase().trim();

  if (
    requestAdmin ||
    /\b(admin|human|agent|representative|executive|live support|talk to|person|staff|call me)\b/.test(text)
  ) {
    return {
      switchToAdmin: true,
      reply:
        "I've forwarded your conversation to our Upleex Admin Support team. An admin will reply to you right here shortly!",
    };
  }

  if (/\b(order|track|tracking|delivery|shipping|dispatch|status)\b/.test(text)) {
    return {
      switchToAdmin: false,
      reply:
        'You can track all your orders from the My Orders page (purple box icon below or Profile → Orders). Share your Order ID here and our admin team will assist you right away!',
    };
  }

  if (/\b(quote|quotation|bulk|custom)\b/.test(text)) {
    return {
      switchToAdmin: false,
      reply:
        'You can request a custom quote directly from any product page using "Get Quote", or check your existing quotes under Profile → Quotes. Need help with a quote? Just type the details here for our admin!',
    };
  }

  if (/\b(vendor|partner|sell|list|kyc|business)\b/.test(text)) {
    return {
      switchToAdmin: false,
      reply:
        'Want to list your products or services on Upleex? Click "Partner With Us" in the top bar to register as a vendor and complete KYC. Our admin team is also here to answer any onboarding questions!',
    };
  }

  if (/\b(payment|refund|cancel|wallet|upi|razorpay|invoice)\b/.test(text)) {
    return {
      switchToAdmin: false,
      reply:
        'For payment, refund, or invoice queries, please share your Order/Quote ID here. Our admin support team has received your message and will review it shortly.',
    };
  }

  if (/\b(rent|product|rental|book|availability|price|pricing|deposit)\b/.test(text)) {
    return {
      switchToAdmin: false,
      reply:
        'Browse products by category or city on Upleex, select your rental duration, and add to cart or request a quote. Tell us what product and city you need, and our admin team can help you find the best match!',
    };
  }

  if (/^(hi|hello|hey|namaste|kem cho|hii+|good morning|good afternoon|good evening)\b/.test(text)) {
    return {
      switchToAdmin: false,
      reply:
        'Hello! Welcome to Upleex Support. How can I help you today? Your messages are also visible to our admin team if you need personal assistance.',
    };
  }

  return {
    switchToAdmin: false,
    reply:
      'Thank you for messaging Upleex! Our admin support team has received your message and will reply here shortly. You can also click "Talk to Admin" anytime for priority support.',
  };
};

const findOrCreateConversation = async ({ authUser, sessionId, guestName, guestEmail, guestPhone }) => {
  let conversation = null;
  let userDoc = null;

  if (authUser && authUser.userType !== 'admin') {
    userDoc = await User.findById(authUser.id).select('name first_name last_name full_name email phone mobile profile_photo');
    if (userDoc) {
      conversation = await SupportConversation.findOne({ userId: userDoc._id });

      if (!conversation && sessionId) {
        const guestConv = await SupportConversation.findOne({ sessionId });
        if (guestConv && !guestConv.userId) {
          guestConv.userId = userDoc._id;
          await guestConv.save();
          conversation = guestConv;
        }
      }

      if (!conversation) {
        const resolvedSessionId = sessionId || `user_${userDoc._id.toString()}`;
        conversation = await SupportConversation.create({
          participantType: 'user',
          userId: userDoc._id,
          sessionId: resolvedSessionId,
          guestName: getUserDisplayName(userDoc),
          guestEmail: userDoc.email || '',
          guestPhone: userDoc.phone || userDoc.mobile || '',
        });
      } else {
        const displayName = getUserDisplayName(userDoc, conversation);
        let changed = false;
        if (!conversation.guestName && displayName) {
          conversation.guestName = displayName;
          changed = true;
        }
        if (!conversation.guestEmail && userDoc.email) {
          conversation.guestEmail = userDoc.email;
          changed = true;
        }
        if (!conversation.guestPhone && (userDoc.phone || userDoc.mobile)) {
          conversation.guestPhone = userDoc.phone || userDoc.mobile;
          changed = true;
        }
        if (changed) await conversation.save();
      }
      return { conversation, userDoc };
    }
  }

  const effectiveSessionId =
    sessionId && sessionId.trim()
      ? sessionId.trim()
      : `guest_${crypto.randomUUID()}`;

  conversation = await SupportConversation.findOne({ sessionId: effectiveSessionId });

  if (!conversation) {
    conversation = await SupportConversation.create({
      participantType: 'user',
      sessionId: effectiveSessionId,
      guestName: (guestName || '').trim(),
      guestEmail: (guestEmail || '').trim().toLowerCase(),
      guestPhone: (guestPhone || '').trim(),
    });
  } else if (guestName || guestEmail || guestPhone) {
    if (guestName) conversation.guestName = guestName.trim();
    if (guestEmail) conversation.guestEmail = guestEmail.trim().toLowerCase();
    if (guestPhone) conversation.guestPhone = guestPhone.trim();
    await conversation.save();
  }

  return { conversation, userDoc: null };
};

const findOrCreateVendorConversation = async ({ authUser, topic = '' }) => {
  const vendorDoc = await Vendor.findById(authUser.id).select(VENDOR_POPULATE_FIELDS);
  if (!vendorDoc) {
    return { conversation: null, vendorDoc: null, kycDoc: null };
  }

  const kycDoc = await VendorKyc.findOne({
    'ContactDetails.vendor_id': String(vendorDoc._id),
  }).select('status Identity ContactDetails vendor_type');

  let conversation = await SupportConversation.findOne({
    vendorId: vendorDoc._id,
    participantType: 'vendor',
  });

  const displayName = getVendorDisplayName(vendorDoc, kycDoc);

  if (!conversation) {
    conversation = await SupportConversation.create({
      participantType: 'vendor',
      vendorId: vendorDoc._id,
      topic: topic || '',
      sessionId: `vendor_${vendorDoc._id.toString()}`,
      guestName: displayName,
      guestEmail: vendorDoc.email || kycDoc?.ContactDetails?.email || '',
      guestPhone: vendorDoc.number || kycDoc?.ContactDetails?.mobile || '',
    });
  } else {
    let changed = false;
    if (displayName && conversation.guestName !== displayName) {
      conversation.guestName = displayName;
      changed = true;
    }
    if (!conversation.guestEmail && (vendorDoc.email || kycDoc?.ContactDetails?.email)) {
      conversation.guestEmail = vendorDoc.email || kycDoc?.ContactDetails?.email || '';
      changed = true;
    }
    if (!conversation.guestPhone && (vendorDoc.number || kycDoc?.ContactDetails?.mobile)) {
      conversation.guestPhone = vendorDoc.number || kycDoc?.ContactDetails?.mobile || '';
      changed = true;
    }
    if (topic && conversation.topic !== topic) {
      conversation.topic = topic;
      changed = true;
    }
    if (changed) await conversation.save();
  }

  return { conversation, vendorDoc, kycDoc };
};

const formatConversationForClient = (conv, kycStatusMap = null) => {
  const obj = conv.toObject ? conv.toObject() : conv;
  const userObj = obj.userId && typeof obj.userId === 'object' ? obj.userId : null;
  const vendorObj = obj.vendorId && typeof obj.vendorId === 'object' ? obj.vendorId : null;
  const participantType = obj.participantType || (vendorObj ? 'vendor' : 'user');

  const displayName =
    participantType === 'vendor'
      ? vendorObj
        ? getVendorDisplayName(vendorObj, null, obj)
        : obj.guestName || 'Upleex Vendor'
      : userObj
      ? getUserDisplayName(userObj, obj)
      : obj.guestName || 'Guest User';

  const vendorIdStr = vendorObj ? String(vendorObj._id) : obj.vendorId ? String(obj.vendorId) : null;
  const kycStatus = vendorIdStr && kycStatusMap ? kycStatusMap.get(vendorIdStr) || '' : '';

  return {
    _id: obj._id,
    participantType,
    sessionId: obj.sessionId,
    userId: userObj ? userObj._id : obj.userId,
    user: userObj,
    vendorId: vendorIdStr,
    vendor: vendorObj,
    businessName: vendorObj?.business_name || obj.guestName || '',
    contactName: vendorObj?.full_name || '',
    vendorType: vendorObj?.vendor_type || '',
    kycStatus,
    topic: obj.topic || '',
    displayName,
    email: vendorObj?.email || userObj?.email || obj.guestEmail || '',
    phone: vendorObj?.number || userObj?.phone || userObj?.mobile || obj.guestPhone || '',
    status: obj.status,
    mode: obj.mode,
    lastMessage: obj.lastMessage,
    lastMessageBy: obj.lastMessageBy,
    lastMessageAt: obj.lastMessageAt,
    unreadByAdmin: obj.unreadByAdmin,
    unreadByUser: obj.unreadByUser,
    createdAt: obj.createdAt,
    updatedAt: obj.updatedAt,
  };
};

const getKycMapForConversations = async (conversations = []) => {
  const vendorIds = conversations
    .map((c) => {
      if (c.vendorId && typeof c.vendorId === 'object' && c.vendorId._id) {
        return String(c.vendorId._id);
      }
      return c.vendorId ? String(c.vendorId) : null;
    })
    .filter(Boolean);

  const map = new Map();
  if (vendorIds.length === 0) return map;

  const kycDocs = await VendorKyc.find({
    'ContactDetails.vendor_id': { $in: vendorIds },
  }).select('ContactDetails.vendor_id status');

  kycDocs.forEach((doc) => {
    const vid = doc?.ContactDetails?.vendor_id;
    if (vid) {
      map.set(String(vid), doc.status || 'pending');
    }
  });
  return map;
};

const populateConversationById = async (conversationId) => {
  return SupportConversation.findById(conversationId)
    .populate('userId', USER_POPULATE_FIELDS)
    .populate('vendorId', VENDOR_POPULATE_FIELDS);
};

const emitConversationToParticipant = (conversation, event, payload) => {
  if (!conversation) return;
  const participantType = conversation.participantType || (conversation.vendorId ? 'vendor' : 'user');
  if (participantType === 'vendor' && conversation.vendorId) {
    const vid =
      typeof conversation.vendorId === 'object' && conversation.vendorId._id
        ? conversation.vendorId._id
        : conversation.vendorId;
    emitToVendor(vid, event, payload);
    emitToChatSession(conversation.sessionId, null, event, payload);
  } else {
    emitToChatSession(conversation.sessionId, conversation.userId, event, payload);
  }
};

const initChat = {
  validation: {
    body: Joi.object().keys({
      sessionId: Joi.string().trim().max(120).allow('', null).optional(),
      guestName: Joi.string().trim().max(100).allow('', null).optional(),
      guestEmail: Joi.string().trim().email().allow('', null).optional(),
      guestPhone: Joi.string().trim().max(20).allow('', null).optional(),
    }),
  },
  handler: async (req, res) => {
    const { sessionId, guestName, guestEmail, guestPhone } = req.body || {};
    const { conversation } = await findOrCreateConversation({
      authUser: req.user,
      sessionId,
      guestName,
      guestEmail,
      guestPhone,
    });

    const messages = await SupportMessage.find({ conversationId: conversation._id })
      .sort({ createdAt: 1 })
      .limit(200);

    const populated = await SupportConversation.findById(conversation._id).populate(
      'userId',
      'name first_name last_name full_name email phone mobile profile_photo'
    );

    return res.status(httpStatus.OK).json({
      success: true,
      data: {
        conversation: formatConversationForClient(populated),
        messages,
      },
    });
  },
};

const getUserMessages = {
  handler: async (req, res) => {
    const { sessionId, markRead } = req.query;

    let conversation = null;
    if (req.user && req.user.userType !== 'admin') {
      conversation = await SupportConversation.findOne({ userId: req.user.id });
    }
    if (!conversation && sessionId) {
      conversation = await SupportConversation.findOne({ sessionId: String(sessionId) });
    }

    if (!conversation) {
      return res.status(httpStatus.OK).json({
        success: true,
        data: {
          conversation: null,
          messages: [],
        },
      });
    }

    if (markRead === 'true' && conversation.unreadByUser > 0) {
      conversation.unreadByUser = 0;
      await conversation.save();
    }

    const messages = await SupportMessage.find({ conversationId: conversation._id })
      .sort({ createdAt: 1 })
      .limit(200);

    const populated = await SupportConversation.findById(conversation._id).populate(
      'userId',
      'name first_name last_name full_name email phone mobile profile_photo'
    );

    return res.status(httpStatus.OK).json({
      success: true,
      data: {
        conversation: formatConversationForClient(populated),
        messages,
      },
    });
  },
};

const sendUserMessage = {
  validation: {
    body: Joi.object().keys({
      sessionId: Joi.string().trim().max(120).allow('', null).optional(),
      message: Joi.string().trim().min(1).max(2000).required(),
      guestName: Joi.string().trim().max(100).allow('', null).optional(),
      guestEmail: Joi.string().trim().email().allow('', null).optional(),
      guestPhone: Joi.string().trim().max(20).allow('', null).optional(),
      requestAdmin: Joi.boolean().optional(),
    }),
  },
  handler: async (req, res) => {
    const { sessionId, message, guestName, guestEmail, guestPhone, requestAdmin = false } = req.body;

    const { conversation, userDoc } = await findOrCreateConversation({
      authUser: req.user,
      sessionId,
      guestName,
      guestEmail,
      guestPhone,
    });

    const senderName = getUserDisplayName(userDoc, conversation);
    const prevUnreadByAdmin = conversation.unreadByAdmin || 0;

    const userMsg = await SupportMessage.create({
      conversationId: conversation._id,
      senderType: 'user',
      senderId: userDoc ? userDoc._id : null,
      senderName,
      message: message.trim(),
      isRead: false,
    });

    conversation.status = 'open';
    conversation.lastMessage = message.trim();
    conversation.lastMessageBy = 'user';
    conversation.lastMessageAt = userMsg.createdAt || new Date();
    conversation.unreadByAdmin = prevUnreadByAdmin + 1;

    let botReply = null;
    if (requestAdmin || conversation.mode === 'bot') {
      const botOutcome = buildBotResponse(message, requestAdmin);
      if (botOutcome.switchToAdmin) {
        conversation.mode = 'admin';
      }
      if (botOutcome.reply) {
        botReply = await SupportMessage.create({
          conversationId: conversation._id,
          senderType: 'bot',
          senderId: null,
          senderName: 'Upleex Assistant',
          message: botOutcome.reply,
          isRead: true,
        });
      }
    }

    await conversation.save();

    const populated = await SupportConversation.findById(conversation._id).populate(
      'userId',
      'name first_name last_name full_name email phone mobile profile_photo'
    );
    const formattedConv = formatConversationForClient(populated);

    emitToAdmin('support_chat_user_message', {
      conversation: formattedConv,
      message: userMsg,
      botReply,
    });

    if (prevUnreadByAdmin === 0 || requestAdmin) {
      await sendAdminNotification(
        `New Chat from ${formattedConv.displayName}`,
        message.trim().slice(0, 120),
        'support_chat',
        {
          conversationId: String(conversation._id),
          userName: formattedConv.displayName,
        }
      );
    }

    return res.status(httpStatus.CREATED).json({
      success: true,
      data: {
        conversation: formattedConv,
        userMessage: userMsg,
        botReply,
      },
    });
  },
};

const markReadByUser = {
  validation: {
    body: Joi.object().keys({
      sessionId: Joi.string().trim().max(120).allow('', null).optional(),
    }),
  },
  handler: async (req, res) => {
    const { sessionId } = req.body || {};
    let conversation = null;

    if (req.user && req.user.userType !== 'admin') {
      conversation = await SupportConversation.findOne({ userId: req.user.id });
    }
    if (!conversation && sessionId) {
      conversation = await SupportConversation.findOne({ sessionId });
    }

    if (conversation) {
      conversation.unreadByUser = 0;
      await conversation.save();
    }

    return res.status(httpStatus.OK).json({ success: true });
  },
};

const ensureVendor = (req, res) => {
  if (!req.user || req.user.userType !== 'vendor') {
    res.status(httpStatus.FORBIDDEN).json({
      success: false,
      message: 'Vendor access required',
    });
    return false;
  }
  return true;
};

const vendorInitChat = {
  validation: {
    body: Joi.object().keys({
      topic: Joi.string().valid('general', 'kyc', 'product_upload', 'service_upload', 'payout_order', '').allow(null).optional(),
    }),
  },
  handler: async (req, res) => {
    if (!ensureVendor(req, res)) return;

    const { topic = '' } = req.body || {};
    const { conversation, kycDoc } = await findOrCreateVendorConversation({
      authUser: req.user,
      topic: topic || '',
    });

    if (!conversation) {
      return res.status(httpStatus.NOT_FOUND).json({
        success: false,
        message: 'Vendor account not found',
      });
    }

    const messages = await SupportMessage.find({ conversationId: conversation._id })
      .sort({ createdAt: 1 })
      .limit(200);

    const populated = await populateConversationById(conversation._id);
    const kycMap = new Map();
    if (kycDoc) {
      kycMap.set(String(conversation.vendorId), kycDoc.status || 'pending');
    }

    return res.status(httpStatus.OK).json({
      success: true,
      data: {
        conversation: formatConversationForClient(populated, kycMap),
        messages,
      },
    });
  },
};

const getVendorMessages = {
  handler: async (req, res) => {
    if (!ensureVendor(req, res)) return;

    const { markRead } = req.query;
    const conversation = await SupportConversation.findOne({
      vendorId: req.user.id,
      participantType: 'vendor',
    });

    if (!conversation) {
      return res.status(httpStatus.OK).json({
        success: true,
        data: {
          conversation: null,
          messages: [],
        },
      });
    }

    if (markRead === 'true' && conversation.unreadByUser > 0) {
      conversation.unreadByUser = 0;
      await conversation.save();
    }

    const messages = await SupportMessage.find({ conversationId: conversation._id })
      .sort({ createdAt: 1 })
      .limit(200);

    const populated = await populateConversationById(conversation._id);
    const kycMap = await getKycMapForConversations([populated]);

    return res.status(httpStatus.OK).json({
      success: true,
      data: {
        conversation: formatConversationForClient(populated, kycMap),
        messages,
      },
    });
  },
};

const sendVendorMessage = {
  validation: {
    body: Joi.object().keys({
      message: Joi.string().trim().min(1).max(2000).required(),
      topic: Joi.string().valid('general', 'kyc', 'product_upload', 'service_upload', 'payout_order', '').allow(null).optional(),
      requestAdmin: Joi.boolean().optional(),
    }),
  },
  handler: async (req, res) => {
    if (!ensureVendor(req, res)) return;

    const { message, topic = '', requestAdmin = false } = req.body;

    const { conversation, vendorDoc, kycDoc } = await findOrCreateVendorConversation({
      authUser: req.user,
      topic: topic || '',
    });

    if (!conversation || !vendorDoc) {
      return res.status(httpStatus.NOT_FOUND).json({
        success: false,
        message: 'Vendor account not found',
      });
    }

    const senderName = getVendorDisplayName(vendorDoc, kycDoc, conversation);
    const prevUnreadByAdmin = conversation.unreadByAdmin || 0;

    // Infer topic from message text if not explicitly set
    let resolvedTopic = topic || conversation.topic || '';
    if (!resolvedTopic) {
      const lower = message.toLowerCase();
      if (/\b(kyc|pan|aadhar|aadhaar|gst|bank|verification|document)\b/.test(lower)) {
        resolvedTopic = 'kyc';
      } else if (/\b(product|upload|listing|sku|catalog|image)\b/.test(lower)) {
        resolvedTopic = 'product_upload';
      }
    }

    const vendorMsg = await SupportMessage.create({
      conversationId: conversation._id,
      senderType: 'vendor',
      senderId: vendorDoc._id,
      senderName,
      topic: resolvedTopic,
      message: message.trim(),
      isRead: false,
    });

    conversation.status = 'open';
    if (resolvedTopic) {
      conversation.topic = resolvedTopic;
    }
    conversation.lastMessage = message.trim();
    conversation.lastMessageBy = 'vendor';
    conversation.lastMessageAt = vendorMsg.createdAt || new Date();
    conversation.unreadByAdmin = prevUnreadByAdmin + 1;

    let botReply = null;
    if (requestAdmin || conversation.mode === 'bot') {
      const botOutcome = buildVendorBotResponse(
        message,
        requestAdmin,
        resolvedTopic,
        kycDoc?.status || ''
      );
      if (botOutcome.switchToAdmin) {
        conversation.mode = 'admin';
      }
      if (botOutcome.reply) {
        botReply = await SupportMessage.create({
          conversationId: conversation._id,
          senderType: 'bot',
          senderId: null,
          senderName: 'Upleex Vendor Assistant',
          topic: resolvedTopic,
          message: botOutcome.reply,
          isRead: true,
        });
      }
    }

    await conversation.save();

    const populated = await populateConversationById(conversation._id);
    const kycMap = new Map();
    if (kycDoc) {
      kycMap.set(String(vendorDoc._id), kycDoc.status || 'pending');
    }
    const formattedConv = formatConversationForClient(populated, kycMap);

    emitToAdmin('support_chat_vendor_message', {
      conversation: formattedConv,
      message: vendorMsg,
      botReply,
    });

    if (prevUnreadByAdmin === 0 || requestAdmin) {
      const topicLabel =
        resolvedTopic === 'kyc'
          ? ' [KYC]'
          : resolvedTopic === 'product_upload'
          ? ' [Product Upload]'
          : '';
      await sendAdminNotification(
        `Vendor Support${topicLabel}: ${formattedConv.displayName}`,
        message.trim().slice(0, 120),
        'vendor_support_chat',
        {
          conversationId: String(conversation._id),
          vendorId: String(vendorDoc._id),
          vendorName: formattedConv.displayName,
          topic: resolvedTopic,
        }
      );
    }

    return res.status(httpStatus.CREATED).json({
      success: true,
      data: {
        conversation: formattedConv,
        vendorMessage: vendorMsg,
        botReply,
      },
    });
  },
};

const markReadByVendor = {
  handler: async (req, res) => {
    if (!ensureVendor(req, res)) return;

    const conversation = await SupportConversation.findOne({
      vendorId: req.user.id,
      participantType: 'vendor',
    });

    if (conversation && conversation.unreadByUser > 0) {
      conversation.unreadByUser = 0;
      await conversation.save();
    }

    return res.status(httpStatus.OK).json({ success: true });
  },
};

const ensureAdmin = (req, res) => {
  if (!req.user || req.user.userType !== 'admin') {
    res.status(httpStatus.FORBIDDEN).json({
      success: false,
      message: 'Admin access required',
    });
    return false;
  }
  return true;
};

const adminGetConversations = {
  handler: async (req, res) => {
    if (!ensureAdmin(req, res)) return;

    const { search = '', status = 'all', type = 'user', topic = 'all' } = req.query;
    const filter = {};
    if (status && status !== 'all') {
      filter.status = status;
    }

    if (type === 'vendor') {
      filter.participantType = 'vendor';
      if (topic && topic !== 'all') {
        filter.topic = topic;
      }
    } else if (type === 'user') {
      filter.participantType = { $ne: 'vendor' };
    }

    const conversations = await SupportConversation.find(filter)
      .populate('userId', USER_POPULATE_FIELDS)
      .populate('vendorId', VENDOR_POPULATE_FIELDS)
      .sort({ lastMessageAt: -1 })
      .limit(200);

    const kycMap = type === 'vendor' || type === 'all'
      ? await getKycMapForConversations(conversations)
      : null;

    let formatted = conversations.map((c) => formatConversationForClient(c, kycMap));

    if (search && String(search).trim()) {
      const q = String(search).trim().toLowerCase();
      formatted = formatted.filter(
        (c) =>
          (c.displayName || '').toLowerCase().includes(q) ||
          (c.businessName || '').toLowerCase().includes(q) ||
          (c.contactName || '').toLowerCase().includes(q) ||
          (c.email || '').toLowerCase().includes(q) ||
          (c.phone || '').toLowerCase().includes(q) ||
          (c.lastMessage || '').toLowerCase().includes(q)
      );
    }

    const totalUnread = formatted.reduce((sum, c) => sum + (c.unreadByAdmin || 0), 0);

    return res.status(httpStatus.OK).json({
      success: true,
      data: formatted,
      totalUnread,
    });
  },
};

const adminGetConversationMessages = {
  handler: async (req, res) => {
    if (!ensureAdmin(req, res)) return;

    const { conversationId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(conversationId)) {
      return res.status(httpStatus.BAD_REQUEST).json({
        success: false,
        message: 'Invalid conversation id',
      });
    }

    const conversation = await populateConversationById(conversationId);

    if (!conversation) {
      return res.status(httpStatus.NOT_FOUND).json({
        success: false,
        message: 'Conversation not found',
      });
    }

    if (conversation.unreadByAdmin > 0) {
      conversation.unreadByAdmin = 0;
      await conversation.save();
    }

    await SupportMessage.updateMany(
      { conversationId: conversation._id, senderType: { $in: ['user', 'vendor'] }, isRead: false },
      { $set: { isRead: true } }
    );

    const messages = await SupportMessage.find({ conversationId: conversation._id })
      .sort({ createdAt: 1 })
      .limit(500);

    const kycMap = await getKycMapForConversations([conversation]);
    const formattedConv = formatConversationForClient(conversation, kycMap);

    const adminEvent =
      formattedConv.participantType === 'vendor'
        ? 'support_chat_vendor_conversation_updated'
        : 'support_chat_conversation_updated';

    emitToAdmin(adminEvent, {
      conversation: formattedConv,
    });

    return res.status(httpStatus.OK).json({
      success: true,
      data: {
        conversation: formattedConv,
        messages,
      },
    });
  },
};

const adminSendReply = {
  validation: {
    body: Joi.object().keys({
      message: Joi.string().trim().min(1).max(2000).required(),
    }),
  },
  handler: async (req, res) => {
    if (!ensureAdmin(req, res)) return;

    const { conversationId } = req.params;
    const { message } = req.body;

    if (!mongoose.Types.ObjectId.isValid(conversationId)) {
      return res.status(httpStatus.BAD_REQUEST).json({
        success: false,
        message: 'Invalid conversation id',
      });
    }

    const conversation = await SupportConversation.findById(conversationId);
    if (!conversation) {
      return res.status(httpStatus.NOT_FOUND).json({
        success: false,
        message: 'Conversation not found',
      });
    }

    const adminMsg = await SupportMessage.create({
      conversationId: conversation._id,
      senderType: 'admin',
      senderId: req.user.id,
      senderName: req.user.name || 'Upleex Admin',
      message: message.trim(),
      isRead: false,
    });

    conversation.mode = 'admin';
    conversation.status = 'open';
    conversation.lastMessage = message.trim();
    conversation.lastMessageBy = 'admin';
    conversation.lastMessageAt = adminMsg.createdAt || new Date();
    conversation.unreadByAdmin = 0;
    conversation.unreadByUser = (conversation.unreadByUser || 0) + 1;
    await conversation.save();

    const populated = await populateConversationById(conversation._id);
    const kycMap = await getKycMapForConversations([populated]);
    const formattedConv = formatConversationForClient(populated, kycMap);

    emitConversationToParticipant(populated, 'support_chat_admin_reply', {
      conversation: formattedConv,
      message: adminMsg,
    });

    const adminEvent =
      formattedConv.participantType === 'vendor'
        ? 'support_chat_vendor_conversation_updated'
        : 'support_chat_conversation_updated';

    emitToAdmin(adminEvent, {
      conversation: formattedConv,
      message: adminMsg,
    });

    return res.status(httpStatus.CREATED).json({
      success: true,
      data: {
        conversation: formattedConv,
        message: adminMsg,
      },
    });
  },
};

const adminUpdateStatus = {
  validation: {
    body: Joi.object().keys({
      status: Joi.string().valid('open', 'resolved').required(),
      mode: Joi.string().valid('bot', 'admin').optional(),
    }),
  },
  handler: async (req, res) => {
    if (!ensureAdmin(req, res)) return;

    const { conversationId } = req.params;
    const { status, mode } = req.body;

    if (!mongoose.Types.ObjectId.isValid(conversationId)) {
      return res.status(httpStatus.BAD_REQUEST).json({
        success: false,
        message: 'Invalid conversation id',
      });
    }

    const conversation = await SupportConversation.findById(conversationId);
    if (!conversation) {
      return res.status(httpStatus.NOT_FOUND).json({
        success: false,
        message: 'Conversation not found',
      });
    }

    conversation.status = status;
    if (mode) {
      conversation.mode = mode;
    }
    if (status === 'resolved') {
      conversation.unreadByAdmin = 0;
    }
    await conversation.save();

    const populated = await populateConversationById(conversation._id);
    const kycMap = await getKycMapForConversations([populated]);
    const formattedConv = formatConversationForClient(populated, kycMap);

    emitConversationToParticipant(populated, 'support_chat_status_updated', {
      conversation: formattedConv,
    });

    const adminEvent =
      formattedConv.participantType === 'vendor'
        ? 'support_chat_vendor_conversation_updated'
        : 'support_chat_conversation_updated';

    emitToAdmin(adminEvent, {
      conversation: formattedConv,
    });

    return res.status(httpStatus.OK).json({
      success: true,
      data: formattedConv,
    });
  },
};

module.exports = {
  initChat,
  getUserMessages,
  sendUserMessage,
  markReadByUser,
  vendorInitChat,
  getVendorMessages,
  sendVendorMessage,
  markReadByVendor,
  adminGetConversations,
  adminGetConversationMessages,
  adminSendReply,
  adminUpdateStatus,
};
