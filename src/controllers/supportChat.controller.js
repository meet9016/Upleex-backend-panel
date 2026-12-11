const httpStatus = require('http-status');
const Joi = require('joi');
const mongoose = require('mongoose');
const crypto = require('crypto');
const { SupportConversation, SupportMessage, User } = require('../models');
const { emitToAdmin, emitToChatSession } = require('../services/socket.service');
const { sendAdminNotification } = require('../services/adminNotification.service');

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

const formatConversationForClient = (conv) => {
  const obj = conv.toObject ? conv.toObject() : conv;
  const userObj = obj.userId && typeof obj.userId === 'object' ? obj.userId : null;
  const displayName = userObj
    ? getUserDisplayName(userObj, obj)
    : obj.guestName || 'Guest User';

  return {
    _id: obj._id,
    sessionId: obj.sessionId,
    userId: userObj ? userObj._id : obj.userId,
    user: userObj,
    displayName,
    email: userObj?.email || obj.guestEmail || '',
    phone: userObj?.phone || userObj?.mobile || obj.guestPhone || '',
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

    const { search = '', status = 'all' } = req.query;
    const filter = {};
    if (status && status !== 'all') {
      filter.status = status;
    }

    const conversations = await SupportConversation.find(filter)
      .populate('userId', 'name first_name last_name full_name email phone mobile profile_photo')
      .sort({ lastMessageAt: -1 })
      .limit(200);

    let formatted = conversations.map(formatConversationForClient);

    if (search && String(search).trim()) {
      const q = String(search).trim().toLowerCase();
      formatted = formatted.filter(
        (c) =>
          (c.displayName || '').toLowerCase().includes(q) ||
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

    const conversation = await SupportConversation.findById(conversationId).populate(
      'userId',
      'name first_name last_name full_name email phone mobile profile_photo'
    );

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
      { conversationId: conversation._id, senderType: 'user', isRead: false },
      { $set: { isRead: true } }
    );

    const messages = await SupportMessage.find({ conversationId: conversation._id })
      .sort({ createdAt: 1 })
      .limit(500);

    const formattedConv = formatConversationForClient(conversation);

    emitToAdmin('support_chat_conversation_updated', {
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

    const populated = await SupportConversation.findById(conversation._id).populate(
      'userId',
      'name first_name last_name full_name email phone mobile profile_photo'
    );
    const formattedConv = formatConversationForClient(populated);

    emitToChatSession(conversation.sessionId, conversation.userId, 'support_chat_admin_reply', {
      conversation: formattedConv,
      message: adminMsg,
    });

    emitToAdmin('support_chat_conversation_updated', {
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

    const populated = await SupportConversation.findById(conversation._id).populate(
      'userId',
      'name first_name last_name full_name email phone mobile profile_photo'
    );
    const formattedConv = formatConversationForClient(populated);

    emitToChatSession(conversation.sessionId, conversation.userId, 'support_chat_status_updated', {
      conversation: formattedConv,
    });
    emitToAdmin('support_chat_conversation_updated', {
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
  adminGetConversations,
  adminGetConversationMessages,
  adminSendReply,
  adminUpdateStatus,
};
