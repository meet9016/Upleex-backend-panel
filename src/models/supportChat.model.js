const mongoose = require('mongoose');

const supportConversationSchema = new mongoose.Schema(
  {
    participantType: {
      type: String,
      enum: ['user', 'vendor'],
      default: 'user',
      index: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    vendorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Vendor',
      default: null,
      index: true,
    },
    topic: {
      type: String,
      enum: ['general', 'kyc', 'product_upload', 'service_upload', 'payout_order', ''],
      default: '',
    },
    sessionId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      index: true,
    },
    guestName: {
      type: String,
      trim: true,
      default: '',
    },
    guestEmail: {
      type: String,
      trim: true,
      lowercase: true,
      default: '',
    },
    guestPhone: {
      type: String,
      trim: true,
      default: '',
    },
    status: {
      type: String,
      enum: ['open', 'resolved'],
      default: 'open',
      index: true,
    },
    mode: {
      type: String,
      enum: ['bot', 'admin'],
      default: 'bot',
    },
    lastMessage: {
      type: String,
      default: '',
    },
    lastMessageBy: {
      type: String,
      enum: ['user', 'vendor', 'bot', 'admin'],
      default: 'user',
    },
    lastMessageAt: {
      type: Date,
      default: Date.now,
      index: true,
    },
    unreadByAdmin: {
      type: Number,
      default: 0,
    },
    unreadByUser: {
      type: Number,
      default: 0,
    },
  },
  {
    timestamps: true,
  }
);

const supportMessageSchema = new mongoose.Schema(
  {
    conversationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'SupportConversation',
      required: true,
      index: true,
    },
    senderType: {
      type: String,
      enum: ['user', 'vendor', 'bot', 'admin'],
      required: true,
    },
    senderId: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    senderName: {
      type: String,
      trim: true,
      default: '',
    },
    topic: {
      type: String,
      trim: true,
      default: '',
    },
    message: {
      type: String,
      required: true,
      trim: true,
    },
    isRead: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
  }
);

const SupportConversation = mongoose.model('SupportConversation', supportConversationSchema);
const SupportMessage = mongoose.model('SupportMessage', supportMessageSchema);

module.exports = {
  SupportConversation,
  SupportMessage,
};
