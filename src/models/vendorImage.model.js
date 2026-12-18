const mongoose = require('mongoose');
const { toJSON } = require('./plugins');

const vendorImageSchema = new mongoose.Schema(
  {
    vendor_id: {
      type: String,
      required: true,
      index: true,
    },
    file_name: {
      type: String,
      trim: true,
      default: '',
    },
    image_url: {
      type: String,
      required: true,
      trim: true,
    },
    size: {
      type: Number,
      default: 0,
    },
  },
  {
    timestamps: true,
  }
);

vendorImageSchema.plugin(toJSON);

const VendorImage = mongoose.model('VendorImage', vendorImageSchema);

module.exports = VendorImage;
